/**
 * 藏宝阁条目服务：元数据 CRUD / 检索 / manifest / 发布 / 软删
 *
 * ════════════════════════════════════════════════════════════════════
 * 归属判据（唯一一条，见 `docs/architecture.md` §1）
 * ════════════════════════════════════════════════════════════════════
 *   写：`item.owner_id === 当前用户 userId` **或** 角色含 `vault_admin`（超管由框架
 *       自动展开成 `{appId}_admin`），否则 `FORBIDDEN:`
 *   读：owner 本人 **或** `visibility === 'public'`（public 允许跨用户读）
 *
 * 判据落在 **service** 而不是路由：路由只管取 userId 与翻译错误 —— 若把判据写在
 * 路由里，下一个复用这些 service 的地方（脚本 / 定时任务 / 另一个路由）就会漏判。
 *
 * ════════════════════════════════════════════════════════════════════
 * 为什么 item.service 不认识 file.service
 * ════════════════════════════════════════════════════════════════════
 * 文件行由 `file.dao` 直接读；`file.service` 反过来 import 本文件的
 * `recalculateStats` / `toFileView`。单向依赖，避免 item ↔ file 循环 import。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { createLogger } from '../../../framework/support/log/index.js';
import { isKind, missingRequiredRoles } from '../utils/kind.js';
import { getTemplate } from './template.service.js';
import itemDao from '../dao/item.dao.js';
import fileDao from '../dao/file.dao.js';
import collectionDao from '../dao/collection.dao.js';
import storageService from './storage.service.js';
import {
  VISIBILITIES,
  STATUSES,
  TITLE_MAX,
  SUMMARY_MAX,
  PAGE_SIZE_MAX,
  MANIFEST_LIMIT,
  PUBLIC_ID_BYTES,
  PUBLIC_ID_RETRY,
  mapServiceError,
  requireUserId,
  normalizeTags,
  normalizeMeta,
  normalizeSlotContents,
  assertSlotContentsShape,
  validateTemplateContract,
  buildSearchText,
  normalizeVisibility,
  normalizeStatus
} from './item-validation.js';

const log = createLogger('app.vault.item');

/**
 * 校验集合归属（只允许挂到自己名下的集合）
 * @param {number} ownerId 归属用户
 * @param {unknown} collectionId 目标集合（null / '' 表示未归类）
 * @returns {Promise<number|null>} 校验后的集合主键
 * @throws {Error} `INVALID_PARAM:` / `NOT_FOUND:`
 */
async function resolveCollectionId(ownerId, collectionId) {
  if (collectionId === undefined || collectionId === null || collectionId === '') return null;
  const id = Number(collectionId);
  if (!Number.isInteger(id) || id <= 0) throw new Error('INVALID_PARAM:collectionId 必须是正整数');
  const row = await collectionDao.findById(id);
  if (!row) throw new Error('NOT_FOUND:集合不存在');
  if (Number(row.ownerId) !== ownerId) throw new Error('INVALID_PARAM:不能挂到别人的集合下');
  return id;
}

/**
 * 维护集合冗余计数（best-effort：计数不准只会让目录页数字难看，不该让写操作失败）
 * @param {number|null} collectionId 集合主键
 * @param {number} delta +1 / -1
 * @returns {Promise<void>}
 */
async function adjustCollectionCount(collectionId, delta) {
  if (!collectionId) return;
  try {
    const row = await collectionDao.findById(collectionId);
    if (!row) return;
    const next = Math.max(Number(row.itemCount || 0) + delta, 0);
    await collectionDao.updateById(collectionId, { itemCount: next });
  } catch (err) {
    log.warn(`⚠️ [Vault] 更新集合计数失败 collection=${collectionId}: ${err.message}`);
  }
}

/**
 * 分配唯一的 publicId（12 位 base64url，撞了重试）
 * @returns {Promise<string>} 对外标识
 */
async function allocatePublicId() {
  for (let i = 0; i < PUBLIC_ID_RETRY; i++) {
    const candidate = crypto.randomBytes(PUBLIC_ID_BYTES).toString('base64url');
    // 冲突重试必须串行：并发重试只会同时撞同一个候选值
    const exists = await itemDao.findByPublicId(candidate);
    if (!exists) return candidate;
  }
  throw new Error('CONFLICT:publicId 分配失败，请重试');
}

/**
 * 文件行 → 对外视图（唯一构造点）
 *
 * 放在本文件是为了 item ↔ file 单向依赖（见文件头注释）。
 *
 * @param {object} row vault_files 行
 * @param {string} itemPublicId 条目对外标识
 * @param {number} [index=0] 该文件在**同 role 当前列表里的位置**（0 = 主图）
 * @returns {object} 文件视图
 */
function toFileView(row, itemPublicId, index = 0) {
  const at = Number(index) || 0;
  const roleSegment = encodeURIComponent(row.role);
  return {
    role: row.role,
    /** 同 role 内的位置（从 0 起）：0 是主图；删掉中间一张后剩下的会前移 */
    index: at,
    name: row.name || '',
    mime: row.mime,
    size: Number(row.size || 0),
    sha256: row.sha256,
    width: row.width === null || row.width === undefined ? null : Number(row.width),
    height: row.height === null || row.height === undefined ? null : Number(row.height),
    /**
     * 取文件的唯一稳定入口：public 条目允许跨用户读，private 只认 owner。
     * index 0 不带 query，保持旧地址（`.../files/<role>`）始终可用。
     */
    url: `/api/vault/v1/items/${itemPublicId}/files/${roleSegment}${at > 0 ? `?i=${at}` : ''}`,
    updatedAt: row.updatedAt
  };
}

/**
 * 条目行 → 对外视图
 *
 * `flags` 只在详情（`getByPublicId`）里传：列表 / 搜索结果不带这三个键，保持旧响应形状。
 *
 * @param {object} row vault_items 行
 * @param {object[]|null} [files] 文件视图（需要时由调用方传入）
 * @param {{viewerId?: number, roles?: string[]}|null} [flags] 权限标记（仅详情传）
 * @returns {object} 条目视图
 */
function toItemView(row, files = null, flags = null) {
  const view = {
    publicId: row.publicId,
    kind: row.kind,
    title: row.title,
    summary: row.summary || '',
    collectionId: row.collectionId === null || row.collectionId === undefined ? null : Number(row.collectionId),
    tags: Array.isArray(row.tags) ? row.tags : [],
    meta: normalizeMeta(row.meta),
    slotContents: normalizeSlotContents(row.slotContents),
    visibility: row.visibility,
    status: row.status,
    fileCount: Number(row.fileCount || 0),
    totalBytes: Number(row.totalBytes || 0),
    accessCount: Number(row.accessCount || 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
  if (files) view.files = files;
  if (flags) {
    const isOwner = Number(row.ownerId) === Number(flags.viewerId || 0);
    const isAdmin = Array.isArray(flags.roles) && flags.roles.includes('vault_admin');
    view.isOwner = isOwner;
    view.isAdmin = isAdmin;
    view.canEdit = isOwner || isAdmin;
    view.canDelete = isOwner || isAdmin;
  }
  return view;
}

/**
 * 取条目并断言写权限（写平面的唯一入口判据：owner 本人 **或** `vault_admin`）
 *
 * @param {{ownerId: number, roles?: string[], publicId: string}} params 参数
 * @returns {Promise<object>} 条目行
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function loadOwned({ ownerId, roles = [], publicId }) {
  const row = await itemDao.findByPublicId(String(publicId || ''));
  if (!row) throw new Error('NOT_FOUND:资源不存在');
  const isOwner = Number(row.ownerId) === Number(ownerId);
  const isAdmin = Array.isArray(roles) && roles.includes('vault_admin');
  if (!isOwner && !isAdmin) throw new Error('FORBIDDEN:这不是你的资源');
  return row;
}

/**
 * 重算冗余列 fileCount / totalBytes（文件增删后由 file.service 调用）
 * @param {number} itemId 条目主键
 * @returns {Promise<{fileCount: number, totalBytes: number}>} 新值
 */
async function recalculateStats(itemId) {
  const rows = await fileDao.findByItemId(itemId);
  const totalBytes = rows.reduce((sum, row) => sum + Number(row.size || 0), 0);
  const stats = { fileCount: rows.length, totalBytes };
  await itemDao.updateById(itemId, stats);
  return stats;
}

/**
 * 取某条目的文件视图列表
 *
 * 同 role 有多张时按 `id` 升序（DAO 已排序）标注位置 `index`，0 即主图。
 *
 * @param {object} item 条目行
 * @returns {Promise<object[]>} 文件视图
 */
async function listFileViews(item) {
  const rows = await fileDao.findByItemId(item.id);
  const seenByRole = new Map();
  return rows.map(row => {
    const key = String(row.role);
    const index = seenByRole.get(key) || 0;
    seenByRole.set(key, index + 1);
    return toFileView(row, item.publicId, index);
  });
}

/**
 * 建元数据（两阶段写入的第一步）
 *
 * @param {{ownerId: number, input: object}} params 参数
 * @returns {Promise<object>} 条目视图（含 publicId）
 * @throws {Error} `INVALID_KIND:` / `INVALID_PARAM:` / `NOT_FOUND:`
 */
async function createItem({ ownerId, input }) {
  const owner = Number(ownerId);
  if (!Number.isInteger(owner) || owner <= 0) throw new Error('FORBIDDEN:当前凭证没有用户身份');

  const kind = String(input?.kind || '').trim();
  if (!isKind(kind)) throw new Error(`INVALID_KIND:未知品类 ${kind || '(空)'}，先读 GET /api/vault/v1/taxonomy`);

  const title = String(input?.title || '').trim();
  if (!title) throw new Error('INVALID_PARAM:标题不能为空');
  if (title.length > TITLE_MAX) throw new Error(`INVALID_PARAM:标题不能超过 ${TITLE_MAX} 字`);

  const summary = String(input?.summary || '')
    .trim()
    .slice(0, SUMMARY_MAX);
  const tags = normalizeTags(input?.tags);
  const meta = { ...normalizeMeta(input?.meta) };
  const templateCode = typeof input?.templateCode === 'string' ? input.templateCode.trim().slice(0, 64) : '';
  if (templateCode && !meta.templateCode) meta.templateCode = templateCode;
  assertSlotContentsShape(input?.slotContents);
  const slotContents = normalizeSlotContents(input?.slotContents);
  // 有模板就按契约校验 meta 与 slotContents；模板不存在直接拦，不静默放行野数据
  const tplCode = templateCode || (typeof meta.templateCode === 'string' ? meta.templateCode.trim() : '');
  const template = tplCode
    ? await getTemplate(tplCode).catch(() => {
        throw new Error(`INVALID_PARAM:模板 "${tplCode}" 不存在`);
      })
    : null;
  validateTemplateContract({ template, meta, slotContents, isCreate: true });
  const visibility = normalizeVisibility(input?.visibility);
  const status = normalizeStatus(input?.status);
  const collectionId = await resolveCollectionId(owner, input?.collectionId);
  const publicId = await allocatePublicId();

  const row = await itemDao.create({
    publicId,
    ownerId: owner,
    kind,
    title,
    summary,
    collectionId,
    tags,
    meta,
    slotContents,
    visibility,
    status,
    fileCount: 0,
    totalBytes: 0,
    searchText: buildSearchText({ title, summary, tags, meta })
  });

  await adjustCollectionCount(collectionId, 1);
  log.info(`📦 [Vault] 新建条目 ${publicId} kind=${kind} owner=${owner}`);
  return toItemView(row, []);
}

/**
 * 改元数据（kind 不可改：它决定校验规则与渲染分支，换 kind 等于换一个资源）
 *
 * @param {{ownerId: number, roles?: string[], publicId: string, input: object}} params 参数
 * @returns {Promise<object>} 更新后的条目视图
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:` / `INVALID_PARAM:`
 */
async function updateItem({ ownerId, roles = [], publicId, input }) {
  const owner = Number(ownerId);
  const row = await loadOwned({ ownerId: owner, roles, publicId });
  const patch = {};

  if (input?.kind !== undefined && String(input.kind) !== row.kind) {
    throw new Error('INVALID_PARAM:kind 不可修改；换品类请新建条目');
  }
  if (input?.title !== undefined) {
    const title = String(input.title || '').trim();
    if (!title) throw new Error('INVALID_PARAM:标题不能为空');
    if (title.length > TITLE_MAX) throw new Error(`INVALID_PARAM:标题不能超过 ${TITLE_MAX} 字`);
    patch.title = title;
  }
  if (input?.summary !== undefined)
    patch.summary = String(input.summary || '')
      .trim()
      .slice(0, SUMMARY_MAX);
  if (input?.tags !== undefined) patch.tags = normalizeTags(input.tags);
  if (input?.meta !== undefined) patch.meta = normalizeMeta(input.meta);
  if (input?.slotContents !== undefined) {
    assertSlotContentsShape(input.slotContents);
    patch.slotContents = normalizeSlotContents(input.slotContents);
  }
  // 按模板契约校验本次写入的 meta / slotContents（PATCH 只校验传进来的字段）
  if (patch.meta !== undefined || patch.slotContents !== undefined) {
    const rowMeta = row.meta && typeof row.meta === 'object' && !Array.isArray(row.meta) ? row.meta : {};
    const currentCode =
      typeof rowMeta.templateCode === 'string' && rowMeta.templateCode.trim() ? rowMeta.templateCode.trim() : row.kind;
    const template = currentCode ? await getTemplate(currentCode).catch(() => null) : null;
    validateTemplateContract({
      template,
      meta: patch.meta ?? null,
      slotContents: patch.slotContents ?? null,
      isCreate: false
    });
  }
  if (input?.visibility !== undefined) patch.visibility = normalizeVisibility(input.visibility);
  if (input?.status !== undefined) patch.status = normalizeStatus(input.status);

  let movedFrom = null;
  let movedTo = null;
  if (input?.collectionId !== undefined) {
    const nextCollection = await resolveCollectionId(owner, input.collectionId);
    if (
      nextCollection !== (row.collectionId === null || row.collectionId === undefined ? null : Number(row.collectionId))
    ) {
      movedFrom = row.collectionId === null || row.collectionId === undefined ? null : Number(row.collectionId);
      movedTo = nextCollection;
      patch.collectionId = nextCollection;
    }
  }

  const searchTouched = ['title', 'summary', 'tags', 'meta'].some(key => patch[key] !== undefined);
  if (searchTouched) {
    patch.searchText = buildSearchText({
      title: patch.title ?? row.title,
      summary: patch.summary ?? row.summary,
      tags: patch.tags ?? row.tags,
      meta: patch.meta ?? row.meta
    });
  }

  if (Object.keys(patch).length > 0) await itemDao.updateById(row.id, patch);
  if (movedFrom !== null) await adjustCollectionCount(movedFrom, -1);
  if (movedTo !== null) await adjustCollectionCount(movedTo, 1);

  // 可见性只改列：`public` 的语义是「跨用户可读」，不落任何公开副本
  // （副本方案已被团队裁决删除，见 `services/storage.service.js` 文件头）。
  const fresh = await itemDao.findById(row.id);
  return toItemView(fresh, await listFileViews(fresh));
}

/**
 * 取条目并断言**读**权限（owner 本人或 public；archived 只有 owner 能读）
 *
 * @param {{viewerId?: number|null, publicId: string}} params 参数
 * @returns {Promise<object>} 条目行
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function loadReadable({ viewerId, publicId }) {
  const row = await itemDao.findByPublicId(String(publicId || ''));
  if (!row) throw new Error('NOT_FOUND:资源不存在');

  const viewer = Number(viewerId) || 0;
  const isOwner = viewer > 0 && Number(row.ownerId) === viewer;
  if (!isOwner && (row.visibility !== 'public' || row.status === 'archived')) {
    throw new Error('FORBIDDEN:该资源不可见（private 或已归档）');
  }
  return row;
}

/**
 * 取详情（含 files 列表 + 三个权限标记）
 *
 * 读判据：owner 本人 **或** `visibility === 'public'`；archived 只有 owner 能看。
 * 写权限标记（`isOwner` / `isAdmin` / `canEdit` / `canDelete`）只在详情里下发 ——
 * 前端据此决定按钮显隐，列表 / 搜索响应不带这些键。
 *
 * @param {{viewerId: number, roles?: string[], publicId: string}} params 参数
 * @returns {Promise<object>} { item, files, collection, missingRequiredRoles }
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function getByPublicId({ viewerId, roles = [], publicId }) {
  const row = await loadReadable({ viewerId, publicId });

  // 访问量 +1：不阻塞详情返回，失败只记 warn（统计不该让详情页打不开）
  void itemDao.incrementAccessCount(row.id).catch(err => log.warn(`条目 ${publicId} 访问量递增失败`, err));

  const files = await listFileViews(row);
  let collection = null;
  if (row.collectionId !== null && row.collectionId !== undefined) {
    const found = await collectionDao.findById(row.collectionId);
    // 集合不跨用户暴露：public 条目挂在别人的集合下时只回 id，不回名字
    if (found && Number(found.ownerId) === Number(row.ownerId)) {
      collection = { id: Number(found.id), name: found.name, depth: Number(found.depth || 0) };
    }
  }

  return {
    item: toItemView(row, files, { viewerId, roles }),
    files,
    collection,
    /** 入库完整度提示：还缺哪些必需 role（publish 时不拦，只提示） */
    missingRequiredRoles: missingRequiredRoles(
      row.kind,
      files.map(file => file.role)
    )
  };
}

/**
 * 组合检索的 where 条件（search / manifest 共用，保证两处口径一致）
 *
 * @param {object} params 参数
 * @param {number} params.ownerId 当前用户
 * @param {object} params.filter 过滤条件
 * @returns {object} Sequelize where
 */
function buildWhere({ ownerId, filter = {} }) {
  const and = [];
  const visibility = filter.visibility ? String(filter.visibility).trim() : '';

  if (visibility === 'private') {
    and.push({ ownerId, visibility: 'private' });
  } else if (visibility === 'public') {
    and.push({ visibility: 'public' });
  } else {
    // 默认：自己的全部 + 别人的 public（public 是唯一的跨用户读通道）
    and.push({ [Op.or]: [{ ownerId }, { visibility: 'public' }] });
  }

  if (filter.mine === true || filter.mine === '1' || filter.mine === 1) and.push({ ownerId });

  const status = filter.status ? String(filter.status).trim() : '';
  if (status && STATUSES.includes(status)) {
    and.push({ status });
    /*
     * 🔴 archived 是「已软删」，只有主人能看见。上面 visibility 的默认分支是
     *    `ownerId OR visibility='public'`，所以单靠 status 过滤会把「别人删掉的
     *    public 条目」也捞出来 —— 与 `loadReadable` 的「archived 只有 owner 能读」
     *    口径冲突（同一条目，详情页 403，检索却能命中）。
     *    这里补一条 ownerId（调用方自己的 id，`requireUserId` 传入），让它跟读详情
     *    走同一把尺子 —— 是收紧，不是放开。
     */
    if (status === 'archived') and.push({ ownerId });
  } else {
    and.push({ status: { [Op.ne]: 'archived' } });
  }

  if (filter.kind) {
    /*
     * 品类多选：`kind=layout,component`。
     *
     * 🔴 这里曾经把整个字符串当成一个品类去 `isKind()` 并直接 `and.push({ kind })`：
     *    单选时恰好正确，一多选就变成「未知品类 layout,component」，而且更早一步
     *    会被 schema 的 maxLength 拦掉，报出一句 `must not have more than 24
     *    characters` —— 用户看到的是与品类毫无关系的英文校验话术。
     *    现在逐段校验、按 `Op.in` 展开；单值行为与旧实现完全一致（仍发 `{kind}`）。
     */
    const parts = (Array.isArray(filter.kind) ? filter.kind : String(filter.kind).split(','))
      .map(part => String(part).trim())
      .filter(Boolean);
    const unknown = parts.find(part => !isKind(part));
    if (unknown !== undefined) {
      throw new Error(`INVALID_KIND:未知品类 ${unknown}，先读 GET /api/vault/v1/taxonomy`);
    }
    if (parts.length === 1) and.push({ kind: parts[0] });
    else if (parts.length > 1) and.push({ kind: { [Op.in]: parts } });
  }

  if (filter.collection !== undefined && filter.collection !== null && filter.collection !== '') {
    const raw = String(filter.collection).trim();
    if (raw === 'none' || raw === 'null') and.push({ collectionId: null });
    else {
      /*
       * 允许逗号分隔的 id 列表（单值行为完全不变）。
       *
       * 前端「二级分类 tab」选中一级集合时要查**整棵子树**的条目 —— 只认单个 id 的话
       * 子集合里的条目一条都查不到，tab 点下去永远是空列表。子树 id 由前端用
       * `subtreeIds()` 算好再拼过来，后端不做树遍历（树的真相在 collection 表，
       * 但这里只该做过滤，不该顺手多查一次）。
       *
       * 上限 200：这个参数是用户可控的，不设限等于给了个「用超长 IN 列表压库」的入口。
       */
      const ids = [...new Set(raw.split(',').map(part => Number(part.trim())))].filter(
        id => Number.isInteger(id) && id > 0
      );
      if (ids.length === 0) throw new Error('INVALID_PARAM:collection 必须是集合 id（可逗号分隔）或 none');
      if (ids.length > 200) throw new Error('INVALID_PARAM:collection 一次最多 200 个 id');
      and.push(ids.length === 1 ? { collectionId: ids[0] } : { collectionId: { [Op.in]: ids } });
    }
  }

  if (filter.q) {
    const q = String(filter.q)
      .trim()
      .replace(/[%_\\]/g, '');
    if (q) and.push({ searchText: { [Op.like]: `%${q}%` } });
  }

  const tags = Array.isArray(filter.tags) ? filter.tags : filter.tags ? String(filter.tags).split(',') : [];
  for (const raw of tags) {
    const tag = String(raw)
      .trim()
      .replace(/[%_\\]/g, '');
    if (tag) and.push({ searchText: { [Op.like]: `%${tag}%` } });
  }

  return and.length === 0 ? {} : { [Op.and]: and };
}

/**
 * 分页检索
 *
 * @param {{ownerId: number, filter?: object}} params 参数（q/kind/collection/tags/visibility/status/page/pageSize）
 * @returns {Promise<{rows: object[], total: number, page: number, pageSize: number}>} 结果
 */
async function search({ ownerId, filter = {} }) {
  const owner = Number(ownerId);
  const where = buildWhere({ ownerId: owner, filter });
  const pageSize = Math.min(Math.max(Number(filter.pageSize) || 20, 1), PAGE_SIZE_MAX);
  const page = Math.max(Number(filter.page) || 1, 1);

  /*
   * sort=featured 是「精选」视图：按 access_count 降序，同热度再按更新时间。
   * access_count 全为 0 时退化为按更新时间排，不会得到一组随机顺序。
   */
  const order =
    String(filter.sort || '') === 'featured'
      ? [
          ['accessCount', 'DESC'],
          ['updatedAt', 'DESC'],
          ['id', 'DESC']
        ]
      : [
          ['updatedAt', 'DESC'],
          ['id', 'DESC']
        ];

  const { rows, total } = await itemDao.findAndCount({
    where,
    order,
    limit: pageSize,
    offset: (page - 1) * pageSize
  });

  // roles 一次批量取，避免逐条 count(*)
  const files = await fileDao.findByItemIds(rows.map(row => row.id));
  const rolesByItem = new Map();
  for (const file of files) {
    const key = String(file.itemId);
    if (!rolesByItem.has(key)) rolesByItem.set(key, []);
    rolesByItem.get(key).push(file.role);
  }

  const list = rows.map(row => ({
    ...toItemView(row),
    roles: rolesByItem.get(String(row.id)) || [],
    mine: Number(row.ownerId) === owner
  }));

  return { rows: list, total, page, pageSize };
}

/**
 * 整库轻量索引（AI 一次摸底）
 *
 * @param {{ownerId: number}} params 参数
 * @returns {Promise<{items: object[], total: number, truncated: boolean}>} 索引
 */
async function manifest({ ownerId }) {
  const owner = Number(ownerId);
  const where = buildWhere({ ownerId: owner, filter: {} });
  const rows = await itemDao.findAll({
    where,
    limit: MANIFEST_LIMIT,
    attributes: [
      'id',
      'publicId',
      'kind',
      'title',
      'summary',
      'tags',
      'collectionId',
      'visibility',
      'status',
      'updatedAt'
    ]
  });
  const files = await fileDao.findByItemIds(rows.map(row => row.id));
  const rolesByItem = new Map();
  for (const file of files) {
    const key = String(file.itemId);
    if (!rolesByItem.has(key)) rolesByItem.set(key, []);
    rolesByItem.get(key).push(file.role);
  }

  const items = rows.map(row => ({
    publicId: row.publicId,
    kind: row.kind,
    title: row.title,
    summary: row.summary || '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    collectionId: row.collectionId === null || row.collectionId === undefined ? null : Number(row.collectionId),
    visibility: row.visibility,
    status: row.status,
    roles: rolesByItem.get(String(row.id)) || [],
    mine: Number(row.ownerId) === owner,
    updatedAt: row.updatedAt,
    url: `/api/vault/v1/items/${row.publicId}`
  }));
  return { items, total: items.length, truncated: rows.length >= MANIFEST_LIMIT };
}

/**
 * 发布：`visibility='public'` + 状态置 ready + 刷新 updatedAt
 *
 * 🔴 只改列，**不落任何公开文件副本**：`public` 的语义是「跨用户可读」，
 *    不是「一份谁都能直接下载的静态文件」（副本方案已被团队裁决删除，
 *    理由见 `services/storage.service.js` 文件头）。
 *
 * 不因「缺必需 role」拒绝 —— 两阶段写入允许先发布后补文件；缺项作为提示返回。
 *
 * @param {{ownerId: number, roles?: string[], publicId: string}} params 参数
 * @returns {Promise<object>} { item, missingRequiredRoles }
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function publish({ ownerId, roles = [], publicId }) {
  const row = await loadOwned({ ownerId: Number(ownerId), roles, publicId });
  const files = await listFileViews(row);
  const missing = missingRequiredRoles(
    row.kind,
    files.map(file => file.role)
  );

  await itemDao.updateById(row.id, {
    visibility: 'public',
    status: row.status === 'archived' ? 'ready' : row.status === 'draft' ? 'ready' : row.status,
    // 显式刷新：`public` 是「被发现」的开关，更新时间必须跟着动
    updatedAt: new Date()
  });

  const fresh = await itemDao.findById(row.id);
  log.info(`🌍 [Vault] 发布条目 ${row.publicId}（缺 ${missing.length} 项必需 role）`);
  return { item: toItemView(fresh, files), missingRequiredRoles: missing };
}

/**
 * 软删 + 清盘
 *
 * 顺序：**先删文件行 → 再置条目 archived → 最后删盘**。反过来（先删盘）一旦中途失败，
 * 留下的是「行在、文件没了」的坏数据 —— 详情页能看到条目却下不了文件。
 *
 * @param {{ownerId: number, roles?: string[], publicId: string}} params 参数
 * @returns {Promise<object>} { publicId, status, removedFiles }
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function remove({ ownerId, roles = [], publicId }) {
  const row = await loadOwned({ ownerId: Number(ownerId), roles, publicId });
  const removedFiles = await fileDao.removeByItemId(row.id);

  await itemDao.updateById(row.id, { status: 'archived', fileCount: 0, totalBytes: 0 });
  const collectionId = row.collectionId === null || row.collectionId === undefined ? null : Number(row.collectionId);
  if (collectionId) await adjustCollectionCount(collectionId, -1);

  await storageService.removeItemDir(row.ownerId, row.publicId);

  log.info(`🗑️ [Vault] 软删条目 ${row.publicId}（清理 ${removedFiles} 个文件行）`);
  return { publicId: row.publicId, status: 'archived', removedFiles: Number(removedFiles || 0) };
}

/**
 * 库概览：各 kind 计数 + 总量 + 最近更新
 *
 * @param {{ownerId: number, recentLimit?: number}} params 参数
 * @returns {Promise<object>} catalog 数据（集合树由路由另行拼装）
 */
async function catalog({ ownerId, recentLimit = 8 }) {
  const owner = Number(ownerId);
  const where = buildWhere({ ownerId: owner, filter: {} });

  /*
   * 计数只取用得上的列。
   *
   * 🔴 catalog 的 `kindCounts` / `tagCounts` / `totals` 只用到 kind、tags、status、
   *    fileCount、totalBytes、collectionId 这几列。别为了「顺手」把 `meta` / `summary`
   *    拉回来：那是整库正文，为了一次聚合把每一条的正文读进内存，库一大就是几十上百
   *    MB 的临时对象，而这里一个字都用不到。
   * 🔴 也**不要加 limit**：计数一旦被截断，库页的品类胶囊数字和标签云就变成骗人的
   *    「前 N 条统计」—— 宁可多扫一遍轻量列，也不给一个会随数据增长而错的数字。
   * 🔴 `collectionId` 必须在名单里：`totals.unfiled` 靠它判空，漏了就是
   *    `row.collectionId === undefined` 恒成立 —— 不报错、数字很大、看起来还挺合理，
   *    实际上「未归类 = 全部条目」。
   */
  const rows = await itemDao.findAll({
    where,
    attributes: ['id', 'kind', 'tags', 'status', 'fileCount', 'totalBytes', 'collectionId']
  });

  const kindCounts = {};
  /*
   * 标签云计数
   *
   * 🔴 库页的标签筛选入口完全靠这一份数据（`Library.vue` 的 `catalog.tags`）。
   *    这里不算，前端就是 `?? []` 静默恒空 —— 标签云整块消失，而 TypeScript 因为
   *    类型上写的是可选字段，一句话都不会说。计数与 kind 复用同一批 rows，不额外查库。
   */
  const tagCounts = new Map();
  for (const row of rows) {
    kindCounts[row.kind] = (kindCounts[row.kind] || 0) + 1;
    for (const tag of Array.isArray(row.tags) ? row.tags : []) {
      const key = String(tag ?? '').trim();
      if (!key) continue;
      tagCounts.set(key, (tagCounts.get(key) || 0) + 1);
    }
  }

  // 常用的排前面；同次数按字母序，避免每次请求顺序漂移（前端会截前 24 个）
  const tags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    .map(([tag, count]) => ({ tag, count }));

  /*
   * `unfiled`：未归类条数。
   *
   * 库页侧栏的「未归类」一行要显示真实条数，否则那一行只能画一个 `—` —— 旁边每个集合行
   * 都是数字，一列数字里夹一个横杠，看起来像坏了。这个数同时也是「该去整理一下」的唯一
   * 信号：没有它，未归类的条目就永远没人想起来收拾。
   */
  const totals = rows.reduce(
    (acc, row) => {
      acc.items += 1;
      acc.files += Number(row.fileCount || 0);
      acc.bytes += Number(row.totalBytes || 0);
      if (row.status === 'ready') acc.ready += 1;
      if (row.status === 'draft') acc.draft += 1;
      if (row.collectionId === null || row.collectionId === undefined) acc.unfiled += 1;
      return acc;
    },
    { items: 0, files: 0, bytes: 0, ready: 0, draft: 0, unfiled: 0 }
  );

  /*
   * 「最近更新」单独查一次：它本来就要带 title / summary 给前端渲染卡片，而上面的
   * 计数查询已经不取这些正文列了。这里带 limit，DAO 默认排序就是
   * `updatedAt DESC, id DESC`，与原先「拉全表再按 updatedAt 排序取前 N」口径一致。
   */
  const recentRows = await itemDao.findAll({
    where,
    attributes: ['publicId', 'kind', 'title', 'summary', 'tags', 'visibility', 'status', 'updatedAt'],
    limit: Math.max(Number(recentLimit) || 8, 1)
  });

  const recent = recentRows.map(row => ({
    publicId: row.publicId,
    kind: row.kind,
    title: row.title,
    summary: row.summary || '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    visibility: row.visibility,
    status: row.status,
    updatedAt: row.updatedAt
  }));

  return { kindCounts, totals, recent, tags };
}

const itemService = {
  VISIBILITIES,
  STATUSES,
  PAGE_SIZE_MAX,
  MANIFEST_LIMIT,
  PUBLIC_ID_RETRY,
  buildSearchText,
  normalizeTags,
  normalizeMeta,
  toItemView,
  toFileView,
  requireUserId,
  loadOwned,
  loadReadable,
  recalculateStats,
  listFileViews,
  createItem,
  updateItem,
  getByPublicId,
  search,
  manifest,
  publish,
  remove,
  catalog,
  mapServiceError,
  validateTemplateContract,
  assertSlotContentsShape
};

export {
  VISIBILITIES,
  STATUSES,
  PAGE_SIZE_MAX,
  MANIFEST_LIMIT,
  PUBLIC_ID_RETRY,
  buildSearchText,
  normalizeTags,
  normalizeMeta,
  toItemView,
  toFileView,
  requireUserId,
  loadOwned,
  loadReadable,
  recalculateStats,
  listFileViews,
  createItem,
  updateItem,
  getByPublicId,
  search,
  manifest,
  publish,
  remove,
  catalog,
  mapServiceError,
  validateTemplateContract,
  assertSlotContentsShape
};
export {
  TAG_MAX,
  TAGS_MAX_COUNT,
  SEARCH_TEXT_MAX,
  SLOT_CONTENT_MAX,
  META_FIELD_MAX,
  META_ARRAY_MAX,
  META_KEYS_MAX,
  validateMetaField
} from './item-validation.js';

export default itemService;

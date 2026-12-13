/**
 * 藏宝阁条目服务：新 DB 契约（template_id + block_values）
 *
 * ════════════════════════════════════════════════════════════════════
 * 数据模型（§1 三层，kind / meta / slot_contents 已删除）
 * ════════════════════════════════════════════════════════════════════
 *   vault_items       一条内容 = 选一个 template + title/summary/tags/visibility
 *   vault_block_values 每条目每积木位一份数据（other 按 field_schema 校验，files 只存引用）
 *   类别唯一来源 = template_id（"模板即类别"）；积木数据不再塞 meta，文件 URL 服务端生成。
 *
 * ════════════════════════════════════════════════════════════════════
 * 归属判据（§11 服务商运营库，唯一一条）
 * ════════════════════════════════════════════════════════════════════
 *   写：创作者持 `vault:item:write` 且改的是**自己创建**的条目，或平台管理员；
 *   读：按 `visibility` + IAM 会员角色分层，不按 owner 过滤（owner 恒为平台超管）。
 *   判据落在 service 而非路由（复用点不会漏判）。
 *
 * ════════════════════════════════════════════════════════════════════
 * 事务（§4.1，用户重点）
 * ════════════════════════════════════════════════════════════════════
 *   建条目：items + N 条 block_values 在**同一个 DB 事务**；
 *   任一积木 other 校验失败 → 整单回滚（"积木没存进去，模板也撤销"）。
 *   文件是非事务资源：物理文件已由 file.service 单独落盘，block_values.files 只存引用。
 *
 * 文件行由 `file.dao` 直接读；`file.service` 反过来 import 本文件的
 * recalculateStats / toFileView / listFileViews / loadOwned（单向依赖）。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §1 / §2 / §4 / §6 / §11
 *
 * @author yijiu2025
 * @since 2026-12-13（新契约重写）
 */
import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { createLogger } from '../../../framework/support/log/index.js';
import { getModel } from '../../../framework/persistence/db/index.js';
import templateDao from '../dao/template.dao.js';
import blockDao from '../dao/block.dao.js';
import templateBlockDao from '../dao/template-block.dao.js';
import blockValueDao from '../dao/block-value.dao.js';
import itemDao from '../dao/item.dao.js';
import fileDao from '../dao/file.dao.js';
import collectionDao from '../dao/collection.dao.js';
import storageService from './storage.service.js';
import { validateOther, flattenSearchText } from '../utils/field-schema.js';
import blockCatalog from './block-catalog.js';
import { canRead, canWrite, loadAccess, getPlatformOwnerId } from './access.service.js';
import {
  VISIBILITIES,
  TITLE_MAX,
  SUMMARY_MAX,
  PAGE_SIZE_MAX,
  MANIFEST_LIMIT,
  PUBLIC_ID_BYTES,
  PUBLIC_ID_RETRY,
  mapServiceError,
  requireUserId,
  normalizeTags,
  normalizeVisibility
} from './item-validation.js';

const log = createLogger('app.vault.item');

/** 模板相关错误统一前缀（mapServiceError 归到 400） */
const INVALID = 'INVALID_PARAM:';

/**
 * 校验集合存在（§11：全局唯一一棵树）
 * @param {unknown} collectionId 目标集合（null / '' 表示未归类）
 * @returns {Promise<number|null>} 校验后的集合主键
 * @throws {Error} `INVALID_PARAM:` / `NOT_FOUND:`
 */
async function resolveCollectionId(collectionId) {
  if (collectionId === undefined || collectionId === null || collectionId === '') return null;
  const id = Number(collectionId);
  if (!Number.isInteger(id) || id <= 0) throw new Error(`${INVALID}collectionId 必须是正整数`);
  const row = await collectionDao.findById(id);
  if (!row) throw new Error('NOT_FOUND:集合不存在');
  return id;
}

/**
 * 维护集合冗余计数（best-effort）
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
    const exists = await itemDao.findByPublicId(candidate);
    if (!exists) return candidate;
  }
  throw new Error('CONFLICT:publicId 分配失败，请重试');
}

/**
 * 取模板 DB 行（新契约：template_id 必须是真实的 vault_templates.id）
 *
 * 模板即类别，条目必须绑定一个已存在的模板。只认 DB 行 —— 内置模板需先由
 * seed/template 管理落库，接口不接收"内存模板"的 code（否则 items.template_id 无 FK 可指）。
 *
 * @param {string} templateCode 模板技术代码
 * @returns {Promise<{id: number, code: string, category: string, name: string, aiPrompt: string}>} 模板行
 * @throws {Error} `INVALID_PARAM:`
 */
async function resolveTemplate(templateCode) {
  const code = String(templateCode || '')
    .trim()
    .slice(0, 64);
  if (!code) throw new Error(`${INVALID}templateCode 必填（模板即类别，先读 GET /api/vault/v1/templates）`);
  const row = await templateDao.findByCode(code);
  if (!row || row.deletedAt) throw new Error(`${INVALID}模板 "${code}" 不存在或已停用`);
  if (row.enabled === false) throw new Error(`${INVALID}模板 "${code}" 已停用`);
  return row;
}

/**
 * 取积木定义索引（code → block 行），供 blockCode 校验与 field_schema 查询
 *
 * DB 读失败降级到内置种子清单（seed-sync 未跑 / 无 DB 时不阻塞）。
 * @returns {Promise<Map<string, object>>} code → {id, code, fieldSchema, fileSlots, ...}
 */
async function loadBlocksByCode() {
  const map = new Map();
  for (const view of blockCatalog.listBuiltinViews()) map.set(view.code, view);
  try {
    const rows = await blockDao.listAll();
    for (const row of rows) {
      if (!row.code || row.deletedAt) continue;
      map.set(String(row.code), {
        ...row,
        fieldSchema: Array.isArray(row.fieldSchema) ? row.fieldSchema : [],
        fileSlots: Array.isArray(row.fileSlots) ? row.fileSlots : []
      });
    }
  } catch (err) {
    log.warn('读取积木定义失败，降级用种子清单', { error: err?.message });
  }
  return map;
}

/**
 * 归一 files 引用（§1.5 / §5.3：只接 role/slot/index，不接路径）
 *
 * file.service 已做魔数嗅探 + role→MIME 白名单 + sha256 去重，这里只保留引用字段；
 * `url` 一律服务端生成，丢弃客户端传入的 url（防路径穿越 / SSRF）。
 *
 * @param {unknown} raw 原始 files 数组
 * @param {string} publicId 条目对外标识（生成 url 用）
 * @returns {Array<{slot: string, role: string, index: number, name: string, mime: string, size: number, sha256?: string, url: string}>}
 */
function normalizeBlockFiles(raw, publicId) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error(`${INVALID}积木 files 必须是数组`);
  if (raw.length > 200) throw new Error(`${INVALID}积木 files 最多 200 项`);
  return raw.map((entry, idx) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`${INVALID}files[${idx}] 必须是对象`);
    }
    const role = String(entry.role || '')
      .trim()
      .slice(0, 32);
    if (!role) throw new Error(`${INVALID}files[${idx}].role 必填`);
    const at = Number.isInteger(Number(entry.index)) && Number(entry.index) >= 0 ? Number(entry.index) : idx;
    const roleSegment = encodeURIComponent(role);
    const file = {
      slot: String(entry.slot || role)
        .trim()
        .slice(0, 64),
      role,
      index: at,
      name: String(entry.name || '')
        .trim()
        .slice(0, 200),
      mime: String(entry.mime || '')
        .trim()
        .slice(0, 100),
      size: Math.max(Number(entry.size) || 0, 0)
    };
    if (typeof entry.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(entry.sha256)) file.sha256 = entry.sha256;
    // url 服务端生成，忽略客户端传值（§5.3）
    file.url = `/api/vault/v1/items/${publicId}/files/${roleSegment}${at > 0 ? `?i=${at}` : ''}`;
    return file;
  });
}

/**
 * 构建积木位写入计划：把 blocks[] 输入映射到 template_blocks 并逐位校验 other
 *
 * @param {Array<{blockCode: string, other?: object, files?: array}>} blocks 输入积木数据
 * @param {number} templateId 模板主键
 * @param {string} publicId 条目对外标识（files url 用）
 * @param {object|null} existingValues 已存在的 block_value（更新时用，Map<blockCode, row>）
 * @param {boolean} isCreate 是否新建
 * @returns {Promise<{rows: Array<object>, index: Map<string, object>}>} 写入行 + code→block 索引
 * @throws {Error} `INVALID_PARAM:`
 */
async function planBlockValues({ blocks, templateId, publicId, existingValues = null, isCreate = true }) {
  const list = Array.isArray(blocks) ? blocks : [];
  if (isCreate && list.length === 0) {
    // 允许空 blocks：模板可能只声明布局积木（无数据），但至少要有模板本身
  }
  if (list.length > 200) throw new Error(`${INVALID}一个条目最多 200 个积木数据块`);

  const [tbRows, blocksByCode] = await Promise.all([templateBlockDao.listByTemplate(templateId), loadBlocksByCode()]);
  // 模板积木位按 blockId 索引，需再映射到 code
  const tbByCode = new Map();
  for (const tb of tbRows) {
    const block =
      blocksByCode.get(String(tb.blockId)) || [...blocksByCode.values()].find(b => Number(b.id) === Number(tb.blockId));
    if (block?.code) tbByCode.set(String(block.code), { tb, block });
  }

  const rows = [];
  const resolved = [];
  const seen = new Set();
  for (let i = 0; i < list.length; i++) {
    const input = list[i];
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new Error(`${INVALID}blocks[${i}] 必须是对象`);
    }
    const blockCode = String(input.blockCode || '')
      .trim()
      .toLowerCase();
    if (!blockCode) throw new Error(`${INVALID}blocks[${i}].blockCode 必填`);
    if (seen.has(blockCode)) throw new Error(`${INVALID}blocks 存在重复积木 ${blockCode}`);
    seen.add(blockCode);

    const hit = tbByCode.get(blockCode);
    if (!hit) {
      throw new Error(
        `${INVALID}模板未绑定积木 "${blockCode}"（该模板的积木位：${[...tbByCode.keys()].join(' / ') || '无'}）`
      );
    }

    // PATCH 局部更新：other / files 未传时沿用旧值；新建时缺省为空
    const prev = existingValues?.get(blockCode) || null;
    const rawOther = input.other !== undefined ? input.other : prev ? prev.other : {};
    const schema = Array.isArray(hit.block.fieldSchema) ? hit.block.fieldSchema : [];
    const other = validateOther(rawOther, schema, { isCreate: isCreate && !prev });
    const rawFiles = input.files !== undefined ? input.files : prev ? prev.files : [];
    const files = normalizeBlockFiles(rawFiles, publicId);

    rows.push({
      itemId: null, // 事务内 createItem 拿到 item.id 后回填
      templateBlockId: Number(hit.tb.id),
      other,
      files,
      enabled: true
    });
    resolved.push({ blockCode, fieldSchema: schema });
  }

  return { rows, resolved };
}

/**
 * 文件行 → 对外视图（唯一构造点；放在本文件保持 item ↔ file 单向依赖）
 * @param {object} row vault_files 行
 * @param {string} itemPublicId 条目对外标识
 * @param {number} [index=0] 同 role 内的位置
 * @returns {object} 文件视图
 */
function toFileView(row, itemPublicId, index = 0) {
  const at = Number(index) || 0;
  const roleSegment = encodeURIComponent(row.role);
  return {
    role: row.role,
    index: at,
    name: row.name || '',
    mime: row.mime,
    size: Number(row.size || 0),
    sha256: row.sha256,
    width: row.width === null || row.width === undefined ? null : Number(row.width),
    height: row.height === null || row.height === undefined ? null : Number(row.height),
    url: `/api/vault/v1/items/${itemPublicId}/files/${roleSegment}${at > 0 ? `?i=${at}` : ''}`,
    updatedAt: row.updatedAt
  };
}

/**
 * 条目行 → 对外视图
 *
 * 类别用 `templateId`（新契约，取代 kind）；`flags` 只在详情传。
 * @param {object} row vault_items 行
 * @param {object[]|null} [files] 文件视图
 * @param {{viewerId?: number, roles?: string[], permissions?: object}|null} [flags] 权限标记
 * @returns {object} 条目视图
 */
function toItemView(row, files = null, flags = null) {
  const view = {
    publicId: row.publicId,
    templateId: row.templateId === null || row.templateId === undefined ? null : Number(row.templateId),
    title: row.title,
    summary: row.summary || '',
    collectionId: row.collectionId === null || row.collectionId === undefined ? null : Number(row.collectionId),
    tags: Array.isArray(row.tags) ? row.tags : [],
    visibility: row.visibility,
    creatorId: row.creatorId === null || row.creatorId === undefined ? null : Number(row.creatorId),
    fileCount: Number(row.fileCount || 0),
    totalBytes: Number(row.totalBytes || 0),
    accessCount: Number(row.accessCount || 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
  if (files) view.files = files;
  if (flags) Object.assign(view, loadAccess(flags, row));
  return view;
}

/**
 * 取条目并断言写权限（§11）
 * @param {{viewerId: number, roles?: string[], permissions?: object, publicId: string}} params
 * @returns {Promise<object>} 条目行
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function loadOwned({ viewerId, roles = [], permissions, publicId }) {
  const row = await itemDao.findByPublicId(String(publicId || ''));
  if (!row) throw new Error('NOT_FOUND:资源不存在');
  if (!canWrite({ viewerId, roles, permissions }, row)) throw new Error('FORBIDDEN:无权修改该资源');
  return row;
}

/**
 * 取条目并断言读权限（§11）
 * @param {{viewerId?: number|null, roles?: string[], publicId: string}} params
 * @returns {Promise<object>} 条目行
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function loadReadable({ viewerId, roles = [], publicId }) {
  const row = await itemDao.findByPublicId(String(publicId || ''));
  if (!row) throw new Error('NOT_FOUND:资源不存在');
  if (!canRead(row.visibility, roles)) throw new Error('FORBIDDEN:该资源不可见（当前会员等级不足）');
  return row;
}

/**
 * 重算冗余列 fileCount / totalBytes（file.service 调用）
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
 * 取某条目的文件视图列表（同 role 多张按 id 升序标 index）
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
 * 组装条目的 blocks[] 视图（§6：返回 code/name/other/files）
 *
 * 通过 block_values.template_block_id → template_blocks.block_id → blocks 拿 code/name。
 * @param {number|string} itemId 条目主键
 * @param {object[]} valueRows block_value 行
 * @returns {Promise<Array<{code: string, name: string, other: object, files: object[]}>>} blocks 视图
 */
async function toBlockViews(itemId, valueRows) {
  if (!valueRows.length) return [];
  const blocksByCode = await loadBlocksByCode();
  const blocksById = new Map([...blocksByCode.values()].map(b => [Number(b.id), b]));
  // 模板积木位 id → blockId（批量查）
  const tbIds = [...new Set(valueRows.map(v => Number(v.templateBlockId)).filter(Boolean))];
  const tbById = new Map();
  for (const id of tbIds) {
    const tb = await templateBlockDao.findById(id);
    if (tb) tbById.set(id, tb);
  }
  return valueRows.map(v => {
    const tb = tbById.get(Number(v.templateBlockId));
    const block = tb ? blocksById.get(Number(tb.blockId)) : null;
    return {
      code: block?.code || String(tb?.blockId || ''),
      name: block?.name || '',
      other: v.other || {},
      files: Array.isArray(v.files) ? v.files : []
    };
  });
}

/**
 * 新建条目（items + block_values 同事务）
 *
 * @param {{ownerId: number, roles?: string[], permissions?: object, input: object}} params
 * @returns {Promise<object>} 条目视图（含 publicId）
 * @throws {Error} `INVALID_PARAM:` / `FORBIDDEN:` / `NOT_FOUND:`
 */
async function createItem({ ownerId: creatorId, roles = [], permissions, input }) {
  const creator = Number(creatorId);
  if (!Number.isInteger(creator) || creator <= 0) throw new Error('FORBIDDEN:当前凭证没有用户身份');
  if (!canWrite({ viewerId: creator, roles, permissions }, null)) {
    throw new Error('FORBIDDEN:需要创作者权限才能新建条目（vault:item:write）');
  }
  const platformOwner = (await getPlatformOwnerId()) || creator;

  const title = String(input?.title || '').trim();
  if (!title) throw new Error(`${INVALID}标题不能为空`);
  if (title.length > TITLE_MAX) throw new Error(`${INVALID}标题不能超过 ${TITLE_MAX} 字`);
  const summary = String(input?.summary || '')
    .trim()
    .slice(0, SUMMARY_MAX);
  const tags = normalizeTags(input?.tags);
  const visibility = normalizeVisibility(input?.visibility);
  const collectionId = await resolveCollectionId(input?.collectionId);
  const template = await resolveTemplate(input?.templateCode);
  const publicId = await allocatePublicId();

  // 先在所有校验通过后再开事务（校验失败不占事务）
  const plan = await planBlockValues({
    blocks: input?.blocks,
    templateId: Number(template.id),
    publicId,
    isCreate: true
  });

  // searchText = title + summary + tags + 白名单积木文本字段
  const searchTextParts = [title, summary, ...tags];
  const blockText = flattenSearchText(
    plan.resolved.map((r, i) => ({
      blockId: plan.rows[i].templateBlockId,
      other: plan.rows[i].other,
      fieldSchema: r.fieldSchema
    }))
  );
  if (blockText) searchTextParts.push(blockText);
  const searchText = searchTextParts.join('\n').slice(0, 20000);

  const ItemModel = getModel('VaultItem');
  const transaction = await ItemModel.sequelize.transaction();
  let row;
  try {
    row = await itemDao.create(
      {
        publicId,
        ownerId: platformOwner,
        creatorId: creator,
        templateId: Number(template.id),
        title,
        summary,
        collectionId,
        tags,
        visibility,
        fileCount: 0,
        totalBytes: 0,
        searchText,
        createdBy: creator,
        updatedBy: creator
      },
      { transaction }
    );
    const values = plan.rows.map(v => ({
      ...v,
      itemId: Number(row.id),
      createdBy: creator,
      updatedBy: creator
    }));
    await blockValueDao.bulkCreate(values, { transaction });
    await transaction.commit();
  } catch (err) {
    await transaction.rollback();
    throw err;
  }

  await adjustCollectionCount(collectionId, 1);
  log.info(
    `📦 [Vault] 新建条目 ${publicId} template=${template.code} creator=${creator} owner=${platformOwner} blocks=${plan.rows.length}`
  );
  return toItemView(row, []);
}

/**
 * 更新条目（元数据 + 可选积木位局部更新，同事务）
 *
 * @param {{ownerId: number, roles?: string[], permissions?: object, publicId: string, input: object}} params
 * @returns {Promise<object>} 更新后的条目视图（含 blocks）
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:` / `INVALID_PARAM:`
 */
async function updateItem({ ownerId: viewerId, roles = [], permissions, publicId, input }) {
  const row = await loadOwned({ viewerId, roles, permissions, publicId });
  const patch = {};
  if (input?.title !== undefined) {
    const title = String(input.title || '').trim();
    if (!title) throw new Error(`${INVALID}标题不能为空`);
    if (title.length > TITLE_MAX) throw new Error(`${INVALID}标题不能超过 ${TITLE_MAX} 字`);
    patch.title = title;
  }
  if (input?.summary !== undefined)
    patch.summary = String(input.summary || '')
      .trim()
      .slice(0, SUMMARY_MAX);
  if (input?.tags !== undefined) patch.tags = normalizeTags(input.tags);
  if (input?.visibility !== undefined) patch.visibility = normalizeVisibility(input.visibility);

  let movedFrom = null;
  let movedTo = null;
  if (input?.collectionId !== undefined) {
    const nextCollection = await resolveCollectionId(input.collectionId);
    if (nextCollection !== (row.collectionId ?? null)) {
      movedFrom = row.collectionId ?? null;
      movedTo = nextCollection;
      patch.collectionId = nextCollection;
    }
  }

  // 积木位局部更新：仅当传 blocks 时重算该条目的 block_values 与 searchText
  const hasBlocks = input?.blocks !== undefined;
  let blockPlan = null;
  let existingByCode;
  if (hasBlocks) {
    const currentValues = await blockValueDao.listByItem(row.id);
    existingByCode = new Map();
    const blocksByCode = await loadBlocksByCode();
    const blocksById = new Map([...blocksByCode.values()].map(b => [Number(b.id), b]));
    const tbIds = [...new Set(currentValues.map(v => Number(v.templateBlockId)))];
    for (const id of tbIds) {
      const tb = await templateBlockDao.findById(id);
      const block = tb ? blocksById.get(Number(tb.blockId)) : null;
      if (block?.code)
        existingByCode.set(
          String(block.code),
          currentValues.find(v => Number(v.templateBlockId) === id)
        );
    }
    blockPlan = await planBlockValues({
      blocks: input.blocks,
      templateId: Number(row.templateId),
      publicId: row.publicId,
      existingValues: existingByCode,
      isCreate: false
    });
  }

  const ItemModel = getModel('VaultItem');
  const transaction = await ItemModel.sequelize.transaction();
  try {
    if (hasBlocks) {
      // 只更新输入里出现的积木位（局部语义），按 templateBlockId 定位
      for (const planned of blockPlan.rows) {
        const existing = await blockValueDao.findOne(row.id, planned.templateBlockId, { transaction });
        if (existing) {
          await blockValueDao.updateById(
            existing.id,
            { other: planned.other, files: planned.files, updatedBy: viewerId },
            { transaction }
          );
        } else {
          await blockValueDao.create(
            { ...planned, itemId: Number(row.id), createdBy: viewerId, updatedBy: viewerId },
            { transaction }
          );
        }
      }
      // 重算 searchText（读取该条目全部 block_values + 各积木 schema）
      const allValues = await blockValueDao.listByItem(row.id, { transaction });
      const schemaById = new Map();
      for (const v of allValues) {
        const tb = await templateBlockDao.findById(Number(v.templateBlockId));
        if (!tb) continue;
        const blocksByCode = await loadBlocksByCode();
        const block = [...blocksByCode.values()].find(b => Number(b.id) === Number(tb.blockId));
        if (block) schemaById.set(Number(v.templateBlockId), block.fieldSchema || []);
      }
      const blockText = flattenSearchText(
        allValues.map(v => ({ other: v.other, fieldSchema: schemaById.get(Number(v.templateBlockId)) || [] }))
      );
      const baseParts = [patch.title ?? row.title, patch.summary ?? row.summary, ...(patch.tags ?? row.tags)];
      if (blockText) baseParts.push(blockText);
      patch.searchText = baseParts.join('\n').slice(0, 20000);
    } else if (patch.title !== undefined || patch.summary !== undefined || patch.tags !== undefined) {
      const baseParts = [patch.title ?? row.title, patch.summary ?? row.summary, ...(patch.tags ?? row.tags)];
      patch.searchText = baseParts.join('\n').slice(0, 20000);
    }

    patch.updatedBy = viewerId;
    if (Object.keys(patch).length) await itemDao.updateById(row.id, patch, { transaction });
    await transaction.commit();
  } catch (err) {
    await transaction.rollback();
    throw err;
  }

  if (movedFrom !== null) await adjustCollectionCount(movedFrom, -1);
  if (movedTo !== null) await adjustCollectionCount(movedTo, 1);

  const fresh = await itemDao.findById(row.id);
  const values = await blockValueDao.listByItem(fresh.id);
  return { ...toItemView(fresh, await listFileViews(fresh)), blocks: await toBlockViews(fresh.id, values) };
}

/**
 * 取详情（含 files + blocks + 权限标记；§6 去掉 missingRequiredRoles）
 *
 * @param {{viewerId: number, roles?: string[], permissions?: object, publicId: string}} params
 * @returns {Promise<object>} { item, files, collection }
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function getByPublicId({ viewerId, roles = [], permissions, publicId }) {
  const row = await loadReadable({ viewerId, roles, publicId });
  void itemDao.incrementAccessCount(row.id).catch(err => log.warn(`条目 ${publicId} 访问量递增失败`, err));

  const files = await listFileViews(row);
  const values = await blockValueDao.listByItem(row.id);
  const blocks = await toBlockViews(row.id, values);

  let collection = null;
  if (row.collectionId !== null && row.collectionId !== undefined) {
    const found = await collectionDao.findById(row.collectionId);
    if (found) collection = { id: Number(found.id), name: found.name, depth: Number(found.depth || 0) };
  }

  return {
    item: { ...toItemView(row, files, { viewerId, roles, permissions }), blocks },
    files,
    blocks,
    collection
  };
}

/**
 * 组合检索 where（search / manifest 共用；§6：kind → templateId）
 *
 * @param {{roles?: string[], filter?: object}} params
 * @returns {object} Sequelize where
 */
function buildWhere({ roles = [], filter = {} }) {
  const and = [];
  const allowed = ['public', 'vip_only', 'admin_only'].filter(v => canRead(v, roles));
  const requested = filter.visibility ? String(filter.visibility).trim() : '';
  if (requested && allowed.includes(requested)) and.push({ visibility: requested });
  else and.push({ visibility: { [Op.in]: allowed } });

  if (filter.mine === true || filter.mine === '1' || filter.mine === 1) {
    and.push({ creatorId: Number(filter.viewerId || 0) });
  }

  // §6：品类过滤改为 templateId（选一个模板 = 一个类别），支持逗号分隔多选
  if (filter.templateId) {
    const parts = (Array.isArray(filter.templateId) ? filter.templateId : String(filter.templateId).split(','))
      .map(part => Number(String(part).trim()))
      .filter(id => Number.isInteger(id) && id > 0);
    if (parts.length === 1) and.push({ templateId: parts[0] });
    else if (parts.length > 1) and.push({ templateId: { [Op.in]: parts } });
  }

  if (filter.collection !== undefined && filter.collection !== null && filter.collection !== '') {
    const raw = String(filter.collection).trim();
    if (raw === 'none' || raw === 'null') and.push({ collectionId: null });
    else {
      const ids = [...new Set(raw.split(',').map(part => Number(part.trim())))].filter(
        id => Number.isInteger(id) && id > 0
      );
      if (ids.length === 0) throw new Error(`${INVALID}collection 必须是集合 id（可逗号分隔）或 none`);
      if (ids.length > 200) throw new Error(`${INVALID}collection 一次最多 200 个 id`);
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
 * @param {{viewerId: number, roles?: string[], filter?: object}} params
 * @returns {Promise<{rows: object[], total: number, page: number, pageSize: number}>} 结果
 */
async function search({ viewerId, roles = [], filter = {} }) {
  const where = buildWhere({ roles, filter: { ...filter, viewerId } });
  const pageSize = Math.min(Math.max(Number(filter.pageSize) || 20, 1), PAGE_SIZE_MAX);
  const page = Math.max(Number(filter.page) || 1, 1);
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
  const { rows, total } = await itemDao.findAndCount({ where, order, limit: pageSize, offset: (page - 1) * pageSize });
  const list = rows.map(row => ({
    ...toItemView(row),
    mine: Number(row.creatorId || 0) === Number(viewerId || 0)
  }));
  return { rows: list, total, page, pageSize };
}

/**
 * 整库轻量索引（AI 摸底；§6：kind → templateId）
 * @param {{viewerId: number, roles?: string[]}} params
 * @returns {Promise<{items: object[], total: number, truncated: boolean}>} 索引
 */
async function manifest({ viewerId, roles = [] }) {
  const where = buildWhere({ roles, filter: { viewerId } });
  const rows = await itemDao.findAll({
    where,
    limit: MANIFEST_LIMIT,
    attributes: [
      'id',
      'publicId',
      'templateId',
      'title',
      'summary',
      'tags',
      'collectionId',
      'visibility',
      'creatorId',
      'updatedAt'
    ]
  });
  const items = rows.map(row => ({
    publicId: row.publicId,
    templateId: row.templateId === null || row.templateId === undefined ? null : Number(row.templateId),
    title: row.title,
    summary: row.summary || '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    collectionId: row.collectionId === null || row.collectionId === undefined ? null : Number(row.collectionId),
    visibility: row.visibility,
    mine: Number(row.creatorId || 0) === Number(viewerId || 0),
    updatedAt: row.updatedAt,
    url: `/api/vault/v1/items/${row.publicId}`
  }));
  return { items, total: items.length, truncated: rows.length >= MANIFEST_LIMIT };
}

/**
 * 发布：visibility='public'（§6 不再返回 missingRequiredRoles）
 * @param {{ownerId: number, roles?: string[], permissions?: object, publicId: string}} params
 * @returns {Promise<object>} { item }
 */
async function publish({ ownerId: viewerId, roles = [], permissions, publicId }) {
  const row = await loadOwned({ viewerId, roles, permissions, publicId });
  await itemDao.updateById(row.id, { visibility: 'public', updatedAt: new Date(), updatedBy: viewerId });
  const fresh = await itemDao.findById(row.id);
  const values = await blockValueDao.listByItem(fresh.id);
  log.info(`🌍 [Vault] 发布条目 ${row.publicId}`);
  return { item: { ...toItemView(fresh, await listFileViews(fresh)), blocks: await toBlockViews(fresh.id, values) } };
}

/**
 * 软删条目（items + block_values 软删，最后清盘）
 * @param {{ownerId: number, roles?: string[], permissions?: object, publicId: string}} params
 * @returns {Promise<object>} { publicId, deletedAt, removedFiles }
 */
async function remove({ ownerId: viewerId, roles = [], permissions, publicId }) {
  const row = await loadOwned({ viewerId, roles, permissions, publicId });
  const ItemModel = getModel('VaultItem');
  const transaction = await ItemModel.sequelize.transaction();
  try {
    await blockValueDao.softDeleteByItem(row.id, viewerId, { transaction });
    await itemDao.updateById(
      row.id,
      { deletedAt: new Date(), deletedBy: viewerId, fileCount: 0, totalBytes: 0 },
      { transaction }
    );
    await transaction.commit();
  } catch (err) {
    await transaction.rollback();
    throw err;
  }
  const removedFiles = await fileDao.removeByItemId(row.id);
  const collectionId = row.collectionId ?? null;
  if (collectionId) await adjustCollectionCount(collectionId, -1);
  await storageService.removeItemDir(row.ownerId, row.publicId);
  log.info(`🗑️ [Vault] 软删条目 ${row.publicId}（清理 ${removedFiles} 个文件行）`);
  return { publicId: row.publicId, deletedAt: new Date().toISOString(), removedFiles: Number(removedFiles || 0) };
}

/**
 * 库概览：按 templateId 分组计数 + 总量 + 最近更新（§6：kindCounts → templateCounts）
 * @param {{viewerId: number, roles?: string[], recentLimit?: number}} params
 * @returns {Promise<object>} catalog 数据
 */
async function catalog({ viewerId, roles = [], recentLimit = 8 }) {
  const where = buildWhere({ roles, filter: { viewerId } });
  const rows = await itemDao.findAll({
    where,
    attributes: ['id', 'templateId', 'tags', 'fileCount', 'totalBytes', 'collectionId']
  });
  const templateCounts = new Map();
  const tagCounts = new Map();
  for (const row of rows) {
    const tid = Number(row.templateId || 0);
    if (tid) templateCounts.set(tid, (templateCounts.get(tid) || 0) + 1);
    for (const tag of Array.isArray(row.tags) ? row.tags : []) {
      const key = String(tag ?? '').trim();
      if (key) tagCounts.set(key, (tagCounts.get(key) || 0) + 1);
    }
  }
  const tags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    .map(([tag, count]) => ({ tag, count }));
  const totals = rows.reduce(
    (acc, row) => {
      acc.items += 1;
      acc.files += Number(row.fileCount || 0);
      acc.bytes += Number(row.totalBytes || 0);
      if (row.collectionId === null || row.collectionId === undefined) acc.unfiled += 1;
      return acc;
    },
    { items: 0, files: 0, bytes: 0, unfiled: 0 }
  );
  const recentRows = await itemDao.findAll({
    where,
    attributes: ['publicId', 'templateId', 'title', 'summary', 'tags', 'visibility', 'updatedAt'],
    limit: Math.max(Number(recentLimit) || 8, 1)
  });
  const recent = recentRows.map(row => ({
    publicId: row.publicId,
    templateId: row.templateId === null || row.templateId === undefined ? null : Number(row.templateId),
    title: row.title,
    summary: row.summary || '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    visibility: row.visibility,
    updatedAt: row.updatedAt
  }));
  return { templateCounts: Object.fromEntries(templateCounts), totals, recent, tags };
}

const itemService = {
  VISIBILITIES,
  PAGE_SIZE_MAX,
  MANIFEST_LIMIT,
  PUBLIC_ID_RETRY,
  mapServiceError,
  normalizeTags,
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
  // 兼容导出：旧测试 / 外部脚本可能引用；新契约不再使用
  STATUSES: ['draft', 'ready', 'archived'],
  normalizeMeta: value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {}),
  buildSearchText: fields => [fields.title, fields.summary, ...(fields.tags || [])].filter(Boolean).join(' '),
  validateTemplateContract: () => {},
  assertSlotContentsShape: () => {}
};

export {
  VISIBILITIES,
  PAGE_SIZE_MAX,
  MANIFEST_LIMIT,
  PUBLIC_ID_RETRY,
  mapServiceError,
  normalizeTags,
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
  buildWhere
};
export { TAG_MAX, TAGS_MAX_COUNT, SEARCH_TEXT_MAX } from './item-validation.js';
export default itemService;

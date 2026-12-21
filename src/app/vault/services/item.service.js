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
 *   删：持 `vault:item:delete` 且是该条目创建者本人，或平台管理员（与写分开判）；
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
import { describeCoverFileWithMeta, normalizeCoverType } from './cover-source.js';
import { normalizeCoverPosition, resolveCoverPosition } from '../utils/cover-position.js';
import catalogSnapshot from './catalog-snapshot.service.js';
import { validateOther, flattenSearchText } from '../utils/field-schema.js';
import blockCatalog from './block-catalog.js';
import { canDelete, canRead, canWrite, loadAccess, getPlatformOwnerId } from './access.service.js';
import { entitlementSnapshot, canPublishVisibility } from './entitlements.service.js';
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
 * 模板即类别，条目必须绑定一个已存在的模板。只认 DB 行 —— 模板必须先通过
 * 管理接口或种子落库，接口不接收"内存模板"的 code（否则 items.template_id 无 FK 可指）。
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
 * 解析文件 role 的白名单规则（role 定义权在积木）
 *
 * 上传时 role 必须出现在**该条目模板绑定的积木 fileSlots.role** 中，
 * 或命中声明了 `allowCustomRoles: true` 的槽位（此时按该槽位的 mimes 白名单放行任意合法命名）：
 *   item.templateId → template_blocks → blocks.fileSlots → 匹配 role 的 mimes。
 * 这样 role 与 MIME 白名单都来自 DB，不再有 mime.js 预设闭集。
 *
 * @param {object} item 条目行（需含 templateId）
 * @param {string} role 上传的 role
 * @returns {Promise<{role: string, mimes: string[], slot: string, blockCode: string}>} 规则
 * @throws {Error} `INVALID_ROLE:` role 未被该条目模板的任何积木声明
 */
async function resolveRoleRule(item, role) {
  const roleName = String(role || '').trim();
  if (!roleName) throw new Error('INVALID_ROLE:role 必填');
  if (!/^[\u4e00-\u9fa5A-Za-z0-9_-]{1,32}$/.test(roleName)) {
    throw new Error('INVALID_ROLE:role 只能是中英文/数字/下划线/短横线（≤32 字）');
  }
  const templateId = Number(item?.templateId);
  if (!templateId) throw new Error('INVALID_ROLE:条目未绑定模板，无法确定文件 role');

  const [tbRows, blocksByCode] = await Promise.all([templateBlockDao.listByTemplate(templateId), loadBlocksByCode()]);
  // 模板积木位按 blockId 反查积木定义
  const blocksById = new Map([...blocksByCode.values()].map(b => [Number(b.id), b]));
  for (const tb of tbRows) {
    const block = blocksById.get(Number(tb.blockId));
    if (!block || !Array.isArray(block.fileSlots)) continue;
    for (const slot of block.fileSlots) {
      if (!slot) continue;
      const declared = String(slot.role || '').trim();
      const isDeclared = declared === roleName;
      // 槽位声明 allowCustomRoles（如文件积木）：命名合法的任意 role 都走该槽位的 mimes 白名单
      const isCustom = !isDeclared && slot.allowCustomRoles === true;
      if (!isDeclared && !isCustom) continue;
      const mimes = Array.isArray(slot.mimes) ? slot.mimes : [];
      return {
        role: roleName,
        mimes,
        slot: String(slot.slot || declared || roleName),
        blockCode: String(block.code || '')
      };
    }
  }
  throw new Error(`INVALID_ROLE:role "${roleName}" 未被该模板的积木声明（文件角色由积木 file_slots 定义）`);
}

/**
 * 归一 files 引用（§1.5 / §5.3：只接 role/slot/index，不接路径）
 *
 * file.service 已做魔数嗅探 + 积木 mimes 白名单 + sha256 去重，这里只保留引用字段；
 * `url` 一律服务端生成，丢弃客户端传入的 url（防路径穿越 / SSRF）。
 * role 合法性按该积木的 fileSlots.role 校验（role 定义权在积木）。
 *
 * @param {unknown} raw 原始 files 数组
 * @param {string} publicId 条目对外标识（生成 url 用）
 * @param {Array<object>} [fileSlots] 当前积木的 fileSlots（用于 role 白名单校验；空数组=不校验）
 * @returns {Array<{slot: string, role: string, index: number, name: string, mime: string, size: number, sha256?: string, url: string}>}
 */
function normalizeBlockFiles(raw, publicId, fileSlots = []) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error(`${INVALID}积木 files 必须是数组`);
  if (raw.length > 200) throw new Error(`${INVALID}积木 files 最多 200 项`);
  const slots = Array.isArray(fileSlots) ? fileSlots : [];
  const declaredRoles = new Set(slots.map(s => String(s?.role || '').trim()).filter(Boolean));
  const allowsCustom = slots.some(s => s?.allowCustomRoles === true);
  return raw.map((entry, idx) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`${INVALID}files[${idx}] 必须是对象`);
    }
    const role = String(entry.role || '')
      .trim()
      .slice(0, 32);
    if (!role) throw new Error(`${INVALID}files[${idx}].role 必填`);
    if (!/^[\u4e00-\u9fa5A-Za-z0-9_-]{1,32}$/.test(role)) {
      throw new Error(`${INVALID}files[${idx}].role 只能是中英文/数字/下划线/短横线（≤32 字）`);
    }
    if (declaredRoles.size && !allowsCustom && !declaredRoles.has(role)) {
      throw new Error(
        `${INVALID}files[${idx}].role "${role}" 未被该积木声明（可选：${[...declaredRoles].join(' / ')}）`
      );
    }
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
    const files = normalizeBlockFiles(rawFiles, publicId, hit.block.fileSlots);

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
 * 条目行 → 条目视图（标量字段）
 *
 * 类别用 `templateId`（新契约，取代 kind）。`files` / `blocks` / `collection` /
 * `permissions` 由 `buildItemDetail` 统一挂上，不在这里拼（避免同源字段出现两份）。
 * @param {object} row vault_items 行
 * @returns {object} 条目视图
 */
function toItemView(row) {
  return {
    publicId: row.publicId,
    templateId: row.templateId === null || row.templateId === undefined ? null : Number(row.templateId),
    title: row.title,
    summary: row.summary || '',
    collectionId: row.collectionId === null || row.collectionId === undefined ? null : Number(row.collectionId),
    tags: Array.isArray(row.tags) ? row.tags : [],
    visibility: row.visibility,
    reviewStatus: row.reviewStatus || 'pending',
    reviewNote: row.reviewNote || '',
    reviewedAt: row.reviewedAt || null,
    creatorId: row.creatorId === null || row.creatorId === undefined ? null : Number(row.creatorId),
    coverPosition: resolveCoverPosition(row.coverPosition),
    coverType: normalizeCoverType(row.coverType),
    fileCount: Number(row.fileCount || 0),
    totalBytes: Number(row.totalBytes || 0),
    accessCount: Number(row.accessCount || 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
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
 * 取条目并断言删除权限（§11 方案 C：`vault:item:delete` + 归属，管理员放行）
 * @param {{viewerId: number, roles?: string[], permissions?: object, publicId: string}} params
 * @returns {Promise<object>} 条目行
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function loadDeletable({ viewerId, roles = [], permissions, publicId }) {
  const row = await itemDao.findByPublicId(String(publicId || ''));
  if (!row) throw new Error('NOT_FOUND:资源不存在');
  if (!canDelete({ viewerId, roles, permissions }, row)) throw new Error('FORBIDDEN:无权删除该资源');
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
 * 检索结果摘要投影（列表卡片用）
 *
 * 与详情视图 `toItemView` 分开：列表只下发卡片实际渲染的字段，
 * `creatorId` / `accessCount` / `totalBytes` / `createdAt` 等内部口径留在详情里，
 * 不在每页 24 条的摘要里重复。
 *
 * @param {object} row vault_items 行
 * @param {number} viewerId 当前查看者主键
 * @returns {object} 检索摘要视图（cover 由 attachCovers 补）
 */
function toSearchItemView(row, viewerId) {
  return {
    publicId: row.publicId,
    templateId: row.templateId === null || row.templateId === undefined ? null : Number(row.templateId),
    title: row.title,
    summary: row.summary || '',
    collectionId: row.collectionId === null || row.collectionId === undefined ? null : Number(row.collectionId),
    tags: Array.isArray(row.tags) ? row.tags : [],
    visibility: row.visibility,
    fileCount: Number(row.fileCount || 0),
    mine: Number(row.creatorId || 0) === Number(viewerId || 0),
    updatedAt: row.updatedAt,
    cover: null
  };
}

/** 列表卡片的封面角色优先级：服务端选好，前端不再各写一套 */
const COVER_ROLE_PRIORITY = ['cover', 'preview', 'thumb'];

/**
 * 给检索摘要批量补 `cover`（列表卡片封面：`{ role, type, url, position } | null`）
 *
 * 文件行与条目是 1:N，单次 `fileDao.findByItemIds` 批量取回后按 itemId 分组，
 * 避免每条目各查一次。按 `cover > preview > thumb` 选第一个有文件的 role：
 *   · `cover_type` 有值（正常链路）→ 按显式类型描述，不做推断；
 *   · `cover_type` 为空（历史数据）→ 兜底按文件形态推断一次。
 * `position` 来自条目列 `cover_position`（归一化为 `"X% Y%"`，空回落 `"50% 50%"`），
 * 只对图片型封面有意义（HTML 封面渲染端不应用）。
 *
 * 只用于 `/search`；`/manifest` 需要完整 `roles` 列表供 AI 拼文件地址，仍走 attachFileFlags。
 *
 * @param {object[]} rows 条目行（需含 id / publicId / coverType）
 * @param {object[]} views 已组装好的检索摘要（与 rows 一一对应）
 * @returns {Promise<object[]>} 带 cover 的视图
 */
async function attachCovers(rows, views) {
  if (!rows.length) return views;
  const files = await fileDao.findByItemIds(rows.map(row => row.id));
  const grouped = new Map();
  for (const file of files) {
    const key = Number(file.itemId);
    const byRole = grouped.get(key) || new Map();
    const role = String(file.role || '');
    // 同一 role 多张时只记第一行（findByItemIds 按 itemId/role/id 升序，首行 id 最小）
    if (role && !byRole.has(role)) byRole.set(role, file);
    grouped.set(key, byRole);
  }
  return Promise.all(
    views.map(async (view, index) => {
      const byRole = grouped.get(Number(rows[index].id));
      let cover = null;
      if (byRole) {
        for (const role of COVER_ROLE_PRIORITY) {
          const first = byRole.get(role);
          if (!first) continue;
          cover = await describeCoverFileWithMeta(
            first,
            rows[index].publicId,
            normalizeCoverType(rows[index].coverType)
          );
          if (cover) cover = { ...cover, position: resolveCoverPosition(rows[index].coverPosition) };
          break;
        }
      }
      return { ...view, cover };
    })
  );
}

/**
 * 给条目摘要批量补 `roles` / `coverIsHtml`（manifest 用：AI 据此拼 /files/{role}）
 *
 * 文件行与条目是 1:N，单次 `fileDao.findByItemIds` 批量取回后按 itemId 分组，
 * 避免每条目各查一次。`roles` 是文件角色去重后的有序列表；`coverIsHtml` 表示
 * cover 文件是否为自包含 HTML（按 MIME 或 `.html` 后缀判定，替代已删除的 meta 标记）。
 *
 * @param {object[]} rows 条目行（需含 id）
 * @param {object[]} views 已组装好的对外视图（与 rows 一一对应）
 * @returns {Promise<object[]>} 带 roles / coverIsHtml 的视图
 */
async function attachFileFlags(rows, views) {
  if (!rows.length) return views;
  const files = await fileDao.findByItemIds(rows.map(row => row.id));
  const grouped = new Map();
  for (const file of files) {
    const key = Number(file.itemId);
    const entry = grouped.get(key) || { roles: [], coverIsHtml: false };
    const role = String(file.role || '');
    if (role && !entry.roles.includes(role)) entry.roles.push(role);
    if (role === 'cover' && !entry.coverIsHtml) {
      entry.coverIsHtml = file.mime === 'text/html' || /\.html?$/i.test(String(file.name || ''));
    }
    grouped.set(key, entry);
  }
  return views.map((view, index) => {
    const entry = grouped.get(Number(rows[index].id)) || { roles: [], coverIsHtml: false };
    return { ...view, roles: entry.roles, coverIsHtml: entry.coverIsHtml };
  });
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
 * 组装完整条目详情视图（GET / POST / PATCH / publish 唯一形状：`{ item }`）
 *
 * 条目内容全部收进 `item`，顶层不再重复 `files` / `blocks`：
 *   · `files`：条目级文件视图（`vault_files`，含 size/sha256/width/height/url）
 *   · `blocks`：积木位数据；每项的 `files` 是槽位引用（`block_values.files`），
 *     与条目级 `files` 不同源 —— 两个 `files` 同名但粒度不同，勿混用
 *   · `collection`：所属集合摘要 `{ id, name, depth }` 或 `null`
 *   · `permissions`：`{ owned }` 最小对象归属判据（能力看 /permissions 权限码）
 *
 * @param {object} row vault_items 行
 * @param {{viewerId?: number, roles?: string[], permissions?: object}} ctx 会话上下文
 * @returns {Promise<{item: object}>} 详情负载
 */
async function buildItemDetail(row, ctx = {}) {
  const files = await listFileViews(row);
  const values = await blockValueDao.listByItem(row.id);
  const blocks = await toBlockViews(row.id, values);
  let collection = null;
  if (row.collectionId !== null && row.collectionId !== undefined) {
    const found = await collectionDao.findById(row.collectionId);
    if (found) collection = { id: Number(found.id), name: found.name, depth: Number(found.depth || 0) };
  }
  return {
    item: {
      ...toItemView(row),
      files,
      blocks,
      collection,
      permissions: loadAccess(ctx, row)
    }
  };
}

/**
 * 新建条目（items + block_values 同事务）
 *
 * @param {{ownerId: number, roles?: string[], permissions?: object, input: object}} params
 * @returns {Promise<{item: object}>} 新建后的完整条目详情（含 publicId）
 * @throws {Error} `INVALID_PARAM:` / `FORBIDDEN:` / `NOT_FOUND:`
 */
async function createItem({ ownerId: creatorId, roles = [], permissions, input }) {
  const creator = Number(creatorId);
  if (!Number.isInteger(creator) || creator <= 0) throw new Error('FORBIDDEN:当前凭证没有用户身份');
  if (!canWrite({ viewerId: creator, roles, permissions }, null)) {
    throw new Error('FORBIDDEN:需要创作者权限才能新建条目（vault:item:write）');
  }
  // 权益配额：按会员档限制可创建条目数（maxItems=0 表示不限）。管理员檔通常不限。
  const ent = entitlementSnapshot({ roles });
  if (ent.maxItems > 0) {
    const used = await itemDao.count({ creatorId: creator, deletedAt: null });
    if (used >= ent.maxItems) {
      throw new Error(`FORBIDDEN:条目数已达当前会员档上限（${ent.maxItems} 条），升级会员或清理后可继续`);
    }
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
  // 权益可见性上限：普通会员仅 public、vip 至多 vip_only、管理员不限（maxVisibility 的真实校验）
  if (!canPublishVisibility({ roles }, visibility)) {
    throw new Error(`FORBIDDEN:当前会员档不能发布 ${visibility} 可见性的条目，请降低可见性或升级会员`);
  }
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
        reviewStatus: visibility === 'admin_only' ? 'pending' : 'approved',
        reviewNote: '',
        coverPosition: normalizeCoverPosition(input?.coverPosition),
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
  await catalogSnapshot.invalidate();
  return buildItemDetail(row, { viewerId: creator, roles, permissions });
}

/**
 * 更新条目（元数据 + 可选积木位局部更新，同事务）
 *
 * @param {{ownerId: number, roles?: string[], permissions?: object, publicId: string, input: object}} params
 * @returns {Promise<{item: object}>} 更新后的完整条目详情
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
  if (input?.coverPosition !== undefined) patch.coverPosition = normalizeCoverPosition(input.coverPosition);
  if (input?.coverType !== undefined) patch.coverType = normalizeCoverType(input.coverType);
  if (input?.visibility !== undefined) {
    const visibility = normalizeVisibility(input.visibility);
    if (!canPublishVisibility({ roles }, visibility)) {
      throw new Error(`FORBIDDEN:当前会员档不能发布 ${visibility} 可见性的条目，请降低可见性或升级会员`);
    }
    patch.visibility = visibility;
    // 改为 admin_only 时进入待审核；改为其它可见性视为已通过
    if (visibility === 'admin_only') {
      patch.reviewStatus = 'pending';
      patch.reviewNote = '';
      patch.reviewedBy = null;
      patch.reviewedAt = null;
    } else {
      patch.reviewStatus = 'approved';
    }
  }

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

  await catalogSnapshot.invalidate();
  const fresh = await itemDao.findById(row.id);
  return buildItemDetail(fresh, { viewerId, roles, permissions });
}

/**
 * 取详情（含 files + blocks + collection + permissions；§6 去掉 missingRequiredRoles）
 *
 * @param {{viewerId: number, roles?: string[], permissions?: object, publicId: string}} params
 * @returns {Promise<{item: object}>} 详情负载（files/blocks/collection/permissions 均在 item 内）
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function getByPublicId({ viewerId, roles = [], permissions, publicId }) {
  const row = await loadReadable({ viewerId, roles, publicId });
  // 累计访问量：DB 原子 +1（`/search?sort=featured` 按 access_count 排序用）
  void itemDao.incrementAccessCount(row.id).catch(err => log.warn(`条目 ${publicId} 访问量递增失败`, err));
  return buildItemDetail(row, { viewerId, roles, permissions });
}

/**
 * 组装资源消费提示词（GET /items/:publicId/ai-prompt）
 *
 * 复用详情链路读条目 + 模板 + 绑定积木定义，交给 `vault/docs/resource-guide.js`
 * 生成自包含提示词全文（含 publicId / API 形态 / 各积木 specPrompt）。
 * 读权限与详情接口同口径（loadReadable：visibility + 会员档）。
 *
 * @param {{baseUrl: string, viewerId: number, roles?: string[], publicId: string}} params
 * @returns {Promise<{publicId: string, prompt: string}>} 提示词负载
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function buildAiPrompt({ baseUrl, viewerId, roles = [], publicId }) {
  const row = await loadReadable({ viewerId, roles, publicId });
  const detail = await buildItemDetail(row, { viewerId, roles });
  const template = row.templateId ? await templateDao.findById(row.templateId).catch(() => null) : null;
  // 模板绑定积木位 → 按 blockId 反查积木定义（与 toBlockViews 同一路径）
  const tbRows = row.templateId ? await templateBlockDao.listByTemplate(row.templateId) : [];
  const blocksByCode = await loadBlocksByCode();
  const blocksById = new Map([...blocksByCode.values()].map(b => [Number(b.id), b]));
  const blockDocs = tbRows
    .map(tb => blocksById.get(Number(tb.blockId)))
    .filter(Boolean)
    .map(block => ({
      code: String(block.code || ''),
      name: String(block.name || block.code || ''),
      specPrompt: block.specPrompt,
      fieldSchema: block.fieldSchema,
      fileSlots: block.fileSlots
    }));
  const { buildResourcePrompt } = await import('../../../../vault/docs/resource-guide.js');
  const prompt = buildResourcePrompt({ baseUrl, item: detail.item, template, blockDocs });
  return { publicId: row.publicId, prompt };
}

/**
 * 组合检索 where（search / manifest 共用；§6：kind → templateId）
 *
 * @param {{roles?: string[], filter?: object}} params
 * @returns {object} Sequelize where
 */
function buildWhere({ roles = [], filter = {} }) {
  const and = [];
  // 🔴 软删行必须排除：模型未设 paranoid，Sequelize 不会自动过滤 deletedAt。
  //    漏掉这条 → 已删条目仍出现在列表/检索里，用户看到"删不掉"的幽灵条目。
  and.push({ deletedAt: null });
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
  const views = rows.map(row => toSearchItemView(row, viewerId));
  return { rows: await attachCovers(rows, views), total, page, pageSize };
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
  const views = rows.map(row => ({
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
  const items = await attachFileFlags(rows, views);
  return { items, total: items.length, truncated: rows.length >= MANIFEST_LIMIT };
}

/**
 * 发布：visibility='public'（§6 不再返回 missingRequiredRoles）
 * @param {{ownerId: number, roles?: string[], permissions?: object, publicId: string}} params
 * @returns {Promise<{item: object}>} { item }
 */
async function publish({ ownerId: viewerId, roles = [], permissions, publicId }) {
  const row = await loadOwned({ viewerId, roles, permissions, publicId });
  await itemDao.updateById(row.id, {
    visibility: 'public',
    reviewStatus: 'approved',
    reviewedBy: viewerId,
    reviewedAt: new Date(),
    updatedAt: new Date(),
    updatedBy: viewerId
  });
  const fresh = await itemDao.findById(row.id);
  log.info(`🌍 [Vault] 发布条目 ${row.publicId}`);
  await catalogSnapshot.invalidate();
  return buildItemDetail(fresh, { viewerId, roles, permissions });
}

/**
 * 软删条目（items + block_values 软删，最后清盘）
 * @param {{ownerId: number, roles?: string[], permissions?: object, publicId: string}} params
 * @returns {Promise<object>} { publicId, deletedAt, removedFiles }
 */
async function remove({ ownerId: viewerId, roles = [], permissions, publicId }) {
  const row = await loadDeletable({ viewerId, roles, permissions, publicId });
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
  await catalogSnapshot.invalidate();
  return { publicId: row.publicId, deletedAt: new Date().toISOString(), removedFiles: Number(removedFiles || 0) };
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
  buildItemDetail,
  requireUserId,
  loadOwned,
  loadDeletable,
  loadReadable,
  resolveRoleRule,
  recalculateStats,
  listFileViews,
  createItem,
  updateItem,
  getByPublicId,
  buildAiPrompt,
  search,
  manifest,
  publish,
  remove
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
  buildItemDetail,
  requireUserId,
  loadOwned,
  loadDeletable,
  loadReadable,
  resolveRoleRule,
  recalculateStats,
  listFileViews,
  createItem,
  updateItem,
  getByPublicId,
  buildAiPrompt,
  search,
  manifest,
  publish,
  remove,
  buildWhere
};
export default itemService;

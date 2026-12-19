/**
 * 藏宝阁集合服务（可无限下钻的树）
 *
 * 规则（`docs/architecture.md` §2.3 / §5）：
 *   · **层级不设业务上限**：`depth` 由父节点推导，不接受前端直传 —— 前端传 depth
 *     等于让"树有多深"由调用方决定，挪动一次就自相矛盾；
 *   · `MAX_DEPTH` 只是防成环脏数据的安全上限（32 层），正常浏览不会碰到；
 *   · **同级不能重名**：重名只会在树里造出两个点不开的孪生节点（DB 不建唯一键，
 *     理由见模型头注释）；挪动时要在**目标父节点下**重新判一次；
 *   · **有子节点或有条目的集合不许删**：删了父节点会让子树与条目变成孤儿，
 *     而"级联删除"会静默抹掉用户攒了很久的资源 —— 宁可让用户先自己搬。
 *
 * §11：分类树归平台、**全局唯一一棵**，所有用户共享只读。
 * 写操作由路由层 `vault:collection:write` 权限码把关（管理员/授权创作者）；
 * service 不再做 owner 归属断言（owner_id 恒为平台超管 id）。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { createLogger } from '../../../framework/support/log/index.js';
import collectionDao from '../dao/collection.dao.js';
import itemDao from '../dao/item.dao.js';
import { getPlatformOwnerId } from './access.service.js';
import { canRead } from './access.service.js';
import { normalizeCoverPosition, resolveCoverPosition } from '../utils/cover-position.js';

/** §11：集合树写权限码（与 permission/index.js#VAULT_PERMISSIONS.COLLECTION.WRITE 一致） */
const COLLECTION_WRITE_CODE = 'vault:collection:write';

/**
 * §11：集合树写权限复核（路由 requirePermission 之外的第二道闸）
 * 管理员（vault_admin / superadmin）恒可写；其余需持有 vault:collection:write 码。
 * @param {{roles?: string[], permissions?: object}} ctx 会话上下文
 * @returns {boolean}
 */
function canWriteCollection(ctx = {}) {
  const roles = new Set(Array.isArray(ctx.roles) ? ctx.roles : []);
  if (roles.has('vault_admin') || roles.has('superadmin')) return true;
  const allows = Array.isArray(ctx.permissions?.allows) ? ctx.permissions.allows : [];
  const denies = Array.isArray(ctx.permissions?.denies) ? ctx.permissions.denies : [];
  if (denies.includes(COLLECTION_WRITE_CODE) || denies.includes('vault:*')) return false;
  return allows.some(code => code === COLLECTION_WRITE_CODE || code === 'vault:*' || code === 'vault:collection:*');
}

const log = createLogger('app.vault.collection');

/** 集合名长度（模型列 STRING(100)） */
const NAME_MAX = 100;
/** 说明长度（模型列 STRING(500)） */
const DESCRIPTION_MAX = 500;
/** 封面内容上限（列是 MEDIUMTEXT；HTML 片段可塞压缩后的图片 data URL，又不至于让单节点撑爆树响应） */
const COVER_MAX = 400_000;
/** Markdown 文档上限（列是 MEDIUMTEXT；和封面同规格，文档通常远小于此，仅防单节点撑爆树响应） */
const DOC_MD_MAX = 400_000;
/** 安全上限（32 层）：只防成环脏数据递归爆栈，不是业务层级限制（与前端 tree.ts 对齐） */
const MAX_DEPTH = 32;

/**
 * 归一集合名
 * @param {unknown} value 原始值
 * @returns {string} 去空白的名字
 * @throws {Error} `INVALID_PARAM:` 为空或过长
 */
function normalizeName(value) {
  const name = String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!name) throw new Error('INVALID_PARAM:集合名不能为空');
  if (name.length > NAME_MAX) throw new Error(`INVALID_PARAM:集合名不能超过 ${NAME_MAX} 字`);
  return name;
}

/**
 * 归一集合封面内容（URL 或 HTML 片段，二合一）
 *
 * cover 现在同时承担两种封面：
 *   · http(s) URL —— 外链 / 条目文件引用，前端用 <img> 渲染；
 *   · HTML 片段 —— 自包含 CSS/JS，前端在 sandbox iframe（allow-scripts，无
 *     allow-same-origin）里跑，脚本能动但拿不到父页 cookie/DOM，故这里不做标签
 *     白名单过滤（会破坏合法动效），只限长度。
 * 其余协议（javascript: / data: 等）一律丢弃。
 *
 * @param {unknown} value 原始值
 * @returns {string} URL / HTML / 空串
 */
function normalizeCover(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  // URL：保留原校验（500 上限）
  if (/^https?:\/\/[^\s"'<>]+$/i.test(raw)) return raw.slice(0, 500);
  // HTML 片段：必须以 < 开头才算（避免把普通文本当 HTML 写进去）
  if (raw.startsWith('<')) return raw.slice(0, COVER_MAX);
  return '';
}

/**
 * 归一集合 Markdown 文档
 *
 * 🔴 这里**不 trim**：Markdown 的行首缩进（代码块 / 嵌套列表）和结尾换行是有语义的，
 *    trim 掉会破坏排版。只限长度——渲染端（前端 markdown.ts）先转义 HTML 实体再解析，
 *    安全边界在渲染端划，这里不做标签过滤（那会误伤合法的代码示例）。
 *
 * @param {unknown} value 原始值
 * @returns {string} 归一后的 Markdown（超长截断）
 */
function normalizeDocMd(value) {
  return String(value ?? '').slice(0, DOC_MD_MAX);
}

/**
 * 取集合（§11：全局唯一树，不再校验个人归属）
 *
 * 写权限由路由层的 `vault:collection:write` 权限码把关；service 只负责存在性校验。
 *
 * @param {number|string} _ownerId 兼容参数（当前用户），忽略
 * @param {number|string} id 集合主键
 * @returns {Promise<object>} 集合行
 * @throws {Error} `NOT_FOUND:`
 */
async function loadOwned(_ownerId, id) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) throw new Error('NOT_FOUND:集合不存在');
  const row = await collectionDao.findById(numericId);
  if (!row) throw new Error('NOT_FOUND:集合不存在');
  return row;
}

/**
 * 同级重名检查
 *
 * @param {{ownerId: number, parentId: number|null, name: string, excludeId?: number}} params 参数
 * @returns {Promise<void>}
 * @throws {Error} `CONFLICT:`
 */
async function assertNameFree({ ownerId, parentId, name, excludeId = 0 }) {
  const siblings = await collectionDao.listChildren(ownerId, parentId);
  const clash = siblings.find(row => String(row.name).trim() === name && Number(row.id) !== Number(excludeId || 0));
  if (clash) throw new Error(`CONFLICT:同一级下已有同名集合「${name}」`);
}

/**
 * 判断 target 是否在 root 的子树里（挪动时防止把节点挂到自己的后代下）
 *
 * @param {object[]} rows 该用户全部集合行
 * @param {number} rootId 被挪动的节点
 * @param {number} targetId 目标父节点
 * @returns {boolean} 是否成环
 */
function isDescendant(rows, rootId, targetId) {
  if (!targetId) return false;
  const byId = new Map(rows.map(row => [Number(row.id), row]));
  let cursor = byId.get(Number(targetId));
  let guard = 0;
  while (cursor && guard < rows.length + 1) {
    if (Number(cursor.id) === Number(rootId)) return true;
    if (cursor.parentId === null || cursor.parentId === undefined) return false;
    cursor = byId.get(Number(cursor.parentId));
    guard += 1;
  }
  return false;
}

/**
 * 计算某节点子树的最大相对高度（叶子为 0）
 * @param {object[]} rows 该用户全部集合行
 * @param {number} rootId 根节点
 * @returns {number} 相对高度
 */
function subtreeHeight(rows, rootId) {
  const childrenByParent = new Map();
  for (const row of rows) {
    const key = row.parentId === null || row.parentId === undefined ? 'root' : String(row.parentId);
    if (!childrenByParent.has(key)) childrenByParent.set(key, []);
    childrenByParent.get(key).push(row);
  }
  const walk = (id, depth) => {
    const children = childrenByParent.get(String(id)) || [];
    if (children.length === 0) return depth;
    return Math.max(...children.map(child => walk(Number(child.id), depth + 1)));
  };
  return walk(Number(rootId), 0);
}

/**
 * 解析父节点并推导 depth
 *
 * @param {number} ownerId 归属用户
 * @param {unknown} parentId 父集合（null / '' 表示根）
 * @returns {Promise<{parentId: number|null, depth: number}>} 父与层级
 * @throws {Error} `NOT_FOUND:` / `VALIDATION`（`INVALID_PARAM:`）
 */
async function resolveParent(ownerId, parentId) {
  if (parentId === undefined || parentId === null || parentId === '') return { parentId: null, depth: 0 };
  const parent = await loadOwned(ownerId, parentId);
  const depth = Number(parent.depth || 0) + 1;
  if (depth > MAX_DEPTH) throw new Error(`INVALID_PARAM:层级超过安全上限（${MAX_DEPTH + 1} 层），不能再往下建`);
  return { parentId: Number(parent.id), depth };
}

/**
 * 组装整棵树
 *
 * 每节点 `itemCount` = **当前会话可见的子树合计**（直属 + 全部后代），
 * 按 `visibility` 经 `canRead(visibility, roles)` 过滤 —— 与 `/catalog` 快照 totals
 * 同一口径：公开/未登录用户不会把仅 VIP/管理员可见的条目算进去。
 *
 * @param {{ownerId: number, roles?: string[]}} params 参数
 * @returns {Promise<object[]>} 根节点数组（children 递归）
 */
async function tree({ ownerId, roles = [] }) {
  const owner = Number(ownerId);
  const rows = await collectionDao.listByOwner(owner);

  /*
   * 🔴 计数一律实时从 vault_items 聚合，不读集合行的 item_count 冗余列。
   *    实测冗余列漂移：前端开发/组件的 item_count 残留 1，而条目实际挂在
   *    版式(14)与动效(17) 上，导致侧栏「组件」显示 2、「前端开发」显示 7。
   *    itemCount 最终 = **子树合计**（直属 + 全部后代），前端直接读、不再递归求和。
   */
  const grouped = await itemDao.countGroupByCollection(owner);
  const ownCount = new Map();
  for (const row of grouped) {
    // 旧 mock / 历史行缺 visibility 时按 public 兜底（与 canRead 默认档一致）
    if (!canRead(row.visibility ?? 'public', roles)) continue;
    if (row.collectionId === null || row.collectionId === undefined) continue;
    const id = Number(row.collectionId);
    ownCount.set(id, (ownCount.get(id) ?? 0) + Number(row.count || 0));
  }

  const byId = new Map();
  for (const row of rows) {
    byId.set(Number(row.id), {
      id: Number(row.id),
      parentId: row.parentId === null || row.parentId === undefined ? null : Number(row.parentId),
      name: row.name,
      description: row.description || '',
      // 封面唯一真相源：cover（URL 或 HTML 片段）
      cover: String(row.cover || ''),
      coverPosition: resolveCoverPosition(row.coverPosition),
      docMd: row.docMd || '',
      depth: Number(row.depth || 0),
      sortOrder: Number(row.sortOrder || 0),
      itemCount: ownCount.get(Number(row.id)) ?? 0,
      children: []
    });
  }
  const roots = [];
  for (const node of byId.values()) {
    if (node.parentId === null) {
      roots.push(node);
      continue;
    }
    const parent = byId.get(node.parentId);
    // 脏数据（父节点已丢）按根节点处理：宁可多显示一层，也不要让整棵树消失
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  // itemCount = 子树合计：后序累加直属 + 全部后代，前端两处直接读这个数
  const accumulate = node => {
    let total = node.itemCount;
    for (const child of node.children) total += accumulate(child);
    node.itemCount = total;
    return total;
  };
  roots.forEach(accumulate);
  return roots;
}

/**
 * 新建集合
 *
 * @param {{ownerId: number, roles?: string[], permissions?: object, input: object}} params 参数
 * @returns {Promise<object>} 新建的集合（扁平视图）
 * @throws {Error} `FORBIDDEN:` / `INVALID_PARAM:` / `NOT_FOUND:` / `CONFLICT:`
 */
async function create({ ownerId, roles = [], permissions, input }) {
  if (!canWriteCollection({ roles, permissions }))
    throw new Error('FORBIDDEN:需要集合管理权限（vault:collection:write）');
  const owner = Number(ownerId);
  // §11：资产归属恒为平台超管（全局唯一树），写入者只是操作人。
  // 平台归属解析失败时回落当前用户，保证写入不中断（与 item.service 同口径）。
  const platformOwner = (await getPlatformOwnerId()) || owner;
  const name = normalizeName(input?.name);
  const { parentId, depth } = await resolveParent(owner, input?.parentId);
  await assertNameFree({ ownerId: owner, parentId, name });

  /*
   * 封面唯一真相源：cover（URL 或 HTML 片段），不再接受任何兼容入参。
   */
  const cover = normalizeCover(input?.cover);
  const row = await collectionDao.create({
    ownerId: platformOwner,
    parentId,
    name,
    description: String(input?.description || '')
      .trim()
      .slice(0, DESCRIPTION_MAX),
    cover,
    coverPosition: normalizeCoverPosition(input?.coverPosition),
    docMd: normalizeDocMd(input?.docMd),
    depth,
    sortOrder: Number.isInteger(Number(input?.sortOrder)) ? Number(input.sortOrder) : 0,
    itemCount: 0
  });
  log.info(`📁 [Vault] 新建集合 ${row.id}「${name}」depth=${depth} owner=${platformOwner} creator=${owner}`);
  return toView(row);
}

/**
 * 改集合（改名 / 改说明 / 排序 / 挪动）
 *
 * 挪动时三件事都要重判：目标父节点归属、成环、子树高度。
 *
 * @param {{ownerId: number, roles?: string[], permissions?: object, id: number|string, input: object}} params 参数
 * @returns {Promise<object>} 更新后的集合
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:` / `INVALID_PARAM:` / `CONFLICT:`
 */
async function update({ ownerId, roles = [], permissions, id, input }) {
  if (!canWriteCollection({ roles, permissions }))
    throw new Error('FORBIDDEN:需要集合管理权限（vault:collection:write）');
  const owner = Number(ownerId);
  const row = await loadOwned(owner, id);
  const patch = {};

  if (input?.name !== undefined) patch.name = normalizeName(input.name);
  if (input?.description !== undefined)
    patch.description = String(input.description || '')
      .trim()
      .slice(0, DESCRIPTION_MAX);
  // 封面唯一入口：cover
  if (input?.cover !== undefined) patch.cover = normalizeCover(input.cover);
  if (input?.coverPosition !== undefined) patch.coverPosition = normalizeCoverPosition(input.coverPosition);
  if (input?.docMd !== undefined) patch.docMd = normalizeDocMd(input.docMd);
  if (input?.sortOrder !== undefined) {
    const sortOrder = Number(input.sortOrder);
    if (!Number.isInteger(sortOrder)) throw new Error('INVALID_PARAM:sortOrder 必须是整数');
    patch.sortOrder = sortOrder;
  }

  let movedTo = null;
  if (input?.parentId !== undefined) {
    const currentParent = row.parentId === null || row.parentId === undefined ? null : Number(row.parentId);
    const { parentId, depth } = await resolveParent(owner, input.parentId);
    if (parentId !== currentParent) {
      const rows = await collectionDao.listByOwner(owner);
      if (isDescendant(rows, row.id, parentId)) throw new Error('INVALID_PARAM:不能把集合挪到它自己的子节点下');
      const height = subtreeHeight(rows, row.id);
      if (depth + height > MAX_DEPTH) {
        throw new Error(`INVALID_PARAM:层级超过安全上限（${MAX_DEPTH + 1} 层），该集合的子树挪过去会超限`);
      }
      patch.parentId = parentId;
      patch.depth = depth;
      movedTo = parentId;
      // 子树内所有节点的 depth 都要跟着平移
      const delta = depth - Number(row.depth || 0);
      if (delta !== 0) await shiftSubtreeDepth(rows, row.id, delta);
    }
  }

  if (patch.name !== undefined || movedTo !== null) {
    const targetParent =
      movedTo !== null ? movedTo : row.parentId === null || row.parentId === undefined ? null : Number(row.parentId);
    await assertNameFree({
      ownerId: owner,
      parentId: targetParent,
      name: patch.name ?? row.name,
      excludeId: row.id
    });
  }

  if (Object.keys(patch).length > 0) await collectionDao.updateById(row.id, patch);
  return toView(await collectionDao.findById(row.id));
}

/**
 * 子树 depth 平移（挪动集合后子孙的 depth 必须一致，否则「三层上限」判据会失真）
 * @param {object[]} rows 该用户全部集合行（挪动前的快照）
 * @param {number} rootId 被挪动的节点
 * @param {number} delta 层级差
 * @returns {Promise<void>}
 */
async function shiftSubtreeDepth(rows, rootId, delta) {
  const childrenByParent = new Map();
  for (const row of rows) {
    const key = row.parentId === null || row.parentId === undefined ? 'root' : String(row.parentId);
    if (!childrenByParent.has(key)) childrenByParent.set(key, []);
    childrenByParent.get(key).push(row);
  }
  const queue = [...(childrenByParent.get(String(rootId)) || [])];
  while (queue.length > 0) {
    const node = queue.shift();
    await collectionDao.updateById(node.id, { depth: Number(node.depth || 0) + delta });
    queue.push(...(childrenByParent.get(String(node.id)) || []));
  }
}

/**
 * 删集合（有子节点或有条目时拒删）
 *
 * @param {{ownerId: number, roles?: string[], permissions?: object, id: number|string}} params 参数
 * @returns {Promise<{id: number, removed: boolean}>} 结果
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:` / `CONFLICT:`
 */
async function remove({ ownerId, roles = [], permissions, id }) {
  if (!canWriteCollection({ roles, permissions }))
    throw new Error('FORBIDDEN:需要集合管理权限（vault:collection:write）');
  const owner = Number(ownerId);
  const row = await loadOwned(owner, id);

  const children = await collectionDao.countChildren(owner, row.id);
  if (children > 0) throw new Error('CONFLICT:该集合下还有子集合，请先删空或挪走');

  // itemCount 是冗余列，删前必须回查真数：计数漂移时也不能放行。
  // §11：status 列已删除，软删行按 deleted_at 排除，这里只数未软删的条目。
  const items = await itemDao.count({ collectionId: Number(row.id), deletedAt: null });
  if (items > 0) throw new Error('CONFLICT:该集合下还有条目，请先把它们挪到别的集合');

  await collectionDao.removeById(row.id);
  log.info(`🗑️ [Vault] 删除集合 ${row.id}「${row.name}」`);
  return { id: Number(row.id), removed: true };
}

/**
 * 集合行 → 扁平视图
 * @param {object} row 集合行
 * @returns {object} 视图
 */
function toView(row) {
  return {
    id: Number(row.id),
    parentId: row.parentId === null || row.parentId === undefined ? null : Number(row.parentId),
    name: row.name,
    description: row.description || '',
    cover: String(row.cover || ''),
    coverPosition: resolveCoverPosition(row.coverPosition),
    docMd: row.docMd || '',
    depth: Number(row.depth || 0),
    sortOrder: Number(row.sortOrder || 0),
    itemCount: Number(row.itemCount || 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

const collectionService = {
  NAME_MAX,
  DESCRIPTION_MAX,
  COVER_MAX,
  DOC_MD_MAX,
  MAX_DEPTH,
  tree,
  create,
  update,
  remove,
  toView,
  loadOwned
};

export { NAME_MAX, DESCRIPTION_MAX, COVER_MAX, DOC_MD_MAX, MAX_DEPTH, tree, create, update, remove, toView, loadOwned };
export default collectionService;

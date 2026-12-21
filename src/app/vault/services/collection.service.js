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
 * 写操作由路由层 `requirePermission`（`vault:collection:write` 或 `vault:item:write`）
 * 先过一道，service 再按 `canManage` 复核：
 *   · 管理员（vault_admin / superadmin）与持 `vault:collection:write` 者：可管全部节点；
 *   · 创作者（vault:item:write）：只能改/删自己创建的集合（created_by = 当前用户），
 *     新建时 `created_by` 记为操作人；无归属的历史/平台节点仅管理员或集合写码可管。
 * service 不再做 owner 归属断言（owner_id 恒为平台超管 id）。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { createLogger } from '../../../framework/support/log/index.js';
import collectionDao from '../dao/collection.dao.js';
import fileDao from '../dao/file.dao.js';
import itemDao from '../dao/item.dao.js';
import { getPlatformOwnerId } from './access.service.js';
import { canRead, canManage, isAdmin, toAccessCtx } from './access.service.js';
import { normalizeCoverPosition, resolveCoverPosition } from '../utils/cover-position.js';
import { normalizeCoverType } from './cover-source.js';
import storageService from './storage.service.js';
import { sniffMime } from '../utils/mime.js';

/** §11：集合树写权限码（与 permission/index.js#VAULT_PERMISSIONS.COLLECTION.WRITE 一致） */
const COLLECTION_WRITE_CODE = 'vault:collection:write';

/**
 * §11：集合树写权限复核（路由 requirePermission 之外的第二道闸）
 * 管理员（vault_admin / superadmin）与持 `vault:collection:write` 码者恒可写；
 * 创作者（`vault:item:write`）新建放行，改/删需节点 `created_by` 为本人（row 传入时校验）。
 *
 * @param {{roles?: string[], permissions?: object, viewerId?: number}} ctx 会话上下文
 * @param {object|null} [row] 已有集合行（取 createdBy）；新建传 null
 * @returns {boolean}
 */
function canWriteCollection(ctx = {}, row = null) {
  return canManage(toAccessCtx(ctx), COLLECTION_WRITE_CODE, row);
}

/**
 * 封面修改权限（2026-12-19 拍板）：**只有作者（created_by 本人）和管理员能改**。
 *
 * 与树结构写权限（canWriteCollection）分开：持 `vault:collection:write` 码的
 * 非作者创作者可以整理树（挪动 / 改名），但**不能动别人集合的封面** ——
 * 封面是对外展示的门面，随意换等于篡改别人的内容。
 *
 * @param {{roles?: string[], permissions?: object, viewerId?: number}} ctx 会话上下文
 * @param {object|null} row 已有集合行（取 createdBy）
 * @returns {boolean}
 */
function canEditCover(ctx = {}, row = null) {
  const viewer = toAccessCtx(ctx);
  if (isAdmin(viewer)) return true;
  const creator = Number(row?.createdBy || 0);
  return creator > 0 && creator === Number(viewer.viewerId || 0);
}

const log = createLogger('app.vault.collection');

/** 集合名长度（模型列 STRING(100)） */
const NAME_MAX = 100;
/** 说明长度（模型列 STRING(500)） */
const DESCRIPTION_MAX = 500;
/** 封面内容上限（列是 MEDIUMTEXT；HTML 片段可塞压缩后的图片 data URL，又不至于让单节点撑爆树响应） */
const COVER_MAX = 400_000;
/**
 * 集合封面「上传图片」的内部引用前缀（`vaultfile:` + 存储路径）
 *
 * 集合封面历史上只存 URL / HTML 文本；支持真图片上传后，cover 列存的是
 * `vaultfile:storage/vault/u/<ownerId>/collection-<id>/cover-<sha8>.<ext>` 这种
 * **内部引用**——只在 DB 与 service 内部流转，下发前由 `resolveCoverOut` 翻译成
 * `GET /collections/:id/cover?v=<updatedAt>` 的读流地址，前端永远见不到这个前缀。
 */
const VAULTFILE_PREFIX = 'vaultfile:';
/**
 * 上传集合封面图片的体积上限（前端压缩后仍超就拒收；封面是小图预览，不该有大文件）
 */
const COVER_FILE_MAX = 2 * 1024 * 1024;
/**
 * 集合封面允许的 MIME 闭集（嗅探后精确匹配）
 *
 * 🔴 故意**不含 image/svg+xml**：SVG 是文本可嵌 `<script>`，读流路由 inline 下发时
 *    用户直接导航打开该 URL 就是存储型 XSS（`<img src>` 上下文虽禁脚本，挡不住
 *    「复制链接新标签打开」）。要矢量图请用图片 URL 形态（外链由各图床自行管控）。
 *    前端 GIF/SVG 原样上传的策略对集合封面上传会被这里拦下并给出明确提示。
 */
const COVER_FILE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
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
 * 归一集合封面内容（URL / HTML 片段，客户端入参只收这两种）
 *
 * cover 现在同时承担三种封面：
 *   · http(s) URL —— 外链，前端用 <img> 渲染；
 *   · HTML 片段 —— 自包含 CSS/JS，前端在 sandbox iframe（allow-scripts，无
 *     allow-same-origin）里跑，脚本能动但拿不到父页 cookie/DOM，故这里不做标签
 *     白名单过滤（会破坏合法动效），只限长度；
 *   · `vaultfile:` 内部引用 —— 上传的真图片文件，**只由 `saveCoverFile` 在服务端
 *     生成**（落盘成功后写入）。
 *
 * 🔴 客户端 PATCH 传来的 `vaultfile:` 引用一律丢弃（归一为空串）：引用指向盘上
 *    真实文件，接受它 = 让客户端指定「下次换封面删哪个文件」——可以构造指向别的
 *    集合目录的路径，把人家正在用的封面删掉（路径穿越被 `read()` 的前缀校验挡住，
 *    但同应用内的跨集合删除挡不住）。要换上传图片请走 multipart 上传路由。
 * 其余协议（javascript: / data: 等）一律丢弃。
 *
 * @param {unknown} value 原始值（客户端输入）
 * @returns {string} URL / HTML / 空串（引用等非法形态一律归空）
 */
function normalizeCover(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  // 🔴 内部引用不是客户端可写的形态：直接丢弃，绝不让外部指定盘上文件路径
  if (raw.startsWith(VAULTFILE_PREFIX)) return '';
  // URL：保留原校验（500 上限）
  if (/^https?:\/\/[^\s"'<>]+$/i.test(raw)) return raw.slice(0, 500);
  // HTML 片段：必须以 < 开头才算（避免把普通文本当 HTML 写进去）
  if (raw.startsWith('<')) return raw.slice(0, COVER_MAX);
  return '';
}

/**
 * 从 cover 值里取出内部引用的存储路径（非引用形态返回 null）
 * @param {string} cover cover 列值
 * @returns {string|null} storage_path（相对仓库根）或 null
 */
function vaultfilePathOf(cover) {
  const raw = String(cover || '');
  return raw.startsWith(VAULTFILE_PREFIX) ? raw.slice(VAULTFILE_PREFIX.length) : null;
}

/**
 * 判断某个 storage_path 是否仍被其他封面引用（当前行除外）
 *
 * 内容寻址命名（role-sha256 前 8 位）意味着「同内容的图」在盘上是同一份文件：
 * 集合 A 和集合 B 传同一张图 → 同一 storage_path。删旧引用前必须确认没有**其他
 * 行**（其他集合的 cover、条目的 vault_files）还指着它，否则会把人家正在用的
 * 文件删掉 —— 这就是「防止在别的地方正在使用然后被删除」的判据。
 *
 * @param {string} storagePath 相对仓库根的存储路径
 * @param {object} exclude 当前行（自身引用不算「在用」）
 * @returns {Promise<boolean>} 是否仍被引用
 */
async function coverPathInUseElsewhere(storagePath, exclude = null) {
  // 1. 其他集合的 cover 列（同路径引用）
  const others = await collectionDao.countCoverRef(storagePath, exclude ? Number(exclude.id) : 0);
  if (others > 0) return true;
  // 2. 条目 vault_files 行（内容寻址空间共享，路径前缀不同一般不撞；查一次不贵）
  const fileRows = await fileDao.countByStoragePath(storagePath);
  return fileRows > 0;
}

/**
 * 删掉旧 cover 引用指向的盘上文件（仍被其他行引用时跳过）
 *
 * 删失败不抛：盘文件可能已丢（ENOENT），抛错只会堵住保存链路。
 *
 * @param {string} cover 旧 cover 值
 * @param {object} exclude 当前行（自身引用不算「在用」）
 * @returns {Promise<void>}
 */
async function removeCoverFile(cover, exclude = null) {
  const storagePath = vaultfilePathOf(cover);
  if (!storagePath) return;
  // 🔴 先确认没有别的行在用同一份盘文件（内容寻址下同图共享一份），再删
  if (await coverPathInUseElsewhere(storagePath, exclude)) {
    log.dev(`♻️ [Vault] 封面文件仍被其他行引用，跳过删除: ${storagePath}`);
    return;
  }
  await storageService.remove(storagePath);
}

/**
 * 上传集合封面图片（嗅探 → 闭集白名单 → 落盘 → 返回内部引用；不删旧文件）
 *
 * 文件落 `u/<ownerId>/collection-<id>/cover-<sha8>.<ext>`，与条目文件同一存储规则
 * （内容寻址、服务端嗅探定 mime 与扩展名、不信客户端 Content-Type）。
 *
 * 🔴 重复上传幂等：同内容 → 同 sha → 同路径，`storage.save` 不重复写盘，返回的
 *    引用与当前相同 —— DB 写回相同值，旧盘文件因「仍被本行引用」绝不删除。
 *
 * 🔴 本函数**不删旧文件**：先落新盘文件 → 写 DB → 再删旧（`updateCoverFile` 编排）。
 *    顺序反了（先删后写）会让「DB 写失败」的失败态变成「旧封面文件没了」的破图态。
 *
 * @param {object} params 参数
 * @param {object} params.row 集合行（需含 id / ownerId）
 * @param {Buffer} params.buffer 图片内容
 * @param {string} [params.clientMime] 客户端声明 MIME（仅日志）
 * @returns {Promise<{reference: string, deduped: boolean}>} 内部引用与是否与当前封面同内容
 * @throws {Error} `INVALID_PARAM:` / `FILE_TOO_LARGE:` / `MIME_NOT_ALLOWED:`
 */
async function saveCoverFile({ row, buffer, clientMime }) {
  if (!buffer || !buffer.length) throw new Error('INVALID_PARAM:文件是空的');
  if (buffer.length > COVER_FILE_MAX)
    throw new Error(`FILE_TOO_LARGE:封面图片不能超过 ${Math.round(COVER_FILE_MAX / 1024)}KB，请压缩后再传`);

  const sniffed = sniffMime(buffer);
  if (!COVER_FILE_MIMES.has(sniffed))
    throw new Error(
      `MIME_NOT_ALLOWED:集合封面只接受 PNG / JPEG / WebP / GIF 图片（收到 ${sniffed}；SVG 请改用图片 URL 形态）`
    );

  // 重复上传检测：同集合当前封面已是同 sha 内容 → 幂等复用，不重复走删除旧文件链路
  const sha256 = storageService.sha256Of(buffer);
  const currentPath = vaultfilePathOf(row.cover);
  const deduped = Boolean(currentPath && currentPath.includes(`cover-${sha256.slice(0, 8)}`));

  const saved = await storageService.save({
    ownerId: row.ownerId,
    publicId: `collection-${row.id}`,
    role: 'cover',
    buffer,
    // storage.save 的白名单判据兜底一遍（上面已按闭集精确拒过非白名单类型）
    mimes: [...COVER_FILE_MIMES],
    mime: clientMime
  });
  const reference = `${VAULTFILE_PREFIX}${saved.storagePath}`;
  log.info(
    `📤 [Vault] 集合封面落盘 collection-${row.id} ${saved.mime} ${saved.size}B${deduped ? '（与当前封面相同，幂等复用）' : ''}（客户端声明 ${clientMime || '未提供'}）`
  );
  return { reference, deduped };
}

/**
 * 解析集合封面对外地址（tree / toView 下发前的唯一翻译点）
 *
 *   · `vaultfile:` 引用 → `/api/vault/v1/collections/:id/cover?v=<updatedAt>`
 *     （时间戳 = 行更新时间：换封面后行必然更新，URL 变化逼浏览器重取，替代条目侧的前端版本戳）；
 *   · 其余（URL / HTML / 空）→ 原样返回，前端按既有逻辑渲染。
 *
 * @param {object} row 集合行（需含 id / cover / updatedAt）
 * @returns {string} 对外封面内容
 */
function resolveCoverOut(row) {
  const storagePath = vaultfilePathOf(row.cover);
  if (!storagePath) return String(row.cover || '');
  const version = row.updatedAt ? new Date(row.updatedAt).getTime() : 0;
  const base = `/api/vault/v1/collections/${Number(row.id)}/cover`;
  return version ? `${base}?v=${version}` : base;
}

/**
 * 归一集合 Markdown 文档
 *
 * 🔴 这里**不 trim**：Markdown 的行首缩进（代码块 / 嵌套列表）和结尾换行是有语义的，
 *    trim 掉会破坏排版。只限长度——渲染端（前端 markdown-block/MarkdownView）先转义 HTML 实体再解析，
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
 * 写权限由 `canWriteCollection` 按权限码 + `created_by` 归属复核；service 这里只负责存在性校验。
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
 * 每节点 `owned` = 当前会话是否可管理该节点（管理员/集合写码恒 true；
 * 创作者仅 created_by 为本人的节点 true）—— 前端按行显隐编辑/删除/拖拽。
 *
 * @param {{ownerId: number, roles?: string[], permissions?: object}} params 参数
 * @returns {Promise<object[]>} 根节点数组（children 递归）
 */
async function tree({ ownerId, roles = [], permissions = {} }) {
  const owner = Number(ownerId);
  const rows = await collectionDao.listByOwner(owner);
  const ctx = { roles, permissions, viewerId: owner };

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
      // 封面唯一真相源：cover（URL / HTML / vaultfile: 引用）+ 显式类型 cover_type；
      // vaultfile: 引用在此翻译成读流地址，前端永远见不到内部前缀
      cover: resolveCoverOut(row),
      coverType: normalizeCoverType(row.coverType),
      coverPosition: resolveCoverPosition(row.coverPosition),
      docMd: row.docMd || '',
      depth: Number(row.depth || 0),
      sortOrder: Number(row.sortOrder || 0),
      itemCount: ownCount.get(Number(row.id)) ?? 0,
      owned: canManage(toAccessCtx(ctx), COLLECTION_WRITE_CODE, row),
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
  const operator = Number(ownerId);
  if (!canWriteCollection({ roles, permissions, viewerId: operator }, null))
    throw new Error('FORBIDDEN:需要集合管理权限（vault:collection:write）');
  const owner = operator;
  // §11：资产归属恒为平台超管（全局唯一树），写入者只是操作人（created_by 记创作者归属）。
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
    createdBy: owner > 0 ? owner : null,
    parentId,
    name,
    description: String(input?.description || '')
      .trim()
      .slice(0, DESCRIPTION_MAX),
    cover,
    coverType: normalizeCoverType(input?.coverType),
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
  const owner = Number(ownerId);
  const ctx = { roles, permissions, viewerId: owner };
  const row = await loadOwned(owner, id);
  if (!canWriteCollection(ctx, row))
    throw new Error('FORBIDDEN:需要集合管理权限（vault:collection:write）或只能修改自己创建的集合');
  const patch = {};

  if (input?.name !== undefined) patch.name = normalizeName(input.name);
  if (input?.description !== undefined)
    patch.description = String(input.description || '')
      .trim()
      .slice(0, DESCRIPTION_MAX);
  // 封面唯一入口：cover。客户端传 `vaultfile:` 引用会被 normalizeCover 丢弃（归空），
  // 内部引用只能由 multipart 上传链路（updateCoverFile）服务端生成。
  // 换成别的形态（URL/HTML/清空）时旧上传文件要删：删旧挪到 DB 写成功**之后**做
  // （见函数末尾），DB 写失败时旧封面文件必须完好。
  // 🔴 封面改权比树写更严：仅作者本人与管理员（canEditCover）。
  if (input?.cover !== undefined || input?.coverType !== undefined || input?.coverPosition !== undefined) {
    if (!canEditCover(ctx, row)) throw new Error('FORBIDDEN:封面只有作者和管理员可以修改');
  }
  if (input?.cover !== undefined) patch.cover = normalizeCover(input.cover);
  if (input?.coverType !== undefined) patch.coverType = normalizeCoverType(input.coverType);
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
  // DB 写成功后才清理被换掉的旧上传文件（引用计数保护 + best-effort）：
  // patch.cover 存在且与旧 cover 的引用路径不同 = 这次 PATCH 换掉了上传图片形态
  if (
    patch.cover !== undefined &&
    vaultfilePathOf(row.cover) &&
    vaultfilePathOf(row.cover) !== vaultfilePathOf(patch.cover)
  ) {
    await removeCoverFile(row.cover, row);
  }
  return toView(await collectionDao.findById(row.id));
}

/**
 * 集合封面上传前置权限校验（路由在收 multipart 之前调用，避免无权请求白吃带宽/内存）
 *
 * @param {{ownerId: number, roles?: string[], permissions?: object, id: number|string}} params 参数
 * @returns {Promise<object>} 集合行
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function assertCanUploadCover({ ownerId, roles = [], permissions, id }) {
  const owner = Number(ownerId);
  const row = await loadOwned(owner, id);
  if (!canWriteCollection({ roles, permissions, viewerId: owner }, row))
    throw new Error('FORBIDDEN:需要集合管理权限（vault:collection:write）或只能修改自己创建的集合');
  // 🔴 封面改权比树写更严：仅作者本人与管理员（2026-12-19 拍板）
  if (!canEditCover({ roles, permissions, viewerId: owner }, row))
    throw new Error('FORBIDDEN:封面只有作者和管理员可以修改');
  return row;
}

/**
 * 上传集合封面图片（multipart 路由用）：落盘 → 写 DB → 删旧盘文件（+ 可选位置）
 *
 * 与文本链路（PATCH cover）分离：文件必须走 multipart，无法塞进 JSON PATCH。
 * 覆盖语义：每个集合同时最多一份上传的封面文件。
 *
 * 🔴 删除顺序：先落新文件 → **先写 DB** → 再删旧盘文件。DB 写失败时旧引用与旧
 *    文件都完好（保存失败不破图）；旧文件删除是 best-effort（失败只留孤儿文件，
 *    不影响正确性 —— 有引用计数保护，孤儿不会被误判成「在用」之外的问题）。
 *
 * 🔴 重复上传幂等：同内容 → 同引用 → DB 写回相同值 → 旧路径 === 新路径，不删。
 *
 * @param {{ownerId: number, roles?: string[], permissions?: object, id: number|string, buffer: Buffer, clientMime?: string, coverPosition?: string}} params 参数
 * @returns {Promise<object>} 更新后的集合视图
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:` / `INVALID_PARAM:` / `FILE_TOO_LARGE:` / `MIME_NOT_ALLOWED:`
 */
async function updateCoverFile({ ownerId, roles = [], permissions, id, buffer, clientMime, coverPosition }) {
  const owner = Number(ownerId);
  const row = await assertCanUploadCover({ ownerId: owner, roles, permissions, id });

  const { reference } = await saveCoverFile({ row, buffer, clientMime });
  const patch = { cover: reference, coverType: 'image' };
  if (coverPosition !== undefined) patch.coverPosition = normalizeCoverPosition(coverPosition);
  // 1. 先写 DB（失败则旧封面完好无损）
  await collectionDao.updateById(row.id, patch);
  // 2. DB 已指向新文件，旧的才允许删（引用计数保护：同图被别处引用时自动跳过）
  if (vaultfilePathOf(row.cover) && vaultfilePathOf(row.cover) !== vaultfilePathOf(reference)) {
    await removeCoverFile(row.cover, row);
  }
  log.info(`🖼️ [Vault] 集合 ${row.id}「${row.name}」封面已替换为上传图片（旧文件按引用计数清理）`);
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
  const owner = Number(ownerId);
  const ctx = { roles, permissions, viewerId: owner };
  const row = await loadOwned(owner, id);
  if (!canWriteCollection(ctx, row))
    throw new Error('FORBIDDEN:需要集合管理权限（vault:collection:write）或只能删除自己创建的集合');

  const children = await collectionDao.countChildren(owner, row.id);
  if (children > 0) throw new Error('CONFLICT:该集合下还有子集合，请先删空或挪走');

  // itemCount 是冗余列，删前必须回查真数：计数漂移时也不能放行。
  // §11：status 列已删除，软删行按 deleted_at 排除，这里只数未软删的条目。
  const items = await itemDao.count({ collectionId: Number(row.id), deletedAt: null });
  if (items > 0) throw new Error('CONFLICT:该集合下还有条目，请先把它们挪到别的集合');

  await collectionDao.removeById(row.id);
  // 上传的封面文件与目录一并清理（集合没了，目录也没有存在的意义）。
  // 🔴 整目录删除是安全的：目录段 `collection-<id>` 含本集合 id，其他集合的封面
  //    引用与条目 vault_files 行的路径都落在各自目录，不可能指向这里 ——
  //    「在别的地方正在使用」的场景在删集合这条路上不存在。
  await storageService.removeItemDir(row.ownerId, `collection-${row.id}`);
  log.info(`🗑️ [Vault] 删除集合 ${row.id}「${row.name}」（封面目录已清理）`);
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
    // 与 tree 同口径：vaultfile: 引用翻译成读流地址再下发
    cover: resolveCoverOut(row),
    coverType: normalizeCoverType(row.coverType),
    coverPosition: resolveCoverPosition(row.coverPosition),
    docMd: row.docMd || '',
    depth: Number(row.depth || 0),
    sortOrder: Number(row.sortOrder || 0),
    itemCount: Number(row.itemCount || 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

/**
 * 读集合封面文件流（GET /collections/:id/cover 路由用）
 *
 * cover 列存 `vaultfile:` 引用时把盘文件做成读流返回；其余形态（URL/HTML/空）
 * 返回 null，由路由回 404/占位。文件缺失（DB 有行、盘上无文件）抛 NOT_FOUND。
 *
 * @param {number|string} id 集合主键
 * @returns {Promise<{mime: string, abs: string, stream: import('node:fs').ReadStream}|null>} 读流数据；无上传文件返回 null
 * @throws {Error} `NOT_FOUND:`
 */
async function coverFileStream(id) {
  const row = await loadOwned(0, id);
  const storagePath = vaultfilePathOf(row.cover);
  if (!storagePath) return null;
  const abs = storageService.read(storagePath);
  const { existsSync, createReadStream } = await import('node:fs');
  if (!existsSync(abs)) {
    log.warn(`⚠️ [Vault] 集合封面 DB 有引用、盘上无文件: ${storagePath}`);
    throw new Error('NOT_FOUND:封面文件已丢失，请重新上传');
  }
  return { mime: extMimeOf(storagePath), abs, stream: createReadStream(abs) };
}

/** 存储路径扩展名 → 下发 MIME（与落盘嗅探结果一致；认不出按 octet-stream） */
function extMimeOf(storagePath) {
  const ext =
    String(storagePath)
      .match(/(\.[a-z0-9]+)$/i)?.[1]
      ?.toLowerCase() || '';
  // 不映射 .svg：上传白名单已拒绝 SVG；历史遗留 .svg 文件按 octet-stream 附件语义处理
  const map = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif'
  };
  return map[ext] || 'application/octet-stream';
}

const collectionService = {
  NAME_MAX,
  DESCRIPTION_MAX,
  COVER_MAX,
  COVER_FILE_MAX,
  DOC_MD_MAX,
  MAX_DEPTH,
  tree,
  create,
  update,
  assertCanUploadCover,
  updateCoverFile,
  coverFileStream,
  remove,
  toView,
  loadOwned,
  canWriteCollection,
  canEditCover
};

export {
  NAME_MAX,
  DESCRIPTION_MAX,
  COVER_MAX,
  COVER_FILE_MAX,
  DOC_MD_MAX,
  MAX_DEPTH,
  tree,
  create,
  update,
  assertCanUploadCover,
  updateCoverFile,
  coverFileStream,
  remove,
  toView,
  loadOwned,
  canWriteCollection,
  canEditCover
};
export default collectionService;

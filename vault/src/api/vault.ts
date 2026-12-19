/**
 * 藏宝阁接口（读写平面）
 *
 * 全部走 `/api/vault/v1`，**每一个端点都需要登录**（含 `files/:role` 取 public 条目 ——
 * public 的语义是「跨用户可读」，不是「无需认证」，架构 §5 已裁决不做匿名读）。
 * 这里不做任何归属判断 —— owner 判据在 service 层，前端只负责把 403 的话术原样显示。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { del, get, getEnvelope, getPaginated, patch, post, put, upload } from './http';
import type { Envelope } from './http';
import { bumpVaultCacheVersion } from './cache-version';
import type {
  CreateItemPayload,
  UpdateItemPayload,
  UpsertBlockPayload,
  UpsertTemplatePayload,
  VaultBlock,
  VaultBlockDeleteResult,
  VaultBlockRecord,
  VaultBlocksResult,
  VaultCatalog,
  VaultCollection,
  VaultFile,
  VaultItem,
  VaultItemSummary,
  VaultSearchParams,
  VaultSearchResult,
  VaultTaxonomy,
  VaultTemplate,
  VaultTemplateRecord,
  VaultTemplatesResult
} from './types';
import { fromBlockView, fromTemplateView, toBlockView, toTemplateView } from '@/utils/template-view';

const BASE = '/api/vault/v1';

/**
 * 把「裸数组 / `{ items: [] }` / `{ list: [] }` / `{ tree: [] }`」统一成数组
 *
 * 后端读接口的列表形态在文档里没钉死（§5 只写字段名），前端在这里收口一次，
 * 页面不做兼容分支 —— 等后端定了形状，只改这一个函数。
 *
 * [!] `tree` 必须在名单里：`GET /collections` 发的是 `{ tree }`（`collections.js:42`）。
 *    漏掉它的后果不是报错，而是**恒返回空数组** —— 集合管理页永远显示「还没有集合」、
 *    上传页的集合下拉永远是空的，看起来像"建不上集合"，其实是读不到。
 *
 * @param payload 接口返回值
 * @returns 数组（无法识别时为空数组）
 */
function asList<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === 'object') {
    const bag = payload as Record<string, unknown>;
    for (const key of ['items', 'list', 'rows', 'data', 'tree']) {
      if (Array.isArray(bag[key])) return bag[key] as T[];
    }
  }
  return [];
}

/** 读权威枚举（role 契约 + 写入流程/限制；模板走 /templates，失败不阻塞页面） */
export function fetchTaxonomy(): Promise<VaultTaxonomy> {
  return get<VaultTaxonomy>(`${BASE}/taxonomy`);
}

/**
 * 库状态统计条（当前会话档位的 `totals: { items, unfiled }`）
 *
 * 只返回状态数据：模板名录走 `fetchTemplates` / 模板 store，集合树走 `fetchCollections`，
 * 结果集走 `searchItems`。三个组件各自取自己的数据，不再由 `/catalog` 夹带。
 */
export async function fetchCatalog(): Promise<VaultCatalog> {
  const raw = await get<Partial<VaultCatalog>>(`${BASE}/catalog`);
  return { totals: raw?.totals };
}

/** 检索（q / templateId[] / collection / tags[] / visibility / 分页） */
export async function searchItems(params: VaultSearchParams): Promise<VaultSearchResult> {
  const query: Record<string, unknown> = {
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 24
  };
  if (params.q?.trim()) query.q = params.q.trim();
  if (params.templateId?.length) query.templateId = params.templateId.join(',');
  /*
   * 集合过滤支持两种形态：
   *   · 单个 id  —— 精确匹配（老行为）
   *   · id 数组  —— 拼成 `1,2,3`，后端按 `IN` 展开。库页的「一级集合」要连子集合
   *     一起查，否则点了父级看到的永远是空列表（子集合里的条目挂在子 id 上）。
   */
  if (Array.isArray(params.collection)) {
    if (params.collection.length) query.collection = params.collection.join(',');
  } else if (params.collection != null) {
    query.collection = params.collection;
  }
  if (params.tags?.length) query.tags = params.tags.join(',');
  if (params.visibility) query.visibility = params.visibility;
  if (params.mine) query.mine = '1';
  if (params.sort) query.sort = params.sort;

  /*
   * 走 `getPaginated` 而不是 `get`：`data` 是行数组，`total/page/pageSize` 在
   * `pagination` 里 —— 用 `get` 解包会把它们全丢掉，页面就变成「有卡片但总数 0」。
   */
  const envelope = await getPaginated<VaultItemSummary[]>(`${BASE}/search`, query);
  const items = asList<VaultItemSummary>(envelope.data);
  return {
    items,
    total: Number(envelope.pagination?.total) || items.length,
    page: Number(envelope.pagination?.page) || Number(query.page),
    pageSize: Number(envelope.pagination?.pageSize) || Number(query.pageSize)
  };
}

/**
 * 条目详情 = 摊平后的 item + 接口原始信封
 *
 * 编辑弹窗的「API 返回的数据」要显示接口**真实吐出的完整响应**（含
 * `data.missingRequiredRoles` 这些 `fetchItem` 摊平时丢掉的字段），所以这里把
 * 信封原样留一份。两条路径共用同一段拆包逻辑，避免「预览显示一套、页面用另一套」。
 */
export async function fetchItemEnvelope(publicId: string): Promise<{ item: VaultItem; envelope: Envelope<unknown> }> {
  /*
   * [!] 后端这个端点包了一层：`{ item: { ..., files, blocks, collection, permissions } }`
   *    （`item.service.js#buildItemDetail`）。直接摊开会丢掉 title / blocks。
   */
  const envelope = await getEnvelope<{ item?: VaultItem }>(`${BASE}/items/${encodeURIComponent(publicId)}`);
  const raw = envelope?.data ?? {};
  const flat = (raw?.item ?? raw) as VaultItem;
  const item: VaultItem = {
    ...flat,
    files: asList<VaultFile>(flat?.files),
    blocks: asList<VaultItem['blocks'][number]>(flat?.blocks),
    collection: (flat?.collection ?? null) as VaultItem['collection'],
    tags: Array.isArray(flat?.tags) ? flat.tags : []
  };
  return { item, envelope };
}

/** 条目详情（含 files） */
export async function fetchItem(publicId: string): Promise<VaultItem> {
  return (await fetchItemEnvelope(publicId)).item;
}

/** 资源消费提示词（后端拼好整段自包含说明：publicId / API 形态 / 积木说明） */
export async function fetchItemAiPrompt(publicId: string): Promise<string> {
  const raw = await get<{ publicId?: string; prompt?: string }>(
    `${BASE}/items/${encodeURIComponent(publicId)}/ai-prompt`
  );
  return String(raw?.prompt || '');
}

/** 建条目 → 返回 publicId（templateCode + blocks 一次提交，同事务校验；响应 `{ item }`） */
export async function createItem(payload: CreateItemPayload): Promise<string> {
  const raw = await post<{ item?: { publicId?: string } } | string>(`${BASE}/items`, payload);
  const publicId = typeof raw === 'string' ? raw : (raw?.item?.publicId ?? (raw as { publicId?: string })?.publicId);
  if (!publicId) throw new Error('建条目失败：后端未返回 publicId');
  bumpVaultCacheVersion();
  return publicId;
}

/** 改元数据 / 积木位局部更新（模板不可改） */
export async function updateItem(publicId: string, payload: UpdateItemPayload): Promise<unknown> {
  const result = await patch(`${BASE}/items/${encodeURIComponent(publicId)}`, payload);
  bumpVaultCacheVersion();
  return result;
}

/** 删条目（软删 + 清盘） */
export async function deleteItem(publicId: string): Promise<unknown> {
  const result = await del(`${BASE}/items/${encodeURIComponent(publicId)}`);
  bumpVaultCacheVersion();
  return result;
}

/**
 * 发布（`visibility` → public）
 *
 * 只是把「被发现」的开关打开：**不落副本、不做匿名读**（架构已裁决 public 的语义是
 * 「跨用户可读」，仍然需要登录）。这里曾经写着「落一份只读副本供匿名读取」，是旧方案
 * 的残留，别照着它写文档或界面文案。
 */
export async function publishItem(publicId: string): Promise<unknown> {
  const result = await post(`${BASE}/items/${encodeURIComponent(publicId)}/publish`);
  bumpVaultCacheVersion();
  return result;
}

/**
 * 上传单个文件（第二阶段）
 *
 * 同 role 覆盖（后端唯一索引 `(item_id, role)`），所以界面上一个 role 只放一个文件。
 *
 * @param publicId 条目对外标识
 * @param role 文件角色（必填，闭集）
 * @param file 浏览器 File
 * @param onProgress 进度回调（-1 = 不定进度）
 * @param signal 取消信号
 * @param coverType 显式封面类型（仅 role=cover；'image'/'url'/'html'，随 multipart
 *        表单与 query 双写，后端落库到 `vault_items.cover_type`）
 * @returns 落库后的文件行
 */
export async function uploadItemFile(
  publicId: string,
  role: string,
  file: File,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
  coverType?: string
): Promise<VaultFile> {
  const form = new FormData();
  form.append('role', role);
  form.append('file', file, file.name);
  if (coverType) {
    form.append('coverType', coverType);
  }
  // [!] 后端包了一层 `{ file: view }`（`files.js:93`）；直接当 `VaultFile` 用会让
  //    `res.role` / `res.mime` 恒 undefined —— 当前调用方不读返回值，所以这个谎还没炸。
  const suffix = coverType ? `?coverType=${encodeURIComponent(coverType)}` : '';
  const raw = await upload<{ file?: VaultFile } & VaultFile>(
    `${BASE}/items/${encodeURIComponent(publicId)}/files${suffix}`,
    form,
    onProgress,
    signal
  );
  bumpVaultCacheVersion();
  return raw?.file ?? raw;
}

/** 删文件 */
/**
 * 删单个文件
 *
 * 同一个 role 现在可以挂多个文件，所以必须带位置：不带 `i` 只会删掉第一张。
 *
 * @param publicId 条目对外标识
 * @param role 文件角色
 * @param index 该 role 内的位置（0 基，按上传先后）
 * @returns 接口原始结果
 */
export async function deleteItemFile(publicId: string, role: string, index = 0): Promise<unknown> {
  const suffix = index > 0 ? `?i=${index}` : '';
  const result = await del(`${BASE}/items/${encodeURIComponent(publicId)}/files/${encodeURIComponent(role)}${suffix}`);
  bumpVaultCacheVersion();
  return result;
}

/**
 * 文件流地址（`<img src>` / `<a download>` 直接用）
 *
 * 同源请求，Cookie 由浏览器自动带；public 条目后端会给 302 到静态地址。
 *
 * @param publicId 条目对外标识
 * @param role 文件角色
 * @param index 该 role 内的位置（0 基）；0 时不带 i，旧地址继续可用
 * @param version 封面内容版本戳（>0 时拼 `v=`），换封面后变化，逼浏览器重新取文件
 * @returns 绝对路径（带 `/api` 前缀）
 */
export function fileUrl(publicId: string, role: string, index = 0, version = 0): string {
  const params: string[] = [];
  if (index > 0) params.push(`i=${index}`);
  if (version > 0) params.push(`v=${version}`);
  const query = params.length ? `?${params.join('&')}` : '';
  return `${BASE}/items/${encodeURIComponent(publicId)}/files/${encodeURIComponent(role)}${query}`;
}

/**
 * 动态封面预览地址 —— iframe 直接 src，浏览器自己流式加载（跟 `<img src="gif">` 一样）
 *
 * [!] 后端对 `text/html` 默认是 `attachment`（下载），这里带 `inline=1` 让它渲染。
 *    预览 iframe 必须带 `sandbox="allow-scripts"`（**不给** allow-same-origin）：
 *    动效脚本照跑，但拿不到父页 cookie/DOM、无法以当前用户身份调同源 API。
 *
 * [!] 这样前端不再 `fetch` 整份 HTML、不把几十 KB 源码塞进 DOM 属性 ——
 *    翻页/刷新由浏览器自行缓存，不再每次重复拉取。
 *
 * @param publicId 条目对外标识
 * @param index role 内的位置（0 基）
 * @param version 内容版本戳（>0 时拼 `v=`），换封面后变化，逼 iframe 重新加载
 * @param role 文件角色：库页入口卡片封面传 `cover`；详情页展示图传 `source`（默认）
 * @returns 带 inline=1 的文件地址
 */
export function liveCoverUrl(publicId: string, index = 0, version = 0, role = 'source'): string {
  const params: string[] = ['inline=1'];
  if (index > 0) params.unshift(`i=${index}`);
  if (version > 0) params.push(`v=${version}`);
  return `${BASE}/items/${encodeURIComponent(publicId)}/files/${encodeURIComponent(role)}?${params.join('&')}`;
}

/** 集合树 */
export async function fetchCollections(): Promise<VaultCollection[]> {
  // 后端发的是 `{ tree }`（`collections.js:42`），`asList` 的名单里必须含 `tree`
  const raw = await get<VaultCollection[] | { tree?: VaultCollection[] }>(`${BASE}/collections`);
  return asList<VaultCollection>(raw);
}

/** 建集合（`parentId` 为空 = 顶层，`depth` 由后端按父级推导） */
export async function createCollection(payload: {
  name: string;
  parentId?: number | null;
  description?: string;
  cover?: string;
  /** 封面显式类型（'' = 未设置 | image | url | html）；设置封面时随 cover 落库 */
  coverType?: string;
  coverPosition?: string;
  docMd?: string;
}): Promise<VaultCollection> {
  // 同样包了一层：`{ collection }`（`collections.js:72`）
  const raw = await post<{ collection?: VaultCollection } & VaultCollection>(`${BASE}/collections`, payload);
  if (!raw?.collection) throw new Error('新建集合失败：后端未返回集合');
  bumpVaultCacheVersion();
  return raw.collection;
}

/** 改集合（改名 / 挪父级 / 排序 / 描述） */
export async function updateCollection(
  id: number,
  payload: {
    name?: string;
    parentId?: number | null;
    sortOrder?: number;
    description?: string;
    cover?: string;
    coverPosition?: string;
    docMd?: string;
  }
): Promise<unknown> {
  const result = await patch(`${BASE}/collections/${id}`, payload);
  bumpVaultCacheVersion();
  return result;
}

/** 删集合（有子集合或有条目时后端拒删，前端原样显示原因） */
export async function deleteCollection(id: number): Promise<unknown> {
  const result = await del(`${BASE}/collections/${id}`);
  bumpVaultCacheVersion();
  return result;
}

/**
 * 上传集合封面图片（multipart；后端落真图片文件并覆盖旧上传文件）
 *
 * @param id 集合主键
 * @param file 图片文件（前端已压缩；≤2MB）
 * @param position 可选：封面显示位置（"X% Y%"）
 * @returns 后端信封（`{ collection }`）
 */
export async function uploadCollectionCover(id: number, file: File, position?: string): Promise<unknown> {
  const form = new FormData();
  form.append('file', file, file.name);
  const suffix = position ? `?position=${encodeURIComponent(position)}` : '';
  const result = await upload(`${BASE}/collections/${id}/cover${suffix}`, form);
  bumpVaultCacheVersion();
  return result;
}

/** 集合封面图片地址（coverType=image 时 `<img src>` 直接用；`v` 为行更新时间戳） */
export function collectionCoverUrl(id: number, version = 0): string {
  const base = `${BASE}/collections/${id}/cover`;
  return version ? `${base}?v=${version}` : base;
}

/* ── 内容模板管理 ──────────────────────────────────────────────────────── */

/**
 * 获取模板清单（增量）
 *
 * 带上次的 `rev`：服务端比对一致时回 `unchanged: true` + 空 templates，前端沿用缓存；
 * 不一致才回全量最新版。`rev` 由调用方（store / 管理页）持有，本函数无状态。
 *
 * @param includeDisabled true 时一并返回已停用项（管理页用）
 * @param rev 客户端当前版本指纹；首次传空串
 */
export async function fetchTemplates(
  includeDisabled = false,
  rev = '',
  page = 1,
  pageSize = 20,
  keyword = ''
): Promise<VaultTemplatesResult> {
  const query: Record<string, string> = {};
  if (includeDisabled) query.includeDisabled = '1';
  if (rev) query.rev = rev;
  if (page > 1) query.page = String(page);
  if (pageSize !== 20) query.pageSize = String(pageSize);
  if (keyword) query.keyword = keyword;
  const raw = await get<
    Partial<{
      templates: VaultTemplateRecord[];
      canManage: boolean;
      rev: string;
      unchanged: boolean;
      pagination: { total?: number; page?: number; pageSize?: number; totalPages?: number };
    }>
  >(`${BASE}/templates`, Object.keys(query).length ? query : undefined);
  return {
    templates: asList<VaultTemplateRecord>(raw?.templates).map(toTemplateView),
    canManage: Boolean(raw?.canManage),
    rev: String(raw?.rev || ''),
    unchanged: Boolean(raw?.unchanged),
    pagination: raw?.pagination
  };
}

/** 获取单模板规格 */
export async function fetchTemplate(code: string): Promise<VaultTemplate> {
  const raw = await get<{ template?: VaultTemplateRecord }>(`${BASE}/templates/${encodeURIComponent(code)}`);
  return toTemplateView((raw?.template ?? raw) as VaultTemplateRecord);
}

/** 新建模板（需要 vault_admin） */
export async function createTemplate(payload: UpsertTemplatePayload): Promise<VaultTemplate> {
  const raw = await post<{ template?: VaultTemplateRecord }>(
    `${BASE}/templates`,
    fromTemplateView(payload as VaultTemplate)
  );
  return toTemplateView((raw?.template ?? raw) as VaultTemplateRecord);
}

/** 更新 / 启停模板（需要 vault_admin） */
export async function updateTemplate(
  code: string,
  payload: Partial<Omit<UpsertTemplatePayload, 'code'>>
): Promise<VaultTemplate> {
  const raw = await patch<{ template?: VaultTemplateRecord }>(
    `${BASE}/templates/${encodeURIComponent(code)}`,
    fromTemplateView({ ...payload, code } as VaultTemplate)
  );
  return toTemplateView((raw?.template ?? raw) as VaultTemplateRecord);
}

/** 导入单个模板 JSON 文件（需要 vault_admin） */
export async function importTemplateFile(
  template: Record<string, unknown>,
  allowOverwrite = false
): Promise<{ template: VaultTemplate; action: 'created' | 'updated' }> {
  const raw = await post<{ template: VaultTemplateRecord; action: 'created' | 'updated' }>(`${BASE}/templates/import`, {
    template: fromTemplateView(template as unknown as VaultTemplate),
    allowOverwrite
  });
  return { ...raw, template: toTemplateView(raw.template) };
}

/** 删除自定义模板（需要 vault_admin） */
export function deleteTemplate(code: string): Promise<{ action: 'deleted'; code: string }> {
  return del(`${BASE}/templates/${encodeURIComponent(code)}`);
}

/* ── 积木库管理 ──────────────────────────────────────────────────────── */

/** 获取积木清单（DB 记录 + 前端注册表 UI；includeDisabled 时含停用项） */
export async function fetchBlocks(includeDisabled = false): Promise<VaultBlocksResult> {
  const query = includeDisabled ? { includeDisabled: '1' } : undefined;
  const raw = await get<Partial<{ blocks: VaultBlockRecord[]; canManage: boolean }>>(`${BASE}/blocks`, query);
  return {
    blocks: asList<VaultBlockRecord>(raw?.blocks).map(toBlockView),
    canManage: Boolean(raw?.canManage)
  };
}

/** 获取单块积木 */
export async function fetchBlock(code: string): Promise<VaultBlock> {
  const raw = await get<{ block?: VaultBlockRecord }>(`${BASE}/blocks/${encodeURIComponent(code)}`);
  return toBlockView((raw?.block ?? raw) as VaultBlockRecord);
}

/** 新建自定义积木（需要 vault_admin）；UI 元数据由前端注册表提供，不提交 UI 字段 */
export async function createBlock(payload: UpsertBlockPayload): Promise<VaultBlock> {
  const raw = await post<{ block?: VaultBlockRecord }>(`${BASE}/blocks`, fromBlockView(payload as VaultBlock));
  return toBlockView((raw?.block ?? raw) as VaultBlockRecord);
}

/** 更新积木（需要 vault_admin） */
export async function updateBlock(code: string, payload: UpsertBlockPayload): Promise<VaultBlock> {
  const raw = await patch<{ block?: VaultBlockRecord }>(
    `${BASE}/blocks/${encodeURIComponent(code)}`,
    fromBlockView({ ...payload, code } as VaultBlock)
  );
  return toBlockView((raw?.block ?? raw) as VaultBlockRecord);
}

/** 恢复软删的内置积木（兼容旧 API；需要 vault_admin） */
export async function installBuiltinBlock(code: string): Promise<VaultBlock> {
  const raw = await post<{ block?: VaultBlockRecord }>(`${BASE}/blocks/${encodeURIComponent(code)}/install`);
  return toBlockView((raw?.block ?? raw) as VaultBlockRecord);
}

/** 删除自定义积木 / 还原内置积木（需要 vault_admin） */
export function deleteBlock(code: string): Promise<VaultBlockDeleteResult> {
  return del(`${BASE}/blocks/${encodeURIComponent(code)}`);
}

/* ── 本应用登录设备（个人中心用） ──────────────────────────────────── */

/**
 * 一台登录过藏宝阁的设备
 *
 * [!] 数据只来自 `/api/vault/v1/devices`（框架 session_tokens 按 app_id='vault' 过滤），
 *    返回字段里没有完整设备码，只有打码值。
 */
export interface VaultDevice {
  id: number;
  maskedId: string;
  ip: string;
  lastActive: string;
  isCurrent: boolean;
}

/** 下线结果（前端只消费 `current` 用于判断是否当前设备被踢下线） */
export interface VaultKickResult {
  current: boolean;
}

/** 读本应用设备列表（后端只返回 vault 自己的设备） */
export async function fetchDevices(): Promise<VaultDevice[]> {
  const raw = await get<{ devices?: VaultDevice[] }>(`${BASE}/devices`);
  return asList<VaultDevice>(raw?.devices ?? raw);
}

/** 下线一台设备（传行 id；后端按 id+owner 反查设备码并销毁 vault 会话） */
export async function kickDevice(id: number): Promise<VaultKickResult> {
  const raw = await post<{ result?: VaultKickResult } & VaultKickResult>(`${BASE}/devices/kick`, { id });
  return (raw?.result ?? raw) as VaultKickResult;
}

/** 下线除当前外的全部本应用设备（返回实际下线的台数） */
export async function kickOtherDevices(): Promise<{ kicked: number }> {
  return post<{ kicked: number }>(`${BASE}/devices/kick-others`, {});
}

/* ── 应用内头像与展示资料（设置弹窗个人中心用，vault 自有，不用共享 /user） ── */

/**
 * 应用内头像地址
 *
 * 后端把头像文件落在私有根，通过 `/api/vault/v1/avatar` 鉴权下发 —— 所以这里不是静态
 * 文件路径，而是一个需要带 cookie 的接口 URL。`<img src>` 同源请求会自动带上 sid_vault。
 * 换头像后 URL 字符串不变，浏览器可能复用缓存的旧图，故带一个时间戳强制刷新。
 */
export function vaultAvatarUrl(version = 0): string {
  const base = `${BASE}/avatar`;
  return version ? `${base}?v=${version}` : base;
}

/** 上传应用内头像（字段 file；≤2MB，JPG/PNG/WebP） */
export function uploadVaultAvatar(file: File): Promise<{ avatar: string }> {
  const form = new FormData();
  form.append('file', file);
  return upload<{ avatar: string }>(`${BASE}/avatar`, form);
}

/** 更新应用内展示昵称 */
export function updateVaultDisplayName(displayName: string): Promise<{ displayName: string; avatar: string }> {
  return put<{ displayName: string; avatar: string }>(`${BASE}/profile`, { displayName });
}

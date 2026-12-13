/**
 * 封面替换（库页卡片右键 / 详情页编辑弹窗共用）
 *
 * [!] 后端文件服务对同一个 role 是**追加**，不是替换（`file.service.js` 里
 *    `index = siblings.length`）。所以「换封面」不是一个接口能做完的：
 *    1. 拉详情拿到现有文件；
 *    2. 删掉全部旧文件（每次都删第 0 张，循环到清空 —— 不依赖原始 index，
 *       避免中途删过导致 index 不连续时越界）；
 *    3. 上传新文件，后端把它排成第 0 张 = 主图。
 *
 * [!] role 语义（用户反复强调，务必分清，别再搞混）：
 *    · `cover`   = **入口卡片封面**（库页密集格子卡片上显示的那张，右键「更换封面」换的就是它）；
 *    · `source`  = **详情页展示图**（详情页 iframe 跑的那份 HTML 源码，跟封面是两回事）。
 *    「更换封面」永远只动 `cover`，**绝不碰 `source`** —— 之前让 HTML 走 source，
 *    等于换封面时在改详情页展示图，用户骂「我替换封面不是替换这里」就是这个问题。
 *
 *    `cover` 既能收图片（GIF/PNG 直接当 `<img>`），也收自包含 HTML
 *    （库页卡片用 iframe inline 跑动效封面）。库页卡片靠 `meta.cover.isHtml` 区分渲染方式
 *    （老条目回落 `meta.coverIsHtml`，读写都走 meta-blocks 的封面段）。
 *
 * 放在 util 而不是某个容器里：库页与详情页两个上下文用的是同一套语义，
 * 各写一份迟早会因为「一个改了另一个没改」再次出现用户说的「编辑和上传不同步」。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { reactive } from 'vue';
import { deleteItemFile, fetchItem, updateItem, uploadItemFile } from '@/api/vault';
import { writeCover } from './meta-blocks';

/**
 * 文件版本戳（按「条目 + role」隔离）
 *
 * [!] 换封面后必须让封面 URL 变化，否则 `<img src>` / `<iframe src>` 字符串一模一样，
 *    Vue 的 patch 判定 props 相等就不更新 DOM，浏览器压根不会重新发请求 —— 表现成
 *    「换了没反应」。用 Date.now() 而非自增序号：刷新页面后序号会重置，时间戳不会。
 *
 * [!] **按 role 隔离**：换 `cover` 只 bump `cover`，绝不连带 `source`（详情页展示图）。
 *    早期只有一份全局版本戳，换封面会顺手重载展示图，被用户骂「我换的不是这里」。
 */
const fileVersions = reactive<Record<string, number>>({});

function versionKey(publicId: string, role: string): string {
  return `${publicId}:${role}`;
}

/** 读取某个 role 的版本戳（0 = 从未换过，URL 保持旧形态） */
export function getFileVersion(publicId: string, role: string): number {
  return fileVersions[versionKey(publicId, role)] ?? 0;
}

/** 读取条目的封面版本戳 = `cover` role 的版本 */
export function getCoverVersion(publicId: string): number {
  return getFileVersion(publicId, 'cover');
}

/** 某个 role 的文件被整体替换后调用，只让该 role 的 URL 重新生成 */
export function touchFileVersion(publicId: string, role: string): void {
  fileVersions[versionKey(publicId, role)] = Date.now();
}

/**
 * 是否 HTML 源码文件（动态封面资产）
 *
 * 同时认 MIME 与后缀：浏览器在 http 内网下常把 `file.type` 给成空串，
 * 单看 type 会把 `.html` 误判成「图片封面」写到 cover role，变成一张破图。
 *
 * @param file 待判定文件
 * @returns 是否是 HTML
 */
function isHtmlFile(file: File): boolean {
  return file.type === 'text/html' || /\.html?$/i.test(file.name);
}

/**
 * 替换条目某个 role 下的全部文件
 *
 * @param publicId 条目对外标识
 * @param role 要替换的 role（cover / preview / source …）
 * @param file 新文件（浏览器 File）
 * @returns 无异常即成功；调用方负责刷新自己的视图
 */
export async function replaceItemRoleFiles(publicId: string, role: string, file: File, bump = true): Promise<void> {
  const detail = await fetchItem(publicId);
  const targets = (detail.files ?? []).filter(row => row.role === role);
  // 每次删第 0 张：删掉后后端会重排，循环 targets.length 次即清空。
  // 不用原始 index 倒序删 —— 历史数据里 index 可能不连续（删过中间一张）。
  for (let i = 0; i < targets.length; i++) {
    await deleteItemFile(publicId, role, 0);
  }
  await uploadItemFile(publicId, role, file);
  // [!] 所有字节落库后才 bump：早一步 bump 会让 <img>/<iframe> 去拉还没传完的旧文件。
  //    只 bump 这一个 role —— 换封面不会让详情页展示图跟着重载。
  if (bump) touchFileVersion(publicId, role);
}

/**
 * 换封面后同步卡片渲染所需的 meta 字段
 *
 * [!] 必须**回读再合**：meta 里还有 tech / canvas / grid / place / assert 等
 *    结构化字段，直接覆盖会把整片洗掉（已多次踩坑）。
 *
 * 做三件事：
 *  1. `meta.cover.type` = 封面类型（html = 自包含 HTML，image = 图片；库页据此选 iframe vs img）；
 *  2. 清掉 `cardBg` —— 它是自定义卡片背景，在版式里整块盖住封面区，
 *     留着它，用户换了封面也看不到（这次「换了没反应」的元凶之一）；
 *  3. `meta.cover.animated` **绝不在这里动** —— 它管的是详情页展示图（source），
 *     跟入口卡片封面是两回事，动了就又变成「换封面改了展示图」。
 *
 * 🔴 writeCover 只覆写 type，保留 cover 段其它键（animated / url）；老顶层标记自动清掉。
 *
 * @param publicId 条目对外标识
 * @param isHtml 新封面是否 HTML
 * @returns 无异常即成功
 */
async function syncCoverMeta(publicId: string, isHtml: boolean): Promise<void> {
  const detail = await fetchItem(publicId);
  const raw = detail.meta;
  let next: Record<string, unknown> = {
    ...(raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {})
  };
  next = writeCover(next, { type: isHtml ? 'html' : 'image' });
  if (next.cardBg) next.cardBg = '';
  await updateItem(publicId, { meta: next });
}

/**
 * 替换条目封面 = 只换 `cover` role（库页入口卡片封面）
 *
 * [!] 图片、HTML **都替换 `cover`**，绝不碰 `source`（详情页展示图）。
 *    HTML 封面在库页卡片里用 iframe inline 跑动效；图片封面用 `<img>`。
 *    详情页展示图是独立的一块，换封面不该动它。
 *
 * @param publicId 条目对外标识
 * @param file 新封面文件（图片或自包含 HTML）
 * @returns 无异常即成功
 */
export async function replaceItemCover(publicId: string, file: File): Promise<void> {
  const isHtml = isHtmlFile(file);
  // 先传文件、再写 meta（coverIsHtml），最后才 bump —— 顺序反了会让卡片拿新 URL
  // 去套旧的渲染方式（图片 ↔ HTML 切换时尤其明显）。bump 只动 `cover`。
  await replaceItemRoleFiles(publicId, 'cover', file, false);
  await syncCoverMeta(publicId, isHtml);
  touchFileVersion(publicId, 'cover');
}

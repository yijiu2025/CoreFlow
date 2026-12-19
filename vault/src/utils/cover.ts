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
 *    （库页卡片用 iframe inline 跑动效封面）。渲染方式由 cover 文件自身的 MIME / 扩展名判断，
 *    不再写 `meta` 标记（旧契约的 `meta.cover` 已从接口删除）。
 *
 * 放在 util 而不是某个容器里：库页与详情页两个上下文用的是同一套语义，
 * 各写一份迟早会因为「一个改了另一个没改」再次出现用户说的「编辑和上传不同步」。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { reactive } from 'vue';
import { deleteItemFile, fetchItem, fileUrl, updateItem, uploadItemFile } from '@/api/vault';
import type { VaultFile } from '@/api/types';
import { normalizeCoverPosition, unwrapCoverImageHtml } from '@/utils/cover-editor';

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
 * 替换条目某个 role 下的全部文件
 *
 * @param publicId 条目对外标识
 * @param role 要替换的 role（cover / preview / source …）
 * @param file 新文件（浏览器 File）
 * @param bump 是否 bump 版本戳（封面替换链路由 `replaceItemCover` 自管，传 false）
 * @param coverType 显式封面类型（仅 role=cover 用；随上传落 `cover_type`）
 * @returns 无异常即成功；调用方负责刷新自己的视图
 */
export async function replaceItemRoleFiles(
  publicId: string,
  role: string,
  file: File,
  bump = true,
  coverType?: string
): Promise<void> {
  const detail = await fetchItem(publicId);
  const targets = (detail.files ?? []).filter(row => row.role === role);
  // 每次删第 0 张：删掉后后端会重排，循环 targets.length 次即清空。
  // 不用原始 index 倒序删 —— 历史数据里 index 可能不连续（删过中间一张）。
  for (let i = 0; i < targets.length; i++) {
    await deleteItemFile(publicId, role, 0);
  }
  await uploadItemFile(publicId, role, file, undefined, undefined, coverType);
  // [!] 所有字节落库后才 bump：早一步 bump 会让 <img>/<iframe> 去拉还没传完的旧文件。
  //    只 bump 这一个 role —— 换封面不会让详情页展示图跟着重载。
  if (bump) touchFileVersion(publicId, role);
}

/**
 * 替换条目封面 = 只换 `cover` role（库页入口卡片封面）
 *
 * [!] 图片、HTML **都替换 `cover`**，绝不碰 `source`（详情页展示图）。
 *    HTML 封面在库页卡片里用 iframe inline 跑动效；图片封面用 `<img>`。
 *
 * @param publicId 条目对外标识
 * @param file 新封面文件（真图片二进制 / .url 文本 / .html 文本）
 * @param position 可选：封面显示位置（`"X% Y%"`；传则一并保存，不传保持原位置）
 * @param coverType 可选：显式封面类型（'image'/'url'/'html'；传则随上传落 `cover_type`）
 * @returns 无异常即成功
 */
export async function replaceItemCover(
  publicId: string,
  file: File,
  position?: string,
  coverType?: string
): Promise<void> {
  // 先传文件、最后才 bump —— 顺序反了会让卡片拿新 URL 去拉还没传完的内容。
  await replaceItemRoleFiles(publicId, 'cover', file, false, coverType);
  if (position !== undefined) {
    await updateItem(publicId, { coverPosition: normalizeCoverPosition(position) });
  }
  touchFileVersion(publicId, 'cover');
}

/** 保存条目封面显示位置（`PATCH /items/:publicId`；空/非法归一为空串 = 居中） */
export async function saveItemCoverPosition(publicId: string, position: string): Promise<void> {
  await updateItem(publicId, { coverPosition: normalizeCoverPosition(position) });
}

/** 是否为「图片 URL」封面文件（新链路：保存为 `text/uri-list` / `.url`） */
export function isUrlCoverFile(file: Pick<VaultFile, 'mime' | 'name'>): boolean {
  return file.mime === 'text/uri-list' || /\.url$/i.test(String(file.name || ''));
}

/** 是否为 HTML 封面文件行（MIME 或扩展名任一命中即可） */
export function isHtmlCoverFile(file: Pick<VaultFile, 'mime' | 'name'>): boolean {
  return file.mime === 'text/html' || /\.html?$/i.test(String(file.name || ''));
}

/**
 * 按文件行类型解析封面/展示图源
 *
 *   · `.url` / text/uri-list → 读文本得到外链 URL，放 `url`；
 *   · 自包含 HTML → 读源码放 `html`；历史「URL 被包成 HTML」则还原成外链 `url`；
 *   · 普通图片 → 同源 `fileUrl`（带版本戳）放 `url`。
 *
 * @param publicId 条目对外标识
 * @param role 文件角色
 * @param file 文件行
 * @returns `{ html, url }`；读取失败时返回两个空串
 */
export async function resolveRoleFileSource(
  publicId: string,
  role: string,
  file: VaultFile
): Promise<{ html: string; url: string }> {
  const url = fileUrl(publicId, role, 0, getFileVersion(publicId, role));
  if (isUrlCoverFile(file)) {
    try {
      const text = (await fetch(url, { credentials: 'include' }).then(res => res.text())).trim();
      return /^https?:\/\/\S+$/i.test(text) ? { html: '', url: text } : { html: '', url: '' };
    } catch {
      return { html: '', url: '' };
    }
  }
  if (!isHtmlCoverFile(file)) return { html: '', url };
  try {
    const text = await fetch(url, { credentials: 'include' }).then(res => res.text());
    const inner = unwrapCoverImageHtml(text);
    return inner ? { html: '', url: inner } : { html: text, url: '' };
  } catch {
    return { html: '', url: '' };
  }
}

/**
 * 条目当前封面内容（供库页「更换封面」弹窗回填）
 *
 * 从条目详情的 `files` 里找 `cover` role 第 0 张：
 *   · 自包含 HTML → 取文本源码放 `html`（历史包装被包成 HTML 的 URL 则还原成 `url`）；
 *   · 图片 URL（.url）/ 图片 → `url`（URL 文本取外链原文；普通图片取同源 `fileUrl`）；
 *   · 还没有封面 → 两者皆空串。
 * `position` 取条目列 `coverPosition`（空/非法回落 `"50% 50%"`），供弹窗回填位置控件。
 *
 * @param publicId 条目对外标识
 * @returns `{ html, url, position }`；读取失败时返回空串与默认位置
 */
export async function resolveItemCoverSource(
  publicId: string
): Promise<{ html: string; url: string; position: string }> {
  const detail = await fetchItem(publicId);
  const position = normalizeCoverPosition(detail.coverPosition) || '50% 50%';
  const file = (detail.files ?? []).find(row => row.role === 'cover' && (row.index ?? 0) === 0);
  if (!file) return { html: '', url: '', position };
  const source = await resolveRoleFileSource(publicId, 'cover', file);
  return { ...source, position };
}

/**
 * 清空条目 `cover` role 的全部文件（库页「清除封面」动作）
 *
 * 后端同 role 是追加语义：删第 0 张会循环重排，循环 `targets.length` 次即删光。
 *
 * @param publicId 条目对外标识
 * @returns 无异常即成功
 */
export async function clearItemCoverFiles(publicId: string): Promise<void> {
  const detail = await fetchItem(publicId);
  const targets = (detail.files ?? []).filter(row => row.role === 'cover');
  for (let i = 0; i < targets.length; i++) {
    await deleteItemFile(publicId, 'cover', 0);
  }
  touchFileVersion(publicId, 'cover');
}

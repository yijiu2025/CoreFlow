/**
 * 条目封面文件描述（检索摘要 `cover` 字段的唯一计算点）
 *
 * 封面是 `vault_files` 里某个 role 的第 0 张，可能有三种形态：
 *   · 普通图片（image/*） → 卡片直接 `<img src="{src}"`；
 *   · 图片 URL（text/uri-list / `.url`） → 读文本得到外链 URL，卡片直接用 `<img>`；
 *   · 自包含 HTML（text/html） → 卡片走 iframe inline 跑动效。
 *
 * [!] 历史数据兼容：旧保存链路曾把图片 URL 包成 `<style>…</style><img src="url" alt="">`
 *     的 HTML 落库。这里识别这层固定包装并还原为外链 URL（`isHtml: false` + `url`），
 *     避免卡片仍按 iframe 渲染破图、回填落进代码页。普通 HTML 封面不受影响。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import fs from 'node:fs';
import { createLogger } from '../../../framework/support/log/index.js';
import storageService from './storage.service.js';

const log = createLogger('app.vault.cover-source');

/** 历史 coverImageHtml 包装的整段结构（必须整段精确匹配，避免误伤真实 HTML 封面） */
const COVER_HTML_WRAPPER =
  /^<style>html,body\{margin:0;height:100%;overflow:hidden;background:#0b1020\}img\{width:100%;height:100%;object-fit:cover;display:block\}<\/style><img src="([^"]+)" alt="">$/;

/** 整段就是一个 http(s) 图片地址（`.url` 文件内容判定） */
const HTTP_URL_PATTERN = /^https?:\/\/[^\s"'<>]+$/i;

/**
 * 识别「被包成 HTML 的图片 URL」（历史 coverImageHtml 产物）并还原 URL
 *
 * @param {string} html HTML 文本
 * @returns {string} 还原出的 URL；不是包装产物返回空串
 */
function unwrapCoverImageHtml(html) {
  const text = String(html || '');
  const matched = text.match(COVER_HTML_WRAPPER);
  return matched ? matched[1].replace(/&quot;/g, '"') : '';
}

/**
 * 默认读文件文本：DB `storage_path` → 本应用私有存储绝对路径 → UTF-8 文本
 *
 * @param {object} file vault_files 行
 * @returns {Promise<string|null>} 文本；文件缺失/越界/读失败返回 null
 */
async function readStoredText(file) {
  try {
    const abs = storageService.read(file.storagePath);
    return await fs.promises.readFile(abs, 'utf8');
  } catch (err) {
    log.warn(`⚠️ [Vault] 读取封面文本失败 ${file.publicId || ''}/${file.role || ''}: ${err.message}`);
    return null;
  }
}

/**
 * 计算一个封面文件的对外描述
 *
 * @param {object} file vault_files 行（需含 role/mime/name/storagePath）
 * @param {string} publicId 条目对外标识（普通图片拼同源文件地址用）
 * @param {(file: object) => Promise<string|null>} [readText] 文本读取器（测试可注入）
 * @returns {Promise<{role: string, isHtml: boolean, url: string|null}>} 封面描述
 */
async function describeCoverFile(file, publicId, readText = readStoredText) {
  const role = String(file.role || '');
  const name = String(file.name || '');
  const mime = String(file.mime || '');
  const isUrlFile = mime === 'text/uri-list' || /\.url$/i.test(name);
  const isHtmlFile = mime === 'text/html' || /\.html?$/i.test(name);

  if (isUrlFile) {
    const text = String((await readText(file)) || '').trim();
    const url = HTTP_URL_PATTERN.test(text) ? text : null;
    return { role, isHtml: false, url };
  }

  if (isHtmlFile) {
    const text = await readText(file);
    if (text !== null) {
      const inner = unwrapCoverImageHtml(text);
      if (inner) return { role, isHtml: false, url: inner };
    }
    return { role, isHtml: true, url: null };
  }

  // 普通图片：同源文件流地址（与 toFileView 的 url 拼接规则一致，不带版本戳）
  const url = `/api/vault/v1/items/${encodeURIComponent(publicId)}/files/${encodeURIComponent(role)}`;
  return { role, isHtml: false, url };
}

export { describeCoverFile, unwrapCoverImageHtml };

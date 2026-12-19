/**
 * 条目封面文件描述（检索摘要 `cover` 字段的唯一计算点）
 *
 * 封面类型在**设置时**已显式落库（`vault_items.cover_type`：image / url / html），
 * 这里只做两件事：
 *   1. `describeCoverFileWithMeta(file, publicId, coverType)`：按显式类型描述封面；
 *   2. `describeCoverFile(file, publicId)`：`cover_type` 为空（历史数据/迁移前）时的
 *      兜底——按文件形态推断一次类型，结果与显式字段同构。
 *
 * 描述结构统一为 `{ role, type, url }`：
 *   · type  = 'image' | 'url' | 'html'（image/url→`<img src={url}>`、html→iframe 渲染）；
 *   · url   = image 时同源文件流地址 / url 时读盘还原的外链；html 时为 null；
 * 是否 HTML 由 `type === 'html'` 单一判定（历史冗余的 `isHtml` 已合并进 type）。
 *
 * [!] 历史数据兼容：旧保存链路曾把图片 URL 包成 `<style>…</style><img src="url" alt="">`
 *     的 HTML 落库。推断与显式类型都不用管它 —— 包装体在迁移时已按 url 回填；
 *     兜底路径（`cover_type` 为空）读到包装体同样还原为外链 URL（`type:'url'` + `url`）。
 *
 * @author yijiu2025
 * @since 2026-12-19（cover_type 显式类型改造）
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

/** 封面类型闭集（与 `vault_items.cover_type` / `vault_collections.cover_type` 一致） */
const COVER_TYPES = new Set(['image', 'url', 'html']);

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
 * 归一化显式类型：闭集外（空/非法/未知值）返回空串
 *
 * @param {string} coverType 显式类型字段（vault_items.cover_type）
 * @returns {string} image / url / html / ''
 */
function normalizeCoverType(coverType) {
  const value = String(coverType || '').trim().toLowerCase();
  return COVER_TYPES.has(value) ? value : '';
}

/**
 * 按显式类型描述封面（`cover_type` 有值时走这里，不做任何推断）
 *
 * @param {object} file vault_files 行（需含 role/name/storagePath）
 * @param {string} publicId 条目对外标识（image 类型拼同源文件地址用）
 * @param {string} coverType 显式类型（image / url / html）
 * @param {(file: object) => Promise<string|null>} [readText] 文本读取器（测试可注入）
 * @returns {Promise<{role: string, type: string, url: string|null}>} 封面描述
 */
async function describeCoverFileWithMeta(file, publicId, coverType, readText = readStoredText) {
  const role = String(file.role || '');
  const type = normalizeCoverType(coverType);
  if (!type) return describeCoverFile(file, publicId, readText);

  if (type === 'image') {
    // 同源文件流地址（与 toFileView 的 url 拼接规则一致，不带版本戳）
    const url = `/api/vault/v1/items/${encodeURIComponent(publicId)}/files/${encodeURIComponent(role)}`;
    return { role, type, url };
  }

  if (type === 'url') {
    const text = String((await readText(file)) || '').trim();
    const url = HTTP_URL_PATTERN.test(text) ? text : null;
    return { role, type, url };
  }

  // html：读盘还原历史包装体（包装体 = 图片外链，按 url 描述）；真实 HTML 保持 iframe 渲染
  const text = await readText(file);
  if (text !== null) {
    const inner = unwrapCoverImageHtml(text);
    if (inner) return { role, type: 'url', url: inner };
  }
  return { role, type, url: null };
}

/**
 * 按文件形态推断封面类型（`cover_type` 为空的历史数据兜底；推断规则与迁移回填一致）
 *
 * @param {object} file vault_files 行（需含 role/mime/name/storagePath）
 * @param {string} publicId 条目对外标识
 * @param {(file: object) => Promise<string|null>} [readText] 文本读取器（测试可注入）
 * @returns {Promise<{role: string, type: string, url: string|null}>} 封面描述
 */
async function describeCoverFile(file, publicId, readText = readStoredText) {
  const role = String(file.role || '');
  const mime = String(file.mime || '');
  const name = String(file.name || '');

  if (mime.startsWith('image/')) {
    return describeCoverFileWithMeta(file, publicId, 'image', readText);
  }
  if (mime === 'text/uri-list' || /\.url$/i.test(name)) {
    return describeCoverFileWithMeta(file, publicId, 'url', readText);
  }
  if (mime === 'text/html' || /\.html?$/i.test(name)) {
    const described = await describeCoverFileWithMeta(file, publicId, 'html', readText);
    // html 分支内部已处理包装体还原（返回 type:'url'），直接透传
    return described;
  }

  // 其它（text/plain 坏数据等）：无 url 可给，type 留空串（前端按未设置渲染占位）
  return { role, type: '', url: null };
}

export { describeCoverFile, describeCoverFileWithMeta, normalizeCoverType, unwrapCoverImageHtml };

/**
 * 藏宝阁条目服务 · 校验与规范化
 *
 * 从 item.service.js 拆出的纯逻辑：闭集常量、错误映射、标签/可见性归一。
 * 不碰 DAO、不做 IO；主服务 import 后保持原有对外导出不变。
 *
 * 2026-12-13 新契约：旧 `kind` / `meta` / `status` / `slotContents` 校验已删除，
 * 积木字段统一由 `utils/field-schema.js#validateOther` 按积木 fieldSchema 校验。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.vault.item.validation');
/** 可见性闭集（§11 会员等级分层：全员 / vip+ / 仅超管） */
const VISIBILITIES = ['public', 'vip_only', 'admin_only'];

const TITLE_MAX = 200;
const SUMMARY_MAX = 4000;
const TAG_MAX = 40;
const TAGS_MAX_COUNT = 30;
/** 单页上限 */
const PAGE_SIZE_MAX = 100;
/** manifest 一次导出的条数上限（AI 摸底用，超了请走 search 分页） */
const MANIFEST_LIMIT = 2000;

/** 对外标识长度：`randomBytes(9).toString('base64url')` 恰好 12 位 */
const PUBLIC_ID_BYTES = 9;
/** 冲突重试次数（12 位 base64url 空间 2^72，撞一次已是概率事件） */
const PUBLIC_ID_RETRY = 5;

/**
 * 把 service 抛出的带前缀错误翻译成 HTTP 响应
 *
 * 约定：`FORBIDDEN:` → 403、`NOT_FOUND:` → 404、`CONFLICT:` → 409、
 * `FILE_TOO_LARGE:` → 413、其余已知前缀 → 400；未识别的一律 500 并记 error。
 *
 * @param {import('fastify').FastifyReply} reply Fastify 响应
 * @param {Error} err 服务层错误
 * @param {string} [fallback='操作失败'] 兜底文案
 * @returns {import('fastify').FastifyReply} 响应
 */
function mapServiceError(reply, err, fallback = '操作失败') {
  const message = String(err?.message || '');
  const cut = prefix => message.slice(prefix.length);
  if (message.startsWith('FORBIDDEN:')) return reply.result.forbidden(cut('FORBIDDEN:'));
  if (message.startsWith('NOT_FOUND:')) return reply.result.notFound(cut('NOT_FOUND:'));
  if (message.startsWith('CONFLICT:')) return reply.result.conflict(cut('CONFLICT:'));
  if (message.startsWith('FILE_TOO_LARGE:')) return reply.result.fail(cut('FILE_TOO_LARGE:'), null, 413);
  if (
    message.startsWith('INVALID_PARAM:') ||
    message.startsWith('INVALID_ROLE:') ||
    message.startsWith('MIME_NOT_ALLOWED:') ||
    message.startsWith('INVALID_MIME:')
  ) {
    // 前缀对 AI 有用（它据此判断该改 blockCode 还是改文件），故原样透出 message
    return reply.result.badRequest(message);
  }
  log.error(`❌ [Vault] 未预期的服务层错误: ${message}`, err);
  return reply.result.internalError(fallback);
}

/**
 * 取可用的数字主键（`request.state.user.userId`）
 *
 * 🔴 用 `userId` 而不是 `sub`：`sub` / `uid` 是对外 UUID，写进 `owner_id` 会让
 *    归属判据永远对不上（且列是 BIGINT，直接写会静默截断）。凭据没有用户主键
 *    （client_token / 服务凭证）时按 401 前的最后一道闸拒绝。
 *
 * @param {object|null} user `request.state.user`
 * @returns {number} 用户数字主键
 * @throws {Error} `FORBIDDEN:` 无用户身份
 */
function requireUserId(user) {
  const value = Number(user?.userId);
  if (!Number.isInteger(value) || value <= 0) throw new Error('FORBIDDEN:当前凭证没有用户身份');
  return value;
}

/**
 * 归一标签数组
 * @param {unknown} value 原始标签
 * @returns {string[]} 去重去空的标签
 */
function normalizeTags(value) {
  if (!Array.isArray(value)) return [];
  const cleaned = value
    .filter(item => typeof item === 'string')
    .map(item => item.trim().slice(0, TAG_MAX))
    .filter(Boolean);
  return [...new Set(cleaned)].slice(0, TAGS_MAX_COUNT);
}

/**
 * 归一可见性
 * @param {unknown} value 原始值
 * @returns {string} public | vip_only | admin_only
 * @throws {Error} `INVALID_PARAM:`
 */
function normalizeVisibility(value) {
  // §11：默认 public（全员可读），旧默认值 private 废弃
  if (value === undefined || value === null || value === '') return 'public';
  const text = String(value).trim();
  if (!VISIBILITIES.includes(text)) throw new Error(`INVALID_PARAM:visibility 只能是 ${VISIBILITIES.join(' / ')}`);
  return text;
}

export {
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
};

/**
 * 藏宝阁条目服务 · 校验与规范化
 *
 * 从 item.service.js 拆出的纯逻辑：闭集常量、字段校验、模板契约校验、搜索文本构建。
 * 不碰 DAO、不做 IO；主服务 import 后保持原有对外导出不变。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.vault.item.validation');
/** 可见性闭集（§11 会员等级分层：全员 / vip+ / 仅超管） */
const VISIBILITIES = ['public', 'vip_only', 'admin_only'];
/** 状态闭集 */
const STATUSES = ['draft', 'ready', 'archived'];

const TITLE_MAX = 200;
const SUMMARY_MAX = 4000;
const TAG_MAX = 40;
const TAGS_MAX_COUNT = 30;
/** searchText 上限：MySQL TEXT 够大，但 LIKE 全表扫的代价与长度正相关 */
const SEARCH_TEXT_MAX = 8000;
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
    message.startsWith('INVALID_KIND:') ||
    message.startsWith('INVALID_ROLE:') ||
    message.startsWith('MIME_NOT_ALLOWED:') ||
    message.startsWith('INVALID_MIME:')
  ) {
    // 前缀对 AI 有用（它据此判断该改 kind 还是改文件），故原样透出 message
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
 * 归一 meta：只接受 plain object（数组/标量说明写入方搞错了，给空对象比抛错有用）
 * @param {unknown} value 原始 meta
 * @returns {object} kind 专属字段
 */
function normalizeMeta(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/**
 * 归一 Markdown 槽位内容：{ [slot.key]: 原文 }
 * 只收字符串；单槽上限 200KB，避免一个条目把详情响应撑爆。
 * @param {unknown} value 原始 slotContents
 * @returns {Record<string, string>} 归一结果
 */
const SLOT_CONTENT_MAX = 200 * 1024;
function normalizeSlotContents(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (typeof val === 'string' && key.length <= 64) out[key] = val.slice(0, SLOT_CONTENT_MAX);
  }
  return out;
}

/* ── 写入契约校验：meta + slotContents ─────────────────────────────────
 *
 * 🔴 只严查模板**声明**的东西：
 *    - `meta` 里未被 `metaFields` 声明的键（tech/canvas/grid/ratios/place/assert…）放行，
 *      它们是详情页规格区的既有数据，拦掉等于废掉现有编辑功能；
 *    - `slotContents` 反过来严格：键必须是模板声明的 Markdown 槽位，多一个都不收 ——
 *      AI 最容易在这里塞野字段，而它又是独立数据库列，错了不会在 meta 里显形。
 * 🔴 报错一律 `INVALID_PARAM:` 并点名到键，不静默截断/丢弃：写不进去就让写入方知道。
 */

/**
 * 严格检查 slotContents 的**原始形状**（必须在归一化之前调用）
 *
 * normalizeSlotContents 对超长值静默截断、对非字符串静默丢弃 —— 那是读历史数据的宽容路径；
 * 写入前必须先过这一关，让写错的人收到明确报错，而不是「存进去了但内容被悄悄改掉」。
 * @param {unknown} value 原始 slotContents
 * @returns {void}
 * @throws {Error} `INVALID_PARAM:`
 */
function assertSlotContentsShape(value) {
  if (value === undefined || value === null) return;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('INVALID_PARAM:slotContents 必须是对象');
  }
  for (const [key, text] of Object.entries(value)) {
    if (key.length > 64) throw new Error(`INVALID_PARAM:slotContents 字段名过长：${key}`);
    if (typeof text !== 'string') throw new Error(`INVALID_PARAM:slotContents.${key} 必须是字符串`);
    if (text.length > SLOT_CONTENT_MAX) {
      throw new Error(`INVALID_PARAM:slotContents.${key} 超过 ${SLOT_CONTENT_MAX} 字符上限`);
    }
  }
}

/** 单个 meta 字符串字段上限 */
const META_FIELD_MAX = 8000;
/** 单个 meta 数组字段上限 */
const META_ARRAY_MAX = 200;
/** meta 顶层键数上限（与 items.js 的 maxProperties 对齐） */
const META_KEYS_MAX = 200;

/**
 * 校验一个模板声明字段的值
 * @param {object} field metaFields 里的一项
 * @param {unknown} value 写入值
 * @param {boolean} isCreate 是否新建（必填值只在新建时按"缺失"拦）
 * @returns {void}
 * @throws {Error} `INVALID_PARAM:`
 */
function validateMetaField(field, value) {
  const { key, type, values } = field;
  const empty = value === undefined || value === null || value === '';
  // 必填由调用方在遍历完全部字段后统一判断（字段根本没出现在 meta 里时也要拦）
  if (empty) return;

  switch (type) {
    case 'string':
    case 'color':
      if (typeof value !== 'string') throw new Error(`INVALID_PARAM:字段 ${key} 必须是字符串`);
      if (value.length > META_FIELD_MAX) {
        throw new Error(`INVALID_PARAM:字段 ${key} 超过 ${META_FIELD_MAX} 字上限`);
      }
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`INVALID_PARAM:字段 ${key} 必须是数字`);
      }
      break;
    case 'boolean':
      if (typeof value !== 'boolean') throw new Error(`INVALID_PARAM:字段 ${key} 必须是布尔值`);
      break;
    case 'enum':
      if (typeof value !== 'string' || !Array.isArray(values) || !values.includes(value)) {
        throw new Error(`INVALID_PARAM:字段 ${key} 只能是：${(values || []).join(' / ')}`);
      }
      break;
    case 'array':
      if (!Array.isArray(value)) throw new Error(`INVALID_PARAM:字段 ${key} 必须是数组`);
      if (value.length > META_ARRAY_MAX) {
        throw new Error(`INVALID_PARAM:字段 ${key} 最多 ${META_ARRAY_MAX} 项`);
      }
      break;
    case 'object':
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`INVALID_PARAM:字段 ${key} 必须是对象`);
      }
      break;
    default:
      break;
  }
}

/**
 * 按模板契约校验写入的 meta 与 slotContents
 *
 * @param {{template: object|null, meta: object|null, slotContents: object|null, isCreate: boolean}} params
 *        传 null 表示本次没有写这个字段（PATCH 的部分更新语义）
 * @returns {void}
 * @throws {Error} `INVALID_PARAM:`
 */
function validateTemplateContract({ template, meta = null, slotContents = null, isCreate = false }) {
  if (!template) return;

  if (meta && typeof meta === 'object') {
    const fields = Array.isArray(template.metaFields) ? template.metaFields : [];
    const fieldByKey = new Map(fields.map(field => [field.key, field]));
    const keys = Object.keys(meta);
    if (keys.length > META_KEYS_MAX) {
      throw new Error(`INVALID_PARAM:meta 字段太多（上限 ${META_KEYS_MAX}）`);
    }
    for (const key of keys) {
      if (key.length > 64) throw new Error(`INVALID_PARAM:meta 字段名过长：${key}`);
      const field = fieldByKey.get(key);
      if (field) {
        validateMetaField(field, meta[key]);
      } else if (typeof meta[key] === 'function' || typeof meta[key] === 'symbol') {
        // 模板没声明的键放行（结构化字段），但函数/符号这种写不进 JSON 的必须拦
        throw new Error(`INVALID_PARAM:meta.${key} 的值不能写入`);
      }
    }
    // 必填字段无论「没写」还是「写空」都要拦；整份写回语义下 update 也不能清空
    for (const field of fields) {
      if (!field.required) continue;
      const value = meta[field.key];
      if (value === undefined || value === null || value === '') {
        const name = `${field.key}（${field.label || field.key}）`;
        throw new Error(isCreate ? `INVALID_PARAM:缺少必填字段 ${name}` : `INVALID_PARAM:必填字段 ${name} 不能清空`);
      }
    }
  }

  if (slotContents && typeof slotContents === 'object') {
    const slots = Array.isArray(template.slots) ? template.slots : [];
    const mdKeys = new Set(slots.filter(slot => slot && slot.type === 'markdown').map(slot => slot.key));
    for (const [key, text] of Object.entries(slotContents)) {
      if (!mdKeys.has(key)) {
        throw new Error(
          `INVALID_PARAM:slotContents 含模板未声明的槽位 "${key}"` +
            `（该模板的 Markdown 槽位：${[...mdKeys].join(' / ') || '无'}）`
        );
      }
      if (typeof text !== 'string') throw new Error(`INVALID_PARAM:slotContents.${key} 必须是字符串`);
      if (text.length > SLOT_CONTENT_MAX) {
        throw new Error(`INVALID_PARAM:slotContents.${key} 超过 ${SLOT_CONTENT_MAX} 字符上限`);
      }
    }
    if (isCreate) {
      for (const slot of slots) {
        if (!slot || slot.type !== 'markdown' || !slot.required) continue;
        if (!String(slotContents[slot.key] ?? '').trim()) {
          throw new Error(`INVALID_PARAM:缺少必填内容「${slot.label || slot.key}」`);
        }
      }
    }
  }
}

/**
 * 递归摊平 meta 的值（搜索文本用）
 * @param {unknown} value 任意 JSON 片段
 * @param {string[]} out 收集器
 * @param {number} depth 当前深度
 * @returns {void}
 */
function flattenValue(value, out, depth = 0) {
  if (value === null || value === undefined || depth > 3) return;
  if (Array.isArray(value)) {
    for (const item of value) flattenValue(item, out, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const item of Object.values(value)) flattenValue(item, out, depth + 1);
    return;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    const text = String(value).trim();
    if (text) out.push(text);
  }
}

/**
 * 构建 searchText：title + summary + tags + meta 扁平化
 *
 * 为什么不建全文索引：MySQL 全文插件在各环境不一定可用，LIKE 是唯一可移植的做法；
 * 这把「AI 能不能搜到」押在元数据质量上，正是产品定位（元数据比文件重要）。
 *
 * @param {{title?: string, summary?: string, tags?: string[], meta?: object}} fields 元数据
 * @returns {string} 扁平化文本
 */
function buildSearchText(fields) {
  const parts = [fields.title, fields.summary].filter(Boolean).map(text => String(text).trim());
  for (const tag of fields.tags || []) parts.push(String(tag));
  flattenValue(fields.meta || {}, parts);
  return parts.filter(Boolean).join(' ').slice(0, SEARCH_TEXT_MAX);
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

/**
 * 归一状态
 * @param {unknown} value 原始值
 * @returns {string} draft | ready | archived
 * @throws {Error} `INVALID_PARAM:`
 */
function normalizeStatus(value) {
  if (value === undefined || value === null || value === '') return 'draft';
  const text = String(value).trim();
  if (!STATUSES.includes(text)) throw new Error(`INVALID_PARAM:status 只能是 ${STATUSES.join(' / ')}`);
  return text;
}

export {
  VISIBILITIES,
  STATUSES,
  TITLE_MAX,
  SUMMARY_MAX,
  TAG_MAX,
  TAGS_MAX_COUNT,
  SEARCH_TEXT_MAX,
  PAGE_SIZE_MAX,
  MANIFEST_LIMIT,
  PUBLIC_ID_BYTES,
  PUBLIC_ID_RETRY,
  SLOT_CONTENT_MAX,
  META_FIELD_MAX,
  META_ARRAY_MAX,
  META_KEYS_MAX,
  mapServiceError,
  requireUserId,
  normalizeTags,
  normalizeMeta,
  normalizeSlotContents,
  assertSlotContentsShape,
  validateMetaField,
  validateTemplateContract,
  buildSearchText,
  normalizeVisibility,
  normalizeStatus
};

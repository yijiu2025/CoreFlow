/**
 * 藏宝阁积木字段契约（field_schema）—— 纯函数校验层
 *
 * 🔴 `field_schema` 是积木 `other` 数据的**唯一真相源**：校验、前端表单、
 *    全文索引白名单、填空骨架，全部从这里派生，不得另立一份字段清单。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §1.4 / §2.1 / §2.2 / §2.3 / §2.4
 *
 * 三条红线（§2.3）：
 *   1. 白名单：`other` 的键必须都在 field_schema 声明的 key 内，未知键拒绝；
 *   2. 原型污染：显式拒绝 `__proto__` / `constructor` / `prototype`（含嵌套）；
 *   3. 上限：字符串 ≤ 8000（markdown 字段 ≤ 20000）、数组 ≤ 200、嵌套深度 ≤ 4、顶层键 ≤ 200。
 *
 * 错误一律 `INVALID_PARAM:` 前缀，交由 item-validation.js#mapServiceError 翻译成 400。
 * 本文件不碰 DAO、不做 IO，可独立单测。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */

/** 字段类型闭集（§2.1）；file 类型的数据走 files 槽位，不进 other */
const FIELD_TYPES = new Set([
  'string',
  'text',
  'markdown',
  'number',
  'boolean',
  'color',
  'enum',
  'array',
  'object',
  'json',
  'file'
]);

/** 硬上限（§2.3）：声明值超过硬上限时按硬上限收紧，不放宽。
 *  深度 4 = 「数组 → 对象 → 标量」结构化列表的最低需求（如 items: [{title, prompt}]），
 *  从 3 放宽到 4（放宽方向符合 §2.3 规则 6）。 */
const STRING_HARD_MAX = 8000;
/** Markdown 文档正文通常远长于普通字符串，单独放宽到 20000 字（与全文索引截断上限一致） */
const MARKDOWN_HARD_MAX = 20000;
const ARRAY_HARD_MAX = 200;
const DEPTH_HARD_MAX = 4;
const TOP_KEYS_HARD_MAX = 200;

/** 危险键：原型污染防护，大小写敏感（JS 原型属性名固定小写） */
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * 判是否普通对象（拒绝数组 / null / Date 等）
 * @param {unknown} value 待判定值
 * @returns {boolean}
 */
function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 判空值（required 字段用）：undefined / null / 空串视为空
 * 与 item-validation.js#mapServiceError 的 400 口径一致，避免两套必填语义漂移。
 * @param {unknown} value 待判定值
 * @returns {boolean}
 */
function isEmpty(value) {
  return value === undefined || value === null || value === '';
}

/**
 * 递归扫描原型污染键 —— 对象键与数组元素都要查（数组里套对象同样危险）
 * @param {unknown} value 任意 JSON 片段
 * @param {string} path 当前路径（报错用）
 * @param {number} depth 当前深度
 * @returns {void}
 * @throws {Error} `INVALID_PARAM:`
 */
function assertNoPrototypeKeys(value, path, depth = 0) {
  if (depth > DEPTH_HARD_MAX) return; // 深度超限由 assertDepth 单独报错，这里只管键
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) assertNoPrototypeKeys(value[i], `${path}[${i}]`, depth + 1);
    return;
  }
  if (!isPlainObject(value)) return;
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) throw new Error(`INVALID_PARAM:字段 ${path || 'other'} 含非法键 "${key}"`);
    assertNoPrototypeKeys(value[key], path ? `${path}.${key}` : key, depth + 1);
  }
}

/**
 * 检查嵌套深度（数组与对象每深入一层 +1，超过上限拒绝）
 * @param {unknown} value 任意 JSON 片段
 * @param {string} path 当前路径（报错用）
 * @param {number} depth 当前深度（顶层字段值算 1）
 * @returns {void}
 * @throws {Error} `INVALID_PARAM:`
 */
function assertDepth(value, path, depth = 1) {
  if (depth > DEPTH_HARD_MAX) {
    throw new Error(`INVALID_PARAM:字段 ${path} 嵌套超过 ${DEPTH_HARD_MAX} 层`);
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) assertDepth(value[i], `${path}[${i}]`, depth + 1);
    return;
  }
  if (isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) assertDepth(child, `${path}.${key}`, depth + 1);
  }
}

/**
 * 校验单个字段的标量/数组/对象值
 *
 * @param {object} field field_schema 的一项
 * @param {unknown} value 该字段的值（已确认非空；空值由 required 逻辑处理）
 * @param {string} path 报错路径
 * @returns {void}
 * @throws {Error} `INVALID_PARAM:`
 */
function validateFieldValue(field, value, path) {
  const type = String(field.type || 'string');
  const label = field.label || field.key || path;

  switch (type) {
    case 'string':
    case 'text':
    case 'color': {
      if (typeof value !== 'string') throw new Error(`INVALID_PARAM:字段 ${path} 必须是字符串`);
      const max = Math.min(Number(field.maxLength) || STRING_HARD_MAX, STRING_HARD_MAX);
      if (value.length > max) throw new Error(`INVALID_PARAM:字段 ${path} 超过 ${max} 字上限`);
      break;
    }
    case 'markdown': {
      if (typeof value !== 'string') throw new Error(`INVALID_PARAM:字段 ${path} 必须是字符串`);
      const max = Math.min(Number(field.maxLength) || MARKDOWN_HARD_MAX, MARKDOWN_HARD_MAX);
      if (value.length > max) throw new Error(`INVALID_PARAM:字段 ${path} 超过 ${max} 字上限`);
      break;
    }
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`INVALID_PARAM:字段 ${path} 必须是数字`);
      }
      break;
    }
    case 'boolean': {
      if (typeof value !== 'boolean') throw new Error(`INVALID_PARAM:字段 ${path} 必须是布尔值`);
      break;
    }
    case 'enum': {
      const values = Array.isArray(field.values) ? field.values : [];
      if (typeof value !== 'string' || !values.includes(value)) {
        throw new Error(`INVALID_PARAM:字段 ${path} 只能是：${values.join(' / ')}`);
      }
      break;
    }
    case 'array': {
      if (!Array.isArray(value)) throw new Error(`INVALID_PARAM:字段 ${path} 必须是数组`);
      const max = Math.min(Number(field.maxItems) || ARRAY_HARD_MAX, ARRAY_HARD_MAX);
      if (value.length > max) throw new Error(`INVALID_PARAM:字段 ${path} 最多 ${max} 项`);
      const itemType = field.itemType ? String(field.itemType) : '';
      if (itemType && FIELD_TYPES.has(itemType) && itemType !== 'file') {
        value.forEach((item, idx) => {
          // 复用同一校验入口：伪造一个无 key 的字段项，错误路径带上数组下标
          validateFieldValue({ type: itemType, values: field.values }, item, `${path}[${idx}]`);
        });
      }
      // 对象数组声明了列类型（如 Markdown 多条文档的 title/content）时按列校验
      if (itemType === 'object' && Array.isArray(field.fields)) {
        const cols = field.fields.filter(
          col =>
            col && typeof col.key === 'string' && col.key && typeof col.type === 'string' && FIELD_TYPES.has(col.type)
        );
        if (cols.length) {
          value.forEach((item, idx) => {
            if (!isPlainObject(item)) return;
            for (const col of cols) {
              const colVal = item[col.key];
              if (isEmpty(colVal)) {
                if (col.required) {
                  throw new Error(`INVALID_PARAM:字段 ${path}[${idx}].${col.key} 不能为空`);
                }
                continue;
              }
              validateFieldValue({ ...col }, colVal, `${path}[${idx}].${col.key}`);
            }
          });
        }
      }
      break;
    }
    case 'object': {
      if (!isPlainObject(value)) throw new Error(`INVALID_PARAM:字段 ${path} 必须是对象`);
      break;
    }
    case 'json': {
      // json 允许任意合法 JSON 值（对象 / 数组 / 标量），只强约束深度与危险键（外层统一做）
      if (value === undefined) throw new Error(`INVALID_PARAM:字段 ${path} 不能是 undefined`);
      break;
    }
    case 'file': {
      // file 类型的数据走 files 槽位，不进 other —— 若调用方误传，明确拒绝而非静默丢弃
      throw new Error(`INVALID_PARAM:字段 ${path}（${label}）是文件字段，应通过 files 提交`);
    }
    default: {
      throw new Error(`INVALID_PARAM:字段 ${path} 的类型 "${type}" 不在允许清单内`);
    }
  }
}

/**
 * 校验积木的 `other` 数据（§2.3 全文）
 *
 * @param {unknown} other 待写入的结构化字段数据
 * @param {Array<object>} fieldSchema 积木的 field_schema（唯一真相源）
 * @param {{isCreate?: boolean}} [options={}] 选项：isCreate 控制必填语义（更新时不允许清空必填）
 * @returns {object} 校验通过的 plain object（原样返回，不做类型转换）
 * @throws {Error} `INVALID_PARAM:`
 */
function validateOther(other, fieldSchema = [], options = {}) {
  if (other === undefined || other === null) return {};
  if (!isPlainObject(other)) throw new Error('INVALID_PARAM:积木数据 other 必须是对象');

  const schema = Array.isArray(fieldSchema) ? fieldSchema : [];
  const declared = new Map();
  for (const field of schema) {
    if (field && typeof field.key === 'string' && field.key) declared.set(field.key, field);
  }

  // 顶层键数上限
  const keys = Object.keys(other);
  if (keys.length > TOP_KEYS_HARD_MAX) {
    throw new Error(`INVALID_PARAM:积木数据字段太多（上限 ${TOP_KEYS_HARD_MAX}）`);
  }

  // 1. 原型污染 + 3. 深度：对整棵结构统一扫描
  assertNoPrototypeKeys(other, '', 0);
  assertDepth(other, 'other', 1);

  // 2. 白名单 + 3. 类型 + 5. 必填
  for (const key of keys) {
    if (!declared.has(key)) {
      throw new Error(
        `INVALID_PARAM:积木数据含未声明字段 "${key}"（该积木声明的字段：${[...declared.keys()].join(' / ') || '无'}）`
      );
    }
  }
  for (const [key, field] of declared) {
    const value = other[key];
    if (isEmpty(value)) {
      if (field.required && options.isCreate !== false) {
        throw new Error(`INVALID_PARAM:缺少必填字段 ${key}（${field.label || key}）`);
      }
      if (field.required && value === '' && options.isCreate === false) {
        throw new Error(`INVALID_PARAM:必填字段 ${key}（${field.label || key}）不能清空`);
      }
      continue; // 非必填的空值放行（undefined/null/'' 都不写具体校验）
    }
    validateFieldValue(field, value, key);
  }

  return other;
}

/**
 * 生成积木填空骨架（§2.4 A）：从 field_schema 派生空值占位，不落库
 *
 * 用户"填模板写数据"的落点：前端据此渲染表单，填完即 `other`。
 * schema 变了骨架自动跟着变，零漂移。file 类型字段不进骨架（走 files）。
 *
 * @param {Array<object>} fieldSchema 积木的 field_schema
 * @param {object|null} [sampleValues] 预填值（§2.4 B），会覆盖对应字段的空占位
 * @returns {Record<string, unknown>} 填空骨架
 */
function getBlockFillTemplate(fieldSchema = [], sampleValues = null) {
  const out = {};
  for (const field of Array.isArray(fieldSchema) ? fieldSchema : []) {
    if (!field || typeof field.key !== 'string' || !field.key) continue;
    const type = String(field.type || 'string');
    if (type === 'file') continue; // 文件字段走 files 槽位
    switch (type) {
      case 'number':
        out[field.key] = null;
        break;
      case 'boolean':
        out[field.key] = false;
        break;
      case 'array':
        out[field.key] = [];
        break;
      case 'object':
      case 'json':
        out[field.key] = {};
        break;
      default:
        out[field.key] = '';
    }
  }
  // 叠加预填值（§2.4 B）：只覆盖骨架里声明过的键，sample 中的野键不进骨架
  if (isPlainObject(sampleValues)) {
    for (const key of Object.keys(out)) {
      if (sampleValues[key] !== undefined) out[key] = sampleValues[key];
    }
  }
  return out;
}

/**
 * 扁平化全文索引文本（§1.4）：白名单策略
 *
 * 只收 field_schema 里 `searchable !== false` 且 `type ∈ {string, text, markdown}` 的字段值；
 * JSON / 数字 / 布尔 / 文件 URL 一律不进，避免结构噪声与索引膨胀。上限 20000 字。
 *
 * @param {Array<{other: object, blockId?: string|number, fieldSchema?: Array<object>}>} blockValues 积木实例数据
 * @param {Map<string|number, object>|Record<string, object>} [blocksById] 积木定义索引（key=blockId，值含 fieldSchema）
 *        —— 每项可自带 fieldSchema（优先），否则按 bv.blockId 从 blocksById 查（设计 §1.4 签名）
 * @returns {string} 扁平化文本
 */
/**
 * Markdown → 可检索纯文本：去掉标题 / 列表 / 引用 / 链接 URL 等语法噪声，只留可读文字
 *
 * @param {unknown} raw Markdown 原文
 * @returns {string} 用于全文索引的纯文本
 */
function markdownToSearchText(raw) {
  return String(raw ?? '')
    .replace(/^\s{0,3}(?:```|~~~)[^\n]*$/gm, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/!\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}|>+|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/^\s*\[[ xX]\]\s*/gm, '')
    .replace(/^\s{0,3}(?:[-*_]\s*){3,}$/gm, ' ')
    .replace(/[*_~|#>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function flattenSearchText(blockValues = [], blocksById) {
  const getSchema = id => (blocksById instanceof Map ? blocksById.get(id) : blocksById?.[id]);
  const chunks = [];
  for (const bv of Array.isArray(blockValues) ? blockValues : []) {
    let schema = Array.isArray(bv?.fieldSchema) ? bv.fieldSchema : null;
    if (!schema && blocksById && bv?.blockId !== undefined) {
      schema = getSchema(bv.blockId)?.fieldSchema;
    }
    if (!Array.isArray(schema)) continue;
    for (const f of schema) {
      if (!f || f.searchable === false) continue;
      if (f.type === 'string' || f.type === 'text' || f.type === 'markdown') {
        const v = bv.other?.[f.key];
        if (typeof v === 'string' && v.trim()) {
          chunks.push(f.type === 'markdown' ? markdownToSearchText(v) : v.trim());
        }
        continue;
      }
      // 对象数组：按列声明里的可搜索 string/text/markdown 列展开（如 Markdown 多文档）
      if (f.type === 'array' && f.itemType === 'object' && Array.isArray(f.fields)) {
        const rows = bv.other?.[f.key];
        if (!Array.isArray(rows)) continue;
        const cols = f.fields.filter(
          col =>
            col &&
            typeof col.key === 'string' &&
            col.key &&
            col.searchable !== false &&
            (col.type === 'string' || col.type === 'text' || col.type === 'markdown')
        );
        if (!cols.length) continue;
        for (const row of rows) {
          if (!isPlainObject(row)) continue;
          for (const col of cols) {
            const v = row[col.key];
            if (typeof v === 'string' && v.trim()) {
              chunks.push(col.type === 'markdown' ? markdownToSearchText(v) : v.trim());
            }
          }
        }
      }
    }
  }
  return chunks.join('\n').slice(0, 20000);
}

export {
  FIELD_TYPES,
  STRING_HARD_MAX,
  MARKDOWN_HARD_MAX,
  ARRAY_HARD_MAX,
  DEPTH_HARD_MAX,
  TOP_KEYS_HARD_MAX,
  isPlainObject,
  markdownToSearchText,
  validateOther,
  getBlockFillTemplate,
  flattenSearchText
};

const fieldSchema = { validateOther, getBlockFillTemplate, flattenSearchText };
export default fieldSchema;

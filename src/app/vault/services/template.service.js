/**
 * 藏宝阁内容模板服务：单文件模板扫描 + 数据库叠加合并 + 闭集校验 + 导入导出
 *
 * 定位：把「新建内容需要哪些文件槽位、自动写哪些 meta、有哪些动态表单字段、详情页怎么组合、
 * 给 AI 什么生成提示词」收口成一份结构化模板配置。
 *
 * 两条来源，统一出口：
 *   1. 文件来源（`src/app/vault/templates/*.template.json`）：开发期放进一个文件即可生效，
 *      随 `vault-pack` 一起打进应用包；
 *   2. 数据库来源（`vault_templates`）：运行期通过模板管理界面新建、上传导入、停用或覆写。
 *
 * 判据边界：
 *   - `slots[].role` 严格校验在 `utils/kind.js` 闭集内，绝不产生漂移的野枚举；
 *     模板域**没有 kind 字段** —— 归属由名字、集合树链路与模板决定；
 *   - 有 blocks + 积木 Manifest 时 slots 按积木 editor.fields 自动派生（模板作者不手配槽位）；
 *   - 写操作（新建/导入/编辑/删除）一律要求 `vault_admin` 角色（服务端判断）。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogger } from '../../../framework/support/log/index.js';
import { isAcceptableRole } from '../utils/kind.js';
import templateDao from '../dao/template.dao.js';
import blockDao from '../dao/block.dao.js';
import { deriveTemplateSlots } from './slot-derive.js';

const log = createLogger('app.vault.template');

const DEFAULT_TEMPLATES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../templates');

const CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{1,63}$/;
/** 仅供 DAO 非空列兜底，模板域对外完全没有 kind 概念 */
const LEGACY_TEMPLATE_KIND = 'component';
const SLOT_KEY_PATTERN = /^[a-zA-Z0-9_-]{1,40}$/;
const FIELD_KEY_PATTERN = /^[a-zA-Z0-9_.-]{1,64}$/;
const META_FIELD_TYPES = ['string', 'number', 'boolean', 'color', 'enum', 'array', 'object'];
/** 槽位类型：file = 上传文件；markdown = 在「槽位内容」里写 Markdown 原文 */
const SLOT_TYPES = ['file', 'markdown'];
/** 槽位展示控件（role 积木带出；markdown 槽位固定为 markdown；spec = 声明式规格图） */
const SLOT_UIS = ['image', 'code', 'video', 'audio', 'model3d', 'document', 'any', 'markdown', 'spec'];
// 'doc' = 条目 meta.docMd 的 Markdown 文档板块；默认内置模板不含它，需在模板管理里显式勾选才启用
const DETAIL_SECTIONS = ['liveHtml', 'gallery', 'spec', 'prompt', 'metaRows', 'files', 'metaJson', 'doc'];
/**
 * 模板积木编排：固定封面之外的 6 块版式积木（写入白名单）。
 * 新建/编辑页按这份编排分组收集数据，详情页按它渲染；固定封面不在此列。
 * 适用积木（usage）已按需求删除，不在白名单内。
 */
const TEMPLATE_BLOCK_CODES = [
  'layout-overview',
  'layout-specbar',
  'layout-structure',
  'layout-prompt',
  'layout-files',
  'layout-meta'
];

/** 单个模板的积木编排上限（固定封面之外） */
const MAX_TEMPLATE_BLOCKS = 24;

/** 内置积木目录（与 block.service 同源；纯 fs 盘点，无 DB 依赖） */
const DEFAULT_BLOCKS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../blocks');

/**
 * 盘点内置积木 Manifest 的全部编码（含布局六块与内容积木），供 blocks 写入白名单用。
 * 纯 fs 扫描，单个坏文件跳过不拖垮整表。
 *
 * @returns {string[]} 内置积木编码数组
 */
function loadBuiltinBlockManifests() {
  if (!fs.existsSync(DEFAULT_BLOCKS_DIR)) return [];
  const out = [];
  for (const file of fs.readdirSync(DEFAULT_BLOCKS_DIR)) {
    if (!file.endsWith('.block.json')) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(DEFAULT_BLOCKS_DIR, file), 'utf8'));
      const code = String(parsed.code || '')
        .trim()
        .toLowerCase();
      if (code) out.push(parsed);
    } catch (err) {
      log.warn('坏 manifest 跳过', { err });
      // 坏文件跳过：不让一个损坏的 manifest 影响模板写入
    }
  }
  return out;
}

/**
 * 盘点内置积木 Manifest 的全部编码（含布局六块与内容积木），供 blocks 写入白名单用。
 * 纯 fs 扫描，单个坏文件跳过不拖垮整表。
 *
 * @returns {string[]} 内置积木编码数组
 */
function loadBuiltinBlockCodes() {
  return loadBuiltinBlockManifests()
    .map(m =>
      String(m.code || '')
        .trim()
        .toLowerCase()
    )
    .filter(Boolean);
}

/**
 * 断言模板管理写权限（只认 vault_admin，与 item.service.js 同口径）
 * @param {string[]} roles 会话角色数组
 * @returns {void}
 * @throws {Error} `FORBIDDEN:`
 */
function assertTemplateAdmin(roles = []) {
  if (!Array.isArray(roles) || !roles.includes('vault_admin')) {
    throw new Error('FORBIDDEN:需要藏宝阁管理员（vault_admin）身份才能管理模板');
  }
}

/**
 * 判是否为普通对象
 * @param {unknown} value 待检查值
 * @returns {boolean} 是否为 plain object
 */
function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 校验并归一 slot.onPick 规则
 * @param {unknown} rawRules 原始规则数组
 * @param {string} slotKey 所属槽位 key
 * @returns {Array<{whenExt: string[], setMeta: Record<string, unknown>}>} 归一后的规则
 */
function normalizeOnPick(rawRules, slotKey) {
  if (rawRules === undefined || rawRules === null) return [];
  if (!Array.isArray(rawRules)) throw new Error(`INVALID_PARAM:槽位 ${slotKey} 的 onPick 必须是数组`);
  return rawRules.map((rule, idx) => {
    if (!isPlainObject(rule)) throw new Error(`INVALID_PARAM:槽位 ${slotKey} 的 onPick[${idx}] 必须是对象`);
    const exts = Array.isArray(rule.whenExt)
      ? rule.whenExt
          .map(ext =>
            String(ext || '')
              .trim()
              .replace(/^\./, '')
              .toLowerCase()
          )
          .filter(Boolean)
      : [];
    if (!exts.length) throw new Error(`INVALID_PARAM:槽位 ${slotKey} 的 onPick[${idx}].whenExt 不能为空`);
    if (!isPlainObject(rule.setMeta) || Object.keys(rule.setMeta).length === 0) {
      throw new Error(`INVALID_PARAM:槽位 ${slotKey} 的 onPick[${idx}].setMeta 必须是非空对象`);
    }
    return { whenExt: [...new Set(exts)], setMeta: rule.setMeta };
  });
}

/**
 * 校验并归一槽位数组
 * @param {unknown} rawSlots 原始槽位数组
 * @returns {Array<object>} 校验后的槽位数组
 */
function normalizeSlots(rawSlots) {
  if (!Array.isArray(rawSlots) || rawSlots.length === 0) {
    throw new Error('INVALID_PARAM:slots 必须是非空数组（至少包含 1 个槽位）');
  }
  const seenKeys = new Set();
  return rawSlots.map((raw, idx) => {
    if (!isPlainObject(raw)) throw new Error(`INVALID_PARAM:slots[${idx}] 必须是对象`);
    const key = String(raw.key || '').trim();
    if (!SLOT_KEY_PATTERN.test(key)) {
      throw new Error(`INVALID_PARAM:slots[${idx}].key 须为 1~40 位字母/数字/下划线/短横线`);
    }
    if (seenKeys.has(key)) throw new Error(`INVALID_PARAM:slots 内存在重复的 key: ${key}`);
    seenKeys.add(key);

    const label = String(raw.label || '')
      .trim()
      .slice(0, 60);
    if (!label) throw new Error(`INVALID_PARAM:槽位 ${key} 的 label 不能为空`);

    const type = String(raw.type || 'file').trim();
    if (!SLOT_TYPES.includes(type)) {
      throw new Error(`INVALID_PARAM:槽位 ${key} 的 type "${type}" 不支持（允许 ${SLOT_TYPES.join('/')}）`);
    }
    // Markdown 槽位不收文件，role 固定走 meta 语义（内容存在 item.slotContents）
    const role = type === 'markdown' ? 'meta' : String(raw.role || '').trim();
    if (role !== 'meta' && !isAcceptableRole(role)) {
      throw new Error(`INVALID_ROLE:槽位 ${key} 的 role "${role}" 非法（预设角色或自定义标签，≤32 字）`);
    }

    const accept =
      type === 'markdown'
        ? ''
        : role === 'meta'
          ? ''
          : String(raw.accept || '')
              .trim()
              .slice(0, 300);
    const uiRaw = String(raw.ui || '').trim();
    const ui = uiRaw || (type === 'markdown' ? 'markdown' : 'image');
    if (!SLOT_UIS.includes(ui)) {
      throw new Error(`INVALID_PARAM:槽位 ${key} 的 ui "${ui}" 不支持（允许 ${SLOT_UIS.join('/')}）`);
    }
    const required = Boolean(raw.required);
    const hint = String(raw.hint || '')
      .trim()
      .slice(0, 300);
    const onPick = normalizeOnPick(raw.onPick, key);

    /**
     * block = 槽位引用的积木编码（可选；不填则前端按 role/ui 推断）。
     * editor / display = 槽位级覆盖，盖掉积木带出的默认配置（横向排版、代码片段等）。
     */
    const block = String(raw.block || '')
      .trim()
      .toLowerCase()
      .slice(0, 64);
    if (block && !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(block)) {
      throw new Error(`INVALID_PARAM:槽位 ${key} 的 block 编码格式不合法`);
    }
    const editor = isPlainObject(raw.editor) ? raw.editor : {};
    const display = isPlainObject(raw.display) ? raw.display : {};

    const out = { key, label, type, role, accept, ui, required, hint };
    if (block) out.block = block;
    if (Object.keys(editor).length) out.editor = editor;
    if (Object.keys(display).length) out.display = display;
    if (onPick.length) out.onPick = onPick;
    return out;
  });
}

/**
 * 校验并归一动态表单字段定义
 * @param {unknown} rawFields 原始字段数组
 * @returns {Array<object>} 校验后的字段数组
 */
function normalizeMetaFields(rawFields) {
  if (rawFields === undefined || rawFields === null) return [];
  if (!Array.isArray(rawFields)) throw new Error('INVALID_PARAM:metaFields 必须是数组');
  const seen = new Set();
  return rawFields.map((raw, idx) => {
    if (!isPlainObject(raw)) throw new Error(`INVALID_PARAM:metaFields[${idx}] 必须是对象`);
    const key = String(raw.key || '').trim();
    if (!FIELD_KEY_PATTERN.test(key)) {
      throw new Error(`INVALID_PARAM:metaFields[${idx}].key 格式不合法`);
    }
    if (seen.has(key)) throw new Error(`INVALID_PARAM:metaFields 存在重复的 key: ${key}`);
    seen.add(key);

    const label = String(raw.label || '')
      .trim()
      .slice(0, 60);
    if (!label) throw new Error(`INVALID_PARAM:字段 ${key} 的 label 不能为空`);

    const type = String(raw.type || 'string').trim();
    if (!META_FIELD_TYPES.includes(type)) {
      throw new Error(`INVALID_PARAM:字段 ${key} 的 type "${type}" 不支持（允许 ${META_FIELD_TYPES.join('/')}）`);
    }

    const field = {
      key,
      label,
      type,
      required: Boolean(raw.required),
      hint: String(raw.hint || '')
        .trim()
        .slice(0, 200),
      placeholder: String(raw.placeholder || '')
        .trim()
        .slice(0, 160)
    };
    if (raw.default !== undefined) field.default = raw.default;
    if (type === 'enum') {
      const values = Array.isArray(raw.values) ? raw.values.map(v => String(v || '').trim()).filter(Boolean) : [];
      if (!values.length) throw new Error(`INVALID_PARAM:枚举字段 ${key} 必须提供 values 数组`);
      field.values = [...new Set(values)];
    }
    return field;
  });
}

/**
 * 校验并归一默认预填
 * @param {unknown} rawDefaults 原始 defaults
 * @returns {{tags: string[], visibility: string, meta: object}} 归一结果
 */
function normalizeDefaults(rawDefaults) {
  if (rawDefaults === undefined || rawDefaults === null) {
    return { tags: [], visibility: 'private', meta: {} };
  }
  if (!isPlainObject(rawDefaults)) throw new Error('INVALID_PARAM:defaults 必须是对象');
  const tags = Array.isArray(rawDefaults.tags)
    ? [...new Set(rawDefaults.tags.map(t => String(t || '').trim()).filter(Boolean))].slice(0, 30)
    : [];
  const visRaw = String(rawDefaults.visibility || 'private').trim();
  const visibility = visRaw === 'public' ? 'public' : 'private';
  const meta = isPlainObject(rawDefaults.meta) ? rawDefaults.meta : {};
  return { tags, visibility, meta };
}

/**
 * 校验并归一详情页区块开关
 * @param {unknown} rawSections 原始区块数组
 * @returns {string[]} 合法区块清单（空表示按默认全部启用）
 */
function normalizeDetailSections(rawSections) {
  if (rawSections === undefined || rawSections === null) return [...DETAIL_SECTIONS];
  if (!Array.isArray(rawSections)) throw new Error('INVALID_PARAM:detailSections 必须是数组');
  const valid = rawSections.map(item => String(item || '').trim()).filter(item => DETAIL_SECTIONS.includes(item));
  return [...new Set(valid)];
}

/**
 * 归一模板级 UI 声明（一个模板带编辑 UI 与显示 UI 两套）
 *
 * @param {unknown} raw 原始 UI 配置
 * @param {string} name 字段名（用于报错）
 * @returns {object|null} 归一结果；null = 没声明，前端回落默认展示
 * @throws {Error} `INVALID_PARAM:`
 */
function normalizeUiConfig(raw, name) {
  if (raw === undefined || raw === null) return null;
  if (!isPlainObject(raw)) throw new Error(`INVALID_PARAM:${name} 必须是对象`);
  const out = {};
  for (const key of ['layout', 'theme', 'renderer']) {
    if (raw[key] !== undefined) {
      out[key] = String(raw[key] || '')
        .trim()
        .slice(0, 32);
    }
  }
  if (raw.codeHtml !== undefined) out.codeHtml = String(raw.codeHtml || '').slice(0, 100000);
  if (isPlainObject(raw.options)) out.options = raw.options;
  return Object.keys(out).length ? out : null;
}

/**
 * 校验并归一模板积木编排（固定封面之外的积木清单）
 *
 * null/undefined = 老模板未声明，返回 null 让三端回落旧的 slots/detailSections 渲染，零回归。
 *
 * 🔴 编码校验动态化：允许「内置积木 Manifest 盘点 + 内置布局六块 + 调用方注入的 DB 积木」。
 *    这样模板可以自由增删积木（含自定义代码片段积木），不再写死六块；
 *    合法集之外的编码（如已删除的 usage）仍被拦。
 *
 * @param {unknown} rawBlocks 原始积木数组
 * @param {{extraBlockCodes?: string[]}} [options={}] 选项：extraBlockCodes 注入 DB 自定义积木编码
 * @returns {Array<{code:string,enabled:boolean,order:number,config?:object}>|null} 归一后的积木编排
 * @throws {Error} `INVALID_PARAM:`
 */
function normalizeBlocks(rawBlocks, options = {}) {
  if (rawBlocks === undefined || rawBlocks === null) return null;
  if (!Array.isArray(rawBlocks)) throw new Error('INVALID_PARAM:blocks 必须是数组');
  if (rawBlocks.length === 0) return null;
  if (rawBlocks.length > MAX_TEMPLATE_BLOCKS) {
    throw new Error(`INVALID_PARAM:blocks 最多 ${MAX_TEMPLATE_BLOCKS} 块`);
  }
  const allowed = new Set([
    ...TEMPLATE_BLOCK_CODES,
    ...loadBuiltinBlockCodes(),
    ...(Array.isArray(options.extraBlockCodes) ? options.extraBlockCodes : []).map(code =>
      String(code || '')
        .trim()
        .toLowerCase()
    )
  ]);
  const seen = new Set();
  const out = rawBlocks.map((raw, idx) => {
    if (!isPlainObject(raw)) throw new Error(`INVALID_PARAM:blocks[${idx}] 必须是对象`);
    const code = String(raw.code || '')
      .trim()
      .toLowerCase();
    if (!code || !allowed.has(code)) {
      throw new Error(`INVALID_PARAM:blocks[${idx}].code "${code}" 非法（不是已安装/内置积木）`);
    }
    if (seen.has(code)) throw new Error(`INVALID_PARAM:blocks 存在重复积木 ${code}`);
    seen.add(code);
    const order = Number.isFinite(Number(raw.order)) ? Math.trunc(Number(raw.order)) : idx + 1;
    const config = isPlainObject(raw.config) ? raw.config : {};
    const item = { code, enabled: raw.enabled === undefined ? true : Boolean(raw.enabled), order };
    if (Object.keys(config).length) item.config = config;
    return item;
  });
  out.sort((a, b) => a.order - b.order);
  return out;
}

/**
 * 校验并标准化完整模板对象（写入前 / 读取文件后共用同一判据）
 *
 * @param {unknown} raw 原始模板配置
 * @param {{forcedCode?: string}} [options={}] 选项
 * @returns {object} 标准化模板规格
 */
function validateTemplateSpec(raw, options = {}) {
  if (!isPlainObject(raw)) throw new Error('INVALID_PARAM:模板配置必须是 JSON 对象');
  const code = String(options.forcedCode ?? raw.code ?? '').trim();
  if (!CODE_PATTERN.test(code)) {
    throw new Error('INVALID_PARAM:code 须为 2~64 位小写字母、数字、下划线或短横线，且以字母/数字开头');
  }

  /**
   * 模板不再有「品类」字段：归属由名字、集合树链路与模板本身决定。
   * 🔴 但 `vault_templates.kind` 是非空列、条目接口 kind 也是闭集，故 DAO 写入时
   *    内部固定填 `component` 兜底；该值不进模板配置、不进接口视图、不参与任何判断。
   */
  const name = String(raw.name || '')
    .trim()
    .slice(0, 80);
  if (!name) throw new Error('INVALID_PARAM:模板名称 name 不能为空');

  const description = String(raw.description ?? raw.hint ?? '')
    .trim()
    .slice(0, 500);
  const aiPrompt = String(raw.aiPrompt || '').slice(0, 16000);
  const enabled = raw.enabled === undefined ? true : Boolean(raw.enabled);
  const sortOrder = Number.isFinite(Number(raw.sortOrder)) ? Math.trunc(Number(raw.sortOrder)) : 100;
  const editorUi = normalizeUiConfig(raw.editorUi, 'editorUi');
  const displayUi = normalizeUiConfig(raw.displayUi, 'displayUi');
  const blocks = normalizeBlocks(raw.blocks, options);
  const blockManifests = Array.isArray(options.blockManifests) ? options.blockManifests : loadBuiltinBlockManifests();

  /**
   * 槽位自动派生：有 blocks + 积木 Manifest 时按积木 schema 生成，不再要求手写 slots。
   * - 固定封面 cover 原样保留；
   * - 仅保留 blocks 里 enabled 积木派生出的槽位；
   * - 老模板（无 blocks / 无 Manifest）仍走原 normalizeSlots，零回归。
   */
  let slots;
  if (blocks && blockManifests.length) {
    const existing = Array.isArray(raw.slots) ? raw.slots : [];
    const derived = deriveTemplateSlots(blocks, blockManifests, existing);
    // 只有 cover 时也允许通过（纯布局积木模板不收集数据）；完全空则回落原校验
    if (derived.length > 0) {
      slots = normalizeSlots(derived);
    } else {
      slots = [];
    }
  } else {
    slots = normalizeSlots(raw.slots);
  }
  const metaFields = normalizeMetaFields(raw.metaFields);
  const defaults = normalizeDefaults(raw.defaults);
  const detailSections = normalizeDetailSections(raw.detailSections);

  return {
    code,
    name,
    description,
    slots,
    metaFields,
    defaults,
    detailSections,
    aiPrompt,
    editorUi,
    displayUi,
    blocks,
    enabled,
    sortOrder
  };
}

/**
 * 扫描内置模板目录（*.json）
 *
 * 每次调用轻量扫描目录，确保在开发/部署时新放入一个 `.template.json` 文件即可立刻识别。
 * 单个文件损坏时记 error 并跳过，不让一个坏文件拖垮整套模板列表。
 *
 * @param {string} [templatesDir=DEFAULT_TEMPLATES_DIR] 模板目录
 * @returns {Array<object>} 已校验的内置模板数组
 */
function loadBuiltinTemplates(templatesDir = DEFAULT_TEMPLATES_DIR) {
  if (!fs.existsSync(templatesDir)) return [];
  const files = fs
    .readdirSync(templatesDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => entry.name)
    .sort();

  const out = [];
  const seen = new Set();
  for (const file of files) {
    const full = path.join(templatesDir, file);
    try {
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
      const spec = validateTemplateSpec(parsed);
      if (seen.has(spec.code)) {
        log.warn(`⚠️ [Vault] 内置模板 code="${spec.code}" 重复（文件 ${file}），已跳过`);
        continue;
      }
      seen.add(spec.code);
      out.push({
        ...spec,
        source: 'builtin',
        overridden: false,
        fileName: file
      });
    } catch (err) {
      log.error(`❌ [Vault] 加载内置模板文件失败 ${file}: ${err.message}`);
    }
  }
  out.sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
  return out;
}

/**
 * 把 DB 行规范化为模板视图
 * @param {object} row 数据库行
 * @returns {object} 模板视图
 */
function toDbTemplateView(row) {
  return {
    code: row.code,
    name: row.name,
    description: row.description || '',
    slots: Array.isArray(row.slots) ? row.slots : [],
    metaFields: Array.isArray(row.metaFields) ? row.metaFields : [],
    defaults: isPlainObject(row.defaults) ? row.defaults : { tags: [], visibility: 'private', meta: {} },
    detailSections:
      Array.isArray(row.detailSections) && row.detailSections.length ? row.detailSections : [...DETAIL_SECTIONS],
    aiPrompt: row.aiPrompt || '',
    editorUi: isPlainObject(row.editorUi) && Object.keys(row.editorUi).length ? row.editorUi : null,
    displayUi: isPlainObject(row.displayUi) && Object.keys(row.displayUi).length ? row.displayUi : null,
    blocks: normalizeBlocks(row.blocks),
    enabled: Boolean(row.enabled),
    sortOrder: Number(row.sortOrder || 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

/**
 * 列出全部模板（内置文件与 DB 合并）
 *
 * @param {{includeDisabled?: boolean, templatesDir?: string}} [options={}] 选项
 * @returns {Promise<Array<object>>} 模板清单
 */
async function listTemplates(options = {}) {
  const { includeDisabled = false, templatesDir = DEFAULT_TEMPLATES_DIR } = options;
  const builtins = loadBuiltinTemplates(templatesDir);
  const dbRows = await templateDao.listAll();

  const byCode = new Map();
  for (const item of builtins) byCode.set(item.code, item);

  for (const row of dbRows) {
    const view = toDbTemplateView(row);
    const existing = byCode.get(view.code);
    if (existing) {
      byCode.set(view.code, {
        ...existing,
        ...view,
        source: 'builtin',
        overridden: true,
        fileName: existing.fileName
      });
    } else {
      byCode.set(view.code, {
        ...view,
        source: 'custom',
        overridden: false
      });
    }
  }

  let list = [...byCode.values()];
  if (!includeDisabled) list = list.filter(item => item.enabled !== false);
  list.sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
  return list;
}

/**
 * 取单个模板
 * @param {string} code 模板编码
 * @param {{templatesDir?: string}} [options={}] 选项
 * @returns {Promise<object>} 模板规格
 * @throws {Error} `NOT_FOUND:`
 */
async function getTemplate(code, options = {}) {
  const key = String(code || '').trim();
  const list = await listTemplates({ includeDisabled: true, templatesDir: options.templatesDir });
  const hit = list.find(item => item.code === key);
  if (!hit) throw new Error(`NOT_FOUND:模板 "${key}" 不存在`);
  return hit;
}

/**
 * 收集内置 Manifest + DB 积木的合并清单（供槽位派生与 blocks 白名单使用）。
 * 读失败降级只用内置 Manifest：不阻塞模板写入。
 *
 * @returns {Promise<Array<object>>} 积木 Manifest 数组
 */
async function fetchBlockManifests() {
  const map = new Map();
  for (const m of loadBuiltinBlockManifests()) {
    const code = String(m.code || '')
      .trim()
      .toLowerCase();
    if (code) map.set(code, m);
  }
  try {
    const rows = await blockDao.listAll();
    for (const row of rows) {
      const code = String(row.code || '')
        .trim()
        .toLowerCase();
      if (!code) continue;
      map.set(code, {
        code,
        name: row.name,
        description: row.description,
        ui: row.ui,
        accept: row.accept,
        editor: row.editor,
        display: row.display
      });
    }
  } catch (err) {
    log.warn('内置 Manifest 读取失败，降级只用内存清单', { err });
    // 读失败降级只用内置 Manifest：不阻塞模板写入
  }
  return [...map.values()];
}

async function createTemplate({ actorId, roles = [], input, templatesDir = DEFAULT_TEMPLATES_DIR }) {
  assertTemplateAdmin(roles);
  const blockManifests = await fetchBlockManifests();
  const spec = validateTemplateSpec(input, {
    extraBlockCodes: blockManifests.map(m => m.code),
    blockManifests
  });
  const existing = (await listTemplates({ includeDisabled: true, templatesDir })).find(item => item.code === spec.code);
  if (existing) throw new Error(`CONFLICT:模板编码 "${spec.code}" 已存在，请更换编码或使用更新接口`);

  const row = await templateDao.create({
    ...spec,
    kind: LEGACY_TEMPLATE_KIND,
    createdBy: actorId || null,
    updatedBy: actorId || null
  });
  log.info(`📐 [Vault] 新建模板 ${spec.code} (kind=${spec.kind}) by user=${actorId}`);
  return { ...toDbTemplateView(row), source: 'custom', overridden: false };
}

/**
 * 更新模板（若为内置文件模板，写入一条同名 DB 覆写记录，不动源码文件）
 *
 * @param {{actorId: number, roles?: string[], code: string, input: object, templatesDir?: string}} params 参数
 * @returns {Promise<object>} 更新后的模板
 */
async function updateTemplate({ actorId, roles = [], code, input, templatesDir = DEFAULT_TEMPLATES_DIR }) {
  assertTemplateAdmin(roles);
  const targetCode = String(code || '').trim();
  const current = await getTemplate(targetCode, { templatesDir });

  // 支持局部更新：未传字段沿用当前合并值
  const merged = {
    code: targetCode,
    name: input?.name !== undefined ? input.name : current.name,
    description: input?.description !== undefined ? input.description : current.description,
    slots: input?.slots !== undefined ? input.slots : current.slots,
    metaFields: input?.metaFields !== undefined ? input.metaFields : current.metaFields,
    defaults: input?.defaults !== undefined ? input.defaults : current.defaults,
    detailSections: input?.detailSections !== undefined ? input.detailSections : current.detailSections,
    aiPrompt: input?.aiPrompt !== undefined ? input.aiPrompt : current.aiPrompt,
    editorUi: input?.editorUi !== undefined ? input.editorUi : current.editorUi,
    displayUi: input?.displayUi !== undefined ? input.displayUi : current.displayUi,
    blocks: input?.blocks !== undefined ? input.blocks : current.blocks,
    enabled: input?.enabled !== undefined ? input.enabled : current.enabled,
    sortOrder: input?.sortOrder !== undefined ? input.sortOrder : current.sortOrder
  };
  const blockManifests = await fetchBlockManifests();
  const spec = validateTemplateSpec(merged, {
    forcedCode: targetCode,
    extraBlockCodes: blockManifests.map(m => m.code),
    blockManifests
  });

  const dbRow = await templateDao.findByCode(targetCode);
  if (dbRow) {
    await templateDao.updateByCode(targetCode, {
      ...spec,
      kind: LEGACY_TEMPLATE_KIND,
      updatedBy: actorId || null
    });
  } else {
    await templateDao.create({
      ...spec,
      kind: LEGACY_TEMPLATE_KIND,
      createdBy: actorId || null,
      updatedBy: actorId || null
    });
  }

  log.info(`📐 [Vault] 更新模板 ${targetCode} (source=${current.source}) by user=${actorId}`);
  return getTemplate(targetCode, { templatesDir });
}

/**
 * 导入单文件模板 JSON（若已存在且 allowOverwrite=true 则覆写）
 *
 * @param {{actorId: number, roles?: string[], input: unknown, allowOverwrite?: boolean, templatesDir?: string}} params 参数
 * @returns {Promise<{template: object, action: 'created'|'updated'}>} 结果
 */
async function importTemplateSpec({
  actorId,
  roles = [],
  input,
  allowOverwrite = false,
  templatesDir = DEFAULT_TEMPLATES_DIR
}) {
  assertTemplateAdmin(roles);
  const rawSpec = isPlainObject(input) && isPlainObject(input.template) ? input.template : input;
  const spec = validateTemplateSpec(rawSpec);

  const exists = (await listTemplates({ includeDisabled: true, templatesDir })).find(item => item.code === spec.code);
  if (exists) {
    if (!allowOverwrite) {
      throw new Error(`CONFLICT:模板编码 "${spec.code}" 已存在（如需覆盖请勾选「覆盖同名模板」）`);
    }
    const updated = await updateTemplate({ actorId, roles, code: spec.code, input: spec, templatesDir });
    return { template: updated, action: 'updated' };
  }

  const created = await createTemplate({ actorId, roles, input: spec, templatesDir });
  return { template: created, action: 'created' };
}

/**
 * 删除自定义模板；若是「已覆写的内置模板」，删除 DB 覆写行并还原为内置文件版本
 *
 * @param {{actorId: number, roles?: string[], code: string, templatesDir?: string}} params 参数
 * @returns {Promise<{action: 'deleted'|'reverted', code: string}>} 操作结果
 */
async function deleteTemplate({ actorId, roles = [], code, templatesDir = DEFAULT_TEMPLATES_DIR }) {
  assertTemplateAdmin(roles);
  const targetCode = String(code || '').trim();
  const current = await getTemplate(targetCode, { templatesDir });

  if (current.source === 'builtin' && !current.overridden) {
    throw new Error('CONFLICT:纯内置文件模板不能直接删除，可停用或移除对应 .template.json 文件');
  }

  await templateDao.deleteByCode(targetCode);
  log.info(`📐 [Vault] ${current.source === 'builtin' ? '还原内置模板' : '删除模板'} ${targetCode} by user=${actorId}`);
  return { action: current.source === 'builtin' ? 'reverted' : 'deleted', code: targetCode };
}

const templateService = {
  DEFAULT_TEMPLATES_DIR,
  META_FIELD_TYPES,
  DETAIL_SECTIONS,
  TEMPLATE_BLOCK_CODES,
  canManageTemplates: roles => Array.isArray(roles) && roles.includes('vault_admin'),
  validateTemplateSpec,
  loadBuiltinTemplates,
  listTemplates,
  getTemplate,
  createTemplate,
  updateTemplate,
  importTemplateSpec,
  deleteTemplate
};

export {
  DEFAULT_TEMPLATES_DIR,
  META_FIELD_TYPES,
  DETAIL_SECTIONS,
  TEMPLATE_BLOCK_CODES,
  validateTemplateSpec,
  loadBuiltinTemplates,
  listTemplates,
  getTemplate,
  createTemplate,
  updateTemplate,
  importTemplateSpec,
  deleteTemplate
};
export default templateService;

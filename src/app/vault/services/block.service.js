/**
 * 藏宝阁积木服务：纯 DB 驱动 + 权限 + CRUD
 *
 * 🔴 DB 驱动（2026-12-13 重构）：积木定义的唯一来源是 `vault_blocks` 表。
 *    启动时由 `config.js#init` 调用 seed-sync 把内置积木种子同步进 DB。
 *    不再扫描 `src/app/vault/blocks/` 目录（已删除）；UI/renderer/display 归前端注册表。
 *
 * 积木字段契约：
 *   fieldSchema = other 的唯一结构真相源（类型/必填/长度/枚举/数组上限）
 *   sampleValues = 符合 field_schema 的格式参考
 *   specPrompt = 生成规范·语义段（只写语义，禁内嵌字段/JSON 示例）
 *   fileSlots = 文件槽位声明 [{slot,accept,multiple,required}]
 *
 * 判据边界：只有 `vault_admin` 能管理积木；读操作所有登录用户可用。
 *
 * @author yijiu2025
 * @since 2026-12-11（重构 2026-12-13）
 */
import { createLogger } from '../../../framework/support/log/index.js';
import blockDao from '../dao/block.dao.js';
import blockCatalog from './block-catalog.js';

const log = createLogger('app.vault.block');

/** 当前沙箱通信协议版本 */
const BLOCK_PROTOCOL_VERSION = 1;

const CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const GROUP_PATTERN = /^[a-z0-9_-]{1,32}$/;
const FIELD_TYPES = [
  'string',
  'text',
  'number',
  'boolean',
  'color',
  'enum',
  'array',
  'object',
  'json',
  'markdown',
  'file'
];

/**
 * 前端编辑控件 / 渲染器允许类型（前端注册表按 code 对应类型，这里仅保留闭集常量供 API schema 校验）
 * 🔴 不再落库，不再是积木的 DB 字段。
 */
const BLOCK_UIS = [
  'image',
  'code',
  'video',
  'audio',
  'model3d',
  'document',
  'any',
  'markdown',
  'spec',
  'overview',
  'specbar',
  'prompt',
  'meta',
  'files'
];
const BLOCK_RENDERERS = [
  'gallery',
  'iframe',
  'video',
  'audio',
  'model3d',
  'document',
  'markdown',
  'files',
  'custom',
  'spec',
  'overview',
  'specbar',
  'prompt',
  'meta'
];

function assertBlockAdmin(roles = []) {
  if (!Array.isArray(roles) || !roles.includes('vault_admin')) {
    throw new Error('FORBIDDEN:只有藏宝阁管理员可以管理积木');
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 校验并归一 fieldSchema 数组
 * @param {unknown} raw 原始值
 * @returns {Array<object>} 归一后的字段契约
 */
function normalizeFieldSchema(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('INVALID_PARAM:fieldSchema 必须是数组');
  return raw.slice(0, 100).map((field, idx) => {
    if (!isPlainObject(field)) throw new Error(`INVALID_PARAM:fieldSchema[${idx}] 必须是对象`);
    const key = String(field.key || '').trim();
    if (!key || key.length > 64) throw new Error(`INVALID_PARAM:fieldSchema[${idx}].key 必填且不超过 64 字`);
    const type = String(field.type || 'string').trim();
    if (!FIELD_TYPES.includes(type)) throw new Error(`INVALID_PARAM:fieldSchema[${idx}].type "${type}" 不支持`);
    const out = { key, type };
    if (field.label !== undefined) out.label = String(field.label || '').slice(0, 80);
    if (field.hint !== undefined) out.hint = String(field.hint || '').slice(0, 300);
    if (field.required !== undefined) out.required = Boolean(field.required);
    if (field.itemType !== undefined) out.itemType = String(field.itemType || 'string').slice(0, 32);
    if (Array.isArray(field.values)) out.values = field.values.slice(0, 100).map(v => String(v).slice(0, 80));
    if (field.searchable !== undefined) out.searchable = Boolean(field.searchable);
    return out;
  });
}

/**
 * 校验并归一 fileSlots 数组
 * @param {unknown} raw 原始值
 * @returns {Array<object>} 归一后的文件槽位
 */
function normalizeFileSlots(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('INVALID_PARAM:fileSlots 必须是数组');
  return raw.slice(0, 50).map((slot, idx) => {
    if (!isPlainObject(slot)) throw new Error(`INVALID_PARAM:fileSlots[${idx}] 必须是对象`);
    const name = String(slot.slot || '').trim();
    if (!name || name.length > 40) throw new Error(`INVALID_PARAM:fileSlots[${idx}].slot 必填且不超过 40 字`);
    return {
      slot: name,
      accept: String(slot.accept || '').slice(0, 500),
      multiple: Boolean(slot.multiple),
      required: Boolean(slot.required)
    };
  });
}

/**
 * 校验并归一积木写入体（新数据契约）
 * @param {unknown} input 原始写入体
 * @param {boolean} isCreate 是否新建
 * @returns {object} 可落库字段
 * @throws {Error} `INVALID_PARAM:`
 */
function validateBlockInput(input, isCreate) {
  if (!isPlainObject(input)) throw new Error('INVALID_PARAM:积木配置必须是对象');
  const out = {};

  if (isCreate) {
    const code = String(input.code || '').trim();
    if (!CODE_PATTERN.test(code)) {
      throw new Error('INVALID_PARAM:积木编码只能是小写字母/数字/短横线，且以字母或数字开头（2-64 位）');
    }
    out.code = code;
  }

  if (input.name !== undefined || isCreate) {
    const name = String(input.name || '').trim();
    if (!name || name.length > 80) throw new Error('INVALID_PARAM:积木名字必填且不超过 80 字');
    out.name = name;
  }
  if (input.description !== undefined) {
    out.description = String(input.description || '')
      .trim()
      .slice(0, 500);
  }
  if (input.groupId !== undefined || isCreate) {
    const groupId = String(input.groupId || 'other').trim();
    if (!GROUP_PATTERN.test(groupId)) throw new Error('INVALID_PARAM:分组 id 格式不合法');
    out.groupId = groupId;
  }
  if (input.fieldSchema !== undefined || isCreate) out.fieldSchema = normalizeFieldSchema(input.fieldSchema);
  if (input.fileSlots !== undefined || isCreate) out.fileSlots = normalizeFileSlots(input.fileSlots);
  if (input.specPrompt !== undefined) out.specPrompt = String(input.specPrompt || '').slice(0, 16000);
  if (input.sampleValues !== undefined) {
    out.sampleValues = input.sampleValues == null ? null : isPlainObject(input.sampleValues) ? input.sampleValues : {};
  }
  for (const key of ['version', 'protocol']) {
    if (input[key] !== undefined) {
      const value = Number(input[key]);
      if (!Number.isInteger(value) || value < 1 || value > 1000000) {
        throw new Error(`INVALID_PARAM:${key} 必须是 1-1000000 的整数`);
      }
      out[key] = value;
    }
  }
  if (input.enabled !== undefined) out.enabled = Boolean(input.enabled);
  if (input.sortOrder !== undefined) {
    if (!Number.isInteger(input.sortOrder)) throw new Error('INVALID_PARAM:sortOrder 必须是整数');
    out.sortOrder = input.sortOrder;
  }
  // 前端展示字段（ui/renderer/editor/display/codeHtml）不再落库，静默忽略
  return out;
}

/** DB 行 → 视图（保持 dbId 兼容；不再有 installed 叠加概念） */
function toView(row) {
  if (!row) return null;
  const view = { ...row, dbId: row.id };
  delete view.installed;
  return view;
}

/**
 * 积木列表：只读 DB（内置积木启动时已同步入库）
 * @param {{includeDisabled?: boolean}} options 选项
 * @returns {Promise<object[]>} 积木视图数组
 */
async function listBlocks({ includeDisabled = false } = {}) {
  const rows = await blockDao.listAll();
  const out = rows.filter(row => includeDisabled || row.enabled !== false).map(toView);
  out.sort(
    (a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0) || String(a.code).localeCompare(String(b.code))
  );
  return out;
}

/**
 * 按编码取积木（只读 DB）
 * @param {string} code 积木编码
 * @returns {Promise<object>} 积木视图
 * @throws {Error} `NOT_FOUND:`
 */
async function getBlock(code) {
  const key = String(code || '').trim();
  const row = await blockDao.findByCode(key);
  if (!row) throw new Error(`NOT_FOUND:积木 "${key}" 不存在`);
  return toView(row);
}

/** 同步获取内置积木清单（只读种子，供无 DB 场景与模板校验降级用） */
function getBuiltinBlocks() {
  return blockCatalog.listBuiltinViews();
}

/**
 * 新建自定义积木
 * @param {{actorId:number, roles?:string[], input:object}} params 参数
 * @returns {Promise<object>} 积木视图
 */
async function createBlock({ actorId, roles = [], input }) {
  assertBlockAdmin(roles);
  const data = validateBlockInput(input, true);
  if (await blockDao.findByCode(data.code)) {
    throw new Error(`CONFLICT:积木编码 "${data.code}" 已存在`);
  }
  const row = await blockDao.create({
    ...data,
    source: 'custom',
    enabled: data.enabled ?? true,
    sortOrder: data.sortOrder ?? 100,
    version: data.version ?? 1,
    protocol: data.protocol ?? BLOCK_PROTOCOL_VERSION,
    createdBy: actorId,
    updatedBy: actorId
  });
  log.info(`🧩 [Vault] 新建积木 ${data.code} by user=${actorId}`);
  return toView(row);
}

/**
 * 更新积木
 * @param {{actorId:number, roles?:string[], code:string, input:object}} params 参数
 * @returns {Promise<object>} 更新后的积木视图
 */
async function updateBlock({ actorId, roles = [], code, input }) {
  assertBlockAdmin(roles);
  const key = String(code || '').trim();
  const current = await blockDao.findByCode(key);
  if (!current) throw new Error(`NOT_FOUND:积木 "${key}" 不存在`);
  const patch = validateBlockInput(input, false);
  delete patch.code;
  await blockDao.updateByCode(key, { ...patch, updatedBy: actorId });
  log.info(`🧩 [Vault] 更新积木 ${key} by user=${actorId}`);
  return getBlock(key);
}

/**
 * 恢复被软删的内置积木（种子已入 DB，"安装"概念仅为兼容旧 API）
 * @param {{actorId:number, roles?:string[], code:string}} params 参数
 * @returns {Promise<object>} 积木视图
 */
async function installBuiltin({ actorId, roles = [], code }) {
  assertBlockAdmin(roles);
  const key = String(code || '').trim();
  const current = await blockDao.findByCode(key);
  if (current) return toView(current);
  // DB 无此 code：从种子视图补建一行（兜底，正常情况启动时已同步）
  const builtin = blockCatalog.listBuiltinViews().find(item => item.code === key);
  if (!builtin) throw new Error(`NOT_FOUND:积木 "${key}" 不存在`);
  const row = await blockDao.create({
    code: builtin.code,
    name: builtin.name,
    description: builtin.description || '',
    groupId: builtin.groupId,
    fieldSchema: builtin.fieldSchema || [],
    fileSlots: builtin.fileSlots || [],
    specPrompt: builtin.specPrompt || '',
    sampleValues: builtin.sampleValues ?? null,
    version: builtin.version || 1,
    protocol: builtin.protocol || BLOCK_PROTOCOL_VERSION,
    source: 'builtin',
    enabled: true,
    sortOrder: builtin.sortOrder || 100,
    createdBy: actorId,
    updatedBy: actorId
  });
  log.info(`🧩 [Vault] 恢复内置积木 ${key} by user=${actorId}`);
  return toView(row);
}

/**
 * 软删积木（内置积木软删后下次启动种子同步会恢复；自定义积木软删即移除）
 * @param {{actorId:number, roles?:string[], code:string}} params 参数
 * @returns {Promise<object>} 删除结果
 */
async function deleteBlock({ actorId, roles = [], code }) {
  assertBlockAdmin(roles);
  const key = String(code || '').trim();
  const current = await blockDao.findByCode(key);
  if (!current) throw new Error(`NOT_FOUND:积木 "${key}" 不存在`);
  await blockDao.updateByCode(key, { enabled: false, deletedAt: new Date(), updatedBy: actorId });
  log.info(`🧩 [Vault] 删除积木 ${key} by user=${actorId}`);
  return { action: current.source === 'builtin' ? 'uninstalled' : 'deleted', code: key };
}

const blockService = {
  getBuiltinBlocks,
  BLOCK_UIS,
  BLOCK_RENDERERS,
  canManageBlocks: roles => Array.isArray(roles) && roles.includes('vault_admin'),
  listBlocks,
  getBlock,
  createBlock,
  updateBlock,
  installBuiltin,
  deleteBlock
};

export {
  getBuiltinBlocks,
  BLOCK_UIS,
  BLOCK_RENDERERS,
  listBlocks,
  getBlock,
  createBlock,
  updateBlock,
  installBuiltin,
  deleteBlock
};
export default blockService;

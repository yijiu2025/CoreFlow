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
 *   fileSlots = 文件槽位声明 [{slot,role,label,mimes,accept,multiple,required,allowCustomRoles}]
 *     · role  = 文件角色/寻址键（由积木定义，DB 唯一真相源；vault_files.role 与 URL 用）
 *     · label = 中文展示名（可选，默认等于 role；taxonomy 聚合用）
 *     · mimes = 服务端嗅探后接受的 MIME 前缀白名单（如 image/ / application/pdf / *）
 *     · accept = 仅前端 <input accept> 展示用，不参与安全判定
 *     · allowCustomRoles = true 时上传可自填命名合法的 role（如「左视图」），仍按槽位 mimes 校验
 *
 * 判据边界：管理员（vault_admin / superadmin）或持 `vault:template:write` 码者可管全部积木；
 * 创作者（`vault:item:write`）只能管理自己创建的自定义积木（createdBy = 本人），
 * 内置/无归属（createdBy 为空）积木仅管理员或持模板写码者可管；读操作所有登录用户可用。
 *
 * @author yijiu2025
 * @since 2026-12-11（重构 2026-12-13）
 */
import { createLogger } from '../../../framework/support/log/index.js';
import blockDao from '../dao/block.dao.js';
import blockCatalog from './block-catalog.js';
import { canManage, toAccessCtx, isAdmin, hasCode } from './access.service.js';

const log = createLogger('app.vault.block');

/** 当前沙箱通信协议版本 */
const BLOCK_PROTOCOL_VERSION = 1;

const BLOCK_WRITE_CODE = 'vault:template:write';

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
 * 断言积木管理写权限
 *
 * 放行：管理员（vault_admin / superadmin）· 持 `vault:template:write` 码 · 创作者
 * （`vault:item:write`）且积木归属本人（row.createdBy === actorId）；新建时 row 省略。
 * 内置积木与无归属积木（createdBy 为空）仅管理员或持模板写码者可管。
 *
 * @param {string[]|{roles?: string[], permissions?: object, viewerId?: number}} ctx 权限上下文或 roles 数组
 * @param {object|null} [row] 目标积木行（取 createdBy）；新建传 null
 * @throws {Error} `FORBIDDEN:`
 */
function assertBlockManage(ctx = [], row = null) {
  if (!canManage(toAccessCtx(ctx), BLOCK_WRITE_CODE, row)) {
    throw new Error('FORBIDDEN:需要模板管理权限（vault:template:write）或只能管理自己创建的积木');
  }
}

/**
 * 积木管理入口判据（GET 列表下发 canManage 用）
 * @param {string[]|object} ctx 会话用户或 roles 数组
 * @returns {boolean}
 */
function canManageBlocks(ctx = []) {
  const access = toAccessCtx(ctx);
  return isAdmin(access) || hasCode(access, BLOCK_WRITE_CODE) || hasCode(access, 'vault:item:write');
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
    // 保留长度 / 项数 / 占位文案 / 对象列结构（前端动态表单与字段校验都依赖它们；
    // 硬上限由 field-schema.js 再收紧一次，这里只做类型与格式收敛）
    const maxLength = Number(field.maxLength);
    if (field.maxLength !== undefined && field.maxLength !== null && Number.isFinite(maxLength) && maxLength > 0) {
      out.maxLength = Math.min(Math.floor(maxLength), 20000);
    }
    const maxItems = Number(field.maxItems);
    if (field.maxItems !== undefined && field.maxItems !== null && Number.isFinite(maxItems) && maxItems > 0) {
      out.maxItems = Math.min(Math.floor(maxItems), 200);
    }
    if (field.placeholder !== undefined) out.placeholder = String(field.placeholder || '').slice(0, 300);
    if (Array.isArray(field.fields)) {
      out.fields = field.fields
        .slice(0, 50)
        .filter(isPlainObject)
        .map(col => {
          const colKey = String(col.key || '').trim();
          if (!colKey || colKey.length > 64) return null;
          const normalized = { key: colKey };
          if (col.label !== undefined) normalized.label = String(col.label || '').slice(0, 80);
          if (col.multiline !== undefined) normalized.multiline = Boolean(col.multiline);
          if (col.type !== undefined) {
            const colType = String(col.type || 'string').trim();
            if (!FIELD_TYPES.includes(colType)) {
              throw new Error(`INVALID_PARAM:fieldSchema[${idx}].fields 列 "${colKey}" 类型 "${colType}" 不支持`);
            }
            normalized.type = colType;
          }
          const colMax = Number(col.maxLength);
          if (col.maxLength !== undefined && col.maxLength !== null && Number.isFinite(colMax) && colMax > 0) {
            normalized.maxLength = Math.min(Math.floor(colMax), 20000);
          }
          if (col.searchable !== undefined) normalized.searchable = Boolean(col.searchable);
          return normalized;
        })
        .filter(Boolean);
    }
    return out;
  });
}

/**
 * role 命名规则：与旧 isCustomRole 一致（进 URL 路径与磁盘文件名）
 * 由积木作者自由定义，不再依赖 mime.js 的预设闭集
 */
const ROLE_PATTERN = /^[\u4e00-\u9fa5A-Za-z0-9_-]{1,32}$/;
/** 单个 MIME 前缀允许的字符（防注入；形如 image/ / application/pdf / text/html / *） */
const MIME_PATTERN = /^[A-Za-z0-9.+*/-]{1,100}$/;

/**
 * 校验并归一 fileSlots 数组（role 由积木定义，DB 是唯一真相源）
 * @param {unknown} raw 原始值
 * @returns {Array<object>} 归一后的文件槽位 [{slot,role,mimes,accept,multiple,required}]
 */
function normalizeFileSlots(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('INVALID_PARAM:fileSlots 必须是数组');
  const seenRoles = new Set();
  return raw.slice(0, 50).map((slot, idx) => {
    if (!isPlainObject(slot)) throw new Error(`INVALID_PARAM:fileSlots[${idx}] 必须是对象`);
    const name = String(slot.slot || '').trim();
    if (!name || name.length > 40) throw new Error(`INVALID_PARAM:fileSlots[${idx}].slot 必填且不超过 40 字`);
    // role 必填：文件角色由积木定义，是 vault_files.role 与文件 URL 的取值来源
    const role = String(slot.role || '').trim();
    if (!ROLE_PATTERN.test(role)) {
      throw new Error(`INVALID_PARAM:fileSlots[${idx}].role 必填，只能是中英文/数字/下划线/短横线（≤32 字）`);
    }
    if (seenRoles.has(role)) throw new Error(`INVALID_PARAM:fileSlots 存在重复 role "${role}"`);
    seenRoles.add(role);
    // mimes 白名单：服务端嗅探后的 MIME 前缀，空数组表示拒绝一切（除非显式给 *）
    const rawMimes = slot.mimes === undefined ? slot.accept : slot.mimes;
    const mimes = (Array.isArray(rawMimes) ? rawMimes : String(rawMimes || '').split(/[,;]/))
      .map(v =>
        String(v || '')
          .trim()
          .toLowerCase()
      )
      .filter(Boolean)
      .slice(0, 50);
    for (const m of mimes) {
      if (!MIME_PATTERN.test(m)) throw new Error(`INVALID_PARAM:fileSlots[${idx}].mimes 含非法项 "${m}"`);
    }
    return {
      slot: name,
      role,
      label: String(slot.label || role)
        .trim()
        .slice(0, 40),
      mimes,
      accept: String(slot.accept || '').slice(0, 500),
      multiple: Boolean(slot.multiple),
      required: Boolean(slot.required),
      // 允许用户上传时自填 role（如「左视图」）：声明后该槽位只收命名合法的任意 role，mimes 仍生效
      allowCustomRoles: Boolean(slot.allowCustomRoles)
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

/**
 * DB 行 → 对外视图（显式业务字段，不透传审计列）
 *
 * installed 由 deleted_at 推导：内置积木被「卸载」后行仍在，带 installed=false 返回，
 * 供积木库在「显示已停用」里展示并提供「重新安装」入口。
 * 内部审计列（createdBy / updatedBy / deletedBy / deletedAt / createdAt / updatedAt）
 * 是写库与排查用的，页面与模板校验均不消费，不透传；`id` 仅保留给内部模板绑定定位
 * （前端只用 `code` 与 `installed`）。
 */
function toView(row) {
  if (!row) return null;
  const installed = row.deletedAt == null;
  return {
    id: row.id === undefined ? undefined : Number(row.id),
    code: row.code,
    name: row.name || row.code,
    description: row.description || '',
    groupId: row.groupId || 'other',
    fieldSchema: Array.isArray(row.fieldSchema) ? row.fieldSchema : [],
    fileSlots: Array.isArray(row.fileSlots) ? row.fileSlots : [],
    specPrompt: row.specPrompt || '',
    sampleValues: row.sampleValues ?? null,
    version: Number(row.version) || 1,
    protocol: Number(row.protocol) || BLOCK_PROTOCOL_VERSION,
    enabled: installed ? row.enabled !== false : false,
    sortOrder: Number(row.sortOrder) || 0,
    source: row.source === 'builtin' ? 'builtin' : 'custom',
    installed
  };
}

/**
 * 积木列表：只读 DB（内置积木启动时已同步入库）
 *
 * 传 `viewer`（会话用户）时每项挂 `owned`（当前会话是否可管理该积木：
 * 管理员/模板写码恒 true；创作者仅 createdBy 为本人的自定义积木 true）。
 *
 * @param {{includeDisabled?: boolean, viewer?: object}} [options={}]
 * @returns {Promise<object[]>} 积木视图数组
 */
async function listBlocks({ includeDisabled = false, viewer = null } = {}) {
  const rows = await blockDao.listAll();
  const visible = rows.filter(row => {
    const deleted = row.deletedAt != null;
    // 自定义积木软删即彻底移除；内置积木软删后保留在「显示已停用」里等待重新安装
    if (deleted && row.source !== 'builtin') return false;
    if (!includeDisabled) return !deleted && row.enabled !== false;
    return true;
  });
  const out = visible.map(row => {
    const view = toView(row);
    return viewer ? { ...view, owned: canManage(toAccessCtx(viewer), BLOCK_WRITE_CODE, row) } : view;
  });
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
 * @param {{actorId:number, roles?:string[], permissions?:object, input:object}} params 参数
 * @returns {Promise<object>} 积木视图
 */
async function createBlock({ actorId, roles = [], permissions, input }) {
  assertBlockManage({ roles, permissions, viewerId: actorId }, null);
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
 * @param {{actorId:number, roles?:string[], permissions?:object, code:string, input:object}} params 参数
 * @returns {Promise<object>} 更新后的积木视图
 */
async function updateBlock({ actorId, roles = [], permissions, code, input }) {
  const ctx = { roles, permissions, viewerId: actorId };
  assertBlockManage(ctx, null);
  const key = String(code || '').trim();
  const current = await blockDao.findByCode(key);
  if (!current) throw new Error(`NOT_FOUND:积木 "${key}" 不存在`);
  assertBlockManage(ctx, current);
  const patch = validateBlockInput(input, false);
  delete patch.code;
  await blockDao.updateByCode(key, { ...patch, updatedBy: actorId });
  log.info(`🧩 [Vault] 更新积木 ${key} by user=${actorId}`);
  return getBlock(key);
}

/**
 * 安装 / 重新安装内置积木
 *
 * 已存在但被软删（卸载）或停用的行：清 deleted_at / deleted_by 并重新启用；
 * 已安装且启用：幂等返回；DB 无此 code：从种子清单补建一行（兜底）。
 * @param {{actorId:number, roles?:string[], code:string}} params 参数
 * @returns {Promise<object>} 积木视图
 */
async function installBuiltin({ actorId, roles = [], permissions, code }) {
  const ctx = { roles, permissions, viewerId: actorId };
  assertBlockManage(ctx, null);
  const key = String(code || '').trim();
  const current = await blockDao.findByCode(key);
  if (current) {
    assertBlockManage(ctx, current);
    if (current.deletedAt == null && current.enabled !== false) return toView(current);
    const restored = await blockDao.updateByCode(key, {
      deletedAt: null,
      deletedBy: null,
      enabled: true,
      updatedBy: actorId
    });
    log.info(`🧩 [Vault] 安装/恢复内置积木 ${key} by user=${actorId}`);
    return toView(restored || current);
  }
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
  log.info(`🧩 [Vault] 安装内置积木 ${key} by user=${actorId}`);
  return toView(row);
}

/**
 * 软删积木（内置积木软删后下次启动种子同步会恢复；自定义积木软删即移除）
 * @param {{actorId:number, roles?:string[], permissions?:object, code:string}} params 参数
 * @returns {Promise<object>} 删除结果
 */
async function deleteBlock({ actorId, roles = [], permissions, code }) {
  const ctx = { roles, permissions, viewerId: actorId };
  assertBlockManage(ctx, null);
  const key = String(code || '').trim();
  const current = await blockDao.findByCode(key);
  if (!current) throw new Error(`NOT_FOUND:积木 "${key}" 不存在`);
  assertBlockManage(ctx, current);
  await blockDao.updateByCode(key, {
    enabled: false,
    deletedAt: new Date(),
    deletedBy: actorId,
    updatedBy: actorId
  });
  log.info(`🧩 [Vault] 删除积木 ${key} by user=${actorId}`);
  return { action: current.source === 'builtin' ? 'uninstalled' : 'deleted', code: key };
}

const blockService = {
  getBuiltinBlocks,
  canManageBlocks,
  listBlocks,
  getBlock,
  createBlock,
  updateBlock,
  installBuiltin,
  deleteBlock
};

export {
  getBuiltinBlocks,
  canManageBlocks,
  listBlocks,
  getBlock,
  createBlock,
  updateBlock,
  installBuiltin,
  deleteBlock
};
export default blockService;

/**
 * 藏宝阁内容模板服务（新 DB 契约：模板即类别 + 绑定积木）
 *
 * ════════════════════════════════════════════════════════════════════
 * 定位（§1.2 / §1.3 / §6）
 * ════════════════════════════════════════════════════════════════════
 *   一行 vault_templates = 一个内容类别：code / category / name / aiPrompt …
 *   模板通过 vault_template_blocks **主动声明绑定哪些积木** + sort_order。
 *   kind / slots / metaFields / defaults / editor_ui / display_ui 已全部删除：
 *     · 类别 = 模板本身（不再有 kind 闭集）
 *     · 输入结构 = 积木的 field_schema（唯一真相源）
 *     · 展示层 = 前端积木注册表（不进 DB）
 *
 * 唯一数据源是 DB（模板种子为空，模板由 vault_admin 经本服务创建）。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §1.2 / §1.3 / §6
 *
 * @author yijiu2025
 * @since 2026-12-13（新契约重写）
 */
import { createHash } from 'node:crypto';
import { createLogger } from '../../../framework/support/log/index.js';
import templateDao from '../dao/template.dao.js';
import blockDao from '../dao/block.dao.js';
import templateBlockDao from '../dao/template-block.dao.js';
import blockCatalog from './block-catalog.js';
import { canManage, toAccessCtx, isAdmin, hasCode } from './access.service.js';

const log = createLogger('app.vault.template');

const CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const MAX_TEMPLATE_BLOCKS = 24;
const VISIBILITIES = ['public', 'vip_only', 'admin_only'];
const TEMPLATE_WRITE_CODE = 'vault:template:write';

/**
 * 归一模板可见性（与条目同口径三档）
 *
 * 空值默认 `public`；历史旧值 `private` / `unlisted` 或未知值保守收敛到最窄档 `admin_only`。
 *
 * @param {unknown} value 原始值
 * @returns {string} public | vip_only | admin_only
 */
function normalizeTemplateVisibility(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return 'public';
  if (VISIBILITIES.includes(raw)) return raw;
  return 'admin_only';
}

/**
 * 断言模板管理写权限
 *
 * 放行：管理员（vault_admin / superadmin）· 持 `vault:template:write` 码 · 创作者
 * （`vault:item:write`）且模板归属本人（row.createdBy === actorId）；新建时 row 省略。
 * 无归属（createdBy 为空：平台/历史模板）仅管理员或持模板写码者可管。
 *
 * @param {string[]|{roles?: string[], permissions?: object, viewerId?: number}} ctx 权限上下文或 roles 数组
 * @param {object|null} [row] 目标模板行（取 createdBy）；新建传 null
 * @throws {Error} `FORBIDDEN:`
 */
function assertTemplateManage(ctx = [], row = null) {
  if (!canManage(toAccessCtx(ctx), TEMPLATE_WRITE_CODE, row)) {
    throw new Error('FORBIDDEN:需要模板管理权限（vault:template:write）或只能管理自己创建的模板');
  }
}

/**
 * 模板管理入口判据（GET 列表下发 canManage 用）
 * @param {string[]|object} ctx 会话用户或 roles 数组
 * @returns {boolean}
 */
function canManageTemplates(ctx = []) {
  const access = toAccessCtx(ctx);
  return isAdmin(access) || hasCode(access, TEMPLATE_WRITE_CODE) || hasCode(access, 'vault:item:write');
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 取积木定义索引（code → block 行），DB 失败降级种子清单
 * @returns {Promise<Map<string, object>>} code → block
 */
async function loadBlocksByCode() {
  const map = new Map();
  for (const view of blockCatalog.listBuiltinViews()) map.set(view.code, view);
  try {
    for (const row of await blockDao.listAll()) {
      if (!row.code || row.deletedAt) continue;
      map.set(String(row.code), {
        ...row,
        fieldSchema: Array.isArray(row.fieldSchema) ? row.fieldSchema : [],
        fileSlots: Array.isArray(row.fileSlots) ? row.fileSlots : []
      });
    }
  } catch (err) {
    log.warn('读取积木定义失败，模板 blocks 降级用种子清单', { error: err?.message });
  }
  return map;
}

/**
 * 校验并归一模板的积木绑定（§1.3）
 *
 * @param {unknown} rawBlocks 输入 [{blockCode, sortOrder, enabled, config}]
 * @param {Set<string>} allowedCodes 合法积木 code 集
 * @returns {Array<{blockCode: string, sortOrder: number, enabled: boolean, config: object}>|null}
 */
function normalizeBlocks(rawBlocks, allowedCodes) {
  if (rawBlocks === undefined || rawBlocks === null) return null;
  if (!Array.isArray(rawBlocks)) throw new Error('INVALID_PARAM:blocks 必须是数组');
  if (rawBlocks.length === 0) return [];
  if (rawBlocks.length > MAX_TEMPLATE_BLOCKS) throw new Error(`INVALID_PARAM:blocks 最多 ${MAX_TEMPLATE_BLOCKS} 块`);
  const seen = new Set();
  const out = rawBlocks.map((raw, idx) => {
    if (!isPlainObject(raw)) throw new Error(`INVALID_PARAM:blocks[${idx}] 必须是对象`);
    const blockCode = String(raw.blockCode || raw.code || '')
      .trim()
      .toLowerCase();
    if (!blockCode || !allowedCodes.has(blockCode)) {
      throw new Error(`INVALID_PARAM:blocks[${idx}].blockCode "${blockCode}" 非法（不是已启用的积木）`);
    }
    if (seen.has(blockCode)) throw new Error(`INVALID_PARAM:blocks 存在重复积木 ${blockCode}`);
    seen.add(blockCode);
    const order = Number.isFinite(Number(raw.sortOrder ?? raw.order))
      ? Math.trunc(Number(raw.sortOrder ?? raw.order))
      : idx + 1;
    return {
      blockCode,
      sortOrder: order,
      enabled: raw.enabled === undefined ? true : Boolean(raw.enabled),
      config: isPlainObject(raw.config) ? raw.config : {}
    };
  });
  out.sort((a, b) => a.sortOrder - b.sortOrder);
  return out;
}

/**
 * 校验并标准化模板（写入前共用判据）
 *
 * @param {unknown} raw 原始模板对象
 * @param {{forcedCode?: string, allowedCodes?: Set<string>}} [options={}]
 * @returns {object} 标准化模板规格
 */
function validateTemplateSpec(raw, options = {}) {
  if (!isPlainObject(raw)) throw new Error('INVALID_PARAM:模板配置必须是 JSON 对象');
  const code = String(options.forcedCode ?? raw.code ?? '').trim();
  if (!CODE_PATTERN.test(code)) {
    throw new Error('INVALID_PARAM:code 须为 2~64 位小写字母、数字、下划线或短横线，且以字母/数字开头');
  }
  const category = String(raw.category || '')
    .trim()
    .slice(0, 64);
  if (!category) throw new Error('INVALID_PARAM:category 必填（类别文字说明）');
  const name = String(raw.name || '')
    .trim()
    .slice(0, 80);
  if (!name) throw new Error('INVALID_PARAM:模板名称 name 不能为空');
  const description = String(raw.description ?? '')
    .trim()
    .slice(0, 500);
  const tags = Array.isArray(raw.tags)
    ? [...new Set(raw.tags.map(t => String(t || '').trim()).filter(Boolean))].slice(0, 20)
    : [];
  const version =
    String(raw.version || '1.0')
      .trim()
      .slice(0, 32) || '1.0';
  const visibility = normalizeTemplateVisibility(raw.visibility);
  const aiPrompt = String(raw.aiPrompt || '').slice(0, 16000);
  const enabled = raw.enabled === undefined ? true : Boolean(raw.enabled);
  const sortOrder = Number.isFinite(Number(raw.sortOrder)) ? Math.trunc(Number(raw.sortOrder)) : 100;
  const allowed = options.allowedCodes instanceof Set ? options.allowedCodes : new Set(blockCatalog.listBuiltinCodes());
  const blocks = normalizeBlocks(raw.blocks, allowed);
  return { code, category, name, description, tags, version, visibility, aiPrompt, enabled, sortOrder, blocks };
}

/**
 * 组装模板视图（行 + 绑定积木的完整契约）
 *
 * @param {object} row vault_templates 行
 * @param {Map<string, object>} blocksByCode code → block
 * @param {object[]} tbRows 该模板的 template_blocks 行
 * @returns {object} 模板视图
 */
function toTemplateView(row, blocksByCode, tbRows) {
  const blocks = (Array.isArray(tbRows) ? tbRows : [])
    .slice()
    .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0))
    .map(tb => {
      // tb 行里 blockId → code：反查 blocksByCode
      let code = '';
      for (const [c, b] of blocksByCode) {
        if (Number(b.id) === Number(tb.blockId) || b.code === tb.blockCode) {
          code = c;
          break;
        }
      }
      const block = blocksByCode.get(code);
      return {
        blockCode: code,
        name: block?.name || code,
        sortOrder: Number(tb.sortOrder) || 0,
        enabled: tb.enabled !== false,
        config: isPlainObject(tb.config) ? tb.config : {},
        fieldSchema: Array.isArray(block?.fieldSchema) ? block.fieldSchema : [],
        fileSlots: Array.isArray(block?.fileSlots) ? block.fileSlots : [],
        specPrompt: String(block?.specPrompt || '')
      };
    });
  return {
    id: row.id === undefined ? undefined : Number(row.id),
    code: row.code,
    category: row.category || '',
    name: row.name,
    description: row.description || '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    version: row.version || '1.0',
    visibility: normalizeTemplateVisibility(row.visibility),
    aiPrompt: row.aiPrompt || '',
    enabled: row.enabled !== false,
    sortOrder: Number(row.sortOrder || 0),
    blocks
  };
}

/**
 * 列出全部模板（纯 DB）
 *
 * 传 `viewer`（会话用户）时每项挂 `owned`（当前会话是否可管理该模板）；
 * owned 随会话变化，不参与 rev 指纹（templatesRev 会剥掉它）。
 *
 * @param {{includeDisabled?: boolean, keyword?: string, viewer?: object}} [options={}]
 * @returns {Promise<object[]>} 模板清单
 */
async function listTemplates(options = {}) {
  const { includeDisabled = false, keyword = '', viewer = null } = options;
  let rows;
  try {
    rows = await templateDao.listAll();
  } catch {
    return [];
  }
  const blocksByCode = await loadBlocksByCode();
  const q = String(keyword || '')
    .trim()
    .toLowerCase();
  const out = [];
  for (const row of rows) {
    if (row.deletedAt) continue;
    if (!includeDisabled && row.enabled === false) continue;
    if (q) {
      const hay = `${row.code || ''} ${row.name || ''} ${row.description || ''}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    let tbRows = [];
    if (row.id) {
      try {
        tbRows = await templateBlockDao.listByTemplate(row.id, { includeDisabled: true });
      } catch {
        tbRows = [];
      }
    }
    const view = toTemplateView(row, blocksByCode, tbRows);
    out.push(viewer ? { ...view, owned: canManage(toAccessCtx(viewer), TEMPLATE_WRITE_CODE, row) } : view);
  }
  out.sort((a, b) => a.sortOrder - b.sortOrder || String(a.code).localeCompare(String(b.code)));
  return out;
}

/**
 * 稳定序列化：对象键递归排序，确保同一份数据在不同请求间产出完全一致的 JSON。
 *
 * 模板视图里的 config 来自 JSON 列，键顺序不保证稳定；不归一化会让 hash 抖动，
 * 表现为「明明没改却被判成有更新」，增量机制就失去意义。
 *
 * @param {unknown} value
 * @returns {unknown}
 */
function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = stableValue(value[key]);
    return out;
  }
  if (value instanceof Date) return value.toISOString();
  return value;
}

/**
 * 计算模板清单的版本指纹（rev）
 *
 * 覆盖「构造后的完整视图」：模板行字段 + 绑定积木 + 回填的 fieldSchema/fileSlots/specPrompt。
 * 任一变化都会让 rev 改变；用 sha256 前 16 位，短且碰撞概率可忽略。
 *
 * @param {object[]} templates listTemplates() 的产出
 * @returns {string} 版本 id
 */
function templatesRev(templates) {
  // owned 随会话变化（per-viewer 字段），剥掉再算指纹：rev 只反映模板内容本身
  const content = templates.map(({ owned, ...rest }) => rest);
  return createHash('sha256')
    .update(JSON.stringify(stableValue(content)))
    .digest('hex')
    .slice(0, 16);
}

/**
 * 增量列出模板：计算整包 rev 并给出 unchanged 判定。
 *
 * [!] 始终返回完整 templates —— 分页切片由接口层负责（翻页时不能用 unchanged
 *     跳过构造，否则第 2 页永远拿不到数据）。unchanged 只是给接口层一个信号。
 *
 * [!] 版本指纹按「当前 includeDisabled 视图」计算：管理页（含停用）与创建页（仅启用）
 *     各自维护自己的 rev，互不干扰；两侧请求都带同一 includeDisabled 即可命中缓存。
 *
 * @param {{includeDisabled?: boolean, rev?: string}} [options={}]
 * @returns {Promise<{rev: string, unchanged: boolean, templates: object[]}>}
 */
async function listTemplatesWithRevision(options = {}) {
  const templates = await listTemplates(options);
  const rev = templatesRev(templates);
  const unchanged = Boolean(options.rev) && String(options.rev) === rev;
  return { rev, unchanged, templates };
}

/**
 * 取单个模板
 * @param {string} code 模板 code
 * @returns {Promise<object>} 模板视图
 * @throws {Error} `NOT_FOUND:`
 */
async function getTemplate(code) {
  const key = String(code || '').trim();
  const row = await templateDao.findByCode(key);
  if (!row || row.deletedAt) throw new Error(`NOT_FOUND:模板 "${key}" 不存在`);
  const blocksByCode = await loadBlocksByCode();
  let tbRows = [];
  if (row.id) tbRows = await templateBlockDao.listByTemplate(row.id, { includeDisabled: true });
  return toTemplateView(row, blocksByCode, tbRows);
}

/**
 * 把模板 blocks 写入 template_blocks 表（先停用旧位，再按 code upsert）
 * @param {number} templateId 模板主键
 * @param {Array<object>|null} blocks 归一后的积木绑定
 * @param {number|null} actorId 操作人
 * @returns {Promise<void>}
 */
async function writeTemplateBlocks(templateId, blocks, actorId) {
  if (blocks === null) return; // 老模板未声明，不动绑定
  const existing = await templateBlockDao.listByTemplate(templateId, { includeDisabled: true });
  const blocksByCode = await loadBlocksByCode();
  const keepIds = new Set();
  for (const b of blocks) {
    const block = blocksByCode.get(b.blockCode);
    if (!block) continue; // validate 已拦，这里仅防御
    const blockId = Number(block.id);
    if (!Number.isInteger(blockId) || blockId <= 0) continue; // 种子视图无 DB id 时跳过绑定落库
    const hit = existing.find(tb => Number(tb.blockId) === blockId);
    const payload = {
      templateId: Number(templateId),
      blockId,
      sortOrder: b.sortOrder,
      enabled: b.enabled,
      config: b.config,
      updatedBy: actorId || null
    };
    if (hit) {
      await templateBlockDao.updateById(hit.id, payload);
      keepIds.add(Number(hit.id));
    } else {
      const created = await templateBlockDao.create({ ...payload, createdBy: actorId || null });
      if (created?.id) keepIds.add(Number(created.id));
    }
  }
  // 被移除的积木位：有数据的只能停用，无数据的软删（§1.3）
  for (const tb of existing) {
    if (keepIds.has(Number(tb.id))) continue;
    const refs = await templateBlockDao.countValuesByTemplateBlock(tb.id);
    if (refs > 0) await templateBlockDao.updateById(tb.id, { enabled: false });
    else await templateBlockDao.softDeleteById(tb.id, actorId);
  }
}

/**
 * 新建模板
 * @param {{actorId: number, roles?: string[], permissions?: object, input: object}} params
 * @returns {Promise<object>} 模板视图
 */
async function createTemplate({ actorId, roles = [], permissions, input }) {
  assertTemplateManage({ roles, permissions, viewerId: actorId }, null);
  const allowed = new Set((await loadBlocksByCode()).keys());
  const spec = validateTemplateSpec(input, { allowedCodes: allowed });
  const existing = await templateDao.findByCode(spec.code);
  if (existing && !existing.deletedAt) throw new Error(`CONFLICT:模板编码 "${spec.code}" 已存在`);
  const { blocks, ...rowPayload } = spec;
  const row = await templateDao.create({
    ...rowPayload,
    createdBy: actorId || null,
    updatedBy: actorId || null
  });
  if (row?.id) await writeTemplateBlocks(row.id, blocks, actorId);
  log.info(`📐 [Vault] 新建模板 ${spec.code} category=${spec.category} by user=${actorId}`);
  return getTemplate(spec.code);
}

/**
 * 更新模板（局部语义：未传字段沿用当前值）
 * @param {{actorId: number, roles?: string[], permissions?: object, code: string, input: object}} params
 * @returns {Promise<object>} 模板视图
 */
async function updateTemplate({ actorId, roles = [], permissions, code, input }) {
  const targetCode = String(code || '').trim();
  const ctx = { roles, permissions, viewerId: actorId };
  assertTemplateManage(ctx, null);
  const row = await templateDao.findByCode(targetCode);
  if (!row || row.deletedAt) throw new Error(`NOT_FOUND:模板 "${targetCode}" 不存在`);
  assertTemplateManage(ctx, row);
  const current = await getTemplate(targetCode);
  const allowed = new Set((await loadBlocksByCode()).keys());
  const merged = {
    code: targetCode,
    category: input?.category !== undefined ? input.category : current.category,
    name: input?.name !== undefined ? input.name : current.name,
    description: input?.description !== undefined ? input.description : current.description,
    tags: input?.tags !== undefined ? input.tags : current.tags,
    version: input?.version !== undefined ? input.version : current.version,
    visibility: input?.visibility !== undefined ? input.visibility : current.visibility,
    aiPrompt: input?.aiPrompt !== undefined ? input.aiPrompt : current.aiPrompt,
    enabled: input?.enabled !== undefined ? input.enabled : current.enabled,
    sortOrder: input?.sortOrder !== undefined ? input.sortOrder : current.sortOrder,
    blocks: input?.blocks !== undefined ? input.blocks : current.blocks
  };
  const spec = validateTemplateSpec(merged, { forcedCode: targetCode, allowedCodes: allowed });
  const { blocks, ...rowPayload } = spec;
  await templateDao.updateByCode(targetCode, { ...rowPayload, updatedBy: actorId || null });
  const updated = await templateDao.findByCode(targetCode);
  if (updated?.id) await writeTemplateBlocks(updated.id, blocks, actorId);
  log.info(`📐 [Vault] 更新模板 ${targetCode} by user=${actorId}`);
  return getTemplate(targetCode);
}

/**
 * 导入模板 JSON（新建或按 allowOverwrite 覆盖同名模板）
 * @param {{actorId: number, roles?: string[], permissions?: object, input: unknown, allowOverwrite?: boolean}} params
 * @returns {Promise<{template: object, action: 'created'|'updated'}>} 结果
 */
async function importTemplateSpec({ actorId, roles = [], permissions, input, allowOverwrite = false }) {
  assertTemplateManage({ roles, permissions, viewerId: actorId }, null);
  const raw = isPlainObject(input) && isPlainObject(input.template) ? input.template : input;
  const allowed = new Set((await loadBlocksByCode()).keys());
  const spec = validateTemplateSpec(raw, { allowedCodes: allowed });
  const exists = await templateDao.findByCode(spec.code);
  if (exists && !exists.deletedAt) {
    if (!allowOverwrite) throw new Error(`CONFLICT:模板编码 "${spec.code}" 已存在（如需覆盖请勾选「覆盖同名模板」）`);
    return {
      template: await updateTemplate({ actorId, roles, permissions, code: spec.code, input: spec }),
      action: 'updated'
    };
  }
  return { template: await createTemplate({ actorId, roles, permissions, input: spec }), action: 'created' };
}

/**
 * 删除模板（DB 行软删 + 积木位软删）
 * @param {{actorId: number, roles?: string[], permissions?: object, code: string}} params
 * @returns {Promise<{action: 'deleted', code: string}>} 结果
 */
async function deleteTemplate({ actorId, roles = [], permissions, code }) {
  const ctx = { roles, permissions, viewerId: actorId };
  assertTemplateManage(ctx, null);
  const targetCode = String(code || '').trim();
  const row = await templateDao.findByCode(targetCode);
  if (!row || row.deletedAt) throw new Error(`NOT_FOUND:模板 "${targetCode}" 不存在`);
  assertTemplateManage(ctx, row);
  const current = await getTemplate(targetCode);
  // 有条目绑定的模板禁止删除（items.template_id FK），交给数据库约束 + 这里提示
  try {
    const { getModel } = await import('../../../framework/persistence/db/index.js');
    const Item = getModel('VaultItem');
    if (Item) {
      const used = await Item.count({ where: { templateId: Number(current.id), deletedAt: null } });
      if (Number(used) > 0) throw new Error('CONFLICT:该模板已有条目引用，不能删除（可停用）');
    }
  } catch (err) {
    if (String(err?.message || '').startsWith('CONFLICT:')) throw err;
    // 无 DB / 表未迁移时降级：继续删模板行
  }
  await templateDao.deleteByCode(targetCode);
  if (current.id) {
    const tbs = await templateBlockDao.listByTemplate(current.id, { includeDisabled: true });
    for (const tb of tbs) await templateBlockDao.softDeleteById(tb.id, actorId);
  }
  log.info(`📐 [Vault] 删除模板 ${targetCode} by user=${actorId}`);
  return { action: 'deleted', code: targetCode };
}

const templateService = {
  MAX_TEMPLATE_BLOCKS,
  canManageTemplates,
  validateTemplateSpec,
  listTemplates,
  listTemplatesWithRevision,
  templatesRev,
  getTemplate,
  createTemplate,
  updateTemplate,
  importTemplateSpec,
  deleteTemplate
};

export {
  MAX_TEMPLATE_BLOCKS,
  canManageTemplates,
  validateTemplateSpec,
  listTemplates,
  listTemplatesWithRevision,
  templatesRev,
  getTemplate,
  createTemplate,
  updateTemplate,
  importTemplateSpec,
  deleteTemplate
};
export default templateService;

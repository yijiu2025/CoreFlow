/**
 * 藏宝阁积木服务：内置清单 + DB 叠加合并 + 权限 + CRUD
 *
 * 积木是可独立开发、安装、编辑的内容组件。内置积木不自动落库：列表里带 installed 标记，
 * 点「安装」才写一行，之后可改名字/格式/控件/渲染器/排版/代码片段；自定义积木直接新建。
 * 模板只装积木、排顺序（blocks[]）；收什么数据由积木 Manifest 的 editor.fields 决定，
 * 保存模板时自动派生 slots[]，模板作者不手配槽位。
 *
 * 判据边界：只有 `vault_admin` 能管理积木（与模板管理同口径）；读操作所有登录用户可用。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { createLogger } from '../../../framework/support/log/index.js';
import blockDao from '../dao/block.dao.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const log = createLogger('app.vault.block');

const DEFAULT_BLOCKS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../blocks');

/** 当前沙箱通信协议版本（manifest 与消息信封共用） */
const BLOCK_PROTOCOL_VERSION = 1;

const CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const GROUP_PATTERN = /^[a-z0-9_-]{1,32}$/;
/** 与 template.service 的 SLOT_UIS 同源语义，另加 markdown / spec / 布局结构积木 */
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
/** 详情页渲染器：custom = 走代码片段（sandbox iframe）；spec = 声明式规格图（读 meta）；其余为内置布局积木 */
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

/**
 * 扫描内置积木目录（*.block.json）
 *
 * 🔴 Manifest 化：每块积木一份声明文件，含 version/protocol 与双入口契约。
 *    DB 只存覆写行，listBlocks 时以 manifest 为底、DB 值为准合并。
 *    单个文件损坏时记 error 并跳过，不让一个坏文件拖垮整套积木列表。
 */
function loadBuiltinBlocks(blocksDir = DEFAULT_BLOCKS_DIR) {
  if (!fs.existsSync(blocksDir)) return [];
  const files = fs
    .readdirSync(blocksDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.block.json'))
    .map(entry => entry.name)
    .sort();

  const out = [];
  const seen = new Set();
  for (const file of files) {
    const full = path.join(blocksDir, file);
    try {
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
      const code = String(parsed.code || '').trim();
      if (!CODE_PATTERN.test(code)) throw new Error(`code "${code}" 不合法`);
      if (seen.has(code)) {
        log.warn(`⚠️ [Vault] 内置积木 code="${code}" 重复（文件 ${file}），已跳过`);
        continue;
      }
      seen.add(code);
      out.push({
        code,
        name: String(parsed.name || code).slice(0, 80),
        description: String(parsed.description || '').slice(0, 500),
        groupId: String(parsed.groupId || 'other').slice(0, 32),
        accept: String(parsed.accept || '').slice(0, 500),
        ui: BLOCK_UIS.includes(parsed.ui) ? parsed.ui : 'any',
        renderer: BLOCK_RENDERERS.includes(parsed.renderer) ? parsed.renderer : 'files',
        editor: isPlainObject(parsed.editor) ? parsed.editor : {},
        display: isPlainObject(parsed.display) ? parsed.display : {},
        codeHtml: String(parsed.codeHtml || '').slice(0, 100000),
        version: Number(parsed.version) || 1,
        protocol: Number(parsed.protocol) || BLOCK_PROTOCOL_VERSION,
        source: 'builtin',
        fileName: file,
        sortOrder: Number(parsed.sortOrder) || 100
      });
    } catch (err) {
      log.error(`❌ [Vault] 加载内置积木文件失败 ${file}: ${err.message}`);
    }
  }
  out.sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
  return out;
}

/** 内置积木清单：每次调用重新扫描，放一份新 .block.json 即生效 */
function getBuiltinBlocks() {
  return loadBuiltinBlocks();
}

function assertBlockAdmin(roles = []) {
  if (!Array.isArray(roles) || !roles.includes('vault_admin')) {
    throw new Error('FORBIDDEN:只有藏宝阁管理员可以管理积木');
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 校验并归一积木写入体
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
  if (input.accept !== undefined) {
    out.accept = String(input.accept || '')
      .trim()
      .slice(0, 500);
  }
  if (input.ui !== undefined || isCreate) {
    const ui = String(input.ui || 'any').trim();
    if (!BLOCK_UIS.includes(ui)) {
      throw new Error(`INVALID_PARAM:编辑控件 "${ui}" 不支持（允许 ${BLOCK_UIS.join('/')}）`);
    }
    out.ui = ui;
  }
  if (input.renderer !== undefined || isCreate) {
    const renderer = String(input.renderer || 'gallery').trim();
    if (!BLOCK_RENDERERS.includes(renderer)) {
      throw new Error(`INVALID_PARAM:显示渲染器 "${renderer}" 不支持（允许 ${BLOCK_RENDERERS.join('/')}）`);
    }
    out.renderer = renderer;
  }
  for (const key of ['editor', 'display']) {
    if (input[key] !== undefined) {
      if (!isPlainObject(input[key])) throw new Error(`INVALID_PARAM:${key} 必须是对象`);
      out[key] = input[key];
    }
  }
  if (input.codeHtml !== undefined) {
    const html = String(input.codeHtml || '');
    if (html.length > 100000) throw new Error('INVALID_PARAM:代码片段不能超过 100000 字符');
    out.codeHtml = html;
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
  return out;
}

/** DB 行 → 视图（内置积木的 installed/dbId 在合并处覆盖） */
function toView(row) {
  if (!row) return null;
  return { ...row, installed: true, dbId: row.id };
}

/** 可编辑字段（内置积木安装后，这些字段以 DB 值为准） */
function editableOf(row) {
  return {
    name: row.name,
    description: row.description,
    groupId: row.groupId,
    accept: row.accept,
    ui: row.ui,
    renderer: row.renderer,
    editor: row.editor,
    display: row.display,
    codeHtml: row.codeHtml,
    version: row.version,
    protocol: row.protocol,
    enabled: row.enabled,
    sortOrder: row.sortOrder
  };
}

/**
 * 积木列表：内置清单 + DB 叠加
 * @param {{includeDisabled?: boolean}} options 选项
 * @returns {Promise<object[]>} 积木视图数组
 */
async function listBlocks({ includeDisabled = false } = {}) {
  const rows = await blockDao.listAll();
  const byCode = new Map(rows.map(row => [row.code, row]));
  const out = [];

  for (const builtin of getBuiltinBlocks()) {
    const row = byCode.get(builtin.code);
    if (row) byCode.delete(builtin.code);
    const merged = {
      ...builtin,
      ...(row ? editableOf(row) : {}),
      source: 'builtin',
      installed: Boolean(row),
      dbId: row?.id ?? null
    };
    if (!includeDisabled && merged.enabled === false) continue;
    out.push(merged);
  }
  for (const row of byCode.values()) {
    if (row.source === 'builtin') continue;
    const view = toView(row);
    if (!includeDisabled && view.enabled === false) continue;
    out.push(view);
  }
  out.sort(
    (a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0) || String(a.code).localeCompare(String(b.code))
  );
  return out;
}

/**
 * 按编码取积木（含未安装的内置积木）
 * @param {string} code 积木编码
 * @returns {Promise<object>} 积木视图
 * @throws {Error} `NOT_FOUND:`
 */
async function getBlock(code) {
  const key = String(code || '').trim();
  const list = await listBlocks({ includeDisabled: true });
  const hit = list.find(item => item.code === key);
  if (!hit) throw new Error(`NOT_FOUND:积木 "${key}" 不存在`);
  return hit;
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
    installed: true,
    enabled: data.enabled ?? true,
    sortOrder: data.sortOrder ?? 100,
    createdBy: actorId,
    updatedBy: actorId
  });
  log.info(`🧩 [Vault] 新建积木 ${data.code} by user=${actorId}`);
  return toView(row);
}

/**
 * 更新积木（内置积木必须先安装）
 * @param {{actorId:number, roles?:string[], code:string, input:object}} params 参数
 * @returns {Promise<object>} 更新后的积木视图
 */
async function updateBlock({ actorId, roles = [], code, input }) {
  assertBlockAdmin(roles);
  const key = String(code || '').trim();
  const current = await blockDao.findByCode(key);
  const builtin = getBuiltinBlocks().find(item => item.code === key);
  if (!current && !builtin) throw new Error(`NOT_FOUND:积木 "${key}" 不存在`);
  if (!current && builtin) throw new Error('INVALID_PARAM:内置积木需先安装才能编辑');

  const patch = validateBlockInput(input, false);
  delete patch.code;
  await blockDao.updateByCode(key, { ...patch, updatedBy: actorId });
  log.info(`🧩 [Vault] 更新积木 ${key} by user=${actorId}`);
  return getBlock(key);
}

/**
 * 安装内置积木：把内置值写入 DB，之后可编辑 / 停用 / 还原
 * @param {{actorId:number, roles?:string[], code:string}} params 参数
 * @returns {Promise<object>} 积木视图
 */
async function installBuiltin({ actorId, roles = [], code }) {
  assertBlockAdmin(roles);
  const key = String(code || '').trim();
  const builtin = getBuiltinBlocks().find(item => item.code === key);
  if (!builtin) throw new Error(`NOT_FOUND:积木 "${key}" 不存在`);
  if (await blockDao.findByCode(key)) return getBlock(key);

  const row = await blockDao.create({
    code: builtin.code,
    name: builtin.name,
    description: builtin.description || '',
    groupId: builtin.groupId,
    accept: builtin.accept || '',
    ui: builtin.ui,
    renderer: builtin.renderer,
    editor: builtin.editor || {},
    display: builtin.display || {},
    codeHtml: builtin.codeHtml || '',
    version: builtin.version || 1,
    protocol: builtin.protocol || BLOCK_PROTOCOL_VERSION,
    source: 'builtin',
    installed: true,
    enabled: true,
    sortOrder: builtin.sortOrder || 100,
    createdBy: actorId,
    updatedBy: actorId
  });
  log.info(`🧩 [Vault] 安装内置积木 ${key} by user=${actorId}`);
  return toView(row);
}

/**
 * 删除自定义积木 / 还原内置积木（删 DB 行，回到内置清单的未安装态）
 * @param {{actorId:number, roles?:string[], code:string}} params 参数
 * @returns {Promise<object>} 删除结果
 */
async function deleteBlock({ actorId, roles = [], code }) {
  assertBlockAdmin(roles);
  const key = String(code || '').trim();
  const current = await blockDao.findByCode(key);
  if (!current) throw new Error(`NOT_FOUND:积木 "${key}" 不存在`);
  await blockDao.deleteByCode(key);
  log.info(`🧩 [Vault] ${current.source === 'builtin' ? '还原内置积木' : '删除积木'} ${key} by user=${actorId}`);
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

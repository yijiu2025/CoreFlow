/**
 * 藏宝阁匿名只读分享服务
 *
 * 能力与安全边界：
 *   · 仅条目可写者（创作者本人 / 管理员）可创建、查看、撤销分享链接；
 *   · **只有 `visibility === 'public'` 的条目可以创建分享**（避免绕过 admin_only 审核），
 *     条目后来被收回/软删时分享链接立即失效；
 *   · 分享 token 为 32 字节随机 base64url，DB 只存 sha256，明文只在创建响应返回一次；
 *   · 匿名访问只授予「读该条目 + 该条目文件 + 导出」三项能力，不授予任何写能力；
 *   · 过期时间可设（默认 30 天），到期/撤销即失效，访问次数累加用于审计。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import crypto from 'node:crypto';
import { createLogger } from '../../../framework/support/log/index.js';
import itemDao from '../dao/item.dao.js';
import shareDao from '../dao/share.dao.js';
import itemService from './item.service.js';
import fileService from './file.service.js';
import exportService from './export.service.js';
import templateBlockDao from '../dao/template-block.dao.js';
import blockDao from '../dao/block.dao.js';
import reviewDao from '../dao/review.dao.js';

const log = createLogger('app.vault.share');

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;
const MAX_ACTIVE_SHARES = 20;
const DEFAULT_EXPIRE_DAYS = 30;
const MAX_EXPIRE_DAYS = 365;

/**
 * 生成 token 与哈希
 * @returns {{token: string, tokenHash: string, tokenPrefix: string}} token 信息
 */
function generateToken() {
  const token = crypto.randomBytes(32).toString('base64url');
  return {
    token,
    tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
    tokenPrefix: token.slice(0, 8)
  };
}

/**
 * 计算过期时间
 *
 * `expiresInDays === undefined` 默认 30 天；`null` / `0` 表示永久有效；其余必须 1–365。
 *
 * @param {unknown} expiresInDays 输入天数
 * @returns {Date|null} 过期时间
 * @throws {Error} `INVALID_PARAM:`
 */
function resolveExpiresAt(expiresInDays) {
  if (expiresInDays === undefined) {
    return new Date(Date.now() + DEFAULT_EXPIRE_DAYS * 86400000);
  }
  if (expiresInDays === null || expiresInDays === 0) return null;
  const days = Number(expiresInDays);
  if (!Number.isInteger(days) || days < 1 || days > MAX_EXPIRE_DAYS) {
    throw new Error(`INVALID_PARAM:有效期只能是 1~${MAX_EXPIRE_DAYS} 天，或 0 表示永久`);
  }
  return new Date(Date.now() + days * 86400000);
}

/**
 * 分享记录是否仍有效
 * @param {object} share 分享行
 * @returns {boolean} 是否有效
 */
function isShareActive(share) {
  if (!share) return false;
  if (share.revokedAt) return false;
  if (share.expiresAt) {
    const expires = share.expiresAt instanceof Date ? share.expiresAt : new Date(share.expiresAt);
    if (!Number.isNaN(expires.getTime()) && expires.getTime() <= Date.now()) return false;
  }
  return true;
}

/**
 * 分享行 → 视图（不含 token_hash）
 * @param {object} row 分享行
 * @returns {object} 视图
 */
function toShareView(row) {
  return {
    id: Number(row.id),
    tokenPrefix: row.tokenPrefix || '',
    label: row.label || '',
    expiresAt: row.expiresAt || null,
    revokedAt: row.revokedAt || null,
    accessCount: Number(row.accessCount || 0),
    active: isShareActive(row),
    createdAt: row.createdAt || null
  };
}

/**
 * 创建分享链接
 * @param {object} params 参数
 * @param {number} params.viewerId 操作者 user.id
 * @param {string[]} params.roles 角色
 * @param {object} params.permissions 权限
 * @param {string} params.publicId 条目对外标识
 * @param {object} [params.input] 输入 { expiresInDays, label }
 * @returns {Promise<{token: string, share: object, urlPath: string}>} 创建结果（token 只返回一次）
 */
async function createShare({ viewerId, roles = [], permissions, publicId, input = {} }) {
  const item = await itemService.loadOwned({ viewerId, roles, permissions, publicId });
  if (item.visibility !== 'public') {
    throw new Error('FORBIDDEN:仅已公开（public）的条目可创建分享链接，请先通过审核发布');
  }
  const label = String(input?.label ?? '')
    .trim()
    .slice(0, 100);
  const expiresAt = resolveExpiresAt(input?.expiresInDays);

  const existing = await shareDao.listByItem(item.id);
  const activeCount = existing.filter(isShareActive).length;
  if (activeCount >= MAX_ACTIVE_SHARES) {
    throw new Error(`INVALID_PARAM:单条目最多保留 ${MAX_ACTIVE_SHARES} 个有效分享链接，请先撤销旧链接`);
  }

  const { token, tokenHash, tokenPrefix } = generateToken();
  const row = await shareDao.create({
    itemId: Number(item.id),
    tokenHash,
    tokenPrefix,
    label,
    createdBy: Number(viewerId) || null,
    expiresAt,
    revokedAt: null,
    accessCount: 0
  });
  log.info(`🔗 [Vault] 创建分享 ${item.publicId} share=${row.id} prefix=${tokenPrefix}`);
  return { token, share: toShareView(row), urlPath: `/vault/share/${token}` };
}

/**
 * 列出某条目的分享链接
 * @param {object} params 参数
 * @param {number} params.viewerId 操作者
 * @param {string[]} params.roles 角色
 * @param {object} params.permissions 权限
 * @param {string} params.publicId 条目对外标识
 * @returns {Promise<{shares: object[]}>} 分享列表
 */
async function listShares({ viewerId, roles = [], permissions, publicId }) {
  const item = await itemService.loadOwned({ viewerId, roles, permissions, publicId });
  const rows = await shareDao.listByItem(item.id);
  return { shares: rows.map(toShareView) };
}

/**
 * 撤销一条分享链接
 * @param {object} params 参数
 * @param {number} params.viewerId 操作者
 * @param {string[]} params.roles 角色
 * @param {object} params.permissions 权限
 * @param {string} params.publicId 条目对外标识
 * @param {number} params.shareId 分享主键
 * @returns {Promise<{share: object}>} 撤销后的视图
 */
async function revokeShare({ viewerId, roles = [], permissions, publicId, shareId }) {
  const item = await itemService.loadOwned({ viewerId, roles, permissions, publicId });
  const row = await shareDao.findById(shareId);
  if (!row || Number(row.itemId) !== Number(item.id)) {
    throw new Error('NOT_FOUND:分享链接不存在');
  }
  if (!row.revokedAt) {
    await shareDao.updateById(row.id, { revokedAt: new Date() });
  }
  const fresh = await shareDao.findById(row.id);
  log.info(`🚫 [Vault] 撤销分享 ${item.publicId} share=${row.id}`);
  return { share: toShareView(fresh) };
}

/**
 * 按 token 解析分享与条目（匿名侧唯一入口）
 *
 * 统一返回「不存在或已失效」避免泄漏分享是否存在；条目被软删或不再 public 时同样失效。
 *
 * @param {string} token 分享明文 token
 * @returns {Promise<{share: object, item: object, token: string}>} 分享行与条目行
 * @throws {Error} `NOT_FOUND:分享链接不存在或已失效`
 */
async function resolveShareToken(token) {
  const raw = String(token || '').trim();
  if (!TOKEN_PATTERN.test(raw)) throw new Error('NOT_FOUND:分享链接不存在或已失效');
  const tokenHash = crypto.createHash('sha256').update(raw).digest('hex');
  const share = await shareDao.findByTokenHash(tokenHash);
  if (!isShareActive(share)) throw new Error('NOT_FOUND:分享链接不存在或已失效');
  const item = await itemDao.findById(share.itemId);
  if (!item || item.deletedAt) throw new Error('NOT_FOUND:分享链接不存在或已失效');
  if (item.visibility !== 'public') throw new Error('NOT_FOUND:分享链接不存在或已失效');
  return { share, item, token: raw };
}

/**
 * 按模板积木顺序排列详情里的 blocks
 * @param {number} templateId 模板主键
 * @param {Array<object>} blocks 详情 blocks
 * @returns {Promise<Array<object>>} 排序后的 blocks
 */
async function orderBlocks(templateId, blocks) {
  try {
    const tbRows = await templateBlockDao.listByTemplate(templateId);
    if (!Array.isArray(tbRows) || !tbRows.length) return blocks;
    const blockRows = await blockDao.listAll();
    const codeById = new Map(blockRows.map(row => [Number(row.id), String(row.code || '')]));
    const orderByCode = new Map();
    for (const tb of tbRows) {
      const code = codeById.get(Number(tb.blockId));
      if (code) orderByCode.set(code, Number(tb.sortOrder) || 0);
    }
    return [...blocks].sort((a, b) => (orderByCode.get(a.code) ?? 9999) - (orderByCode.get(b.code) ?? 9999));
  } catch (err) {
    log.warn(`整理分享积木顺序失败 template=${templateId}: ${err?.message}`);
    return blocks;
  }
}

/**
 * 补模板代码（导出元数据里展示可读的 templateCode）
 * @param {object} item 条目详情
 * @param {number} templateId 模板主键
 * @returns {Promise<object>} 同一条目对象
 */
async function decorateItem(item, templateId) {
  const templates = await reviewDao.findTemplatesByIds([templateId]);
  const template = templates.get(Number(templateId));
  item.templateCode = template?.code || '';
  item.blocks = await orderBlocks(templateId, item.blocks || []);
  return item;
}

/**
 * 匿名读取分享条目详情（文件 URL 重写为分享文件路由）
 *
 * @param {string} token 分享明文 token
 * @returns {Promise<{item: object, share: object}>} 只读详情
 */
async function getSharedDetail(token) {
  const { share, item: row } = await resolveShareToken(token);
  const detail = await itemService.buildItemDetail(row, { viewerId: 0, roles: [], permissions: {} });
  const item = await decorateItem(detail.item, row.templateId);
  const tokenSeg = encodeURIComponent(token);
  const fileUrlOf = file =>
    `/api/vault-share/v1/shares/${tokenSeg}/files/${encodeURIComponent(file.role)}${file.index > 0 ? `?i=${file.index}` : ''}`;
  item.files = (item.files || []).map(file => ({ ...file, url: fileUrlOf(file) }));
  item.permissions = { owned: false };
  // 访问次数累加：失败不影响读取
  void shareDao
    .incrementAccessCount(share.id)
    .catch(err => log.warn(`分享访问计数失败 share=${share.id}: ${err?.message}`));
  return {
    item,
    share: {
      tokenPrefix: share.tokenPrefix || '',
      label: share.label || '',
      expiresAt: share.expiresAt || null,
      createdAt: share.createdAt || null
    }
  };
}

/**
 * 匿名读取分享条目文件
 * @param {object} params 参数
 * @param {string} params.token 分享 token
 * @param {string} params.role 文件角色
 * @param {number} [params.index] 同 role 第 N 个文件
 * @returns {Promise<{item: object, file: object, abs: string, stream: import('node:fs').ReadStream}>} 文件与流
 */
async function readSharedFile({ token, role, index = 0 }) {
  const { item } = await resolveShareToken(token);
  return fileService.readStream({ item, role, index });
}

/**
 * 匿名导出分享条目（Markdown / JSON，图片默认内嵌 base64）
 * @param {object} params 参数
 * @param {string} params.token 分享 token
 * @param {'md'|'json'} [params.format] 格式
 * @param {boolean} [params.embedImages] 是否内嵌图片
 * @param {string} [params.baseUrl] 站点根
 * @returns {Promise<object>} 导出结果
 */
async function exportShared({ token, format = 'md', embedImages = true, baseUrl = '' }) {
  const { item: row } = await resolveShareToken(token);
  const detail = await itemService.buildItemDetail(row, { viewerId: 0, roles: [], permissions: {} });
  const item = await decorateItem(detail.item, row.templateId);
  const tokenSeg = encodeURIComponent(token);
  const fileUrlBuilder = file => {
    const base = String(baseUrl || '').replace(/\/+$/, '');
    const path = `/api/vault-share/v1/shares/${tokenSeg}/files/${encodeURIComponent(file.role)}${file.index > 0 ? `?i=${file.index}` : ''}`;
    return base ? `${base}${path}` : path;
  };
  return exportService.buildItemExport({
    item,
    row,
    format,
    embedImages,
    baseUrl,
    fileUrlBuilder
  });
}

const shareService = {
  createShare,
  listShares,
  revokeShare,
  resolveShareToken,
  getSharedDetail,
  readSharedFile,
  exportShared,
  isShareActive
};

export {
  createShare,
  listShares,
  revokeShare,
  resolveShareToken,
  getSharedDetail,
  readSharedFile,
  exportShared,
  isShareActive,
  resolveExpiresAt,
  toShareView
};
export default shareService;

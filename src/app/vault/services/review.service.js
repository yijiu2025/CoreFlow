/**
 * 藏宝阁条目审核服务（应用自带控制台 / 审核页使用）
 *
 * 审核对象：`visibility='admin_only'` 且 `review_status='pending'` 的条目。
 *   · 通过：visibility → public，review_status → approved，记录审核人/时间/意见；
 *   · 驳回：visibility 保持/回到 admin_only，review_status → rejected，必须写意见；
 *   · 重新待审：review_status → pending，visibility → admin_only。
 *
 * 路由层用 `vault:item:review` 权限码放行（vault 命名空间）；所有写操作记录审核人与时间，
 * 并让库统计快照失效。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import { createLogger } from '../../../framework/support/log/index.js';
import itemDao from '../dao/item.dao.js';
import templateBlockDao from '../dao/template-block.dao.js';
import blockDao from '../dao/block.dao.js';
import reviewDao from '../dao/review.dao.js';
import itemService from './item.service.js';
import fileService from './file.service.js';
import exportService from './export.service.js';
import catalogSnapshot from './catalog-snapshot.service.js';

const log = createLogger('app.vault.review');

const REVIEW_STATUSES = new Set(['pending', 'approved', 'rejected']);
const PAGE_SIZE_MAX = 50;
const NOTE_MAX = 500;

/**
 * 归一审核状态筛选
 * @param {unknown} raw 输入
 * @returns {'pending'|'approved'|'rejected'|'all'} 状态
 */
function normalizeStatus(raw) {
  const value = String(raw || '').trim();
  if (value === 'all') return 'all';
  if (REVIEW_STATUSES.has(value)) return value;
  return 'pending';
}

/**
 * 状态筛选 → where 条件
 * @param {string} status 状态
 * @returns {object} Sequelize where
 */
function whereOfStatus(status) {
  if (status === 'pending') return { visibility: 'admin_only', reviewStatus: 'pending' };
  if (status === 'rejected') return { reviewStatus: 'rejected' };
  if (status === 'approved') return { reviewStatus: 'approved' };
  return {};
}

/**
 * 统计各状态数量（全部排除软删）
 * @returns {Promise<{pending:number, rejected:number, approved:number, all:number}>} 统计
 */
async function statusCounts() {
  const base = { deletedAt: null };
  const [pending, rejected, approved, all] = await Promise.all([
    itemDao.count({ ...base, visibility: 'admin_only', reviewStatus: 'pending' }),
    itemDao.count({ ...base, reviewStatus: 'rejected' }),
    itemDao.count({ ...base, reviewStatus: 'approved' }),
    itemDao.count(base)
  ]);
  return { pending, rejected, approved, all };
}

/**
 * 审核列表（分页）
 * @param {object} [params] 参数
 * @param {string} [params.status] pending/approved/rejected/all
 * @param {number} [params.page] 页码
 * @param {number} [params.pageSize] 每页条数
 * @returns {Promise<{rows: object[], total: number, page: number, pageSize: number, counts: object}>} 列表
 */
async function listReviewItems({ status = 'pending', page = 1, pageSize = 20 } = {}) {
  const normalized = normalizeStatus(status);
  const safePage = Math.max(1, Math.trunc(Number(page) || 1));
  const safeSize = Math.min(PAGE_SIZE_MAX, Math.max(1, Math.trunc(Number(pageSize) || 20)));
  const where = { deletedAt: null, ...whereOfStatus(normalized) };
  const { rows, total } = await itemDao.findAndCount({
    where,
    order: [
      ['updatedAt', 'DESC'],
      ['id', 'DESC']
    ],
    limit: safeSize,
    offset: (safePage - 1) * safeSize
  });

  const [users, templates, collections, counts] = await Promise.all([
    reviewDao.findUsersByIds(rows.map(row => row.creatorId)),
    reviewDao.findTemplatesByIds(rows.map(row => row.templateId)),
    reviewDao.findCollectionsByIds(rows.map(row => row.collectionId)),
    statusCounts()
  ]);

  const items = rows.map(row => {
    const template = templates.get(Number(row.templateId)) || null;
    const collection = collections.get(Number(row.collectionId)) || null;
    const creator = users.get(Number(row.creatorId)) || null;
    return {
      publicId: row.publicId,
      title: row.title || '',
      summary: row.summary || '',
      tags: Array.isArray(row.tags) ? row.tags : [],
      visibility: row.visibility,
      reviewStatus: row.reviewStatus || 'pending',
      reviewNote: row.reviewNote || '',
      reviewedBy: row.reviewedBy ?? null,
      reviewedAt: row.reviewedAt || null,
      creatorId: row.creatorId ?? null,
      creatorName: creator?.username || '',
      templateId: row.templateId ?? null,
      templateName: template?.name || '',
      templateCode: template?.code || '',
      collectionId: row.collectionId ?? null,
      collectionName: collection?.name || '',
      fileCount: Number(row.fileCount || 0),
      totalBytes: Number(row.totalBytes || 0),
      createdAt: row.createdAt || null,
      updatedAt: row.updatedAt || null
    };
  });

  return { rows: items, total, page: safePage, pageSize: safeSize, counts };
}

/**
 * 读取审核条目行（排除软删）
 * @param {string} publicId 条目对外标识
 * @returns {Promise<object>} 行
 * @throws {Error} `NOT_FOUND:`
 */
async function loadReviewRow(publicId) {
  const row = await itemDao.findByPublicId(String(publicId || ''));
  if (!row) throw new Error('NOT_FOUND:条目不存在');
  return row;
}

/**
 * 按模板积木顺序排列详情里的 blocks
 * @param {number} templateId 模板主键
 * @param {Array<object>} blocks 详情 blocks
 * @returns {Promise<Array<object>>} 排序后的 blocks
 */
async function orderBlocksByTemplate(templateId, blocks) {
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
    log.warn(`整理审核积木顺序失败 template=${templateId}: ${err?.message}`);
    return blocks;
  }
}

/**
 * 审核详情：完整条目 + 模板 / 作者 / 集合信息（文件 URL 重写为审核预览路由）
 * @param {string} publicId 条目对外标识
 * @returns {Promise<object>} 审核详情
 */
async function getReviewDetail(publicId) {
  const row = await loadReviewRow(publicId);
  const detail = await itemService.buildItemDetail(row, { viewerId: 0, roles: [], permissions: {} });
  const item = detail.item;
  const [template, collection, users] = await Promise.all([
    reviewDao.findTemplatesByIds([row.templateId]),
    reviewDao.findCollectionsByIds([row.collectionId]),
    reviewDao.findUsersByIds([row.creatorId, row.reviewedBy])
  ]);
  item.blocks = await orderBlocksByTemplate(row.templateId, item.blocks || []);
  const publicSeg = encodeURIComponent(row.publicId);
  item.files = (item.files || []).map(file => ({
    ...file,
    url: `/api/vault/v1/review/items/${publicSeg}/files/${encodeURIComponent(file.role)}${file.index > 0 ? `?i=${file.index}` : ''}`
  }));
  item.permissions = { owned: false };
  const creator = users.get(Number(row.creatorId)) || null;
  const reviewer = users.get(Number(row.reviewedBy)) || null;
  return {
    item,
    template: template.get(Number(row.templateId)) || null,
    collection: collection.get(Number(row.collectionId)) || null,
    creator,
    reviewer,
    review: {
      status: row.reviewStatus || 'pending',
      note: row.reviewNote || '',
      reviewedBy: row.reviewedBy ?? null,
      reviewedByName: reviewer?.username || '',
      reviewedAt: row.reviewedAt || null
    }
  };
}

/**
 * 归一审核意见
 * @param {unknown} note 输入
 * @param {boolean} required 是否必填
 * @returns {string} 意见
 * @throws {Error} `INVALID_PARAM:`
 */
function normalizeNote(note, required = false) {
  const text = String(note ?? '')
    .trim()
    .slice(0, NOTE_MAX);
  if (required && !text) throw new Error('INVALID_PARAM:驳回时必须填写审核意见');
  return text;
}

/**
 * 审核通过并公开
 * @param {object} params 参数
 * @param {string} params.publicId 条目对外标识
 * @param {number} params.reviewerId 审核人 user.id
 * @param {string} [params.note] 审核意见
 * @returns {Promise<{item: object}>} 更新后的详情
 */
async function approveItem({ publicId, reviewerId, note = '' }) {
  const row = await loadReviewRow(publicId);
  const cleanNote = normalizeNote(note, false);
  const now = new Date();
  await itemDao.updateById(row.id, {
    visibility: 'public',
    reviewStatus: 'approved',
    reviewNote: cleanNote,
    reviewedBy: Number(reviewerId) || null,
    reviewedAt: now,
    updatedAt: now,
    updatedBy: Number(reviewerId) || null
  });
  await catalogSnapshot.invalidate();
  log.info(`✅ [Vault] 审核通过 ${row.publicId} reviewer=${reviewerId}`);
  const fresh = await loadReviewRow(publicId);
  return itemService.buildItemDetail(fresh, { viewerId: 0, roles: [], permissions: {} });
}

/**
 * 驳回（保持仅管理员可见）
 * @param {object} params 参数
 * @param {string} params.publicId 条目对外标识
 * @param {number} params.reviewerId 审核人 user.id
 * @param {string} params.note 驳回意见（必填）
 * @returns {Promise<{item: object}>} 更新后的详情
 */
async function rejectItem({ publicId, reviewerId, note }) {
  const row = await loadReviewRow(publicId);
  const cleanNote = normalizeNote(note, true);
  const now = new Date();
  await itemDao.updateById(row.id, {
    visibility: 'admin_only',
    reviewStatus: 'rejected',
    reviewNote: cleanNote,
    reviewedBy: Number(reviewerId) || null,
    reviewedAt: now,
    updatedAt: now,
    updatedBy: Number(reviewerId) || null
  });
  await catalogSnapshot.invalidate();
  log.info(`⛔ [Vault] 审核驳回 ${row.publicId} reviewer=${reviewerId}`);
  const fresh = await loadReviewRow(publicId);
  return itemService.buildItemDetail(fresh, { viewerId: 0, roles: [], permissions: {} });
}

/**
 * 重新置为待审核（撤回公开 / 复审）
 * @param {object} params 参数
 * @param {string} params.publicId 条目对外标识
 * @param {number} params.reviewerId 审核人 user.id
 * @returns {Promise<{item: object}>} 更新后的详情
 */
async function reopenItem({ publicId, reviewerId }) {
  const row = await loadReviewRow(publicId);
  const now = new Date();
  await itemDao.updateById(row.id, {
    visibility: 'admin_only',
    reviewStatus: 'pending',
    reviewNote: '',
    reviewedBy: Number(reviewerId) || null,
    reviewedAt: now,
    updatedAt: now,
    updatedBy: Number(reviewerId) || null
  });
  await catalogSnapshot.invalidate();
  log.info(`↩️ [Vault] 重新待审 ${row.publicId} reviewer=${reviewerId}`);
  const fresh = await loadReviewRow(publicId);
  return itemService.buildItemDetail(fresh, { viewerId: 0, roles: [], permissions: {} });
}

/**
 * 审核预览文件读取
 * @param {object} params 参数
 * @param {string} params.publicId 条目对外标识
 * @param {string} params.role 文件角色
 * @param {number} [params.index] 同 role 位置
 * @returns {Promise<{item: object, file: object, abs: string, stream: import('node:fs').ReadStream}>} 文件与流
 */
async function readReviewFile({ publicId, role, index = 0 }) {
  const row = await loadReviewRow(publicId);
  return fileService.readStream({ item: row, role, index });
}

/**
 * 审核导出（Markdown / JSON，文件 URL 指向审核预览路由）
 * @param {object} params 参数
 * @param {string} params.publicId 条目对外标识
 * @param {'md'|'json'} [params.format] 格式
 * @param {boolean} [params.embedImages] 是否内嵌图片
 * @param {string} [params.baseUrl] 站点根
 * @returns {Promise<object>} 导出结果
 */
async function exportReviewItem({ publicId, format = 'md', embedImages = true, baseUrl = '' }) {
  const row = await loadReviewRow(publicId);
  const detail = await itemService.buildItemDetail(row, { viewerId: 0, roles: [], permissions: {} });
  const publicSeg = encodeURIComponent(row.publicId);
  const base = String(baseUrl || '').replace(/\/+$/, '');
  const fileUrlBuilder = file => {
    const path = `/api/vault/v1/review/items/${publicSeg}/files/${encodeURIComponent(file.role)}${file.index > 0 ? `?i=${file.index}` : ''}`;
    return base ? `${base}${path}` : path;
  };
  return exportService.buildItemExport({
    item: detail.item,
    row,
    format,
    embedImages,
    baseUrl,
    fileUrlBuilder
  });
}

const reviewService = {
  listReviewItems,
  getReviewDetail,
  approveItem,
  rejectItem,
  reopenItem,
  readReviewFile,
  exportReviewItem,
  statusCounts
};

export {
  listReviewItems,
  getReviewDetail,
  approveItem,
  rejectItem,
  reopenItem,
  readReviewFile,
  exportReviewItem,
  statusCounts,
  normalizeStatus
};
export default reviewService;

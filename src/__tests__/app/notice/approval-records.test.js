/**
 * 审批记录查询：批次审批单 + 模板审批的只读视图
 *
 * 这里守的是「历史可审计」：审批数据落了库，但接口把事件码/来源关联错、
 * 或把未提交的草稿混进模板审批，页面就会给出误导性的历史结论。
 *
 * @author yijiu2025
 * @since 2026-11-24
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { Op } from 'sequelize';

const state = {
  approvals: [],
  batches: [],
  templates: [],
  versions: [],
  approvalQuery: null,
  templateQuery: null,
  batchQueries: []
};

/** 假 Sequelize 行：DAO 同时兼容实例 (.get({plain:true})) 与 plain，两种都测到 */
const inst = obj => ({ get: () => ({ plain: true, ...obj }) });

jest.unstable_mockModule('../../../framework/persistence/db/index.js', () => ({
  getModel: name => {
    if (name.includes('NoticeSendApproval')) {
      return {
        findAndCountAll: async ({ where, limit, offset, order }) => {
          state.approvalQuery = { where, limit, offset, order };
          const inIds = where.batchId
            ? Object.getOwnPropertySymbols(where.batchId)
                .map(symbol => where.batchId[symbol])
                .find(value => Array.isArray(value))
            : null;
          const rows = state.approvals.filter(row => {
            if (where.status && row.status !== where.status) return false;
            if (inIds && !inIds.includes(row.batchId)) return false;
            const range = where.createdAt || {};
            if (range[Op.gte] && new Date(row.createdAt) < range[Op.gte]) return false;
            if (range[Op.lte] && new Date(row.createdAt) > range[Op.lte]) return false;
            return true;
          });
          return { rows: rows.slice(offset, offset + limit).map(inst), count: rows.length };
        }
      };
    }
    if (name.includes('NoticeSendBatch')) {
      return {
        findAll: async ({ where, attributes, raw }) => {
          state.batchQueries.push({ where, attributes, raw });
          // DAO 用 raw:true，直接读 row.id；这里必须给 plain 而不是 .get() 实例包装
          if (where.eventCode) return state.batches.filter(row => row.eventCode === where.eventCode);
          if (where.id) return state.batches.filter(row => where.id.includes(row.id));
          return [];
        }
      };
    }
    if (name.includes('NoticeTemplateVersion')) {
      return {
        findAll: async ({ where }) => state.versions.filter(version => where.templateId.includes(version.templateId))
      };
    }
    if (name.includes('NoticeTemplate')) {
      return {
        findAndCountAll: async ({ where, limit, offset }) => {
          state.templateQuery = { where, limit, offset };
          const submittedOnly = Boolean(where.submittedAt && Object.getOwnPropertySymbols(where.submittedAt).length);
          const rows = state.templates.filter(
            row => (!where.status || row.status === where.status) && (!submittedOnly || Boolean(row.submittedAt))
          );
          return { rows: rows.slice(offset, offset + limit).map(inst), count: rows.length };
        }
      };
    }
    throw new Error(`未预期的模型: ${name}`);
  }
}));

jest.unstable_mockModule('../../../app/notice/services/delivery.service.js', () => ({
  MAX_RECIPIENTS: 200,
  normalizeImages: () => [],
  normalizeCardActions: () => [],
  send: async () => ({ total: 0, sent: 0, failed: 0, skipped: 0 })
}));

const dao = (await import('../../../app/notice/dao/send-governance.dao.js')).default;
const service = await import('../../../app/notice/services/send-governance.service.js');

beforeEach(() => {
  state.approvals = [
    {
      id: 1,
      batchId: 10,
      status: 'approved',
      reason: '全员发送',
      reviewNote: '同意',
      requestedBy: 1,
      reviewedBy: 2,
      createdAt: '2026-11-24T10:00:00Z',
      updatedAt: '2026-11-24T10:05:00Z'
    },
    {
      id: 2,
      batchId: 11,
      status: 'pending',
      reason: '强制弹窗',
      reviewNote: null,
      requestedBy: 3,
      reviewedBy: null,
      createdAt: '2026-11-24T11:00:00Z',
      updatedAt: '2026-11-24T11:00:00Z'
    },
    {
      id: 3,
      batchId: 12,
      status: 'rejected',
      reason: '全员发送',
      reviewNote: '范围过大',
      requestedBy: 4,
      reviewedBy: 2,
      createdAt: '2026-11-24T12:00:00Z',
      updatedAt: '2026-11-24T12:05:00Z'
    }
  ];
  state.batches = [
    { id: 10, eventCode: 'admin.announcement', source: 'draft' },
    { id: 11, eventCode: 'system.alert', source: 'schedule' },
    { id: 12, eventCode: 'admin.announcement', source: 'draft' }
  ];
  state.templates = [
    {
      id: 5,
      name: '欢迎邮件',
      language: 'zh-CN',
      version: 2,
      status: 'published',
      reviewNote: '文案确认',
      reviewedBy: 2,
      submittedAt: '2026-11-23T09:00:00Z',
      publishedAt: '2026-11-23T10:00:00Z'
    },
    {
      id: 6,
      name: '未提交模板',
      language: 'zh-CN',
      version: 1,
      status: 'draft',
      reviewNote: null,
      reviewedBy: null,
      submittedAt: null,
      publishedAt: null
    }
  ];
  state.approvalQuery = null;
  state.templateQuery = null;
  state.batchQueries = [];
  state.versions = [{ templateId: 5, version: 2, createdBy: 3 }];
});

describe('批次审批记录查询', () => {
  it('按状态筛选，并关联批次事件码与来源', async () => {
    const result = await dao.pageApprovals({ status: 'approved', pageNum: 1, pageSize: 10 });
    expect(result.total).toBe(1);
    expect(result.rows[0]).toMatchObject({
      id: 1,
      batchId: 10,
      status: 'approved',
      reason: '全员发送',
      reviewNote: '同意',
      requestedBy: 1,
      reviewedBy: 2,
      eventCode: 'admin.announcement',
      source: 'draft'
    });
  });

  it('按事件码筛选时反查 batchId，分页与计数口径一致', async () => {
    const result = await dao.pageApprovals({ eventCode: 'admin.announcement', pageNum: 1, pageSize: 1 });
    expect(result.total).toBe(2);
    expect(result.rows).toHaveLength(1);
    const inIds = Object.getOwnPropertySymbols(state.approvalQuery.where.batchId)
      .map(symbol => state.approvalQuery.where.batchId[symbol])
      .find(value => Array.isArray(value));
    expect([...inIds].sort()).toEqual([10, 12]);
  });

  it('事件码无匹配批次时直接返回空页', async () => {
    const result = await dao.pageApprovals({ eventCode: 'not.exist' });
    expect(result).toMatchObject({ rows: [], total: 0 });
  });

  it('时间窗筛选按审批单创建时间生效', async () => {
    const result = await dao.pageApprovals({
      from: '2026-11-24T11:00:00Z',
      to: '2026-11-24T12:00:00Z',
      pageNum: 1,
      pageSize: 10
    });
    expect(result.total).toBe(2);
    expect(result.rows.map(row => row.batchId)).toEqual([11, 12]);
  });
});

describe('模板审批记录查询', () => {
  it('只列真正提交过的模板，未提交草稿不算审批历史', async () => {
    const result = await dao.listTemplateApprovals({});
    expect(result.total).toBe(1);
    expect(result.rows[0]).toMatchObject({
      id: 5,
      name: '欢迎邮件',
      language: 'zh-CN',
      version: 2,
      status: 'published',
      reviewNote: '文案确认',
      reviewedBy: 2,
      submittedBy: 3,
      publishedAt: '2026-11-23T10:00:00Z'
    });
  });

  it('模板审批状态与分页参数独立透传', async () => {
    const result = await service.listApprovals({
      status: 'rejected',
      templateStatus: 'published',
      templatePageNum: 2,
      templatePageSize: 5
    });
    expect(result.batchApprovals.total).toBe(1);
    expect(result.batchApprovals.rows[0].status).toBe('rejected');
    expect(result.templateApprovals.total).toBe(1);
    expect(state.templateQuery).toMatchObject({ limit: 5, offset: 5 });
    expect(state.templateQuery.where.status).toBe('published');
  });
});

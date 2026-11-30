/**
 * 批次发送人姓名补齐回归
 *
 * 判据：真实加载 DAO，用可控的 User 模型桩验证：
 *   · 列表/详情都补 createdByName；
 *   · 一次批量查询，不逐条 findByPk；
 *   · 用户不存在或 createdBy 为空时安全降级。
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  users: [],
  rows: [],
  userQueryCount: 0
};

jest.unstable_mockModule('../../../framework/persistence/db/index.js', () => ({
  getModel: name => {
    if (name === 'User') {
      return {
        findAll: async ({ where }) => {
          state.userQueryCount += 1;
          const ids = (where?.id || []).map(Number);
          return state.users.filter(user => ids.includes(Number(user.id)));
        }
      };
    }
    if (name === 'NoticeSendBatch') {
      return {
        findByPk: async id => state.rows.find(row => Number(row.id) === Number(id)) || null,
        findAndCountAll: async () => ({ rows: state.rows, count: state.rows.length })
      };
    }
    return null;
  }
}));

const { default: sendGovernanceDao } = await import('../../../app/notice/dao/send-governance.dao.js');

function addBatch(id, createdBy) {
  return {
    id,
    eventCode: 'admin.announcement',
    status: 'sent',
    source: 'draft',
    createdBy,
    config: '{}',
    total: 1,
    sent: 1,
    failed: 0,
    skipped: 0,
    startedAt: null,
    finishedAt: null,
    createdAt: new Date('2026-11-30T10:00:00Z')
  };
}

beforeEach(() => {
  state.users = [
    { id: 7, username: '张三' },
    { id: 8, username: '李四' }
  ];
  state.rows = [addBatch(1, 7), addBatch(2, 8), addBatch(3, 999), addBatch(4, null)];
  state.userQueryCount = 0;
});

describe('sendGovernanceDao 发送人姓名', () => {
  it('findBatch 补出创建人用户名', async () => {
    const batch = await sendGovernanceDao.findBatch(1);
    expect(batch.createdBy).toBe(7);
    expect(batch.createdByName).toBe('张三');
  });

  it('pageBatches 一次查询批量补齐，查不到的留空串', async () => {
    const { rows, total } = await sendGovernanceDao.pageBatches({});
    expect(total).toBe(4);
    expect(rows.map(row => row.createdByName)).toEqual(['张三', '李四', '', '']);
    expect(state.userQueryCount).toBe(1);
  });

  it('全部没有 createdBy 时不查用户表', async () => {
    state.rows = [addBatch(1, null), addBatch(2, null)];
    const { rows } = await sendGovernanceDao.pageBatches({});
    expect(rows.every(row => row.createdByName === '')).toBe(true);
    expect(state.userQueryCount).toBe(0);
  });
});

/**
 * 发送页接收人筛选：部门 / 角色条件是否真的下推到查询
 *
 * 这里只替换 db/index.getModel 为记录查询参数的假模型，**被测 DAO 自己拼 where/include**。
 * 断言的是"条件有没有进查询"，不是测试里另写一份筛选结果 —— 后者属于手写常量自证。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { Op } from 'sequelize';
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = { calls: [], rows: [] };

const fakeUser = {
  async findAndCountAll(options) {
    state.calls.push(options);
    return { rows: state.rows.map(row => ({ ...row, get: () => row })), count: state.rows.length };
  }
};

jest.unstable_mockModule('../../../framework/persistence/db/index.js', () => ({
  getModel: name => (name === 'User' ? fakeUser : {})
}));

const { default: noticeCenterDao } = await import('../../../app/notice/dao/notice-center.dao.js');

beforeEach(() => {
  state.calls.length = 0;
  state.rows = [{ id: 1, username: 'alice', email: 'alice@example.com' }];
});

describe('候选接收人筛选', () => {
  it('部门条件写进 user 表的 dept_id，而不是前端自己过滤', async () => {
    await noticeCenterDao.listRecipientCandidates({ deptId: 12 });
    expect(state.calls[0].where.dept_id).toBe(12);
    expect(state.calls[0].include).toHaveLength(0);
  });

  it('角色条件走活跃授权连接表的 INNER JOIN，并开启 distinct 防重复计数', async () => {
    await noticeCenterDao.listRecipientCandidates({ roleId: 7 });
    const [include] = state.calls[0].include;
    expect(include.as).toBe('userRoles');
    expect(include.required).toBe(true);
    expect(include.where.role_id).toBe(7);
    expect(state.calls[0].distinct).toBe(true);
  });

  it('部门 + 角色 + 关键词可以同时生效，非法 id 不产生条件', async () => {
    await noticeCenterDao.listRecipientCandidates({ keyword: 'ali', deptId: 3, roleId: 9, pageNum: 2 });
    const { where, include } = state.calls[0];
    expect(where.status).toBe(1);
    expect(where.dept_id).toBe(3);
    expect(where[Op.or]).toBeDefined();
    expect(include[0].where.role_id).toBe(9);
    expect(state.calls[0].offset).toBe(20);

    state.calls.length = 0;
    await noticeCenterDao.listRecipientCandidates({ deptId: 0, roleId: -1 });
    expect(state.calls[0].where.dept_id).toBeUndefined();
    expect(state.calls[0].include).toHaveLength(0);
  });
});

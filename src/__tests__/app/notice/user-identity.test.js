/**
 * 通知 API 用户身份脱敏回归
 *
 * 判据：真实加载 toPublicUserIds，用可控 User 模型桩验证：
 *   · 数字主键一律从出参删除，只留 uid + 姓名；
 *   · 嵌套审批对象（batch.createdBy）同样脱敏；
 *   · config / payload 里的业务 userId 不动；
 *   · 查不到用户 / 空主键时安全降级，绝不把内部 id 漏出去。
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  users: [],
  queryCount: 0
};

jest.unstable_mockModule('../../../framework/persistence/db/index.js', () => ({
  getModel: name => {
    if (name === 'User') {
      return {
        findAll: async ({ where }) => {
          state.queryCount += 1;
          const ids = (where?.id || []).map(Number);
          return state.users.filter(user => ids.includes(Number(user.id)));
        }
      };
    }
    return null;
  }
}));

const { toPublicUserIds } = await import('../../../app/notice/dao/user-identity.dao.js');

beforeEach(() => {
  state.users = [
    { id: 7, uid: 'uid-zhangsan', username: '张三', email: 'zhangsan@example.com' },
    { id: 8, uid: 'uid-lisi', username: '李四', email: 'lisi@example.com' },
    { id: 9, uid: 'uid-wangwu', username: '王五', email: 'wangwu@example.com' }
  ];
  state.queryCount = 0;
});

describe('toPublicUserIds 出参脱敏', () => {
  it('把批次操作人换成 uid + 姓名，删除数字主键', async () => {
    const data = { batch: { id: 1, createdBy: 7, createdByName: '' } };
    await toPublicUserIds(data);
    expect(data.batch.createdBy).toBeUndefined();
    expect(data.batch.createdByUid).toBe('uid-zhangsan');
    expect(data.batch.createdByName).toBe('张三');
  });

  it('审批单的提交者/审批者分别映射', async () => {
    const data = { rows: [{ id: 2, requestedBy: 7, reviewedBy: 8, batchId: 3 }] };
    await toPublicUserIds(data);
    expect(data.rows[0].requestedBy).toBeUndefined();
    expect(data.rows[0].requestedByUid).toBe('uid-zhangsan');
    expect(data.rows[0].requestedByName).toBe('张三');
    expect(data.rows[0].reviewedBy).toBeUndefined();
    expect(data.rows[0].reviewedByUid).toBe('uid-lisi');
    expect(data.rows[0].reviewedByName).toBe('李四');
  });

  it('投递日志 sender、模板 editor 分别映射成 uid + 姓名', async () => {
    const data = {
      rows: [
        { id: 5, sender: 7 },
        { id: 6, editor: 8, sender: 404 }
      ]
    };
    await toPublicUserIds(data);
    expect(data.rows[0].sender).toBeUndefined();
    expect(data.rows[0].senderUid).toBe('uid-zhangsan');
    expect(data.rows[0].senderName).toBe('张三');
    expect(data.rows[0].senderEmail).toBe('zhangsan@example.com');
    expect(data.rows[1].editor).toBeUndefined();
    expect(data.rows[1].editorUid).toBe('uid-lisi');
    expect(data.rows[1].editorName).toBe('李四');
    expect(data.rows[1].editorEmail).toBe('lisi@example.com');
    // sender 查不到用户时不回退成数字 id，邮箱也留空
    expect(data.rows[1].senderUid).toBeNull();
    expect(data.rows[1].senderName).toBe('');
    expect(data.rows[1].senderEmail).toBe('');
  });

  it('嵌套的 batch.createdBy 也脱敏，一次批量查询', async () => {
    const data = {
      rows: [
        { id: 1, batch: { createdBy: 7 } },
        { id: 2, batch: { createdBy: 8 } }
      ]
    };
    await toPublicUserIds(data);
    expect(data.rows[0].batch.createdByUid).toBe('uid-zhangsan');
    expect(data.rows[1].batch.createdByUid).toBe('uid-lisi');
    expect(state.queryCount).toBe(1);
  });

  it('投递日志 userId 转 userUid，已有 username 时保留', async () => {
    const data = { rows: [{ id: 5, userId: 9, username: '王五', target: '王五' }] };
    await toPublicUserIds(data);
    expect(data.rows[0].userId).toBeUndefined();
    expect(data.rows[0].userUid).toBe('uid-wangwu');
    expect(data.rows[0].username).toBe('王五');
  });

  it('config / payload 里的业务变量不动', async () => {
    const data = {
      batch: {
        id: 1,
        createdBy: 7,
        config: { payload: { userId: 9, operator: 'x' } }
      }
    };
    await toPublicUserIds(data);
    expect(data.batch.config.payload.userId).toBe(9);
    expect(data.batch.createdByUid).toBe('uid-zhangsan');
  });

  it('查不到用户时只留空 uid/姓名，不回退成数字 id', async () => {
    const data = { batch: { id: 1, createdBy: 404 } };
    await toPublicUserIds(data);
    expect(data.batch.createdBy).toBeUndefined();
    expect(data.batch.createdByUid).toBeNull();
    expect(data.batch.createdByName).toBe('');
  });

  it('空主键也统一输出 uid/name，且不查库', async () => {
    const data = { batch: { id: 1, createdBy: null, reviewedBy: 0 } };
    await toPublicUserIds(data);
    expect(data.batch.createdBy).toBeUndefined();
    expect(data.batch.createdByUid).toBeNull();
    expect(data.batch.reviewedByUid).toBeNull();
    expect(state.queryCount).toBe(0);
  });

  it('没有主键字段时原样返回，不查库', async () => {
    const data = { rows: [{ id: 1, status: 'sent' }] };
    const result = await toPublicUserIds(data);
    expect(result).toBe(data);
    expect(state.queryCount).toBe(0);
  });
});

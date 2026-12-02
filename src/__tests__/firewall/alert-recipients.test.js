/**
 * 告警收件人多源解析测试
 *
 * 真实缺陷背景：告警邮箱此前只能是单个固定地址，无法按「某用户 / 某角色 /
 * 某权限的所有人 / 某部门」绑定。本测试直接加载真身解析模块，只把 DB 模型
 * 换成可控假数据，断言各类型都能解析出当前有效的邮箱，且过期授权/冻结账号被排除。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect, jest, beforeEach } from '@jest/globals';
import { Op } from 'sequelize';

const USERS = [
  { id: 1, email: 'a@example.com', status: 1, dept_id: 2 },
  { id: 2, email: 'b@example.com', status: 1, dept_id: 3 },
  { id: 3, email: 'C@Example.com', status: 1, dept_id: 1 },
  { id: 4, email: 'frozen@example.com', status: 0, dept_id: 2 }
];

const USER_ROLES = [
  { user_id: 1, role_id: 5, expire_at: null, delete_version: 0 },
  { user_id: 2, role_id: 5, expire_at: new Date(Date.now() - 10_000), delete_version: 0 },
  { user_id: 3, role_id: 6, expire_at: null, delete_version: 0 }
];

const DEPTS = [
  { id: 1, ancestors: '0', name: '总部' },
  { id: 2, ancestors: '0,1', name: '研发部' }
];

const models = {
  User: {
    findAll: jest.fn(async ({ where = {} } = {}) => {
      let rows = USERS.filter(u => u.status === (where.status ?? 1));
      if (where.id) {
        const ids = where.id[Op.in] || [];
        rows = rows.filter(u => ids.includes(u.id));
      }
      if (where.dept_id) {
        const ids = where.dept_id[Op.in] || [];
        rows = rows.filter(u => ids.includes(u.dept_id));
      }
      return rows.map(({ email }) => ({ email }));
    })
  },
  UserRole: {
    findAll: jest.fn(async ({ where = {} } = {}) => {
      let rows = USER_ROLES.filter(r => r.delete_version === 0);
      if (where.role_id) {
        const ids = where.role_id[Op.in] || [];
        rows = rows.filter(r => ids.includes(r.role_id));
      }
      return rows;
    })
  },
  Role: {
    findAll: jest.fn(async () => [
      { id: 5, policy: { allows: ['admin:firewall:*'] } },
      { id: 6, policy: { Statement: [{ Effect: 'Allow', Action: ['user:read'] }] } }
    ])
  },
  InlinePolicy: {
    findAll: jest.fn(async () => [{ user_id: 3, policy: { allows: ['admin:firewall:read'] } }])
  },
  SysDept: {
    findByPk: jest.fn(async id => DEPTS.find(d => d.id === Number(id)) || null)
  }
};

jest.unstable_mockModule('../../framework/persistence/db/index.js', () => ({
  getModel: jest.fn(name => models[name])
}));

const { parseRecipientEntries, resolveAlertEmails } =
  await import('../../framework/ingress/firewall/engine/alert-recipients.js');

beforeEach(() => {
  for (const model of Object.values(models)) {
    for (const fn of Object.values(model)) fn.mockClear();
  }
});

describe('收件人描述解析', () => {
  test('按第一个冒号切分，权限码本身含冒号不被截断', () => {
    expect(parseRecipientEntries(['user:123', 'permission:admin:firewall:read', 'all'])).toEqual([
      { type: 'user', value: '123' },
      { type: 'permission', value: 'admin:firewall:read' },
      { type: 'all', value: '' }
    ]);
  });

  test('裸字符串按邮箱处理，空项跳过', () => {
    expect(parseRecipientEntries([' ops@example.com ', '', 'role:', 'unknown:'])).toEqual([
      { type: 'email', value: 'ops@example.com' }
    ]);
  });
});

describe('收件人邮箱解析', () => {
  test('email 类型：去重、小写化、过滤非法地址', async () => {
    const emails = await resolveAlertEmails([
      { type: 'email', value: 'OPS@example.com' },
      { type: 'email', value: 'ops@example.com' },
      { type: 'email', value: 'not-an-email' }
    ]);
    expect(emails).toEqual(['ops@example.com']);
  });

  test('user 类型：冻结账号不发', async () => {
    expect(await resolveAlertEmails([{ type: 'user', value: '1' }])).toEqual(['a@example.com']);
    expect(await resolveAlertEmails([{ type: 'user', value: '4' }])).toEqual([]);
  });

  test('role 类型：排除已过期授权', async () => {
    const emails = await resolveAlertEmails([{ type: 'role', value: '5' }]);
    expect(emails).toEqual(['a@example.com']); // 用户 2 的角色已过期
  });

  test('permission 类型：命中角色的通配权限 + 个人内联策略', async () => {
    const emails = await resolveAlertEmails([{ type: 'permission', value: 'admin:firewall:read' }]);
    expect(emails).toEqual(['a@example.com', 'c@example.com']);
  });

  test('dept 类型：包含本部门及下级部门', async () => {
    const emails = await resolveAlertEmails([{ type: 'dept', value: '2' }]);
    expect(emails).toEqual(['a@example.com', 'c@example.com']); // ancestors=0,1 + 自身 2
  });

  test('all 类型：仅正常状态用户', async () => {
    const emails = await resolveAlertEmails([{ type: 'all', value: '' }]);
    expect(emails).toEqual(['a@example.com', 'b@example.com', 'c@example.com']);
  });

  test('未知类型只跳过，不影响其它收件人', async () => {
    const emails = await resolveAlertEmails([
      { type: 'nonsense', value: 'x' },
      { type: 'user', value: '1' }
    ]);
    expect(emails).toEqual(['a@example.com']);
  });
});

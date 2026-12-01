/**
 * 投递层批量偏好查询：消除非必达事件全员发送的 N+1
 *
 * 真实加载 delivery.service.js，只把 DAO 换成计数桩，钉住三件事：
 *   1. normal 事件多收件人：偏好一次 IN 查询拿全，逐人查询为 0；
 *   2. critical/popup 事件整体绕过偏好，批量与逐人都不查；
 *   3. 老桩没有批量方法时仍逐人查，行为不变（兼容既有链路）。
 *
 * @author yijiu2025
 * @since 2026-12-01
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { registerEventDefinition } from '../../../app/notice/constants.js';

const state = {
  templates: new Map(),
  users: [],
  subscriptions: [],
  preferences: [],
  messages: [],
  logs: [],
  emails: [],
  useBatch: true,
  perUserCalls: 0,
  batchCalls: 0,
  batchUserIdsArg: null
};

jest.unstable_mockModule('../../../framework/support/log/index.js', () => ({
  default: { info() {}, warn() {}, error() {} }
}));

jest.unstable_mockModule('../../../framework/support/notice/services/email.js', () => ({
  default: {
    send: async (target, subject, body) => {
      state.emails.push({ target, subject, body });
      return true;
    }
  }
}));

// ensureLoaded 会全量重建动态事件（clearDynamicEventDefinitions），
// 这里钉成 no-op，让测试注册的 normal 事件留在注册表里。
jest.unstable_mockModule('../../../app/notice/services/event-registry.service.js', () => ({
  ensureLoaded: async () => {},
  listVisibleEvents: () => [],
  listAllDefinitions: () => [],
  isDisabled: () => false,
  validateDefinition: () => ({ ok: true }),
  saveDefinition: async () => {},
  removeDefinition: async () => {},
  restoreDefinition: async () => {},
  rowToDefinition: row => row,
  resetRegistryForTest: () => {}
}));

const batchImpl = async userIds => {
  state.batchCalls += 1;
  state.batchUserIdsArg = userIds;
  const map = new Map((userIds || []).map(id => [Number(id), []]));
  for (const row of state.preferences) {
    const key = Number(row.userId);
    if (!map.has(key)) map.set(key, []);
    // 模拟 Sequelize 实例：投递层会照旧 .get({ plain: true })
    map.get(key).push({ ...row, get: () => row });
  }
  return map;
};

jest.unstable_mockModule('../../../app/notice/dao/notice-center.dao.js', () => ({
  default: {
    findTemplate: async id => state.templates.get(Number(id)) || null,
    findTemplateByCode: async () => null,
    findEnabledTemplate: async () => null,
    findUserContacts: async () => state.users,
    listSubscriptions: async () => state.subscriptions,
    listPreferences: async () => {
      state.perUserCalls += 1;
      return state.preferences;
    },
    // 动态 getter：测试可切到「老桩只有 listPreferences」验证降级
    get listPreferencesByUsers() {
      return state.useBatch ? batchImpl : undefined;
    },
    listAllActiveUserIds: async () => state.users.map(user => user.id),
    createMessage: async row => {
      state.messages.push(row);
      return { id: state.messages.length };
    },
    createDeliveryLog: async row => {
      state.logs.push(row);
      return { id: state.logs.length };
    }
  }
}));

const { send } = await import('../../../app/notice/services/delivery.service.js');

// 自定义 normal 事件：内置事件全是 critical/popup（不走偏好），
// 只有管理员新建的普通事件才会触发偏好查询。
registerEventDefinition({
  code: 'custom.normal',
  label: '普通通知',
  description: '测试用普通事件',
  trigger: 'auto',
  category: '系统类',
  tier: 'normal',
  defaultChannels: ['inapp'],
  userConfigurable: true,
  personalChannelsAllowed: false,
  variables: []
});

beforeEach(() => {
  state.templates.clear();
  state.users = [];
  state.subscriptions = [];
  state.preferences = [];
  state.messages = [];
  state.logs = [];
  state.emails = [];
  state.useBatch = true;
  state.perUserCalls = 0;
  state.batchCalls = 0;
  state.batchUserIdsArg = null;
});

describe('send：批量偏好查询消除 N+1', () => {
  it('非必达事件 3 个收件人：偏好一次 IN 查询拿全，逐人查询为 0', async () => {
    state.users = [
      { id: 1, email: 'u1@example.com' },
      { id: 2, email: 'u2@example.com' },
      { id: 3, email: 'u3@example.com' }
    ];

    const summary = await send({ eventCode: 'custom.normal', userIds: [1, 2, 3] });

    expect(summary).toMatchObject({ total: 3, sent: 3, failed: 0 });
    expect(state.batchCalls).toBe(1);
    expect(state.perUserCalls).toBe(0);
    expect(state.batchUserIdsArg).toEqual([1, 2, 3]);
    // 三封站内消息各归各人，证明按 userId 分组没串号
    expect(state.messages.map(row => row.userId)).toEqual([1, 2, 3]);
  });

  it('必达事件：批量与逐人查询都不做（偏好整体绕过）', async () => {
    state.users = [
      { id: 1, email: 'u1@example.com' },
      { id: 2, email: 'u2@example.com' }
    ];

    const summary = await send({ eventCode: 'user.created', userIds: [1, 2] });

    expect(summary.sent).toBeGreaterThan(0);
    expect(state.batchCalls).toBe(0);
    expect(state.perUserCalls).toBe(0);
  });

  it('老桩降级：DAO 没有批量方法时仍逐人查，行为不变', async () => {
    state.useBatch = false; // 动态 getter 让 listPreferencesByUsers 消失
    state.users = [
      { id: 1, email: 'u1@example.com' },
      { id: 2, email: 'u2@example.com' },
      { id: 3, email: 'u3@example.com' }
    ];

    const summary = await send({ eventCode: 'custom.normal', userIds: [1, 2, 3] });

    expect(summary).toMatchObject({ total: 3, sent: 3 });
    expect(state.batchCalls).toBe(0);
    expect(state.perUserCalls).toBe(3);
  });
});

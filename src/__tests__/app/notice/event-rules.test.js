/**
 * 事件规则：锁定事件（仅邮件必达）与个人可配置事件的边界
 *
 * 钉住四件事：
 *   1. 四个自动事件改成邮件必达、个人不可配置，并带变量契约；
 *   2. buildUserMatrix 不给锁定事件生成格子，saveForUser 收到锁定事件明确报错；
 *   3. listForUser 用 lockedEvents 给页面一段只读说明；
 *   4. /events 与 /preferences 的事件序列化都带 userConfigurable / personalChannelsAllowed / variables。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { describe, it, expect, jest } from '@jest/globals';

jest.unstable_mockModule('../../../app/notice/dao/notice-center.dao.js', () => ({
  default: {
    listPreferences: async () => [],
    listSubscriptions: async () => [],
    listTemplates: async () => [],
    savePreferences: async rows => rows.length,
    saveSubscription: async () => ({ id: 1 }),
    removeSubscriptionById: async () => true
  }
}));

/** 捕获 API 路由定义，直接调 handler 验证序列化，不依赖真实 Fastify */
const routes = [];
jest.unstable_mockModule('../../../api/guard.js', () => ({
  registerGroupMetadata: () => {},
  registerSecureRoute: (_fastify, options) => routes.push(options)
}));

const { getEvent, getChannel, NOTICE_EVENTS } = await import('../../../app/notice/constants.js');
const preferenceService = await import('../../../app/notice/services/preference.service.js');
const registerEventRoutes = (await import('../../../api/notice/v1/events.js')).default;

const LOCKED = ['user.created', 'user.app_authorized', 'user.deactivated', 'security.login_failed'];

describe('事件常量', () => {
  it('四个自动事件是必达的锁定事件，且带变量契约', () => {
    for (const code of LOCKED) {
      const event = getEvent(code);
      expect(event.tier).toBe('critical');
      expect(event.defaultChannels).toEqual(['email', 'inapp']);
      expect(event.userConfigurable).toBe(false);
      expect(event.personalChannelsAllowed).toBe(false);
      expect(event.variables.length).toBeGreaterThan(0);
    }
    const created = getEvent('user.created');
    expect(created.description).toContain('注册欢迎邮件');
    expect(created.variables.map(item => item.key)).toEqual(['username', 'email', 'createdAt']);
    expect(created.variables[0]).toMatchObject({ label: '用户名', example: '张三' });
    expect(getEvent('user.deactivated').variables.map(item => item.key)).toEqual(['username', 'reason']);
    expect(getEvent('security.login_failed').variables.map(item => item.key)).toEqual(['username', 'ip', 'time']);
  });

  it('手动事件允许个人配置与个人渠道；飞书/Webhook 标记为可个人绑定', () => {
    for (const code of ['system.alert', 'admin.announcement']) {
      expect(getEvent(code)).toMatchObject({ userConfigurable: true, personalChannelsAllowed: true });
    }
    expect(getChannel('feishu')).toMatchObject({
      implemented: true,
      personalBinding: true,
      description: expect.stringContaining('需在通知偏好里绑定自己的地址')
    });
    expect(getChannel('webhook').personalBinding).toBe(true);
    expect(getChannel('email').personalBinding).toBeUndefined();
  });
});

describe('个人偏好服务的锁定语义', () => {
  it('buildUserMatrix 不生成锁定事件的格子，手动事件仍有格子', () => {
    const rows = preferenceService.buildUserMatrix();
    expect(rows.some(row => LOCKED.includes(row.eventCode))).toBe(false);
    expect(rows.some(row => row.eventCode === 'admin.announcement')).toBe(true);
  });

  it('saveForUser 收到锁定事件明确报错，不静默忽略', async () => {
    await expect(
      preferenceService.saveForUser(1, { items: [{ eventCode: 'user.created', channel: 'email', enabled: true }] })
    ).rejects.toThrow('事件 user.created 由系统统一发送，个人不可修改');
    // 混合提交里只要含锁定事件也整批拒绝，避免部分保存造成误解
    await expect(
      preferenceService.saveForUser(1, {
        items: [
          { eventCode: 'admin.announcement', channel: 'inapp', enabled: true },
          { eventCode: 'security.login_failed', channel: 'email', enabled: false }
        ]
      })
    ).rejects.toThrow('事件 security.login_failed 由系统统一发送，个人不可修改');
  });

  it('listForUser 返回 lockedEvents 说明与完整事件字段', async () => {
    const data = await preferenceService.listForUser(1);
    expect(data.lockedEvents.map(item => item.code)).toEqual(LOCKED);
    expect(data.lockedEvents[0]).toMatchObject({
      label: '用户创建',
      channelLabels: ['邮件', '站内'],
      reason: '仅邮件、站内必达，由系统统一发送，个人不可修改'
    });
    expect(data.events.find(item => item.code === 'admin.announcement')).toMatchObject({
      userConfigurable: true,
      personalChannelsAllowed: true,
      variables: []
    });
    expect(data.rows.some(row => row.eventCode === 'user.created')).toBe(false);
  });
});

describe('/events 序列化', () => {
  it('GET /events 的每个事件都带新字段', async () => {
    await registerEventRoutes({});
    const route = routes.find(item => item.method === 'GET' && item.url === '/events');
    expect(route).toBeDefined();

    let payload = null;
    await route.handler({}, { result: { success: (_message, data) => (payload = data) } });

    expect(payload.events).toHaveLength(NOTICE_EVENTS.length);
    expect(payload.templates).toEqual([]);
    for (const event of payload.events) {
      expect(event).toHaveProperty('userConfigurable');
      expect(event).toHaveProperty('personalChannelsAllowed');
      expect(Array.isArray(event.variables)).toBe(true);
      expect(Array.isArray(event.routes)).toBe(true);
    }
    expect(payload.events.find(item => item.code === 'user.deactivated').userConfigurable).toBe(false);
  });

  it('PUT /events：锁定事件也能保存飞书/Webhook 路由，不再按 defaultChannels 拦截', async () => {
    await registerEventRoutes({});
    const route = routes.find(item => item.method === 'PUT' && item.url === '/events/:code');
    expect(route).toBeDefined();

    let saved = null;
    await route.handler(
      {
        params: { code: 'user.created' },
        body: {
          routes: [
            {
              channel: ['email', 'feishu', 'webhook'],
              language: ['zh-CN'],
              enabled: true,
              autoExecute: true
            }
          ]
        }
      },
      {
        result: {
          success: (_message, data) => (saved = data),
          fail: message => {
            throw new Error(message);
          }
        }
      }
    );

    expect(saved).toBeTruthy();
    expect(saved.code).toBe('user.created');
  });
});

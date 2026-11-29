/**
 * DAO 层路由语言回落：先查目标语言的路由行，没命中再查 zh-CN
 *
 * 🔴 模板已从事件/渠道解耦：语言选择发生在 notice_event_subscriptions 路由行上，
 *    而不是模板行上。这条顺序只能在这里测 —— service 层看到的只是"DAO 给了模板"。
 *    顺序写反的症状是英文用户拿到中文模板，而且不报错。
 *
 * 同时钉住两条硬规则：auto_execute=false 的路由不发、未发布的模板不发。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  routes: [],
  templates: new Map(),
  calls: []
};

function routeRow(data) {
  const row = { ...data };
  row.get = () => row;
  return row;
}
function templateRow(data) {
  const row = { ...data };
  row.get = () => row;
  return row;
}

jest.unstable_mockModule('../../../framework/persistence/db/index.js', () => ({
  getModel: name => {
    if (name === 'notice.NoticeEventSubscription') {
      return {
        findAll: async ({ where, order }) => {
          state.calls.push({ order });
          return state.routes.filter(
            row =>
              row.eventCode === where.eventCode &&
              row.enabled === true &&
              row.autoExecute === true
          );
        }
      };
    }
    if (name === 'notice.NoticeTemplate') {
      return {
        findByPk: async id => state.templates.get(Number(id)) || null
      };
    }
    return {};
  }
}));

const dao = (await import('../../../app/notice/dao/notice-center.dao.js')).default;

beforeEach(() => {
  state.calls = [];
  state.routes = [
    routeRow({
      id: 1,
      eventCode: 'user.created',
      channel: 'email',
      templateId: 1,
      language: 'zh-CN',
      enabled: true,
      autoExecute: true,
      priority: 0
    }),
    routeRow({
      id: 2,
      eventCode: 'user.created',
      channel: 'email',
      templateId: 2,
      language: 'en-US',
      enabled: true,
      autoExecute: true,
      priority: 0
    })
  ];
  state.templates = new Map([
    [1, templateRow({ id: 1, name: '欢迎', language: 'zh-CN', body: '你好', status: 'published', enabled: true })],
    [2, templateRow({ id: 2, name: 'Welcome', language: 'en-US', body: 'Hello', status: 'published', enabled: true })]
  ]);
});

describe('路由语言回落（路由行决定语言，再按 template_id 取模板）', () => {
  it('目标语言路由命中 → 用它引用的模板', async () => {
    const found = await dao.findEnabledTemplate('user.created', 'email', 'en-US');
    expect(found.get({ plain: true }).body).toBe('Hello');
  });

  it('目标语言路由缺失 → 回落 zh-CN 路由', async () => {
    const found = await dao.findEnabledTemplate('user.created', 'email', 'fr-FR');
    expect(found.get({ plain: true }).body).toBe('你好');
  });

  it('只查一次订阅表，priority 高者优先', async () => {
    state.routes.unshift(
      routeRow({
        id: 3,
        eventCode: 'user.created',
        channel: 'email',
        templateId: 3,
        language: 'zh-CN',
        enabled: true,
        autoExecute: true,
        priority: 10
      })
    );
    state.templates.set(
      3,
      templateRow({ id: 3, name: '高优先级', language: 'zh-CN', body: '优先', status: 'published', enabled: true })
    );
    const found = await dao.findEnabledTemplate('user.created', 'email', 'zh-CN');
    expect(found.get({ plain: true }).body).toBe('优先');
    expect(state.calls).toHaveLength(1);
  });

  it('auto_execute=false 的路由不发', async () => {
    state.routes = state.routes.map(row => (row.language === 'zh-CN' ? routeRow({ ...row, autoExecute: false }) : row));
    // 只剩 en-US 路由：请求 zh-CN 时回落到任意可用路由（en-US）
    const found = await dao.findEnabledTemplate('user.created', 'email', 'zh-CN');
    expect(found.get({ plain: true }).body).toBe('Hello');
    // 全部关闭则没有模板
    state.routes = state.routes.map(row => routeRow({ ...row, autoExecute: false }));
    expect(await dao.findEnabledTemplate('user.created', 'email')).toBeNull();
  });

  it('路由引用的模板未发布 / 已停用时返回 null', async () => {
    state.templates.set(
      1,
      templateRow({ id: 1, name: '草稿', language: 'zh-CN', body: '你好', status: 'draft', enabled: true })
    );
    state.templates.set(
      2,
      templateRow({ id: 2, name: '停用', language: 'en-US', body: 'Hello', status: 'published', enabled: false })
    );
    expect(await dao.findEnabledTemplate('user.created', 'email', 'zh-CN')).toBeNull();
  });

  it('没有路由行时返回 null（内容由路由决定，不按码反查）', async () => {
    state.routes = [];
    expect(await dao.findEnabledTemplate('user.created', 'email')).toBeNull();
  });

  it('渠道 / 语言存 JSON 数组串时按"包含"匹配', async () => {
    state.routes = [
      routeRow({
        id: 4,
        eventCode: 'user.created',
        channel: '["inapp","email"]',
        templateId: 4,
        language: '["en-US","zh-CN"]',
        enabled: true,
        autoExecute: true,
        priority: 0
      })
    ];
    state.templates.set(
      4,
      templateRow({ id: 4, name: '多渠道', language: 'zh-CN', body: '中英双语', status: 'published', enabled: true })
    );
    const found = await dao.findEnabledTemplate('user.created', 'email', 'en-US');
    expect(found.get({ plain: true }).body).toBe('中英双语');
    // 没被这组渠道覆盖的渠道不能命中
    expect(await dao.findEnabledTemplate('user.created', 'sms', 'en-US')).toBeNull();
  });

  it('数组渠道命中但语言数组无目标语言 / zh-CN 时回落任意一种', async () => {
    state.routes = [
      routeRow({
        id: 5,
        eventCode: 'user.created',
        channel: '["email"]',
        templateId: 5,
        language: '["ja-JP"]',
        enabled: true,
        autoExecute: true,
        priority: 0
      })
    ];
    state.templates.set(
      5,
      templateRow({ id: 5, name: '日文', language: 'ja-JP', body: 'こんにちは', status: 'published', enabled: true })
    );
    const found = await dao.findEnabledTemplate('user.created', 'email', 'fr-FR');
    expect(found.get({ plain: true }).body).toBe('こんにちは');
  });
});

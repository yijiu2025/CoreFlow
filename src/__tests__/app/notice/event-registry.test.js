/**
 * 动态事件注册表：数据库定义 ↔ 同步 getEvent()
 *
 * 真实加载 event-registry.service.js 与 constants.js，只把 event-def DAO 换成内存桩。
 * 重点验证三件容易被改坏的事：
 *   1. 管理员新增的事件能被投递层同步 getEvent 看到（否则发送时报"未知事件"）；
 *   2. 删除内置事件只是从清单消失，业务触发仍按种子语义工作；
 *   3. 自定义 tier=popup 的事件确实拿到强制弹窗能力（不能只有内置白名单能用）。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = { rows: [], renameCalls: [] };

jest.unstable_mockModule('../../../app/notice/dao/event-def.dao.js', () => ({
  default: {
    listAll: async () => state.rows.map(row => ({ ...row })),
    findByCode: async code => state.rows.find(row => row.code === code) || null,
    upsert: async payload => {
      const existing = state.rows.find(row => row.code === payload.code);
      if (existing) Object.assign(existing, payload);
      else state.rows.push({ ...payload });
      return state.rows.find(row => row.code === payload.code);
    },
    renameCode: async (from, to) => {
      state.renameCalls.push([from, to]);
      const row = state.rows.find(item => item.code === from);
      if (!row) return false;
      if (state.rows.some(item => item.code === to)) throw new Error(`事件码已被占用: ${to}`);
      row.code = to;
      return true;
    },
    disable: async code => {
      const row = state.rows.find(item => item.code === code);
      if (!row) return false;
      row.enabled = false;
      return true;
    },
    enable: async code => {
      const row = state.rows.find(item => item.code === code);
      if (!row) return false;
      row.enabled = true;
      return true;
    }
  }
}));

const registry = await import('../../../app/notice/services/event-registry.service.js');
const constants = await import('../../../app/notice/constants.js');

/** 构造一条库里的定义 */
function row(code, overrides = {}) {
  return {
    code,
    label: code,
    description: '',
    trigger: 'auto',
    category: '系统类',
    tier: 'normal',
    defaultChannels: ['inapp'],
    userConfigurable: true,
    personalChannelsAllowed: false,
    variables: [],
    enabled: true,
    sortOrder: 0,
    ...overrides
  };
}

beforeEach(() => {
  state.rows = [];
  state.renameCalls = [];
  registry.resetRegistryForTest();
});

describe('动态事件注册表', () => {
  it('加载库里的自定义事件后，同步 getEvent 能拿到（投递层不炸）', async () => {
    state.rows = [
      row('user.banned', {
        label: '自动封禁通知',
        category: '用户个人类',
        tier: 'critical',
        defaultChannels: ['email'],
        userConfigurable: false
      })
    ];
    await registry.ensureLoaded({ force: true });

    expect(constants.getEvent('user.banned')).toMatchObject({
      label: '自动封禁通知',
      category: '用户个人类',
      tier: 'critical',
      defaultChannels: ['email'],
      userConfigurable: false
    });
    expect(registry.listVisibleEvents().some(event => event.code === 'user.banned')).toBe(true);
  });

  it('自定义 tier=popup 的事件也允许强制弹窗', async () => {
    state.rows = [row('ops.oncall', { trigger: 'manual', tier: 'popup' })];
    await registry.ensureLoaded({ force: true });

    expect(constants.isForcePopupEvent('ops.oncall')).toBe(true);
    expect(constants.isForcePopupEvent('never.exists')).toBe(false);
  });

  it('编辑内置事件只覆盖展示字段，不改业务触发码', async () => {
    state.rows = [row('user.created', { label: '账号开通提醒', description: '公司自定义措辞' })];
    await registry.ensureLoaded({ force: true });

    expect(constants.getEvent('user.created').label).toBe('账号开通提醒');
    expect(constants.getEvent('user.created').trigger).toBe('auto');
  });

  it('删除内置事件后清单里消失，但业务触发仍回落到种子定义', async () => {
    state.rows = [row('user.created', { label: '账号开通提醒', enabled: false })];
    await registry.ensureLoaded({ force: true });

    expect(registry.listVisibleEvents().some(event => event.code === 'user.created')).toBe(false);
    expect(constants.getEvent('user.created')?.label).toBe('用户创建');
    expect(constants.getEvent('user.created')?.defaultChannels).toEqual(['email', 'inapp']);
  });

  it('校验拒绝非法事件码、未知渠道、重复变量', () => {
    expect(() => registry.validateDefinition({ code: 'Bad Code', label: 'x' })).toThrow(/事件码格式/);
    expect(() => registry.validateDefinition({ code: 'a.b', label: 'x', defaultChannels: ['nope'] })).toThrow(
      /未知渠道/
    );
    expect(() =>
      registry.validateDefinition({
        code: 'a.b',
        label: 'x',
        variables: [
          { key: 'username', label: '用户名' },
          { key: 'username', label: '另一个' }
        ]
      })
    ).toThrow(/变量名重复/);
  });

  it('保存后即时生效；任意事件可改码并级联（内置事件前端二次确认）', async () => {
    const saved = await registry.saveDefinition({
      code: 'manual.custom',
      label: '自定义公告',
      trigger: 'manual',
      category: '管理员公告',
      tier: 'popup',
      defaultChannels: ['inapp'],
      variables: [{ key: 'username', label: '用户名', example: '张三' }]
    });

    expect(saved.code).toBe('manual.custom');
    expect(constants.getEvent('manual.custom')?.label).toBe('自定义公告');
    expect(constants.getEvent('manual.custom')?.variables[0].key).toBe('username');

    // 自定义事件改码：DAO 收到级联请求，新码即时生效，旧码从注册表消失
    const renamed = await registry.saveDefinition(
      { code: 'manual.renamed', label: '自定义公告（改名）', defaultChannels: ['inapp'] },
      'manual.custom'
    );
    expect(renamed.code).toBe('manual.renamed');
    expect(state.renameCalls).toEqual([['manual.custom', 'manual.renamed']]);
    expect(constants.getEvent('manual.custom')).toBeUndefined();
    expect(constants.getEvent('manual.renamed')?.label).toBe('自定义公告（改名）');

    // 内置事件码也允许改（风险确认在前端弹窗做），同样走级联
    const renamedBuiltin = await registry.saveDefinition(
      { code: 'user.changed', label: '改名后的内置事件', defaultChannels: ['email'] },
      'user.created'
    );
    expect(renamedBuiltin.code).toBe('user.changed');
    expect(state.renameCalls).toEqual([
      ['manual.custom', 'manual.renamed'],
      ['user.created', 'user.changed']
    ]);
  });

  it('删除自定义事件后 getEvent 不再返回它', async () => {
    await registry.saveDefinition({ code: 'temp.event', label: '临时事件', defaultChannels: ['inapp'] });
    expect(constants.getEvent('temp.event')).toBeTruthy();

    await registry.removeDefinition('temp.event');
    expect(constants.getEvent('temp.event')).toBeUndefined();
    expect(registry.listVisibleEvents().some(event => event.code === 'temp.event')).toBe(false);
  });
});

/**
 * 防火墙面板层配置读取测试
 *
 * 钉住 showTrajectory 断链修复的**后端半程**：默认值只在 app 层持有、读的是实时
 * 配置单例、且 `false` 不能被默认值吞掉。前端半程由 typecheck/build 与集成测试的
 * panel 接口返回契约覆盖。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, jest } from '@jest/globals';

/** 当前内存配置：每个用例直接改它，模拟 PATCH 后的实时单例 */
let currentSettings = {};

jest.unstable_mockModule('../../framework/ingress/firewall/interface/config-access.js', () => ({
  readSecuritySettings: () => currentSettings,
  registerSettingsReader: () => {},
  hasSettingsReader: () => true
}));

const { PANEL_DEFAULTS, readFirewallPanel } = await import('../../app/firewall/config/panel.js');
const { PANEL_SPEC } = await import('../../framework/ingress/firewall/config/schema.js');

describe('防火墙面板层配置', () => {
  it('默认值键与 PANEL_SPEC 一一对应（core 不持有面板默认值）', () => {
    expect(Object.keys(PANEL_DEFAULTS).sort()).toEqual(Object.keys(PANEL_SPEC).sort());
    expect(PANEL_DEFAULTS.showTrajectory).toBe(true);
  });

  it('配置里没有面板键时回落默认值', () => {
    currentSettings = { defense: { maxConn: 10 } };
    expect(readFirewallPanel()).toEqual({ activeIpApi: 'auto', showTrajectory: true });
  });

  it('显式保存的 false 必须保留（不能被 || 默认值覆盖）', () => {
    currentSettings = { showTrajectory: false, activeIpApi: 'ipinfo' };
    expect(readFirewallPanel()).toEqual({ activeIpApi: 'ipinfo', showTrajectory: false });
  });

  it('类型不符的值按默认值处理，不放行脏值', () => {
    currentSettings = { showTrajectory: 'false', activeIpApi: 42 };
    expect(readFirewallPanel()).toEqual({ activeIpApi: 'auto', showTrajectory: true });
  });

  it('配置读取器拿不到对象时也不炸', () => {
    currentSettings = null;
    expect(readFirewallPanel()).toEqual({ activeIpApi: 'auto', showTrajectory: true });
  });
});

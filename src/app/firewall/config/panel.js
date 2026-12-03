/**
 * 防火墙面板层展示配置（app 层所有）
 *
 * 为什么单独一层：
 *   framework 的 `DEFAULT_SECURITY_SETTINGS` 只含 defense（防护策略）。面板键
 *   `showTrajectory` / `activeIpApi` 由 app 层持有默认值；core 不认识它们，
 *   但 `config/persisted.js` 会按 `PANEL_SPEC` 清洗它们，并与 defense 一起
 *   落盘、跨实例共享 —— 所以默认值不能写进 core，也不能写死在前端。
 *
 * 🔴 布尔默认值必须按「类型匹配」取值，不能用 `||`：`false` 是用户显式保存的
 *    合法值，`showTrajectory: false || true` 会把关闭状态洗掉。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { readSecuritySettings } from '../../../framework/ingress/firewall/interface/config-access.js';

/** 面板展示层默认值（键与 PANEL_SPEC 一一对应） */
const PANEL_DEFAULTS = Object.freeze({
  activeIpApi: 'auto',
  showTrajectory: true
});

/**
 * 读取当前面板展示配置
 *
 * 只从持久化配置里挑面板键，缺值/类型不符时回落默认值。
 * 读的是 `readSecuritySettings()` 的实时单例，PATCH 后立即可见。
 *
 * @returns {{ activeIpApi: string, showTrajectory: boolean }}
 */
function readFirewallPanel() {
  const settings = readSecuritySettings() || {};
  const panel = {};
  for (const [key, fallback] of Object.entries(PANEL_DEFAULTS)) {
    const value = settings[key];
    panel[key] = typeof value === typeof fallback ? value : fallback;
  }
  return panel;
}

export { PANEL_DEFAULTS, readFirewallPanel };

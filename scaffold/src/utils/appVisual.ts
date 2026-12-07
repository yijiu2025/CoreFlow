/**
 * 应用图标 / 语义色的稳定映射
 *
 * 同一 appId 每次渲染必须拿到同一图标、同一颜色 —— 否则刷新一次颜色就跳，
 * 用户会以为换了个应用。已知应用固定表优先，其余按 appId 哈希落到候选池。
 * 纯函数、无随机源，可单测。
 *
 * 为什么抽到 utils：列表行与详情页页头都要画这个图标盒。各写一份的结局必然是
 * 漂移 —— 列表里 `firewall` 是红盾牌、进详情变成蓝网格，用户会以为点错了应用。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { Component } from 'vue';
import { AppWindow, Bell, Boxes, FolderOpen, KeyRound, LayoutGrid, Shield, Users } from 'lucide-vue-next';

/** 图标盒的四种语义色（都用配色令牌，换肤 / 换主色自动跟随） */
type AppTone = 'primary' | 'success' | 'warning' | 'danger';

const TONE_VAR: Record<AppTone, string> = {
  primary: 'var(--mauth-primary)',
  success: 'var(--mauth-success)',
  warning: 'var(--mauth-warning)',
  danger: 'var(--mauth-danger)'
};

/** 已知应用固定表：这些 id 是平台自己的，图标不该由哈希决定 */
const KNOWN_APP_VISUAL: Record<string, { icon: Component; tone: AppTone }> = {
  admin: { icon: LayoutGrid, tone: 'primary' },
  firewall: { icon: Shield, tone: 'danger' },
  notice: { icon: Bell, tone: 'warning' },
  notification: { icon: Bell, tone: 'warning' },
  user: { icon: Users, tone: 'success' },
  'user-center': { icon: Users, tone: 'success' },
  auth: { icon: KeyRound, tone: 'primary' },
  authz: { icon: KeyRound, tone: 'primary' }
};

const APP_ICONS: Component[] = [LayoutGrid, Shield, Bell, Users, KeyRound, FolderOpen, Boxes, AppWindow];
const APP_TONES: AppTone[] = ['primary', 'success', 'warning', 'danger'];

/**
 * 取某应用的图标与语义色令牌
 *
 * @param appId 应用标识
 * @returns 图标组件 + 可直接写进 `--app-tone` 的颜色值
 */
function appVisual(appId: string): { icon: Component; toneVar: string } {
  const known = KNOWN_APP_VISUAL[appId];
  let hash = 0;
  for (let i = 0; i < appId.length; i++) hash = (hash * 31 + appId.charCodeAt(i)) >>> 0;
  const tone = known?.tone ?? APP_TONES[hash % APP_TONES.length];
  return { icon: known?.icon ?? APP_ICONS[hash % APP_ICONS.length], toneVar: TONE_VAR[tone] };
}

export { appVisual };

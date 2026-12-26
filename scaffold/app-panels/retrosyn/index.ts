/**
 * RetroSyn 专有管理面板（可插拔）
 *
 * 本目录是 RetroSyn 管理界面的全部前端代码，与 scaffold 通用架构物理分离。
 * 通过 scaffold/src/app-panels/registry.ts 一行注册加载，构建进 scaffold 产物。
 *
 * @author yijiu2025
 * @since 2026-12-26
 */
import type { AppPanelDef } from '../types';
import { fetchRetrosynAccess } from './api';

export const retrosynPanel: AppPanelDef = {
  appId: 'retrosyn',
  label: 'RetroSyn 管理',
  permission: 'retrosyn:admin:read',
  checkAccess: async () => (await fetchRetrosynAccess()).allowed,
  component: () => import('./Console.vue')
};

export default retrosynPanel;

/**
 * 应用专有管理面板契约
 *
 * 每个应用的管理界面自成一个目录 `app-panels/<appId>/`，实现本接口并在
 * `scaffold/src/app-panels/registry.ts` 注册一行，即可由通用后台的应用详情入口加载。
 * 移除应用管理面板时只需删目录与那一行注册，不触碰 scaffold 通用代码。
 *
 * @author yijiu2025
 * @since 2026-12-26
 */
import type { Component } from 'vue';

export interface AppPanelDef {
  /** 归属应用标识（与 src/app/<appId>/config.js 一致） */
  appId: string;
  /** 应用详情入口卡片上的文案 */
  label: string;
  /** 独立管理权限码（不放进 admin:*） */
  permission: string;
  /**
   * 可选：按面板所属应用命名空间做的准入检查
   *
   * 用于角色归在业务应用分组、但页面由通用后台承载的场景：
   * `sid_admin` 会话只加载 admin 命名空间权限，需要由面板自己向后端确认
   * 用户在业务应用命名空间下是否拥有 `permission`。
   */
  checkAccess?: () => Promise<boolean>;
  /** 懒加载面板组件 */
  component: () => Promise<{ default: Component }>;
}

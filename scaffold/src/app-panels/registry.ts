/**
 * 应用专有管理面板注册表（通用后台唯一接入点）
 *
 * 新增 / 移除应用管理面板只改这里的导入与数组，不修改 router / AppDetail 等通用代码：
 *   · 面板目录：`app-panels/<appId>/`（与 scaffold 平级，物理分离）
 *   · 契约：`app-panels/types.ts` 的 AppPanelDef
 *
 * 路由在 `router/index.ts` 启动时按本表静态生成（不做运行期 addRoute），
 * 应用详情入口由 `AppDetail.vue` 按 appId 查表显示，权限码由面板自己声明。
 *
 * @author yijiu2025
 * @since 2026-12-26
 */
import type { AppPanelDef } from '@app-panels/types';
import { retrosynPanel } from '@app-panels/retrosyn';

const PANELS: AppPanelDef[] = [retrosynPanel];

export function listAppPanels(): AppPanelDef[] {
  return PANELS;
}

export function getAppPanel(appId: string): AppPanelDef | undefined {
  return PANELS.find(panel => panel.appId === appId);
}

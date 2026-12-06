/**
 * 应用管理页与弹窗共用的口径函数
 *
 * 为什么抽出来：`accessSummary()` / 计数 / 状态归一在清单页、详情弹窗、编辑弹窗
 * 都要用。各写一份的结局必然是漂移 —— 同一应用详情页写"不限"、编辑页写"无限制"，
 * 用户会以为两处说的是两回事。统一到一处，传 `t` 进来保持全页 i18n。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import type { AppOverview, AppStatus } from '@/api/system';

type Translator = (key: string) => string;

/**
 * 运行状态归一（兼容后端尚未返回 status 的过渡期）
 *
 * 历史数据没有 status 字段；那时清单里全是启用中的应用，缺省按 enabled 处理最安全
 * （不至于把一片正常应用误画成"未安装"）。
 */
export function appStatusOf(app: AppOverview): AppStatus {
  return app.status ?? 'enabled';
}

/**
 * 准入策略的一行摘要
 *
 * 不限制时显示"不限"而不是空白：空白在这张表里等于"没配"，语义不同。
 * 自助区准入是"准入条件的**放宽**"，跟在条件后面而不是替换它们 ——
 * 写成替换会让人以为原本的权限要求被取消了。
 */
export function accessSummary(app: AppOverview, t: Translator): string {
  if (!app.access) return t('不限');
  const parts = [...app.access.anyPermission, ...app.access.anyRole.map(role => `@${role}`)];
  if (app.access.selfService) parts.push(`+ ${t('登录即可进自助区')}`);
  return parts.length > 0 ? parts.join(' · ') : t('不限');
}

/** 授权数据的四项计数（缺字段时按 0，避免模板里 .toFixed 之类抛错） */
export function statsOf(app: AppOverview): { roles: number; menus: number; codes: number; clients: number } {
  const c = app.counts;
  return {
    roles: c?.roles ?? 0,
    menus: c?.menus ?? 0,
    codes: c?.permissionCodes ?? 0,
    clients: c?.oauthClients ?? 0
  };
}

/**
 * 授权数据四项指标，按「数值 + 标签」成对给出
 *
 * 清单卡与详情弹窗共用同一顺序、同一套文案。原来卡片上是 `1/2/35/0` 这样一串斜杠
 * 数字，再加一行图例才读得懂 —— 窄卡上眼睛要把四个数字拆开、再回头对一遍图例；
 * 成对渲染后每个数字自带标签，扫读成本低得多，也让 0 值不会被误当成"没加载出来"。
 */
export interface AppMetric {
  key: 'roles' | 'menus' | 'codes' | 'clients';
  label: string;
  value: number;
}

export function metricsOf(app: AppOverview, t: Translator): AppMetric[] {
  const s = statsOf(app);
  return [
    { key: 'roles', label: t('角色'), value: s.roles },
    { key: 'menus', label: t('菜单'), value: s.menus },
    { key: 'codes', label: t('权限码'), value: s.codes },
    { key: 'clients', label: t('客户端'), value: s.clients }
  ];
}

/** 接口开关规模（兼容旧数据） */
export function apisOf(app: AppOverview): { total: number; disabled: number } {
  return { total: app.apis?.total ?? 0, disabled: app.apis?.disabled ?? 0 };
}

/** 能否对该应用执行某动作（后端未给 actions 时按内置项保守处理） */
export function canAct(app: AppOverview, op: keyof NonNullable<AppOverview['actions']>): boolean {
  if (app.actions) return app.actions[op] !== false;
  // 后端尚未下发 actions：内置项锁死危险操作，其余按可操作处理（服务端仍会再判一次）
  if (app.builtin && (op === 'disable' || op === 'uninstall')) return false;
  return true;
}

/**
 * 动作被禁的原因（按钮置灰时旁注 / title，绝不隐藏按钮）
 *
 * @returns 说明文本；空串表示不是被前端锁死（可能是后端判定，走后端文案）
 */
export function lockReason(app: AppOverview, op: keyof NonNullable<AppOverview['actions']>, t: Translator): string {
  if (app.builtin && (op === 'disable' || op === 'uninstall')) return t('平台内置应用不可停用 / 卸载');
  if (app.actions && app.actions[op] === false) {
    return t('当前账号无权执行此操作');
  }
  return '';
}

/**
 * 应用管理：写操作统一入口
 *
 * 详情弹窗的「禁用」与编辑弹窗的状态分段控件**共用同一个 setStatus** ——
 * 两条入口各写一份确认 / 错误映射，迟早出现"详情页禁用有二次确认、编辑页没有"这种漂移。
 * 抽屉、清单页、弹窗拿到的是同一套后果文案、错误码口径与 toast 节奏。
 *
 * 所有函数都返回 `ActionResult` 而不是抛错：调用方要就地显示错误 + 回滚控件，
 * 抛错会把"用户点了取消"也当成失败，导致控件旁挂着一条莫名的红字。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import { useI18n } from 'vue-i18n';
import { ApiError } from '@/api/http';
import {
  installApp,
  patchApp,
  restartApps,
  setAppStatus,
  uninstallApp,
  type AppCandidate,
  type AppOverview
} from '@/api/system';
import { useConfirmStore } from '@/stores/confirm';
import { useToastStore } from '@/stores/toast';

export interface ActionResult {
  ok: boolean;
  /** 用户在确认框点了取消：不算失败，调用方不要弹错误、也不要当作"已成功" */
  cancelled?: boolean;
  /** 变更是否已落库但待重启生效 */
  pendingRestart?: boolean;
  /** 失败原因（用户可读） */
  message?: string;
}

export function useAppActions() {
  const { t: t } = useI18n();
  const confirm = useConfirmStore();
  const toast = useToastStore();

  /**
   * 错误 → 用户可读文案
   *
   * 409 单独说"请刷新后重试"：版本冲突是**并发编辑**，不是用户填错，
   * 让他改表单是无用功 —— 唯一出路是刷新拿到最新值再改。
   */
  function messageOf(err: unknown): string {
    if (err instanceof ApiError) {
      const raw = err.message || '';
      /*
       * 二次验证也是 409，但语义与版本冲突完全相反：
       * 版本冲突要"刷新后重试"，二次验证要"去完成验证"。后端在 message 里带
       * "该操作需要二次验证"，必须先于通用 409 分支判掉，否则用户会被误导去刷新。
       */
      if (/stepup_required|二次验证/i.test(raw)) return raw || t('该操作需要二次验证');
      if (err.status === 409 || err.code === 409 || /VERSION_CONFLICT/i.test(raw)) {
        return t('状态已被他人更新，请刷新后重试');
      }
      if (/APP_IN_USE/i.test(raw)) return t('应用正在被使用，暂时无法停用');
      if (/BUILTIN_PROTECTED/i.test(raw)) return t('平台内置应用不可停用 / 卸载');
      if (/APP_DISABLED/i.test(raw)) return t('应用已禁用，操作未执行');
      return raw || t('操作失败，请重试');
    }
    return err instanceof Error && err.message ? err.message : t('操作失败，请重试');
  }

  /** 禁用后果说明（要点式，不是"确定吗"） */
  function disableConsequence(app: AppOverview): string {
    return [
      `${t('停用后，')}app/${app.appId}${t(' 与 ')}api/${app.appId}${t(' 不再加载进内存，接口不可访问')}`,
      t('数据表与授权数据保留；重启后生效；可随时恢复'),
      t('平台内置与当前应用不可停用')
    ].join('\n');
  }

  /** 卸载后果说明（dataPolicy:'retained' 的前端口径） */
  function uninstallConsequence(app: AppOverview): string {
    return [
      t('从运行时注册表移除'),
      t('数据表与授权数据保留（不回滚 migrations）'),
      t('源码保留，可重装恢复'),
      t('重启后生效')
    ].join('\n');
  }

  /**
   * 启用 / 禁用（记录态）
   *
   * 只有"禁用"要二次确认：启用是把应用恢复回来，没有不可逆后果；
   * 禁用会让接口立刻不可访问（重启后），所以要拦一下。
   */
  async function setStatus(app: AppOverview, status: 'enabled' | 'disabled'): Promise<ActionResult> {
    if (status === 'disabled') {
      const ok = await confirm.ask({
        title: t('停用应用') + ' · ' + app.name,
        message: disableConsequence(app),
        confirmText: t('停用'),
        danger: true
      });
      if (!ok) return { ok: false, cancelled: true };
    }
    try {
      const res = await setAppStatus(app.appId, { status });
      toast.push(
        res.pendingRestart ? t('已记录，重启服务后生效') : t('状态已更新'),
        'ok'
      );
      return { ok: true, pendingRestart: res.pendingRestart };
    } catch (err) {
      return { ok: false, message: messageOf(err) };
    }
  }

  /**
   * 卸载（必须手打 appId + 二次确认）
   *
   * 🔴 用全局 ConfirmHost 的 requireText，不自建弹窗：自建的那套必然和全局
   *    在 z-index / 焦点陷阱 / danger 不聚焦确认键上分叉。
   */
  async function uninstall(app: AppOverview): Promise<ActionResult> {
    const ok = await confirm.ask({
      title: t('卸载应用') + ' · ' + app.name,
      message: uninstallConsequence(app),
      confirmText: t('卸载'),
      danger: true,
      requireText: app.appId,
      requireTextHint: t('请输入应用标识以确认卸载')
    });
    if (!ok) return { ok: false, cancelled: true };
    try {
      const res = await uninstallApp(app.appId, { confirmAppId: app.appId });
      // dataPolicy:'retained' 是后端承诺；文案已在确认框里写明，这里只报到场
      toast.push(
        t('已记录卸载，源码与数据保留') + (res.pendingRestart ? t('，重启后生效') : ''),
        'ok'
      );
      return { ok: true, pendingRestart: res.pendingRestart };
    } catch (err) {
      return { ok: false, message: messageOf(err) };
    }
  }

  /** 安装（非空操作，无不可逆后果，不弹确认框） */
  async function install(candidate: AppCandidate): Promise<ActionResult> {
    try {
      const res = await installApp(candidate.appId);
      toast.push(
        t('已记录安装') + (res.pendingRestart ? t('，重启后生效') : ''),
        'ok'
      );
      return { ok: true, pendingRestart: res.pendingRestart };
    } catch (err) {
      return { ok: false, message: messageOf(err) };
    }
  }

  /** 编辑 name / description（v1 只开放这两个字段） */
  async function patchMeta(
    app: AppOverview,
    patch: { name?: string; description?: string }
  ): Promise<ActionResult> {
    try {
      const res = await patchApp(app.appId, { patch });
      toast.push(t('已保存') + (res.pendingRestart ? t('，重启后生效') : ''), 'ok');
      return { ok: true, pendingRestart: res.pendingRestart };
    } catch (err) {
      return { ok: false, message: messageOf(err) };
    }
  }

  /**
   * 手动重启（可选端点）
   *
   * 端点不存在时返回特殊失败码，调用方据此把"立即重启"按钮换成"请联系运维"。
   * 绝不渲染点了没反应的按钮。
   */
  async function restart(): Promise<ActionResult & { unsupported?: boolean }> {
    try {
      await restartApps();
      // 端点只落"请求标记"，真正重启由运维 / supervisor 完成 —— 文案不能说成"已重启"
      toast.push(t('重启请求已提交，请等待运维完成重启'), 'ok');
      return { ok: true };
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.code === 404)) {
        return { ok: false, unsupported: true, message: t('后端未开放一键重启，请联系运维') };
      }
      return { ok: false, message: messageOf(err) };
    }
  }

  return { setStatus, uninstall, install, patchMeta, restart, messageOf };
}

/** 供页面判断"待重启"计数（记录态有变但还没重启） */
export function pendingCountOf(apps: AppOverview[]): number {
  return apps.filter(app => app.pendingRestart).length;
}

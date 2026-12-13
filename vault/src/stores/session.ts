/**
 * 会话 store（"这是谁的库"）
 *
 * 登录态由本应用自己的 cookie（`sid_vault`）承担，前端不存 token。这里取账号
 * 只是为了顶栏有个称呼，以及登录成功后确认「换回来的确实是某个人」。
 *
 * === 会话状态机（本轮重构的核心）===
 * 服务端 cookie 是唯一事实源，本 store 是前端唯一状态机：
 *   unknown        未探活（启动瞬间）
 *   anonymous      确认无会话（boot 失败 / 401 / 登出）
 *   authenticating 正在 SSO 绑定（此时任何 401 都不许跳登录页）
 *   ready          探活成功，账号已就绪
 *
 * [!] `boot()` 只在启动时调用一次（bootstrap 里 await），把"未登录"从
 *     「靠业务请求吃 401 发现」提前到「挂载前主动确认」。401 因此退化为
 *     **运行中会话过期**的兜底，而不是首访的必经之路。
 *
 * [!] `load()` 现在只做刷新，不再兼做探活/跳转；`force = true` 会无视缓存重取
 *     （换账号登录后必须重取，否则顶栏还是上一个人的名字）。
 *
 * [!] `establishSession()` 是登录链路的唯一收口：bind → 拉账号 → ready。
 *     SSO composable 只上抛 token，不碰 store、不跳页面。
 *
 * [!] `logout()` 必须打 `/api/auth/v1/logout`（销毁服务端会话），**不是** `clear-cookie`。
 *     只清 cookie 的话，刷新页面 `sid_vault` 还在、会话还在，人又"回来"了。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { setSessionReadyProvider } from '@/api/http';
import { bindSession, fetchMe, logout as logoutApi, type CurrentUser } from '@/api/session';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:session');

export type SessionStatus = 'unknown' | 'anonymous' | 'authenticating' | 'ready';

export const useSessionStore = defineStore('session', () => {
  const me = ref<CurrentUser | null>(null);
  const loading = ref(false);
  /** 会话状态机（见文件头） */
  const status = ref<SessionStatus>('unknown');

  /** 是否已确认登录（401 兜底跳转的唯一开关） */
  const isReady = computed(() => status.value === 'ready');
  /** 是否确认无会话（路由守卫据此决定是否去登录页） */
  const isAnonymous = computed(() => status.value === 'anonymous');

  // 让 http 拦截器读取"是否 ready"：避免 http → store 的循环依赖，
  // 拦截器运行时状态一定已注入（bootstrap 里 createPinia 之后 boot）。
  setSessionReadyProvider(() => status.value === 'ready');

  /** 顶栏称呼：昵称 > 账号名 > 兜底 */
  const displayName = computed(() => me.value?.profile?.nickname || me.value?.username || '我的库');

  /** 头像（可空） */
  const avatar = computed(() => me.value?.profile?.avatar || me.value?.avatar || '');

  /** 称呼首字（无头像时画一个字母圆牌，避免顶栏出现空方块） */
  const initial = computed(() => (displayName.value || '藏').trim().slice(0, 1).toUpperCase());

  /** 账号名（登录用）—— 与 `displayName`（昵称）不是一回事，别混用 */
  const accountName = computed(() => me.value?.username || '');

  /** 邮箱（个人信息浮层展示，可空） */
  const email = computed(() => me.value?.email || '');

  /** 会员等级名（**本应用**角色里 rank 最高的那个）；没有则空串 */
  const memberLevelName = computed(() => me.value?.memberLevel?.name?.trim() || '');

  /**
   * 会员等级档位数字（顶栏账号卡上的 `Lv.N`）
   *
   * `0` 表示没有等级 —— 版式据此决定要不要画那个琥珀徽章，
   * 不画「Lv.0」（那是把"没数据"当成了信息）。
   */
  const memberLevelRank = computed(() => Number(me.value?.memberLevel?.rankLevel) || 0);

  /** 其余本应用角色名（等级之外的附加身份），已去掉等级本身 */
  const otherRoleNames = computed(() => {
    const levelName = memberLevelName.value;
    return (me.value?.appRoles ?? []).map(role => role.name).filter(name => Boolean(name) && name !== levelName);
  });

  /** 本会话归属应用（正常为 `vault`） */
  const appId = computed(() => me.value?.appId || 'vault');

  /** 是否拥有模板管理写权限（服务端 /me 返回，真权限校验在后端服务层） */
  const canManageTemplates = computed(() => Boolean(me.value?.canManageTemplates));

  /** 同时在飞的请求只发一条，后到者共享同一个 Promise（避免 boot/load 各发一条） */
  let inflight: Promise<boolean> | null = null;

  /**
   * 真正发 `/me` 的内部实现（不含状态迁移）
   *
   * @param force 是否忽略缓存重取
   * @returns 是否拿到了账号
   */
  function fetchCurrentUser(force: boolean): Promise<boolean> {
    if (!force && me.value) return Promise.resolve(true);
    if (inflight) return inflight;
    inflight = (async () => {
      loading.value = true;
      try {
        me.value = await fetchMe();
        return true;
      } catch (error) {
        // 401 已由 http 拦截器收口（仅在 ready 时跳），这里不打扰用户
        log.debug('读取账号信息失败，顶栏回落为「我的库」', error);
        if (force) me.value = null;
        return false;
      } finally {
        loading.value = false;
      }
    })().finally(() => {
      inflight = null;
    });
    return inflight;
  }

  /**
   * 启动探活（bootstrap 里 await）
   *
   * 成功 → ready；失败 → anonymous。整个过程不跳登录页：401 拦截器在
   * `status !== ready` 时静默抛出，由这里统一收口成 anonymous。
   *
   * @returns 是否已有有效会话
   */
  async function boot(): Promise<boolean> {
    if (status.value === 'ready') return true;
    if (status.value === 'authenticating') return false;
    const ok = await fetchCurrentUser(false);
    status.value = ok ? 'ready' : 'anonymous';
    log.debug('启动探活完成', { status: status.value });
    return ok;
  }

  /**
   * 刷新当前账号（不负责跳转；探活用 boot，登录后用 establishSession）
   *
   * @param force 是否忽略缓存重取（换账号登录后必须为 true）
   * @returns 是否拿到了账号
   */
  async function load(force = false): Promise<boolean> {
    if (!force && me.value && status.value === 'ready') return true;
    const ok = await fetchCurrentUser(force);
    if (ok) {
      if (status.value !== 'ready') status.value = 'ready';
    } else if (status.value === 'ready') {
      // 本来是登录态，刷新失败 ⇒ 会话过期
      status.value = 'anonymous';
    }
    return ok;
  }

  /**
   * 建立会话（登录链路唯一收口）
   *
   * [!] 顺序：先置 authenticating（此间任何 401 都不跳），再 bind 写 sid_vault，
   *     然后 **force 重取**账号（换账号时不能用缓存），最后置 ready。
   *     任一步失败都回落 anonymous，并把错误抛给登录页显示。
   *
   * @param sessionToken oauth21 下发的临时凭证
   * @returns 是否成功建立会话
   */
  async function establishSession(sessionToken: string): Promise<boolean> {
    status.value = 'authenticating';
    try {
      await bindSession(sessionToken);
      const ok = await fetchCurrentUser(true);
      if (!ok) throw new Error('会话已建立，但读取账号信息失败');
      status.value = 'ready';
      return true;
    } catch (error) {
      status.value = 'anonymous';
      throw error;
    }
  }

  /** 清空缓存（登出 / 换账号时用） */
  function reset(): void {
    me.value = null;
    status.value = 'anonymous';
  }

  /** 正在退出（按钮防连点：退出是一次性动作，点两次会白吃一个 401） */
  const loggingOut = ref(false);

  /**
   * 退出登录
   *
   * [!] 顺序不能反：**先等服务端确认，再清本地缓存**。
   * [!] 失败也照样 `reset()`：服务端已经查不到这个会话（401 / 网络断）时，
   *     本地留着一个"我是谁"的缓解决议不了任何问题。
   *     返回值是"要不要提示用户"，**不是**"要不要跳登录页" —— 两种情况都跳。
   *
   * @returns 是否完整成功（`false` 时界面已经退出，但服务端可能还留着会话）
   */
  async function logout(): Promise<boolean> {
    if (loggingOut.value) return false;
    loggingOut.value = true;
    try {
      await logoutApi();
      return true;
    } catch (error) {
      log.debug('退出登录接口失败（本地仍按已退出处理）', error);
      return false;
    } finally {
      reset();
      loggingOut.value = false;
    }
  }

  return {
    me,
    loading,
    loggingOut,
    status,
    isReady,
    isAnonymous,
    displayName,
    avatar,
    initial,
    accountName,
    email,
    memberLevelName,
    memberLevelRank,
    otherRoleNames,
    appId,
    canManageTemplates,
    boot,
    load,
    establishSession,
    logout,
    reset
  };
});

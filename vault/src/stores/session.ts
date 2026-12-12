/**
 * 会话 store（"这是谁的库"）
 *
 * 登录态由本应用自己的 cookie（`sid_vault`）承担，前端不存 token。这里取账号
 * 只是为了顶栏有个称呼，以及登录成功后确认「换回来的确实是某个人」。
 *
 * [!] `load()` 返回**布尔**而不是静默：登录页要靠它判断"这次真的拿到账号了"，
 *    拿到才跳转。只看 `me` 是否为 null 会把"接口 401"和"还没请求"混成一件事。
 *
 * [!] `force = true` 会无视已有缓存重取：换账号登录后必须重取，否则顶栏还是
 *    上一个人的名字（pinia 是长生命周期的，页面刷新才清）。
 *
 * [!] `logout()` 必须打 `/api/auth/v1/logout`（销毁服务端会话），**不是** `clear-cookie`。
 *    只清 cookie 的话，刷新页面 `sid_vault` 还在、会话还在，人又"回来"了 ——
 *    这就是"退出登录没完成"。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { fetchMe, logout as logoutApi, type CurrentUser } from '@/api/session';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:session');

export const useSessionStore = defineStore('session', () => {
  const me = ref<CurrentUser | null>(null);
  const loading = ref(false);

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
    return (me.value?.appRoles ?? [])
      .map(role => role.name)
      .filter(name => Boolean(name) && name !== levelName);
  });

  /** 本会话归属应用（正常为 `vault`） */
  const appId = computed(() => me.value?.appId || 'vault');

  /** 是否拥有模板管理写权限（服务端 /me 返回，真权限校验在后端服务层） */
  const canManageTemplates = computed(() => Boolean(me.value?.canManageTemplates));

  /**
   * 取当前账号
   *
   * @param force 是否忽略缓存重取（换账号登录后必须为 true）
   * @returns 是否拿到了账号
   */
  async function load(force = false): Promise<boolean> {
    if (!force && me.value) return true;
    // 并发去重：外壳与页面同时挂载时只发一条（后到者等前一条的结果）
    if (loading.value) return Boolean(me.value);
    loading.value = true;
    try {
      me.value = await fetchMe();
      return true;
    } catch (error) {
      // 401 已由 http 拦截器收口（换签 / 跳登录），这里不再打扰用户
      log.debug('读取账号信息失败，顶栏回落为「我的库」', error);
      if (force) me.value = null;
      return false;
    } finally {
      loading.value = false;
    }
  }

  /** 清空缓存（登出 / 换账号时用） */
  function reset(): void {
    me.value = null;
  }

  /** 正在退出（按钮防连点：退出是一次性动作，点两次会白吃一个 401） */
  const loggingOut = ref(false);

  /**
   * 退出登录
   *
   * [!] 顺序不能反：**先等服务端确认，再清本地缓存**。
   *    反过来（先 `reset()` 再发请求）看着更"快"，但请求失败时用户就变成了
   *    "界面已经退出、服务端会话还活着"—— 正好是这次要修的那个 bug 的新版本。
   *
   * [!] 失败也照样 `reset()`：服务端已经查不到这个会话（401 / 网络断）时，
   *    本地留着一个"我是谁"的缓解决议不了任何问题，只会让顶栏继续显示上一个人。
   *    所以这里的返回值是"要不要提示用户"，**不是**"要不要跳登录页" —— 两种情况都跳。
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
    load,
    logout,
    reset
  };
});

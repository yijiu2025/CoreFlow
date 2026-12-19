/**
 * 会话 store（"这是谁的库"）
 *
 * 登录态由本应用自己的 cookie（`sid_vault`）承担，前端不存 token。这里取账号
 * 只是为了顶栏有个称呼，以及登录成功后确认「换回来的确实是某个人」。
 *
 * === 会话状态机（本轮重构的核心）===
 * 服务端 cookie 是唯一事实源，本 store 是前端唯一状态机：
 *   unknown        未探活（启动瞬间）
 *   anonymous      确认无会话（401 / 登出）
 *   authenticating 正在 SSO 绑定（此时任何 401 都不许跳登录页）
 *   ready          探活成功，账号已就绪
 *   unreachable    后端/网络暂不可达（探活不是 401），登录态未知 —— 不跳登录页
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
import { ApiError, setSessionReadyProvider } from '@/api/http';
import {
  bindSession,
  fetchMe,
  fetchPermissions,
  logout as logoutApi,
  type CurrentUser,
  type VaultPermissions
} from '@/api/session';
import { matchAnyPermission, matchPermission, VAULT_PERMISSION } from '@/utils/permission';
import { useCollectionsStore } from '@/stores/collections';
import { useLibraryStore } from '@/stores/library';
import { useBlocksStore } from '@/stores/blocks';
import { useTemplateStore } from '@/stores/templates';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:session');

export type SessionStatus = 'unknown' | 'anonymous' | 'authenticating' | 'ready' | 'unreachable';

/** 探活结果：区分「确认没有会话」（401）与「后端/网络暂不可达」（其余错误） */
type ProbeOutcome = 'ok' | 'unauthorized' | 'unreachable';

export const useSessionStore = defineStore('session', () => {
  const me = ref<CurrentUser | null>(null);
  /** 权限快照（/permissions 下发）；与账号独立拉取，失败回落空权限（只读） */
  const permissions = ref<VaultPermissions | null>(null);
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

  /** 顶栏称呼：应用内昵称 > 账号名 > 兜底 */
  const displayName = computed(
    () => me.value?.displayName || me.value?.profile?.nickname || me.value?.username || '我的库'
  );

  /** 头像（可空）—— /me 已优先返回 vault 自己的头像接口地址 */
  const avatar = computed(() => me.value?.avatar || me.value?.profile?.avatar || '');

  /** 称呼首字（无头像时画一个字母圆牌，避免顶栏出现空方块） */
  const initial = computed(() => (displayName.value || '藏').trim().slice(0, 1).toUpperCase());

  /** 账号名（登录用）—— 与 `displayName`（昵称）不是一回事，别混用 */
  const accountName = computed(() => me.value?.username || '');

  /** 邮箱（个人信息浮层展示，可空） */
  const email = computed(() => me.value?.email || '');

  /** 对外账号 ID（UUID，非数据库主键；个人信息浮层展示用，可空） */
  const uid = computed(() => me.value?.uid || '');

  /*
   * 会员等级展示位：直接消费后端 /permissions 下发的 entitlement.memberLevel。
   *
   * 🔴 等级是**藏宝阁自己的业务身份**（自有序号 lv 1/2/3），不是管理后台 IAM 的
   *    rank_level（0-99 职级）。真相源在后端 entitlements.service.js，前端不再本地
   *    按 roles 判一遍 —— 一份判据只在一处，改权益/档位无需改前端。
   *
   * 🔴 「创作者」不是等级，是附加身份（额外授予写码），由 isCreator 单独表达，
   *    与等级正交、可叠加。等级未加载时回落普通会员，绝不因为快照没到就显示成管理员。
   */
  const FALLBACK_LEVEL = { lv: 1, name: '普通会员', tone: 'neutral' } as const;
  const memberLevel = computed(() => permissions.value?.entitlement?.memberLevel ?? FALLBACK_LEVEL);
  const memberLevelName = computed(() => memberLevel.value.name);
  const memberLevelLv = computed(() => memberLevel.value.lv);

  /**
   * 创作者身份（附加标识，不覆盖等级）：持条目写码即为创作者
   *
   * 与等级正交：高级会员可被授予写码成为创作者，普通会员也可。后端下发的 permissions
   * 是"逐码跑过 hasCode 的有效集"（见 access.service#permissionSnapshot），所以这里
   * 判等即可命中，无需前端再解释通配。
   */
  const isCreator = computed(() => hasPermission(VAULT_PERMISSION.ITEM_WRITE));

  /**
   * 会员权益（后端 /permissions 下发，配置驱动）
   *
   * 字段缺失（旧后端 / 快照未到）时为 null，会员等级字段自身有 FALLBACK_LEVEL 兜底。
   */
  const entitlement = computed(() => permissions.value?.entitlement ?? null);
  /** 徽章色调：完全由后端 memberLevel.tone 驱动，前端不再按数值猜档位配色 */
  const memberBadgeTone = computed(() => memberLevel.value.tone);

  /**
   * 会员剩余天数（UI 显示「VIP 剩 N 天」）
   *
   * 真相源是后端下发的 IAM user_role.expire_at。null/未到期字段 → null（显示「永久」，
   * 不撒谎）；已过期理论上不会下发的角色里，这里也兜住负数 → 0。只算整天，向上取整
   * （还剩 1 小时也显示「剩 1 天」，避免显示 0 天让人以为已过期）。
   */
  const memberDaysLeft = computed(() => {
    const raw = entitlement.value?.memberExpiresAt;
    if (!raw) return null;
    const ts = new Date(raw).getTime();
    if (Number.isNaN(ts)) return null;
    const days = Math.ceil((ts - Date.now()) / 86400000);
    return days > 0 ? days : 0;
  });

  /** 本会话归属应用（正常为 `vault`） */
  const appId = computed(() => me.value?.appId || 'vault');

  /**
   * 权限判定（前端唯一入口，只作按钮显隐 / 路由引导，不是安全边界）
   *
   * 数据来自 /permissions 的扁平码表，通配匹配与后端 access.service.js#hasCode 同语义。
   * 权限未加载时一律判「不通过」（只读兜底），绝不因为快照还没到就放行按钮。
   * 真判定始终在后端 service 层用同一份会话码复核。
   */
  function hasPermission(code: string): boolean {
    return matchPermission(permissions.value?.permissions, code);
  }

  /**
   * 多个权限码任一命中（OR）
   *
   * 入口显隐用（如集合树 = collection:write 或创作者 item:write）；
   * 空数组视为无要求。
   */
  function hasAnyPermission(codes: readonly string[]): boolean {
    return matchAnyPermission(permissions.value?.permissions, codes);
  }

  /** 同时在飞的探活只发一条，后到者共享同一个 Promise（避免 boot/load 各发一条） */
  let inflight: Promise<ProbeOutcome> | null = null;

  /**
   * 拉取权限快照（与账号解耦）
   *
   * 失败不影响探活：拿不到权限就当作只读（permissions = 空），顶栏与库浏览照常可用。
   * `force` 时强制重取（换账号后旧权限必须清掉，否则会短暂显示上一个人的按钮）。
   */
  async function loadPermissions(force = false): Promise<void> {
    if (!force && permissions.value) return;
    try {
      permissions.value = await fetchPermissions();
    } catch (error) {
      // 失败不等于没权限（网络抖动 / 后端掉线）：保留已有快照，首次加载才回落只读空表
      log.debug('读取权限快照失败，保留已有权限或按只读处理', error);
      if (!permissions.value) permissions.value = { roles: [], permissions: [] };
    }
  }

  /**
   * 真正发 `/me` 的内部实现（不含状态迁移）
   *
   * 账号与权限并行拉取：探活以 `/me` 为准，权限失败不拖垮登录（loadPermissions 自带兜底）。
   *
   * [!] 判断「是否未登录」只看 401：网络错误 / 后端 5xx 是**暂不可达**，登录态未知，
   *     不能据此把用户送去登录页（否则后端一掉线整个应用都被踢回登录页）。
   *
   * @param force 是否忽略缓存重取
   * @returns `ok` 拿到账号；`unauthorized` 服务端明确 401；`unreachable` 其余失败（不可达）
   */
  function fetchCurrentUser(force: boolean): Promise<ProbeOutcome> {
    if (!force && me.value) return Promise.resolve('ok');
    if (inflight) return inflight;
    inflight = (async (): Promise<ProbeOutcome> => {
      loading.value = true;
      try {
        const [user] = await Promise.all([fetchMe(), loadPermissions(force)]);
        me.value = user;
        return 'ok';
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          // 服务端明确说「没有这个会话」：清掉缓存身份与权限，交给调用方落 anonymous
          log.debug('账号探活返回 401，确认当前无会话', error);
          me.value = null;
          permissions.value = null;
          return 'unauthorized';
        }
        // 其它失败（网络断开 / 后端 5xx / 超时）：保留已有账号与权限缓存，登录态未知
        log.debug('读取账号信息失败（后端或网络暂不可达），保留当前登录态', error);
        return 'unreachable';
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
   * 成功 → ready；**401** → anonymous；其余失败（网络 / 5xx）→ unreachable。
   * 整个过程不跳登录页：401 拦截器在 `status !== ready` 时静默抛出，由这里统一收口；
   * unreachable 不等于未登录，路由守卫会放行到页面，由页面展示错误并允许重试。
   *
   * @returns 是否已有有效会话（ready）
   */
  async function boot(): Promise<boolean> {
    if (status.value === 'ready') return true;
    if (status.value === 'authenticating') return false;
    const outcome = await fetchCurrentUser(false);
    if (outcome === 'ok') status.value = 'ready';
    else if (outcome === 'unauthorized') status.value = 'anonymous';
    else status.value = 'unreachable';
    log.debug('启动探活完成', { status: status.value });
    return outcome === 'ok';
  }

  /**
   * 刷新当前账号（不负责跳转；探活用 boot，登录后用 establishSession）
   *
   * [!] 只有 401 才把登录态降为 anonymous；后端/网络不可达时保留原状态与缓存，
   *     不把人误送去登录页。
   *
   * @param force 是否忽略缓存重取（换账号登录后必须为 true）
   * @returns 是否拿到了账号
   */
  async function load(force = false): Promise<boolean> {
    if (!force && me.value && status.value === 'ready') return true;
    const outcome = await fetchCurrentUser(force);
    if (outcome === 'ok') {
      status.value = 'ready';
      return true;
    }
    if (outcome === 'unauthorized') {
      status.value = 'anonymous';
      return false;
    }
    // unreachable：登录态未知 —— 已 ready 的保持 ready（旧的账号缓存还能撑住界面），
    // 只有还没探活成功过（unknown）才记为 unreachable
    if (status.value === 'unknown') status.value = 'unreachable';
    return false;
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
      const outcome = await fetchCurrentUser(true);
      if (outcome !== 'ok') {
        throw new Error(
          outcome === 'unauthorized'
            ? '会话已建立，但账号信息未生效，请重试'
            : '会话已建立，但读取账号信息失败，请检查网络后重试'
        );
      }
      status.value = 'ready';
      return true;
    } catch (error) {
      status.value = 'anonymous';
      throw error;
    }
  }

  /** 清空缓存（登出 / 换账号时用）—— 权限必须一起清，否则下一个人会短暂继承旧按钮 */
  function reset(): void {
    me.value = null;
    permissions.value = null;
    status.value = 'anonymous';
    // 集合树是随账号变化的数据，换账号必须清掉，避免下一个人看到上一个人的集合
    useCollectionsStore().reset();
    // 积木库同样随账号权限变化（canManage 取决于会话角色），换账号要清缓存
    useBlocksStore().reset();
    // 库浏览数据（/catalog 统计 + /search 结果）随账号可见范围变化，换账号要清缓存
    useLibraryStore().reset();
    // 模板清单的可见性视图（停用 / 权限）随账号变化，换账号要清缓存
    useTemplateStore().reset();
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
    uid,
    memberLevelName,
    memberLevelLv,
    isCreator,
    entitlement,
    memberBadgeTone,
    memberDaysLeft,
    appId,
    permissions,
    hasPermission,
    hasAnyPermission,
    boot,
    load,
    establishSession,
    logout,
    reset
  };
});

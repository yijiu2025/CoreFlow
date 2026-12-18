/**
 * iframe SSO 登录（复用防火墙 LoginModal 的协议，去掉账号列表）
 *
 * 协议要点（缺一条都会导致「登录成功但进不去」或安全边界被绕过）：
 *   1. **origin + event.source 双校验** —— 只认 SSO 域且必须来自当前 iframe 窗口；
 *   2. `SSO_READY` 才是「iframe 内 Vue 已挂载、监听器就绪」的可靠信号，用它关加载态；
 *      `iframe @load` 只启动兜底超时（3s），防握手丢失导致永久 loading；
 *   3. `LOGIN_SUCCESS` → **先 `adoptDeviceId` 再上抛 token**（顺序不可颠倒，
 *      否则登录基准指纹与后续请求不一致，会触发「设备环境变更」风控）；
 *   4. 绑定会话 / 拉账号 / 跳页**不在这里做** —— 本 composable 只上抛
 *      `sessionToken`，由 session store 的 `establishSession()` 统一收口。
 *      好处：SSO 与将来的其它登录方式共用同一条「建会话」链路，不会出现
 *      「iframe 登录绑定了但没拉账号 / 页面跳了但 store 还是 anonymous」的错位。
 *
 * === 本应用与 scaffold 的唯一差别：`appName` ===
 * 后台用 `appName=admin`，登录票据的 `appId` 是 `admin`，于是 `bind-session` 写的是
 * `sid_admin`。藏宝阁在 oauth21 注册了自己的客户端（`src/app/vault/config.js` 的
 * `oauth_client`，client_id = `vault`），所以这里用 `appName=vault`：
 * `bind-session` **直接写 `sid_vault`**，不需要再拿后台会话换签一次。
 *
 * [!] 不要图省事改成 `appName=admin`：`admin` 声明了 `access.anyPermission: ['admin:*']`，
 *    借它登录等于「只有管理员能打开自己的库」；而且会顺带在浏览器里留下一份
 *    `sid_admin`，退藏宝阁时后台跟着掉线。
 *
 * === 人机验证（`CHALLENGE_REQUIRED`）===
 * iframe（oauth21）被防火墙 428 拦下时自己没有验证页，只能 postMessage 给宿主；
 * 宿主收到后走与自身 428 相同的 `gotoChallengePage()` 跳到独立挑战页
 * （`challenge.html`，编译入口见 vite.config.ts），验证通过后回到本页重载 iframe。
 * 连跳上限与宿主自身共用同一份计数（sessionStorage），不生效时停在原地提示刷新。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import { computed, onMounted, onUnmounted, ref, type Ref } from 'vue';
import { adoptDeviceId } from 'stable-deviceid';
import { ApiError, gotoChallengePage } from '@/api/http';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:composables-useSsoLogin-ts');

/**
 * SSO 服务地址（必须浏览器可直达；vite 代理只代理 API，iframe 是整页导航）
 *
 * [!] 同源部署（默认）：留空 ⇒ iframe 走当前 origin 的 `${SSO_PREFIX}/mini-login`，
 *    与后端挂载前缀一致；postMessage 的 origin 校验用 `window.location.origin`。
 *    产物挂在 `/vault/`、登录页挂在 `/auth/` 时就是这种模式，无需任何域名配置。
 *
 * 独立部署（oauth21 单独跑 / 联调）：填完整地址如 `http://localhost:5174`，
 *    此时 iframe 走 `${SSO_URL}/mini-login`，origin 校验用该地址的 origin。
 */
export const SSO_URL = import.meta.env.VITE_SSO_URL || '';

/** 同源部署下登录页的挂载前缀（与后端 `src/app/oauth21/config.js` 的 `web.prefix` 一致） */
const SSO_PREFIX = import.meta.env.VITE_SSO_PREFIX || '/auth';

/** 登录页路径（mini 版，尺寸紧凑，适合嵌 854×484 卡片） */
const SSO_LOGIN_PATH = '/mini-login';

/** 本应用在 oauth21 注册的 client_id（`appName` 会被后端当 `client_id` 解析） */
const SSO_APP_NAME = import.meta.env.VITE_SSO_APP_NAME || 'vault';

/** 只接受 SSO 域的 postMessage；同源部署时就是当前 origin */
const SSO_ORIGIN = (() => {
  try {
    if (SSO_URL) return new URL(SSO_URL).origin;
    return typeof window !== 'undefined' ? window.location.origin : '';
  } catch (err) {
    log.warn('SSO origin 解析失败，回落当前 origin', { err });
    return '';
  }
})();

/**
 * 构建 SSO 登录 URL
 *
 * 主题参数只在显式配置时才拼上：oauth21 的解析链是「设备专属键 → 通用键 → 包声明」，
 * 传空串等于没传，但传了不认识的值会落兜底并留一条 dev 警告 —— 宁可不传，也别塞默认值。
 *
 * @param nonce 随机数（重建 iframe 时用新值，避免浏览器复用旧页面）
 * @returns 带应用标识、主题参数与随机数的完整地址
 */
export function buildSsoLoginUrl(nonce: string = crypto.randomUUID()): string {
  const params = new URLSearchParams({
    appName: SSO_APP_NAME,
    appEntrance: 'web',
    lang: 'zh_cn',
    styleType: 'horizontal',
    notLoadSsoView: 'false',
    isMobile: 'false',
    rnd: nonce
  });

  const view = import.meta.env.VITE_SSO_THEME_VIEW;
  /*
   * 配色优先级：显式配置 > **跟随宿主当前配色**。
   *
   * 后半句是两个前端"联调"的关键：宿主切到深色时 iframe 里如果还是白底，
   * 就是一个深色页面中间嵌一块白卡 —— 再好看也像没做完。宿主的生效配色 id
   * 由主题运行期写在 `data-mauth-theme` 上，白/黑两侧同名，所以原样透传。
   * 对不上的 id 会回落 oauth21 自己的默认配色，不会白屏。
   */
  const hostColor = document.documentElement.getAttribute('data-mauth-theme');
  const color = import.meta.env.VITE_SSO_THEME_COLOR || hostColor || '';
  if (view) params.set('th', view);
  if (color) params.set('th_color', color);

  /* 同源部署用绝对路径前缀（/auth/...），带 <base href="/vault/"> 也不会被改写；
     独立部署用完整 SSO_URL。两种模式都不依赖 vite dev proxy（iframe 是整页导航）。 */
  const base = SSO_URL ? `${SSO_URL}${SSO_LOGIN_PATH}` : `${SSO_PREFIX}${SSO_LOGIN_PATH}`;
  return `${base}?${params.toString()}`;
}

/**
 * 组合式：iframe 登录
 *
 * @param onSessionToken 拿到临时凭证后的回调（由调用方交给 session store 建会话）
 * @returns iframe 引用、加载态、消息处理、iframe load 回调与重载入口
 */
export function useSsoLogin(onSessionToken: (token: string) => Promise<void> | void) {
  const iframeRef: Ref<HTMLIFrameElement | null> = ref(null);
  const loading = ref(true);
  const errorMessage = ref('');
  const busy = ref(false);
  /** 失败是否属于「没有权限」（403）—— 决定文案语气与可做什么，而不是笼统的"登录失败" */
  const denied = ref(false);
  /**
   * iframe 的 `src`
   *
   * 做成 ref 而不是常量：重载要换一个 `rnd`，否则浏览器可能直接复用旧页面
   * （oauth21 那边还带着上一次的错误提示，用户会以为"点了没反应"）。
   *
   * [!] 初值 `about:blank`、真正地址在 `onMounted` 里算：`buildSsoLoginUrl` 要读
   *    宿主当前配色（`data-mauth-theme`），而该属性由主题运行期在挂载时才写上 ——
   *    setup 阶段读只会拿到 null，"跟随宿主配色"就静默失效。`about:blank`
   *    不产生网络请求，也不会让 iframe 缺位（`bindIframe` 需要元素先存在）。
   */
  const loginUrl = ref('about:blank');
  let readyTimeout: number | null = null;

  /** iframe HTML 加载完成：启动兜底超时（等 SSO_READY） */
  function onIframeLoad(): void {
    if (readyTimeout) window.clearTimeout(readyTimeout);
    readyTimeout = window.setTimeout(() => {
      // 握手丢失时不能让用户永远看转圈：兜底关掉加载态，用户仍可操作 iframe
      loading.value = false;
    }, 3000);
  }

  /**
   * 重建 iframe（换账号 / 临时故障后重试）
   *
   * 同时清掉错误态：否则重载后旧的红字还在，用户无从判断这次到底有没有重新尝试。
   */
  function reload(): void {
    errorMessage.value = '';
    denied.value = false;
    loading.value = true;
    loginUrl.value = buildSsoLoginUrl(String(Date.now()));
  }

  /**
   * 处理 iframe 消息
   *
   * @param event postMessage 事件
   */
  async function handleMessage(event: MessageEvent): Promise<void> {
    if (event.origin !== SSO_ORIGIN) return;
    if (!iframeRef.value || event.source !== iframeRef.value.contentWindow) return;

    const data = event.data as { type?: string; sessionToken?: string; token?: string; deviceId?: string };
    if (!data || typeof data !== 'object') return;

    if (data.type === 'SSO_READY') {
      if (readyTimeout) {
        window.clearTimeout(readyTimeout);
        readyTimeout = null;
      }
      loading.value = false;
      return;
    }

    if (data.type === 'MAX_SESSIONS') {
      errorMessage.value = '登录设备数已达上限，请先在其它设备退出。';
      return;
    }

    if (data.type === 'CHALLENGE_REQUIRED') {
      /*
       * iframe 被防火墙拦下（428）→ 由宿主去做人机验证。
       *
       * 为什么不是 iframe 自己搞定：它没有验证页（challenge.html 是宿主的独立构建
       * 入口），后端给的 challengeUrl 只是被拦那条请求的路径，跳过去只会再撞 428。
       *
       * 走的是与宿主自身 428 完全相同的跳转函数，连跳上限也是同一份：验证不生效时
       * 停在原地提示刷新，不会「宿主 ⇄ 挑战页」无限乒乓。
       */
      loading.value = true;
      const result = gotoChallengePage();
      if (result === 'capped') {
        loading.value = false;
        errorMessage.value = '人机验证未生效，请刷新页面重试。';
      }
      return;
    }

    if (data.type !== 'LOGIN_SUCCESS') return;

    busy.value = true;
    errorMessage.value = '';
    denied.value = false;
    try {
      // 1. 设备身份归一（必须在绑定会话之前：绑定请求携带的是统一设备 ID，
      //    登录基准指纹要与后续请求一致，否则会触发「设备环境变更」风控）
      if (data.deviceId) adoptDeviceId(data.deviceId);

      // 2. 上抛临时凭证：bind → 拉账号 → ready 统一由 session store 收口
      const sessionToken = data.sessionToken || data.token;
      if (!sessionToken) throw new Error('登录响应缺少会话凭证');
      await onSessionToken(sessionToken);
    } catch (err) {
      // 403 = 该账号通过认证但没有本应用权限（后端在开会话之前就拒了）
      denied.value = err instanceof ApiError && err.status === 403;
      errorMessage.value = err instanceof Error ? err.message : '登录失败，请重试';
    } finally {
      busy.value = false;
    }
  }

  onMounted(() => {
    window.addEventListener('message', handleMessage);
    // 主题属性已就位，此时算出的地址才带得上宿主的配色
    loginUrl.value = buildSsoLoginUrl();
  });
  onUnmounted(() => {
    window.removeEventListener('message', handleMessage);
    if (readyTimeout) window.clearTimeout(readyTimeout);
  });

  return {
    iframeRef,
    loading,
    busy,
    errorMessage,
    denied: computed(() => denied.value),
    loginUrl,
    reload,
    onIframeLoad
  };
}

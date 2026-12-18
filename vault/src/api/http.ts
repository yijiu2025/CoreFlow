/**
 * HTTP 客户端（唯一出口）
 *
 * 约定（与 scaffold 同构，只保留藏宝阁需要的三条）：
 *   • 同源请求（vite 代理 `/api` 到后端），`withCredentials: true`；
 *   • 响应统一 `{ code, message, data }`，由 `unwrap()` 解包成 data；
 *   • 401 统一收口：**只有这一处**处理登录失效 —— 直接跳本应用登录页
 *     `/login?redirect=<当前完整地址>`，由 oauth21 iframe 重新登录。
 *
 * [!] 藏宝阁有**自己的 cookie**（`sid_vault`），**与后台的 `sid_admin` 无关**。
 *    `session.cookieScopedByApp` 已开 ⇒ cookie 名是 `sid_<appId>`，同源也不共享会话。
 *    本应用在 oauth21 注册了自己的客户端（`src/app/vault/config.js` 的
 *    `oauth_client`，client_id = `vault`），登录页的 iframe 用 `appName=vault`
 *    走 SSO，`bind-session` 直接下发 `sid_vault`。
 *    没有 `sid_vault` 就是没登录 → 跳登录页；**不读、不换 `sid_admin`**。
 *
 * [!] 401 必须有 `_retry` 标记：一次页面加载里列表 + 目录 + 详情常常并发，
 *    三条请求同时 401 会各跳一次登录页（地址栏刷新两三下）。标记 + 模块级
 *    `redirecting` 双保险，且禁止同一条请求被无限重放。
 *
 * [!] 401 现在是**兜底**而非首访必经：bootstrap 先 `session.boot()` 探活，
 *    只有 ready（确认登录过）状态下发生的 401 才跳登录页 —— 那是运行中会话过期。
 *    boot 阶段的 401（status 还是 unknown/authenticating）静默抛出，由 boot 收口成
 *    anonymous；后端/网络不可达（非 401）一律不跳登录页（status 置 unreachable），
 *    否则后端一掉线整个应用就被误踢回登录页。
 *    http 不 import store（会循环依赖），由 store 启动时注入 `isReady` provider。
 *
 * [!] `redirect` 只放**站内相对路径**：绝对 URL 既能被 Open Redirect 利用，
 *    整页 replace 后在子路径部署下还会拼错。这里只取 pathname+search+hash 并
 *    校验落在 `historyBase()` 前缀内，登录页再按同样规则二次校验。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import axios, { AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';
import { handleDeviceSyncInResponse, setupDeviceSync } from 'stable-deviceid';
import { createLogger } from 'wb-logkit';
import { appUrl, historyBase } from '@/utils/base';

const log = createLogger('vault:http');

/**
 * 会话风险载荷（后端 `403 + __risk__` / GET 响应体里的 `__risk__`）
 *
 * 后端只在 `level === 'warn'` 时给 `verify*` 三件套；info 级（仅 IP 变）不带验证信息，
 * 也就无从弹窗 —— 前端遇到没有 `verifyToken` 的载荷直接当普通错误处理。
 */
export interface RiskPayload {
  level: string;
  /** 机器码：fingerprint_changed / device_id_changed / device_id_missing / ip_changed / no_baseline */
  reasons: string[];
  /** 本次命中风险所属会话的应用 id（共享系统候选表可能选中别的应用会话，回传它才能验到同一会话） */
  appId?: string | null;
  /** 验证端点（后端下发，不要硬编码） */
  verifyUrl?: string;
  /** 携带验证令牌的请求头名（默认 `x-verify-token`） */
  verifyHeader?: string;
  verifyToken?: string;
}

/** 后端统一响应信封（导出给「API 实际返回什么」预览用） */
export interface Envelope<T> {
  code: number;
  message: string;
  data: T;
  /**
   * 读操作被标记风险：后端**不阻断** GET，而是在 200 响应体里塞这个载荷。
   *
   * 不接住它，用户就会「看着页面一切正常，一点保存就 403」，而那时才第一次见到
   * 验证框，会以为是自己操作错了。
   */
  __risk__?: RiskPayload;
}

/** 带「已处理 401 / 已验证」标记的请求配置 */
type RetryAwareConfig = InternalAxiosRequestConfig & {
  /** 已触发过跳登录 */
  _retry?: boolean;
  /** 已因风险拦截验证并重发过一次（防「弹窗 → 重发 → 403 → 弹窗」死循环） */
  _riskRetried?: boolean;
};

/** 业务错误：保留后端 code 与 HTTP 状态，`authExpired` 让调用方静默 */
export class ApiError extends Error {
  code: number;
  status: number;
  /** 是否由「登录失效」引起（页面正在跳登录，不该再弹业务提示） */
  authExpired: boolean;
  /** 会话风险载荷（403 + `__risk__` / 200 响应体里的 `__risk__`） */
  risk?: RiskPayload;
  /** 是否因边界防护（428）正在整页跳挑战页（调用方应静默，不再弹业务提示） */
  challenge: boolean;
  /** 是否验证反复不生效而被停止跳转（停在原地提示刷新） */
  challengeCapped: boolean;
  /** 是否被会话风险拦下且未通过验证（取消或验证后仍 403） */
  riskBlocked: boolean;

  constructor(
    message: string,
    code: number,
    status: number,
    authExpired = false,
    extra: { risk?: RiskPayload; challenge?: boolean; challengeCapped?: boolean; riskBlocked?: boolean } = {}
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.authExpired = authExpired;
    this.risk = extra.risk;
    this.challenge = extra.challenge ?? false;
    this.challengeCapped = extra.challengeCapped ?? false;
    this.riskBlocked = extra.riskBlocked ?? false;
  }
}

const http: AxiosInstance = axios.create({
  baseURL: '',
  timeout: 30_000,
  withCredentials: true,
  headers: { Accept: 'application/json' }
});

// 设备身份：注入 x-device-id / 同步响应头 / 跨标签页监听，全在库里（不手写拦截器）
setupDeviceSync(http);

/** 本次文档加载里是否已经在跳登录（防并发重复跳转） */
let redirecting = false;

/**
 * "当前是否处于 ready（确认登录过）"的 provider
 *
 * 由 session store 在模块加载时注入。http 不 import store，避免
 * `session.ts → http.ts → session.ts` 的循环依赖；拦截器运行时 store 一定已实例化。
 * provider 未注入时按 false 处理（最保守：boot 阶段的 401 不跳登录页）。
 */
let isSessionReadyProvider: () => boolean = () => false;

/** 供 session store 注入 ready 判定（见上方说明） */
export function setSessionReadyProvider(provider: () => boolean): void {
  isSessionReadyProvider = provider;
}

/**
 * 把当前地址收敛成站内的回跳路径
 *
 * 只保留 pathname+search+hash，并校验落在 `historyBase()` 前缀内：
 *   · 不带 origin ⇒ 不是开放重定向向量；
 *   · 限定应用前缀 ⇒ 不会被送到同域下的其它应用；
 *   · 排除登录页自身 ⇒ 不会在登录页上反复重建 iframe。
 *
 * @returns 形如 `/xxx?a=b#c` 的站内路径；不合法返回 null
 */
function safeRedirectPath(): string | null {
  try {
    const here = new URL(window.location.href);
    // 深链在挂载前缀之外（理论不会发生）时不给跳，避免绕回别的应用
    if (!here.pathname.startsWith(historyBase())) return null;
    if (here.pathname.endsWith('/login')) return null;
    const path = `${here.pathname}${here.search}${here.hash}`;
    return path || null;
  } catch (err) {
    log.warn('回跳地址解析失败，忽略 redirect', { err });
    return null;
  }
}

/**
 * 跳登录页（**全站唯一入口**）
 *
 * 目标是本应用自己的 `/login`（`views/auth/Login.vue`），不是平台的 `/auth/`：
 * 藏宝阁有自己的 OAuth 客户端（`config.js` 的 `oauth_client`），登录后拿的是
 * `sid_vault`，所以登录页也归本应用。
 *
 * 用 `appUrl()` 拼前缀而不是相对路径：产物 base 是 `'./'`，深链在
 * `/vault/item/x` 时相对跳转会拼成 `/vault/item/login`（404）。
 *
 * @returns 无
 */
function redirectToLogin(): void {
  if (redirecting) return;
  /*
   * 已经在登录页就不再跳：登录页自己会发起 SSO 握手，此时若被某条残留请求
   * 触发一次 `location.replace('/vault/login')`，iframe 会整体重建 —— 用户
   * 看到的是一张刚输了一半又被刷掉的表单。
   */
  if (window.location.pathname.endsWith('/login')) return;
  redirecting = true;
  const redirect = safeRedirectPath();
  log.warn('登录已失效，跳转登录页', { redirect });
  const query = redirect ? `?redirect=${encodeURIComponent(redirect)}` : '';
  window.location.replace(`${appUrl('login')}${query}`);
}

/** 独立挑战页（人机验证页，构建入口见 vite.config.ts 的 rollupOptions.input） */
const CHALLENGE_PAGE = 'challenge.html';

/**
 * 连续跳转计数（防「挑战页 ⇄ 业务页」乒乓）
 *
 * 若 `fw_verified` 没写成功（cookie 路径/端口不对、服务端未下发、时钟漂移…），
 * 两边就会无限互踢，页面每秒刷新一次。计数必须放 **sessionStorage**：每次跳转都是
 * 一次完整文档加载，模块级变量会随之清零，等于没有上限。
 */
const HOP_KEY = 'fw_challenge_hops';
const MAX_CHALLENGE_HOPS = 3;
const HOP_WINDOW_MS = 8000;

function readHops(): { count: number; at: number } {
  try {
    const raw = sessionStorage.getItem(HOP_KEY);
    const parsed = raw ? (JSON.parse(raw) as { count?: number; at?: number }) : null;
    return { count: Number(parsed?.count) || 0, at: Number(parsed?.at) || 0 };
  } catch {
    return { count: 0, at: 0 };
  }
}

function writeHops(count: number, at: number): void {
  try {
    sessionStorage.setItem(HOP_KEY, JSON.stringify({ count, at }));
  } catch {
    /* sessionStorage 不可用：最多退化成没有上限 */
  }
}

/**
 * 整页跳到独立挑战页（带连跳上限）
 *
 * 为什么是整页跳转而不是路由跳转：挑战页是独立构建入口，不挂 router / pinia ——
 * 主应用一启动就请求 `session/me`，而它此刻正被 428 挡着，做成路由等于自我打死。
 *
 * 基准必须用 `document.baseURI`：产物 base 是 `'./'`，生产由后端注入
 * `<base href="/vault/">`，深链下才能拼出 `/vault/challenge.html`。
 *
 * @returns `redirected` 已跳转 / `capped` 跳太多次已停止跳转
 */
export function gotoChallengePage(): 'redirected' | 'capped' {
  // 已在挑战页还继续跳 = 自己打自己，直接按已跳转返回（防循环）
  if (window.location.pathname.endsWith(`/${CHALLENGE_PAGE}`)) return 'redirected';

  const now = Date.now();
  const prev = readHops();
  const hops = now - prev.at < HOP_WINDOW_MS ? prev.count + 1 : 1;
  writeHops(hops, now);
  if (hops > MAX_CHALLENGE_HOPS) return 'capped';

  const target = new URL(`${import.meta.env.BASE_URL}${CHALLENGE_PAGE}`, document.baseURI);
  // 只带路径 + 查询 + hash：挑战页回来时用 `window.location.replace`，不能是外站地址
  target.searchParams.set('return', window.location.pathname + window.location.search + window.location.hash);
  window.location.replace(target.toString());
  return 'redirected';
}

/**
 * 被人机验证拦下时整页跳挑战页
 *
 * 判定：428，或响应头带 `X-Firewall-Challenge`（后端在 428 上同时给两者）。
 *
 * @param status HTTP 状态
 * @param headers 响应头
 * @returns `none` 不是挑战 / `redirected` 已跳转 / `capped` 跳太多次已停止跳转
 */
function handleChallengeRedirect(status: number, headers?: Record<string, unknown>): 'none' | 'redirected' | 'capped' {
  const hint = headers?.['x-firewall-challenge'];
  if (status !== 428 && !hint) return 'none';
  return gotoChallengePage();
}

/** 失败响应可能是 Blob（下载接口），单独解一次信封 */
async function readErrorBody(error: AxiosError<unknown>): Promise<Envelope<unknown> | undefined> {
  const data = error.response?.data;
  if (!data) return undefined;
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    try {
      return JSON.parse(await data.text()) as Envelope<unknown>;
    } catch (err) {
      log.warn('风险响应体解析失败，按普通错误处理', { err });
      return undefined;
    }
  }
  if (typeof data === 'object') return data as Envelope<unknown>;
  return undefined;
}

/* ── 会话风险：403 + __risk__ → 原地验证 → 重发原请求 ───────────────────── */

/**
 * 同一时刻只允许一个验证弹窗
 *
 * 一次页面加载里 403 往往是**并发成串**的（列表 + 目录 + 详情），每个都弹窗会叠出
 * 一摞遮罩，用户点哪个都不知道。共享同一个 Promise，验证通过后所有被拦请求一起重发。
 */
let riskGate: Promise<boolean> | null = null;

/**
 * 「自动弹窗」冷却期
 *
 * 读接口在 warn 级风险下仍会正常返回，只是在响应体里带 `__risk__`。这时弹窗只是
 * 「顺手提醒」；用户关掉之后如果下一个 GET 又弹，就变成骚扰。所以**自动**弹窗被
 * 取消后静默 60 秒。
 *
 * [!] 写操作触发的 403 **不受冷却影响**：那是用户刚点的按钮，必须每次都给出路，
 *    否则会出现「点了保存，什么也没发生」—— 比弹窗烦人得多。
 */
const AUTO_SUPPRESS_MS = 60_000;
let autoSuppressedUntil = 0;

/**
 * 藏宝阁在平台上的 app_id（与后端 `src/app/vault/config.js` 的 `app_id` 一致）
 * 导出供 `session.ts` 的 logout 复用，避免两处各写一份字面量。
 */
export const VAULT_APP_ID = 'vault';

/**
 * 调验证接口
 *
 * 端点与头名都取后端下发的 `verifyUrl` / `verifyHeader`，不硬编码：系统前缀一变，
 * 硬编码地址就会 404 —— 而那正是用户卡在验证里出不来的时刻。
 *
 * 🔴 `/api/auth/*` 是共享系统（`src/api/auth/system.json` 没有 `app_id`），后端
 *    `verify-challenge` 若不带 `app`，会按候选表「裸 sid + 所有 sid_*（按名字排序）」
 *    取第一个有效会话 —— 浏览器同时有 `sid_admin` / `sid_vault` 时命中 `sid_admin`，
 *    验证被记到管理后台会话上、续期还写回 `sid_admin`。请求体必须带 `app`：
 *    优先用风险载荷所属会话的 `appId`（共享系统请求可能落在别的应用会话上，
 *    带错会被 token 的会话绑定校验拒绝），缺失时用本应用 id。
 *
 * @param payload 风险载荷
 */
export async function verifyRisk(payload: RiskPayload): Promise<void> {
  if (!payload.verifyToken) throw new Error('验证令牌缺失，请刷新页面重试');
  const headers: Record<string, string> = {};
  headers[payload.verifyHeader || 'x-verify-token'] = payload.verifyToken;
  const app = payload.appId || VAULT_APP_ID;
  // 复用同一实例：设备头注入、Cookie、401 收口都不再手搓一份
  await http.post(payload.verifyUrl || '/api/auth/v1/verify-challenge', { app }, { headers });
}

/**
 * 卸载验证弹窗
 *
 * @param app 动态创建的根应用
 * @param container 挂载容器
 */
function disposeRiskDialog(app: { unmount: () => void }, container: HTMLElement): void {
  try {
    app.unmount();
  } catch (err) {
    log.warn('风险弹窗已卸载，忽略后续操作', { err });
    /* 已卸载 */
  }
  container.remove();
}

/**
 * 弹人机验证（并发去重）
 *
 * 为什么动态挂载而不是在 App.vue 里放一个全局组件：本函数在 **axios 拦截器**里被
 * 调用，而拦截器是模块级单例 —— 它拿不到组件树，也就没法通过 store / props 驱动
 * 弹窗。动态挂载让「请求被拦 → 弹窗 → 重发」完全闭环在网络层，任何调用点
 * （包括以后新增的页面）都不需要写一行验证逻辑。
 *
 * @param payload 风险载荷
 * @param auto 是否读操作触发的「顺手提醒」（true 时受冷却期约束）
 * @returns 是否验证通过
 */
export function requireRiskVerify(payload: RiskPayload, auto = false): Promise<boolean> {
  if (!payload.verifyToken) return Promise.resolve(false);
  if (riskGate) return riskGate;
  if (auto && Date.now() < autoSuppressedUntil) return Promise.resolve(false);

  const gate = (async () => {
    const { createApp } = await import('vue');
    const { default: RiskVerifyDialog } = await import('@/components/RiskVerifyDialog.vue');
    const container = document.createElement('div');
    document.body.appendChild(container);

    return new Promise<boolean>(resolve => {
      const app = createApp(RiskVerifyDialog, {
        payload,
        onSuccess: () => {
          disposeRiskDialog(app, container);
          resolve(true);
        },
        onClose: () => {
          if (auto) autoSuppressedUntil = Date.now() + AUTO_SUPPRESS_MS;
          disposeRiskDialog(app, container);
          resolve(false);
        }
      });
      app.mount(container);
    });
  })().finally(() => {
    riskGate = null;
  });

  riskGate = gate;
  return gate;
}

http.interceptors.response.use(
  response => {
    // 回到正常业务流即视为跳转链结束（下次再被拦重新计数）
    try {
      sessionStorage.removeItem(HOP_KEY);
    } catch {
      /* 忽略 */
    }

    /*
     * 读操作被标记风险：后端不阻断 GET，但会在 200 响应体里塞 `__risk__`。
     *
     * 这里**不阻塞**本次响应（数据已经拿到，拦着不显示只会让页面空着），只是把验证
     * 提前做掉（`auto = true`，用户关掉后 60 秒内不再打扰）。
     */
    const body = response.data as Envelope<unknown> | undefined;
    const risk = body && typeof body === 'object' ? body.__risk__ : undefined;
    if (risk?.verifyToken) void requireRiskVerify(risk, true);

    return response;
  },
  async (error: AxiosError<Envelope<unknown>>) => {
    const status = error.response?.status ?? 0;
    const config = error.config as RetryAwareConfig | undefined;

    /*
     * 🔴 设备身份回写必须在错误分支补一次。
     *
     * `setupDeviceSync` 只给**成功**响应挂了同步钩子；而服务端判定「设备 ID 丢失/
     * 变更」时，是把 `X-Device-Id` + `Set-Cookie` 和 403 放在**同一次响应**里回写的。
     * 只在成功分支同步 ⇒ 新身份到不了 localStorage ⇒ 下一个请求继续被判设备变更
     * ⇒ 验证通过也没用，会无限弹窗。
     */
    if (error.response) handleDeviceSyncInResponse(error.response);

    if (status === 401) {
      /*
       * 登录失效 = 没有本应用的 `sid_vault` → 跳本应用登录页走 oauth21 iframe。
       *
       * [!] 这里**不换签**：vault 与后台的 `sid_admin` 无关，不读它、也不拿它换
       *    `sid_vault`。登录只有一条路 —— iframe `appName=vault` → `bind-session`。
       *
       * [!] 只有 ready（确认登录过）才跳：boot 阶段的 401 由 boot 自己收口成
       *    anonymous。若这里也跳，首访会先跳登录页再被探活拉回，闪一下且多一次
       *    整页加载；authenticating 阶段的 401 更不能跳（换 token 时用的旧凭证）。
       *    只跳一次：`_retry` 标记 + 模块级 `redirecting` 防并发重复跳转。
       */
      if (!config?._retry && isSessionReadyProvider()) {
        if (config) config._retry = true;
        redirectToLogin();
      }
      throw new ApiError('登录已失效，正在跳转登录…', 401, 401, true);
    }

    const body = await readErrorBody(error);

    /*
     * 边界防护（428 + `X-Firewall-Challenge`）：整页跳独立挑战页。
     *
     * 与下面 403 风险拦截的区别：428 时连会话都没建立，只能整页跳；
     * 403 时会话完好，仅仅「环境变了」，原地弹滑块后重发即可。
     */
    const challenge = handleChallengeRedirect(status, error.response?.headers as Record<string, unknown> | undefined);
    if (challenge !== 'none') {
      const capped = challenge === 'capped';
      throw new ApiError(
        capped ? '人机验证未生效，请刷新页面重试' : '需要完成人机验证，正在跳转验证页…',
        428,
        428,
        false,
        { challenge: true, challengeCapped: capped }
      );
    }

    /*
     * 会话风险（403 + `__risk__`）：**直接弹验证**，通过后自动重发原请求。
     *
     * 这是用户明确要求的形态：「应该直接弹验证而不是显示提示」。以前这里落到下面的
     * 通用错误分支，页面把 `message` 渲染成一条红字 —— 用户看着一条「请完成人机验证」
     * 的提示，却没有任何地方能完成验证，只能反复点同一个按钮。
     *
     * 与 428（防火墙挑战）的区别是会话状态：428 时连会话都没建立，只能整页跳挑战页；
     * 这里的会话是完好且已登录的，仅仅「环境变了」，跳走反而要重新登录一轮。
     *
     * `_riskRetried` 是防死循环的最后一道闸：验证接口本身若因基准更新失败而没落下免验
     * 标记，下一次请求仍会 403 —— 不设标记就会「弹窗 → 重发 → 403 → 弹窗」无限循环。
     */
    const risk = body?.__risk__;
    if (status === 403 && risk?.verifyToken) {
      const riskConfig = error.config as RetryAwareConfig | undefined;
      if (riskConfig && !riskConfig._riskRetried) {
        const passed = await requireRiskVerify(risk);
        if (passed) {
          riskConfig._riskRetried = true;
          return http.request(riskConfig);
        }
        // 用户主动取消：这条要留在页面上（否则「点了保存什么都没发生」），但话术要准
        throw new ApiError('已取消人机验证，操作未执行', 403, 403, false, { risk, riskBlocked: true });
      }
      throw new ApiError(stripCodePrefix(body?.message || '人机验证未生效，请刷新页面后重试'), 403, 403, false, {
        risk,
        riskBlocked: true
      });
    }

    const message = body?.message || (status === 0 ? '网络异常，请检查连接后重试' : `请求失败（HTTP ${status}）`);
    log.warn('请求失败', { status, url: error.config?.url, message });
    throw new ApiError(stripCodePrefix(message), body?.code ?? status, status);
  }
);

/**
 * 去掉错误话术里的机器码前缀
 *
 * 后端不少校验抛的是 `INVALID_ROLE:role 必填且必须是闭集成员…`、`INVALID_PARAM:collection 一次最多 200 个 id`
 * 这种「大写码 + 冒号 + 中文」的形态，码是给日志与调用方用的，不该出现在用户眼前。
 * 收口在这一处：所有页面拿到的 `err.message` 都是干净的中文，不必各自剥。
 *
 * 只剥「全大写 + 下划线」的短码（`[A-Z][A-Z0-9_]{2,}`），不碰正常中文与 URL
 * （`HTTP:` 这种也剥，但那本来就该由 `请求失败（HTTP n）` 兜住）。
 *
 * @param message 原始话术
 * @returns 去掉前缀后的话术（没有前缀原样返回）
 */
function stripCodePrefix(message: string): string {
  return message.replace(/^[A-Z][A-Z0-9_]{2,}:\s*/, '');
}

/** 解包信封（不是信封的响应原样返回，兼容后端个别裸返回） */
function unwrap<T>(payload: unknown): T {
  if (payload && typeof payload === 'object' && 'data' in payload && ('code' in payload || 'message' in payload)) {
    return (payload as Envelope<T>).data;
  }
  return payload as T;
}

/**
 * 分页信封（后端 `reply.result.paginated` 的形状）
 *
 * [!] 列表页必须走这个口，不能用 `get`：`unwrap` 只取 `data`，
 *    而 `total / page / pageSize` 是 `data` 的**兄弟字段**（在 `pagination` 里），
 *    解包时会被一起丢掉 —— 结果就是「列表有数据但总数恒 0、翻页器消失」。
 */
export interface PaginatedEnvelope<T> {
  data: T;
  pagination?: {
    total?: number;
    page?: number;
    pageSize?: number;
    totalPages?: number;
  };
}

/**
 * GET 且**保留分页信封**
 *
 * @param url 接口路径
 * @param params 查询参数
 * @returns 数据与分页信息（非分页响应时 `pagination` 缺省）
 */
export async function getPaginated<T>(url: string, params?: Record<string, unknown>): Promise<PaginatedEnvelope<T>> {
  const response = await http.get(url, { params });
  const payload = response.data;
  if (payload && typeof payload === 'object' && 'data' in payload) {
    const bag = payload as PaginatedEnvelope<T>;
    return { data: bag.data, pagination: bag.pagination };
  }
  return { data: payload as T };
}

/**
 * GET 且**保留完整信封**（`{ code, message, data }`）
 *
 * 编辑弹窗里「API 返回的数据」要展示接口**真实吐出**的形状。`get()`/`post()` 都走
 * `unwrap()` 只留 `data`，拿它们拼出来的预览是前端还原的，后端多给/少给一个字段
 * 用户根本看不出来 —— 那就失去「核对返回全不全」的意义。这里原样返回响应体，
 * 后端将来加字段，预览自动跟着变。
 */
export async function getEnvelope<T>(url: string, params?: Record<string, unknown>): Promise<Envelope<T>> {
  const response = await http.get(url, { params });
  return response.data as Envelope<T>;
}

/** GET */
export async function get<T>(url: string, params?: Record<string, unknown>): Promise<T> {
  const response = await http.get(url, { params });
  return unwrap<T>(response.data);
}

/** POST（JSON） */
export async function post<T>(url: string, body?: unknown): Promise<T> {
  const response = await http.post(url, body ?? {});
  return unwrap<T>(response.data);
}

/** PATCH（JSON） */
export async function patch<T>(url: string, body?: unknown): Promise<T> {
  const response = await http.patch(url, body ?? {});
  return unwrap<T>(response.data);
}

/** PUT（JSON） */
export async function put<T>(url: string, body?: unknown): Promise<T> {
  const response = await http.put(url, body ?? {});
  return unwrap<T>(response.data);
}

/** DELETE */
export async function del<T>(url: string): Promise<T> {
  const response = await http.delete(url);
  return unwrap<T>(response.data);
}

/**
 * multipart 上传（带进度回调）
 *
 * [!] 不显式设 `Content-Type`：交给浏览器填 boundary，手写会直接坏包。
 *
 * @param url 上传地址
 * @param form 已装好的 FormData
 * @param onProgress 进度百分比（0-100，服务端不回 Content-Length 时可能不触发）
 * @param signal 取消信号（页面卸载 / 用户取消）
 * @returns 解包后的响应
 */
export async function upload<T>(
  url: string,
  form: FormData,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal
): Promise<T> {
  const response = await http.post(url, form, {
    // 单文件上限 100MB（架构 §4），比普通请求给宽一点
    timeout: 10 * 60_000,
    signal,
    onUploadProgress: event => {
      if (!onProgress) return;
      if (!event.total) {
        // 没有总长就报"已传字节数换算不可得"，由界面显示不定进度
        onProgress(-1);
        return;
      }
      onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    }
  });
  return unwrap<T>(response.data);
}

export default http;

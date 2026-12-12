/**
 * HTTP 客户端（唯一出口）
 *
 * 约定（与 scaffold 同构，只保留藏宝阁需要的三条）：
 *   • 同源请求（vite 代理 `/api` 到后端），`withCredentials: true`；
 *   • 响应统一 `{ code, message, data }`，由 `unwrap()` 解包成 data；
 *   • 401 统一收口：**只有这一处**处理登录失效 —— 先静默换签（拿本应用自己的
 *     `sid_vault`），换不到才跳本应用登录页 `/vault/login?redirect=<当前完整地址>`。
 *
 * [!] 藏宝阁有**自己的 cookie**，不与后台共用。
 *    `session.cookieScopedByApp` 已开 ⇒ cookie 名是 `sid_<appId>`，同源也不共享会话。
 *    本应用在 oauth21 注册了自己的客户端（`src/app/vault/config.js` 的
 *    `oauth_client`，client_id = `vault`），登录页的 iframe 用 `appName=vault`
 *    走 SSO，`bind-session` 直接下发 `sid_vault`。
 *
 *    另有一条"先登录过后台"的路径：手上只有 `sid_admin` 时不必再输密码，
 *    `ensureAppSession()` 会拿它换一份 `sid_vault`（换签不扩权，见后端
 *    `grantAppSession`）。早先这里就是"直接复用 `sid_admin`"——那等于所有应用
 *    共用一份凭证，一个应用被登出/顶号，其他应用一起掉线，也无法按应用单独吊销。
 *
 * [!] 401 必须有 `_scopeTried` / `_retry` 两个标记：一次页面加载里列表 + 目录 + 详情
 *    常常并发，三条请求同时 401 会各跳一次登录页（地址栏刷新两三下），也会各换一次签
 *    （后一次把前一次刚拿到的会话顶掉）。标记 + 模块级 `redirecting` / `scoped`
 *    双保险，且禁止同一条请求被无限重放。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import axios, { AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';
import { setupDeviceSync } from 'stable-deviceid';
import { createLogger } from 'wb-logkit';
import { appUrl } from '@/utils/base';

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

/** 带「已处理 401」标记的请求配置 */
type RetryAwareConfig = InternalAxiosRequestConfig & {
  /** 已为本次请求尝试过换签（每条请求只试一次，防无界重试） */
  _scopeTried?: boolean;
  /** 已触发过跳登录 */
  _retry?: boolean;
  /** 已因风险拦截验证并重发过一次（防「弹窗 → 重发 → 403 → 弹窗」死循环） */
  _riskRetried?: boolean;
};

/**
 * 本应用的 appId —— 换签端点要用它，且它决定 cookie 名（`sid_vault`）
 *
 * [!] 与 `src/app/vault/config.js` 的 `app_id` 必须逐字一致。写错的后果不是报错，
 *    而是"换签成功但读不到"：服务端给 `sid_<你写的>` 发了 cookie，而
 *    `/api/vault/*` 只读 `sid_vault`，表现成登录后仍然 401。
 */
const APP_ID = 'vault';

/**
 * 换签端点地址
 *
 * 单独抽成常量是为了让响应拦截器能**认出换签请求自身**：换签请求也走在 `http`
 * 实例上，它自己返回 401 时会再进拦截器；若不排除，`ensureAppSession()` 拿到的
 * 是「当前正在等待的同一个 Promise」——A 等 B、B 等 A，永远不 resolve，
 * 表现成页面一直转圈（axios 的 timeout 只覆盖「没收到响应」，这里响应已经收到了）。
 */
const SCOPE_URL = `/api/admin/v1/apps/${APP_ID}/web/session`;

/** 业务错误：保留后端 code 与 HTTP 状态，`authExpired` 让调用方静默 */
export class ApiError extends Error {
  code: number;
  status: number;
  /** 是否由「登录失效」引起（页面正在跳登录，不该再弹业务提示） */
  authExpired: boolean;

  constructor(message: string, code: number, status: number, authExpired = false) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.authExpired = authExpired;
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
 * 跳登录页（**全站唯一入口**）
 *
 * 目标是本应用自己的 `/login`（`views/auth/Login.vue`），不是平台的 `/auth/`：
 * 藏宝阁有自己的 OAuth 客户端（`config.js` 的 `oauth_client`），登录后拿的是
 * `sid_vault`，所以登录页也归本应用。跳平台登录页会拿到 `sid_admin`，
 * 之后还得再换签一次，白白多一跳。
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
  const here = window.location.href;
  log.warn('登录已失效，跳转登录页', { redirect: here });
  window.location.replace(`${appUrl('login')}?redirect=${encodeURIComponent(here)}`);
}

/** 本次文档加载里是否已经换签成功（成功后不再重复换，见下方注释） */
let scoped = false;
/** 进行中的换签（并发 401 共享同一个 Promise） */
let scoping: Promise<boolean> | null = null;

/**
 * 登出抑制期：从用户点「退出登录」到下一次**显式**登录之间，禁止静默换签
 *
 * [!] 为什么需要这个东西：用户点了退出，服务端会话已经销毁、cookie 也清了，
 *    前端把他送到登录页 —— 登录页挂载就探一次 `GET /me`，拿 401，
 *    拦截器于是调 `ensureAppSession()` 用仍然活着的 `sid_admin` 换了一份新的
 *    `sid_vault`，401 重放变 200 …… 用户眼睁睁看着自己被"退"出去又被拉回来。
 *    体验上就是「退出登录根本没生效」。更糟的是登录页还会 `finish()` 跳回库浏览，
 *    地址栏一闪，看起来像什么都没发生。
 *
 *    SSO 语境下这是必然的：退出应用 ≠ 退出平台。平台会话还在，静默换签就一定成功。
 *    所以"退出"只能在**本应用**的语义里成立 —— 必须有一个窗口期明确禁止静默重建，
 *    用户想回来就得显式走一次登录（iframe 表单或授权页，动一次手）。
 *
 * [!] 状态落在 `sessionStorage` 而不只是模块变量：退出失败时拦截器可能用
 *    `window.location.replace` 整页跳登录，模块变量随之清空 —— 标记等于没设。
 *    从存储里恢复它，才能覆盖"整页刷新"这条路径。同一个标签页有效，换标签页不受影响。
 *
 * 清除时机只有两处：`bindSession()` 成功（用户真登录了）、或超过 `SIGNED_OUT_TTL`
 * （陈旧标记不能永久挡着自动登录）。不用"登录页挂载即清除"：那样登录页自己的探测
 * 又会把会话换回来。
 */
const SIGNED_OUT_KEY = 'vault:signed-out-at';
/** 抑制期上限：超过就当标记过期，避免一个陈旧的键把用户永远挡在自动登录之外 */
const SIGNED_OUT_TTL = 5 * 60_000;

/** 读存储里的标记（隐私模式下 sessionStorage 可能抛异常，一律当没有） */
function readSignedOutAt(): number {
  try {
    const raw = Number(window.sessionStorage.getItem(SIGNED_OUT_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch (err) {
    log.warn('signedOutAt 解析失败，回落 0', { err });
    return 0;
  }
}

let signedOutAt = readSignedOutAt();

/** 进入登出抑制期（由 `logout()` 调用） */
export function markSignedOut(): void {
  signedOutAt = Date.now();
  try {
    window.sessionStorage.setItem(SIGNED_OUT_KEY, String(signedOutAt));
  } catch (err) {
    log.warn('sessionStorage 写入失败，仅保留内存标记', { err });
    /* 存储不可用就只保留内存标记，退化为"本次文档加载内有效" */
  }
}

/** 是否处于登出抑制期（登录页据此跳过自动探活，换签据此直接拒绝） */
export function isSignedOut(): boolean {
  if (!signedOutAt) return false;
  if (Date.now() - signedOutAt > SIGNED_OUT_TTL) {
    markSignedIn();
    return false;
  }
  return true;
}

/** 退出登出抑制期（由 `bindSession()` 成功时调用） */
export function markSignedIn(): void {
  signedOutAt = 0;
  try {
    window.sessionStorage.removeItem(SIGNED_OUT_KEY);
  } catch (err) {
    log.warn('sessionStorage 清除失败，仅保留内存标记', { err });
    /* 同上 */
  }
}

/**
 * 用后台会话静默换一份**本应用自己的** cookie（`sid_vault`）
 *
 * 正常路径不需要它：登录页用 `appName=vault` 走 oauth21，`bind-session` 直接
 * 下发 `sid_vault`。这里覆盖的是**另一条真实存在的路径** —— 用户先在后台
 * （`/admin/`）登录过，手上有 `sid_admin` 但没登录过藏宝阁。此时不该让人再输
 * 一次密码，拿现有后台会话换一份过来即可。
 *
 * [!] 一次文档加载里**只换一次**（`scoped` 标志 + `scoping` 共享 Promise）。
 *    理由不是省请求：`createSession` 会按 `(userId, appId, deviceType)` 顶掉同类型
 *    的旧会话，连换两次会把刚拿到的那份顶下线，表现成"刷新一下就掉线"。
 *    失败后不清 `scoped`，下一次页面导航可以再试。
 *
 * [!] 登出抑制期内直接返回 `false`，**连请求都不发**（见 `markSignedOut` 的注释）。
 *
 * @returns 是否拿到了本应用会话
 */
export function ensureAppSession(): Promise<boolean> {
  // 登出抑制期：静默换签会把用户刚退掉的会话原样重建，见 markSignedOut 的注释
  if (isSignedOut()) return Promise.resolve(false);
  if (scoped) return Promise.resolve(true);
  if (!scoping) {
    scoping = http
      .post(SCOPE_URL)
      .then(() => {
        scoped = true;
        return true;
      })
      .catch(() => false)
      .finally(() => {
        scoping = null;
      });
  }
  return scoping;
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
 * 调验证接口
 *
 * 端点与头名都取后端下发的 `verifyUrl` / `verifyHeader`，不硬编码：系统前缀一变，
 * 硬编码地址就会 404 —— 而那正是用户卡在验证里出不来的时刻。
 *
 * [!] `/api/auth/*` 是**共享系统**（`src/api/auth/system.json` 没有 `app_id`），
 *    所以本应用没有 `sid_auth` 也能通过：共享系统会把请求里实际存在的 `sid_*`
 *    全部列为候选（`context/cookie.js` 的 `sidCookieCandidates`）。
 *
 * @param payload 风险载荷
 */
export async function verifyRisk(payload: RiskPayload): Promise<void> {
  if (!payload.verifyToken) throw new Error('验证令牌缺失，请刷新页面重试');
  const headers: Record<string, string> = {};
  headers[payload.verifyHeader || 'x-verify-token'] = payload.verifyToken;
  // 复用同一实例：设备头注入、Cookie、401 收口都不再手搓一份
  await http.post(payload.verifyUrl || '/api/auth/v1/verify-challenge', {}, { headers });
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

    if (status === 401) {
      /*
       * 先换签，再跳登录。
       *
       * 401 在这里有两种完全不同的含义，混在一起处理就是"一进页面就跳登录"：
       *   ① **本应用还没有 cookie**（`sid_vault` 不存在）—— 首次访问、或后台换了
       *      账号。此时后台会话（`sid_admin`）是好的，换一份过来即可，不该打扰用户；
       *   ② **后台会话本身也没了** —— 换签会失败，这时才该去登录页。
       *
       * [!] 三个条件缺一不可：
       *   • `config.url !== SCOPE_URL` —— 换签请求自己 401 时不能再触发换签（死锁，
       *     见 `SCOPE_URL` 注释）；
       *   • `_scopeTried` —— 每条请求只试一次，防止"换签 → 401 → 换签"打转；
       *   • 换签失败仍落到下面的跳登录。
       */
      const isScopeCall = config?.url === SCOPE_URL;
      if (config && !isScopeCall && !config._scopeTried) {
        config._scopeTried = true;
        if (await ensureAppSession()) return http.request(config);
      }
      /*
       * 只跳一次：已标记过的请求不再触发跳转（它就是被 401 挡下的那一条），
       * 但仍旧按"登录失效"抛出，调用方据此静默 —— 不把跳转中的页面再涂一层错误。
       */
      if (!config?._retry) {
        if (config) config._retry = true;
        redirectToLogin();
      }
      throw new ApiError('登录已失效，正在跳转登录…', 401, 401, true);
    }

    const body = await readErrorBody(error);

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
        throw new ApiError('已取消人机验证，操作未执行', 403, 403);
      }
      throw new ApiError(
        stripCodePrefix(body?.message || '人机验证未生效，请刷新页面后重试'),
        403,
        403
      );
    }

    const message =
      body?.message ||
      (status === 0 ? '网络异常，请检查连接后重试' : `请求失败（HTTP ${status}）`);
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
export async function getPaginated<T>(
  url: string,
  params?: Record<string, unknown>
): Promise<PaginatedEnvelope<T>> {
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
export async function getEnvelope<T>(
  url: string,
  params?: Record<string, unknown>
): Promise<Envelope<T>> {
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

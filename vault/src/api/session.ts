/**
 * 会话接口
 *
 * 藏宝阁有自己的会话（`sid_vault`）、也有自己的 OAuth 客户端（`appName=vault`），
 * 但**没有自己的账号体系**：账号就是平台账号，本应用只负责把「当前是谁」读出来。
 *
 * 三条接口，各司其职：
 *   · `fetchMe`      读当前账号（`/api/vault/v1/me`，只认 `sid_vault`）；
 *   · `bindSession`  把 oauth21 下发的临时 `session_token` 换成 `sid_vault`；
 *   · `logout`       真正退出（销毁服务端会话，不只是清 cookie）。
 *
 * [!] `fetchMe` 走本应用自己的 `/me`（`/api/vault/v1/me`，只认 `sid_vault`），
 *    **不是** `/api/admin/v1/session/me`（后者只认后台的 `sid_admin`）。
 *    vault 与 `sid_admin` 无关，账号信息只从本应用会话读。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { get, post } from './http';

/**
 * 本应用在平台上的 `app_id`
 *
 * [!] 必须与 `src/app/vault/config.js` 的 `app_id` / `oauth_client.client_id` 一致。
 *    登出时要用它告诉服务端"退哪一把钥匙"——`/api/auth` 是共享系统，
 *    不带这个参数服务端无法知道要销毁哪个应用的会话；带上 `app=vault` 才会
 *    精确销毁 `sid_vault`，不会误伤其它应用的会话。
 */
const APP_ID = 'vault';

/**
 * 一条**本应用**的角色 = 会员等级档位（展示用，**不得**据此做权限判断）
 *
 * [!] 这是 `app_id='vault'` 的角色，不是平台全局角色。会员等级属于藏宝阁自己
 * （见后端 `src/app/vault/permission/roles.js`），别拿 GLOBAL 的 `*_vip` 当等级。
 */
export interface AppRole {
  code: string;
  name: string;
  /** 数值越大越高，后端按它倒序返回 */
  rankLevel: number;
}

/** 当前登录账号（只取展示需要的字段） */
export interface CurrentUser {
  id: number | null;
  uid?: string | null;
  username: string;
  email?: string;
  avatar?: string;
  /** 会话归属的应用（正常为 `vault`；用于排查"拿错了 cookie"） */
  appId?: string | null;
  /**
   * 本应用的会员等级档位（`Role.app_id='vault'`）
   *
   * [!] 这是**展示**字段，不是权限快照。藏宝阁没有权限码体系，
   *    任何 `appRoles.includes(...)` 形式的鉴权都是错的。
   */
  appRoles?: AppRole[];
  /** 会员等级 = `appRoles` 里 `rankLevel` 最高的那个；没有则 null */
  memberLevel?: AppRole | null;
  /** 是否允许管理模板（服务端计算，前端只作操作显隐） */
  canManageTemplates?: boolean;
  /** 兼容旧字段：后台 `/session/me` 的形状（本应用不再请求它，保留类型以复用组件） */
  roles?: string[];
  permissions?: string[];
  profile?: { nickname?: string; avatar?: string };
}

/** 读当前账号；失败由调用方 catch */
export function fetchMe(): Promise<CurrentUser> {
  return get<CurrentUser>('/api/vault/v1/me');
}

/**
 * 用临时 `session_token` 换本应用会话 Cookie
 *
 * [!] 请求体字段是 **snake_case 的 `session_token`**：后端
 *    `api/auth/v1/session.js` 直接 `const { session_token } = request.body`，
 *    传 camelCase 会得到 400「缺少 session_token」—— 而此时 oauth21 明明已经
 *    下发了凭证，很容易误判成"没拿到 token"。
 *
 * [!] 调用前必须先 `adoptDeviceId(deviceId)`：绑定请求即携带统一设备 ID，
 *    登录基准指纹与后续请求一致，否则会触发「设备环境变更」风控。
 *
 * @param sessionToken oauth21 postMessage 下发的临时凭证
 * @returns 绑定结果（`user` 为服务端确认的账号快照）
 */
/** `bind-session` 的返回形状（服务端确认的账号快照） */
export interface BindSessionResult {
  accountKey?: string | null;
  rememberMe?: boolean;
  user?: Partial<CurrentUser>;
}

export function bindSession(sessionToken: string): Promise<BindSessionResult> {
  return post<BindSessionResult>('/api/auth/v1/bind-session', { session_token: sessionToken });
}

/**
 * 退出登录 —— **真正**结束这次会话
 *
 * [!] 打的是共享认证系统的 `/api/auth/v1/logout`，**不是** `/api/auth/v1/clear-cookie`。
 *
 *    `clear-cookie` 只把浏览器里的 cookie 抹掉，服务端 Redis 会话、`user_sessions`
 *    逆索引、`session_tokens` 那一行全都还在。用户看着退出了，实际：
 *      · 刷新一下又被 `sid_vault` 认回同一个会话（"退不出去"）；
 *      · 「设备」页里这台机器一直显示活跃；
 *      · 会话并发名额被一个已经离开的标签页占着。
 *    这正是"退出登录都没完成"的全部内容。
 *
 * [!] 为什么这个端点在共享系统而不是 `/api/vault/v1/*`：`/api/auth` 不声明 `app_id`，
 *    是各应用共用的认证入口；带上 `app=vault` 后服务端会精确销毁 `sid_vault`
 *    这一份会话，不触碰 `sid_admin` 等其它应用的会话。
 *
 * 幂等：未登录时调用也返回成功（服务端 `requireLogin: false`），
 * 所以 401 之后调用它不会陷入"退不出去"的循环。
 *
 * [!] 请求体必须带 `app`：vault 与 `sid_admin` 无关，退出只销毁自己的 `sid_vault`。
 *    不带的话服务端无法定位要退哪一份会话。
 */
export function logout(): Promise<null> {
  return post<null>('/api/auth/v1/logout', { app: APP_ID });
}

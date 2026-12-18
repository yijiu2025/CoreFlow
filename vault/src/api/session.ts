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
import { get, post, VAULT_APP_ID } from './http';

/**
 * 本应用在平台上的 `app_id`
 *
 * [!] 必须与 `src/app/vault/config.js` 的 `app_id` / `oauth_client.client_id` 一致。
 *    登出时要用它告诉服务端"退哪一把钥匙"——`/api/auth` 是共享系统，
 *    不带这个参数服务端无法知道要销毁哪个应用的会话；带上 `app=vault` 才会
 *    精确销毁 `sid_vault`，不会误伤其它应用的会话。
 */
const APP_ID = VAULT_APP_ID;

/**
 * 当前登录账号（只取展示需要的字段）
 *
 * [!] 不含数据库主键 `id`：那是内部寻址键，前端对外一律用 `uid`（UUID）。
 */
export interface CurrentUser {
  uid?: string | null;
  username: string;
  email?: string;
  avatar?: string;
  /** 会话归属的应用（正常为 `vault`；用于排查"拿错了 cookie"） */
  appId?: string | null;
  /** 藏宝阁应用内昵称（vault_user_profiles.display_name）；空串 = 没设过 */
  displayName?: string;
  /** 兼容旧字段；新实现优先用顶层 displayName / avatar */
  profile?: { nickname?: string; avatar?: string };
}

/** 读当前账号；失败由调用方 catch */
export function fetchMe(): Promise<CurrentUser> {
  return get<CurrentUser>('/api/vault/v1/me');
}

/**
 * `/api/vault/v1/permissions` 的返回：当前会话的权限快照
 *
 * 扁平码表（不是 PBAC 对象），前端用 `matchPermission` 自行匹配，用于按钮显隐 /
 * 路由引导。真判定在后端 service 层复核。与 admin `/session/me` 的权限部分同构。
 */
/**
 * vault 自有会员等级（后端 /permissions 下发）
 *
 * 🔴 `lv` 是藏宝阁自己的会员等级序号（1/2/3），不是管理后台 IAM 的 rank_level（0-99 职级）。
 *    前端只渲染，绝不本地按 roles 再判一遍；创作者是附加身份，不占等级档位。
 */
export interface VaultMemberLevel {
  lv: number;
  name: string;
  tone: string;
}

/** 会员权益快照（后端 /permissions 下发，档位/配额/会员等级/到期） */
export interface VaultEntitlement {
  tier: 'public' | 'vip' | 'admin';
  maxItems: number;
  maxVisibility: string;
  memberLevel: VaultMemberLevel;
  /** 会员到期时间（ISO）；null = 永久/未知。真相源 IAM user_role.expire_at */
  memberExpiresAt: string | null;
}

export interface VaultPermissions {
  roles: string[];
  permissions: string[];
  entitlement?: VaultEntitlement;
}

/** 读当前会话权限快照；与 fetchMe 独立，互不阻塞 */
export function fetchPermissions(): Promise<VaultPermissions> {
  return get<VaultPermissions>('/api/vault/v1/permissions');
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

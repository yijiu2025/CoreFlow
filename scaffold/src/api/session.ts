/**
 * 会话与登录相关接口
 *
 * 登录不在这里：走 oauth21 `/mini-login` iframe（见 `composables/useSsoLogin`），
 * 拿到 `sessionToken` 后调 `/api/auth/v1/bind-session` 换 Cookie，再取 `/session/me`。
 *
 * @author yijiu2025
 * @since 2026-11-09
 */
import { get, post, put } from './http';
import type { CurrentUser, MenuNode, MyDeviceRow } from './types';

/** 当前用户信息（含角色与扁平权限码） */
export function fetchMe(): Promise<CurrentUser> {
  return get<CurrentUser>('/api/admin/v1/session/me');
}

/** 当前用户可见菜单树 */
export function fetchRoutes(): Promise<MenuNode[]> {
  return get<MenuNode[]>('/api/admin/v1/session/routes');
}

/**
 * 修改本人密码 / 首次设置密码
 *
 * @param oldPassword 原密码（已有密码时必传；验证码账号首次设密码传 undefined）
 * @param newPassword 新密码
 * @param emailCode 邮箱验证码（账号绑了邮箱时必传，见后端 `/session/password`）
 * @param captchaKey 发码时那张图形码的标识：邮箱码与它绑定，用码时要回传同一个
 */
export function changePassword(
  oldPassword: string | undefined,
  newPassword: string,
  emailCode?: string,
  captchaKey?: string
): Promise<null> {
  return put<null>('/api/admin/v1/session/password', { oldPassword, newPassword, emailCode, captchaKey });
}

/**
 * 保存个人偏好（外观五维）
 *
 * 自动保存用：合并语义，只传变化的键，不会覆盖其它偏好。
 */
export function savePreferences(payload: {
  accent?: string;
  theme?: string;
  mode?: 'system' | 'light' | 'dark';
  view?: string;
  bg?: string;
  density?: string;
  /**
   * 自定义模式的逐令牌覆盖（`{ '--mauth-panel-bg': '#fff' }`）
   *
   * **覆盖式**语义：传 `{}` 就是"全部还原"。与服务端其它键的合并语义不同 ——
   * 部分合并会导致"我清空了某项，换设备又回来了"。
   */
  overrides?: Record<string, string>;
}): Promise<Record<string, string>> {
  return put<Record<string, string>>('/api/admin/v1/session/preferences', payload);
}

/**
 * 保存后台内的展示身份（昵称 / 头像）
 *
 * 只影响后台，不动全局 `user_user.username / avatar`。
 * 传空串表示清除该字段（回落到全局值）。
 */
export function saveProfile(payload: {
  nickname?: string;
  avatar?: string;
}): Promise<{ nickname: string; avatar: string }> {
  return put<{ nickname: string; avatar: string }>('/api/admin/v1/session/profile', payload);
}

/**
 * 修改本人账号名
 *
 * 与昵称不同：账号名是登录凭据，改动必须显式提交（不自动保存），重名时后端返回
 * `DUPLICATE:账号名已被占用`。成功后**本会话仍有效**（会话按 uid 记账），
 * 但下次登录要用新账号名。
 *
 * @param username 新账号名
 * @returns 服务端确认的最终账号名
 */
export function updateUsername(username: string): Promise<{ username: string }> {
  return put<{ username: string }>('/api/admin/v1/session/username', { username });
}

/**
 * 发送密码重置链接
 *
 * 「邮件链接改密」方式：邮件里是一次性链接（30 分钟有效），点开后在新页面设置
 * 新密码，**不需要当前密码**。链接页面在登录应用（oauth21）里，这里只负责发信。
 * 服务端要求先通过图形验证（`captchaKey` 已被 `verify-captcha` 标记 verified）。
 *
 * @param email 收件邮箱
 * @param captchaKey 已通过校验的图形码标识
 */
export function sendResetLink(email: string, captchaKey: string): Promise<null> {
  return post<null>('/api/user/v1/send-reset-link', { email, captchaKey });
}

/**
 * 上传头像（multipart）
 *
 * 直接发 FormData：不手写 Content-Type，交给浏览器带 boundary —— 手写会把 boundary
 * 写死，服务端解析必失败。
 *
 * @param file 图片文件（JPG / PNG / WebP，≤2MB）
 * @returns 可访问的头像 URL
 */
export function uploadAvatar(file: File): Promise<{ avatar: string }> {
  const form = new FormData();
  form.append('file', file);
  return post<{ avatar: string }>('/api/admin/v1/session/avatar', form);
}

/** 退出登录（清 Cookie） */
export function logout(): Promise<null> {
  return post<null>('/api/admin/v1/session/logout');
}

/* ── 我的登录设备（自服务） ───────────────────────────────────
 *
 * 与用户管理里的设备页不是同一组接口：这里只能碰**自己**的设备，不需要
 * `admin:user:*` 权限；踢下线按设备行 id 走（列表里的设备码是打码值，不能用来匹配）。
 */

/** 我的登录设备（含已失效的历史行） */
export function myDevices(): Promise<{ devices: MyDeviceRow[]; total: number }> {
  return get('/api/user/v1/sessions/devices');
}

/**
 * 踢掉我的某一台设备
 *
 * @param id 设备行 id（`myDevices()` 返回的 `id`）
 * @returns `current` 为 true 表示踢的就是当前设备，会话已失效、需要重新登录
 */
export function kickMyDevice(
  id: number
): Promise<{ kicked: number; revoked: number; clearedRefresh: number; current: boolean }> {
  return post('/api/user/v1/sessions/kick-device', { id });
}

/** 退出其他所有设备（保留当前会话） */
export function kickOtherDevices(): Promise<{ kicked: number }> {
  return post('/api/user/v1/sessions/kick-all');
}

/**
 * 清理我的「已下线」设备记录
 *
 * 只删 `revoked = 1` 的历史行，不影响任何在线会话（后端按 userId 强制限定，
 * 不接受前端传用户 ID）。
 *
 * @returns 实际删除的记录数
 */
export function pruneMyRevokedDevices(): Promise<{ removed: number }> {
  return post('/api/user/v1/sessions/prune-revoked');
}

/**
 * 用临时 session_token 换取 sid/sid_r Cookie
 *
 * 🔴 请求体字段是 **snake_case 的 `session_token`**，不是 `sessionToken`：
 *    后端 `api/auth/v1/session.js` 里直接 `const { session_token } = request.body`，
 *    传 camelCase 会得到 400「缺少 session_token」——而此时网络面板里
 *    oauth21 明明已经下发了 session_token，很容易误判成"凭证没拿到"。
 *    firewall 的 `bindSession` 也是 snake_case，两边必须一致。
 *
 * 🔴 调用前必须先 `adoptDeviceId(deviceId)`：绑定请求即携带统一设备 ID，
 *    登录基准指纹与后续请求一致，否则会触发「设备环境变更」风控。
 *
 * @param sessionToken oauth21 postMessage 下发的临时凭证
 * @returns 绑定结果（含 accountKey / rememberMe / user）
 */
export function bindSession(sessionToken: string): Promise<{
  accountKey?: string;
  rememberMe?: boolean;
  user?: Partial<CurrentUser>;
}> {
  return post('/api/auth/v1/bind-session', { session_token: sessionToken });
}

/* ── 我的操作日志（自助） ───────────────────────────────────────
 *
 * 与管理端的 `/api/admin/v1/oper-logs` 不是同一个接口：那条要 `admin:log:read` 且叠数据范围，
 * 这条只认会话里的 userId —— 请求里带 `userId` 也不会生效。字段是后端
 * `normalizeOperRow` 的 snake_case 口径（`cost_ms` / `created_at` / `status`）。
 */

/** 我的操作日志行 */
export interface MyLogRow {
  id: number;
  module: string;
  action: string;
  method: string;
  path: string;
  cost_ms: number;
  ip: string;
  device_id: string;
  user_agent: string;
  /** 详情 JSON 原文（后端已保证不再二次转义） */
  detail: string;
  /** 1 = 成功，0 = 失败 */
  status: number;
  created_at: string;
}

/** 我的操作日志查询参数 */
export interface MyLogQuery {
  pageNum?: number;
  pageSize?: number;
  /** 关键词：动作 / IP / 模块 / 设备码（后端同一条 OR） */
  keyword?: string;
  startTime?: string;
  endTime?: string;
}

/**
 * 查询我自己的操作记录
 *
 * @param params 分页与筛选
 * @returns 分页结果
 */
export function myLogs(params: MyLogQuery = {}): Promise<{
  rows: MyLogRow[];
  total: number;
  pageNum: number;
  pageSize: number;
}> {
  /*
   * 逐字段列出来而不是整个 `params` 传进去：`get()` 的参数是
   * `Record<string, unknown>`，接口类型没有索引签名，直接传会被 TS 拒。
   * 顺带也把"能传哪些筛选项"钉在调用点上 —— 后端本来就只认这几个键。
   */
  return get('/api/admin/v1/my-logs', {
    pageNum: params.pageNum,
    pageSize: params.pageSize,
    keyword: params.keyword,
    startTime: params.startTime,
    endTime: params.endTime
  });
}

/**
 * 平台自服务接口（个人中心用）
 *
 * 这一组打的是 `/api/user/v1/*` —— **共享系统**，不是 `/api/vault/*`。
 * 为什么不用藏宝阁自己的命名空间：账号是平台账号（藏宝阁没有账号体系），
 * 资料、头像、登录设备都是"人"的属性，不属于任何一个库。共享系统在服务端
 * 对 `sid_*` 全候选，`sid_vault` 一样能认出来，所以不需要额外换签。
 *
 * [!] 头像上传是 multipart，字段名 `file`；服务端 `request.file()` 取第一个文件。
 *    手写 `Content-Type` 会丢掉 boundary，必须交给浏览器（见 `upload()`）。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import { get, post, put, upload } from './http';

/** 平台账号资料（`GET /api/user/v1/profile` 的形状） */
export interface UserProfile {
  uid: string;
  /** 展示名（也是登录时可能被用来找人的名字，见后端 `updateProfile` 注释） */
  username: string;
  /** 相对路径（`/user/avatars/...`），同源直接当 `src` 用 */
  avatar: string;
  email: string;
  phone: string | null;
  gender: number | null;
  age: number | null;
  city: string;
  bio: string;
  personal_id: string;
}

/**
 * 一台登录设备（`GET /api/user/v1/sessions/devices` 的一行）
 *
 * [!] `deviceId` 是**打码值**，只能显示不能当键；踢设备要用 `id`（行主键）。
 */
export interface DeviceRow {
  id: number;
  /** 会话归属应用（`vault` / `admin` …） */
  appId: string;
  deviceId: string;
  ip: string;
  userAgent: string;
  lastActive: string;
  revoked: boolean;
  /** 服务端判定：Redis 里已经没有对应会话了（历史残留） */
  stale: boolean;
  isCurrent: boolean;
}

/** 踢设备的结果 */
export interface KickResult {
  kicked: number;
  revoked: number;
  clearedRefresh: number;
  current: boolean;
}

/** 读自己的资料 */
export function fetchProfile(): Promise<UserProfile> {
  return get<UserProfile>('/api/user/v1/profile');
}

/**
 * 改自己的资料
 *
 * 只传要改的字段：后端按 `allowedFields` 白名单逐个挑，
 * 不传的字段保持不动 —— 传空对象等于一次空写。
 */
export function updateProfile(fields: Partial<Pick<UserProfile, 'username' | 'avatar' | 'bio'>>): Promise<UserProfile> {
  return put<UserProfile>('/api/user/v1/update', fields);
}

/** 换头像（≤5MB，服务端会裁成方形并删旧文件） */
export function uploadAvatar(file: File): Promise<{ avatar: string }> {
  const form = new FormData();
  form.append('file', file);
  return upload<{ avatar: string }>('/api/user/v1/avatar', form);
}

/** 我的登录设备（含历史残留行，前端自己按 `stale` 过滤） */
export function fetchDevices(): Promise<{ devices: DeviceRow[]; total: number }> {
  return get<{ devices: DeviceRow[]; total: number }>('/api/user/v1/sessions/devices');
}

/**
 * 踢掉某一台设备
 *
 * @param id 设备**行 id**（不是 `deviceId`，那个是打码值）
 */
export function kickDevice(id: number): Promise<KickResult> {
  return post<KickResult>('/api/user/v1/sessions/kick-device', { id });
}

/** 踢掉除当前设备外的所有会话 */
export function kickOtherSessions(): Promise<{ kicked: number }> {
  return post<{ kicked: number }>('/api/user/v1/sessions/kick-all', {});
}

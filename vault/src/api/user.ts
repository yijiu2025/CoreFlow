/**
 * 平台自服务接口（个人中心「账号资料」用）
 *
 * 这一组打的是 `/api/user/v1/*` —— **共享系统**，不是 `/api/vault/*`。
 * 为什么不用藏宝阁自己的命名空间：账号是平台账号（藏宝阁没有账号体系），
 * 昵称与头像都是"人"的属性，不属于任何一个库。共享系统在服务端
 * 对 `sid_*` 全候选，`sid_vault` 一样能认出来，不需要后台会话。
 *
 * [!] 这里**只保留资料（昵称/头像）与邮箱的读写**。设备列表 / 下线设备一律
 *    走 vault 自己的 `/api/vault/v1/devices`（数据存 vault_devices），
 *    绝不读共享 `/user/v1/sessions/*` —— 那会拉全平台设备再前端过滤，越权且串味。
 *    `bio/city/gender/age/personal_id` 是别的 app 写入共享 User 表的真实资料，
 *    vault 既不读也不写（见 `VaultEditableProfileField`）。
 *
 * [!] 头像上传是 multipart，字段名 `file`；服务端 `request.file()` 取第一个文件。
 *    手写 `Content-Type` 会丢掉 boundary，必须交给浏览器（见 `upload()`）。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import { get, put, upload } from './http';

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
  /** ⚠️ 其他 app（pose_craft 等）写入的真实资料，vault 不读不写，仅如实描述接口形状 */
  bio: string;
  personal_id: string;
}

/**
 * vault 允许修改的字段
 *
 * [!] 只开放 `username`。平台 `User` 表是**多应用共享**的，`bio` / `city` /
 *    `gender` / `age` / `personal_id`（pose_craft_xxx）是别的 app 写入的真实资料。
 *    vault 若开放这些字段，等于从藏宝阁改掉用户在另一个 app 的档案 —— 跨应用串味。
 *    头像走专门的 multipart 接口（`uploadAvatar`），不在这里。
 */
export type VaultEditableProfileField = 'username';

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
export function updateProfile(fields: Partial<Pick<UserProfile, VaultEditableProfileField>>): Promise<UserProfile> {
  return put<UserProfile>('/api/user/v1/update', fields);
}

/** 换头像（≤5MB，服务端会裁成方形并删旧文件） */
export function uploadAvatar(file: File): Promise<{ avatar: string }> {
  const form = new FormData();
  form.append('file', file);
  return upload<{ avatar: string }>('/api/user/v1/avatar', form);
}

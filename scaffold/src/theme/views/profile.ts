/**
 * 个人设置页面域声明（page: profile）+ 「版式契约」
 *
 * 与 oauth21 的 `views/login.ts` 同一机制：`defineThemePage({ page })` 一次声明，
 * 即把本页注册进页面域（`<ThemeView>` 的 `page` 依赖）。
 *
 * 这一页只管**个人资料**（昵称 / 头像 / 登录设备）。外观那三档（背景 / 颜色 / 版式）
 * 收在独立页面 `views/settings/Theme.vue`，这里只留一个入口 —— 三档各有长列表，
 * 平铺在这里会把整页顶得非常长。
 *
 * @author yijiu2025
 * @since 2026-11-15
 */
import type { ComputedRef, Ref } from 'vue';
import { defineThemePage } from 'skinsuite/vue';
import type { MyDeviceRow } from '@/api/types';

/** 个人设置版式上下文（版式只读它） */
export interface ProfileViewContext {
  /** 顶栏 / 头像兜底用的账号名（**已保存**的值） */
  userName: string;
  /**
   * 账号名（登录凭据，可改）
   *
   * 与昵称的分工必须讲清：昵称是显示名、随便改；账号名是登录用的唯一标识，
   * 改完下次登录要用新名字。所以它**不自动保存**，必须显式提交，重名由服务端判定。
   */
  username: Ref<string>;
  /** 账号名输入草稿（未提交） */
  usernameDraft: Ref<string>;
  /** 提交失败的错误（格式不对 / 重名） */
  usernameError: Ref<string>;
  /** 刚保存成功（一次性提示） */
  usernameSaved: Ref<boolean>;
  /** 草稿是否与已保存值不同（决定保存按钮可用性） */
  usernameDirty: ComputedRef<boolean>;
  savingUsername: Ref<boolean>;
  submitUsername: () => Promise<void>;
  /** 昵称（自动保存） */
  nickname: Ref<string>;
  avatar: Ref<string>;
  /** 头像地址失效（裂图 → 走首字母兜底） */
  avatarBroken: Ref<boolean>;
  profileState: Ref<'idle' | 'saving' | 'saved' | 'error'>;
  profileError: Ref<string>;
  /** 隐藏的文件选择框（点「更换头像」时由版式触发 click） */
  fileInput: Ref<HTMLInputElement | null>;
  uploading: Ref<boolean>;
  avatarError: Ref<string>;
  /** 登录设备 */
  devices: Ref<MyDeviceRow[]>;
  devicesLoading: Ref<boolean>;
  devicesError: Ref<string>;
  deviceNotice: Ref<string>;
  /** 正在踢的设备 id */
  kicking: Ref<number | null>;
  kickingAll: Ref<boolean>;
  showRevoked: Ref<boolean>;
  pruning: Ref<boolean>;
  activeDevices: ComputedRef<MyDeviceRow[]>;
  revokedDevices: ComputedRef<MyDeviceRow[]>;
  visibleDevices: ComputedRef<MyDeviceRow[]>;
  onPickAvatar: (event: Event) => Promise<void>;
  clearAvatar: () => Promise<void>;
  isRevoked: (row: MyDeviceRow) => boolean;
  deviceKind: (row: MyDeviceRow) => string;
  uaSummary: (ua: string | null) => string;
  when: (iso: string | null) => string;
  kickDevice: (row: MyDeviceRow) => Promise<void>;
  kickOthers: () => Promise<void>;
  pruneRevoked: () => Promise<void>;
}

/** 页面域声明（`<ThemeView page="profile">` 依赖它） */
defineThemePage({ page: 'profile' });

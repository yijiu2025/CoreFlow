/**
 * 个人中心页面域声明（page: me）+ 「版式契约」
 *
 * 这一页只有三件事：我是谁（资料）、我在哪些设备上登录着、怎么离开。
 * 权限判定一概不在这里。账号身份只取 `/me` 的纯账号字段；角色/权限族信息由
 * `/permissions` 单独下发（`session.hasPermission`），与本页资料展示无关。
 *
 * [!] 设备行的键是 `id`（行主键），不是 `deviceId`（打码值，拿去踢永远踢不动）。
 *    容器负责把两者分开：版式只拿 `id` 去调 `kick(row)`。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import type { ComputedRef, Ref } from 'vue';
import { defineThemePage } from 'skinsuite/vue';

/**
 * 一台登录过藏宝阁的设备（数据只来自 vault 自己的 `/devices`）
 *
 * [!] 不含完整设备码，只有打码值 `maskedId`；行 `id` 用于下发下线指令。
 */
export interface MeDevice {
  id: number;
  /** 打码设备码（只用于辨认，不用于请求） */
  maskedId: string;
  ip: string;
  /** 最近活跃（已格式化成"3 小时前"这类可读文本） */
  lastActive: string;
  isCurrent: boolean;
}

/** 个人中心版式上下文 */
export interface MeViewContext {
  loading: Ref<boolean>;
  busy: Ref<boolean>;
  error: Ref<string>;
  /** 一次性成功提示（保存成功、已踢出…），由容器负责清空 */
  notice: Ref<string>;

  /** 头像地址（空串 ⇒ 版式画首字圆牌） */
  avatarUrl: ComputedRef<string>;
  avatarInitial: ComputedRef<string>;
  /** 邮箱（只读展示；空则不渲染那一行） */
  email: ComputedRef<string>;
  /** 会员等级（后端 /permissions 下发，展示用） */
  memberLevelName: ComputedRef<string>;
  /** vault 自有会员等级序号（1/2/3），不是 IAM rank_level */
  memberLevelLv: ComputedRef<number>;
  /** 创作者附加身份（持条目写码），与等级正交 */
  isCreator: ComputedRef<boolean>;

  /** 昵称草稿 */
  name: Ref<string>;
  /** 草稿与服务端是否不一致（决定保存按钮是否可用） */
  dirty: ComputedRef<boolean>;

  devices: ComputedRef<MeDevice[]>;
  devicesLoading: Ref<boolean>;
  /**
   * 是否把设备卡提到最前（`?tab=devices`）
   *
   * 入口在顶栏浮层的「登录设备」那一项。窄屏两块是上下堆的，默认资料卡在上，
   * 从那个入口进来却要先跨过整张资料卡才能看到设备 —— 所以窄屏时把它提到第一块。
   * 宽屏两块并排，都在首屏，不需要重排。
   */
  leadWithDevices: ComputedRef<boolean>;

  saveProfile: () => Promise<void>;
  pickAvatar: (file: File) => Promise<void>;
  /** 踢掉一台设备（`row.id` 是行主键） */
  kick: (row: MeDevice) => Promise<void>;
  /** 踢掉除本机外的全部会话 */
  kickOthers: () => Promise<void>;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

/** 页面域声明 */
defineThemePage({ page: 'me' });

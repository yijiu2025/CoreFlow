<script setup lang="ts">
/**
 * 应用外壳（**父布局路由的宿主**）
 *
 * 只做四件事：
 *   ① 判设备（`useRenderDevice`）；
 *   ② 拉会话（登录页独立于本壳之外，自己拉）；
 *   ③ 把"数据从哪来、点了去哪"算成 ctx（契约见 `theme/views/shell.ts`）；
 *   ④ `<ThemeScope page="library">` 锚定配色，再用 `<ThemeView page="shell">` 交给主题包版式。
 *
 * 顶栏 / 导航 / 账号卡 / 明暗 / 退出的 DOM 与样式**不在这里** —— 它们是版式，住在
 * `theme/themes/<包>/<设备>/shell/index.vue`（与 scaffold 的 `admin` 壳同构）。
 * 桌面版式画顶栏，手机版式自己决定导航形态（tab / 抽屉 / 别的都行）；本文件一行布局
 * CSS 都没有，也不 import vue-router 的 RouterLink。
 *
 * 🔴 **不预设手机导航结构**：宿主只给通用数据（routeName / title / nav / 跳转回调），
 *    "手机有哪几档、什么算根页、谁高亮"全交给手机版式从 routeName 自己算 —— 重新设计
 *    手机导航只改版式文件，不再动本文件。
 *
 * === 为什么是父布局路由 ===
 * 路由表里 `/login` 独立在外，`/` 挂本组件作父布局，内容页是它的 children。
 * `<RouterView>` 通过 ctx.content 交给版式渲染：版式与本组件处在**同一嵌套深度**，
 * 两处各写一个 `<RouterView>` 会把当前页渲染两遍 —— 所以只由本组件造一次组件给版式。
 *
 * === 配色作用域为什么锚在 library ===
 * 藏宝阁的 token 只声明在 `library` 页下（壳页）。这里用 `<ThemeScope page="library">`
 * 锚定配色，shell 版式与所有内容页都用 `scope="inherit"` 沿用这套 token —— 给 shell
 * 单开 colors 会让全站 token 被清空（见 library.ts / ThemeView 的 scope 注释）。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, defineComponent, h, markRaw, onMounted, reactive, ref } from 'vue';
import { RouterView, useRoute, useRouter } from 'vue-router';
import { ThemeScope, ThemeView } from 'skinsuite/vue';
import type { Component } from 'vue';
import { useThemeStore } from '@/stores/theme';
import { useSessionStore } from '@/stores/session';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import {
  fetchDevices,
  kickDevice,
  kickOtherDevices,
  updateVaultDisplayName,
  uploadVaultAvatar,
  vaultAvatarUrl,
  type VaultDevice
} from '@/api/vault';
import { relativeTime } from '@/utils/format';
import { COLLECTION_MANAGE_CODES, TEMPLATE_MANAGE_CODES } from '@/utils/permission';
import { createLogger } from 'wb-logkit';
import type { ShellAccountDevice, ShellViewContext } from '@/theme/views/shell';

const log = createLogger('vault:shell-account');

const theme = useThemeStore();
const session = useSessionStore();
const route = useRoute();
const router = useRouter();
const device = useRenderDevice();

/**
 * 桌面顶栏的平级入口
 *
 * 桌面顶栏的三个平级入口（`spec` 入库规范页已下线，不再保留入口）。
 * `me` 不在桌面顶栏里（入口在账号卡）—— 手机端导航是**另一套设计**，由手机版式
 * 自己声明，不在这里出现。
 *
 * 权限：`collections` / `templates` 对管理员（vault_admin，超管进本应用自动追加）、
 * 对应写码持有者与创作者（vault:item:write）可见 —— 故用 `permissions`（任一命中）。
 */
const NAV: ReadonlyArray<{
  name: string;
  label: string;
  to: string;
  /** 进入该入口所需权限码（任一命中即可）；未声明则对所有登录用户可见 */
  permission?: string;
  permissions?: readonly string[];
}> = [
  { name: 'library', label: '库浏览', to: '/' },
  {
    name: 'collections',
    label: '集合树',
    to: '/collections',
    permissions: COLLECTION_MANAGE_CODES
  },
  {
    name: 'templates',
    label: '模板管理',
    to: '/templates',
    permissions: TEMPLATE_MANAGE_CODES
  }
];

/** 当前路由归属的导航项（详情页归到库浏览；上传页不属于任何视图，不点亮） */
const activeName = computed(() => (route.name === 'item' ? 'library' : String(route.name ?? '')));

/**
 * 单个导航项是否对当前会话可见：无权限要求恒可见；声明的码任一命中即可。
 *
 * 匹配语义与后端 access.service.js#hasCode 同源；这里只做显隐，不是安全边界
 * ——就算硬闯路由，页面里的写操作仍会被后端挡住。
 */
function navVisible(item: (typeof NAV)[number]): boolean {
  if (item.permission && !session.hasPermission(item.permission)) return false;
  if (item.permissions && !session.hasAnyPermission(item.permissions)) return false;
  return true;
}

/** 可见导航：按 /permissions 下发的码表过滤（只读入口无权限要求，恒可见）。 */
const visibleNav = computed(() => NAV.filter(navVisible));

/** 当前页标题（版式标题栏中间显示；路由 meta 缺则由版式回落） */
const title = computed(() => (route.meta.title as string | undefined) || '藏宝阁');

/** 明暗意图 → 分段控件的标签 */
const MODES = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '明' },
  { value: 'dark', label: '暗' }
] as const;

/** 库归属文案：正常是 `vault`；不是的话直接显原值，便于发现"拿错了 cookie" */
const ownerLabel = computed(() => (session.appId === 'vault' ? '藏宝阁' : session.appId));

/** 跳转导航（版式不 import vue-router，品牌/导航都走这里） */
function navigate(to: string): void {
  void router.push(to);
}

/**
 * 返回上一屏（通用回调；版式自己决定何时显示返回按钮）
 *
 * 有历史就退一格；深链进来没有历史时回填库浏览 —— 否则按了返回原地不动，
 * 用户会以为按钮坏了。
 */
function back(): void {
  if (window.history.state?.back) {
    router.back();
    return;
  }
  void router.replace({ name: 'library' });
}

/** 去上传页（主操作，版式自行决定放在哪） */
function goCreate(): void {
  void router.push({ name: 'new' });
}

/**
 * 去个人中心（tab=devices 时把设备卡提到第一块）
 */
function goMe(tab?: 'devices'): void {
  void router.push(tab ? { name: 'me', query: { tab } } : { name: 'me' });
}

/**
 * 退出登录（服务端销毁会话后再跳登录）
 *
 * [!] `await` 不能省：session.logout() 里先打 `/api/auth/v1/logout`（销毁 Redis 会话、
 *    清 `user_sessions` 逆索引、写 `SessionLog(LOGOUT)`），回来才清本地缓存。
 *    不等就跳页，请求还在飞，用户看到的"已退出"是假的。
 *    接口失败也照样跳登录页（logout() 内部已 reset()）。
 */
async function goLogout(): Promise<void> {
  await session.logout();
  await router.replace({ name: 'login' });
}

/** 切换明暗（包装一层把版式传来的 string 收窄到 ThemeMode） */
function setMode(mode: string): void {
  if (mode === 'system' || mode === 'light' || mode === 'dark') theme.setMode(mode);
}

/* ── 设置弹窗「个人中心 / 登录设备」二级面板 ─────────────────────────
 * 宿主侧的账号数据与动作：版式只读这些字段、只调这些回调。
 *
 * 🔴 头像与昵称**全部走 vault 自己的名字空间**，不碰共享 `/user/v1/*`：
 *    · 昵称 → /api/vault/v1/profile（写 vault_user_profiles.display_name）
 *    · 头像 → /api/vault/v1/avatar（落 storage/vault/u/<userId>/，鉴权下发）
 *    · 账号基础字段（uid/email/登录名）→ 复用 session 的 /me 快照
 *    · 设备 → vault /devices
 * 这里独立维护一份轻量状态，避免为弹窗引入路由页面级的复杂度。
 */
const accName = ref('');
const accRows = ref<VaultDevice[]>([]);
const accProfileLoading = ref(false);
const accDevicesLoading = ref(false);
const accBusy = ref(false);
const accError = ref('');
const accNotice = ref('');
/** 头像版本戳：换头像后 ++，让 <img src> 的 URL 变化，绕开浏览器缓存 */
const accAvatarVersion = ref(0);
/** 已加载过就不重复拉（打开面板幂等）；保存后由动作内部刷新 */
const accProfileLoaded = ref(false);
const accDevicesLoaded = ref(false);

const accDirty = computed(() => accName.value.trim() !== (session.displayName === '我的库' ? '' : session.displayName));
/** vault 头像接口 URL（带版本戳强制刷新）；未设过时回落 session 里的头像 */
const accAvatarUrl = computed(() => (session.avatar ? vaultAvatarUrl(accAvatarVersion.value) : ''));
const accAvatarInitial = computed(() =>
  (accName.value || session.displayName || '藏').trim().slice(0, 1).toUpperCase()
);
const accEmail = computed(() => session.email || '');
const accUid = computed(() => session.uid || '');
const accDevices = computed<ShellAccountDevice[]>(() =>
  accRows.value.map(row => ({
    id: row.id,
    maskedId: row.maskedId || '未知设备',
    ip: row.ip || '—',
    lastActive: relativeTime(row.lastActive),
    isCurrent: row.isCurrent
  }))
);

function accClearMessages(): void {
  accError.value = '';
  accNotice.value = '';
}

async function accLoadProfile(): Promise<void> {
  if (accProfileLoading.value || accProfileLoaded.value) return;
  accProfileLoading.value = true;
  try {
    // 刷新 /me 拿到最新 displayName / avatar（都是 vault 自己的口径）
    await session.load(true);
    accName.value = session.displayName === '我的库' ? session.accountName || '' : session.displayName;
    accProfileLoaded.value = true;
  } catch (err) {
    accError.value = err instanceof Error ? err.message : '资料读取失败';
    log.warn('读取资料失败', err);
  } finally {
    accProfileLoading.value = false;
  }
}

async function accLoadDevices(): Promise<void> {
  if (accDevicesLoading.value || accDevicesLoaded.value) return;
  accDevicesLoading.value = true;
  try {
    accRows.value = await fetchDevices();
    accDevicesLoaded.value = true;
  } catch (err) {
    accError.value = err instanceof Error ? err.message : '设备列表读取失败';
    log.warn('读取登录设备失败', err);
  } finally {
    accDevicesLoading.value = false;
  }
}

async function accSaveProfile(): Promise<void> {
  const trimmed = accName.value.trim();
  if (!trimmed) {
    accError.value = '昵称不能为空';
    return;
  }
  accClearMessages();
  accBusy.value = true;
  try {
    await updateVaultDisplayName(trimmed);
    await session.load(true); // 顶栏称呼同步刷新
    accName.value = session.displayName || trimmed;
    accNotice.value = '资料已保存';
  } catch (err) {
    accError.value = err instanceof Error ? err.message : '保存失败';
  } finally {
    accBusy.value = false;
  }
}

async function accPickAvatar(file: File): Promise<void> {
  accClearMessages();
  accBusy.value = true;
  try {
    await uploadVaultAvatar(file);
    accAvatarVersion.value += 1; // URL 变一次，<img> 立刻重载新图
    await session.load(true); // 顶栏头像同步刷新
    accNotice.value = '头像已更新';
  } catch (err) {
    accError.value = err instanceof Error ? err.message : '头像上传失败';
  } finally {
    accBusy.value = false;
  }
}

async function accKickDevice(id: number): Promise<void> {
  const row = accRows.value.find(r => r.id === id);
  const label = row?.isCurrent ? '当前这台' : `「${row?.maskedId || '该'}」`;
  if (!window.confirm(`${label}设备会立刻退出藏宝阁，需要重新登录才能继续。`)) return;
  accClearMessages();
  accBusy.value = true;
  try {
    const result = await kickDevice(id);
    accRows.value = accRows.value.filter(r => r.id !== id);
    if (result.current) await session.load(true);
    accNotice.value = result.current ? '当前设备已下线' : '设备已下线';
  } catch (err) {
    accError.value = err instanceof Error ? err.message : '下线失败';
  } finally {
    accBusy.value = false;
  }
}

async function accKickOthers(): Promise<void> {
  if (!window.confirm('将下线除当前设备外的所有登录设备，需要重新登录才能继续。')) return;
  accClearMessages();
  accBusy.value = true;
  try {
    const result = await kickOtherDevices();
    accRows.value = accRows.value.filter(r => r.isCurrent);
    accNotice.value = `已下线 ${result.kicked} 台设备`;
  } catch (err) {
    accError.value = err instanceof Error ? err.message : '下线失败';
  } finally {
    accBusy.value = false;
  }
}

/**
 * 路由内容组件
 *
 * 由宿主造这个组件而不是让版式自己写 `<RouterView>`：版式与 AppShell 处在**同一嵌套
 * 深度**（都挂在这一层路由记录下），两处各写一个会把当前页渲染两遍。做成组件当 ctx
 * 传下去，深度只算一次。
 */
const RouteContent = defineComponent({
  name: 'VaultRouteContent',
  setup: () => () => h(RouterView)
}) as unknown as Component;

/** 壳上下文（版式只读它；换账号 / 换路由 / 换明暗都会重算） */
const ctx = reactive<ShellViewContext>({
  get routeName() {
    return String(route.name ?? '');
  },
  get title() {
    return title.value;
  },
  get nav() {
    return visibleNav.value;
  },
  get activeName() {
    return activeName.value;
  },
  /** 权限判定（/permissions 码表，仅作入口/按钮显隐；真判定在后端） */
  hasPermission(code: string) {
    return session.hasPermission(code);
  },
  /** 多个权限码任一命中（OR，如集合树 = collection:write 或 item:write） */
  hasAnyPermission(codes: readonly string[]) {
    return session.hasAnyPermission(codes);
  },
  modes: MODES,
  get mode() {
    return String(theme.mode);
  },
  get displayName() {
    return session.displayName;
  },
  get accountName() {
    return session.accountName;
  },
  get avatar() {
    return session.avatar;
  },
  get initial() {
    return session.initial;
  },
  get email() {
    return session.email;
  },
  get memberLevelName() {
    return session.memberLevelName;
  },
  get memberLevelLv() {
    return session.memberLevelLv;
  },
  get memberBadgeTone() {
    return session.memberBadgeTone;
  },
  get isCreator() {
    return session.isCreator;
  },
  get memberDaysLeft() {
    return session.memberDaysLeft;
  },
  get ownerLabel() {
    return ownerLabel.value;
  },
  get loggingOut() {
    return session.loggingOut;
  },
  account: {
    get profileLoading() {
      return accProfileLoading.value;
    },
    get devicesLoading() {
      return accDevicesLoading.value;
    },
    get busy() {
      return accBusy.value;
    },
    get error() {
      return accError.value;
    },
    get notice() {
      return accNotice.value;
    },
    get uid() {
      return accUid.value;
    },
    get name() {
      return accName.value;
    },
    get dirty() {
      return accDirty.value;
    },
    get avatarUrl() {
      return accAvatarUrl.value;
    },
    get avatarInitial() {
      return accAvatarInitial.value;
    },
    get email() {
      return accEmail.value;
    },
    get devices() {
      return accDevices.value;
    },
    loadProfile: accLoadProfile,
    loadDevices: accLoadDevices,
    setName(value: string) {
      accName.value = value;
    },
    saveProfile: accSaveProfile,
    pickAvatar: accPickAvatar,
    kickDevice: accKickDevice,
    kickOthers: accKickOthers,
    clearNotice: accClearMessages
  },
  navigate,
  back,
  goCreate,
  goMe,
  goLogout,
  setMode,
  content: markRaw(RouteContent)
});

onMounted(() => {
  // 会话已由 bootstrap 探活注入 store，这里不再重复拉 /me。
  // 保留 load() 调用只为兼容"直接进入受保护页"的边界（守卫放行时 status 已 ready，命中缓存立即返回）。
  void session.load();
});
</script>

<template>
  <div class="shell-root">
    <!-- 配色作用域锚点：壳版式与内容页都沿用这套 token -->
    <ThemeScope page="library" :device="device">
      <ThemeView page="shell" :device="device" :ctx="ctx" scope="inherit" />
    </ThemeScope>
  </div>
</template>

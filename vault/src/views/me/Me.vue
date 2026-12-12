<script setup lang="ts">
/**
 * 个人中心 —— 业务容器
 *
 * 三件事：我是谁（头像 / 昵称 / 简介）、我在哪些设备上登录着、怎么离开。
 * 数据全部来自平台自服务接口（`/api/user/v1/*`）：账号是平台账号，
 * 藏宝阁没有自己的账号体系，所以这里不做任何本地副本。
 *
 * [!] 设备行的键是 `id`（行主键），不是 `deviceId`（打码值）。
 *    拿打码值去踢，服务端按完整设备码比对，恒不相等 —— 表现为"点了没反应"。
 *
 * [!] 保存资料后要 `session.load(true)`：顶栏的称呼/头像都在那个 store 里，
 *    不重取的话页面上改了、右上角还是旧名字，看起来像没保存。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import { useSessionStore } from '@/stores/session';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import {
  fetchDevices,
  fetchProfile,
  kickDevice,
  kickOtherSessions,
  updateProfile,
  uploadAvatar,
  type DeviceRow,
  type UserProfile
} from '@/api/user';
import { relativeTime } from '@/utils/format';
import { createLogger } from 'wb-logkit';
import type { MeDevice, MeViewContext } from '@/theme/views/me';

const log = createLogger('vault:me');

const router = useRouter();
const route = useRoute();
const session = useSessionStore();
const device = useRenderDevice();

/**
 * 应用显示名
 *
 * 只列"用户可能在设备列表里看见的"几个。缺映射时直接显示 `appId` —— 那时
 * 更重要的是让人看出"这是个没见过的应用"，而不是给它编一个好听的名字。
 */
const APP_LABELS: Record<string, string> = {
  vault: '藏宝阁',
  admin: '管理后台',
  oauth21: '统一登录'
};

const profile = ref<UserProfile | null>(null);
const loading = ref(true);
const busy = ref(false);
const error = ref('');
const notice = ref('');

/** 昵称 / 简介草稿（保存前不动服务端） */
const name = ref('');
const bio = ref('');

const rows = ref<DeviceRow[]>([]);
const devicesLoading = ref(false);

/** 头像：资料页拿到的优先（刚换完要立刻生效），否则用会话里的 */
const avatarUrl = computed(() => profile.value?.avatar || session.avatar || '');
const avatarInitial = computed(() => (name.value || session.displayName || '藏').trim().slice(0, 1).toUpperCase());
const email = computed(() => profile.value?.email || session.email || '');
const memberLevelName = computed(() => session.memberLevelName);
const memberLevelRank = computed(() => session.memberLevelRank);

/** 草稿是否偏离服务端（决定保存按钮可用性） */
const dirty = computed(
  () => name.value !== (profile.value?.username ?? '') || bio.value !== (profile.value?.bio ?? '')
);

/**
 * 从「登录设备」入口进来（`?tab=devices`）：窄屏把设备卡提到第一块
 *
 * 入口在顶栏浮层。窄屏两块是上下堆的，默认资料卡在上 —— 从那个入口点进来
 * 却要先跨过整张资料卡才看到设备，等于入口没生效。宽屏并排、都在首屏，不重排。
 */
const leadWithDevices = computed(() => route.query.tab === 'devices');

/**
 * 只渲染"此刻真的在线"的行：`revoked` 是历史令牌，`stale` 是会话已消失的残留。
 * 只显示本应用会话：管理后台 / oauth21 等是别的应用，不属于藏宝阁的设备列表。
 */
const devices = computed<MeDevice[]>(() =>
  rows.value
    .filter(row => row.appId === 'vault' && !row.revoked && !row.stale)
    .map(row => ({
      id: row.id,
      appLabel: APP_LABELS[row.appId] || row.appId,
      deviceId: row.deviceId,
      ip: row.ip || '—',
      lastActive: relativeTime(row.lastActive),
      isCurrent: row.isCurrent
    }))
);

/** 清掉一次性提示（每次新动作前调用，避免两条消息叠着显示） */
function clearMessages(): void {
  error.value = '';
  notice.value = '';
}

/**
 * 读资料
 *
 * @returns 无
 */
async function loadProfile(): Promise<void> {
  try {
    const data = await fetchProfile();
    profile.value = data;
    name.value = data.username || '';
    bio.value = data.bio || '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : '资料读取失败';
    log.warn('读取资料失败', err);
  }
}

/**
 * 读设备
 *
 * 失败不写 `error`：资料已经能看了，设备列表拉不到只是少一块，
 * 用一块红字盖住整页反而让人以为这一页坏了。
 *
 * @returns 无
 */
async function loadDevices(): Promise<void> {
  devicesLoading.value = true;
  try {
    const data = await fetchDevices();
    rows.value = data.devices ?? [];
  } catch (err) {
    log.warn('读取登录设备失败', err);
    rows.value = [];
  } finally {
    devicesLoading.value = false;
  }
}

/**
 * 刷新（页头按钮）
 *
 * @returns 无
 */
async function refresh(): Promise<void> {
  loading.value = true;
  clearMessages();
  await Promise.all([loadProfile(), loadDevices()]);
  loading.value = false;
}

/**
 * 保存昵称与简介
 *
 * @returns 无
 */
async function saveProfile(): Promise<void> {
  const trimmed = name.value.trim();
  if (!trimmed) {
    error.value = '昵称不能为空';
    return;
  }
  clearMessages();
  busy.value = true;
  try {
    const updated = await updateProfile({ username: trimmed, bio: bio.value });
    // [!] 合并而不是替换：`PUT /user/v1/update` 只回写它管得着的字段
    //    （username/avatar/gender/age/city/bio/personal_id），**没有 `uid` 与 `email`**。
    //    直接赋值会把这两项抹成 undefined，头像与邮箱只剩 session store 那一路兜底。
    profile.value = profile.value ? { ...profile.value, ...updated } : updated;
    name.value = updated.username || trimmed;
    // 顶栏的称呼与头像都在 session store 里，不重取就还是旧的那一份
    await session.load(true);
    notice.value = '资料已保存';
  } catch (err) {
    error.value = err instanceof Error ? err.message : '保存失败';
  } finally {
    busy.value = false;
  }
}

/**
 * 换头像
 *
 * @param file 用户选中的图片（服务端限 5MB，超了会把后端话术原样显示）
 * @returns 无
 */
async function pickAvatar(file: File): Promise<void> {
  clearMessages();
  busy.value = true;
  try {
    const { avatar } = await uploadAvatar(file);
    if (profile.value) profile.value = { ...profile.value, avatar };
    await session.load(true);
    notice.value = '头像已更新';
  } catch (err) {
    error.value = err instanceof Error ? err.message : '头像上传失败';
  } finally {
    busy.value = false;
  }
}

/**
 * 踢掉一台设备
 *
 * @param row 目标行
 * @returns 无
 */
async function kick(row: MeDevice): Promise<void> {
  if (!window.confirm(`「${row.appLabel}」的这台设备会立刻退出登录，需要重新登录才能继续用。`)) return;
  clearMessages();
  busy.value = true;
  try {
    const result = await kickDevice(row.id);
    if (result.current) {
      // 踢的是自己：服务端已清 cookie，直接去登录页，别让用户停在"点了没反应"的页面
      await router.replace({ name: 'login' });
      return;
    }
    notice.value = '设备已下线';
    await loadDevices();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '下线失败';
  } finally {
    busy.value = false;
  }
}

/**
 * 踢掉除本机外的全部会话
 *
 * @returns 无
 */
async function kickOthers(): Promise<void> {
  if (!window.confirm('除本机外的所有设备都会退出登录，包括手机与其他浏览器。')) return;
  clearMessages();
  busy.value = true;
  try {
    const { kicked } = await kickOtherSessions();
    notice.value = kicked > 0 ? `已下线 ${kicked} 个会话` : '没有需要下线的会话';
    await loadDevices();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '操作失败';
  } finally {
    busy.value = false;
  }
}

/**
 * 退出登录
 *
 * [!] 与顶栏那个按钮走同一条链：`session.logout()` 打 `/api/auth/v1/logout`
 *    真销毁服务端会话，并在本应用进入登出抑制期（否则登录页探活会把人又换签回来）。
 *
 * @returns 无
 */
async function signOut(): Promise<void> {
  clearMessages();
  busy.value = true;
  await session.logout();
  busy.value = false;
  await router.replace({ name: 'login' });
}

const ctx: MeViewContext = {
  loading,
  busy,
  error,
  notice,
  avatarUrl,
  avatarInitial,
  email,
  memberLevelName,
  memberLevelRank,
  name,
  bio,
  dirty,
  devices,
  devicesLoading,
  leadWithDevices,
  saveProfile,
  pickAvatar,
  kick,
  kickOthers,
  refresh,
  signOut
};

onMounted(() => {
  void refresh();
});
</script>

<template>
  <ThemeView page="me" :device="device" :ctx="ctx" scope="inherit" />
</template>

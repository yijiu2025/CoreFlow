<script setup lang="ts">
/**
 * 个人中心 —— 业务容器
 *
 * 三件事：我是谁（昵称 / 邮箱 / 头像）、我在哪些设备上登录着、怎么离开。
 * 账号资料来自平台自服务接口（`/api/user/v1/*`，平台账号无本地副本）；
 * **设备数据只来自 vault 自己的 `/api/vault/v1/devices`**（vault_devices 表），
 * 不读共享 `/user/v1/sessions/*`，更不在前端按 appId 过滤。
 *
 * [!] 不读也不写 `bio` / `city` / `gender` / `age` / `personal_id`：这些是
 *     平台共享 `User` 表里**别的 app 写入的真实资料**（`personal_id` 形如
 *     `pose_craft_xxx`）。vault 只读自己的昵称/邮箱/头像。
 *
 * [!] 设备的键是行 `id`（后端按 id+owner 反查完整设备码），前端只拿到打码值
 *     `maskedId` 用于显示 —— 完整设备码从不下发到浏览器。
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
import { fetchProfile, updateProfile, uploadAvatar, type UserProfile } from '@/api/user';
import { fetchDevices, kickDevice, kickOtherDevices, type VaultDevice } from '@/api/vault';
import { relativeTime } from '@/utils/format';
import { createLogger } from 'wb-logkit';
import type { MeDevice, MeViewContext } from '@/theme/views/me';

const log = createLogger('vault:me');

const router = useRouter();
const route = useRoute();
const session = useSessionStore();
const device = useRenderDevice();

const profile = ref<UserProfile | null>(null);
const loading = ref(true);
const busy = ref(false);
const error = ref('');
const notice = ref('');

/** 昵称草稿（保存前不动服务端；简介 etc 是别的 app 的资料，vault 不碰） */
const name = ref('');

/** 本应用设备（后端已按 owner 收口，前端不做任何过滤） */
const rows = ref<VaultDevice[]>([]);
const devicesLoading = ref(false);

/** 头像：资料页拿到的优先（刚换完要立刻生效），否则用会话里的 */
const avatarUrl = computed(() => profile.value?.avatar || session.avatar || '');
const avatarInitial = computed(() => (name.value || session.displayName || '藏').trim().slice(0, 1).toUpperCase());
const email = computed(() => profile.value?.email || session.email || '');
const memberLevelName = computed(() => session.memberLevelName);
const memberLevelLv = computed(() => session.memberLevelLv);
const isCreator = computed(() => session.isCreator);

/** 草稿是否偏离服务端（决定保存按钮可用性） */
const dirty = computed(() => name.value !== (profile.value?.username ?? ''));

/**
 * 从「登录设备」入口进来（`?tab=devices`）：窄屏把设备卡提到第一块
 *
 * 入口在顶栏浮层。窄屏两块是上下堆的，默认资料卡在上 —— 从那个入口点进来
 * 却要先跨过整张资料卡才看到设备，等于入口没生效。宽屏并排、都在首屏，不重排。
 */
const leadWithDevices = computed(() => route.query.tab === 'devices');

/**
 * 本应用设备 → 版式可渲染行
 *
 * [!] 后端只返回 vault 自己的设备（vault_devices 表），这里**不做** appId 过滤；
 *     完整设备码后端不返回，只有 maskedId 供显示。
 */
const devices = computed<MeDevice[]>(() =>
  rows.value.map(row => ({
    id: row.id,
    maskedId: row.maskedId || '未知设备',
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
    // 只取昵称；bio / city / gender / age / personal_id 是别的 app 的资料，不进草稿。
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
    rows.value = data;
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
 * 保存昵称
 *
 * [!] 只提交 `username`。`bio` 等字段属于共享 User 表里别的 app 的资料，
 *     vault 即便从 /profile 读到了也不碰 —— 更不能通过 PUT 回写。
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
    const updated = await updateProfile({ username: trimmed });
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
 * 下线一台本应用设备（真正销毁该设备的 sid_vault 会话）
 *
 * @param row 目标行（传行 id，后端反查设备码）
 * @returns 无
 */
async function kick(row: MeDevice): Promise<void> {
  const label = row.isCurrent ? '当前这台' : `「${row.maskedId}」`;
  if (!window.confirm(`${label}设备会立刻退出藏宝阁，需要重新登录才能继续用。`)) return;
  clearMessages();
  busy.value = true;
  try {
    const result = await kickDevice(row.id);
    if (result.current) {
      // 踢的是自己：服务端已销毁会话并清 cookie，直接去登录页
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
 * 下线除本机外的全部本应用设备
 *
 * @returns 无
 */
async function kickOthers(): Promise<void> {
  if (!window.confirm('除这台设备外，其它登录过藏宝阁的设备都会退出登录，需要重新登录。')) return;
  clearMessages();
  busy.value = true;
  try {
    const { kicked } = await kickOtherDevices();
    notice.value = kicked > 0 ? `已下线 ${kicked} 台设备` : '没有需要下线的设备';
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
 *    真销毁 `sid_vault` 服务端会话；vault 不读后台 `sid_admin`，退出就是真的退出。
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
  memberLevelLv,
  isCreator,
  name,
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

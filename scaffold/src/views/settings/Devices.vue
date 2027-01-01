<script setup lang="ts">
/**
 * 登录设备管理 · 独立页（照参考图：大标题 + 白底行式设备列表 + 右箭头）
 * 行即操作：点击某台设备 → 确认后下线；当前设备下线会连带退出登录。
 */
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ChevronLeft, ChevronRight, Smartphone, Globe, MonitorSmartphone } from 'lucide-vue-next';
import { kickMyDevice, kickOtherDevices, myDevices, pruneMyRevokedDevices } from '@/api/session';
import type { MyDeviceRow } from '@/api/types';
import { useAuthStore } from '@/stores/auth';
import { useConfirmStore } from '@/stores/confirm';

const { t } = useI18n();
const router = useRouter();
const auth = useAuthStore();
const confirmStore = useConfirmStore();

const devices = ref<MyDeviceRow[]>([]);
const devicesLoading = ref(false);
const devicesError = ref('');
const deviceNotice = ref('');
const kicking = ref<number | null>(null);
const kickingAll = ref(false);
const showRevoked = ref(false);
const pruning = ref(false);

function isRevoked(row: MyDeviceRow): boolean {
  return row.revoked === true || Number(row.revoked) === 1;
}
const activeDevices = computed(() => devices.value.filter((row) => !isRevoked(row) && !row.stale));
const revokedDevices = computed(() => devices.value.filter((row) => isRevoked(row)));
const visibleDevices = computed(() =>
  showRevoked.value ? devices.value : devices.value.filter((row) => !isRevoked(row))
);

function deviceKind(row: MyDeviceRow): string {
  if (row.loginClient === 'model-admin') return '模型服务后台';
  const code = String(row.deviceId || '').toUpperCase();
  if (code.startsWith('MINI')) return '小程序';
  if (code.startsWith('MOBILE') || code.startsWith('APP') || code.startsWith('ANDROID')) return '手机';
  if (code.startsWith('WEB') || code.startsWith('BROWSER')) return '浏览器';
  const ua = String(row.userAgent || '').toLowerCase();
  if (/iphone|android|mobile/.test(ua)) return '手机';
  if (/ipad|tablet/.test(ua)) return '平板';
  return row.deviceId ? '浏览器' : t('未知');
}
function deviceIcon(row: MyDeviceRow) {
  const kind = deviceKind(row);
  return kind === '手机' ? Smartphone : kind === '浏览器' ? Globe : MonitorSmartphone;
}
/** 浏览器给出具体名称（照参考图：Chrome 浏览器 / Safari 浏览器），其余用类型名 */
function deviceName(row: MyDeviceRow): string {
  if (deviceKind(row) !== '浏览器') return deviceKind(row);
  const ua = String(row.userAgent || '');
  if (/Edg\//.test(ua)) return 'Edge 浏览器';
  if (/Firefox\//.test(ua)) return 'Firefox 浏览器';
  if (/Chrome\//.test(ua)) return 'Chrome 浏览器';
  if (/Safari\//.test(ua)) return 'Safari 浏览器';
  return '浏览器';
}
function whenDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function loadDevices(): Promise<void> {
  devicesLoading.value = true;
  devicesError.value = '';
  try {
    const result = await myDevices();
    devices.value = result.devices;
  } catch (err) {
    devicesError.value = err instanceof Error ? err.message : t('设备列表加载失败');
  } finally {
    devicesLoading.value = false;
  }
}

async function kickDevice(row: MyDeviceRow): Promise<void> {
  if (kicking.value !== null || isRevoked(row)) return;
  const ok = await confirmStore.ask({
    title: row.isCurrent ? '下线当前设备' : t('下线设备'),
    message: row.isCurrent
      ? '确认后本次登录会立即退出。'
      : `确认让设备「${row.deviceId}」下线？该设备会话会立即失效。`,
    confirmText: '下线',
    danger: true
  });
  if (!ok) return;
  kicking.value = row.id;
  deviceNotice.value = '';
  devicesError.value = '';
  try {
    const result = await kickMyDevice(row.id);
    if (result.current) {
      deviceNotice.value = '当前设备已下线，正在退出登录…';
      window.setTimeout(() => {
        auth.reset();
        void router.replace('/login');
      }, 800);
      return;
    }
    deviceNotice.value =
      result.kicked > 0
        ? `已让「${row.deviceId}」下线`
        : result.revoked > 0
          ? `「${row.deviceId}」已撤销 ${result.revoked} 条历史令牌`
          : `「${row.deviceId}」没有需要下线的会话`;
    await loadDevices();
  } catch (err) {
    devicesError.value = err instanceof Error ? err.message : t('踢下线失败');
  } finally {
    kicking.value = null;
  }
}

async function kickOthers(): Promise<void> {
  if (kickingAll.value) return;
  const ok = await confirmStore.ask({
    title: '退出其他所有设备',
    message: '当前设备会保持登录，其它设备的会话立即失效。',
    confirmText: '全部退出',
    danger: true
  });
  if (!ok) return;
  kickingAll.value = true;
  deviceNotice.value = '';
  devicesError.value = '';
  try {
    const { kicked } = await kickOtherDevices();
    deviceNotice.value = kicked > 0 ? `已退出 ${kicked} 个其他会话` : t('没有其他活跃会话');
    await loadDevices();
  } catch (err) {
    devicesError.value = err instanceof Error ? err.message : t('退出其他设备失败');
  } finally {
    kickingAll.value = false;
  }
}

async function pruneRevoked(): Promise<void> {
  if (pruning.value || revokedDevices.value.length === 0) return;
  const count = revokedDevices.value.length;
  const ok = await confirmStore.ask({
    title: '清理已下线记录',
    message: `将清理 ${count} 条记录。只影响历史列表，不会退出任何正在登录的设备。`,
    confirmText: '清理',
    danger: true
  });
  if (!ok) return;
  pruning.value = true;
  try {
    const { removed } = await pruneMyRevokedDevices();
    deviceNotice.value = `已清理 ${removed} 条记录`;
    await loadDevices();
  } catch (err) {
    devicesError.value = err instanceof Error ? err.message : t('清理失败');
  } finally {
    pruning.value = false;
  }
}

function goBack(): void {
  router.back();
}
onMounted(loadDevices);
</script>

<template>
  <div class="dev">
    <header class="dev__head">
      <button class="dev__back" type="button" :aria-label="t('返回上一页')" @click="goBack">
        <ChevronLeft :size="23" :stroke-width="2" />
      </button>
      <h1>{{ t('登录设备管理') }}</h1>
    </header>

    <div class="dev__card">
      <div v-if="devicesLoading && devices.length === 0" class="dev__empty">{{ t('设备列表加载中…') }}</div>
      <p v-else-if="devicesError" class="dev__empty dev__empty--err">{{ devicesError }}</p>
      <p v-else-if="!devices.length" class="dev__empty">{{ t('还没有任何设备会话记录。') }}</p>
      <p v-else-if="!visibleDevices.length" class="dev__empty">
        {{ t('当前没有在线设备。') }}{{ revokedDevices.length ? t('可展开查看已下线记录。') : '' }}
      </p>
      <ul v-else class="dev__list">
        <li v-for="row in visibleDevices" :key="row.id">
          <button class="dev__row" type="button" :disabled="kicking !== null" @click="kickDevice(row)">
            <span class="dev__ico" :class="{ 'is-current': row.isCurrent }">
              <component :is="deviceIcon(row)" :size="22" :stroke-width="1.9" />
            </span>
            <span class="dev__body">
              <b>{{ deviceName(row) }}</b>
              <small v-if="row.isCurrent"><span class="dev__dot"></span>{{ t('当前设备') }}</small>
              <small v-else>{{ whenDate(row.lastActive) }}</small>
            </span>
            <ChevronRight class="dev__chev" :size="17" />
          </button>
        </li>
      </ul>
    </div>

    <p v-if="deviceNotice" class="dev__notice">{{ deviceNotice }}</p>

    <div class="dev__links">
      <button v-if="revokedDevices.length" type="button" @click="showRevoked = !showRevoked">
        {{ showRevoked ? t('只看在线设备') : t('显示已下线记录') }}（{{ revokedDevices.length }}）
      </button>
      <button v-if="revokedDevices.length" type="button" :disabled="pruning" @click="pruneRevoked">
        {{ pruning ? t('清理中…') : t('清理记录') }}
      </button>
      <button type="button" :disabled="kickingAll || devicesLoading" @click="kickOthers">
        {{ kickingAll ? t('处理中…') : t('退出其他所有设备') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.dev {
  min-height: 100%;
  padding: calc(8px + env(safe-area-inset-top, 0px)) 14px calc(30px + env(safe-area-inset-bottom, 0px));
}
.dev__head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 2px 20px;
}
.dev__back {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mauth-surface) 70%, transparent);
  color: var(--mauth-text);
  cursor: pointer;
}
.dev__head h1 {
  margin: 0;
  font-size: 25px;
  font-weight: 650;
  letter-spacing: -0.02em;
}
.dev__card {
  overflow: hidden;
  border: 1px solid var(--mauth-border);
  border-radius: var(--gl-r-lg, 22px);
  background: var(--mauth-surface);
  box-shadow: var(--e2);
}
.dev__list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.dev__list li + li {
  border-top: 1px solid var(--mauth-border);
}
.dev__row {
  display: flex;
  align-items: center;
  gap: 13px;
  width: 100%;
  min-height: 76px;
  padding: 12px 14px;
  border: 0;
  background: none;
  color: var(--mauth-text);
  cursor: pointer;
  font: inherit;
  text-align: left;
}
.dev__row:disabled {
  opacity: .6;
}
.dev__ico {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: var(--gl-r-sm, 10px);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-soft);
}
.dev__ico.is-current {
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
}
.dev__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
.dev__body b {
  overflow: hidden;
  font-size: 15px;
  font-weight: 550;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dev__body small {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--mauth-text-faint);
  font-size: 12px;
}
.dev__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mauth-success);
}
.dev__chev {
  flex: none;
  color: var(--mauth-text-faint);
}
.dev__empty {
  margin: 0;
  padding: 22px 16px;
  color: var(--mauth-text-faint);
  font-size: 12px;
  line-height: 1.6;
}
.dev__empty--err {
  color: var(--mauth-danger);
}
.dev__notice {
  margin: 14px 4px 0;
  color: var(--mauth-primary);
  font-size: 12px;
}
.dev__links {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
  margin-top: 18px;
  padding: 0 4px;
}
.dev__links button {
  padding: 0;
  border: 0;
  background: none;
  color: var(--mauth-text-soft);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
}
.dev__links button:disabled {
  opacity: .5;
}
</style>

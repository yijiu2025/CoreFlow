<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import PersonalPage from '@/components/business/PersonalPage.vue';
import { useConfirmStore } from '@/stores/confirm';
import { ChevronRight, ClipboardCheck, Download, RotateCcw, Trash2, Upload } from 'lucide-vue-next';

const { t } = useI18n();
const confirmStore = useConfirmStore();
const fileInput = ref<HTMLInputElement | null>(null);
const notice = ref('');
const noticeKind = ref<'ok' | 'err'>('ok');

/** 只认本应用的 mauth:* 命名空间，绝不触碰其它站点/应用的数据 */
function collectPrefs(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith('mauth:')) out[key] = localStorage.getItem(key) || '';
  }
  return out;
}

const prefs = computed(() => collectPrefs());
const prefCount = computed(() => Object.keys(prefs.value).length);
const prefBytes = computed(() =>
  Object.entries(prefs.value).reduce((sum, [k, v]) => sum + k.length + v.length, 0)
);

function say(msg: string, kind: 'ok' | 'err' = 'ok'): void {
  notice.value = msg;
  noticeKind.value = kind;
}

/** 导出：本地偏好 → JSON 文件下载 */
function exportPrefs(): void {
  const payload = {
    app: 'admin-scaffold',
    exportedAt: new Date().toISOString(),
    prefs: prefs.value
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `admin-prefs-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  say(t('已导出') + ` ${prefCount.value} ` + t('项偏好设置'));
}

/** 导入：JSON 文件 → 校验命名空间 → 写回本地 */
function onImport(ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      const incoming = parsed?.prefs;
      if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
        throw new Error(t('文件格式不正确'));
      }
      let n = 0;
      for (const [key, value] of Object.entries(incoming)) {
        if (key.startsWith('mauth:') && typeof value === 'string') {
          localStorage.setItem(key, value);
          n++;
        }
      }
      if (!n) throw new Error(t('文件里没有可导入的偏好设置'));
      say(t('已导入') + ` ${n} ` + t('项，即将刷新生效'));
      window.setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      say(t('导入失败') + '：' + (err instanceof Error ? err.message : t('未知错误')), 'err');
    }
  };
  reader.onerror = () => say(t('读取文件失败'), 'err');
  reader.readAsText(file);
}

/** 清理浏览痕迹：最近访问 + 收件人姓名缓存（不碰主题/语言/账号） */
async function clearTraces(): Promise<void> {
  const ok = await confirmStore.ask({
    title: t('清理浏览痕迹'),
    message: t('将清除本机的最近访问记录与联系人姓名缓存，不影响主题、语言与登录状态。'),
    confirmText: t('清理')
  });
  if (!ok) return;
  let n = 0;
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key && (key === 'mauth:recent' || key.startsWith('mauth:recipient-name:'))) {
      localStorage.removeItem(key);
      n++;
    }
  }
  say(t('已清理') + ` ${n} ` + t('项本地痕迹'));
}

/** 重置全部偏好：需二次确认，随后刷新 */
async function resetPrefs(): Promise<void> {
  const ok = await confirmStore.ask({
    title: t('重置全部本地偏好'),
    message: t('将清除这台设备上的全部界面偏好（主题、语言、背景、密度等），恢复到默认外观。此操作不会退出登录。'),
    confirmText: t('重置'),
    danger: true
  });
  if (!ok) return;
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key?.startsWith('mauth:')) localStorage.removeItem(key);
  }
  say(t('已重置，即将刷新'));
  window.setTimeout(() => window.location.reload(), 900);
}
</script>

<template>
  <PersonalPage :title="t('数据管理')" :sub="t('导出、导入或清理保存在这台设备上的界面偏好数据')">
    <section class="panel">
      <header class="panel__head"><span class="panel__title">{{ t('本地偏好') }}</span></header>
      <button class="ios-row" type="button" @click="exportPrefs">
        <span class="ios-row__ico"><Download :size="17" /></span>
        <span class="ios-row__text">
          <b>{{ t('导出偏好') }}</b>
          <small>{{ t('打包为 JSON 文件保存到本机') }}</small>
        </span>
        <ChevronRight class="ios-row__chev" :size="15" />
      </button>
      <button class="ios-row" type="button" @click="fileInput?.click()">
        <span class="ios-row__ico"><Upload :size="17" /></span>
        <span class="ios-row__text">
          <b>{{ t('导入偏好') }}</b>
          <small>{{ t('从 JSON 文件恢复偏好设置') }}</small>
        </span>
        <ChevronRight class="ios-row__chev" :size="15" />
      </button>
      <input ref="fileInput" class="visually-hidden" type="file" accept="application/json,.json" @change="onImport" />
      <p v-if="notice" class="ios-note" :class="{ 'notice--err': noticeKind === 'err' }">{{ notice }}</p>
      <p class="ios-note">
        {{ t('当前保存了') }} {{ prefCount }} {{ t('项偏好，约') }} {{ prefBytes }}
        {{ t('字节。这些数据只存在于这台设备的浏览器里。') }}
      </p>
    </section>

    <section class="panel">
      <header class="panel__head"><span class="panel__title">{{ t('清理数据') }}</span></header>
      <button class="ios-row" type="button" @click="clearTraces">
        <span class="ios-row__ico"><Trash2 :size="17" /></span>
        <span class="ios-row__text">
          <b>{{ t('清理浏览痕迹') }}</b>
          <small>{{ t('仅清除最近访问与联系人姓名缓存') }}</small>
        </span>
        <ChevronRight class="ios-row__chev" :size="15" />
      </button>
      <button class="ios-row" type="button" @click="resetPrefs">
        <span class="ios-row__ico"><RotateCcw :size="17" /></span>
        <span class="ios-row__text">
          <b>{{ t('重置全部本地偏好') }}</b>
          <small>{{ t('恢复默认外观，不会退出登录') }}</small>
        </span>
        <ChevronRight class="ios-row__chev" :size="15" />
      </button>
      <p class="ios-note"><ClipboardCheck :size="13" /> {{ t('偏好数据不会自动上传；换设备请手动导出后导入。') }}</p>
    </section>
  </PersonalPage>
</template>

<style scoped>
.hint {
  margin: 6px 0 10px;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.6;
}
.drow {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.notice {
  margin: 10px 0 0;
  color: var(--mauth-success);
  font-size: 12px;
}
.notice--err {
  color: var(--mauth-danger);
}
.tip {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>

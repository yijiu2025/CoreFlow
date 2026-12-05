<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import PersonalPage from '@/components/business/PersonalPage.vue';
import { useThemeStore } from '@/stores/theme';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { ChevronRight, Info, MessageCircleQuestion } from 'lucide-vue-next';

const { t } = useI18n();
const router = useRouter();
const theme = useThemeStore();
const device = useRenderDevice();

/** 与应用 package.json 的 version 保持一致（升级版本时同步这里） */
const APP_VERSION = '0.1.0';

const rows = computed(() => [
  { label: t('应用名称'), value: '管理后台' },
  { label: t('版本号'), value: `v${APP_VERSION}` },
  { label: t('当前主题包'), value: theme.packageId },
  { label: t('渲染设备'), value: device.value },
  { label: t('界面语言'), value: document.documentElement.lang || '—' },
  { label: t('视口尺寸'), value: `${window.innerWidth} × ${window.innerHeight}` }
]);
</script>

<template>
  <PersonalPage :title="t('关于后台管理')" :sub="t('应用版本与当前运行环境')">
    <section class="panel">
      <div class="panel__body">
        <div class="brand">
          <span class="brand__mark"><Info :size="24" /></span>
          <div class="brand__text">
            <b>{{ t('管理后台') }}</b>
            <small>v{{ APP_VERSION }}</small>
          </div>
        </div>
        <p class="hint">{{ t('基于 Vue 3、Vite 与 skinsuite 主题体系构建的通用后台脚手架，支持多主题包与多设备版式。') }}</p>
      </div>
    </section>

    <section class="panel">
      <header class="panel__head"><span class="panel__title">{{ t('运行环境') }}</span></header>
      <div class="panel__body">
        <div v-for="row in rows" :key="row.label" class="kv">
          <span>{{ row.label }}</span><b class="mono">{{ row.value }}</b>
        </div>
      </div>
      <button class="ios-row" type="button" @click="router.push('/settings/help')">
        <span class="ios-row__ico"><MessageCircleQuestion :size="17" /></span>
        <span class="ios-row__text">
          <b>{{ t('帮助与反馈') }}</b>
          <small>{{ t('常见问题与诊断信息') }}</small>
        </span>
        <ChevronRight class="ios-row__chev" :size="15" />
      </button>
      <p class="ios-note">{{ t('版本信息随应用发布更新；如需反馈问题请到「帮助与反馈」复制诊断信息。') }}</p>
    </section>
  </PersonalPage>
</template>

<style scoped>
.brand {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 6px 0 4px;
}
.brand__mark {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  border-radius: var(--gl-r-lg, 20px);
  background: linear-gradient(135deg, var(--mauth-primary), var(--mauth-primary-soft));
  color: var(--mauth-surface);
  box-shadow: var(--e1);
}
.brand__text {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.brand__text b {
  font-size: 17px;
  font-weight: 700;
}
.brand__text small {
  color: var(--mauth-text-soft);
  font-size: 12px;
}
.hint {
  margin: 12px 0 0;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.7;
}
.kv {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--mauth-border);
  font-size: 13px;
}
.kv:last-child {
  border-bottom: 0;
}
.kv span {
  color: var(--mauth-text-soft);
}
.kv b {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tip {
  margin: 0;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  line-height: 1.6;
}
</style>

<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import PersonalPage from '@/components/business/PersonalPage.vue';
import { useThemeStore } from '@/stores/theme';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { useConfirmStore } from '@/stores/confirm';
import { ChevronRight, Clipboard, Settings2, BellRing } from 'lucide-vue-next';

const { t } = useI18n();
const router = useRouter();
const theme = useThemeStore();
const device = useRenderDevice();
const confirmStore = useConfirmStore();

const copied = ref(false);

const FAQ = [
  { q: t('如何切换主题风格？'), a: t('进入「我 → 偏好设置 → 主题」，选择你喜欢的版式；手机上可切换到苹果玻璃风格。') },
  { q: t('改了偏好设置，换设备还在吗？'), a: t('主题、语言等界面偏好保存在本机；账号相关的偏好会随账号同步。可用「数据管理」导出后导入。') },
  { q: t('收不到通知怎么办？'), a: t('先到「通知设置」确认事件与渠道开关，再检查免打扰时段是否覆盖当前时间。') },
  { q: t('如何退出其它登录设备？'), a: t('在「账号与安全」里查看登录设备，可以对单台设备或全部其它设备执行下线。') }
];
const openFaq = ref<number | null>(null);

function toggleFaq(i: number): void {
  openFaq.value = openFaq.value === i ? null : i;
}

/** 复制诊断信息：只含运行环境，不含敏感凭据 */
async function copyDiagnostics(): Promise<void> {
  const info = [
    `应用: admin-scaffold`,
    `版本: 0.1.0`,
    `主题包: ${theme.packageId}`,
    `设备: ${device.value}`,
    `语言: ${document.documentElement.lang || '未知'}`,
    `视口: ${window.innerWidth}×${window.innerHeight}`,
    `时间: ${new Date().toISOString()}`
  ].join('\n');
  try {
    await navigator.clipboard.writeText(info);
    copied.value = true;
    window.setTimeout(() => (copied.value = false), 2000);
  } catch {
    await confirmStore.ask({
      title: t('诊断信息'),
      message: info,
      confirmText: t('知道了')
    });
  }
}
</script>

<template>
  <PersonalPage :title="t('帮助与反馈')" :sub="t('常见问题与运行环境信息，便于自助排查')">
    <section class="panel">
      <header class="panel__head"><span class="panel__title">{{ t('常见问题') }}</span></header>
      <div class="panel__body">
        <div v-for="(item, i) in FAQ" :key="i" class="faq">
          <button class="faq__q" type="button" :aria-expanded="openFaq === i" @click="toggleFaq(i)">
            <span>{{ item.q }}</span>
            <ChevronRight :size="15" class="faq__chev" :class="{ 'is-open': openFaq === i }" />
          </button>
          <p v-if="openFaq === i" class="faq__a">{{ item.a }}</p>
        </div>
      </div>
    </section>

    <section class="panel">
      <header class="panel__head"><span class="panel__title">{{ t('相关设置') }}</span></header>
      <button class="ios-row" type="button" @click="router.push('/settings/theme')">
        <span class="ios-row__ico"><Settings2 :size="17" /></span>
        <span class="ios-row__text">
          <b>{{ t('外观与主题') }}</b>
          <small>{{ t('背景、颜色与版式') }}</small>
        </span>
        <ChevronRight class="ios-row__chev" :size="15" />
      </button>
      <button class="ios-row" type="button" @click="router.push('/settings/notice')">
        <span class="ios-row__ico"><BellRing :size="17" /></span>
        <span class="ios-row__text">
          <b>{{ t('通知设置') }}</b>
          <small>{{ t('接收方式与免打扰时段') }}</small>
        </span>
        <ChevronRight class="ios-row__chev" :size="15" />
      </button>
    </section>

    <section class="panel">
      <header class="panel__head"><span class="panel__title">{{ t('反馈') }}</span></header>
      <p class="ios-note">{{ t('遇到问题可复制下面的诊断信息，随反馈一起提供，便于定位。信息里不含账号凭据。') }}</p>
      <button class="ios-row" type="button" @click="copyDiagnostics">
        <span class="ios-row__ico"><Clipboard :size="17" /></span>
        <span class="ios-row__text">
          <b>{{ copied ? t('已复制') : t('复制诊断信息') }}</b>
          <small>{{ t('包含版本、主题与设备信息') }}</small>
        </span>
        <ChevronRight class="ios-row__chev" :size="15" />
      </button>
    </section>
  </PersonalPage>
</template>

<style scoped>
.faq {
  border-bottom: 1px solid var(--mauth-border);
}
.faq:last-child {
  border-bottom: 0;
}
.faq__q {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 12px 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.faq__chev {
  flex: none;
  color: var(--mauth-text-faint);
  transition: transform 0.16s var(--ease, ease);
}
.faq__chev.is-open {
  transform: rotate(90deg);
}
.faq__a {
  margin: 0 0 12px;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.7;
}
.hint {
  margin: 4px 0 10px;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.6;
}
.tip {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}
</style>

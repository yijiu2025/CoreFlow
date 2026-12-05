<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 防火墙三视图共享页签（监控 / 遥测大盘 / 安全策略）
 *
 * 🔴 为什么抽成组件：安全策略拆成独立路由后，原先那组页签只活在监控页里 ——
 *    用户点进"安全策略"就看不到页签，只能走"返回功能区"再点，来回两跳。
 *    现在三页都挂同一组页签，且页签状态走 URL query：
 *      · 监控页 `/monitor/firewall?tab=telemetry`
 *      · 设置页 `/monitor/firewall/settings/blacklist?back=telemetry`
 *    切回来时读取 query 恢复原页签，不再"返回就丢"。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { useRoute, useRouter } from 'vue-router';

type Tab = 'monitor' | 'telemetry' | 'settings';

const props = defineProps<{ active: Tab }>();
const router = useRouter();
const route = useRoute();

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'monitor', label: t('监控') },
  { id: 'telemetry', label: t('遥测大盘') },
  { id: 'settings', label: t('安全策略') }
];

/** 从设置页切走时，把进来时带的来源页签原样传回去 */
function origin(): 'monitor' | 'telemetry' {
  if (props.active === 'settings') return route.query.back === 'telemetry' ? 'telemetry' : 'monitor';
  return props.active;
}

function go(tab: Tab): void {
  if (tab === props.active && tab !== 'settings') return;
  if (tab === 'settings') {
    void router.push({ name: 'firewall-settings', query: { back: origin() } });
    return;
  }
  void router.push({ name: 'monitor-firewall', query: { tab } });
}
</script>

<template>
  <div class="tabbar" role="tablist" :aria-label="t('防火墙视图')">
    <button
      v-for="tab in TABS"
      :key="tab.id"
      type="button"
      role="tab"
      :aria-selected="tab.id === active"
      :class="['tab', { 'is-on': tab.id === active }]"
      @click="go(tab.id)"
    >{{ tab.label }}<span v-if="tab.id === 'settings' && active !== 'settings'" class="tab__arrow"> ↗</span></button>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t } = useI18n();

/**
 * 防火墙监控（只读）
 *
 * 汇总与封禁名单来自本仓既有防火墙数据源（`getSummaryAggregated` / `getActiveBlocks`），
 * 不在这里实现任何写操作 —— 加黑 / 解封仍走防火墙自己的控制台，避免两处状态不一致。
 *
 * @author yijiu2025
 * @since 2026-11-09
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { firewallBlocks, firewallChallenge, firewallSummary } from '@/api/monitor';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { ThemeView } from 'skinsuite/vue';
import FirewallTabs from '@/components/firewall/FirewallTabs.vue';
import FirewallTelemetry from '@/components/firewall/FirewallTelemetry.vue';
import type { FirewallSummary, FirewallViewContext } from '@/theme/views/firewall';

/**
 * 页面分两栏：监控（主题包版式，只读）、遥测大盘（融合旧独立前端）。
 * 安全策略已拆成独立路由页（`/monitor/firewall/settings`），三页共用一组页签；
 * 当前页签存在 URL query 里，从设置页切回来能恢复遥测/监控，不再"返回就丢"。
 */
const route = useRoute();
const router = useRouter();
const tab = computed(() => (route.query.tab === 'telemetry' ? 'telemetry' : 'monitor'));

/**
 * 当前渲染设备
 *
 * 封禁表 4 列（维度 / 对象 / 原因 / 剩余）在手机上会横向挤压，首页只取前 8 条做紧凑列表；
 * 完整名单与解封走安全策略黑名单区。
 */
const device = useRenderDevice();

const summary = ref<FirewallSummary>({});
const blocks = ref<Array<Record<string, unknown>>>([]);
const total = ref(0);
const challenge = ref<Record<string, unknown>>({});
const loading = ref(false);
const errorMessage = ref('');

/** 数值格式化（大数字加千分位） */
function num(value: unknown): string {
  return typeof value === 'number' ? value.toLocaleString('zh-CN') : '—';
}

/** 拦截率（与全屏大屏同口径）：已拦截 / 总请求 */
function blockRate(): string {
  const requests = Number(summary.value?.totalRequests) || 0;
  const blocked = Number(summary.value?.totalBlocked) || 0;
  return requests ? ((blocked / requests) * 100).toFixed(1) : '0.0';
}

/** 挑战通过率：通过 /（通过 + 失败），分母不含"只打开没答"的签发数 */
function challengeRate(): string {
  const rate = challenge.value?.successRate;
  return typeof rate === 'number' ? `${(rate * 100).toFixed(1)}%` : '—';
}

/** 从紧凑封禁表跳到安全策略黑名单区，带上来源页签 */
function goBlacklist(): void {
  void router.push({
    name: 'firewall-settings',
    params: { section: 'blacklist' },
    query: { back: tab.value === 'telemetry' ? 'telemetry' : 'monitor' }
  });
}

/** 加载汇总与封禁名单 */
async function load(): Promise<void> {
  loading.value = true;
  errorMessage.value = '';
  try {
    const [sum, list] = await Promise.all([firewallSummary(), firewallBlocks({ pageNum: 1, pageSize: 8 })]);
    // 后端异常时可能回 `data: null`（不是 {}）——直接赋给 ref 会让模板里的
    // `summary.totalRequests` 抛 TypeError，整页白屏且错误信息指向渲染栈，
    // 看着像"前端崩了"而不是"接口没拿到数"。这里兜成空对象，让页面显示 0。
    summary.value = (sum as FirewallSummary | null) ?? {};
    blocks.value = list?.rows ?? [];
    total.value = list?.total ?? 0;
    // 挑战统计失败不该拖垮整个监控页：主数据已经拿到了，单独兜空即可
    try {
      challenge.value = ((await firewallChallenge()) as Record<string, unknown> | null) ?? {};
    } catch {
      challenge.value = {};
    }
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : t('加载失败');
  } finally {
    loading.value = false;
  }
}

onMounted(load);

// 从「安全策略」切回监控时刷新一次：配置面板的写操作可能影响封禁/限流计数，
// 不刷新会让用户看到切换前的旧汇总，误以为"改了没生效"。
watch(tab, next => {
  if (next === 'monitor') void load();
});

/**
 * 版式上下文
 *
 * 字段分两类：容器算好的结论（`*` 布尔、格式化后的文案）与容器持有的状态/动作。
 * 版式只读它们，不再自己判权限、不再自己取数。
 */
const ctx: FirewallViewContext = {
  device,
  summary,
  blocks,
  total,
  challenge,
  loading,
  errorMessage,
  num,
  blockRate,
  challengeRate,
  load,
  goBlacklist
};
</script>

<template>
  <div>
    <FirewallTabs :active="tab" />

    <!-- 大盘是业务实现不是版式，放容器直出，一套实现覆盖所有主题/设备 -->
    <FirewallTelemetry v-if="tab === 'telemetry'" />
    <!-- 监控页长什么样在主题包里（`themes/<包>/<设备>/firewall/`），容器只准备 ctx -->
    <ThemeView v-else page="firewall" :device="device" :ctx="ctx" scope="inherit" />
  </div>
</template>

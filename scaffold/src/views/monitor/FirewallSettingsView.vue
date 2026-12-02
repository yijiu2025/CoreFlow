<script setup lang="ts">
/**
 * 防火墙安全策略页面壳
 *
 * 业务实现住在 `components/firewall/FirewallSettings.vue`（一套实现覆盖所有主题），
 * 这里只负责把 URL 里的 `:section` 传进去 —— 路由守卫与页面职责分离，跟其他
 * 「列表 → 详情」页面（应用接口开关 / 用户详情）保持同一形状。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import FirewallTabs from '@/components/firewall/FirewallTabs.vue';
import FirewallSettings from '@/components/firewall/FirewallSettings.vue';

const route = useRoute();
const section = computed(() => (typeof route.params.section === 'string' ? route.params.section : ''));
</script>

<template>
  <div>
    <!-- 三页共用同一组页签；来源页签由 URL 的 back 参数带过来 -->
    <FirewallTabs active="settings" />
    <FirewallSettings :section="section" />
  </div>
</template>

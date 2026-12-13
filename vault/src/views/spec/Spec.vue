<script setup lang="ts">
/**
 * AI 入库规范 —— 业务容器
 *
 * 展示当前启用的内容模板清单（模板管理动态维护），创建时可直接选用。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import type { VaultTemplate } from '@/api/types';
import { useTemplateStore } from '@/stores/templates';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import type { SpecViewContext } from '@/theme/views/spec';

const router = useRouter();
const device = useRenderDevice();
const templateStore = useTemplateStore();

/** 模板清单来自服务端（DB），前端不再内置兜底 */
const templates = computed<VaultTemplate[]>(() => templateStore.templates);

function useTemplate(code: string): void {
  void router.push({ name: 'new', query: { template: code } });
}

function goTemplates(): void {
  void router.push({ name: 'templates' });
}

onMounted(async () => {
  await templateStore.load();
});

const ctx: SpecViewContext = {
  templates,
  useTemplate,
  goTemplates
};
</script>

<template>
  <ThemeView page="spec" :device="device" :ctx="ctx" scope="inherit" />
</template>

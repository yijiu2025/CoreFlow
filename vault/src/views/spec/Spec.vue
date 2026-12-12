<script setup lang="ts">
/**
 * AI 入库规范 —— 业务容器
 *
 * 同时展示两张清单：
 *   1. 底层 9 个闭集 kind（决定接口校验与渲染内核）；
 *   2. 当前启用的内容模板清单（单文件模板 + 模板管理动态维护）。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import { fetchTemplates } from '@/api/vault';
import type { VaultTemplate } from '@/api/types';
import { DEFAULT_TEMPLATES, KINDS, KIND_META } from '@/constants/vault';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import type { SpecKindRow, SpecViewContext } from '@/theme/views/spec';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:views-spec-Spec-vue');

const router = useRouter();
const device = useRenderDevice();

const templates = ref<VaultTemplate[]>([...DEFAULT_TEMPLATES]);

const kinds = computed<SpecKindRow[]>(() =>
  KINDS.map(id => {
    const meta = KIND_META[id];
    return {
      id,
      name: meta.name,
      hint: meta.hint,
      required: [...meta.required],
      requiredAny: meta.requiredAny,
      metaHint: meta.metaHint
    };
  })
);

function useTemplate(code: string): void {
  void router.push({ name: 'new', query: { template: code } });
}

function goTemplates(): void {
  void router.push({ name: 'templates' });
}

onMounted(async () => {
  try {
    const res = await fetchTemplates(false);
    if (res.templates.length) templates.value = res.templates;
  } catch (err) {
    log.warn('模板清单加载失败，保留兜底清单', { err });
    // 离线 / 未登录时保留兜底清单
  }
});

const ctx: SpecViewContext = {
  kinds,
  templates,
  useTemplate,
  goTemplates
};
</script>

<template>
  <ThemeView page="spec" :device="device" :ctx="ctx" scope="inherit" />
</template>

<script setup lang="ts">
/**
 * 页面未就绪态（首次加载中 / 加载失败）
 *
 * 用一处分叉接管「错误优先于加载」的展示规则：有 error 画失败面板并暴露
 * `actions` 插槽放重试等动作；否则 loading 时画加载占位；都没有则不渲染。
 * 父级只需用 `v-if="!item"` 控制未就绪态与正文的互斥。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */

withDefaults(
  defineProps<{
    /** 加载失败原因；非空时优先展示失败面板 */
    error?: string;
    /** 是否正在加载 */
    loading?: boolean;
    /** 加载中的占位文案 */
    loadingText?: string;
  }>(),
  {
    error: '',
    loading: false,
    loadingText: '正在读取…'
  }
);
</script>

<template>
  <div v-if="error" class="panel empty page-state page-state--error">
    <strong role="alert">{{ error }}</strong>
    <div v-if="$slots.actions" class="page-state__actions">
      <slot name="actions" />
    </div>
  </div>

  <div v-else-if="loading" class="panel empty page-state page-state--loading" role="status">
    {{ loadingText }}
  </div>
</template>

<style scoped>
.page-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.page-state__actions {
  display: flex;
  gap: 8px;
}
</style>

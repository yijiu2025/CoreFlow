<script setup lang="ts">
/**
 * 页面级错误提示栈
 *
 * 把同一页同时可能出现的多条错误（加载 / 操作失败）收成一组，统一间距与
 * `role="alert"` 语义，避免模板里散落多条互不相关的 `<p class="error-line">`。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */

withDefaults(
  defineProps<{
    /** 依次展示的错误文案，空数组时不渲染任何 DOM */
    messages?: string[];
  }>(),
  { messages: () => [] }
);
</script>

<template>
  <div v-if="messages.length" class="alert-list">
    <p v-for="(message, index) in messages" :key="index" class="error-line alert-list__item" role="alert">
      {{ message }}
    </p>
  </div>
</template>

<style scoped>
.alert-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* 全局 `.error-line` 自带上下 8px 外边距，组内统一由 `.alert-list` 的 gap 控制 */
.alert-list__item {
  margin: 0;
}
</style>

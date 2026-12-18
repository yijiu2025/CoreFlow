<script setup lang="ts">
/**
 * 库浏览 · 集合卡片右键菜单（Teleport 到 body）
 *
 * 从 `standard/library/index.vue` 拆出：菜单提供「设置封面…」与「编辑集合…」
 * 两个入口；点哪项都先把菜单收起再交给外层打开对应弹窗。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { LibraryCollectionMenuTarget } from '../types';

/* ── 1. Props ────────────────────────────────────────────────────────── */

defineProps<{
  /** 右键菜单目标快照（null = 不渲染） */
  menu: LibraryCollectionMenuTarget | null;
}>();

const emit = defineEmits<{
  /** 点「设置封面…」打开封面弹窗 */
  (e: 'edit-cover'): void;
  /** 点「编辑集合…」打开编辑弹窗 */
  (e: 'edit-collection'): void;
}>();
</script>

<template>
  <Teleport to="body">
    <div
      v-if="menu"
      class="lib__covermenu"
      :style="{ left: menu.x + 'px', top: menu.y + 'px' }"
      role="menu"
      @click.stop
    >
      <div class="lib__covermenu-title">{{ menu.name }}</div>
      <button
        class="lib__covermenu-item lib__covermenu-item--on"
        type="button"
        role="menuitem"
        @click="emit('edit-cover')"
      >
        设置封面…
      </button>
      <button class="lib__covermenu-item" type="button" role="menuitem" @click="emit('edit-collection')">
        编辑集合…
      </button>
    </div>
  </Teleport>
</template>

<style scoped src="../styles/menus.css"></style>

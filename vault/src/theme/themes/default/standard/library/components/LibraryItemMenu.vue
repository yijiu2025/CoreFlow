<script setup lang="ts">
/**
 * 库浏览 · 条目封面右键菜单（Teleport 到 body）
 *
 * 从 `standard/library/index.vue` 拆出：结果卡 `overflow` 会裁菜单，所以整块
 * 菜单 Teleport 到 body；令牌挂在 documentElement 上，`--mauth-*` 依然生效。
 * 换封面进行中只对目标条目显示「更换中…」并禁用，避免并发删/传。
 *
 * 「更换封面…」现在打开公共封面设置弹窗（预设 / 上传 / 图片 URL / 代码），
 * 不再直接弹文件选择框 —— 因此这里也没有隐藏的 file input。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { LibraryViewContext } from '@/theme/views/library';
import type { LibraryItemMenuTarget } from '../types';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = defineProps<{
  /** 右键菜单目标快照（null = 不渲染） */
  menu: LibraryItemMenuTarget | null;
  /** 库浏览版式上下文（换封面状态） */
  ctx: LibraryViewContext;
}>();

const emit = defineEmits<{
  /** 点「更换封面…」：由外层关菜单并打开公用封面设置弹窗 */
  (e: 'edit-cover'): void;
  /** 点「查看详情」/「复制 ID」：由外层处理动作并关菜单 */
  (e: 'open', publicId: string): void;
  (e: 'copy', publicId: string): void;
}>();

const { replacingCover } = props.ctx;

/**
 * 点「更换封面…」：交给外层打开公用封面设置弹窗
 *
 * @returns 无
 */
function pickCover(): void {
  if (!props.menu || replacingCover.value) return;
  emit('edit-cover');
}
</script>

<template>
  <Teleport to="body">
    <template v-if="menu">
      <div class="lib__covermenu" :style="{ left: menu.x + 'px', top: menu.y + 'px' }" role="menu" @click.stop>
        <div class="lib__covermenu-title">{{ menu.title }}</div>
        <button
          class="lib__covermenu-item lib__covermenu-item--on"
          type="button"
          role="menuitem"
          :disabled="Boolean(replacingCover)"
          @click="pickCover"
        >
          {{ replacingCover === menu.publicId ? '更换中…' : '更换封面…' }}
        </button>
        <button class="lib__covermenu-item" type="button" role="menuitem" @click="emit('open', menu.publicId)">
          查看详情
        </button>
        <button class="lib__covermenu-item" type="button" role="menuitem" @click="emit('copy', menu.publicId)">
          复制 ID
        </button>
      </div>
    </template>
  </Teleport>
</template>

<style scoped src="../styles/menus.css"></style>

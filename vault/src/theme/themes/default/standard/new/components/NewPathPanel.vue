<script setup lang="ts">
/**
 * 新建入库 · 存放路径（两种模式共用的框架区）
 *
 * 展示「根目录 → 当前」面包屑 + 当前层可进入的子目录（快捷进入）。
 * 点某个节点只 emit，由父级调用 `selectPathNode` 决定写哪个字段，本组件不碰业务状态。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { PathNode } from '../useNewPath';

defineProps<{
  /** 当前模式（决定提示文案） */
  mode: 'content' | 'directory';
  /** 路径条节点（根 → 当前） */
  selectedPath: PathNode[];
  /** 当前层可进入的子目录 */
  currentChildren: PathNode[];
  /** 集合树读取失败原因（空串 = 正常） */
  collectionError: string;
}>();

const emit = defineEmits<{
  /** 回到根目录 */
  (e: 'choose-root'): void;
  /** 选中某个路径/子目录节点 */
  (e: 'select', node: PathNode): void;
}>();
</script>

<template>
  <section class="panel make__path">
    <div class="make__path-head">
      <strong>存放路径</strong>
    </div>

    <nav class="make__trail" aria-label="当前路径">
      <button
        class="make__trail-node"
        :class="{ 'make__trail-node--on': !selectedPath.length }"
        type="button"
        @click="emit('choose-root')"
      >
        根目录
      </button>
      <template v-for="node in selectedPath" :key="node.id">
        <svg class="make__trail-arrow" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m9.5 5 7 7-7 7" />
        </svg>
        <button
          class="make__trail-node"
          :class="{ 'make__trail-node--on': node.id === selectedPath[selectedPath.length - 1]?.id }"
          type="button"
          @click="emit('select', node)"
        >
          {{ node.name }}
        </button>
      </template>
      <span v-if="!selectedPath.length" class="faint make__trail-tail">/ 未归类</span>
    </nav>

    <div class="make__path-children">
      <button
        v-for="child in currentChildren"
        :key="child.id"
        class="make__crumb"
        type="button"
        @click="emit('select', child)"
      >
        <span>{{ child.name }}</span>
        <span class="make__crumb-arrow" aria-hidden="true">›</span>
      </button>
      <p v-if="!currentChildren.length" class="hint">这一层没有子目录了</p>
    </div>

    <div class="make__path-actions">
      <span class="hint">{{ mode === 'directory' ? '新目录将挂到上面高亮的目录' : '内容将存到上面高亮的目录' }}</span>
    </div>
    <p v-if="collectionError" class="hint">{{ collectionError }}</p>
  </section>
</template>

<style scoped src="../styles/path.css"></style>

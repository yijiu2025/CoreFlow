<script setup lang="ts">
/**
 * 新建入库 · 存放路径（框架区）
 *
 * 展示「根目录 → 当前」面包屑 + 当前层可进入的子目录（快捷进入）；
 * 「+ 新增」按钮与子目录 chips 并排，点击打开公用 `CollectionCreateDialog`
 * 新建子目录模态框（初始挂载到当前路径层），建好自动进到新目录。
 * 点某个路径节点只 emit，由父级调用 `selectPathNode` 决定写哪个字段，本组件不碰业务状态。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, ref } from 'vue';
import type { CreateViewContext } from '@/theme/views/new';
import type { CollectionDraft } from '@/theme/views/collections';
import { createCollection, uploadCollectionCover } from '@/api/vault';
import CollectionCreateDialog from '../../shared/CollectionCreateDialog.vue';
import type { PathNode } from '../useNewPath';

const props = defineProps<{
  /** 新建入库版式上下文（建目录动作与目录清单都来自这里） */
  ctx: CreateViewContext;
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

/* ── 新建子目录模态框 ─────────────────────────────────────────────────── */

const createOpen = ref(false);

/** 存放目录下拉选项（带缩进的全量树；当前路径层在弹窗里作为初始选中项） */
const parentOptions = computed(() => [
  { value: '', label: '根目录（顶层）' },
  ...props.ctx.collectionOptions.value.map(opt => ({
    value: String(opt.id),
    label: `${'— '.repeat(opt.depth)}${opt.name}`
  }))
]);

/** 初始挂载父级 = 当前路径链尾（根目录时为 null） */
const initialParentId = computed<number | null>(() =>
  props.selectedPath.length ? props.selectedPath[props.selectedPath.length - 1].id : null
);

/**
 * 模态框提交：建目录（image 封面暂存文件建好补传），成功后进入新目录并关闭弹窗
 *
 * @param draft 公用模态框回传的完整草稿
 * @param coverFile 暂存的上传图片（null = 没有）
 * @returns 无
 */
async function onCreateSubmit(draft: CollectionDraft, coverFile: File | null): Promise<void> {
  const isImageCover = Boolean(coverFile);
  props.ctx.dirError.value = '';
  try {
    const created = await createCollection({
      name: draft.name,
      parentId: draft.parentId,
      description: draft.docMd,
      cover: isImageCover ? '' : draft.cover,
      coverType: isImageCover ? 'image' : draft.coverType,
      coverPosition: isImageCover || /^https?:\/\//i.test(draft.cover) ? draft.coverPosition : ''
    });
    if (isImageCover && coverFile) {
      try {
        await uploadCollectionCover(created.id, coverFile, draft.coverPosition);
      } catch (err) {
        props.ctx.dirError.value =
          err instanceof Error ? `目录已建好，但封面图片没传上：${err.message}` : '封面图片没传上，可到集合管理重试';
        createOpen.value = false;
        return;
      }
    }
    createOpen.value = false;
    // 集合树强刷：其他层级的下拉 / 路径立刻出现新目录（失败不影响「进入新目录」）
    try {
      await props.ctx.refreshCollections();
    } catch {
      /* loadCollections 内部已兜底 collectionError */
    }
    // 建好直接进入新目录（内容归属跟着走）
    emit('select', { id: created.id, name: created.name, depth: created.depth, parentId: created.parentId ?? null });
  } catch (err) {
    props.ctx.dirError.value = err instanceof Error ? err.message : '新建目录失败';
  }
}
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
      <!-- 新增：与子目录 chips 并排，打开公用新建目录模态框 -->
      <button class="make__crumb make__crumb--add" type="button" @click="createOpen = true">+ 新增</button>
    </div>

    <p v-if="collectionError" class="hint">{{ collectionError }}</p>

    <CollectionCreateDialog
      v-if="createOpen"
      title="新建目录"
      :parent-options="parentOptions"
      :initial-parent-id="initialParentId"
      :busy="ctx.dirBusy.value"
      :error="ctx.dirError.value"
      @close="createOpen = false"
      @submit="onCreateSubmit"
    />
  </section>
</template>

<style scoped src="../styles/path.css"></style>

<script setup lang="ts">
/**
 * 条目详情 · 版式（桌面端）
 *
 * 本文件是**框架（壳）**，不是内容：
 *   固定工具条（`.detail__bar`，随滚动贴顶）—— 导航（返回 + 面包屑）与全部页面级
 *      动作（预览模式 / 编辑资料 / 上传文件 / 发布·收回 / 删除）；
 *   状态区 —— 未就绪时由 `PageState`（加载失败优先于加载中）接管，页面级错误统一
 *      走 `AlertList` 提示栈；已就绪才渲染编辑弹窗与积木正文。
 *
 * [!] 字号只有五级：22 标题 / 17 规格值 / 14 正文 / 12.5 段标题 / 11 元信息。
 * 要强调请用颜色与字重，不新增字号。
 *
 * 所有取值都来自 `ctx`；本文件不判断 role 优先级、不拼接口地址、不做单位换算 ——
 * 轨道树在容器里已摊平成带 `depth` / `rails` 的数组，这里不递归。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, defineAsyncComponent, unref } from 'vue';
import AlertList from '@/components/AlertList.vue';
import PageState from '@/components/PageState.vue';
import type { ItemViewContext } from '@/theme/views/item';
import ItemEditDialog from './ItemEditDialog.vue';
import { useOverlayKeys } from './useOverlayKeys';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = defineProps<{ ctx: ItemViewContext }>();

const {
  item,
  loading,
  error,
  collectionCrumbs,
  publishing,
  publishError,
  publish,
  unpublish,
  removeItem,
  reload,
  back,
  goLibrary,
  goCollections,
  goCollection,
  canManageCollections,
  editing,
  cancelEdit,
  startEdit,
  /* 权限与预览模式：能力看权限码，归属看服务端下发的 owned */
  hasPermission,
  previewMode,
  togglePreviewMode,
  /* 模板绑定的积木：内容显示什么、按什么顺序显示，全看 extraBlocks */
  extraBlocks,
  extraBlockOrder,
  loadBlockComponent
} = props.ctx;

/* ── 2. 常量与局部状态 ───────────────────────────────────────────────── */

/** 复用操作图标路径，避免同一套 SVG path 在模板里重复粘贴 */
const TRASH_ICON_PATHS = ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6', 'M10 11v6', 'M14 11v6'] as const;

/** 积木 Vue 展示组件缓存：按 code 懒加载一次异步组件定义 */
const blockComponentCache = new Map<string, ReturnType<typeof defineAsyncComponent>>();

/* ── 3. 计算属性 ─────────────────────────────────────────────────────── */

const isPublic = computed(() => unref(item)?.visibility === 'public');
const isPublishing = computed(() => Boolean(unref(publishing)));
/** 本人创建或管理员（服务端最小归属判据；前端不拿数字 userId 自行比对） */
const owned = computed(() => Boolean(unref(item)?.permissions?.owned));
/** 能不能编辑：有归属 + 持 `vault:item:write` 权限码 */
const canEdit = computed(() => owned.value && hasPermission('vault:item:write'));
/** 能不能删除：有归属 + 持 `vault:item:delete` 权限码（与编辑分开判） */
const canDelete = computed(() => owned.value && hasPermission('vault:item:delete'));

const publishLabel = computed(() => {
  if (isPublic.value) return isPublishing.value ? '处理中…' : '收回公开';
  return isPublishing.value ? '发布中…' : '发布为公开';
});

const publishTitle = computed(() => (isPublic.value ? '收回后仅管理员可读' : '同库其他登录用户可读'));

/**
 * 页面级错误提示栈：有 item 时展示加载/操作失败（error），并合并发布/收回失败（publishError）
 * 无 item 时错误由 PageState 接管，这里不再重复展示
 */
const pageAlerts = computed(() => {
  const list: string[] = [];
  if (item.value && error.value) list.push(error.value);
  if (publishError.value) list.push(publishError.value);
  return list;
});

/** 模板绑定的积木（只保留有 Vue 展示组件的块，按模板顺序） */
const resolvedExtraBlocks = computed(() =>
  unref(extraBlocks).flatMap(extra => {
    const component = extra.hasVueComponent ? vueBlockComponent(extra.code) : null;
    return component ? [{ extra, component, order: extraBlockOrder(extra) }] : [];
  })
);

/* ── 4. 辅助函数 ─────────────────────────────────────────────────────── */

function vueBlockComponent(code: string) {
  if (blockComponentCache.has(code)) return blockComponentCache.get(code) ?? null;
  const loader = loadBlockComponent(code);
  if (!loader) return null;
  const comp = defineAsyncComponent(loader as () => Promise<never>);
  blockComponentCache.set(code, comp);
  return comp;
}

/* ── 5. 动作处理 ─────────────────────────────────────────────────────── */

function onTogglePublish(): void {
  if (isPublic.value) unpublish();
  else publish();
}

/* ── 6. 组合式函数与监听 ─────────────────────────────────────────────── */

useOverlayKeys({ editing, cancelEdit });
</script>

<template>
  <div class="detail" data-mauth-view="default">
    <!-- 固定工具条 -->
    <div class="detail__bar">
      <div class="detail__bar-nav">
        <button class="backbtn" type="button" title="返回上一页" @click="back">
          <span class="backbtn__arrow" aria-hidden="true">←</span>
          <span>返回</span>
        </button>
        <nav class="detail__crumb" aria-label="位置">
          <button class="detail__link" type="button" @click="goLibrary">库浏览</button>
          <template v-if="canManageCollections">
            <span class="detail__sep" aria-hidden="true">›</span>
            <button class="detail__link" type="button" @click="goCollections">集合</button>
          </template>
          <template v-for="(crumb, index) in collectionCrumbs" :key="crumb.id">
            <span class="detail__sep" aria-hidden="true">›</span>
            <button
              class="detail__link detail__coll"
              :class="{ 'is-current': index === collectionCrumbs.length - 1 }"
              :aria-current="index === collectionCrumbs.length - 1 ? 'true' : undefined"
              type="button"
              :title="`在库浏览里筛出「${crumb.name}」`"
              @click="goCollection(crumb.id)"
            >
              {{ crumb.name }}
            </button>
          </template>
        </nav>
      </div>

      <div v-if="item && canEdit" class="detail__bar-actions">
        <button
          class="btn btn--ghost detail__preview"
          :class="{ 'is-on': previewMode }"
          type="button"
          :title="previewMode ? '回到编辑视角' : '以访客视角查看'"
          @click="togglePreviewMode"
        >
          {{ previewMode ? '退出预览' : '预览' }}
        </button>
        <template v-if="!previewMode">
          <button class="btn" :class="{ 'btn--primary': isPublic }" type="button" @click="startEdit">编辑资料</button>
          <button
            class="btn detail__publish"
            :class="{ 'btn--primary': !isPublic }"
            type="button"
            :disabled="isPublishing"
            :aria-busy="isPublishing"
            :title="publishTitle"
            @click="onTogglePublish"
          >
            {{ publishLabel }}
          </button>
          <button
            v-if="canDelete"
            class="btn btn--ghost detail__danger"
            type="button"
            aria-label="删除条目"
            title="删除条目"
            @click="removeItem"
          >
            <svg
              aria-hidden="true"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.9"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path v-for="(d, i) in TRASH_ICON_PATHS" :key="i" :d="d" />
            </svg>
          </button>
        </template>
      </div>
    </div>

    <!-- 未就绪态：错误优先于加载，加载中占位；已就绪时走下方正文 -->
    <PageState v-if="!item" :error="error" :loading="loading" loading-text="正在读取条目…">
      <template #actions>
        <button class="btn" type="button" :disabled="loading" @click="reload">重试</button>
        <button class="btn btn--ghost" type="button" @click="goLibrary">回库浏览</button>
      </template>
    </PageState>

    <template v-else>
      <!-- 内容区：模板绑定的积木（Vue 展示组件） -->
      <section
        v-for="block in resolvedExtraBlocks"
        :key="block.extra.code"
        class="panel extrablock"
        :style="{ order: block.order }"
      >
        <component :is="block.component" :ctx="ctx" :config="block.extra.config" />
      </section>
    </template>
  </div>
  <!-- 页面级提示：加载失败（有 item 时）/ 发布或操作失败，统一收进提示栈 -->
  <AlertList :messages="pageAlerts" />

  <!-- 编辑弹窗 -->
  <ItemEditDialog :ctx="ctx" />
</template>

<style scoped src="./styles/page.css"></style>
<style scoped src="./styles/responsive.css"></style>

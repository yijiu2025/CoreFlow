<script setup lang="ts">
/**
 * 集合管理 · 只读预览弹窗（封面 + 说明 + 条目列表）
 *
 * 从 `standard/collections/index.vue` 迁出：打开时通过 `ctx.loadPreview(row)` 取条目，
 * 数据加载与封面破图兜底都在本组件内；跳库浏览由父级处理（`go-library`），
 * 本组件不碰路由，只发事件。
 *
 * [!] 破图兜底（沿用库页卡片一致策略）：文件被删 / 地址失效时直接渲染 `<img>` 会让
 *     浏览器把 alt 文本铺满卡片、内容撑高，表现为「巨大空白卡 + 破图图标」。
 *     失败后换成首字占位，避免撑乱网格。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, onMounted, ref } from 'vue';
import { createLogger } from 'wb-logkit';
import { onMaskClick, onMaskPointerDown } from '@/utils/mask-click';
import { coverImageStyle } from '@/utils/cover-editor';
import type { CollectionRow, CollectionsViewContext, PreviewItem } from '@/theme/views/collections';

const log = createLogger('vault:collections-preview-dialog');

/* ── 1. Props & Emits ────────────────────────────────────────────────── */

const props = defineProps<{
  ctx: CollectionsViewContext;
  /** 被预览的集合行（由父级 v-if 保证非空） */
  row: CollectionRow;
}>();

const emit = defineEmits<{
  /** 关闭弹窗 */
  (e: 'close'): void;
  /** 用户点「去库浏览看全部」：关预览并跳库浏览 */
  (e: 'go-library', row: CollectionRow): void;
}>();

/* ── 2. 数据加载 ─────────────────────────────────────────────────────── */

const items = ref<PreviewItem[]>([]);
const loading = ref(false);
const error = ref('');

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    items.value = await props.ctx.loadPreview(props.row);
  } catch (err) {
    log.warn('读取集合预览条目失败', { err });
    error.value = err instanceof Error ? err.message : '读取集合条目失败';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void load();
});

/* ── 3. 破图占位 ─────────────────────────────────────────────────────── */

/** 加载失败的封面地址（按引用替换 Set 触发更新） */
const brokenCovers = ref<Set<string>>(new Set());

function markBroken(url: string): void {
  const next = new Set(brokenCovers.value);
  next.add(url);
  brokenCovers.value = next;
}

function showCover(url: string | null): boolean {
  return Boolean(url) && !brokenCovers.value.has(url as string);
}

/* ── 4. 封面源与动作 ─────────────────────────────────────────────────── */

/** 封面源：显式 coverType=html（或旧数据 < 开头兜底）走 iframe，其余 URL 走 <img> */
const coverSrc = computed(() => {
  const raw = String(props.row.cover || '').trim();
  const isHtml = props.row.coverType === 'html' || (!props.row.coverType && raw.startsWith('<'));
  return isHtml ? raw : '';
});

const coverUrl = computed(() => {
  const raw = String(props.row.cover || '').trim();
  const isHtml = props.row.coverType === 'html' || (!props.row.coverType && raw.startsWith('<'));
  return raw && !isHtml ? raw : '';
});

function close(): void {
  emit('close');
}

function goToLibrary(): void {
  emit('go-library', props.row);
}
</script>

<template>
  <Teleport to="body">
    <div class="c-mask c-mask--preview" @pointerdown="onMaskPointerDown" @click="onMaskClick($event, close)">
      <div class="c-modal c-modal--preview" role="dialog" aria-modal="true" :aria-label="`预览 ${row.name}`">
        <div class="c-modal__head">
          <strong>{{ row.name }}</strong>
          <button class="c-modal__close" type="button" aria-label="关闭" title="关闭" @click="close">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div class="c-modal__body">
          <div class="c-pv-cover">
            <iframe
              v-if="coverSrc"
              class="c-pv-cover__frame"
              :srcdoc="coverSrc"
              sandbox="allow-scripts"
              title="集合封面"
            ></iframe>
            <div v-else-if="coverUrl" class="c-pv-cover__frame">
              <img class="c-pv-cover__img" :style="coverImageStyle(row.coverPosition)" :src="coverUrl" alt="集合封面" />
            </div>
            <div v-else class="c-pv-cover__empty">默认流光封面</div>
          </div>

          <!-- 集合说明：纯文字按原样显示（无说明不显示这块） -->
          <div v-if="row.docMd" class="c-pv-doc">
            <p class="c-pv-doc__text">{{ row.docMd }}</p>
          </div>

          <div class="c-pv-list">
            <p class="c-hint">这个集合下的条目（含子集，最多 12 条）</p>
            <p v-if="loading" class="c-hint">读取中…</p>
            <p v-else-if="error" class="c-error">{{ error }}</p>
            <div v-else-if="items.length" class="c-pv-grid">
              <div v-for="item in items" :key="item.publicId" class="c-pv-card">
                <img
                  v-if="showCover(item.coverUrl)"
                  class="c-pv-card__img"
                  :style="coverImageStyle(item.coverPosition)"
                  :src="item.coverUrl as string"
                  :alt="item.title"
                  @error="markBroken(item.coverUrl as string)"
                />
                <div v-else class="c-pv-card__ph" aria-hidden="true">{{ item.title.slice(0, 1) }}</div>
                <div class="c-pv-card__meta">
                  <strong :title="item.title">{{ item.title }}</strong>
                  <span>{{ item.collectionName || '未归类' }}</span>
                </div>
              </div>
            </div>
            <p v-else class="c-hint">这个集合还没有条目</p>
          </div>
        </div>

        <div class="c-modal__foot">
          <button class="btn btn--ghost" type="button" @click="close">关闭</button>
          <button class="btn btn--primary" type="button" @click="goToLibrary">去库浏览看全部</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped src="../styles/dialog.css"></style>

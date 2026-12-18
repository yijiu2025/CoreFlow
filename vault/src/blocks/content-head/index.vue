<script setup lang="ts">
/**
 * 内容头积木 · 纯展示组件
 *
 * 展示条目头部四项基础信息：名称 / 简介 / publicId / 标签。
 * 数据全部来自 `ctx.item.value`（条目详情与预览上下文同构），组件不请求接口、
 * 不判身份、不写预览分支；publicId 提供纯前端复制（不写库）。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { computed, onBeforeUnmount, ref } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import type { ItemViewContext } from '@/theme/views/item';
import { copyText } from '@/utils/format';

const props = defineProps<{
  /** 条目上下文（详情页 / 预览上下文统一注入） */
  ctx: ItemViewContext;
  /** 模板槽位 config（内容头不读配置） */
  config?: Record<string, unknown>;
}>();

/** 标签归一：兼容数组与分隔文本，去空、去重、保持原顺序 */
function normalizeTags(raw: unknown): string[] {
  const source = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,，、\s]+/) : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of source) {
    const tag = String(entry ?? '').trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

const title = computed(() => String(props.ctx.item.value?.title || '').trim() || '未命名条目');
const summary = computed(() => String(props.ctx.item.value?.summary || '').trim());
const publicId = computed(() => String(props.ctx.item.value?.publicId || '').trim());
const tags = computed(() => normalizeTags(props.ctx.item.value?.tags));

const copied = ref(false);
let copyTimer: ReturnType<typeof setTimeout> | null = null;

/** 复制 publicId（纯前端行为，不请求接口） */
async function onCopyId(): Promise<void> {
  if (!publicId.value) return;
  const ok = await copyText(publicId.value);
  if (!ok) return;
  copied.value = true;
  if (copyTimer) clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copied.value = false;
  }, 1600);
}

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer);
});
</script>

<template>
  <section class="ch">
    <div class="ch__top">
      <div class="ch__main">
        <h2 class="ch__title" :title="title">{{ title }}</h2>
        <p v-if="summary" class="ch__summary">{{ summary }}</p>
      </div>

      <div v-if="publicId" class="ch__id" :title="`publicId：${publicId}`">
        <span class="ch__id-label">publicId</span>
        <code class="ch__id-code">{{ publicId }}</code>
        <button
          class="ch__copy"
          type="button"
          :aria-label="copied ? '已复制 publicId' : '复制 publicId'"
          :title="copied ? '已复制' : '复制 publicId'"
          @click="onCopyId"
        >
          <BlockIcon :name="copied ? 'check' : 'copy'" :size="13" />
          <span>{{ copied ? '已复制' : '复制' }}</span>
        </button>
      </div>
    </div>

    <div v-if="tags.length" class="ch__tags" aria-label="标签">
      <span class="ch__tags-label">标签</span>
      <ul class="ch__tag-list">
        <li v-for="tag in tags" :key="tag" class="ch__tag">{{ tag }}</li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
/* =========================================================================
 * 内容头 · 条目头部信息（名称 / 简介 / publicId / 标签）
 * 颜色一律走主题令牌 --mauth-*（浅色 / 深色自适应）；
 * 字号沿用详情页五级刻度：22 标题 / 17 / 14 正文 / 12.5 / 11 元信息。
 * ========================================================================= */

.ch {
  --fs-xs: 11px;
  --fs-sm: 12.5px;
  --fs-base: 14px;
  --fs-xl: 22px;

  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  padding: 18px 20px 16px;
  color: var(--mauth-text);
  font-size: var(--fs-base);
  line-height: 1.5;
}

.ch__top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px 16px;
  flex-wrap: wrap;
  min-width: 0;
}

.ch__main {
  flex: 1 1 260px;
  min-width: 0;
}

.ch__title {
  margin: 0;
  font-size: var(--fs-xl);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.015em;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

.ch__summary {
  margin: 7px 0 0;
  font-size: var(--fs-base);
  line-height: 1.65;
  color: var(--mauth-text-mid);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* ── publicId 胶囊 ──────────────────────────────────────────────────
   三段（label / 等宽 ID / 复制键）必须共用一个行盒：
   中文与等宽字体的 ascent/descent 不同，若让各段按自身基线排版就会
   一高一低；统一 inline-flex + align-items:center，并给三段相同的
   line-height:1 与外层等高约束，视觉基线才对得齐。
   ID 是这行的重点：主色 + 700 重 + 浅主色底托住，label 退成辅助灰。 */
.ch__id {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 100%;
  height: 32px;
  padding: 0 4px 0 11px;
  border: 1px solid var(--mauth-border);
  border-radius: 999px;
  background: var(--mauth-surface-2);
  line-height: 1;
  white-space: nowrap;
}

.ch__id-label {
  flex: none;
  font-size: var(--fs-xs);
  font-weight: 500;
  line-height: 1;
  letter-spacing: 0.02em;
  color: var(--mauth-text-faint);
}

.ch__id-code {
  min-width: 0;
  display: inline-block;
  overflow: hidden;
  padding: 3px 7px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--mauth-primary) 9%, transparent);
  color: var(--mauth-primary);
  font-family: var(--font-mono);
  font-size: var(--fs-sm);
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ch__copy {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 24px;
  padding: 0 9px 0 7px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: var(--fs-xs);
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 0.15s,
    border-color 0.15s,
    color 0.15s;
}

.ch__copy :deep(svg) {
  flex: none;
  display: block;
}

.ch__copy span {
  display: inline-block;
  line-height: 1;
}

.ch__copy:hover {
  border-color: color-mix(in srgb, var(--mauth-primary) 28%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-primary) 8%, var(--mauth-surface));
  color: color-mix(in srgb, var(--mauth-primary) 86%, var(--mauth-text));
}

.ch__copy:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--mauth-primary) 55%, transparent);
  outline-offset: 1px;
}

/* ── 标签行 ───────────────────────────────────────────────────────── */
.ch__tags {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ch__tags-label {
  flex: none;
  font-size: var(--fs-xs);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--mauth-text-faint);
}

.ch__tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  min-width: 0;
}

.ch__tag {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border: 1px solid color-mix(in srgb, var(--mauth-primary) 22%, var(--mauth-border));
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-primary) 8%, var(--mauth-surface));
  color: color-mix(in srgb, var(--mauth-primary) 80%, var(--mauth-text));
  font-size: var(--fs-sm);
  font-weight: 500;
  line-height: 1.45;
  white-space: nowrap;
}

/* ── 响应式 ───────────────────────────────────────────────────────── */
@media (max-width: 640px) {
  .ch {
    padding: 16px 14px 14px;
    gap: 10px;
  }

  .ch__top {
    gap: 8px 10px;
  }

  .ch__title {
    font-size: 20px;
  }

  .ch__copy span {
    display: none;
  }

  .ch__copy {
    width: 24px;
    padding: 0;
    justify-content: center;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ch__copy {
    transition-duration: 0.01ms !important;
  }
}
</style>

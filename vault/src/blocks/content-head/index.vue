<script setup lang="ts">
/**
 * 内容头积木 · 纯展示组件
 *
 * 展示条目头部基础信息：名称 + 可见性徽章 / 轻量 ID 胶囊（复制）/ 简介（两行折叠）/
 * 标签（+N 折叠）/ 更新时间。数据全部来自 `ctx.item.value`（条目详情与预览上下文同构），
 * 组件不请求接口、不判身份、不写预览分支；publicId 提供纯前端复制（不写库）。
 *
 * 外框由宿主负责：详情页 `section.panel.extrablock`、积木预览弹窗
 * `section.panel.tpl-previewdialog__card` 提供白底 / 边框 / 圆角 / 阴影，本组件不带外框。
 *
 * 配色参考稿（Tailwind slate / indigo / emerald）全部映射到 `--mauth-*` 主题令牌：
 *   · slate 底/字/描边 → surface / surface-2 / surface-3 / text / text-mid / text-faint / border
 *   · indigo 链接色     → primary
 *   · emerald 成功/公开 → accent（public 徽章、复制成功态、Toast 对勾）
 *   · 高级会员/管理员   → warn / text-mid
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import type { ItemViewContext } from '@/theme/views/item';
import { copyText, formatDateTime } from '@/utils/format';
import { visibilityMeta } from '@/utils/visibility';

/* AI 提示词动作来自容器（组件不请求接口） */
const aiPromptLoading = computed(() => Boolean(props.ctx.aiPromptLoading?.value));
function onCopyAiPrompt(): void {
  void props.ctx.copyAiPrompt?.();
}

const props = defineProps<{
  /** 条目上下文（详情页 / 预览上下文统一注入） */
  ctx: ItemViewContext;
  /** 模板槽位 config（内容头不读配置） */
  config?: Record<string, unknown>;
}>();

/** 标签折叠阈值：超过后只显示前 3 个，其余收进 `+N` */
const MAX_VISIBLE_TAGS = 3;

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

/**
 * 可见性徽章：词表来自 `@/utils/visibility` 单一来源。
 * 条目缺少合法档位（含历史 `private` / 空值）时不渲染，避免 normalize 回落成「仅管理员」误导展示。
 */
const visibility = computed(() => {
  const raw = String(props.ctx.item.value?.visibility ?? '').trim();
  if (raw !== 'public' && raw !== 'vip_only' && raw !== 'admin_only') return null;
  return visibilityMeta(raw);
});

/** 更新时间（日期，`YYYY-MM-DD`；非法或缺失时不渲染） */
const updatedDate = computed(() => {
  const text = formatDateTime(props.ctx.item.value?.updatedAt);
  return text === '—' ? '' : text.slice(0, 10);
});

/* ── 标签折叠 ─────────────────────────────────────────────────────── */
const tagsExpanded = ref(false);
const visibleTags = computed(() => (tagsExpanded.value ? tags.value : tags.value.slice(0, MAX_VISIBLE_TAGS)));
const hiddenTagCount = computed(() => Math.max(0, tags.value.length - MAX_VISIBLE_TAGS));
watch(tags, list => {
  if (list.length <= MAX_VISIBLE_TAGS) tagsExpanded.value = false;
});

/* ── 简介两行折叠 ─────────────────────────────────────────────────── */
const summaryEl = ref<HTMLElement | null>(null);
const summaryOverflow = ref(false);
const descExpanded = ref(false);

/** 临时放开/收紧 line-clamp 量「全文高度 vs 两行高度」，判断简介是否真的溢出 */
function measureSummary(): void {
  const el = summaryEl.value;
  if (!el || !summary.value) {
    summaryOverflow.value = false;
    descExpanded.value = false;
    return;
  }
  el.style.setProperty('display', 'block');
  el.style.setProperty('-webkit-line-clamp', 'unset');
  const full = el.scrollHeight;
  el.style.setProperty('display', '-webkit-box');
  el.style.setProperty('-webkit-line-clamp', '2');
  const clamped = el.clientHeight;
  el.style.removeProperty('-webkit-line-clamp');
  el.style.removeProperty('display');
  const overflow = full > clamped + 1;
  summaryOverflow.value = overflow;
  if (!overflow) descExpanded.value = false;
}

function toggleSummary(): void {
  descExpanded.value = !descExpanded.value;
}

watch(summary, () => {
  void nextTick(measureSummary);
});

/* ── 复制 publicId + Toast ────────────────────────────────────────── */
const copied = ref(false);
const toastVisible = ref(false);
let copyTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

/** 复制 publicId（纯前端行为，不请求接口）；按钮态 1.6s 复原、Toast 1.8s 消失 */
async function onCopyId(): Promise<void> {
  if (!publicId.value) return;
  const ok = await copyText(publicId.value);
  if (!ok) return;
  copied.value = true;
  toastVisible.value = true;
  if (copyTimer) clearTimeout(copyTimer);
  if (toastTimer) clearTimeout(toastTimer);
  copyTimer = setTimeout(() => {
    copied.value = false;
  }, 1600);
  toastTimer = setTimeout(() => {
    toastVisible.value = false;
  }, 1800);
}

onMounted(() => {
  void nextTick(measureSummary);
  window.addEventListener('resize', measureSummary);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', measureSummary);
  if (copyTimer) clearTimeout(copyTimer);
  if (toastTimer) clearTimeout(toastTimer);
});
</script>

<template>
  <section class="ch">
    <!-- 顶部行：左侧标题 + 可见性徽章，右侧轻量 ID 胶囊（含复制） -->
    <div class="ch__top">
      <div class="ch__main">
        <div class="ch__heading">
          <h2 class="ch__title" :title="title">{{ title }}</h2>
          <span v-if="visibility" class="ch__badge" :data-tone="visibility.tone" :title="visibility.hint">
            <span class="ch__badge-dot" aria-hidden="true"></span>
            {{ visibility.label }}
          </span>
        </div>
      </div>

      <div v-if="publicId" class="ch__id" :title="`publicId：${publicId}`">
        <span class="ch__id-label">ID</span>
        <span class="ch__id-sep" aria-hidden="true">·</span>
        <code class="ch__id-code">{{ publicId }}</code>
        <button
          class="ch__copy"
          :class="{ 'is-copied': copied }"
          type="button"
          :aria-label="copied ? '已复制 ID' : '复制 ID'"
          :title="copied ? '已复制' : '复制 ID'"
          @click="onCopyId"
        >
          <BlockIcon :name="copied ? 'check' : 'copy'" :size="13" />
          <span>{{ copied ? '已复制' : '复制' }}</span>
        </button>
        <span class="ch__id-sep" aria-hidden="true">·</span>
        <button
          class="ch__copy"
          type="button"
          :disabled="aiPromptLoading"
          aria-label="复制资源 AI 提示词（含资源 ID、获取方式与积木说明，可直接粘给任意 AI）"
          title="复制资源 AI 提示词：粘给任意 AI，它就能自己取用这个资源"
          @click="onCopyAiPrompt"
        >
          <BlockIcon :name="aiPromptLoading ? 'clock' : 'copy'" :size="13" />
          <span>{{ aiPromptLoading ? '取词中…' : 'AI 提示词' }}</span>
        </button>
      </div>
    </div>

    <!-- 简介：控制行宽（68ch），两行截断；仅真的溢出时显示「展开全部 / 收起」 -->
    <div v-if="summary" class="ch__desc">
      <p ref="summaryEl" class="ch__summary" :class="{ 'ch__summary--open': descExpanded }">{{ summary }}</p>
      <button
        v-if="summaryOverflow"
        class="ch__more"
        type="button"
        :aria-expanded="descExpanded"
        @click="toggleSummary"
      >
        {{ descExpanded ? '收起' : '展开全部' }}
      </button>
    </div>

    <!-- 底部行：标签（前 3 个 + `+N` 折叠）+ 更新时间 -->
    <div v-if="tags.length || updatedDate" class="ch__foot">
      <div v-if="tags.length" class="ch__tags" aria-label="标签">
        <BlockIcon name="tag" :size="14" class="ch__tags-icon" />
        <ul class="ch__tag-list">
          <li v-for="(tag, idx) in visibleTags" :key="tag">
            <span class="ch__tag" :class="{ 'ch__tag--lead': idx === 0 }">{{ tag }}</span>
          </li>
          <li v-if="hiddenTagCount > 0 && !tagsExpanded">
            <button
              class="ch__tag ch__tag--more"
              type="button"
              :aria-label="`展开其余 ${hiddenTagCount} 个标签`"
              :title="`展开其余 ${hiddenTagCount} 个标签`"
              @click="tagsExpanded = true"
            >
              +{{ hiddenTagCount }}
            </button>
          </li>
          <li v-if="hiddenTagCount > 0 && tagsExpanded">
            <button class="ch__tag ch__tag--less" type="button" @click="tagsExpanded = false">收起</button>
          </li>
        </ul>
      </div>

      <div v-if="updatedDate" class="ch__time">
        <BlockIcon name="clock" :size="13" />
        <time :datetime="updatedDate">更新于 {{ updatedDate }}</time>
      </div>
    </div>
  </section>

  <!-- 复制成功 Toast：固定底部居中，不拦截点击；挂在 body 上避免被祖先 transform / overflow 截断 -->
  <Teleport to="body">
    <Transition name="ch-toast">
      <div v-if="toastVisible" class="ch-toast" role="status" aria-live="polite">
        <span class="ch-toast__pill">
          <BlockIcon name="check" :size="14" class="ch-toast__icon" />
          <span class="ch-toast__text">已复制 {{ publicId }}</span>
        </span>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* =========================================================================
 * 内容头 · 条目头部信息（名称 / 可见性 / publicId / 简介 / 标签 / 更新时间）
 * 颜色一律走主题令牌 --mauth-*（浅色 / 深色自适应）；
 * 字号沿用详情页五级刻度：22 标题 / 17 / 14 正文 / 12.5 / 11 元信息。
 * 外框（白底 / 边框 / 圆角 / 阴影）由宿主 `.panel` 提供，本组件不重复画卡。
 * ========================================================================= */

.ch {
  --fs-xs: 11px;
  --fs-sm: 12.5px;
  --fs-base: 14px;
  --fs-xl: 22px;

  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 20px 22px 18px;
  color: var(--mauth-text);
  font-size: var(--fs-base);
  line-height: 1.5;
}

/* ── 顶部行 ───────────────────────────────────────────────────────── */
.ch__top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px 24px;
  min-width: 0;
}

.ch__main {
  flex: 1 1 280px;
  min-width: 0;
}

.ch__heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  min-width: 0;
}

.ch__title {
  margin: 0;
  font-size: var(--fs-xl);
  font-weight: 650;
  line-height: 1.3;
  letter-spacing: -0.015em;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

/* ── 可见性徽章（圆点 + 文案；色调按 data-tone 走令牌） ────────────── */
.ch__badge {
  --ch-tone: var(--mauth-text-mid);
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 8px;
  border: 1px solid color-mix(in srgb, var(--ch-tone) 28%, var(--mauth-border));
  border-radius: 999px;
  background: color-mix(in srgb, var(--ch-tone) 10%, var(--mauth-surface));
  color: color-mix(in srgb, var(--ch-tone) 78%, var(--mauth-text));
  font-size: var(--fs-xs);
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
}

.ch__badge[data-tone='public'] {
  --ch-tone: var(--mauth-accent);
}

.ch__badge[data-tone='vip'] {
  --ch-tone: var(--mauth-warn);
}

.ch__badge[data-tone='admin'] {
  --ch-tone: var(--mauth-text-mid);
}

.ch__badge-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ch-tone);
}

/* ── 轻量 ID 胶囊（ID · 等宽值 + 复制键） ────────────────────────────
   三段 + 复制键必须共用一个行盒：中文与等宽字体 ascent/descent 不同，
   统一 inline-flex + align-items:center + line-height:1 才能对齐基线。 */
.ch__id {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  height: 30px;
  padding: 0 4px 0 10px;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  background: var(--mauth-surface-2);
  line-height: 1;
  white-space: nowrap;
}

.ch__id-label {
  flex: none;
  font-size: var(--fs-xs);
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.03em;
  color: var(--mauth-text-faint);
  user-select: none;
}

.ch__id-sep {
  flex: none;
  font-size: var(--fs-xs);
  line-height: 1;
  color: var(--mauth-text-faint);
  user-select: none;
}

.ch__id-code {
  min-width: 0;
  display: inline-block;
  overflow: hidden;
  font-family: var(--font-mono);
  font-size: var(--fs-sm);
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.01em;
  color: var(--mauth-text);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ch__copy {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px 0 5px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: var(--fs-xs);
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 0.15s,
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
  background: var(--mauth-surface-3);
  color: var(--mauth-text);
}

.ch__copy:disabled {
  opacity: 0.55;
  cursor: default;
}

.ch__copy:disabled:hover {
  background: transparent;
  color: var(--mauth-text-mid);
}

.ch__copy.is-copied {
  background: color-mix(in srgb, var(--mauth-accent) 12%, transparent);
  color: color-mix(in srgb, var(--mauth-accent) 78%, var(--mauth-text));
}

.ch__copy:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--mauth-primary) 55%, transparent);
  outline-offset: 1px;
}

/* ── 简介（两行截断 + 展开/收起） ─────────────────────────────────── */
.ch__desc {
  margin-top: 10px;
  max-width: 68ch;
  min-width: 0;
}

.ch__summary {
  margin: 0;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: var(--fs-base);
  line-height: 1.65;
  color: var(--mauth-text-mid);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.ch__summary--open {
  display: block;
  -webkit-line-clamp: unset;
  overflow: visible;
}

.ch__more {
  margin-top: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: color-mix(in srgb, var(--mauth-primary) 88%, var(--mauth-text));
  font-size: var(--fs-sm);
  font-weight: 600;
  line-height: 1.5;
  cursor: pointer;
}

.ch__more:hover {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.ch__more:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--mauth-primary) 55%, transparent);
  outline-offset: 2px;
  border-radius: 4px;
}

/* ── 底部行：标签 + 更新时间 ──────────────────────────────────────── */
.ch__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--mauth-border);
  min-width: 0;
}

.ch__tags {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ch__tags-icon {
  flex: none;
  color: var(--mauth-text-faint);
}

.ch__tag-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  min-width: 0;
}

.ch__tag {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--mauth-border);
  border-radius: 6px;
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  font-family: inherit;
  font-size: var(--fs-sm);
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
}

/* 首个标签略重：中性底 + 加深描边，形成「主标签」层级而不引入第二强调色 */
.ch__tag--lead {
  border-color: var(--mauth-border-strong);
  background: var(--mauth-surface-3);
  color: var(--mauth-text);
}

.ch__tag--more {
  border-style: dashed;
  border-color: var(--mauth-border-strong);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-mid);
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 0.15s,
    color 0.15s,
    border-color 0.15s;
}

.ch__tag--more:hover {
  border-color: var(--mauth-primary);
  background: var(--mauth-surface-3);
  color: var(--mauth-text);
}

.ch__tag--less {
  border-color: transparent;
  background: transparent;
  color: var(--mauth-text-faint);
  font-weight: 600;
  cursor: pointer;
  transition: color 0.15s;
}

.ch__tag--less:hover {
  color: var(--mauth-text);
}

.ch__tag--more:focus-visible,
.ch__tag--less:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--mauth-primary) 55%, transparent);
  outline-offset: 1px;
}

.ch__time {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  color: var(--mauth-text-faint);
  font-size: var(--fs-sm);
  line-height: 1;
  white-space: nowrap;
}

.ch__time :deep(svg) {
  flex: none;
  display: block;
  opacity: 0.85;
}

.ch__time time {
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}

/* ── 复制成功 Toast（fixed 底部居中，挂 body 不受宿主裁剪） ────────── */
.ch-toast {
  /* Teleport 到 body 后脱离了 .ch 作用域，字号变量必须自己声明（scoped 样式随 data-v 生效，
     但 CSS 自定义属性不会跨 Teleport 继承） */
  --fs-sm: 12.5px;
  position: fixed;
  left: 0;
  right: 0;
  bottom: 24px;
  z-index: 3200;
  display: flex;
  justify-content: center;
  padding: 0 16px;
  pointer-events: none;
}

.ch-toast__pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 100%;
  padding: 9px 14px;
  border: 1px solid color-mix(in srgb, var(--mauth-primary) 26%, var(--mauth-border));
  border-radius: 999px;
  background: var(--mauth-surface);
  box-shadow:
    0 14px 34px -14px var(--mauth-shadow-color),
    0 1px 2px var(--mauth-shadow-color);
  color: var(--mauth-text);
  font-size: var(--fs-sm);
  font-weight: 550;
  line-height: 1.4;
}

.ch-toast__icon {
  flex: none;
  color: var(--mauth-accent);
}

.ch-toast__text {
  min-width: 0;
  overflow-wrap: anywhere;
}

.ch-toast-enter-active,
.ch-toast-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}

.ch-toast-enter-from,
.ch-toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

/* ── 响应式 ───────────────────────────────────────────────────────── */
@media (max-width: 640px) {
  .ch {
    padding: 16px 14px 14px;
  }

  /* 窄屏参考稿顺序：ID 胶囊在上、标题在下 */
  .ch__top {
    flex-direction: column-reverse;
    align-items: flex-start;
    gap: 10px;
  }

  .ch__main {
    flex: 0 0 auto;
    width: 100%;
  }

  .ch__title {
    font-size: 20px;
  }

  .ch__foot {
    align-items: flex-start;
    flex-direction: column;
    gap: 10px;
  }

  .ch__time {
    margin-left: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ch__copy,
  .ch__tag--more,
  .ch__tag--less,
  .ch-toast-enter-active,
  .ch-toast-leave-active {
    transition-duration: 0.01ms !important;
  }
}
</style>

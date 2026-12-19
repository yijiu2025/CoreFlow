<script setup lang="ts">
/**
 * 提示词盒子：查看 / 复制 / 编辑三态，可折叠，头栏常显。
 *
 * 约束：样式只用 --mauth-* 令牌；编辑保存只把草稿抛给父级（@save），不自行落库；
 * 复制统一走 utils/format#copyText。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { copyText } from '@/utils/format';

const props = withDefaults(
  defineProps<{
    /** 提示词内容（受控值；编辑保存通过事件抛回，父级改回来） */
    text: string;
    /** 头栏标题 */
    title?: string;
    /** 是否显示「编辑」按钮 */
    editable?: boolean;
    /** 是否允许折叠 */
    collapsible?: boolean;
    /** 折叠态初始值（true = 收起） */
    defaultCollapsed?: boolean;
    /** 空内容占位文案 */
    placeholder?: string;
    /** 编辑保存进行中（禁用保存按钮） */
    saving?: boolean;
    /** 平铺变体：去外壳（无边框/底色/圆角），用于已处于宿主卡片内部的场景（D5 不卡片套卡片） */
    flat?: boolean;
  }>(),
  {
    title: 'AI 提示词',
    editable: false,
    collapsible: true,
    defaultCollapsed: true,
    placeholder: '（还没有提示词）',
    saving: false,
    flat: false
  }
);

const emit = defineEmits<{
  /** 编辑保存（草稿全文抛回父级） */
  (e: 'save', text: string): void;
  /** 取消编辑 */
  (e: 'cancel'): void;
}>();

/* ── 折叠 ── */

// 无折叠开关（collapsible=false）时不允许初始折叠，否则正文永久不可见
const collapsed = ref(props.defaultCollapsed && props.collapsible);
function toggleCollapse(): void {
  collapsed.value = !collapsed.value;
}

/* ── 复制 ── */

const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

async function doCopy(): Promise<void> {
  if (!props.text) return;
  const ok = await copyText(props.text);
  if (!ok) return;
  copied.value = true;
  if (copiedTimer) clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => (copied.value = false), 1800);
}

/* ── 编辑 ── */

const editing = ref(false);
const draft = ref('');

function startEdit(): void {
  draft.value = props.text;
  editing.value = true;
  collapsed.value = false; // 折叠态下进入编辑须先展开，否则 textarea 被隐藏
}

function cancelEdit(): void {
  editing.value = false;
  emit('cancel');
}

function saveEdit(): void {
  if (props.saving) return;
  emit('save', draft.value);
  editing.value = false;
}

/** 外部写回 props.text 时同步编辑草稿 */
watch(
  () => props.text,
  () => {
    if (editing.value) draft.value = props.text;
  }
);

onBeforeUnmount(() => {
  if (copiedTimer) clearTimeout(copiedTimer);
});

const hasText = computed(() => Boolean(props.text.trim()));
</script>

<template>
  <div class="pbox" :class="{ 'is-collapsed': collapsed && collapsible, 'is-flat': flat }">
    <!-- 头栏：折叠开关 + 操作按钮，常显 -->
    <div class="pbox__head">
      <button v-if="collapsible" class="pbox__toggle" type="button" :aria-expanded="!collapsed" @click="toggleCollapse">
        <svg
          class="pbox__chev"
          :class="{ 'is-open': !collapsed }"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
        <strong>{{ title }}</strong>
        <span class="pbox__count">{{ hasText ? `${props.text.length} 字` : '空' }}</span>
      </button>
      <strong v-else class="pbox__title">{{ title }}</strong>

      <span class="pbox__spacer"></span>

      <template v-if="!editing">
        <button v-if="editable" class="pbox__btn" type="button" @click="startEdit">编辑</button>
        <button class="pbox__btn" :class="{ 'is-done': copied }" type="button" :disabled="!hasText" @click="doCopy">
          {{ copied ? '已复制' : '复制' }}
        </button>
      </template>
      <template v-else>
        <button class="pbox__btn" type="button" :disabled="saving" @click="cancelEdit">取消</button>
        <button class="pbox__btn pbox__btn--primary" type="button" :disabled="saving" @click="saveEdit">
          {{ saving ? '保存中…' : '保存' }}
        </button>
      </template>
    </div>

    <!-- 体：折叠时隐藏；查看态只读、编辑态 textarea -->
    <div v-show="!collapsed" class="pbox__body">
      <textarea
        v-if="editing"
        v-model="draft"
        class="pbox__area"
        rows="10"
        spellcheck="false"
        placeholder="编辑提示词内容…"
      ></textarea>
      <pre v-else-if="hasText" class="pbox__text">{{ props.text }}</pre>
      <p v-else class="pbox__empty">{{ placeholder }}</p>
    </div>
  </div>
</template>

<style scoped>
.pbox {
  /* 字号变量：本组件共用三档 */
  --fs-xs: 11px;
  --fs-sm: 12.5px;
  --fs-base: 14px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm, 8px);
  background: var(--mauth-surface-2);
  overflow: hidden;
}

/* flat 平铺：宿主已提供卡片壳，这里只留内容（D5 不卡片套卡片） */
.pbox.is-flat {
  border: 0;
  border-radius: 0;
  background: transparent;
  overflow: visible;
}

.pbox__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
  min-width: 0;
}

.pbox__toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px; /* 图标-文字间隙 */
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mauth-text);
  font: inherit;
  cursor: pointer;
}

.pbox__toggle:focus-visible {
  outline: 2px solid var(--mauth-primary);
  outline-offset: 2px;
  border-radius: 4px;
}

.pbox__title,
.pbox__toggle strong {
  font-size: var(--fs-sm);
  font-weight: 500;
  white-space: nowrap;
}

.pbox__chev {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--mauth-text-faint);
  transition: transform 0.2s ease;
}

.pbox__chev.is-open {
  transform: rotate(180deg);
}

.pbox__count {
  color: var(--mauth-text-faint);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.pbox__spacer {
  flex: 1;
}

.pbox__btn {
  flex: none;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm, 8px);
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: var(--fs-sm);
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition:
    color 0.15s,
    border-color 0.15s,
    background-color 0.15s;
}

.pbox__btn:hover:not(:disabled) {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
}

.pbox__btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.pbox__btn.is-done {
  border-color: transparent;
  background: var(--mauth-primary);
  color: #fff;
}

.pbox__btn--primary {
  border-color: transparent;
  background: var(--mauth-primary);
  color: #fff;
}

.pbox__body {
  padding: 0 8px 8px;
}

.pbox__text {
  max-height: 320px;
  margin: 0;
  padding: 8px 0 0;
  overflow: auto;
  color: var(--mauth-text-mid);
  white-space: pre-wrap;
  word-break: break-word;
  font-family: var(--font-mono);
  font-size: var(--fs-sm);
  line-height: 1.6;
  overscroll-behavior: contain;
}

.pbox__area {
  width: 100%;
  box-sizing: border-box;
  min-height: 160px;
  padding: 8px;
  resize: vertical;
  border: 1px solid var(--mauth-primary);
  border-radius: var(--mauth-radius-sm, 8px);
  background: var(--mauth-surface);
  color: var(--mauth-text);
  font-family: var(--font-mono);
  font-size: var(--fs-sm);
  line-height: 1.6;
}

.pbox__empty {
  margin: 0;
  padding: 16px 8px;
  border: 1px dashed var(--mauth-border);
  border-radius: var(--mauth-radius-sm, 8px);
  color: var(--mauth-text-faint);
  font-size: var(--fs-sm);
  text-align: center;
}
</style>

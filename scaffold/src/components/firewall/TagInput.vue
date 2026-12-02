<script setup lang="ts">
/**
 * 标签输入框（Tag Input / Chips Input）
 *
 * 用于「一行一个值」的字符串数组字段（Bot UA 特征、免检路径、探针路径等）：
 * 回车 / 逗号 / 分号把当前输入固化成独立标签块，每个标签可单独移除；
 * 一次粘贴多行会批量拆成多个标签。
 *
 * 🔴 对外契约仍是**换行分隔的字符串**（modelValue），与调用方现有的
 *    `join('\n')` / `split('\n')` 逻辑完全兼容 —— 表单的保存 diff 不用改。
 *    syntax='recipients' 只加渲染层装饰与软校验，parseTags / commit 一个字都不改。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { computed, nextTick, ref, watch } from 'vue';

/** 收件人类型模板：点击插入草稿，光标落在冒号后 */
const RECIPIENT_TEMPLATES = [
  { type: 'email', label: '邮箱', template: 'email:' },
  { type: 'user', label: '用户', template: 'user:' },
  { type: 'role', label: '角色', template: 'role:' },
  { type: 'permission', label: '权限', template: 'permission:' },
  { type: 'dept', label: '部门', template: 'dept:' },
  { type: 'all', label: '全员', template: 'all' }
] as const;

/* #region recipient-rules —— 与 FirewallSettings.vue 同名区段保持一致，可用 Node 抽出跑边界 */
const EMAIL_RE: RegExp = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const POSITIVE_INT_RE: RegExp = /^[1-9]\d*$/;
const RECIPIENT_TYPE_LABEL: Record<string, string> = {
  email: '邮箱', user: '用户', role: '角色', permission: '权限', dept: '部门', all: '全员'
};

/**
 * 与后端 parseRecipientEntries + normalizeEmails + Number() 过滤同口径的本地判定。
 * 不查库：permission 只判语法，命中不到人交给后端，前端标“无法在本地验证”。
 * 按第一个冒号切分，所以 permission:admin:firewall:read 的值保持不变。
 */
function classifyRecipient(raw: string) {
  const text = String(raw ?? '').trim();
  const idx: number = text.indexOf(':');
  let type: string;
  let value: string;
  if (text.toLowerCase() === 'all') {
    type = 'all';
    value = text;
  } else if (idx < 0) {
    type = 'email';
    value = text;
  } else {
    type = text.slice(0, idx).trim().toLowerCase();
    value = text.slice(idx + 1).trim();
  }

  const typeLabel: string = RECIPIENT_TYPE_LABEL[type] || '未知';
  if (type === 'all') {
    // all:xxx 后端同样按全员解析（value 被忽略），所以也算有效
    return { status: 'valid', type, typeLabel, value, reason: '' };
  }
  if (type === 'email') {
    if (!value) return { status: 'invalid', type, typeLabel, value, reason: '邮箱地址不能为空，后端会忽略' };
    if (!EMAIL_RE.test(value)) return { status: 'invalid', type, typeLabel, value, reason: '邮箱格式不正确，后端会忽略' };
    return { status: 'valid', type, typeLabel, value, reason: '' };
  }
  if (type === 'user' || type === 'role' || type === 'dept') {
    if (!POSITIVE_INT_RE.test(value)) {
      return { status: 'invalid', type, typeLabel, value, reason: `${typeLabel} ID 必须是正整数，后端会忽略` };
    }
    return { status: 'valid', type, typeLabel, value, reason: '' };
  }
  if (type === 'permission') {
    if (!value) return { status: 'invalid', type, typeLabel, value, reason: '权限码不能为空，后端会忽略' };
    return { status: 'unverifiable', type, typeLabel, value, reason: '权限码语法合法，是否有人拥有需后端确认' };
  }
  return { status: 'invalid', type, typeLabel, value, reason: `未知类型「${type || text}」，后端会忽略` };
}
/* #endregion */

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    disabled?: boolean;
    placeholder?: string;
    id?: string;
    hint?: string;
    /** 仅收件人字段启用类型/格式软校验；其余字段行为不变 */
    syntax?: 'recipients';
    /** 外部 label 里的常驻说明 id，只关联摘要不关联折叠详情 */
    describedBy?: string;
  }>(),
  {
    modelValue: '',
    disabled: false,
    placeholder: '输入后按回车添加',
    id: undefined,
    hint: '',
    syntax: undefined,
    describedBy: undefined
  }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
}>();

const draft = ref('');
const inputEl = ref<HTMLInputElement | null>(null);

/** 解析外部字符串：换行 / 中英文逗号 / 分号都算分隔符，去重去空 */
function parseTags(raw: string): string[] {
  const parts = String(raw || '')
    .split(/[\n,;，；]+/)
    .map(item => item.trim())
    .filter(Boolean);
  return Array.from(new Set(parts));
}

const tags = computed(() => parseTags(props.modelValue));
const isRecipients = computed(() => props.syntax === 'recipients');
const recipientInfo = (tag: string) => classifyRecipient(tag);
const hasInvalidRecipient = computed(
  () => isRecipients.value && tags.value.some(tag => recipientInfo(tag).status === 'invalid')
);

function statusText(status: string): string {
  if (status === 'invalid') return '不会被解析';
  if (status === 'unverifiable') return '无法在本地验证';
  return '有效';
}

function commit(next: string[]): void {
  emit('update:modelValue', Array.from(new Set(next)).join('\n'));
}

function focusInput(): void {
  inputEl.value?.focus();
}

/** 点击类型 chip：把模板写进草稿，光标落到冒号后（all 则落到末尾） */
function insertTemplate(template: string): void {
  if (props.disabled) return;
  draft.value = draft.value.trim() ? `${draft.value.trim()} ${template}` : template;
  focusInput();
  void nextTick(() => {
    const el = inputEl.value;
    if (!el) return;
    const pos = draft.value.length;
    el.setSelectionRange(pos, pos);
  });
}

function addDraft(): void {
  if (props.disabled) return;
  const value = draft.value.trim();
  if (!value) return;
  // 支持一次输入多个（粘贴或手工用分隔符）
  commit([...tags.value, ...parseTags(value)]);
  draft.value = '';
}

function removeTag(index: number): void {
  if (props.disabled) return;
  commit(tags.value.filter((_, i) => i !== index));
}

function onKeydown(event: KeyboardEvent): void {
  if (props.disabled) return;
  if (['Enter', ',', ';', '，', '；'].includes(event.key)) {
    event.preventDefault();
    addDraft();
    return;
  }
  // 输入为空时退格 = 删除最后一个标签
  if (event.key === 'Backspace' && !draft.value && tags.value.length) {
    event.preventDefault();
    removeTag(tags.value.length - 1);
  }
}

function onPaste(event: ClipboardEvent): void {
  if (props.disabled) return;
  const text = event.clipboardData?.getData('text') || '';
  if (!/[\n,;，；]/.test(text)) return;
  event.preventDefault();
  commit([...tags.value, ...parseTags(text)]);
}

// 外部重置（如切换功能区重新加载）时清掉未提交的草稿，避免串区残留
watch(
  () => props.modelValue,
  () => {
    draft.value = '';
  }
);
</script>

<template>
  <div class="tag-input" :class="{ 'is-disabled': disabled }">
    <div v-if="isRecipients" class="tag-input__types">
      <span class="tag-input__types-label">插入类型</span>
      <button
        v-for="item in RECIPIENT_TEMPLATES"
        :key="item.type"
        type="button"
        class="tag-input__type-chip"
        :disabled="disabled"
        :title="`${item.label}：${item.template}`"
        @click="insertTemplate(item.template)"
      >{{ item.label }}</button>
    </div>
    <div class="tag-input__box" @click="focusInput">
      <div v-if="tags.length" class="tag-input__tags">
        <span
          v-for="(tag, index) in tags"
          :key="tag"
          class="tag-input__tag"
          :class="isRecipients ? `is-${recipientInfo(tag).status}` : ''"
          :title="isRecipients ? recipientInfo(tag).reason || undefined : undefined"
        >
          <!-- 按钮在 DOM 中先于文字：命中区伪元素不会盖住标签/输入框，视觉顺序用 order 调整 -->
          <button
            v-if="!disabled"
            type="button"
            class="tag-input__remove"
            :aria-label="`移除 ${tag}`"
            @click.stop="removeTag(index)"
          >
            ×
          </button>
          <template v-if="isRecipients">
            <span class="tag-input__kind">{{ recipientInfo(tag).typeLabel }}</span>
            <span class="tag-input__label">{{ recipientInfo(tag).value }}</span>
            <span class="tag-input__state">{{ statusText(recipientInfo(tag).status) }}</span>
          </template>
          <span v-else class="tag-input__label">{{ tag }}</span>
        </span>
      </div>
      <input
        :id="id"
        ref="inputEl"
        v-model="draft"
        class="tag-input__input"
        type="text"
        :disabled="disabled"
        :placeholder="tags.length ? '' : placeholder"
        :aria-describedby="describedBy || undefined"
        autocomplete="off"
        @keydown="onKeydown"
        @paste="onPaste"
        @blur="addDraft"
      />
    </div>
    <p v-if="isRecipients" class="tag-input__syntax-note">
      裸邮箱合法 · permission 码含冒号合法 · all 不区分大小写
    </p>
    <p v-if="hint" class="tag-input__hint">{{ hint }}</p>
    <p v-if="hasInvalidRecipient" class="tag-input__alert" role="alert">
      该条收件人不会被解析，可能收不到告警（配置已保存）
    </p>
  </div>
</template>

<style scoped>
.tag-input__types {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
}
.tag-input__types-label {
  font-size: 11px;
  color: var(--mauth-text-mid);
}
.tag-input__type-chip {
  padding: 3px 8px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface);
  color: var(--mauth-primary);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.tag-input__type-chip:hover:not(:disabled),
.tag-input__type-chip:focus-visible {
  border-color: var(--mauth-primary);
  outline: 2px solid var(--mauth-focus);
}
.tag-input__type-chip:disabled {
  opacity: 0.6;
  cursor: default;
}
.tag-input__box {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 7px;
  padding: 7px 8px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
  cursor: text;
}
.tag-input.is-disabled .tag-input__box {
  cursor: default;
  opacity: 0.7;
}
/* 标签独占一行，输入框另起一行；标签多时自身换行，不挤压输入框 */
.tag-input__tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.tag-input__tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 3px 5px 3px 9px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-success-soft);
  color: var(--mauth-text);
  font-size: 12px;
  line-height: 1.4;
}
.tag-input__tag.is-invalid {
  background: var(--mauth-danger-soft);
  color: var(--mauth-danger);
}
.tag-input__tag.is-unverifiable {
  background: var(--mauth-primary-soft);
  color: var(--mauth-text);
}
.tag-input__kind {
  position: relative;
  order: 1;
  flex: none;
  font-size: 11px;
  font-style: normal;
  font-weight: 700;
  opacity: 0.8;
}
.tag-input__label {
  position: relative;
  order: 2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tag-input__state {
  position: relative;
  order: 3;
  flex: none;
  font-size: 11px;
  opacity: 0.8;
}
.tag-input__remove {
  position: relative;
  order: 4;
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}
/* 透明伪元素把命中区扩到 44×44；DOM 顺序保证文字与输入框绘制在其之上 */
.tag-input__remove::after {
  content: '';
  position: absolute;
  inset: -14px;
}
.tag-input__remove:hover {
  background: var(--mauth-hover);
  color: var(--mauth-danger);
}
.tag-input__input {
  position: relative;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 3px 2px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--mauth-text);
  font: inherit;
  font-size: 13px;
}
.tag-input__input::placeholder {
  color: var(--mauth-text-faint);
}
.tag-input__syntax-note {
  margin: 4px 0 0;
  font-size: 11px;
  color: var(--mauth-text-mid);
}
.tag-input__hint {
  margin: 4px 0 0;
  font-size: 11px;
  color: var(--mauth-text-mid);
}
.tag-input__alert {
  margin: 6px 0 0;
  padding: 6px 8px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-danger-soft);
  color: var(--mauth-danger);
  font-size: 12px;
  line-height: 1.5;
}
</style>

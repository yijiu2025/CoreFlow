<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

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
 * 收件人入口从「插前缀 + 手输 ID」改为数据库多源点选：
 *  · 五个入口打开 RecipientPickerPopover，选中即写回 modelValue；
 *  · 全员仍是静态 toggle；
 *  · 手输 / 粘贴通道保留作兼容；
 *  · 按 kind 的候选项缓存放在本组件，与浮层共享，用于把 ID 回显成人读名。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { computed, nextTick, reactive, ref, watch, type Component } from 'vue';
import { KeyRound, LoaderCircle, Mail, Network, ShieldCheck, UserRound, UsersRound } from 'lucide-vue-next';
import RecipientPickerPopover from '../ui/RecipientPickerPopover.vue';

/* #region recipient-rules —— 与 FirewallSettings.vue 同名区段保持一致，可用 Node 抽出跑边界 */
const EMAIL_RE: RegExp = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const POSITIVE_INT_RE: RegExp = /^[1-9]\d*$/;
const RECIPIENT_TYPE_LABEL: Record<string, string> = {
  email: t('邮箱'), user: t('用户'), role: t('角色'), permission: t('权限'), dept: t('部门'), all: t('全员')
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

  const typeLabel: string = RECIPIENT_TYPE_LABEL[type] || t('未知');
  if (type === 'all') {
    // all:xxx 后端同样按全员解析（value 被忽略），所以也算有效
    return { status: 'valid', type, typeLabel, value, reason: '' };
  }
  if (type === 'email') {
    if (!value) return { status: 'invalid', type, typeLabel, value, reason: t('邮箱地址不能为空，后端会忽略') };
    if (!EMAIL_RE.test(value)) return { status: 'invalid', type, typeLabel, value, reason: t('邮箱格式不正确，后端会忽略') };
    return { status: 'valid', type, typeLabel, value, reason: '' };
  }
  if (type === 'user' || type === 'role' || type === 'dept') {
    if (!POSITIVE_INT_RE.test(value)) {
      return { status: 'invalid', type, typeLabel, value, reason: `${typeLabel} ID 必须是正整数，后端会忽略` };
    }
    return { status: 'valid', type, typeLabel, value, reason: '' };
  }
  if (type === 'permission') {
    if (!value) return { status: 'invalid', type, typeLabel, value, reason: t('权限码不能为空，后端会忽略') };
    return { status: 'unverifiable', type, typeLabel, value, reason: t('权限码语法合法，是否有人拥有需后端确认') };
  }
  return { status: 'invalid', type, typeLabel, value, reason: `未知类型「${type || text}」，后端会忽略` };
}
/* #endregion */

type PickerKind = 'email' | 'user' | 'role' | 'permission' | 'dept';
type ChipKind = PickerKind | 'all';
const PICKER_KINDS: PickerKind[] = ['email', 'user', 'role', 'permission', 'dept'];

interface PickerOption {
  key: string;
  wire: string;
  label: string;
  sub: string;
  aux?: string;
  code?: string;
  group?: string;
  searchText: string;
  disabled?: boolean;
  title?: string;
}
interface QueryResult {
  items: PickerOption[];
  total: number;
  apiTotal: number;
}
interface CacheEntry {
  seq: number;
  token: string;
  options: PickerOption[] | null;
  queries: Record<string, QueryResult>;
  error: boolean;
  loading: boolean;
}
interface RecipientCache {
  email: CacheEntry;
  user: CacheEntry;
  role: CacheEntry;
  permission: CacheEntry;
  dept: CacheEntry;
}

function emptyCacheEntry(): CacheEntry {
  return { seq: 0, token: '', options: null, queries: {}, error: false, loading: false };
}

/* ── 名称快照（本轮无后端 ids 接口，刷新后靠 localStorage 恢复人读名） ── */

const SNAPSHOT_PREFIX = 'mauth:recipient-name:';
// 只持久化 user 的 ID → 姓名映射；email/dept/role/permission 一律不落 localStorage
const SNAPSHOT_TYPES = new Set<PickerKind>(['user']);
const SNAPSHOT_MAX = 200;
const SNAPSHOT_TTL = 30 * 24 * 60 * 60 * 1000;

interface NameSnapshot {
  name: string;
  ts: number;
}
interface DisplayInfo {
  label: string;
  source: 'authority' | 'snapshot' | 'unknown';
  ts?: number;
  raw: string;
}

/** 权威名模块缓存：picker 选中即写入，跨组件实例存活；优先于 localStorage 快照 */
const authorityNames = new Map<string, string>();
const authorityRevision = ref(0);
const snapshotRevision = ref(0);
let snapshotsLoaded = false;
let snapshotStore = new Map<string, NameSnapshot>();

function loadSnapshots(): void {
  if (snapshotsLoaded || typeof localStorage === 'undefined') return;
  snapshotsLoaded = true;
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(SNAPSHOT_PREFIX)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const record = JSON.parse(raw) as Partial<NameSnapshot>;
      if (typeof record.name === 'string' && typeof record.ts === 'number') {
        snapshotStore.set(key.slice(SNAPSHOT_PREFIX.length), { name: record.name, ts: record.ts });
      }
    }
  } catch {
    snapshotStore = new Map();
  }
}

function writeSnapshot(key: string, name: string, protectedKeys: Set<string>): void {
  if (typeof localStorage === 'undefined') return;
  loadSnapshots();
  const ts = Date.now();
  snapshotStore.set(key, { name, ts });
  const keep = new Set(protectedKeys);
  keep.add(key);
  if (snapshotStore.size > SNAPSHOT_MAX) {
    const candidates = Array.from(snapshotStore.entries())
      .filter(([candidate]) => !keep.has(candidate))
      .sort((a, b) => a[1].ts - b[1].ts);
    let toRemove = snapshotStore.size - SNAPSHOT_MAX;
    for (const [candidate] of candidates) {
      if (toRemove <= 0) break;
      snapshotStore.delete(candidate);
      try {
        localStorage.removeItem(SNAPSHOT_PREFIX + candidate);
      } catch {
        /* 存储不可用时静默降级 */
      }
      toRemove -= 1;
    }
  }
  try {
    // 值里只留 { key, name, ts }，不落邮箱 / 部门 / 角色等额外个人资料
    localStorage.setItem(SNAPSHOT_PREFIX + key, JSON.stringify({ key, name, ts }));
  } catch {
    /* 配额或隐私模式失败不影响编辑 */
  }
  snapshotRevision.value += 1;
}

/** picker 选中即写权威名 + 快照：这也是改名后纠正旧快照的唯一途径 */
function primeFromPicker(kind: PickerKind, value: string, label: string): void {
  const key = `${kind}:${value}`;
  authorityNames.set(key, label);
  authorityRevision.value += 1;
  if (SNAPSHOT_TYPES.has(kind)) writeSnapshot(key, label, currentRecipientKeys());
}

function currentRecipientKeys(): Set<string> {
  return new Set(tags.value.map(tag => {
    const info = recipientInfo(tag);
    return `${info.type}:${info.value}`;
  }));
}

/** 与浮层共享同一份 options：浮层写入，本组件用它解析显示名 */
const recipientCache = reactive<RecipientCache>({
  email: emptyCacheEntry(),
  user: emptyCacheEntry(),
  role: emptyCacheEntry(),
  permission: emptyCacheEntry(),
  dept: emptyCacheEntry()
});

interface ChipDef {
  type: ChipKind;
  label: string;
  icon: Component;
  hint: string;
}

const RECIPIENT_CHIPS: ChipDef[] = [
  { type: 'email', label: t('邮箱'), icon: Mail, hint: t('从数据库用户列表按邮箱选择') },
  { type: 'user', label: t('用户'), icon: UserRound, hint: t('从数据库用户列表选择账号') },
  { type: 'role', label: t('角色'), icon: ShieldCheck, hint: t('从数据库角色列表选择') },
  { type: 'permission', label: t('权限'), icon: KeyRound, hint: t('从数据库权限码目录选择') },
  { type: 'dept', label: t('部门'), icon: Network, hint: t('从数据库部门树选择') },
  { type: 'all', label: t('全员'), icon: UsersRound, hint: t('添加或移除全员收件人') }
];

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
const openKind = ref<PickerKind | null>(null);
const chipEls: Record<ChipKind, HTMLElement | null> = {
  email: null, user: null, role: null, permission: null, dept: null, all: null
};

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

/* ── 多源选择器 ─────────────────────────────────────────── */

const displayMaps = computed(() => {
  const maps: Record<string, Map<string, string>> = {};
  for (const kind of PICKER_KINDS) {
    const map = new Map<string, string>();
    const entry = recipientCache[kind];
    const add = (option: PickerOption) => {
      if (option.wire && option.label && !map.has(option.wire)) map.set(option.wire, option.label);
    };
    (entry.options || []).forEach(add);
    Object.values(entry.queries || {}).forEach(result => result.items.forEach(add));
    maps[kind] = map;
  }
  return maps;
});

/**
 * 三态显示来源：权威（picker 选中/模块缓存）> 快照（localStorage，30 天内）> 未命中（裸值）。
 * 显示来源与 classifyRecipient 的解析语义完全分离，不污染 __kind / __state。
 */
function displayInfo(type: string, value: string): DisplayInfo {
  const key = `${type}:${value}`;
  void authorityRevision.value;
  if (type === 'all') return { label: t('全部账号'), source: 'authority', raw: key };
  // 邮箱 value 本身就是显示值；不落快照，也不需要 is-unknown
  if (!SNAPSHOT_TYPES.has(type as PickerKind)) {
    const label = authorityNames.get(key) || displayMaps.value[type]?.get(value) || value;
    return { label, source: 'authority', raw: key };
  }
  const authoritative = authorityNames.get(key) || displayMaps.value[type]?.get(value);
  if (authoritative) return { label: authoritative, source: 'authority', raw: key };
  void snapshotRevision.value;
  loadSnapshots();
  const snapshot = snapshotStore.get(key);
  if (snapshot && Date.now() - snapshot.ts <= SNAPSHOT_TTL) {
    return { label: snapshot.name, source: 'snapshot', ts: snapshot.ts, raw: key };
  }
  // 过期快照按未命中处理：title 不带旧名，静默降级
  return { label: value, source: 'unknown', raw: key };
}

function recipientDisplay(tag: string): DisplayInfo {
  const info = recipientInfo(tag);
  return displayInfo(info.type, info.value);
}

function recipientTitle(tag: string): string | undefined {
  if (!isRecipients.value) return undefined;
  const info = recipientInfo(tag);
  const display = recipientDisplay(tag);
  if (display.source === 'unknown') return `${display.raw} · 选项未加载`;
  if (display.source === 'snapshot' && display.ts) {
    return `名称快照（${new Date(display.ts).toLocaleString()}），以服务端回包为准`;
  }
  return info.reason || undefined;
}

/** 给浮层摘要用的纯字符串出口 */
function resolveRecipientDisplay(type: string, value: string): string {
  return displayInfo(type, value).label;
}

const pickerListId = computed(() => `recipient-list-${String(props.id || 'field').replace(/[^\w-]/g, '-')}`);
const totalSelected = computed(() => tags.value.length);

function pickerSelected(kind: PickerKind): string[] {
  return tags.value
    .map(tag => recipientInfo(tag))
    .filter(info => info.type === kind)
    .map(info => info.value);
}

function kindCount(kind: ChipKind): number {
  if (kind === 'all') return tags.value.some(tag => recipientInfo(tag).type === 'all') ? 1 : 0;
  return pickerSelected(kind).length;
}

const isAllAdded = computed(() => kindCount('all') > 0);

function isChipActive(kind: ChipKind): boolean {
  return kindCount(kind) > 0;
}

function isChipLoading(kind: ChipKind): boolean {
  return kind !== 'all' && recipientCache[kind].loading;
}

function hasChipError(kind: ChipKind): boolean {
  return kind !== 'all' && recipientCache[kind].error;
}

function chipTitle(kind: ChipKind): string {
  if (props.disabled) return '字段只读，不能添加收件人';
  if (kind === 'all') return RECIPIENT_CHIPS.find(item => item.type === 'all')?.hint || '';
  if (hasChipError(kind)) return '列表没加载出来，点开重试';
  return RECIPIENT_CHIPS.find(item => item.type === kind)?.hint || '';
}

function setChipRef(kind: ChipKind, element: unknown): void {
  chipEls[kind] = (element as HTMLElement | null) || null;
}

function closePicker(refocus = true): void {
  const kind = openKind.value;
  openKind.value = null;
  if (refocus && kind) {
    void nextTick(() => chipEls[kind]?.focus({ preventScroll: true }));
  }
}

function onChipClick(kind: ChipKind): void {
  if (props.disabled) return;
  if (kind === 'all') {
    const list = tags.value;
    const hasAll = list.some(tag => recipientInfo(tag).type === 'all');
    commit(hasAll ? list.filter(tag => recipientInfo(tag).type !== 'all') : [...list, 'all']);
    return;
  }
  // 再点同一 chip 关闭；点别的 chip 直接换源（key 只绑 kind）
  if (openKind.value === kind) closePicker(true);
  else openKind.value = kind;
}

function onPickerToggle(kind: PickerKind, wire: string, label: string): void {
  if (props.disabled) return;
  const tag = `${kind}:${wire}`;
  const list = tags.value;
  const adding = !list.includes(tag);
  commit(adding ? [...list, tag] : list.filter(item => item !== tag));
  // 选中即写权威名并覆盖旧快照；移除不写
  if (adding && label) primeFromPicker(kind, wire, label);
}

/** 全员与其他条目共存只提示一次，中性口径，不标红 */
const showAllCoexistHint = ref(false);
let allHintShown = false;
watch(
  tags,
  list => {
    if (allHintShown) return;
    const hasAll = list.some(tag => recipientInfo(tag).type === 'all');
    const hasOther = list.some(tag => recipientInfo(tag).type !== 'all');
    if (hasAll && hasOther) {
      allHintShown = true;
      showAllCoexistHint.value = true;
    }
  },
  { immediate: true }
);

/** 常驻说明的 id 并入外部传入的 describedBy，不改动 FirewallSettings 的调用代码 */
const recipientNoteId = computed(() => `note-${String(props.id || 'field').replace(/[^\w-]/g, '-')}-recipients`);
const inputDescribedBy = computed(() =>
  [props.describedBy, isRecipients.value ? recipientNoteId.value : ''].filter(Boolean).join(' ') || undefined
);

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
      <span class="tag-input__types-label">{{ t('添加收件人') }}</span>
      <button
        v-for="item in RECIPIENT_CHIPS"
        :key="item.type"
        :ref="el => setChipRef(item.type, el)"
        type="button"
        class="tag-input__type-chip"
        data-recipient-chip
        :disabled="disabled"
        :class="{
          'is-active': isChipActive(item.type),
          'is-loading': isChipLoading(item.type),
          'has-error': hasChipError(item.type)
        }"
        :title="chipTitle(item.type)"
        :aria-haspopup="item.type === 'all' ? undefined : 'listbox'"
        :aria-expanded="item.type === 'all' ? undefined : openKind === item.type"
        :aria-controls="item.type === 'all' ? undefined : pickerListId"
        :aria-pressed="item.type === 'all' ? isAllAdded : undefined"
        :aria-busy="item.type === 'all' ? undefined : isChipLoading(item.type)"
        @click="onChipClick(item.type)"
      >
        <LoaderCircle v-if="isChipLoading(item.type)" :size="14" class="tag-input__spin" aria-hidden="true" />
        <component v-else :is="item.icon" :size="14" aria-hidden="true" />
        <span class="tag-input__chip-text">{{ item.type === 'all' && isAllAdded ? t('已添加') : item.label }}</span>
        <span
          v-if="kindCount(item.type) > 0 && item.type !== 'all'"
          class="tag-input__chip-badge"
          aria-hidden="true"
        >{{ kindCount(item.type) > 99 ? '99+' : kindCount(item.type) }}</span>
        <span v-if="hasChipError(item.type)" class="tag-input__chip-error" aria-hidden="true"></span>
      </button>
    </div>
    <div class="tag-input__box" @click="focusInput">
      <div v-if="tags.length" class="tag-input__tags">
        <span
          v-for="(tag, index) in tags"
          :key="tag"
          class="tag-input__tag"
          :class="[
            isRecipients ? `is-${recipientInfo(tag).status}` : '',
            isRecipients && recipientDisplay(tag).source === 'unknown' ? 'is-unknown' : ''
          ]"
          :title="recipientTitle(tag)"
          :aria-label="isRecipients && recipientDisplay(tag).source === 'snapshot' ? `${recipientDisplay(tag).label}，名称快照` : undefined"
        >
          <!-- 按钮在 DOM 中先于文字：命中区伪元素不会盖住标签/输入框，视觉顺序用 order 调整 -->
          <button
            v-if="!disabled"
            type="button"
            class="tag-input__remove"
            :aria-label="`移除 ${recipientDisplay(tag).label}`"
            @click.stop="removeTag(index)"
          >
            ×
          </button>
          <template v-if="isRecipients">
            <span class="tag-input__kind">{{ recipientInfo(tag).typeLabel }}</span>
            <span class="tag-input__label">{{ recipientDisplay(tag).label }}</span>
            <span v-if="recipientDisplay(tag).source === 'snapshot'" class="tag-input__snapshot" :aria-label="t('，名称快照')"> {{ t('· 快照') }}</span>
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
        :aria-describedby="inputDescribedBy || undefined"
        autocomplete="off"
        @keydown="onKeydown"
        @paste="onPaste"
        @blur="addDraft"
      />
    </div>
    <p v-if="isRecipients" class="tag-input__syntax-note">
      裸邮箱合法 · permission 码含冒号合法 · all 不区分大小写
    </p>
    <p v-if="showAllCoexistHint" class="tag-input__all-hint">已选全员，其他条目通常无需重复添加</p>
    <p v-if="isRecipients" :id="recipientNoteId" class="tag-input__recipient-note" role="note">
      收件范围在发送时解析，以服务端实际匹配为准
    </p>
    <p v-if="hint" class="tag-input__hint">{{ hint }}</p>
    <p v-if="hasInvalidRecipient" class="tag-input__alert" role="alert">
      该条收件人不会被解析，可能收不到告警（配置已保存）
    </p>

    <RecipientPickerPopover
      v-if="openKind"
      :key="openKind"
      :kind="openKind"
      :anchor="chipEls[openKind] || null"
      :selected="pickerSelected(openKind)"
      :total-selected="totalSelected"
      :cache="recipientCache"
      :list-id="pickerListId"
      :resolve-display="resolveRecipientDisplay"
      @toggle="onPickerToggle"
      @close="closePicker"
    />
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
  --rc-pill: 999px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  box-sizing: border-box;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface);
  color: var(--mauth-primary);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.tag-input__type-chip:hover:not(:disabled),
.tag-input__type-chip:focus-visible {
  border-color: var(--mauth-primary);
  outline: 2px solid var(--mauth-focus);
}
.tag-input__type-chip.is-active {
  border-color: color-mix(in srgb, var(--mauth-primary) 42%, var(--mauth-border));
  background: var(--mauth-primary-soft);
  font-weight: 620;
}
.tag-input__type-chip.is-loading {
  cursor: progress;
}
.tag-input__type-chip:disabled {
  opacity: 0.6;
  cursor: default;
}
.tag-input__chip-text {
  white-space: nowrap;
}
.tag-input__chip-badge {
  min-width: 16px;
  padding: 1px 4px;
  border-radius: var(--rc-pill);
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
  font-size: 11px;
  font-weight: 650;
  text-align: center;
}
.tag-input__chip-error {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mauth-warning);
}
.tag-input__spin {
  animation: tag-input-spin 0.9s linear infinite;
}
@keyframes tag-input-spin {
  to {
    transform: rotate(360deg);
  }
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
  /* 三态共用盒模型：先打底透明边框，未命中态只换颜色/线型，避免换行漂移 */
  border: 1px solid transparent;
  padding: 3px 5px 3px 9px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-success-soft);
  color: var(--mauth-text);
  font-size: 12px;
  line-height: 1.4;
}
.tag-input__tag.is-unknown {
  border-color: var(--mauth-border-strong);
  border-style: dashed;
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
.tag-input__snapshot {
  position: relative;
  order: 2;
  flex: none;
  font-size: 11px;
  font-weight: 400;
  color: var(--mauth-text-mid);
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
.tag-input__syntax-note,
.tag-input__all-hint,
.tag-input__recipient-note {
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

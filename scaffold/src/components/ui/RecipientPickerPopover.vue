<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 告警收件人 · 数据库多源选择器浮层
 *
 * 五种 kind 共用一个浮层：email / user 走 listUsers（服务端 rankByKeyword 排序，前端不重排），
 * role 走 userOptions().roles（不是 listRoles / menuPermissionOptions），
 * permission 走 permissionCatalog() 全量目录，dept 走 deptTree() 全量扁平化。
 *
 * 设计约束（与团队冻结规范一致）：
 *  · 选中即写入，无确定/取消；浮层保持打开可连续多选；已选项再点移除。
 *  · 首屏不拉取；成功结果按 kind 存在外部传入的 cache（组件实例生命周期内复用），
 *    错误不缓存；每类独立递增 seq，慢响应不覆盖新结果。
 *  · 非 modal、无遮罩、无 focus trap；z-index 走局部 --z-picker-anchor 阶梯。
 *
 * @author frontend-engineer
 * @since 2026-12-03
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { Check, Search, X } from 'lucide-vue-next';
import { deptTree, listUsers, permissionCatalog, userOptions } from '../../api/system';
import type { DeptNode, RoleOption, UserRow } from '../../api/types';

type PickerKind = 'email' | 'user' | 'role' | 'permission' | 'dept';

/** 一条候选项：key 去重、wire 写回字段、label/sub 人读、searchText 仅供本地排序 */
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
  /** 服务端总命中数；只决定搜索框是否出现，不参与播报 */
  apiTotal: number;
}

interface CacheEntry {
  seq: number;
  token: string;
  options: PickerOption[] | null;
  queries: Record<string, QueryResult>;
  /** 错误标记供 chip 显示重试点；成功拉取后清除。错误数据本身不缓存 */
  error: boolean;
  /** 在途请求标记供 chip 显示旋转圈（不禁用 chip） */
  loading: boolean;
}

interface RecipientCache {
  email: CacheEntry;
  user: CacheEntry;
  role: CacheEntry;
  permission: CacheEntry;
  dept: CacheEntry;
}

const props = defineProps<{
  kind: PickerKind;
  anchor: HTMLElement | null;
  selected: string[];
  totalSelected: number;
  cache: RecipientCache;
  listId: string;
  resolveDisplay: (type: PickerKind, value: string) => string;
}>();

const emit = defineEmits<{
  (e: 'toggle', kind: PickerKind, wire: string, label: string): void;
  (e: 'close', refocus?: boolean): void;
}>();

const KIND_LABEL: Record<PickerKind, string> = {
  email: t('邮箱'),
  user: t('用户'),
  role: t('角色'),
  permission: t('权限'),
  dept: t('部门')
};

const kindLabel = computed(() => KIND_LABEL[props.kind]);
const isUserKind = computed(() => props.kind === 'user' || props.kind === 'email');

const popoverEl = ref<HTMLElement | null>(null);
const searchEl = ref<HTMLInputElement | null>(null);
const search = ref('');
/** 已应用的搜索词：输入后 200ms 才生效；粘贴 / 组字结束立即生效 */
const applied = ref('');
const status = ref<'loading' | 'ready' | 'error'>('loading');
const activeIndex = ref(0);
const expanded = ref(false);
const announcement = ref('');
const baseItems = ref<PickerOption[]>([]);
const total = ref(0);
/** 服务端总命中数，仅用于决定是否显示搜索框；播报与提示一律用过滤后的 total */
const apiTotal = ref(0);
const composing = ref(false);
const position = reactive({ top: '0px', left: '0px', width: '440px' });

const posStyle = computed(() => ({ top: position.top, left: position.left, width: position.width }));

let debounceTimer: number | undefined;
let pendingFocus = false;

function entry(): CacheEntry {
  return props.cache[props.kind];
}

function announce(message: string): void {
  announcement.value = '';
  void nextTick(() => {
    announcement.value = message;
  });
}

/* ── 行数据转换 ─────────────────────────────────────────── */

/** email 入口：email === null / 空串直接返回 null，调用处过滤掉，绝不进入可写 wire 路径 */
function toUserOption(row: UserRow): PickerOption | null {
  const email = String(row.email || '').trim();
  const lower = email.toLowerCase();
  if (props.kind === 'email') {
    if (row.email === null || !email) return null;
    return {
      key: `u-${row.id}`,
      wire: lower,
      label: email,
      sub: row.username || '',
      searchText: `${email} ${row.username || ''}`
    };
  }
  const flags = [
    row.email || t('未绑定邮箱'),
    row.dept_name || '',
    row.status !== 1 ? t('已停用 · 当前不会送达') : ''
  ].filter(Boolean);
  return {
    key: `u-${row.id}`,
    wire: String(row.id),
    label: row.username || row.uid,
    sub: flags.join(' · '),
    searchText: `${row.username || ''} ${row.email || ''} ${row.dept_name || ''}`,
    disabled: false
  };
}

function toRoleOption(role: RoleOption): PickerOption {
  // 🔴 manageable=false 不是禁用依据：后端只按正整数 roleId 解析成员，与能否改授权无关
  const sub = [role.code, role.app_label || role.app_id, `Lv ${role.rank_level}`].filter(Boolean).join(' · ');
  return {
    key: `r-${role.id}`,
    wire: String(role.id),
    label: role.name,
    sub,
    code: role.code,
    searchText: `${role.name || ''} ${role.code || ''} ${role.app_label || ''} Lv ${role.rank_level}`,
    disabled: false
  };
}

function toPermissionOption(item: { domain: string; domainName: string; code: string; label: string }): PickerOption {
  return {
    key: `p-${item.code}`,
    wire: item.code,
    label: item.label,
    sub: item.code,
    aux: item.domainName,
    code: item.code,
    group: item.domainName,
    // 冒号是字面字符：admin:firewall 原样 includes 命中 admin:firewall:read
    searchText: `${item.label || ''} ${item.code || ''}`,
    disabled: false,
    title: item.code
  };
}

function collectDeptNames(nodes: DeptNode[], map: Map<number, string>): void {
  for (const node of nodes) {
    map.set(node.id, node.name);
    if (node.children?.length) collectDeptNames(node.children, map);
  }
}

function flattenDepts(nodes: DeptNode[], out: DeptNode[] = []): DeptNode[] {
  for (const node of nodes) {
    out.push(node);
    if (node.children?.length) flattenDepts(node.children, out);
  }
  return out;
}

function toDeptOption(node: DeptNode, names: Map<number, string>): PickerOption {
  // ancestors = 上级链（0,1,3），后端再拼自身；这里同样映射出「上级 / … / 本级」全路径
  const ancestorNames = String(node.ancestors || '')
    .split(',')
    .map(part => Number(part.trim()))
    .filter(id => id > 0 && names.has(id))
    .map(id => names.get(id) as string);
  const fullPath = [...ancestorNames, node.name].join(' / ');
  return {
    key: `d-${node.id}`,
    wire: String(node.id),
    label: node.name,
    sub: `${fullPath} · ${node.user_count} 人`,
    searchText: `${node.name || ''} ${fullPath}`,
    disabled: false
  };
}

function dedupeByWire(items: PickerOption[]): PickerOption[] {
  const seen = new Set<string>();
  return items.filter(item => {
    if (seen.has(item.wire)) return false;
    seen.add(item.wire);
    return true;
  });
}

/* ── 搜索 / 排序 / 分组 ─────────────────────────────────── */

/** 名称开头 > 中段 > 仅编码/路径命中；同档稳定（保留源顺序） */
function rankOf(item: PickerOption, keyword: string): number {
  const name = item.label.toLowerCase();
  if (name.startsWith(keyword)) return 0;
  if (name.includes(keyword)) return 1;
  if (item.searchText.includes(keyword)) return 2;
  return -1;
}

const matched = computed(() => {
  const keyword = applied.value.trim().toLowerCase();
  const list = baseItems.value;
  // 用户/邮箱走服务端 rankByKeyword：完全相等 > 账号前缀 > 邮箱前缀 > 其它，前端不能重排
  if (!keyword || isUserKind.value) return list.map((item, index) => ({ item, index, score: 0 }));
  const scored = list
    .map((item, index) => ({ item, index, score: rankOf(item, keyword) }))
    .filter(row => row.score >= 0);
  scored.sort((a, b) => a.score - b.score || a.index - b.index);
  return scored;
});

const visibleItems = computed(() => matched.value.map(row => row.item));
const indexByKey = computed(() => {
  const map = new Map<string, number>();
  visibleItems.value.forEach((item, index) => map.set(item.key, index));
  return map;
});

const groups = computed(() => {
  if (props.kind !== 'permission') return [{ name: '', items: visibleItems.value }];
  const map = new Map<string, PickerOption[]>();
  for (const item of visibleItems.value) {
    const name = item.group || t('其它');
    if (!map.has(name)) map.set(name, []);
    (map.get(name) as PickerOption[]).push(item);
  }
  return Array.from(map, ([name, items]) => ({ name, items }));
});

const selectedSet = computed(() => new Set(props.selected));
const candidateCount = computed(() =>
  isUserKind.value ? Math.max(baseItems.value.length, total.value, apiTotal.value) : baseItems.value.length
);
/**
 * 搜索框显隐：恢复「候选不足 9 条不显示搜索框」的原有设计——首屏候选少时列表一眼可看完，
 * 无需搜索框。唯一例外：一旦输入了搜索词就保留搜索框，否则搜完结果不足 9 条时搜索框会
 * 消失，用户无法改词/清空（"清空搜索"按钮只在空态出现）。清空搜索后回到按候选数判定。
 */
const showSearch = computed(() => Boolean(applied.value) || candidateCount.value >= 9);

const summaryItems = computed(() =>
  props.selected.slice(0, 3).map(value => ({ value, label: props.resolveDisplay(props.kind, value) }))
);

const listHint = computed(() => {
  if (isUserKind.value) {
    return total.value > 20 ? `共 ${total.value} 个用户，显示前 20，输入关键词缩小范围` : '';
  }
  return baseItems.value.length > 300 ? t('输入关键词缩小范围') : '';
});

/** 命中片段：用 <strong> 高亮，不用 <mark> */
function highlightParts(text: string): Array<{ text: string; hit: boolean }> {
  const keyword = applied.value.trim();
  const source = String(text ?? '');
  if (!keyword) return [{ text: source, hit: false }];
  const lowerSource = source.toLowerCase();
  const lowerKeyword = keyword.toLowerCase();
  const parts: Array<{ text: string; hit: boolean }> = [];
  let cursor = 0;
  let found = lowerSource.indexOf(lowerKeyword, cursor);
  while (found >= 0) {
    if (found > cursor) parts.push({ text: source.slice(cursor, found), hit: false });
    parts.push({ text: source.slice(found, found + keyword.length), hit: true });
    cursor = found + keyword.length;
    found = lowerSource.indexOf(lowerKeyword, cursor);
  }
  if (cursor < source.length) parts.push({ text: source.slice(cursor), hit: false });
  return parts.length ? parts : [{ text: source, hit: false }];
}

/* ── 定位 ───────────────────────────────────────────────── */

function updatePosition(): void {
  const el = popoverEl.value;
  if (!el) return;
  const width = Math.min(440, Math.max(200, window.innerWidth - 24));
  const height = el.offsetHeight;
  const rect = props.anchor?.getBoundingClientRect();
  let top = (rect?.bottom ?? 60) + 4;
  if (top + height > window.innerHeight - 12) {
    const flipped = (rect?.top ?? 60) - height - 4;
    top = flipped >= 12 ? flipped : Math.max(12, window.innerHeight - height - 12);
  }
  const left = Math.min(Math.max(12, rect?.left ?? 12), Math.max(12, window.innerWidth - width - 12));
  position.width = `${width}px`;
  position.top = `${top}px`;
  position.left = `${left}px`;
}

/* ── 加载（每类独立 seq + query token） ─────────────────── */

/** seq + `${kind}:${appliedQuery}` token 双比对：任一不匹配即为慢响应，丢弃 */
function isStale(cache: CacheEntry, seq: number, requestToken: string): boolean {
  return seq !== cache.seq || requestToken !== cache.token;
}

async function load(query: string, force: boolean): Promise<void> {
  const cache = entry();
  const seq = ++cache.seq;
  const requestToken = `${props.kind}:${query}`;
  cache.token = requestToken;
  cache.loading = true;
  status.value = 'loading';
  announce(`正在加载${kindLabel.value}列表`);

  try {
    if (isUserKind.value) {
      const cached = force ? undefined : cache.queries[query];
      let result: QueryResult;
      if (cached) {
        result = cached;
      } else {
        const page = await listUsers({ keyword: query, pageNum: 1, pageSize: 20, rankByKeyword: true });
        if (isStale(cache, seq, requestToken)) return;
        const rows = page.rows || [];
        // 行转换即过滤：email===null/空直接丢弃，命中数与播报都按过滤后数组计算
        const usable = rows.map(toUserOption).filter((option): option is PickerOption => option !== null);
        const items = props.kind === 'email' ? dedupeByWire(usable) : usable;
        result = {
          items,
          total: props.kind === 'email' ? items.length : (Number(page.total) || rows.length),
          apiTotal: Number(page.total) || rows.length
        };
        cache.queries[query] = result;
      }
      baseItems.value = result.items;
      total.value = result.total;
      apiTotal.value = result.apiTotal;
    } else {
      if (force || !cache.options) {
        let all: PickerOption[] = [];
        if (props.kind === 'role') {
          const options = await userOptions();
          all = (options.roles || []).map(toRoleOption);
        } else if (props.kind === 'permission') {
          // 🔴 全量目录；menuPermissionOptions 只有本应用 admin: 码，不能用于收件人
          const catalog = await permissionCatalog();
          all = (catalog || []).map(toPermissionOption);
        } else {
          const tree = await deptTree();
          const names = new Map<number, string>();
          collectDeptNames(tree || [], names);
          all = flattenDepts(tree || []).map(node => toDeptOption(node, names));
        }
        if (isStale(cache, seq, requestToken)) return;
        cache.options = all;
      }
      baseItems.value = cache.options || [];
      total.value = baseItems.value.length;
      apiTotal.value = total.value;
    }

    cache.error = false;
    cache.loading = false;
    status.value = 'ready';
    const countLabel = props.kind === 'email' ? t('可收信邮箱') : kindLabel.value;
    announce(`找到 ${visibleItems.value.length} 个${countLabel}`);
    if (pendingFocus) {
      pendingFocus = false;
      focusOnOpen();
    }
    void nextTick(updatePosition);
  } catch {
    if (isStale(cache, seq, requestToken)) return;
    cache.error = true;
    cache.loading = false;
    status.value = 'error';
    pendingFocus = false;
    announce(`${kindLabel.value}列表没有加载出来，可点重试`);
    void nextTick(updatePosition);
  }
}

function bootstrap(): void {
  const cache = entry();
  const hasCache = isUserKind.value ? Object.keys(cache.queries).length > 0 : !!cache.options;
  if (!hasCache) {
    status.value = 'loading';
    pendingFocus = true;
    announce(`${kindLabel.value}列表已打开`);
    void load(applied.value, false);
    return;
  }
  if (isUserKind.value) {
    const cached = cache.queries[applied.value] || cache.queries[''];
    if (!cached) {
      status.value = 'loading';
      pendingFocus = true;
      void load(applied.value, false);
      return;
    }
    baseItems.value = cached.items;
    total.value = cached.total;
    apiTotal.value = cached.apiTotal ?? Math.max(cached.items.length, cached.total);
  } else {
    baseItems.value = cache.options || [];
    total.value = baseItems.value.length;
    apiTotal.value = total.value;
  }
  status.value = 'ready';
  announce(`${kindLabel.value}列表已打开，共 ${baseItems.value.length} 个`);
  focusOnOpen();
  void nextTick(updatePosition);
}

/* ── 搜索事件 ───────────────────────────────────────────── */

function scheduleApply(immediate: boolean): void {
  if (debounceTimer !== undefined) {
    window.clearTimeout(debounceTimer);
    debounceTimer = undefined;
  }
  const run = () => {
    debounceTimer = undefined;
    applied.value = search.value.trim();
    activeIndex.value = 0;
    if (isUserKind.value) void load(applied.value, false);
    else void nextTick(updatePosition);
  };
  if (immediate) run();
  else debounceTimer = window.setTimeout(run, 200);
}

function onSearchInput(): void {
  // 输入法组字期间不过滤
  if (composing.value) return;
  scheduleApply(false);
}

function onSearchPaste(): void {
  // 粘贴立即过滤（v-model 在 input 事件后更新，等一拍拿到新值）
  void nextTick(() => scheduleApply(true));
}

function onCompositionEnd(): void {
  composing.value = false;
  scheduleApply(true);
}

function clearSearch(): void {
  search.value = '';
  applied.value = '';
  activeIndex.value = 0;
  if (isUserKind.value) void load('', false);
  else void nextTick(updatePosition);
  void nextTick(() => searchEl.value?.focus({ preventScroll: true }));
}

function retry(): void {
  void load(applied.value, true);
}

/* ── 选中 / 键盘 / 关闭 ─────────────────────────────────── */

function isSelected(item: PickerOption): boolean {
  return selectedSet.value.has(item.wire);
}

function toggle(item: PickerOption): void {
  if (item.disabled) return;
  const wasSelected = isSelected(item);
  emit('toggle', props.kind, item.wire, item.label);
  announce(`${wasSelected ? t('已移除') : t('已添加')} ${kindLabel.value} ${item.label}`);
}

function removeSelected(value: string): void {
  const label = props.resolveDisplay(props.kind, value);
  emit('toggle', props.kind, value, label);
  announce(`已移除 ${kindLabel.value} ${label}`);
}

function close(refocus = true): void {
  emit('close', refocus);
}

function normalizeIndex(index: number): number {
  const list = visibleItems.value;
  if (!list.length) return -1;
  const current = Math.max(0, Math.min(list.length - 1, index));
  if (!list[current].disabled) return current;
  for (let step = 1; step < list.length; step += 1) {
    if (!list[current - step]?.disabled) return current - step;
    if (!list[current + step]?.disabled) return current + step;
  }
  return current;
}

function focusOption(index: number): void {
  if (index < 0) return;
  void nextTick(() => {
    const options = popoverEl.value?.querySelectorAll<HTMLElement>('[role="option"]');
    options?.[index]?.focus({ preventScroll: true });
    if (options?.[index]) activeIndex.value = index;
  });
}

function firstEnabled(): number {
  return normalizeIndex(0);
}

function focusOnOpen(): void {
  void nextTick(() => {
    if (showSearch.value) searchEl.value?.focus({ preventScroll: true });
    else focusOption(firstEnabled());
  });
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    // 有搜索词时第一下只清空搜索并保持焦点，第二下才关闭
    if (search.value) {
      clearSearch();
      return;
    }
    close(true);
    return;
  }

  const target = event.target as HTMLElement | null;
  if (!target) return;
  if (target === searchEl.value && event.key === 'ArrowDown' && visibleItems.value.length) {
    event.preventDefault();
    activeIndex.value = firstEnabled();
    focusOption(activeIndex.value);
    return;
  }
  // ←→ 不拦截，让给外层类型 chip
  if (!target.classList?.contains('recipient-picker__option')) return;

  const handled = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', ' '];
  if (!handled.includes(event.key)) return;
  event.preventDefault();

  if (event.key === 'Enter' || event.key === ' ') {
    const item = visibleItems.value[activeIndex.value];
    if (item) toggle(item);
    return;
  }

  let next = activeIndex.value;
  if (event.key === 'ArrowDown') next += 1;
  else if (event.key === 'ArrowUp') next -= 1;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = visibleItems.value.length - 1;
  else if (event.key === 'PageDown') next += 6;
  else if (event.key === 'PageUp') next -= 6;
  activeIndex.value = normalizeIndex(next);
  focusOption(activeIndex.value);
}

function onDocumentMousedown(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  if (popoverEl.value?.contains(target)) return;
  // 点任意类型 chip（含触发 chip）由 TagInput 处理开关，避免与关闭事件打架
  if (target.closest?.('[data-recipient-chip]')) return;
  close(true);
}

function onFocusOut(event: FocusEvent): void {
  const next = event.relatedTarget as Node | null;
  if (!next) return;
  if (popoverEl.value?.contains(next)) return;
  // Tab / Shift+Tab 移出浮层：关闭但不抢焦点，否则 Tab 走不出去
  close(false);
}

onMounted(() => {
  document.addEventListener('mousedown', onDocumentMousedown);
  window.addEventListener('resize', updatePosition);
  window.addEventListener('scroll', updatePosition, true);
  void nextTick(() => {
    updatePosition();
    bootstrap();
  });
});

onBeforeUnmount(() => {
  if (debounceTimer !== undefined) window.clearTimeout(debounceTimer);
  // 卸载作废在途请求，避免慢响应回写共享缓存
  entry().seq += 1;
  entry().loading = false;
  document.removeEventListener('mousedown', onDocumentMousedown);
  window.removeEventListener('resize', updatePosition);
  window.removeEventListener('scroll', updatePosition, true);
});

// 内容高度变化（骨架 → 列表 / 展开摘要）时重新贴锚点
function scheduleReposition(): void {
  void nextTick(updatePosition);
}
watch([status, expanded, () => visibleItems.value.length, () => applied.value], scheduleReposition);
</script>

<template>
  <Teleport to="body">
    <div
      ref="popoverEl"
      class="recipient-picker"
      :style="posStyle"
      @keydown="onKeydown"
      @focusout="onFocusOut"
    >
      <div class="recipient-picker__head">
        <div class="recipient-picker__headline">
          <strong class="recipient-picker__title">{{ kindLabel }}</strong>
          <span class="recipient-picker__count">{{ t('已添加') }}{{ selected.length }}{{ t('项') }}</span>
          <button
            v-if="selected.length > 3"
            type="button"
            class="recipient-picker__text-btn"
            :aria-expanded="expanded"
            @click="expanded = !expanded"
          >{{ expanded ? t('收起') : t('展开') }}</button>
        </div>
        <div v-if="selected.length" class="recipient-picker__summary" :class="{ 'is-expanded': expanded }">
          <span v-for="(item, index) in (expanded ? selected : summaryItems.map(row => row.value))" :key="item" class="recipient-picker__sum-chip">
            <span class="recipient-picker__sum-label">{{ expanded ? resolveDisplay(kind, item) : (summaryItems[index]?.label || item) }}</span>
            <button type="button" class="recipient-picker__sum-remove" :aria-label="`移除 ${resolveDisplay(kind, item)}`" @click="removeSelected(item)">
              <X :size="11" />
            </button>
          </span>
          <span v-if="!expanded && selected.length > 3" class="recipient-picker__sum-more">+{{ selected.length - 3 }}</span>
        </div>
      </div>

      <div v-if="showSearch" class="recipient-picker__search">
        <Search :size="14" aria-hidden="true" />
        <input
          ref="searchEl"
          v-model="search"
          type="text"
          class="recipient-picker__search-input"
          :aria-label="`搜索${kindLabel}`"
          :placeholder="`搜索${kindLabel}`"
          autocomplete="off"
          @input="onSearchInput"
          @paste="onSearchPaste"
          @compositionstart="composing = true"
          @compositionend="onCompositionEnd"
        />
      </div>

      <div v-if="status === 'loading'" class="recipient-picker__skeleton" aria-hidden="true">
        <div v-for="i in 3" :key="i" class="recipient-picker__skeleton-row"></div>
      </div>

      <div v-else-if="status === 'error'" class="recipient-picker__error">
        <span>{{ kindLabel }}{{ t('列表没有加载出来') }}</span>
        <button type="button" class="recipient-picker__retry" @click="retry">{{ t('重试') }}</button>
      </div>

      <div v-else-if="!visibleItems.length" class="recipient-picker__empty">
        <template v-if="applied">
          <span>{{ kind === 'email' ? `没有匹配「${applied}」的可收信邮箱` : `没有匹配「${applied}」的${kindLabel}` }}</span>
          <span v-if="kind === 'email'" class="recipient-picker__empty-sub">{{ t('已隐藏未绑邮箱的账号') }}</span>
          <button type="button" class="recipient-picker__text-btn" @click="clearSearch">{{ t('清空搜索') }}</button>
        </template>
        <span v-else>暂无{{ kind === 'email' ? '可收信邮箱' : kindLabel }}，请到管理页创建</span>
      </div>

      <div
        v-else
        :id="listId"
        class="recipient-picker__list"
        role="listbox"
        aria-multiselectable="true"
        :aria-label="`${kindLabel}（可多选）`"
      >
        <template v-for="group in groups" :key="group.name || '__all'">
          <div v-if="group.name" class="recipient-picker__group" role="presentation">{{ group.name }}</div>
          <div
            v-for="item in group.items"
            :key="item.key"
            class="recipient-picker__option"
            :class="{ 'is-selected': isSelected(item), 'is-disabled': item.disabled }"
            role="option"
            :aria-selected="isSelected(item)"
            :aria-disabled="item.disabled || undefined"
            :title="item.title || undefined"
            :tabindex="indexByKey.get(item.key) === activeIndex ? 0 : -1"
            @click="toggle(item)"
          >
            <span class="recipient-picker__main">
              <span class="recipient-picker__check" aria-hidden="true" tabindex="-1">
                <Check v-if="isSelected(item)" :size="12" />
              </span>
              <span class="recipient-picker__option-text">
                <span class="recipient-picker__option-label">
                  <template v-for="(part, partIndex) in highlightParts(item.label)" :key="partIndex">
                    <strong v-if="part.hit">{{ part.text }}</strong>
                    <template v-else>{{ part.text }}</template>
                  </template>
                </span>
                <span v-if="item.sub" class="recipient-picker__option-sub">
                  <span v-if="item.code" class="recipient-picker__code" :title="item.code">
                    <template v-for="(part, partIndex) in highlightParts(item.sub)" :key="partIndex">
                      <strong v-if="part.hit">{{ part.text }}</strong>
                      <template v-else>{{ part.text }}</template>
                    </template>
                  </span>
                  <template v-else>
                    <template v-for="(part, partIndex) in highlightParts(item.sub)" :key="partIndex">
                      <strong v-if="part.hit">{{ part.text }}</strong>
                      <template v-else>{{ part.text }}</template>
                    </template>
                  </template>
                  <span v-if="item.aux" class="recipient-picker__aux"> · {{ item.aux }}</span>
                </span>
              </span>
            </span>
          </div>
        </template>
      </div>

      <div class="recipient-picker__foot">
        <span class="recipient-picker__foot-count">
          共 {{ totalSelected }} 项收件人<span v-if="listHint"> · {{ listHint }}</span>
        </span>
        <button type="button" class="recipient-picker__done" @click="close(true)">完成</button>
      </div>

      <div class="recipient-picker__sr" role="status" aria-live="polite">{{ announcement }}</div>
    </div>
  </Teleport>
</template>

<style scoped>
.recipient-picker {
  --z-picker-anchor: 1200;
  --rc-pill: 999px;
  position: fixed;
  z-index: var(--z-picker-anchor);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  max-height: min(420px, 70dvh);
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
  box-shadow: var(--e2);
  color: var(--mauth-text);
  font-size: 12px;
  container-type: inline-size;
}
.recipient-picker__head {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 10px 7px;
  border-bottom: 1px solid var(--mauth-border);
}
.recipient-picker__headline {
  display: flex;
  align-items: center;
  gap: 8px;
}
.recipient-picker__title {
  font-size: 13px;
  font-weight: 650;
}
.recipient-picker__count {
  color: var(--mauth-text-mid);
}
.recipient-picker__text-btn {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mauth-primary);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.recipient-picker__text-btn:focus-visible,
.recipient-picker__done:focus-visible,
.recipient-picker__retry:focus-visible,
.recipient-picker__sum-remove:focus-visible,
.recipient-picker__search-input:focus-visible {
  outline: 2px solid var(--mauth-focus);
  outline-offset: 1px;
}
.recipient-picker__summary {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 5px;
  max-height: 46px;
  overflow: hidden;
}
.recipient-picker__summary.is-expanded {
  grid-template-columns: 1fr;
  max-height: 112px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.recipient-picker__sum-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 2px 5px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-primary-soft);
  color: var(--mauth-text);
}
.recipient-picker__sum-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.recipient-picker__sum-remove {
  display: grid;
  place-items: center;
  flex: none;
  width: 14px;
  height: 14px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--mauth-text-mid);
  cursor: pointer;
}
.recipient-picker__sum-more {
  align-self: center;
  color: var(--mauth-text-mid);
  font-size: 11px;
}
.recipient-picker__search {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--mauth-border);
  color: var(--mauth-text-mid);
}
.recipient-picker__search-input {
  flex: 1;
  min-width: 0;
  box-sizing: border-box;
  padding: 3px 4px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  color: var(--mauth-text);
  font: inherit;
  font-size: 12px;
}
.recipient-picker__search-input::placeholder {
  color: var(--mauth-text-faint);
}
.recipient-picker__skeleton {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 6px;
  padding: 9px 10px;
}
.recipient-picker__skeleton-row {
  height: 34px;
  border-radius: var(--mauth-radius-xs);
  background: linear-gradient(90deg, var(--mauth-hover), var(--mauth-press), var(--mauth-hover));
  background-size: 200% 100%;
  animation: recipient-picker-shimmer 1.2s var(--ease) infinite;
}
@keyframes recipient-picker-shimmer {
  from {
    background-position: 200% 0;
  }
  to {
    background-position: -200% 0;
  }
}
.recipient-picker__error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 8px 10px;
  padding: 9px 10px;
  border-radius: var(--mauth-radius-xs);
  background: color-mix(in srgb, var(--mauth-danger) 5%, var(--mauth-surface));
  color: var(--mauth-danger);
}
.recipient-picker__retry {
  flex: none;
  padding: 3px 8px;
  border: 1px solid var(--mauth-danger);
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface);
  color: var(--mauth-danger);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.recipient-picker__empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  margin: 8px 10px;
  padding: 16px 12px;
  border: 1px dashed var(--mauth-border-strong);
  border-radius: var(--mauth-radius-xs);
  color: var(--mauth-text-mid);
}
.recipient-picker__empty-sub {
  color: var(--mauth-text-soft);
  font-size: 11px;
}
.recipient-picker__list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 6px;
  padding: 8px 10px;
  max-height: min(264px, 45dvh);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.recipient-picker__group {
  grid-column: 1 / -1;
  padding: 3px 2px;
  color: var(--mauth-text-mid);
  font-size: 11px;
  font-weight: 650;
}
.recipient-picker__option {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  min-height: 44px;
  padding: 6px 8px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface);
  color: var(--mauth-text);
  cursor: pointer;
  transition: background 0.14s var(--ease);
}
.recipient-picker__option:hover {
  background: var(--mauth-hover);
}
.recipient-picker__option.is-selected {
  border-color: var(--mauth-primary);
  background: var(--mauth-primary-soft);
}
.recipient-picker__option.is-selected .recipient-picker__option-label {
  /* 三重选中信号：勾选框 + 浅主色底 + 字重 */
  font-weight: 620;
}
.recipient-picker__main {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.recipient-picker__option.is-disabled {
  cursor: default;
}
.recipient-picker__option.is-disabled .recipient-picker__option-label {
  color: var(--mauth-text-mid);
}
.recipient-picker__option:focus-visible {
  outline: 2px solid var(--mauth-primary);
  outline-offset: -2px;
}
.recipient-picker__check {
  display: grid;
  place-items: center;
  flex: none;
  width: 14px;
  height: 14px;
  margin-top: 1px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-xs);
  color: var(--mauth-primary);
  pointer-events: none;
}
.recipient-picker__option.is-selected .recipient-picker__check {
  border-color: var(--mauth-primary);
}
.recipient-picker__option-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.recipient-picker__option-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.recipient-picker__option-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--mauth-text-mid);
  font-size: 11px;
}
.recipient-picker__code {
  font-family: var(--font-mono);
}
.recipient-picker__aux {
  font-family: inherit;
}
.recipient-picker__option strong {
  color: var(--mauth-primary);
  font-weight: 650;
}
.recipient-picker__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  border-top: 1px solid var(--mauth-border);
  color: var(--mauth-text-mid);
}
.recipient-picker__foot-count {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.recipient-picker__done {
  flex: none;
  height: var(--control-h);
  padding: 0 10px;
  border: 1px solid var(--mauth-primary);
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
  font: inherit;
  font-size: 12px;
  font-weight: 620;
  cursor: pointer;
}
.recipient-picker__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}
@container (max-width: 440px) {
  .recipient-picker__list,
  .recipient-picker__skeleton {
    grid-template-columns: 1fr;
  }
}
@media (forced-colors: active) {
  .recipient-picker__option.is-selected {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
  .recipient-picker__option.is-disabled .recipient-picker__option-label {
    color: CanvasText;
  }
}
</style>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 消息中心（站内信）
 *
 * 只显示**发给当前账号**的消息：接口按会话里的 userId 过滤，页面不传也传不了用户参数。
 *
 * 为什么不做"点开自动已读"：站内信没有路由（不是详情页），点一下展开正文就静默变成
 * 已读，用户回头想找"刚才那条"时会以为它消失了。这里保留显式「标为已读」，
 * 加上一键「全部已读」—— 未读是用户自己的记账方式，不该被页面偷偷改掉。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { ArrowLeft, Bookmark, BookmarkCheck, CheckCheck, Inbox, MessagesSquare, RefreshCw, Search, SlidersHorizontal, X, Check } from 'lucide-vue-next';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import {
  confirmPopupMessages,
  deleteMyMessages,
  getMyMessageCatalog,
  listMyConversations,
  listMyMessages,
  markMyMessagesRead,
  myUnreadMessages,
  saveMyMessages,
  snoozePopupMessage
} from '@/api/notice-center';
import type { NoticeCardAction, NoticeConversationRow, NoticeMessageCatalog, NoticeMessageRow } from '@/api/notice-center';
import PersonalPage from '@/components/business/PersonalPage.vue';
import { useToastStore } from '@/stores/toast';
import { useMessagesStore } from '@/stores/messages';
import { useConfirmStore } from '@/stores/confirm';
import { renderStoredNoticeBody } from '@/utils/notice-body';

const toast = useToastStore();
/** 顶栏未读圆点：本页是未读数的"修改方"，改完要同步过去，否则要等一个轮询周期 */
const messagesStore = useMessagesStore();
const confirm = useConfirmStore();

const rows = ref<NoticeMessageRow[]>([]);
const total = ref(0);
const unread = ref(0);
const pageNum = ref(1);
const pageSize = 20;
const unreadOnly = ref(false);
const loading = ref(false);
const error = ref('');
/** 展开的正文：一次只展开一条，避免整页变成一堵文字墙 */
const expandedId = ref<number | null>(null);
const marking = ref(false);
const deleting = ref(false);
/** 列表视图 / 会话视图：同批次的多条消息在会话视图里只占一行 */
const viewMode = ref<'list' | 'conversation'>('list');
const conversations = ref<NoticeConversationRow[]>([]);
const activeConversation = ref('');
const activeConversationTitle = ref('');
/** 收藏与时间窗筛选（"稍后处理"与高级筛选） */
const savedOnly = ref(false);
const dateFrom = ref('');
const dateTo = ref('');

/* ── 筛选与勾选 ───────────────────────────────────────────── */
/** 分类 / 事件目录都来自后端，前端不硬编码 */
const catalog = ref<NoticeMessageCatalog>({ categories: [], events: [] });
const activeCategory = ref('');
const eventCode = ref('');
const keyword = ref('');
const selectedIds = ref<Set<number>>(new Set());

/** 设备判断：手机端把次级筛选收进底部抽屉，桌面端保留原筛选条 */
const device = useRenderDevice();
const filterOpen = ref(false);
/** 抽屉里生效的筛选数：显示在筛选按钮角标上 */
const activeFilterCount = computed(() => {
  let n = 0;
  if (activeCategory.value) n++;
  if (eventCode.value) n++;
  if (unreadOnly.value) n++;
  if (savedOnly.value) n++;
  if (dateFrom.value) n++;
  if (dateTo.value) n++;
  return n;
});

const categoryTabs = computed(() => ['', ...catalog.value.categories]);
/** 分类 tab 下的事件下拉只列该分类，避免选到筛不掉的事件 */
const filteredEvents = computed(() =>
  activeCategory.value
    ? catalog.value.events.filter(event => event.category === activeCategory.value)
    : catalog.value.events
);
const eventLabelMap = computed(() => new Map(catalog.value.events.map(event => [event.code, event.label])));
const allSelected = computed(
  () => rows.value.length > 0 && rows.value.every(row => selectedIds.value.has(row.id))
);
const someSelected = computed(
  () => !allSelected.value && rows.value.some(row => selectedIds.value.has(row.id))
);

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));

/** 事件中文名：优先用行上返回值，退回 catalog 映射 */
function eventLabel(row: NoticeMessageRow): string {
  return row.eventLabel || eventLabelMap.value.get(row.eventCode) || '';
}

/** 分类标签：行上没有时用事件目录兜底 */
function categoryLabel(row: NoticeMessageRow): string {
  if (row.category) return row.category;
  return catalog.value.events.find(event => event.code === row.eventCode)?.category || '';
}

/**
 * 拉取当前页
 *
 * @returns {Promise<void>}
 */
async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    /*
     * 未读数单独查一次，**不能**用当前页里未读的条数：翻到第 2 页时那只是"这一页的未读"，
     * 角标会莫名其妙变小。
     */
    const query = {
      pageNum: pageNum.value,
      pageSize,
      keyword: keyword.value.trim() || undefined,
      unreadOnly: unreadOnly.value || undefined,
      savedOnly: savedOnly.value || undefined
    };
    const [data, unreadData] = await Promise.all([
      viewMode.value === 'conversation'
        ? listMyConversations(query)
        : listMyMessages({
            ...query,
            category: activeCategory.value || undefined,
            eventCode: eventCode.value || undefined,
            dateFrom: dateFrom.value || undefined,
            dateTo: dateTo.value || undefined,
            conversationId: activeConversation.value || undefined
          }),
      myUnreadMessages()
    ]);
    if (viewMode.value === 'conversation') {
      conversations.value = (data as { rows: NoticeConversationRow[] }).rows;
    } else {
      rows.value = (data as { rows: NoticeMessageRow[] }).rows;
    }
    total.value = data.total;
    unread.value = unreadData.unread;
    /* 翻页/筛选后清掉不在当前页的勾选，否则"已选 N 条"会指着不存在的行 */
    const visible = new Set(rows.value.map(row => row.id));
    selectedIds.value = new Set([...selectedIds.value].filter(id => visible.has(id)));
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('加载失败');
    rows.value = [];
    total.value = 0;
  } finally {
    loading.value = false;
  }
}

/**
 * 条件变化后回到第一页再查
 *
 * @returns {Promise<void>}
 */
async function reload(): Promise<void> {
  pageNum.value = 1;
  expandedId.value = null;
  selectedIds.value = new Set();
  await load();
}

/**
 * 翻页
 *
 * @param delta 相对页码
 * @returns {Promise<void>}
 */
async function turn(delta: number): Promise<void> {
  const next = pageNum.value + delta;
  if (next < 1 || next > pageCount.value) return;
  pageNum.value = next;
  expandedId.value = null;
  selectedIds.value = new Set();
  await load();
}

/** 切换分类：事件下拉跟着收窄，原事件筛选不再适用 */
function setCategory(value: string): void {
  if (activeCategory.value === value) return;
  activeCategory.value = value;
  eventCode.value = '';
  void reload();
}

/** 抽屉里的两个布尔开关：改完回到第一页重查 */
function toggleUnread(): void {
  unreadOnly.value = !unreadOnly.value;
  void reload();
}
function toggleSaved(): void {
  savedOnly.value = !savedOnly.value;
  void reload();
}

/** 抽屉「清空」：所有筛选（含关键词）回到默认态 */
function resetFilters(): void {
  keyword.value = '';
  activeCategory.value = '';
  eventCode.value = '';
  unreadOnly.value = false;
  savedOnly.value = false;
  dateFrom.value = '';
  dateTo.value = '';
  void reload();
}

/** 切换列表 / 会话视图；视图变了就丢掉上一个视图的选择与展开状态 */
function setViewMode(mode: 'list' | 'conversation'): void {
  // 会话钻取态也是 list 模式，但带 activeConversation 过滤。用户在钻取态点「全部消息」
  // 时 mode 同为 list，若直接 return 就无法退出钻取（按钮看似无响应）。这里把
  // "切到 list 且有 activeConversation" 视为一次有效切换：清掉钻取态、回到完整列表。
  const leavingConversation = mode === 'list' && Boolean(activeConversation.value);
  if (viewMode.value === mode && !leavingConversation) return;
  viewMode.value = mode;
  activeConversation.value = '';
  activeConversationTitle.value = '';
  expandedId.value = null;
  selectedIds.value = new Set();
  void reload();
}

/** 从会话视图点进某个会话：切回明细列表并按 conversationId 过滤 */
function openConversation(row: NoticeConversationRow): void {
  activeConversation.value = row.conversationId;
  activeConversationTitle.value = row.title;
  viewMode.value = 'list';
  // 会话钻取只按 conversationId 过滤：带上外部筛选会只显示这个会话里"符合筛选"的几条，
  // 用户会以为会话内容丢了。进入会话时清掉所有其它筛选。
  keyword.value = '';
  unreadOnly.value = false;
  savedOnly.value = false;
  activeCategory.value = '';
  eventCode.value = '';
  dateFrom.value = '';
  dateTo.value = '';
  expandedId.value = null;
  selectedIds.value = new Set();
  pageNum.value = 1;
  void load();
}

/** 收藏 / 取消收藏整段会话（后端按 ids 批量写，不需要新增接口） */
async function toggleSaveConversation(row: NoticeConversationRow): Promise<void> {
  if (!row.ids?.length) return;
  try {
    const next = !row.savedAt;
    await saveMyMessages(row.ids, next);
    row.savedAt = next ? new Date().toISOString() : null;
    toast.push(next ? t('已加入稍后处理') : t('已取消收藏'));
  } catch (err) {
    toast.pushError(err, '操作失败');
  }
}

/** 从某个会话返回会话总览 */
function leaveConversation(): void {
  activeConversation.value = '';
  activeConversationTitle.value = '';
  expandedId.value = null;
  selectedIds.value = new Set();
  pageNum.value = 1;
  // 必须切回会话视图，否则 reload() 仍按明细列表查询，看到的是全部消息而非会话总览
  viewMode.value = 'conversation';
  void reload();
}

/** 收藏 / 取消收藏（稍后处理） */
async function toggleSave(row: NoticeMessageRow): Promise<void> {
  try {
    const next = !row.savedAt;
    await saveMyMessages([row.id], next);
    row.savedAt = next ? new Date().toISOString() : null;
    toast.push(next ? t('已加入稍后处理') : t('已取消收藏'));
  } catch (err) {
    toast.pushError(err, '操作失败');
  }
}

/**
 * 卡片按钮：内置动作就地处理，未知动作明确提示
 *
 * 不在这里拼 `window.location`：链接由后端白名单过滤后用模板渲染，
 * 前端只负责用户可感知的动作，避免出现绕过签名的跳转。
 */
async function handleCardAction(row: NoticeMessageRow, item: NoticeCardAction): Promise<void> {
  // 空动作 = 纯跳转按钮，交给 <a> 的默认行为，不当成未知动作报错
  if (!item.action) return;
  if (item.action === 'read') {
    await markOne(row);
    return;
  }
  if (item.action === 'confirm') {
    try {
      await confirmPopupMessages([row.id]);
      row.popupConfirmedAt = new Date().toISOString();
      messagesStore.setUnread(Math.max(0, unread.value - (row.readAt ? 0 : 1)));
      toast.push('已确认');
    } catch (err) {
      toast.pushError(err, '操作失败');
    }
    return;
  }
  if (item.action === 'snooze') {
    try {
      // 与强弹窗的默认稍后时长保持一致（NoticePopupModal 默认 10 分钟）
      await snoozePopupMessage({ id: row.id, minutes: 10 });
      toast.push('已推迟 10 分钟提醒');
    } catch (err) {
      toast.pushError(err, '操作失败');
    }
    return;
  }
  toast.push('这个按钮暂时无法使用，请联系通知管理员');
}

/**
 * 展开 / 收起正文
 *
 * @param row 消息行
 */
function toggle(row: NoticeMessageRow): void {
  expandedId.value = expandedId.value === row.id ? null : row.id;
}

/** 勾选 / 取消一条（Set 整体替换，保证 Vue 能观察到） */
function toggleSelect(id: number): void {
  const next = new Set(selectedIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectedIds.value = next;
}

/** 当前页全选 / 全不选 */
function toggleSelectAll(): void {
  const next = new Set(selectedIds.value);
  if (allSelected.value) {
    for (const row of rows.value) next.delete(row.id);
  } else {
    for (const row of rows.value) next.add(row.id);
  }
  selectedIds.value = next;
}

/**
 * 标记某一条为已读
 *
 * @param row 消息行
 * @returns {Promise<void>}
 */
async function markOne(row: NoticeMessageRow): Promise<void> {
  if (row.readAt) return;
  try {
    await markMyMessagesRead({ ids: [row.id] });
    row.readAt = new Date().toISOString();
    unread.value = Math.max(0, unread.value - 1);
  } catch (err) {
    toast.pushError(err, '标记失败');
  }
}

/** 批量标记选中的消息为已读 */
async function markSelected(): Promise<void> {
  const ids = [...selectedIds.value];
  if (!ids.length || marking.value) return;
  marking.value = true;
  try {
    const res = await markMyMessagesRead({ ids });
    toast.push(`已标记 ${res.updated} 条`);
    selectedIds.value = new Set();
    await load();
  } catch (err) {
    toast.pushError(err, '操作失败');
  } finally {
    marking.value = false;
  }
}

/**
 * 全部标记为已读
 *
 * @returns {Promise<void>}
 */
async function markAll(): Promise<void> {
  if (marking.value) return;
  marking.value = true;
  try {
    const res = await markMyMessagesRead({ all: true });
    toast.push(res.updated > 0 ? `已标记 ${res.updated} 条` : t('没有未读消息'));
    await load();
  } catch (err) {
    toast.pushError(err, '操作失败');
  } finally {
    marking.value = false;
  }
}

/** 软删一批消息；load() 会重新取未读数，顶栏角标随之更新 */
async function removeIds(ids: number[]): Promise<void> {
  if (!ids.length || deleting.value) return;
  deleting.value = true;
  try {
    const res = await deleteMyMessages(ids);
    toast.push(`已删除 ${res.updated} 条`);
    if (expandedId.value !== null && ids.includes(expandedId.value)) expandedId.value = null;
    selectedIds.value = new Set();
    await load();
  } catch (err) {
    toast.pushError(err, '删除失败');
  } finally {
    deleting.value = false;
  }
}

/** 单条删除（需确认） */
async function removeOne(row: NoticeMessageRow): Promise<void> {
  const ok = await confirm.ask({
    title: t('删除消息'),
    message: `确定删除「${row.title}」吗？删除后该消息将不再出现在你的列表中。`,
    confirmText: t('删除'),
    danger: true
  });
  if (ok) await removeIds([row.id]);
}

/** 批量删除（需确认） */
async function removeSelected(): Promise<void> {
  const ids = [...selectedIds.value];
  if (!ids.length) return;
  const ok = await confirm.ask({
    title: t('批量删除消息'),
    message: `确定删除选中的 ${ids.length} 条消息吗？删除后这些消息将不再出现在你的列表中。`,
    confirmText: t('删除'),
    danger: true
  });
  if (ok) await removeIds(ids);
}

/**
 * 时间显示（本地时区，分钟精度）
 *
 * @param iso ISO 时间串
 * @returns 展示文本
 */
function when(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 关键词输入防抖：避免每敲一个字就打一次列表接口 */
let keywordTimer: ReturnType<typeof setTimeout> | null = null;
watch(keyword, () => {
  if (keywordTimer) clearTimeout(keywordTimer);
  keywordTimer = setTimeout(() => {
    void reload();
  }, 300);
});

onMounted(() => {
  void getMyMessageCatalog()
    .then(data => {
      catalog.value = data;
    })
    .catch(() => {
      /* 目录拿不到就只有「全部」tab，搜索与未读筛选仍可用 */
    });
  void load();
});

onUnmounted(() => {
  if (keywordTimer) clearTimeout(keywordTimer);
});

/*
 * 未读数单向同步到顶栏
 *
 * 本页是唯一"会把未读变少"的地方（标记已读），所以由它推给 store；
 * 反方向不需要 —— 顶栏只是展示，不会改这个值。
 */
watch(unread, value => messagesStore.setUnread(value));
</script>

<template>
  <PersonalPage :title="t('消息中心')" :sub="t('系统发给你的站内消息，包含未接入邮件的通知')">
    <section class="panel">
      <header class="panel__head" :class="{ 'panel__head--mobile': device === 'mobile' }">
        <span class="panel__title">{{ t('我的消息') }}</span>
        <span class="panel__note">
          {{ viewMode === 'conversation'
             ? `共 ${total} 个会话`
             : unread > 0 ? `${unread} 条未读 · 共 ${total} 条` : `共 ${total} 条` }}
        </span>
        <div class="panel__actions">
          <button class="btn btn--sm" type="button" :disabled="loading" @click="load">
            <RefreshCw :size="13" aria-hidden="true" />
            {{ t('刷新') }}
          </button>
          <button class="btn btn--sm" type="button" :disabled="marking || unread === 0" @click="markAll">
            <CheckCheck :size="13" aria-hidden="true" />
            {{ t('全部已读') }}
          </button>
        </div>
      </header>

      <div class="panel__body">
        <!-- 手机端：关键词常驻 + 筛选入口（次级条件全部收进抽屉） -->
        <div v-if="device === 'mobile'" class="msg-toolbar">
          <div class="msg-toolbar__search-wrap">
            <Search :size="16" class="msg-toolbar__search-icon" aria-hidden="true" />
            <input
              v-model="keyword"
              class="input msg-toolbar__search"
              type="search"
              :placeholder="t('搜索标题 / 正文')"
              :aria-label="t('搜索标题或正文')"
            />
          </div>
          <button
            class="btn btn--sm msg-toolbar__filter"
            type="button"
            :aria-expanded="filterOpen"
            :aria-label="t('筛选')"
            @click="filterOpen = true"
          >
            <SlidersHorizontal :size="15" aria-hidden="true" />
            <span>{{ t('筛选') }}</span>
            <span v-if="activeFilterCount" class="msg-filter-badge">{{ activeFilterCount }}</span>
          </button>
        </div>

        <div class="msg-view-switch" :class="{ 'msg-view-switch--mobile': device === 'mobile' }" role="group" :aria-label="t('消息视图')">
          <button
            type="button"
            :class="['btn', 'btn--sm', { 'btn--primary': viewMode === 'list' }]"
            @click="setViewMode('list')"
          >
            {{ t('全部消息') }}
          </button>
          <button
            type="button"
            :class="['btn', 'btn--sm', { 'btn--primary': viewMode === 'conversation' }]"
            @click="setViewMode('conversation')"
          >
            <MessagesSquare :size="13" aria-hidden="true" />
            {{ t('会话') }}
          </button>
        </div>

        <!-- 分类 tab 与次级筛选：桌面端原样；手机端只在抽屉里出现 -->
        <template v-if="device !== 'mobile'">
          <div v-if="catalog.categories.length && viewMode === 'list'" class="msg-tabs" role="tablist" :aria-label="t('消息分类')">
            <button
              v-for="item in categoryTabs"
              :key="item || 'all'"
              type="button"
              role="tab"
              :aria-selected="activeCategory === item"
              :class="['tab', { 'is-on': activeCategory === item }]"
              @click="setCategory(item)"
            >
              {{ item || t('全部') }}
            </button>
          </div>

          <div class="msg-filters">
            <label v-if="viewMode === 'list'" class="field msg-filters__field">
              <span class="field__label">{{ t('事件') }}</span>
              <select v-model="eventCode" class="select" :aria-label="t('按事件筛选')" @change="reload">
                <option value="">{{ t('全部事件') }}</option>
                <option v-for="event in filteredEvents" :key="event.code" :value="event.code">
                  {{ event.label }}
                </option>
              </select>
            </label>
            <label class="field msg-filters__field">
              <span class="field__label">{{ t('关键词') }}</span>
              <input v-model="keyword" class="input" type="search" :placeholder="t('标题 / 正文')" :aria-label="t('搜索标题或正文')" />
            </label>
            <label class="only-unread">
              <input v-model="unreadOnly" type="checkbox" @change="reload" />
              {{ t('只看未读') }}
            </label>
            <label class="only-unread">
              <input v-model="savedOnly" type="checkbox" @change="reload" />
              {{ t('只看收藏') }}
            </label>
            <label v-if="viewMode === 'list'" class="field msg-filters__field">
              <span class="field__label">{{ t('起始日期') }}</span>
              <input v-model="dateFrom" class="input" type="date" :aria-label="t('起始日期')" @change="reload" />
            </label>
            <label v-if="viewMode === 'list'" class="field msg-filters__field">
              <span class="field__label">{{ t('结束日期') }}</span>
              <input v-model="dateTo" class="input" type="date" :aria-label="t('结束日期')" @change="reload" />
            </label>
          </div>
        </template>

        <div v-if="activeConversation" class="msg-conversation-crumb">
          <span>{{ t('正在查看会话：') }}{{ activeConversationTitle }}</span>
          <button class="btn btn--sm" type="button" @click="leaveConversation">
            <ArrowLeft :size="13" aria-hidden="true" />
            {{ t('返回会话列表') }}
          </button>
        </div>

        <div v-if="viewMode === 'list' && (device !== 'mobile' || selectedIds.size)" class="msg-bulk">
          <label v-if="device !== 'mobile'" class="msg-check--all">
            <input
              type="checkbox"
              :checked="allSelected"
              :indeterminate="someSelected"
              :disabled="!rows.length"
              :aria-label="t('选择当前页全部消息')"
              @change="toggleSelectAll"
            />
            {{ t('本页全选') }}
          </label>
          <span v-if="selectedIds.size" class="msg-bulk__count">{{ t('已选') }}{{ selectedIds.size }}{{ t('条') }}</span>
          <button class="btn btn--sm" type="button" :disabled="!selectedIds.size || marking" @click="markSelected">
            {{ t('批量标已读') }}
          </button>
          <button
            class="btn btn--sm btn--danger"
            type="button"
            :disabled="!selectedIds.size || deleting"
            @click="removeSelected"
          >
            {{ t('批量删除') }}
          </button>
        </div>

        <p v-if="error" class="field__error">{{ error }}</p>

        <ul v-if="viewMode === 'conversation' && conversations.length" class="msg-list">
          <li v-for="row in conversations" :key="row.conversationId" class="msg">
            <div class="msg__row">
              <button class="msg__head" type="button" @click="openConversation(row)">
                <span class="msg__dot" aria-hidden="true" :class="{ 'is-on': row.unread > 0 }" />
                <span class="msg__title">{{ row.title }}</span>
                <span v-if="row.eventLabel" class="tag tag--info">{{ row.eventLabel }}</span>
                <span class="msg__time mono">{{ when(row.latestAt) }}</span>
              </button>
            </div>
            <div class="msg__foot">
              <span>{{ row.total }}{{ t('条消息') }}</span>
              <span v-if="row.unread">{{ row.unread }}{{ t('条未读') }}</span>
              <button
                class="btn btn--sm"
                type="button"
                :aria-label="row.savedAt ? t('取消收藏这段会话') : t('收藏这段会话')"
                @click="toggleSaveConversation(row)"
              >
                {{ row.savedAt ? t('取消收藏') : t('稍后处理') }}
              </button>
              <button class="btn btn--sm" type="button" @click="openConversation(row)">{{ t('查看会话') }}</button>
            </div>
          </li>
        </ul>

        <ul v-else-if="viewMode === 'list' && rows.length" class="msg-list">
          <li
            v-for="row in rows"
            :key="row.id"
            :class="['msg', { 'is-unread': !row.readAt, 'is-selected': selectedIds.has(row.id) }]"
          >
            <div class="msg__row">
              <input
                class="msg-check"
                type="checkbox"
                :checked="selectedIds.has(row.id)"
                :aria-label="`选择消息：${row.title}`"
                @change="toggleSelect(row.id)"
              />
              <button class="msg__head" type="button" @click="toggle(row)">
                <span class="msg__dot" aria-hidden="true" />
                <span class="msg__title">{{ row.title }}</span>
                <span v-if="categoryLabel(row)" class="tag msg__category">{{ categoryLabel(row) }}</span>
                <span v-if="eventLabel(row)" class="tag tag--info msg__event">{{ eventLabel(row) }}</span>
                <span class="msg__time mono">{{ when(row.createdAt) }}</span>
              </button>
            </div>
            <div v-if="expandedId === row.id" class="msg__body" v-html="renderStoredNoticeBody(row.body) || '（无正文）'"></div>
            <div v-if="expandedId === row.id && row.images?.length" class="msg__images">
              <img v-for="(url, i) in row.images" :key="i" :src="url" :alt="`通知图片 ${i + 1}`" />
            </div>
            <div v-if="expandedId === row.id && row.cardActions?.length" class="msg__card-actions">
              <template v-for="(item, i) in row.cardActions" :key="`${item.action || item.url}-${i}`">
                <a
                  v-if="item.url"
                  class="btn btn--sm btn--primary"
                  :href="item.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  @click="handleCardAction(row, item)"
                >
                  {{ item.label }}
                </a>
                <button v-else class="btn btn--sm btn--primary" type="button" @click="handleCardAction(row, item)">
                  {{ item.label }}
                </button>
              </template>
            </div>
            <div v-if="expandedId === row.id" class="msg__foot">
              <button v-if="!row.readAt" class="btn btn--sm" type="button" @click="markOne(row)">标为已读</button>
              <button class="btn btn--sm" type="button" @click="toggleSave(row)">
                <BookmarkCheck v-if="row.savedAt" :size="13" aria-hidden="true" />
                <Bookmark v-else :size="13" aria-hidden="true" />
                {{ row.savedAt ? '取消收藏' : '稍后处理' }}
              </button>
              <button class="btn btn--sm btn--danger" type="button" :disabled="deleting" @click="removeOne(row)">
                删除
              </button>
            </div>
          </li>
        </ul>

        <div v-else-if="loading" class="empty">加载中…</div>
        <div v-else class="table-empty" :class="{ 'table-empty--mobile': device === 'mobile' }">
          <Inbox :size="24" aria-hidden="true" />
          <p class="table-empty__title">
            {{ viewMode === 'conversation'
               ? '还没有会话'
               : unreadOnly ? '没有未读消息' : savedOnly ? '没有收藏的消息' : '没有符合条件的消息' }}
          </p>
          <span class="table-empty__sub">
            {{ viewMode === 'conversation'
               ? '同一通知的多条消息会归到一个会话里'
               : '系统通知会出现在这里；调整筛选条件再试试' }}
          </span>
        </div>

        <footer v-if="total > pageSize" class="pager">
          <span class="pager__info">第 {{ pageNum }} / {{ pageCount }} 页</span>
          <button class="btn btn--sm" type="button" :disabled="loading || pageNum <= 1" @click="turn(-1)">
            上一页
          </button>
          <button class="btn btn--sm" type="button" :disabled="loading || pageNum >= pageCount" @click="turn(1)">
            下一页
          </button>
        </footer>
      </div>
    </section>

    <!-- 手机端筛选抽屉：分类 / 事件 / 未读 / 收藏 / 日期都收进这里 -->
    <Teleport to="body">
      <Transition name="msg-sheet">
        <div v-if="device === 'mobile' && filterOpen" class="msg-sheet-mask" v-mask-close="() => (filterOpen = false)">
          <div class="msg-sheet" role="dialog" aria-modal="true" :aria-label="t('筛选条件')" @click.stop>
            <header class="msg-sheet__head">
              <span class="msg-sheet__grip" aria-hidden="true"></span>
              <h3>{{ t('筛选条件') }}</h3>
              <button class="msg-sheet__close" type="button" :aria-label="t('关闭')" @click="filterOpen = false">
                <X :size="18" aria-hidden="true" />
              </button>
            </header>

            <div class="msg-sheet__body">
              <div v-if="catalog.categories.length && viewMode === 'list'" class="msg-sheet__field">
                <span>{{ t('分类') }}</span>
                <div class="msg-sheet__chips">
                  <button
                    v-for="item in categoryTabs"
                    :key="item || 'all'"
                    type="button"
                    :class="['btn', 'btn--sm', { 'btn--primary': activeCategory === item }]"
                    @click="setCategory(item)"
                  >
                    {{ item || t('全部') }}
                  </button>
                </div>
              </div>

              <label v-if="viewMode === 'list'" class="msg-sheet__field">
                <span>{{ t('事件') }}</span>
                <select v-model="eventCode" class="select" :aria-label="t('按事件筛选')" @change="reload">
                  <option value="">{{ t('全部事件') }}</option>
                  <option v-for="event in filteredEvents" :key="event.code" :value="event.code">
                    {{ event.label }}
                  </option>
                </select>
              </label>

              <button class="msg-sheet__toggle" type="button" :aria-pressed="unreadOnly" @click="toggleUnread">
                <span>{{ t('只看未读') }}</span>
                <span class="msg-sheet__check" :class="{ 'is-on': unreadOnly }">
                  <Check v-if="unreadOnly" :size="14" aria-hidden="true" />
                </span>
              </button>

              <button class="msg-sheet__toggle" type="button" :aria-pressed="savedOnly" @click="toggleSaved">
                <span>{{ t('只看收藏') }}</span>
                <span class="msg-sheet__check" :class="{ 'is-on': savedOnly }">
                  <Check v-if="savedOnly" :size="14" aria-hidden="true" />
                </span>
              </button>

              <label v-if="viewMode === 'list'" class="msg-sheet__field">
                <span>{{ t('起始日期') }}</span>
                <input v-model="dateFrom" class="input" type="date" :aria-label="t('起始日期')" @change="reload" />
              </label>

              <label v-if="viewMode === 'list'" class="msg-sheet__field">
                <span>{{ t('结束日期') }}</span>
                <input v-model="dateTo" class="input" type="date" :aria-label="t('结束日期')" @change="reload" />
              </label>
            </div>

            <footer class="msg-sheet__foot">
              <button class="btn btn--ghost" type="button" @click="resetFilters">{{ t('清空') }}</button>
              <button class="btn btn--primary" type="button" @click="filterOpen = false">
                <Check :size="16" aria-hidden="true" /> {{ t('完成') }}
              </button>
            </footer>
          </div>
        </div>
      </Transition>
    </Teleport>
  </PersonalPage>
</template>

<style scoped>
/* ── 手机端工具栏 / 筛选抽屉 ─────────────────────────────────────────── */
.msg-toolbar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.msg-toolbar__search {
  width: 100%;
  min-width: 0;
}

.msg-toolbar__filter {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.msg-filter-badge {
  display: inline-grid;
  place-items: center;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: var(--gl-pill, 999px);
  background: var(--mauth-primary);
  color: var(--mauth-on-primary, var(--mauth-surface));
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
}

.msg-toolbar__search-wrap {
  position: relative;
  min-width: 0;
}

.msg-toolbar__search-icon {
  position: absolute;
  top: 50%;
  left: 12px;
  color: var(--mauth-text-faint);
  translate: 0 -50%;
  pointer-events: none;
}

.msg-toolbar__search {
  width: 100%;
  padding-left: 36px;
}

/* iOS 分段控件：整行铺满、灰底凹槽、选中态白底 */
.msg-view-switch.msg-view-switch--mobile {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px;
  width: 100%;
  margin-bottom: 12px;
  padding: 3px;
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
}

.msg-view-switch.msg-view-switch--mobile .btn {
  justify-content: center;
  border: 0;
  background: none;
  color: var(--mauth-text-soft);
  box-shadow: none;
}

.msg-view-switch.msg-view-switch--mobile .btn.btn--primary {
  background: var(--mauth-surface);
  color: var(--mauth-primary);
  box-shadow: var(--e1);
}

/* 空状态：原来没有样式，图标和文字裸堆 —— 居中 + 图标底板 + 层级 */
.table-empty--mobile {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 6px;
  min-height: 180px;
  padding: 24px 16px;
  text-align: center;
}

.table-empty--mobile :deep(svg) {
  width: 40px;
  height: 40px;
  padding: 10px;
  border-radius: var(--mauth-radius-lg);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-faint);
}

.table-empty--mobile .table-empty__title {
  margin: 6px 0 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--mauth-text-mid);
}

.table-empty--mobile .table-empty__sub {
  max-width: 260px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-faint);
}

/* Teleport 到 body，scoped 属性仍生效 */
.msg-sheet-mask {
  position: fixed;
  inset: 0;
  z-index: var(--gl-z-sheet, 1200);
  display: flex;
  align-items: flex-end;
  background: var(--mauth-overlay, color-mix(in srgb, var(--mauth-text) 34%, transparent));
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}

.msg-sheet {
  width: 100%;
  max-height: 82vh;
  overflow-y: auto;
  padding-bottom: env(safe-area-inset-bottom, 0px);
  border-top: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg) var(--mauth-radius-lg) 0 0;
  background: var(--mauth-surface);
  box-shadow: var(--e3);
}

.msg-sheet__head {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 18px 16px 10px;
}

.msg-sheet__grip {
  position: absolute;
  top: 7px;
  left: 50%;
  width: 36px;
  height: 4px;
  border-radius: var(--gl-pill, 999px);
  background: var(--mauth-border-strong);
  transform: translateX(-50%);
}

.msg-sheet__head h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 650;
  color: var(--mauth-text);
}

.msg-sheet__close {
  position: absolute;
  top: 14px;
  right: 14px;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-hover);
  color: var(--mauth-text-soft);
  cursor: pointer;
}

.msg-sheet__body {
  display: grid;
  gap: 14px;
  padding: 6px 16px 14px;
}

.msg-sheet__field {
  display: grid;
  gap: 7px;
}

.msg-sheet__field > span {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--mauth-text-soft);
}

.msg-sheet__field .select,
.msg-sheet__field .input {
  width: 100%;
}

.msg-sheet__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.msg-sheet__toggle {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 0 2px;
  border: 0;
  background: none;
  color: var(--mauth-text);
  font: inherit;
  font-size: 13.5px;
  cursor: pointer;
}

.msg-sheet__check {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  margin-left: auto;
  border: 1.5px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-xs);
  color: var(--mauth-on-primary, var(--mauth-surface));
}

.msg-sheet__check.is-on {
  border-color: var(--mauth-primary);
  background: var(--mauth-primary);
}

.msg-sheet__foot {
  display: flex;
  gap: 8px;
  padding: 12px 16px calc(16px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--mauth-border);
}

.msg-sheet__foot .btn {
  flex: 1;
}

.msg-sheet-enter-active,
.msg-sheet-leave-active {
  transition: opacity 0.2s var(--ease);
}

.msg-sheet-enter-active .msg-sheet,
.msg-sheet-leave-active .msg-sheet {
  transition: transform 0.2s var(--ease);
}

.msg-sheet-enter-from,
.msg-sheet-leave-to {
  opacity: 0;
}

.msg-sheet-enter-from .msg-sheet,
.msg-sheet-leave-to .msg-sheet {
  transform: translateY(100%);
}

.panel__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.panel__note {
  font-size: 11px;
  color: var(--mauth-text-faint);
}

/* 手机端头部：操作降为轻量文字按钮，去掉描边视觉噪音 */
.panel__head--mobile .btn {
  /* 主题通用 .btn 权重更高，这里显式压过它 */
  border-color: transparent !important;
  background: transparent !important;
  color: var(--mauth-text-soft);
  font-size: 12px;
}

.panel__head--mobile .btn:hover {
  background: var(--mauth-hover) !important;
}

.only-unread {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--mauth-text-soft);
  cursor: pointer;
}

.msg-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.msg {
  border-radius: var(--mauth-radius-sm);
  transition: background 0.15s var(--ease);
}

.msg:hover {
  background: var(--mauth-hover);
}

.msg__head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 10px 12px;
  border: 0;
  background: none;
  text-align: left;
  cursor: pointer;
  color: inherit;
}

/* 未读点：已读时保留占位（hidden 而不是移除），否则整行文字会左右跳一格 */
.msg__dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: transparent;
}

.msg.is-unread .msg__dot {
  background: var(--mauth-primary);
}

.msg__title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 13px;
  color: var(--mauth-text-mid);
}

.msg.is-unread .msg__title {
  color: var(--mauth-text);
  font-weight: 500;
}

.msg__time {
  flex: none;
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.msg__body {
  margin: 0 12px 8px 26px;
  padding: 10px 12px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-soft);
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}

.msg__images {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0 12px 10px 26px;
}

.msg__images img {
  max-width: 200px;
  max-height: 140px;
  border-radius: var(--mauth-radius-xs);
  object-fit: cover;
  border: 1px solid var(--mauth-border);
}

.msg__foot {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 12px 10px 26px;
}

.pager {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}

.pager__info {
  margin-right: auto;
  font-size: 12px;
  color: var(--mauth-text-faint);
}

.msg-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 12px;
}

.msg-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
  margin-bottom: 12px;
}

.msg-filters__field {
  width: 190px;
}

.msg-filters__field .input,
.msg-filters__field .select {
  width: 100%;
}

.msg-bulk {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--mauth-border);
}

.msg-bulk__count {
  font-size: 12px;
  color: var(--mauth-text-soft);
}

.msg-check--all {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--mauth-text-soft);
  cursor: pointer;
}

.msg-check {
  flex: none;
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--mauth-primary);
  cursor: pointer;
}

.msg__row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-left: 12px;
}

.msg__head {
  flex: 1;
  width: auto;
}

.msg.is-selected {
  background: var(--mauth-hover);
}

.msg__category,
.msg__event {
  flex: none;
  font-size: 10px;
}

.msg__foot {
  margin-left: 40px;
}

.msg-view-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 12px;
}

.msg-conversation-crumb {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  padding: 8px 10px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  font-size: 12px;
  color: var(--mauth-text-soft);
}

.msg__dot.is-on {
  background: var(--mauth-primary);
}

.msg__card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0 12px 10px 26px;
}

/* 日期框不需要事件下拉那么宽，否则窄屏一行塞不下三个筛选 */
.msg-filters input[type='date'] {
  min-width: 0;
}

@media (max-width: 640px) {
  .panel__actions {
    margin-left: 0;
  }

  .msg-filters__field {
    width: 100%;
  }

  .msg-filters {
    gap: 8px;
  }

  .msg__head {
    flex-wrap: wrap;
    gap: 6px;
  }

  .msg__time {
    width: 100%;
    padding-left: 14px;
  }

  .msg__foot,
  .msg__card-actions {
    margin-left: 12px;
  }
}
</style>

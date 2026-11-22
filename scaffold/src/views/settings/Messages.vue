<script setup lang="ts">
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
import { computed, onMounted, ref, watch } from 'vue';
import { CheckCheck, Inbox, RefreshCw } from 'lucide-vue-next';
import { listMyMessages, markMyMessagesRead, myUnreadMessages } from '@/api/notice-center';
import type { NoticeMessageRow } from '@/api/notice-center';
import PersonalPage from '@/components/business/PersonalPage.vue';
import { useToastStore } from '@/stores/toast';
import { useMessagesStore } from '@/stores/messages';

const toast = useToastStore();
/** 顶栏未读圆点：本页是未读数的"修改方"，改完要同步过去，否则要等一个轮询周期 */
const messagesStore = useMessagesStore();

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

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));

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
    const [data, unreadData] = await Promise.all([
      listMyMessages({ pageNum: pageNum.value, pageSize, unreadOnly: unreadOnly.value || undefined }),
      myUnreadMessages()
    ]);
    rows.value = data.rows;
    total.value = data.total;
    unread.value = unreadData.unread;
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载失败';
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
  await load();
}

/**
 * 展开 / 收起正文
 *
 * @param row 消息行
 */
function toggle(row: NoticeMessageRow): void {
  expandedId.value = expandedId.value === row.id ? null : row.id;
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
    toast.push(res.updated > 0 ? `已标记 ${res.updated} 条` : '没有未读消息');
    await load();
  } catch (err) {
    toast.pushError(err, '操作失败');
  } finally {
    marking.value = false;
  }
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

onMounted(() => {
  void load();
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
  <PersonalPage title="消息中心" sub="系统发给你的站内消息，包含未接入邮件的通知">
    <section class="panel">
      <header class="panel__head">
        <span class="panel__title">我的消息</span>
        <span class="panel__note">{{ unread > 0 ? `${unread} 条未读 · 共 ${total} 条` : `共 ${total} 条` }}</span>
        <div class="panel__actions">
          <label class="only-unread">
            <input v-model="unreadOnly" type="checkbox" @change="reload" />
            只看未读
          </label>
          <button class="btn btn--sm" type="button" :disabled="loading" @click="load">
            <RefreshCw :size="13" aria-hidden="true" />
            刷新
          </button>
          <button class="btn btn--sm" type="button" :disabled="marking || unread === 0" @click="markAll">
            <CheckCheck :size="13" aria-hidden="true" />
            全部已读
          </button>
        </div>
      </header>

      <div class="panel__body">
        <p v-if="error" class="field__error">{{ error }}</p>

        <ul v-if="rows.length" class="msg-list">
          <li v-for="row in rows" :key="row.id" :class="['msg', { 'is-unread': !row.readAt }]">
            <button class="msg__head" type="button" @click="toggle(row)">
              <span class="msg__dot" aria-hidden="true" />
              <span class="msg__title">{{ row.title }}</span>
              <span class="msg__time mono">{{ when(row.createdAt) }}</span>
            </button>
            <pre v-if="expandedId === row.id" class="msg__body">{{ row.body || '（无正文）' }}</pre>
            <div v-if="expandedId === row.id && !row.readAt" class="msg__foot">
              <button class="btn btn--sm" type="button" @click="markOne(row)">标为已读</button>
              <span class="field__hint"
                >事件：<code class="mono">{{ row.eventCode }}</code></span
              >
            </div>
          </li>
        </ul>

        <div v-else-if="loading" class="empty">加载中…</div>
        <div v-else class="table-empty">
          <Inbox :size="24" aria-hidden="true" />
          <p class="table-empty__title">{{ unreadOnly ? '没有未读消息' : '还没有收到消息' }}</p>
          <span class="table-empty__sub"> 系统通知会出现在这里；邮件渠道未配置时，也会在这里留一份 </span>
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
  </PersonalPage>
</template>

<style scoped>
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
</style>

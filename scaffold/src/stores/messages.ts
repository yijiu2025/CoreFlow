/**
 * 消息中心未读数
 *
 * === 为什么是一个 store 而不是每处各查一次 ===
 * 未读数现在要出现在**顶栏**（`themes/<包>/<设备>/admin`）里，而顶栏是主题版式 —— 版式里禁止
 * 直接发请求（见 `theme/views/admin.ts` 的"版式里禁止出现"）。所以取数留在容器层，
 * 版式只读 `ctx.messages.unread`。
 *
 * === 刷新时机 ===
 * 1. 壳挂载时查一次（刷新页面、切设备都要立刻有角标）；
 * 2. 每 `POLL_MS` 轮询一次 —— 站内信是**别人**发的，本地没有任何"有新消息"的信号，
 *    不轮询就只能等用户手动刷新；60s 是一次列表请求，代价远小于"消息躺一天没人看见"。
 * 3. 消息页标记已读后调 `refresh()`（见 `views/settings/Messages.vue`）——
 *    不然要等下一个轮询周期，角标才消失。
 *
 * 轮询在页面隐藏（`document.hidden`）时跳过：后台标签页里没人看角标，
 * 却会一直占着连接与服务端配额。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import {
  confirmPopupMessages,
  listPopupMessages,
  myUnreadMessages,
  snoozePopupMessage,
  type NoticePopupMessage
} from '@/api/notice-center';

/** 轮询间隔（毫秒） */
const POLL_MS = 60_000;

export const useMessagesStore = defineStore('messages', () => {
  /** 未读条数（0 = 不显示角标） */
  const unread = ref(0);
  /** 是否还有未读（顶栏圆点的判据） */
  const hasUnread = computed(() => unread.value > 0);

  /**
   * 待确认的强制弹窗（队列，先进先出）
   *
   * 管理员发送时勾了「强制弹窗」的消息落在这里：AppShell 渲染全屏遮罩，
   * 必须点「我知道了」才能继续操作。拉取跟着未读数一起轮询 ——
   * 「活跃用户在下次轮询/回到页面时自动发现通知」正是这个意思。
   */
  const popupQueue = ref<NoticePopupMessage[]>([]);

  let timer: ReturnType<typeof setInterval> | null = null;
  /** visibilitychange 监听器具名保存，stop 时移除，避免热更新/反复挂载累积 */
  let onVisibilityChange: (() => void) | null = null;
  /** 并发保护：轮询与手动刷新撞在一起时只发一次 */
  let inflight: Promise<void> | null = null;

  /**
   * 拉一次未读数
   *
   * 失败时**保持原值**而不是清零：网络抖一下就把角标抹掉，等于"未读消息被静默吞了"。
   * 错误也不抛给调用方 —— 顶栏角标是装饰性信息，不该把页面打挂。
   *
   * @returns 无
   */
  async function refresh(): Promise<void> {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const data = await myUnreadMessages();
        unread.value = Number(data?.unread) || 0;
      } catch {
        /* 静默：下次轮询或下一次导航会重试 */
      }
      try {
        const popups = await listPopupMessages();
        popupQueue.value = popups.rows || [];
      } catch {
        /* 静默：弹窗拉取失败不打扰用户，下个周期重试 */
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  /**
   * 本地直接改未读数
   *
   * 标记已读之后前端已经知道结果（接口会返回 updated 条数），用它立刻把角标减到 0，
   * 不必再等一个来回。
   *
   * @param value 新的未读数
   */
  function setUnread(value: number): void {
    unread.value = Math.max(0, Number(value) || 0);
  }

  /** 开始轮询（重复调用无副作用） */
  function start(): void {
    if (timer) return;
    timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refresh();
    }, POLL_MS);
    // 从后台标签页切回来立刻拉一次：用户「回到页面」就是最该发现新通知的时刻，
    // 不必等下一个 60s 周期。visibilitychange 与上面的隐藏跳转是一对。
    if (typeof document !== 'undefined') {
      onVisibilityChange = () => {
        if (!document.hidden) void refresh();
      };
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
  }

  /** 停止轮询（壳卸载时调用，避免热更新后堆出多个定时器/监听器） */
  function stop(): void {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (typeof document !== 'undefined' && onVisibilityChange) {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      onVisibilityChange = null;
    }
  }

  /**
   * 确认一条强制弹窗
   *
   * 本地先出队（遮罩立刻消失），接口失败也不把已确认的塞回来 —— 下个轮询周期
   * 服务端还有这条就再弹一次，属可接受的最终一致。
   */
  async function confirmPopup(id: number): Promise<void> {
    popupQueue.value = popupQueue.value.filter(item => item.id !== id);
    try {
      await confirmPopupMessages([id]);
    } catch {
      /* 静默：下一轮轮询会以服务端为准 */
    }
  }

  /**
   * 稍后提醒一条强制弹窗
   *
   * 后端会记录到期时间，在此之前把这条从强弹列表过滤掉；本地同样先出队让遮罩立刻消失。
   * 不在这里主动 refresh：轮询时机不变，下个周期拉到的列表本就不含这条。
   */
  async function snoozePopup(id: number, minutes: number): Promise<void> {
    popupQueue.value = popupQueue.value.filter(item => item.id !== id);
    try {
      await snoozePopupMessage({ id, minutes });
    } catch {
      /* 静默：下一轮轮询会以服务端为准 */
    }
  }

  /** 退出登录时清空（换个账号进来不该带着上一个人的角标） */
  function reset(): void {
    stop();
    unread.value = 0;
    popupQueue.value = [];
  }

  return { unread, hasUnread, popupQueue, refresh, setUnread, confirmPopup, snoozePopup, start, stop, reset };
});

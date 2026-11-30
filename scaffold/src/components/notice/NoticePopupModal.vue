<script setup lang="ts">
/**
 * 强制弹窗通知（全屏遮罩 · 必须点确认）
 *
 * === 什么时候出现 ===
 * 管理员在通知中心「发送」页签勾选了「强制弹窗」且事件在白名单内
 * （system.alert / admin.announcement）→ 落库为 force_popup=1。
 * `stores/messages.ts` 的轮询发现「我没确认过的强弹」后放进 `popupQueue`，
 * 这里渲染队首那条；确认一条出一条，弹完为止。
 *
 * === 为什么必须先处理 ===
 * 「强制」的语义就是**打断**：不处理就不能继续操作（遮罩挡住整个内容区）。
 * 「我知道了」= 确认；「稍后提醒」走后端 snooze，把这条推迟到指定分钟之后，
 * 到期前强弹列表会自动过滤它，不会下个轮询就再弹一次。
 *
 * === 安全 ===
 * 正文由后端按模板格式处理：text/markdown 存纯文本，html 模板存**白名单清洗后**的安全 HTML。
 * 库里的内容已经过滤掉 script、on 事件属性、javascript 协议等，这里才敢用 v-html。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { computed, ref } from 'vue';
import { useMessagesStore } from '@/stores/messages';
import { renderStoredNoticeBody } from '@/utils/notice-body';

const messages = useMessagesStore();
const current = computed(() => messages.popupQueue[0] || null);
/** 正文兜底：历史 markdown 消息里的 ![图片](path) 补渲染成 <img>，新消息已是安全 HTML */
const bodyHtml = computed(() => renderStoredNoticeBody(current.value?.body || '（无正文）'));

/** 可选的稍后提醒时长（分钟） */
const SNOOZE_OPTIONS = [5, 10, 30, 60];
/** 默认 10 分钟 */
const snoozeMinutes = ref(10);

/** 稍后提醒：出队即关闭当前弹窗，到期前不会再弹 */
function snooze(): void {
  if (!current.value) return;
  void messages.snoozePopup(current.value.id, snoozeMinutes.value);
}

/** 格式化下发时间（本地时区） */
const timeText = computed(() => {
  if (!current.value?.createdAt) return '';
  const date = new Date(current.value.createdAt);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('zh-CN');
});
</script>

<template>
  <!-- 队列为空不渲染；遮罩 z-index 压过所有业务弹窗（业务弹窗约在 1000~3000 段） -->
  <Teleport to="body">
    <div v-if="current" class="popup-mask" role="alertdialog" aria-modal="true" :aria-label="current.title">
      <div class="popup-card">
        <header class="popup-card__head">
          <span class="popup-card__tag">强制通知</span>
          <span v-if="timeText" class="popup-card__time">{{ timeText }}</span>
        </header>
        <h2 class="popup-card__title">{{ current.title }}</h2>
        <div class="popup-card__body" v-html="bodyHtml"></div>
        <div v-if="current.images?.length" class="popup-card__images">
          <img v-for="(url, i) in current.images" :key="i" :src="url" :alt="`通知图片 ${i + 1}`" />
        </div>
        <footer class="popup-card__foot">
          <label class="popup-card__snooze">
            <select
              v-model.number="snoozeMinutes"
              class="select popup-card__select"
              aria-label="稍后提醒时间"
            >
              <option v-for="minute in SNOOZE_OPTIONS" :key="minute" :value="minute">{{ minute }} 分钟</option>
            </select>
          </label>
          <button class="popup-card__btn popup-card__btn--ghost" type="button" @click="snooze">稍后提醒</button>
          <button class="popup-card__btn" type="button" @click="messages.confirmPopup(current.id)">
            我知道了
          </button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* 遮罩：不透明度拉高，明确传达"现在必须处理这件事" */
.popup-mask {
  position: fixed;
  inset: 0;
  z-index: 9000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(2px);
}

.popup-card {
  width: min(460px, calc(100vw - 48px));
  background: #ffffff;
  border: 1px solid rgba(15, 23, 42, 0.12);
  border-radius: 14px;
  box-shadow: 0 24px 64px rgba(15, 23, 42, 0.35);
  padding: 20px 24px;
}

.popup-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.popup-card__tag {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: #b45309;
  background: rgba(245, 158, 11, 0.14);
  border-radius: 999px;
  padding: 2px 10px;
}

.popup-card__time {
  font-size: 12px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.popup-card__title {
  margin: 0 0 8px;
  font-size: 17px;
  font-weight: 650;
  color: #0f172a;
  line-height: 1.4;
}

.popup-card__body {
  margin: 0;
  font-size: 13.5px;
  color: #334155;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 40vh;
  overflow: auto;
}

.popup-card__images {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.popup-card__images img {
  max-width: 100%;
  max-height: 200px;
  border-radius: 8px;
  object-fit: cover;
}

.popup-card__foot {
  margin-top: 18px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.popup-card__snooze {
  display: inline-flex;
  align-items: center;
}

.popup-card__select {
  width: auto;
  /* 🔴 右侧必须留够 26px：scoped 的 padding 会覆盖全局 .select 的 padding-right:28px，
     不留白则下拉箭头画到「10 分钟」文字上，看起来糊成一团 */
  padding: 7px 26px 7px 10px;
  font-size: 13px;
  font-weight: 600;
  color: #334155;
  background-color: #f8fafc;
}

.popup-card__btn {
  appearance: none;
  border: 0;
  border-radius: 8px;
  padding: 8px 22px;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  background: #236de9;
  color: #ffffff;
}

.popup-card__btn:hover {
  background: #1d5fcf;
}

.popup-card__btn:active {
  background: #184fb0;
}

.popup-card__btn--ghost {
  background: #f1f5f9;
  color: #334155;
}

.popup-card__btn--ghost:hover {
  background: #e2e8f0;
}

.popup-card__btn--ghost:active {
  background: #cbd5e1;
}
</style>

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
 * === 为什么必须点确认 ===
 * 「强制」的语义就是**打断**：不确认就不能继续操作（遮罩挡住整个内容区）。
 * 不做"稍后提醒"入口 —— 稍后 = 下个轮询周期再弹，用户只会更烦；
 * 要弱提醒就该用角标，而不是强弹。
 *
 * === 安全 ===
 * 正文是后端剥离 HTML 后的纯文本，这里用插值渲染，不接 v-html。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { computed } from 'vue';
import { useMessagesStore } from '@/stores/messages';

const messages = useMessagesStore();
const current = computed(() => messages.popupQueue[0] || null);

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
        <p class="popup-card__body">{{ current.body || '（无正文）' }}</p>
        <footer class="popup-card__foot">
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

.popup-card__foot {
  margin-top: 18px;
  display: flex;
  justify-content: flex-end;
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
</style>

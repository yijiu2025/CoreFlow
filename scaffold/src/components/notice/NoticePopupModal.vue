<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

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
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useMessagesStore } from '@/stores/messages';
import { createFocusTrap } from '@/composables/useFocusTrap';
import { renderStoredNoticeBody } from '@/utils/notice-body';
import type { NoticeCardAction } from '@/api/notice-center';

const messages = useMessagesStore();
const current = computed(() => messages.popupQueue[0] || null);
/** 正文兜底：历史 markdown 消息里的 ![图片](path) 补渲染成 <img>，新消息已是安全 HTML */
const bodyHtml = computed(() => renderStoredNoticeBody(current.value?.body || t('（无正文）')));

/**
 * 强弹是 role="alertdialog" + aria-modal，必须真的把焦点圈在卡片里，
 * 否则 Tab 会跑到被遮罩挡住的后台页面（无障碍契约不能只写在标签上）。
 * current 由无到有时 activate、出队消失时 deactivate（焦点还给触发元素）。
 */
const popupMask = ref<HTMLElement | null>(null);
const popupTrap = createFocusTrap();
watch(current, async value => {
  if (!value) {
    // 预览层压在主弹窗之上：按栈顶顺序先卸预览 trap 再卸主 trap，焦点才能逐层回退。
    // watch(previewImage) 稍后还会再调一次 deactivate（幂等），这里同步卸一次保证顺序。
    if (previewImage.value) {
      previewTrap.deactivate();
      previewImage.value = null;
    }
    popupTrap.deactivate();
    return;
  }
  await nextTick();
  popupTrap.activate(popupMask.value);
});

/** 图片放大预览：多图时缩略图点击看大图，层级高于强弹遮罩 */
const previewImage = ref<string | null>(null);
/** 预览层也是 aria-modal 浮层：trap 压在主 trap 之上成为栈顶，关闭后焦点回到主弹窗 */
const previewMask = ref<HTMLElement | null>(null);
const previewTrap = createFocusTrap();
watch(previewImage, async value => {
  if (!value) {
    previewTrap.deactivate();
    return;
  }
  await nextTick();
  previewTrap.activate(previewMask.value);
});
function closePreview(): void {
  previewImage.value = null;
}
/** 强弹本身不允许 ESC 关闭，只有图片预览可以 */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && previewImage.value) closePreview();
}
onMounted(() => window.addEventListener('keydown', onKeydown));
onUnmounted(() => window.removeEventListener('keydown', onKeydown));

/** 可选的稍后提醒时长（分钟） */
const SNOOZE_OPTIONS = [5, 10, 30, 60];
/** 默认 10 分钟 */
const snoozeMinutes = ref(10);

/** 稍后提醒：出队即关闭当前弹窗，到期前不会再弹 */
function snooze(): void {
  if (!current.value) return;
  void messages.snoozePopup(current.value.id, snoozeMinutes.value);
}

/**
 * 卡片按钮：内置动作就地处理，带链接的交给 <a> 默认导航。
 *
 * 站内相对路径（/xxx）由浏览器按同源导航，自动带上 cookie 登录态；
 * 外链用 target=_blank 不打断当前页。这里不拼 window.location，避免绕过白名单。
 */
function onCardAction(item: NoticeCardAction): void {
  if (!current.value) return;
  if (item.action === 'read') {
    void messages.confirmPopup(current.value.id);
    return;
  }
  if (item.action === 'confirm') {
    void messages.confirmPopup(current.value.id);
    return;
  }
  if (item.action === 'snooze') {
    void messages.snoozePopup(current.value.id, 10);
    return;
  }
  // 纯跳转按钮：链接由 <a> 处理；无 url 也无内置动作时，视为确认关闭
  if (!item.url) void messages.confirmPopup(current.value.id);
}

/** 站内相对路径用当前窗口导航（带 cookie）；外链新窗口打开 */
function isInternalUrl(url: string): boolean {
  return url.startsWith('/') && !url.startsWith('//');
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
    <div v-if="current" ref="popupMask" class="popup-mask" role="alertdialog" aria-modal="true" :aria-label="current.title">
      <div class="popup-card">
        <header class="popup-card__head">
          <span class="popup-card__tag">{{ t('强制通知') }}</span>
          <span v-if="timeText" class="popup-card__time">{{ timeText }}</span>
        </header>
        <h2 class="popup-card__title">{{ current.title }}</h2>
        <!-- 内容区独立滚动：图片再多也不会把底部按钮顶出屏幕 -->
        <div class="popup-card__scroll">
          <div class="popup-card__body" v-html="bodyHtml"></div>
          <div v-if="current.images?.length" class="popup-card__images">
            <button
              v-for="(url, i) in current.images"
              :key="i"
              type="button"
              class="popup-card__image"
              :aria-label="`放大查看图片 ${i + 1}`"
              @click="previewImage = url"
            >
              <img :src="url" :alt="`通知图片 ${i + 1}`" loading="lazy" />
            </button>
          </div>
          <div v-if="current.cardActions?.length" class="popup-card__actions">
            <template v-for="(item, i) in current.cardActions" :key="`${item.action || item.url}-${i}`">
              <a
                v-if="item.url"
                class="btn btn--sm btn--primary"
                :href="item.url"
                :target="isInternalUrl(item.url) ? undefined : '_blank'"
                :rel="isInternalUrl(item.url) ? undefined : 'noopener noreferrer'"
                @click="onCardAction(item)"
              >
                {{ item.label }}
              </a>
              <button v-else class="btn btn--sm btn--primary" type="button" @click="onCardAction(item)">
                {{ item.label }}
              </button>
            </template>
          </div>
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
          <button class="popup-card__btn" type="button" autofocus @click="messages.confirmPopup(current.id)">
            我知道了
          </button>
        </footer>
      </div>
    </div>
    <!-- 图片大图预览：层级高于强弹遮罩，点遮罩/右上角/ESC 关闭 -->
    <div
      v-if="previewImage"
      ref="previewMask"
      class="image-preview"
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
      v-mask-close="closePreview"
    >
      <button class="image-preview__close" type="button" aria-label="关闭预览" autofocus @click="closePreview">×</button>
      <img :src="previewImage" alt="通知图片大图" />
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
  padding: 16px;
  background: var(--mauth-overlay);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}

.popup-card {
  display: flex;
  flex-direction: column;
  /* 关键：卡片限高，只让内容区滚动，底部按钮永远可见可点 */
  max-height: min(86vh, 760px);
  width: min(460px, calc(100vw - 32px));
  background: var(--mauth-surface);
  border: 1px solid var(--mauth-border);
  border-radius: 16px;
  box-shadow: var(--e3);
  padding: 20px 22px;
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
  color: var(--mauth-warning);
  background: color-mix(in srgb, var(--mauth-warning) 14%, transparent);
  border-radius: 999px;
  padding: 2px 10px;
}

.popup-card__time {
  font-size: 12px;
  color: var(--mauth-text-faint);
  font-variant-numeric: tabular-nums;
}

.popup-card__title {
  margin: 0 0 8px;
  font-size: 17px;
  font-weight: 650;
  color: var(--mauth-text);
  line-height: 1.4;
}

/* 头部/标题/底部固定，只有中间内容滚动 */
.popup-card__head,
.popup-card__title,
.popup-card__foot { flex: 0 0 auto; }

.popup-card__scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}

.popup-card__body {
  margin: 0;
  font-size: 13.5px;
  color: var(--mauth-text-mid);
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}

/* 模板正文里内嵌的图片同样限高，避免一张图就撑满整个弹窗 */
.popup-card__body :deep(img) {
  display: block;
  max-width: 100%;
  max-height: 220px;
  height: auto;
  object-fit: contain;
  border-radius: 8px;
  margin: 8px 0;
}

/* 多图改为两列缩略图，点击可看大图 */
.popup-card__images {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 12px;
}

.popup-card__image {
  appearance: none;
  padding: 0;
  height: 108px;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--mauth-surface-2);
  cursor: zoom-in;
  transition: border-color 0.16s ease;
}
.popup-card__image:hover { border-color: var(--mauth-primary); }
.popup-card__image img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* 卡片按钮：站内相对路径 <a> 同源导航自动带 cookie，外链新窗口 */
.popup-card__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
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
  color: var(--mauth-text-mid);
  background-color: var(--mauth-surface-2);
}

.popup-card__btn {
  appearance: none;
  border: 0;
  border-radius: 8px;
  padding: 8px 22px;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  background: var(--mauth-primary);
  color: var(--mauth-on-primary, var(--mauth-surface));
}

.popup-card__btn:hover {
  background: var(--mauth-primary-hover);
}

.popup-card__btn:active {
  opacity: 0.9;
}

.popup-card__btn--ghost {
  background: var(--mauth-hover);
  color: var(--mauth-text-mid);
}

.popup-card__btn--ghost:hover {
  background: color-mix(in srgb, var(--mauth-border-strong) 45%, var(--mauth-hover));
}

.popup-card__btn--ghost:active {
  opacity: 0.85;
}

/* 图片大图预览：层级 10000 高于强弹遮罩 9000 */
.image-preview {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--mauth-overlay-strong, var(--mauth-overlay));
  cursor: zoom-out;
}
.image-preview img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 10px;
  box-shadow: var(--e3);
}
.image-preview__close {
  position: absolute;
  top: 20px;
  right: 24px;
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mauth-plate-ink) 16%, transparent);
  color: var(--mauth-plate-ink);
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
}
.image-preview__close:hover { background: color-mix(in srgb, var(--mauth-plate-ink) 28%, transparent); }
</style>

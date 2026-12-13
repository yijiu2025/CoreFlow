<script setup lang="ts">
/**
 * 会话风险验证弹窗
 *
 * 后端在「设备/指纹变更 + 高风险写操作」时回 403 并带 `__risk__`（`verifyToken` +
 * `verifyUrl` + `verifyHeader`）。这里负责把用户的操作补齐：滑到底 → 调验证接口
 * → 后端写 30 分钟免验标记并更新环境基准 → `success`，由 http 层重发原请求。
 *
 * 为什么是滑块而不是图形码：本场景的用户**已经登录**，要证明的是「你还在这个设备上」，
 * 而不是「你能认出字符」。滑块一步完成，认知成本最低。
 *
 * [!] 本组件由 `api/http.ts` 用 `createApp()` **独立挂载**（拦截器里动态弹窗，拿不到
 *    主应用上下文）。所以：
 *    · **不能用任何需要插件的东西**（i18n / pinia / router）—— 那个 app 一个插件都没装；
 *    · **不要 import 业务 store**，只用 props + emit；
 *    · 图标用内联 SVG，本应用没有 lucide 依赖。
 *
 * @author yijiu2025
 * @since 2026-12-09
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { verifyRisk, type RiskPayload } from '@/api/http';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:components-RiskVerifyDialog-vue');

const props = defineProps<{
  /** 后端 `__risk__` 载荷（含 verifyToken / verifyUrl / verifyHeader） */
  payload: RiskPayload;
}>();

const emit = defineEmits<{ (e: 'success'): void; (e: 'close'): void }>();

/** 风险原因 → 人话（后端给的是机器码，不该直接展示给用户） */
const REASON_TEXT: Record<string, string> = {
  fingerprint_changed: '设备环境发生变化',
  device_id_missing: '设备标识丢失',
  device_id_changed: '设备标识发生变化',
  ip_changed: '网络环境发生变化',
  no_baseline: '缺少历史环境记录'
};

const reasonText = computed(() => {
  const list = (props.payload.reasons || []).map(r => REASON_TEXT[r] || r);
  return list.length > 0 ? list.join('、') : '当前环境与登录时不一致';
});

const trackRef = ref<HTMLElement | null>(null);
/** 滑块位移（px） */
const offset = ref(0);
const dragging = ref(false);
const verifying = ref(false);
const done = ref(false);
const errorMessage = ref('');

/** 滑块尺寸（px）—— 与样式里的 `.risk-thumb` 同宽 */
const THUMB = 44;

/** 可滑动最大位移：轨道宽 - 滑块宽 */
const maxOffset = computed(() => Math.max((trackRef.value?.clientWidth ?? 0) - THUMB, 0));

/** 进度（决定轨道填充宽度与提示文字淡出） */
const progress = computed(() => (maxOffset.value > 0 ? offset.value / maxOffset.value : 0));

let startX = 0;
let startOffset = 0;
let verifyTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * 统一用 Pointer Events 收口鼠标 / 触摸 / 触控笔
 *
 * 分开写 mousedown + touchstart 会在「触屏笔记本」上触发两次（先 touch 再合成 mouse），
 * 位移直接翻倍。Pointer Events 天然只有一个来源。
 *
 * move/up 挂在 window 而不是滑块自身：手指一滑出那 44px，元素就收不到事件了。
 */
function onPointerDown(event: PointerEvent): void {
  if (verifying.value || done.value) return;
  dragging.value = true;
  startX = event.clientX;
  startOffset = offset.value;
  errorMessage.value = '';
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  try {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  } catch (err) {
    log.warn('指针捕获失败，依赖 window 监听兜底', { err });
    /* 合成指针无法捕获，靠上面的 window 监听兜底 */
  }
}

function onPointerMove(event: PointerEvent): void {
  if (!dragging.value) return;
  const next = Math.min(Math.max(startOffset + (event.clientX - startX), 0), maxOffset.value);
  offset.value = next;
  // 触底即验证：不让用户「滑到底还要再点一下」，那一步对判定毫无贡献
  if (maxOffset.value > 0 && next >= maxOffset.value - 1) void submit();
}

function onPointerUp(): void {
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  window.removeEventListener('pointercancel', onPointerUp);
  if (!dragging.value) return;
  dragging.value = false;
  // 没滑到底自动回弹
  if (!done.value && offset.value < maxOffset.value) offset.value = 0;
}

/**
 * 键盘可达性
 *
 * 只有鼠标能通过验证 = 键盘 / 读屏用户被彻底挡在门外，这类「安全」改动最容易漏掉。
 */
function onKeydown(event: KeyboardEvent): void {
  if (verifying.value || done.value) return;
  const step = Math.max(maxOffset.value / 10, 1);
  if (event.key === 'ArrowRight') {
    event.preventDefault();
    offset.value = Math.min(offset.value + step, maxOffset.value);
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    offset.value = Math.max(offset.value - step, 0);
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    offset.value = maxOffset.value;
    void submit();
  }
}

/**
 * 调验证接口
 *
 * 成功后停在「已验证」态 420ms 再通知调用方重发 —— 立刻重发会让弹窗闪一下就消失，
 * 用户来不及确认自己到底验过了没有。
 */
async function submit(): Promise<void> {
  if (verifying.value || done.value) return;
  if (!props.payload.verifyToken) {
    errorMessage.value = '验证令牌缺失，请刷新页面后重试';
    offset.value = 0;
    return;
  }
  verifying.value = true;
  try {
    await verifyRisk(props.payload);
    done.value = true;
    verifyTimer = setTimeout(() => emit('success'), 420);
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : '验证失败，请重试';
    offset.value = 0;
  } finally {
    verifying.value = false;
  }
}

function onEsc(event: KeyboardEvent): void {
  if (event.key === 'Escape' && !verifying.value) emit('close');
}

onMounted(() => window.addEventListener('keydown', onEsc));
onUnmounted(() => {
  if (verifyTimer) clearTimeout(verifyTimer);
  window.removeEventListener('keydown', onEsc);
  // 拖动中被卸载（成功后由 http 层销毁）时 window 上的监听要一并摘掉
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  window.removeEventListener('pointercancel', onPointerUp);
});
</script>

<template>
  <div class="risk-mask" role="dialog" aria-modal="true" aria-labelledby="risk-title">
    <div class="risk-card">
      <div class="risk-head">
        <span class="risk-icon" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M12 3 4.5 6.5v5.2c0 4.3 3.1 8.2 7.5 9.3 4.4-1.1 7.5-5 7.5-9.3V6.5L12 3Z" />
            <path d="M12 9v4" />
            <path d="M12 16.2v.1" />
          </svg>
        </span>
        <span id="risk-title" class="risk-title">安全验证</span>
      </div>

      <div class="risk-body">
        <p class="risk-reason">{{ reasonText }}。为确认是你本人操作，请完成下方验证。</p>

        <div ref="trackRef" class="risk-track" :class="{ 'is-done': done, 'is-busy': verifying }">
          <span class="risk-track__fill" :style="{ width: `${offset + THUMB}px` }" aria-hidden="true"></span>
          <span class="risk-track__hint" :style="{ opacity: String(1 - progress) }">
            <svg
              v-if="verifying"
              class="risk-spin"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            >
              <path d="M21 12a9 9 0 1 1-6.2-8.6" />
            </svg>
            {{ done ? '验证通过' : verifying ? '验证中…' : '向右滑动完成验证' }}
          </span>
          <button
            type="button"
            class="risk-thumb"
            role="slider"
            aria-label="向右滑动完成验证"
            aria-valuemin="0"
            :aria-valuemax="maxOffset"
            :aria-valuenow="Math.round(offset)"
            :aria-valuetext="done ? '验证通过' : verifying ? '验证中' : '未验证'"
            :style="{ transform: `translateX(${offset}px)` }"
            @pointerdown="onPointerDown"
            @keydown="onKeydown"
          >
            <svg
              v-if="verifying"
              class="risk-spin"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            >
              <path d="M21 12a9 9 0 1 1-6.2-8.6" />
            </svg>
            <svg
              v-else-if="done"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="m5 12.5 4.5 4.5L19 7" />
            </svg>
            <svg
              v-else
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M5 12h13" />
              <path d="m12 5 7 7-7 7" />
            </svg>
          </button>
        </div>

        <p v-if="errorMessage" class="risk-error" role="alert">{{ errorMessage }}</p>
        <p class="risk-hint">
          {{ done ? '已验证，正在重试刚才的操作…' : '验证通过后 30 分钟内免验，同时把当前设备环境登记为新的基准。' }}
        </p>
      </div>

      <div class="risk-foot">
        <button class="risk-btn risk-btn--ghost" type="button" :disabled="verifying" @click="emit('close')">
          取消
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* [!] z-index 4000：本应用现有最高是个人信息浮层的 3000（shell 壳版式
   theme/themes/default/standard/shell/index.vue），验证框必须高于一切。 */
.risk-mask {
  position: fixed;
  inset: 0;
  z-index: 4000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: color-mix(in srgb, var(--mauth-text) 38%, transparent);
  backdrop-filter: blur(2px);
  animation: risk-fade 0.14s ease;
}

.risk-card {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 380px;
  padding: 18px 18px 14px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius);
  background: var(--mauth-surface);
  box-shadow: 0 24px 60px var(--mauth-shadow-color);
}

.risk-head {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-bottom: 12px;
}

.risk-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-warn) 14%, transparent);
  color: color-mix(in srgb, var(--mauth-warn) 82%, var(--mauth-text));
}

.risk-icon svg {
  width: 16px;
  height: 16px;
}

.risk-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--mauth-text);
}

.risk-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.risk-reason {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--mauth-text-mid);
}

/* 轨道：与输入框同一套半径与描边，视觉上属于同一个控件语言 */
.risk-track {
  position: relative;
  height: 44px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
  overflow: hidden;
  /* 否则手机上横滑会被当成页面滚动，滑块永远拿不到 pointermove */
  touch-action: none;
  user-select: none;
}

.risk-track.is-done {
  border-color: color-mix(in srgb, var(--mauth-accent) 55%, var(--mauth-border-strong));
}

.risk-track__fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: color-mix(in srgb, var(--mauth-primary) 12%, transparent);
  transition: background 0.16s ease;
}

.risk-track.is-done .risk-track__fill {
  background: color-mix(in srgb, var(--mauth-accent) 16%, transparent);
}

.risk-track__hint {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 12px;
  color: var(--mauth-text-faint);
  transition: opacity 0.16s ease;
  pointer-events: none;
}

.risk-track__hint svg {
  width: 13px;
  height: 13px;
}

.risk-track.is-done .risk-track__hint {
  color: color-mix(in srgb, var(--mauth-accent) 82%, var(--mauth-text));
  font-weight: 600;
}

.risk-thumb {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 100%;
  padding: 0;
  border: none;
  border-right: 1px solid var(--mauth-border);
  border-radius: 0;
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  cursor: grab;
  touch-action: none;
  transition:
    background 0.16s ease,
    color 0.16s ease;
}

.risk-thumb svg {
  width: 16px;
  height: 16px;
}

.risk-thumb:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--mauth-primary) 22%, transparent);
}

.risk-track.is-busy .risk-thumb {
  cursor: progress;
  color: var(--mauth-primary);
}

.risk-track.is-done .risk-thumb {
  background: var(--mauth-accent);
  border-right-color: transparent;
  /* 这里是 accent（绿）底，不是主色底；两者都要求白前景，所以直接沿用
     `--mauth-primary-fg`（值为 #fff），不新增令牌也不写死色值 ——
     深色配色下它同样是白，图标对比度 3:1 够。 */
  color: var(--mauth-primary-fg);
  cursor: default;
}

.risk-error {
  margin: 0;
  font-size: 12px;
  color: color-mix(in srgb, var(--mauth-danger) 82%, var(--mauth-text));
}

.risk-hint {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--mauth-text-faint);
}

.risk-foot {
  display: flex;
  justify-content: flex-end;
  margin-top: 14px;
}

.risk-btn {
  padding: 6px 14px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-sm);
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  transition:
    color 0.16s ease,
    background 0.16s ease;
}

.risk-btn:hover:not(:disabled) {
  color: var(--mauth-text);
  background: color-mix(in srgb, var(--mauth-text) 6%, transparent);
}

.risk-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.risk-spin {
  animation: risk-spin 0.9s linear infinite;
}

@keyframes risk-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes risk-fade {
  from {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .risk-spin,
  .risk-mask {
    animation: none;
  }
}

/* 窄屏：卡片贴边、去掉大圆角，和本应用其它浮层的手机端处理一致 */
@media (max-width: 820px) {
  .risk-mask {
    align-items: flex-end;
    padding: 0;
  }

  .risk-card {
    max-width: none;
    padding: 16px 16px calc(16px + env(safe-area-inset-bottom));
    border-bottom: none;
    border-radius: var(--mauth-radius) var(--mauth-radius) 0 0;
  }
}
</style>

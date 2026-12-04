<!--
  全局确认框宿主（挂在 App 根，全局唯一）

  复用 `.modal-mask` / `.modal` 这套既有样式，保证与业务弹窗长得一样 —— 用户不该
  因为"这是系统确认框"就看到另一种视觉。

  @author yijiu2025
  @since 2026-11-15
-->
<template>
  <Teleport to="body">
    <Transition name="confirm">
      <div v-if="confirm.pending" class="modal-mask confirm-mask" @mousedown="mask.mousedown" @click="mask.click">
        <div
          ref="panel"
          class="modal modal--xs"
          role="alertdialog"
          aria-labelledby="confirm-title"
          aria-describedby="confirm-message"
          @keydown.esc.stop.prevent="confirm.settle(false)"
        >
          <header class="modal__head">
            <h3 id="confirm-title" class="modal__title">{{ confirm.pending.title }}</h3>
          </header>

          <div class="modal__body">
            <p id="confirm-message" class="confirm__text">{{ confirm.pending.message }}</p>

            <!-- 手打确认：逐字输入期望值后确认键才可用（防不可逆操作被连按误触） -->
            <div v-if="confirm.pending.requireText" class="confirm__require">
              <label class="confirm__require-label" for="confirm-require-input">
                {{ confirm.pending.requireTextHint || t('请输入以下内容以确认') }}
              </label>
              <code id="confirm-require-expected" class="confirm__require-code">{{ confirm.pending.requireText }}</code>
              <input
                id="confirm-require-input"
                ref="requireInput"
                v-model="typed"
                class="input confirm__require-input"
                type="text"
                autocomplete="off"
                spellcheck="false"
                :aria-describedby="'confirm-require-expected'"
                :aria-invalid="typed && !typedMatch ? 'true' : undefined"
                @keydown.enter="typedMatch && confirm.settle(true)"
              />
            </div>
          </div>

          <footer class="modal__foot">
            <button type="button" class="btn" @click="confirm.settle(false)">{{ t('取消') }}</button>
            <button
              ref="okButton"
              type="button"
              :class="['btn', confirm.pending.danger ? 'btn--danger' : 'btn--primary']"
              :disabled="!!confirm.pending.requireText && !typedMatch"
              @click="confirm.settle(true)"
            >
              {{ confirm.pending.confirmText ?? t('确定') }}
            </button>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, ref, watch, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useConfirmStore } from '@/stores/confirm';
import { createFocusTrap } from '@/composables/useFocusTrap';
import { useMaskDismiss } from '@/composables/useMaskDismiss';

const { t } = useI18n();

const confirm = useConfirmStore();
/* 遮罩关闭要防"按住内部拖到弹窗外"误关：mousedown 起点必须在遮罩上才算点空白 */
const mask = useMaskDismiss(() => confirm.settle(false));

/** 弹窗根元素（焦点陷阱的容器） */
const panel = ref<HTMLElement | null>(null);

/** 确认按钮（默认聚焦它：Enter 直接确认，比"先 Tab 一下"顺手） */
const okButton = ref<HTMLButtonElement | null>(null);
/** 手打确认输入框 */
const requireInput = ref<HTMLInputElement | null>(null);
/** 用户输入的手打确认值（每次弹窗重置） */
const typed = ref('');
/** 输入是否与期望值逐字一致（trim 宽松：appId 前后误带空格不算手滑） */
const typedMatch = computed(() => {
  const expected = confirm.pending?.requireText;
  return !!expected && typed.value.trim() === expected;
});

/** 每个宿主实例一条陷阱（模块级栈负责多层嵌套） */
const trap = createFocusTrap();

watch(
  () => confirm.pending,
  async pending => {
    if (!pending) {
      trap.deactivate();
      return;
    }
    typed.value = '';
    await nextTick();
    trap.activate(panel.value);
    /*
     * 默认焦点：
     *   · 需要手打 → 聚焦输入框（输入是主任务，且天然避免"Enter 连按直接确认"）；
     *   · 普通操作 → 聚焦"确认"（Enter 一步到位）；
     *   · **危险操作 → 留在"取消"**（陷阱激活时默认聚焦第一个可聚焦元素）；
     *     删除类操作不该让手快的用户连按两下 Enter 就删掉数据。
     */
    if (pending.requireText) requireInput.value?.focus({ preventScroll: true });
    else if (!pending.danger) okButton.value?.focus({ preventScroll: true });
  }
);
</script>

<style scoped>
/*
 * 确认框必须浮在任何业务弹窗之上：审批详情弹窗 z-index 80、UserPicker 1200 等。
 * 全局 .modal-mask 只有 60，会被这些弹窗盖住——「通过并放行」的二次确认就看不见了。
 * 仍低于站内强制弹窗通知（NoticePopupModal 9000），系统级通知保持最高优先。
 */
.confirm-mask { z-index: 2000; }

.confirm__text {
  margin: 0;
  color: var(--mauth-text-mid);
  font-size: 13px;
  line-height: 1.65;
  /* 后果说明可能分多行（如撤回要区分站内与外部渠道），保留调用方写的换行 */
  white-space: pre-line;
}

/* ── 手打确认 ─────────────────────────────────────────────────
 * 期望值单独一行可复制（code 块），输入框在下方。整块用极浅危险底提示"这是高危动作"，
 * 但只在 requireText 出现时渲染，普通确认框不受影响。
 */
.confirm__require {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 4px;
  padding: 12px;
  border: 1px solid color-mix(in srgb, var(--mauth-danger) 26%, transparent);
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-danger) 5%, transparent);
}

.confirm__require-label {
  font-size: 12px;
  color: var(--mauth-text-soft);
}

.confirm__require-code {
  display: block;
  padding: 6px 9px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  color: var(--mauth-text);
  font-size: 13px;
  user-select: all;
}

.confirm__require-input {
  width: 100%;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
}

.confirm-enter-active,
.confirm-leave-active {
  transition: opacity 0.18s ease;
}

.confirm-enter-active .modal,
.confirm-leave-active .modal {
  transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1);
}

.confirm-enter-from,
.confirm-leave-to {
  opacity: 0;
}

.confirm-enter-from .modal,
.confirm-leave-to .modal {
  transform: translateY(6px) scale(0.98);
}

@media (prefers-reduced-motion: reduce) {
  .confirm-enter-active,
  .confirm-leave-active,
  .confirm-enter-active .modal,
  .confirm-leave-active .modal {
    transition: none;
  }
}
</style>

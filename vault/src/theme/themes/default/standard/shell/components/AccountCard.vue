<script setup lang="ts">
/**
 * 应用外壳 · 账号卡（头像 + 等级角标 + 昵称行）
 *
 * 从 `standard/shell/index.vue` 拆出：只渲染 `ctx` 的身份结论，
 * 点击开合由父级 `ProfilePopover` 控制（本组件是纯展示按钮）。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { ref, watch } from 'vue';
import type { ShellViewContext } from '@/theme/views/shell';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = defineProps<{
  ctx: ShellViewContext;
  /** 浮层是否展开（决定按钮高亮与 aria-expanded） */
  open: boolean;
}>();

const emit = defineEmits<{
  /** 点击账号卡：父级切换浮层开合 */
  (e: 'toggle'): void;
}>();

/* ── 2. 头像裂图回落 ─────────────────────────────────────────────────── */

/** 头像加载失败过（换头像后地址变化即重置） */
const avatarBroken = ref(false);

/**
 * 头像地址一变就清掉「裂图」标记
 *
 * 不清的话它就是一次性死开关：旧地址 404 过一次，之后换头像也继续显示首字 ——
 * 而「旧地址 404」最常见的场景恰恰就是换头像（上传会删旧图）。
 */
watch(
  () => props.ctx.avatar,
  () => {
    avatarBroken.value = false;
  }
);
</script>

<template>
  <button
    class="who"
    :class="{ 'who--on': open }"
    type="button"
    :title="`${ctx.displayName} · ${ctx.ownerLabel}`"
    aria-haspopup="dialog"
    :aria-expanded="open"
    @click="emit('toggle')"
  >
    <span class="who__avatar" aria-hidden="true">
      <img v-if="ctx.avatar && !avatarBroken" :src="ctx.avatar" alt="" @error="avatarBroken = true" />
      <template v-else>{{ ctx.initial }}</template>
      <!-- 等级角标：叠在头像右下角，配色由后端 memberLevel.tone 驱动（warn/creator/secondary/neutral） -->
      <span v-if="ctx.memberLevelName" class="who__rank" :data-lv="ctx.memberLevelLv" :data-tone="ctx.memberBadgeTone">
        <svg viewBox="0 0 24 24" width="10" height="10" aria-hidden="true">
          <path
            d="m12 2 2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2z"
            fill="currentColor"
          />
        </svg>
      </span>
    </span>
    <span v-if="ctx.memberLevelName" class="who__text">
      <span class="who__name">{{ ctx.displayName }}</span>
      <span class="who__row">
        <span class="who__level" :data-lv="ctx.memberLevelLv" :data-tone="ctx.memberBadgeTone">
          <svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true">
            <path
              d="m12 2 2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2z"
              fill="currentColor"
            />
          </svg>
          {{ ctx.memberLevelName }}
        </span>
      </span>
    </span>
  </button>
</template>

<style scoped src="./AccountCard.css"></style>

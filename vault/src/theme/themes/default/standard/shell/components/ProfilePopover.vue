<script setup lang="ts">
/**
 * 应用外壳 · 个人信息浮层（头像 / 徽章 / 快捷入口 / 明暗分段 / 退出登录）
 *
 * 从 `standard/shell/index.vue` 拆出：浮层是账号卡下方的展开面板，内嵌在
 * `.who-wrap` 内（祖先无 overflow:hidden，sticky 不裁剪，不需要 Teleport）。
 * 开合、点外部关闭、Esc 由父级统一管理，本组件只渲染并向上抛动作。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { ref, watch } from 'vue';
import type { ShellViewContext } from '@/theme/views/shell';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = defineProps<{ ctx: ShellViewContext }>();

const emit = defineEmits<{
  /** 打开设置弹窗 */
  (e: 'settings'): void;
  /** 去个人中心（tab=devices 时把设备卡提到第一块） */
  (e: 'me', tab?: 'devices'): void;
  /** 退出登录 */
  (e: 'logout'): void;
}>();

/** 头像加载失败过（换头像后地址变化即重置，避免一次性死开关） */
const avatarBroken = ref(false);

watch(
  () => props.ctx.avatar,
  () => {
    avatarBroken.value = false;
  }
);
</script>

<template>
  <div class="profile-pop" role="dialog" aria-label="个人信息">
    <div class="profile-pop__head">
      <span class="profile-pop__avatar">
        <img v-if="ctx.avatar && !avatarBroken" :src="ctx.avatar" alt="" @error="avatarBroken = true" />
        <template v-else>{{ ctx.initial }}</template>
      </span>
      <div class="profile-pop__id">
        <strong class="profile-pop__name">{{ ctx.displayName }}</strong>
        <span v-if="ctx.accountName && ctx.accountName !== ctx.displayName" class="profile-pop__account"
          >@{{ ctx.accountName }}</span
        >
      </div>
    </div>

    <!-- 等级徽章：来自后端 entitlement.memberLevel（vault 自有 lv 1/2/3），快照未到落「普通会员」。
         创作者是附加身份（data-tone=creator），与等级徽章并列，不覆盖等级。 -->
    <div v-if="ctx.memberLevelName || ctx.isCreator" class="profile-pop__badges">
      <span
        v-if="ctx.memberLevelName"
        class="profile-pop__level"
        :data-lv="ctx.memberLevelLv"
        :data-tone="ctx.memberBadgeTone"
      >
        <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
          <path
            d="m12 2 2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2z"
            fill="currentColor"
          />
        </svg>
        {{ ctx.memberLevelName }}
      </span>
      <span v-if="ctx.isCreator" class="profile-pop__level" data-tone="creator">
        <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
          <path d="M12 3l1.9 4.1L18.5 8l-3.4 3.1.9 4.4L12 13.6 8 15.5l.9-4.4L5.5 8l4.6-.9L12 3z" fill="currentColor" />
        </svg>
        创作者
      </span>
    </div>

    <dl class="profile-pop__meta">
      <div v-if="ctx.email">
        <dt>邮箱</dt>
        <dd>{{ ctx.email }}</dd>
      </div>
      <div>
        <dt>库归属</dt>
        <dd>{{ ctx.ownerLabel }}</dd>
      </div>
    </dl>

    <div class="profile-pop__links">
      <button class="profile-pop__link" type="button" @click="emit('settings')">
        <span>设置</span>
        <span class="profile-pop__chev" aria-hidden="true">›</span>
      </button>
      <button class="profile-pop__link" type="button" @click="emit('me')">
        <span>个人中心</span>
        <span class="profile-pop__chev" aria-hidden="true">›</span>
      </button>
      <button class="profile-pop__link" type="button" @click="emit('me', 'devices')">
        <span>登录设备</span>
        <span class="profile-pop__chev" aria-hidden="true">›</span>
      </button>
    </div>

    <!-- 明暗切换：属于「我的偏好」，不属于「我在哪一页」 -->
    <div class="profile-pop__mode">
      <span class="profile-pop__mode-label">外观</span>
      <div class="seg" role="group" aria-label="明暗模式">
        <button
          v-for="item in ctx.modes"
          :key="item.value"
          class="seg__item"
          :class="{ 'seg__item--on': ctx.mode === item.value }"
          type="button"
          @click="ctx.setMode(item.value)"
        >
          {{ item.label }}
        </button>
      </div>
    </div>

    <!-- 离开动作：单独一行、单独分隔线，hover 才上 danger 底色 -->
    <button class="profile-pop__out" type="button" :disabled="ctx.loggingOut" @click="emit('logout')">
      {{ ctx.loggingOut ? '正在退出…' : '退出登录' }}
    </button>
  </div>
</template>

<style scoped src="./ProfilePopover.css"></style>

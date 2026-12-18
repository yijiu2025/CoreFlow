<script setup lang="ts">
/**
 * 设置弹窗 · 个人资料面板（头像 / 昵称 / 账号 ID / 邮箱）
 *
 * 从 `standard/shell/index.vue` 拆出：数据与保存动作全部来自宿主的
 * `ctx.account`，本组件只管展示与把用户操作转成回调。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { ref, watch } from 'vue';
import type { ShellAccountPanel } from '@/theme/views/shell';

/* ── 1. Props ────────────────────────────────────────────────────────── */

const props = defineProps<{ account: ShellAccountPanel }>();

/** 头像裂图回落首字 */
const avatarBroken = ref(false);
/** 头像上传的隐藏 file input */
const avatarInput = ref<HTMLInputElement | null>(null);

/**
 * 头像地址一变就清掉「裂图」标记（换头像后 URL 带版本戳，新图要重新加载）
 */
watch(
  () => props.account.avatarUrl,
  () => {
    avatarBroken.value = false;
  }
);

/** 头像角标 + → 触发文件选择 */
function triggerAvatarPick(): void {
  avatarInput.value?.click();
}

/**
 * 选中头像文件 → 交回宿主上传（清空 value 允许重复选同一文件）
 *
 * @param event input 的 change 事件
 * @returns 无
 */
function onAvatarChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) void props.account.pickAvatar(file);
  input.value = '';
}

/**
 * 昵称输入 → 交回宿主改草稿
 *
 * @param event input 的 input 事件
 * @returns 无
 */
function onNameInput(event: Event): void {
  props.account.setName((event.target as HTMLInputElement).value);
}
</script>

<template>
  <div class="detail__body">
    <p class="detail__intro">头像与昵称仅在藏宝阁内生效，不影响同一账号下的其它应用。</p>
    <div class="detail__avatar-wrap">
      <span class="detail__avatar">
        <img v-if="account.avatarUrl && !avatarBroken" :src="account.avatarUrl" alt="" @error="avatarBroken = true" />
        <template v-else>{{ account.avatarInitial }}</template>
      </span>
      <button class="detail__avatar-add" type="button" aria-label="更换头像" @click="triggerAvatarPick">+</button>
      <input ref="avatarInput" class="detail__file" type="file" accept="image/*" @change="onAvatarChange" />
    </div>
    <label class="detail__field">
      <span class="detail__label">昵称 <em>*</em></span>
      <input
        class="detail__input"
        type="text"
        :value="account.name"
        :disabled="account.busy || account.profileLoading"
        placeholder="输入昵称"
        @input="onNameInput"
      />
    </label>
    <label class="detail__field">
      <span class="detail__label">账号 ID</span>
      <input class="detail__input detail__input--ro" type="text" :value="account.uid || '—'" readonly />
    </label>
    <p v-if="account.email" class="detail__field">
      <span class="detail__label">邮箱</span>
      <span class="detail__ro-text">{{ account.email }}</span>
    </p>
    <p v-if="account.error" class="detail__msg detail__msg--err">{{ account.error }}</p>
    <p v-else-if="account.notice" class="detail__msg detail__msg--ok">{{ account.notice }}</p>
    <button
      class="detail__primary"
      type="button"
      :disabled="!account.dirty || account.busy || account.profileLoading"
      @click="account.saveProfile()"
    >
      {{ account.busy ? '保存中…' : '完成' }}
    </button>
  </div>
</template>

<style scoped src="./DetailPanels.css"></style>

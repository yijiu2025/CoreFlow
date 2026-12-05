<script setup lang="ts">
/**
 * 个人设置类页面的统一外壳（标题 / 副标题 / 右上操作 / 内容）
 *
 * 为什么要有这个组件：四个个人页原先各写一套页头 —— 有的 `h1`、有的 `h2`、
 * 有的没有副标题，有的还自己又套了一层 `.page`（控制台版式已经把内容放进
 * `<main class="page">`，再套一层就整页多缩进 24px，标题错位一眼可见）。
 * 结构收在一处之后，间距与标题层级才不会各自漂移。
 *
 * 🔴 根元素**不要**加 `.page`：外层已提供内边距。
 *
 * === 宽度：一律通栏，不再收窄 ===
 * 「外观与主题」曾用 `max-width: 820px` 收窄（理由是一行一个控件的表单铺满 1400px
 * 不好读）。实际效果是：四个设置页里三个通栏、一个窄一半，右边空出一大片灰底；
 * 且侧栏在左、内容左对齐时，收窄又不居中 = 看起来像"没铺满"而不是"刻意留白"。
 * 真正撑不住通栏的是**内部栅格**（色卡/图块），那要在栅格上下限里解决
 * （见 `views/settings/Theme.vue` 的 `.tiles`），而不是把整页砍窄。
 *
 * 主题包里的「个人资料」版式不走这个组件（版式归主题），但它必须渲染同样的
 * `.page__head` / `.page__title` / `.page__sub` 三个类，视觉才对得上。
 *
 * 🔴 视觉收敛（2026-12-05）：删掉手机端页头的「SETTINGS 发光科技卡」——顶栏
 *   已显示页面名，卡片里的 kicker + 一句副标题既不新增信息又占一整块高度，和用户
 *   参考图里 iOS 设置「顶栏标题 → 直接分组卡片」的节奏不符。手机端仅在有 actions
 *   插槽时渲染一条极简操作行；标题/副标题只在桌面端显示。
 *
 *   · 用 `useRenderDevice()` 的条件 class 而不是 `@media` 断点：样式守卫禁裸断点。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { useRenderDevice } from '@/views/device/useRenderDevice';

defineProps<{
  /** 页面标题（与路由 `meta.title` 保持一致，面包屑与浏览器标签也读那一份） */
  title: string;
  /** 一句说明「这一页能做什么」；不写就只显示标题 */
  sub?: string;
}>();

const device = useRenderDevice();
</script>

<template>
  <div class="personal" :class="{ 'personal--mobile': device === 'mobile' }">
    <header v-if="device !== 'mobile' || $slots.actions" class="page__head">
      <div class="personal__heading">
        <h1 v-if="device !== 'mobile'" class="page__title">{{ title }}</h1>
        <p v-if="sub && device !== 'mobile'" class="page__sub">{{ sub }}</p>
      </div>
      <!-- 页面级操作（刷新 / 新建…）靠右；面板内的操作仍放在面板标题行 -->
      <div v-if="$slots.actions" class="personal__actions">
        <slot name="actions" />
      </div>
    </header>
    <slot />
  </div>
</template>

<style scoped>
/*
 * 页头与内容之间、内容块之间用**同一个 gap**。
 *
 * 页头是全局 `.page__head`（自带 `margin-bottom: 18px`），若这里再叠 gap 就是
 * 18 + 16 两段间距；所以在本容器内把页头的外边距归零，间距只由 gap 出。
 */
.personal {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.personal > .page__head {
  margin-bottom: 0;
}

.personal__heading {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.personal__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

/* ── 手机端：不渲染重复页头；有 actions 时只留一条极简操作行 ────────── */
.personal--mobile > .page__head {
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  box-shadow: none;
  justify-content: flex-end;
}

.personal--mobile .personal__actions {
  margin-left: 0;
}

/* ── iOS 行式入口：供各设置页 slot 复用（图标 + 标题/副标题 + 箭头）─── */
.personal :deep(.ios-row) {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 52px;
  padding: 10px 14px;
  border: 0;
  background: none;
  color: var(--mauth-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.personal :deep(.ios-row + .ios-row) {
  border-top: 1px solid var(--mauth-border);
}

.personal :deep(.ios-row__ico) {
  display: grid;
  place-items: center;
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: var(--gl-r-sm, 10px);
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
}

.personal :deep(.ios-row__text) {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.personal :deep(.ios-row__text b) {
  font-size: 13.5px;
  font-weight: 550;
}

.personal :deep(.ios-row__text small) {
  overflow: hidden;
  color: var(--mauth-text-soft);
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.personal :deep(.ios-row__chev) {
  flex: none;
  color: var(--mauth-text-faint);
}

.personal :deep(.ios-note) {
  margin: 0;
  padding: 10px 14px 14px;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  line-height: 1.6;
}
</style>

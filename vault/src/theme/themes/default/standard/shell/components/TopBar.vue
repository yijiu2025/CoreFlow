<script setup lang="ts">
/**
 * 应用外壳 · 顶栏（品牌 + 平级导航 + 主操作 + 账号卡插槽）
 *
 * 从 `standard/shell/index.vue` 拆出：只渲染 `ctx` 的导航与主操作，
 * 账号卡与浮层由插槽挂进来（它们有自己的开关状态）。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { ShellViewContext } from '@/theme/views/shell';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

defineProps<{ ctx: ShellViewContext }>();
</script>

<template>
  <header class="shell__bar">
    <button class="brand" type="button" @click="ctx.navigate('/')">
      <!-- 品牌图标：与 public/favicon.svg 同源的百宝箱，改图标时两处同步 -->
      <span class="brand__mark" aria-hidden="true">
        <svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
          <rect width="64" height="64" rx="14" fill="#4f46e5" />
          <path d="M13 28h38v20a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4V28z" fill="#e0e7ff" />
          <path d="M13 28v-5a19 19 0 0 1 38 0v5H13z" fill="#c7d2fe" />
          <path d="M13 27h38" stroke="#312e81" stroke-width="4" stroke-linecap="round" />
          <path d="M25 28v24M39 28v24" stroke="#818cf8" stroke-width="5" />
          <rect x="28" y="30" width="8" height="12" rx="2" fill="#fbbf24" stroke="#312e81" stroke-width="2" />
          <circle cx="32" cy="35" r="1.8" fill="#312e81" />
        </svg>
      </span>
      <span class="brand__text">
        <strong>藏宝阁</strong>
        <small>AI 读得懂的资源库</small>
      </span>
    </button>

    <!-- 四个平级入口：靠字色区分当前项，实心块只留给下面的主操作 -->
    <nav class="nav" aria-label="主导航">
      <button
        v-for="item in ctx.nav"
        :key="item.name"
        class="nav__link"
        :class="{ 'nav__link--on': ctx.activeName === item.name }"
        type="button"
        @click="ctx.navigate(item.to)"
      >
        {{ item.label }}
      </button>
    </nav>

    <div class="shell__side">
      <!-- 顶栏唯一的主操作：无建条目权限（只读会员）不显示 -->
      <button v-if="ctx.hasPermission('vault:item:write')" class="cta" type="button" @click="ctx.goCreate">
        <span class="cta__plus" aria-hidden="true">+</span>
        新建入库
      </button>

      <!-- 账号卡与个人信息浮层 -->
      <slot name="account" />
    </div>
  </header>
</template>

<style scoped src="./TopBar.css"></style>

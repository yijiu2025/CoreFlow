<script setup lang="ts">
/**
 * 设置弹窗 · 登录设备管理面板
 *
 * 从 `standard/shell/index.vue` 拆出：列出已登录设备并支持单台下线 /
 * 下线其它全部；加载与下线动作全部来自宿主的 `ctx.account`。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { ShellAccountPanel } from '@/theme/views/shell';

/* ── 1. Props ────────────────────────────────────────────────────────── */

defineProps<{ account: ShellAccountPanel }>();
</script>

<template>
  <div class="detail__body">
    <p class="detail__intro">以下是近期已登录藏宝阁的设备。若非本人操作，请及时退出该设备以保证账号安全。</p>
    <div v-if="account.devicesLoading" class="detail__loading">加载中…</div>
    <div v-else-if="account.devices.length" class="detail__devices">
      <div v-for="row in account.devices" :key="row.id" class="detail__device">
        <span class="detail__device-icon">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              d="M4 6h16v12H4zM2 9h20M9 20h6"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
        <span class="detail__device-info">
          <strong>
            {{ row.maskedId }}
            <em v-if="row.isCurrent" class="detail__device-cur">当前使用</em>
          </strong>
          <small>{{ row.ip ? row.ip + ' · ' : '' }}最近活跃 {{ row.lastActive }}</small>
        </span>
        <button
          v-if="!row.isCurrent"
          class="detail__device-kick"
          type="button"
          :disabled="account.busy"
          @click="account.kickDevice(row.id)"
        >
          下线
        </button>
      </div>
    </div>
    <div v-else class="detail__loading">暂无登录设备</div>
    <p v-if="account.error" class="detail__msg detail__msg--err">{{ account.error }}</p>
    <p v-else-if="account.notice" class="detail__msg detail__msg--ok">{{ account.notice }}</p>
    <button
      v-if="account.devices.length > 1"
      class="detail__secondary"
      type="button"
      :disabled="account.busy"
      @click="account.kickOthers()"
    >
      下线其它全部设备
    </button>
  </div>
</template>

<style scoped src="./DetailPanels.css"></style>

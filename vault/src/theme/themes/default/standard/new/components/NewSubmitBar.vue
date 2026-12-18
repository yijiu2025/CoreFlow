<script setup lang="ts">
/**
 * 新建入库 · 统一提交条（阶段 + 总进度 + 提交 / 重试 / 打开条目）
 *
 * 贴在页面底部（窄屏贴底并带安全区）；所有按钮状态与动作直接读 `ctx`：
 * 已建好条目（`publicId`）后才出现「打开条目 / 再建一条 / 重试失败项」。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { CreateViewContext } from '@/theme/views/new';

defineProps<{ ctx: CreateViewContext }>();
</script>

<template>
  <footer class="panel make__bar">
    <div class="make__bar-left">
      <span class="make__phase">{{ ctx.phase.value }}</span>
      <div class="bar make__bar-track">
        <div class="bar__fill" :style="{ width: `${ctx.overallPercent.value}%` }"></div>
      </div>
      <span class="faint">{{ ctx.overallPercent.value }}%</span>
    </div>

    <!-- 同排一律全尺寸（不再夹 btn--sm）：高 28 / 40 混用会让「开始上传」显大一圈、
         其余小半圈，主次勉强对但像两套系统拼在一起。层级只靠 primary / ghost 表达。 -->
    <div class="make__bar-right">
      <button v-if="ctx.publicId.value" class="btn btn--ghost" type="button" @click="ctx.resetForm()">再建一条</button>
      <button
        v-if="ctx.publicId.value"
        class="btn"
        type="button"
        :disabled="!ctx.busy.value"
        @click="ctx.retryFailed()"
      >
        重试失败项
      </button>
      <button v-if="ctx.publicId.value" class="btn" type="button" @click="ctx.openItem()">打开条目</button>
      <button class="btn btn--primary" type="button" :disabled="!ctx.canSubmit.value" @click="ctx.submit()">
        {{ ctx.busy.value ? '处理中…' : ctx.publicId.value ? '再次上传' : '开始上传' }}
      </button>
    </div>
  </footer>
</template>

<style scoped src="../styles/footer.css"></style>

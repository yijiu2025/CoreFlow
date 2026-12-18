<script setup lang="ts">
/**
 * 藏宝阁 · 人机挑战页
 *
 * 与后台、防火墙共用 `challenge-client`（PoW 求解、issue/verify、状态机、卡片 UI），
 * 本文件只做三件宿主该做的事：
 *
 *   1. **API 根**：挑战接口在 `/api/firewall/v1/challenge/*`。这里用裸 fetch（库内部
 *      实现），**不走** `api/http.ts` —— 那套实例带 428 跳转拦截器，会把挑战请求
 *      再次弹回本页，形成死循环。
 *   2. **`?return=` 校验**：只放行站内相对路径（`resolveReturnPath`），防开放重定向。
 *   3. **主题值**：本页不挂主题状态机，`--mauth-*` 在这里不存在，所以把卡片消费的
 *      变量按藏宝阁浅/深两套配色写死（来源：
 *      `src/theme/themes/default/standard/library/colors/{white,black}/index.ts`）。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { ChallengeCard, resolveReturnPath, useChallenge } from 'challenge-client';

/** dev 走 vite 代理（`/api/firewall` 已代理到后端），生产同源 */
const API_ROOT = import.meta.env.DEV ? '' : import.meta.env.VITE_API_URL || '';

const params = new URLSearchParams(window.location.search);
const returnPath = resolveReturnPath(params.get('return'), '/');

const {
  phase,
  progress,
  reason,
  retries,
  maxAutoRetry,
  difficulty,
  passTtlSec,
  provider,
  siteKey,
  retry,
  submitToken
} = useChallenge({
  baseURL: API_ROOT,
  onSuccess: () => {
    window.location.replace(returnPath);
  }
});
</script>

<template>
  <main class="challenge-page">
    <ChallengeCard
      :phase="phase"
      :progress="progress"
      :reason="reason"
      :retries="retries"
      :max-retries="maxAutoRetry"
      :difficulty="difficulty"
      :pass-ttl-sec="passTtlSec"
      :provider="provider"
      :site-key="siteKey"
      :return-path="returnPath"
      product-name="藏宝阁"
      trigger-label="访问触发边界防护策略"
      @retry="retry"
      @submit-token="submitToken"
    />
  </main>
</template>

<style>
/*
 * 本页没有主题注入，卡片消费的变量在这里给具体值（数值来自藏宝阁 white/black 配色表）。
 */
.challenge-page {
  --text: #101418;
  --muted: #596368;
  --primary: #6366f1;
  --modal-bg: #ffffff;
  --modal-border: rgba(46, 58, 62, 0.09);
  --border-radius-lg: 16px;

  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background:
    radial-gradient(900px 460px at 12% -10%, rgba(99, 102, 241, 0.1), transparent 60%),
    radial-gradient(700px 400px at 92% 108%, rgba(88, 160, 33, 0.12), transparent 62%), #f6f8f7;
  color: var(--text);
  font-family:
    system-ui,
    -apple-system,
    'Segoe UI',
    'PingFang SC',
    'Microsoft YaHei',
    sans-serif;
}

@media (prefers-color-scheme: dark) {
  .challenge-page {
    --text: #eef2f1;
    --muted: #a8b3b1;
    --primary: #818cf8;
    --modal-bg: #161a1d;
    --modal-border: rgba(255, 255, 255, 0.1);

    background:
      radial-gradient(900px 460px at 12% -10%, rgba(129, 140, 248, 0.12), transparent 60%),
      radial-gradient(700px 400px at 92% 108%, rgba(143, 212, 90, 0.1), transparent 62%), #0f1214;
  }
}

body {
  margin: 0;
}
</style>

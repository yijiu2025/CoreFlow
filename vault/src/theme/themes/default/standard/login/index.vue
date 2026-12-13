<script setup lang="ts">
/**
 * 登录页 · 版式（桌面端 · 珍珠玻璃）
 *
 * 纯展示：只读 `ctx`、只调 `ctx.reload()` / `ctx.onIframeLoad()`，不碰路由、不发请求。
 *
 * 版面是**左右承台**而不是单列居中：
 *   · 左栏放叙事（这是什么库、凭什么值得把东西放进来），右栏放 SSO 卡片；
 *   · 宽屏下 `justify-content: center` + 上限宽度，不把内容拉成一条横线；
 *   · ≤1080px 收成单列居中，与后台登录页的观感一致（同一套产品语言）。
 *
 * [!] 卡片高度固定 484px：iframe 里是 oauth21 的 `/mini-login`，它的表单高度
 *    是按这个尺寸设计的。用 `height: auto` 会让 iframe 塌成 150px 的默认高度。
 *
 * [!] 图标一律**内联 SVG**：藏宝阁的依赖里没有图标库（`package.json` 只有
 *    axios / pinia / vue / vue-router / skinsuite / deviceid / logkit），为四个
 *    图标引一个包进来，等于给一个 190KB 的产物加一份用不完的图标表。
 *
 * [!] 不用 `--mauth-primary-soft` 之类的"柔和色"token：藏宝阁的配色表里没有它们
 *    （见 `colors/white/index.ts` 的说明，只对齐已有 token）。需要柔光就用
 *    `color-mix` 从主色派生，换配色时跟着变。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import type { LoginViewProps } from '@/theme/views/login';

defineProps<LoginViewProps>();

/** 左栏三条卖点（纯文案，不参与任何判断） */
const POINTS = [
  { title: '闭集品类', text: '9 类资源固定枚举，AI 不必猜你把它归到了哪一类。' },
  { title: '角色化文件', text: '封面 / 正文 / 预览各就各位，取图不用再翻目录。' },
  { title: '元数据检索', text: '标题、介绍、标签一起搜，人和模型拿到同一份结果。' }
] as const;
</script>

<template>
  <div class="lg">
    <!-- 背景：两团柔光 + 极淡网格（网格靠 mask 在中心淡出，不与卡片抢） -->
    <div class="lg__aura" aria-hidden="true"></div>
    <div class="lg__grid" aria-hidden="true"></div>

    <header class="lg__top">
      <span class="lg__brand">
        <span class="lg__mark" aria-hidden="true">藏</span>
        <span class="lg__wordmark">
          <strong>藏宝阁</strong>
          <small>AI 读得懂的资源库</small>
        </span>
      </span>
      <span class="lg__env" :class="{ 'is-dev': ctx.isDev }">
        <span class="lg__env-dot" aria-hidden="true"></span>
        {{ ctx.isDev ? '开发环境' : '生产环境' }}
      </span>
    </header>

    <main class="lg__main">
      <section class="lg__intro">
        <p class="lg__eyebrow">SSO · UNIFIED SIGN-IN</p>
        <h1 class="lg__title">登录你的藏宝阁</h1>
        <p class="lg__sub">
          一个平台账号进入全部应用。藏宝阁只保存自己的会话 Cookie，不接触任何密码；你的库只有你自己看得见。
        </p>

        <ul class="lg__points">
          <li v-for="point in POINTS" :key="point.title" class="lg__point">
            <span class="lg__point-dot" aria-hidden="true"></span>
            <span class="lg__point-body">
              <strong>{{ point.title }}</strong>
              <em>{{ point.text }}</em>
            </span>
          </li>
        </ul>
      </section>

      <section class="lg__stage">
        <div class="lg__card">
          <iframe
            :ref="ctx.bindIframe"
            :src="ctx.loginUrl"
            class="lg__iframe"
            title="统一身份认证"
            allow="payment"
            @load="ctx.onIframeLoad"
          ></iframe>

          <!-- 加载态：骨架条而不是纯转圈 —— "正在加载"要有形状，否则看着像卡死 -->
          <div v-if="ctx.loading || ctx.busy" class="lg__mask">
            <div class="lg__skeleton" aria-hidden="true">
              <span class="lg__bone lg__bone--mark"></span>
              <span class="lg__bone lg__bone--title"></span>
              <span class="lg__bone lg__bone--line"></span>
              <span class="lg__bone lg__bone--input"></span>
              <span class="lg__bone lg__bone--input"></span>
              <span class="lg__bone lg__bone--btn"></span>
            </div>
            <p class="lg__mask-text">
              <span class="lg__spin" aria-hidden="true"></span>
              {{ ctx.busy ? '正在建立会话…' : '正在加载安全登录…' }}
            </p>
          </div>
        </div>

        <!-- 失败提示：403（无权限）与其它故障分开说，动作也不同 -->
        <div v-if="ctx.errorMessage" class="lg__alert" :class="{ 'is-denied': ctx.denied }" role="alert">
          <svg
            v-if="ctx.denied"
            class="lg__alert-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M12 3.2 19 6v5.4c0 4.3-2.9 7.6-7 9.4-4.1-1.8-7-5.1-7-9.4V6l7-2.8Z" />
            <path d="M4.2 4.2 19.8 19.8" />
          </svg>
          <svg
            v-else
            class="lg__alert-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7.6v5.2M12 16.3h.01" />
          </svg>
          <div class="lg__alert-body">
            <p class="lg__alert-title">{{ ctx.denied ? '没有访问权限' : '登录未完成' }}</p>
            <p class="lg__alert-text">{{ ctx.errorMessage }}</p>
          </div>
          <button class="btn btn--ghost btn--sm" type="button" @click="ctx.reload">
            <svg
              class="lg__btn-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M20 11.5a8 8 0 1 1-2.6-5.9" />
              <path d="M20 4.6v5.6h-5.6" />
            </svg>
            {{ ctx.denied ? '换账号' : '重试' }}
          </button>
        </div>

        <div class="lg__hint">
          <span>没有账号？请联系管理员开通后重试。</span>
          <button class="lg__link" type="button" @click="ctx.reload">
            重新加载
            <svg
              class="lg__btn-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.9"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M4.5 12h13M12.5 6.5 18 12l-5.5 5.5" />
            </svg>
          </button>
        </div>
      </section>
    </main>

    <footer class="lg__meta">
      <span>藏宝阁 · 个人资源库</span>
      <span class="lg__sep" aria-hidden="true">·</span>
      <span>认证服务 oauth21</span>
      <span class="lg__sep" aria-hidden="true">·</span>
      <span>© {{ new Date().getFullYear() }}</span>
    </footer>
  </div>
</template>

<style scoped>
.lg {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
  padding: 20px clamp(18px, 3.4vw, 48px) 16px;
  overflow: hidden;
  background: var(--mauth-bg);
  color: var(--mauth-text);
  isolation: isolate;
}

/* 柔光：主色在左上、叶绿在右下；用 blur 铺开，避免大半径渐变的色带 */
.lg__aura {
  position: absolute;
  inset: -22% -12% auto -12%;
  height: 78%;
  z-index: -2;
  pointer-events: none;
  background:
    radial-gradient(closest-side, color-mix(in srgb, var(--mauth-primary) 26%, transparent), transparent) 12% 18% / 46%
      68% no-repeat,
    radial-gradient(closest-side, color-mix(in srgb, var(--mauth-accent) 20%, transparent), transparent) 90% 76% / 42%
      60% no-repeat;
  filter: blur(14px);
}

/* 网格：极细，中心淡出 —— 只在边缘可见 */
.lg__grid {
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background-image:
    linear-gradient(to right, var(--mauth-border) 1px, transparent 1px),
    linear-gradient(to bottom, var(--mauth-border) 1px, transparent 1px);
  background-size: 58px 58px;
  /* `#000` 在这里不是颜色，是**遮罩的 alpha 载体**：mask 只读 alpha 通道，
     任何不透明色都等价，写成 `var(--mauth-*)` 反而会让浅色主题下遮罩失效。
     这类"色彩运算 / 遮罩"与主题无关，不要当成硬编码颜色去换 token。 */
  mask-image: radial-gradient(120% 92% at 50% 40%, #000 6%, transparent 74%);
  opacity: 0.55;
}

.lg__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.lg__brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.lg__mark {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  /* 渐变第二端用 `--mauth-primary-2`，不用 `color-mix(..., #000)`：
     混黑在浅色主题下是"压暗"，在深色主题下就变成"主色块往背景里沉"——
     品牌标记在近黑画布上会显得缺一角。`primary-2` 是专门为渐变第二端准备的 token
     （white `#875cf5` / black `#a78bfa`），两个主题各自朝正确方向走。 */
  background: linear-gradient(150deg, var(--mauth-primary), var(--mauth-primary-2));
  color: var(--mauth-primary-fg);
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.04em;
  box-shadow: 0 8px 18px -8px color-mix(in srgb, var(--mauth-primary) 72%, transparent);
}

.lg__wordmark {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.lg__wordmark strong {
  font-size: 15px;
  letter-spacing: 0.04em;
}

.lg__wordmark small {
  color: var(--mauth-text-faint);
  font-size: 11px;
}

.lg__env {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-surface) 62%, transparent);
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  backdrop-filter: blur(8px);
}

.lg__env.is-dev {
  color: var(--mauth-primary);
  border-color: color-mix(in srgb, var(--mauth-primary) 30%, transparent);
}

.lg__env-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

/* 左右承台：宽度上限 + 居中，宽屏不被拉散，窄屏自动收成单列 */
.lg__main {
  flex: 1 1 auto;
  display: grid;
  grid-template-columns: minmax(300px, 400px) minmax(0, 854px);
  align-items: center;
  justify-content: center;
  gap: clamp(24px, 3.6vw, 60px);
  padding: clamp(20px, 3vh, 40px) 0;
}

.lg__intro {
  animation: lg-rise 0.5s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.lg__eyebrow {
  margin: 0 0 10px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.16em;
  color: var(--mauth-text-faint);
}

.lg__title {
  margin: 0 0 10px;
  font-size: clamp(24px, 2.3vw, 30px);
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.22;
}

.lg__sub {
  margin: 0;
  color: var(--mauth-text-mid);
  font-size: 13.5px;
  line-height: 1.78;
}

.lg__points {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 22px 0 0;
  padding: 0;
  list-style: none;
}

.lg__point {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.lg__point-dot {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  margin-top: 6px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mauth-primary) 62%, transparent);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--mauth-primary) 10%, transparent);
}

.lg__point-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.lg__point-body strong {
  font-size: 13px;
  font-weight: 600;
}

.lg__point-body em {
  color: var(--mauth-text-mid);
  font-size: 12px;
  font-style: normal;
  line-height: 1.6;
}

.lg__stage {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

/* 卡片只是 iframe 的"承台"：无标题栏、无内边距，描边与阴影都极淡 */
.lg__card {
  position: relative;
  width: 100%;
  height: 484px;
  border-radius: var(--mauth-radius, 16px);
  overflow: hidden;
  background: var(--mauth-surface);
  /* 顶部 1px 内高光：这里原本写死 `#fff 55%`。`#fff` 在浅色主题下本来就看不出，
     在深色主题下却是一条刺眼的白边 —— 换成「比表面亮一档」的 `surface-2`，
     两个主题各自成立（white `#ffffff`→`#fbfcfc` 近乎无痕，black `#161a1d`→`#1b2024` 是一条淡边）。 */
  box-shadow:
    0 1px 0 var(--mauth-surface-2) inset,
    0 24px 60px -30px var(--mauth-shadow-color),
    0 2px 10px -4px var(--mauth-shadow-color);
  animation: lg-rise 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.06s both;
}

.lg__card::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  box-shadow: inset 0 0 0 1px var(--mauth-border);
}

.lg__iframe {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}

/* 加载遮罩：同色底 + 骨架，弱化白屏闪烁 */
.lg__mask {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 18px;
  padding: 32px;
  background: var(--mauth-surface);
  animation: lg-fade 0.2s ease both;
}

.lg__skeleton {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: min(340px, 80%);
}

.lg__bone {
  display: block;
  border-radius: 8px;
  background: linear-gradient(
    90deg,
    var(--mauth-surface-3) 25%,
    color-mix(in srgb, var(--mauth-surface-3) 45%, var(--mauth-surface)) 37%,
    var(--mauth-surface-3) 63%
  );
  background-size: 400% 100%;
  animation: lg-shimmer 1.4s ease infinite;
}

.lg__bone--mark {
  width: 38px;
  height: 38px;
  border-radius: 11px;
}

.lg__bone--title {
  width: 58%;
  height: 16px;
}

.lg__bone--line {
  width: 82%;
  height: 10px;
}

.lg__bone--input {
  height: 38px;
  border-radius: 10px;
}

.lg__bone--btn {
  height: 38px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--mauth-primary) 24%, var(--mauth-surface-3));
}

.lg__mask-text {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--mauth-text-mid);
  font-size: 12.5px;
}

/* 纯 CSS 转圈：比内联 SVG + 动画少一层节点 */
.lg__spin {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--mauth-primary) 24%, transparent);
  border-top-color: var(--mauth-primary);
  animation: lg-spin 0.9s linear infinite;
}

.lg__alert {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 11px 12px;
  border-radius: var(--mauth-radius-sm, 12px);
  border: 1px solid color-mix(in srgb, var(--mauth-danger) 38%, transparent);
  background: color-mix(in srgb, var(--mauth-danger) 9%, transparent);
  color: var(--mauth-danger);
  animation: lg-rise 0.3s ease both;
}

.lg__alert.is-denied {
  border-color: color-mix(in srgb, var(--mauth-accent) 38%, transparent);
  background: color-mix(in srgb, var(--mauth-accent) 10%, transparent);
  color: var(--mauth-accent);
}

.lg__alert-icon {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  margin-top: 1px;
}

.lg__alert-body {
  flex: 1 1 auto;
  min-width: 0;
}

.lg__alert-title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 650;
}

.lg__alert-text {
  margin: 2px 0 0;
  color: var(--mauth-text-mid);
  font-size: 12px;
  line-height: 1.55;
  word-break: break-word;
}

.lg__btn-icon {
  width: 14px;
  height: 14px;
}

.lg__hint {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  color: var(--mauth-text-faint);
  font-size: 12px;
}

.lg__link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mauth-primary);
  font-size: 12px;
  cursor: pointer;
}

.lg__link:hover {
  text-decoration: underline;
}

.lg__meta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}

.lg__sep {
  opacity: 0.6;
}

@keyframes lg-rise {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes lg-fade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes lg-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes lg-shimmer {
  0% {
    background-position: 100% 50%;
  }
  100% {
    background-position: 0 50%;
  }
}

/* ── 窄屏：收成单列居中（与后台登录页同观感） ─────────────────────────── */

@media (max-width: 1080px) {
  .lg__main {
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    gap: 24px;
  }

  .lg__intro {
    width: min(560px, 100%);
    text-align: center;
  }

  .lg__points {
    display: none;
  }

  .lg__stage {
    width: min(854px, 100%);
  }
}

@media (max-width: 820px) {
  .lg {
    padding: 14px 14px 12px;
  }

  .lg__wordmark small {
    display: none;
  }

  .lg__main {
    padding: 14px 0;
  }

  .lg__title {
    font-size: 21px;
  }

  .lg__sub {
    font-size: 12.5px;
  }

  /* 手机端表单会更高：给足高度，内容超出时由 iframe 自己滚动 */
  .lg__card {
    height: 540px;
  }
}
</style>

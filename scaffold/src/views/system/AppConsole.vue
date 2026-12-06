<script setup lang="ts">
/**
 * 应用控制台（容器页）
 *
 * === 这一页为什么存在 ===
 * 应用是**代码声明**的，每个应用可以在自己的 `config.js` 里声明一段 `web.console`
 * （它自带的管理后台产物，挂在自己的 `web.console.prefix` 上）。平台侧只提供
 * **一条**静态路由 `/system/app/:appId/console/:section?`，不为每个应用加一条路由 ——
 * 否则路由表会随应用数量增长，与「路由静态声明」的约定（`router/index.ts` 文件头）冲突。
 *
 * === 顺序不能反：先换签，再渲染 iframe ===
 * 同源 iframe 里的应用请求走 `/api/<system>/...`，后端 `resolveRequestApp` 按**路径前缀**
 * 判归属、只认 `sid_<appId>` cookie。所以必须先 `POST .../console/session` 让服务端把
 * `sid_<appId>`（HttpOnly）落地，再渲染 iframe；顺序反过来，iframe 一进去就是 401，
 * 而且刷新也不会自愈（cookie 压根没签过）。
 *
 * === 放行判据只有一个：`reachable` ===
 * `available` 只说明"应用真的带了控制台产物"，能不能进由服务端按管理码判好写在
 * `reachable` 里。前端**不自己**用 available 推断，只决定显不显示 / 给不给空态；
 * 换签端点会在服务端再判一次（所以即便有人手改 URL 也进不去）。
 *
 * === 高度自适应协议 ===
 * 应用通过 `postMessage({ type: 'console:height', value })` 上报自身高度。本页**双校验**
 * 来源（`event.source` 必须是这个 iframe 的 window，`event.origin` 必须同源）后才采用，
 * 并把值夹在 320~4000 之间 —— 不校验就等于允许任意页面驱动宿主布局。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ArrowLeft, RefreshCw } from 'lucide-vue-next';
import { ApiError } from '@/api/http';
import { fetchAppConsole, grantAppConsoleSession, type AppConsoleInfo } from '@/api/system';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();

/**
 * 页面阶段
 *
 * `loading` 同时覆盖"取入口信息"与"换签 / 整页跳转"两段等待：对用户而言都是
 * "正在进入"，拆成两个阶段只会让骨架闪两下。
 */
type Phase = 'loading' | 'blocked' | 'failed' | 'ready';

const phase = ref<Phase>('loading');
/** 服务端给的入口信息（null = 该应用没声明控制台） */
const info = ref<AppConsoleInfo | null>(null);
/** 应用显示名（入口信息里带，取不到时退回 appId） */
const appName = ref('');
/** 空态标题（无入口 / 无权限，两种都是"进不去"但原因不同） */
const blockedText = ref('');
/** 空态副文案：按 `console.reason` 给出可诊断的运维提示，而不是一句「不可用」 */
const blockedDesc = ref('');
/** 失败文案（换签失败必须说清原因，不能白屏） */
const errorText = ref('');
/** 换签成功后拿到的入口基址（带尾斜杠）；分区切换在它上面拼 */
const baseUrl = ref('');
/** iframe 的 src（分区变化时重算，见下面的 watch） */
const src = ref('');
/** iframe 首次 load 之前盖一层提示，避免用户对着一张白纸等 */
const frameReady = ref(false);
/** 应用上报的高度（0 = 还没上报，走 CSS 的视口兜底高度） */
const height = ref(0);
const frameRef = ref<HTMLIFrameElement | null>(null);

/** 路由里的应用标识（`/system/app/:appId/console/:section?`） */
const appId = computed(() => String(route.params.appId || ''));

/** 标题：应用自定义文案 > 应用名 > 兜底 */
const title = computed(() => info.value?.label || appName.value || t('应用控制台'));

/** 高度：应用上报过就用它，否则交给 CSS 按视口算 */
const stageStyle = computed(() => (height.value > 0 ? { height: `${height.value}px` } : undefined));

/**
 * 拼分区深链
 *
 * 分区走**路径**而不是查询串：控制台内部是前端路由，`/console/orders` 这种形式
 * 才能被它自己的 router 命中（`?section=orders` 只会被当成当前页的查询参数）。
 *
 * @param base 入口基址（带尾斜杠）
 * @returns 带分区的地址；没有分区时原样返回
 */
function withSection(base: string): string {
  if (!base) return '';
  const section = String(route.params.section || '')
    .trim()
    .replace(/^\/+|\/+$/g, '');
  if (!section) return base;
  return base.replace(/\/$/, '') + '/' + section;
}

/**
 * 换签失败的文案
 *
 * 🔴 `ApiError` 只保留 `message / code / status`，**不保留**信封里的 `data`
 *    （见 `api/http.ts`），所以这里拿不到 `data.reason`。按状态分流即可：
 *      · 409 = 并发会话超限（后端把 `MAX_SESSIONS_EXCEEDED` 翻成了 409）
 *      · 403 = 换签被拒，后端 `message` 就是给用户看的那句话
 *        （`CONSOLE_DENIED` →「没有该应用控制台的访问权限」；
 *          `APP_ACCESS_DENIED` → 应用自己配的 `denyMessage`），直接用后端文案
 *      · 404 = 应用不存在 / 已卸载
 */
function grantErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 409) return t('该应用的并发会话已达上限，请先下线其它设备');
    if (err.status === 403) return err.message || t('没有该应用控制台的访问权限');
    if (err.status === 404) return t('该应用不存在或已卸载');
    return err.message || t('进入控制台失败，请重试');
  }
  return err instanceof Error && err.message ? err.message : t('进入控制台失败，请重试');
}

/** 取入口信息失败（多为网络 / 后端未升级）：原样显示后端 message */
function loadErrorText(err: unknown): string {
  return err instanceof Error && err.message ? err.message : t('进入控制台失败，请重试');
}

/**
 * 「没有入口」的具体原因文案
 *
 * 服务端用 `console.reason` 把三种情况分开，因为它们对使用者是同一件事（进不去），
 * 对运维是三件完全不同的事：
 *   · `not-declared`   应用根本没打算带后台 —— 正常
 *   · `missing-entry`  声明了但产物没随包部署 —— 发版 / 解包问题
 *   · `no-mount`       产物在、但没挂上（前缀为空 / 与主挂载点同前缀 / 被别的应用抢占）
 *                      —— 配置冲突，启动日志里会有 `[WebApps] 挂载前缀冲突` 告警
 *
 * 统一文案会让运维只能靠猜，所以这里按 reason 分流。
 */
function noEntryText(consoleInfo: AppConsoleInfo | null): string {
  switch (consoleInfo?.reason) {
    case 'missing-entry':
      return t('该应用声明了管理控制台，但产物未随包部署');
    case 'no-mount':
      return t('该应用的管理控制台挂载失败，请检查前缀是否与其它应用冲突');
    case 'not-declared':
    default:
      return t('该应用未提供管理控制台');
  }
}

/**
 * 「进不去」的空态文案
 *
 * 按服务端给的 `reason` 分流（后端 `assembleApp` 判定的 not-declared / missing-entry /
 * no-mount），让运维一眼看出是「没声明」还是「声明了没部署」还是「没挂上」——
 * 三种的处置动作完全不同，混成一句「该应用未提供管理控制台」等于让人去翻代码。
 *
 * 🔴 只用于文案：能不能进仍然只认 `reachable`，这里不拿 reason 反推权限。
 *
 * @param reason 服务端的不可用原因
 * @returns 标题 + 副文案
 */
function noConsoleCopy(reason: string | undefined): { title: string; desc: string } {
  switch (reason) {
    case 'missing-entry':
      return {
        title: t('该应用的控制台尚未部署'),
        desc: t('应用已声明控制台入口，但前端产物缺失。请重新安装该应用，或检查安装包里是否带了 webapps 目录。')
      };
    case 'no-mount':
      return {
        title: t('该应用的控制台未挂载'),
        desc: t('控制台前缀没有进入挂载表（前缀为空、与主挂载点同前缀，或被其它应用占用）。请检查应用声明的 prefix。')
      };
    case 'not-declared':
      return {
        title: t('该应用未提供管理控制台'),
        desc: t('该应用没有声明控制台入口（web.console.enabled）。')
      };
    default:
      return {
        title: t('该应用未提供管理控制台'),
        desc: t('控制台由应用自己提供；没有入口时请联系应用负责人。')
      };
  }
}

/**
 * 进入流程：取入口 → 判 reachable → 换签 → 渲染 iframe 或整页跳转
 *
 * 任何一步失败都落到 `blocked` / `failed`，页面永远有话说，不会留白屏。
 */
async function boot(): Promise<void> {
  phase.value = 'loading';
  blockedText.value = '';
  blockedDesc.value = '';
  errorText.value = '';
  frameReady.value = false;
  height.value = 0;
  src.value = '';
  baseUrl.value = '';

  const id = appId.value;
  if (!id) {
    phase.value = 'failed';
    errorText.value = t('缺少应用标识');
    return;
  }

  let res: Awaited<ReturnType<typeof fetchAppConsole>>;
  try {
    res = await fetchAppConsole(id);
  } catch (err) {
    phase.value = 'failed';
    errorText.value = loadErrorText(err);
    return;
  }
  appName.value = res.name || '';
  info.value = res.console ?? null;

  const consoleInfo = info.value;
  // 没有入口：不判权限、不发换签请求（发了也只会拿到 403）
  if (!consoleInfo || !consoleInfo.available || consoleInfo.mode === 'none') {
    phase.value = 'blocked';
    blockedText.value = noEntryText(consoleInfo);
    return;
  }
  if (!consoleInfo.reachable) {
    phase.value = 'blocked';
    blockedText.value = t('没有该应用控制台的访问权限');
    return;
  }

  // 🔴 换签必须在渲染 iframe 之前：这里返回时 `sid_<appId>` 已经落地
  let granted: Awaited<ReturnType<typeof grantAppConsoleSession>>;
  try {
    granted = await grantAppConsoleSession(id);
  } catch (err) {
    phase.value = 'failed';
    errorText.value = grantErrorText(err);
    return;
  }

  const url = granted.url || consoleInfo.url;
  // 换签成功但没给地址（后端未下发 / 声明残缺）：当作失败，不要渲染一个 src 为空的 iframe
  if (!url) {
    phase.value = 'failed';
    errorText.value = t('进入控制台失败，请重试');
    return;
  }
  if ((granted.mode || consoleInfo.mode) === 'redirect') {
    // 整页跳转：cookie 已在，直接去控制台自己的地址（页面即将卸载，阶段停在 loading）
    window.location.assign(url);
    return;
  }

  baseUrl.value = url;
  src.value = withSection(url);
  phase.value = 'ready';
}

/**
 * 高度协议：应用上报自身高度
 *
 * 🔴 双校验（source + origin）后才采用：只校验 `type` 的话，任何一个同源页面
 *    （包括被嵌进来的第三方广告帧）都能把宿主布局撑到 4000px。
 */
function onMessage(event: MessageEvent): void {
  const frame = frameRef.value;
  if (!frame || event.source !== frame.contentWindow) return;
  if (event.origin !== window.location.origin) return;
  const data = event.data as { type?: string; value?: number } | null;
  if (!data || data.type !== 'console:height') return;
  const value = Number(data.value);
  if (Number.isFinite(value) && value > 0) height.value = Math.min(Math.max(value, 320), 4000);
}

/** iframe 首次加载完成：撤掉遮罩提示 */
function onFrameLoad(): void {
  frameReady.value = true;
}

/**
 * 返回上一屏
 *
 * 深链进来时历史里没有上一屏，`router.back()` 会原地不动（看起来像按钮坏了），
 * 那种情况回落到应用列表 —— 与外壳 `AppShell` 的返回口径一致。
 */
function goBack(): void {
  if (window.history.state?.back) {
    router.back();
    return;
  }
  void router.push({ name: 'system-app' });
}

/*
 * 同页切换分区（`/console/a` → `/console/b`）：只改 src，不重新换签 ——
 * cookie 是应用级的，与分区无关。高度归零让应用重新上报。
 */
watch(
  () => route.params.section,
  () => {
    if (phase.value !== 'ready') return;
    frameReady.value = false;
    height.value = 0;
    src.value = withSection(baseUrl.value);
  }
);

onMounted(() => {
  /*
   * 🔴 必须成对移除：切页后回调仍指向已卸载的 iframe，`frameRef.value` 会是 null
   *    （这里已判空），但监听器本身会一直挂在 window 上 —— 每进一次控制台多一个。
   */
  window.addEventListener('message', onMessage);
  void boot();
});

onBeforeUnmount(() => {
  window.removeEventListener('message', onMessage);
});
</script>

<template>
  <div class="appconsole">
    <header class="appconsole__head">
      <button class="btn btn--ghost btn--sm" type="button" @click="goBack">
        <ArrowLeft :size="14" aria-hidden="true" />
        {{ t('返回') }}
      </button>
      <h1 class="appconsole__title">{{ title }}</h1>
      <button v-if="phase === 'failed'" class="btn btn--ghost btn--sm" type="button" @click="boot">
        <RefreshCw :size="14" aria-hidden="true" />
        {{ t('重试') }}
      </button>
    </header>

    <p v-if="phase === 'loading'" class="appconsole__hint" role="status">{{ t('正在进入控制台…') }}</p>

    <div v-else-if="phase === 'blocked'" class="appconsole__state">
      <p class="appconsole__state-title">{{ blockedText }}</p>
      <p class="appconsole__state-desc">{{ t('控制台由应用自己提供；没有入口或没有授权时请联系管理员。') }}</p>
      <button class="btn btn--sm" type="button" @click="goBack">{{ t('返回应用列表') }}</button>
    </div>

    <div v-else-if="phase === 'failed'" class="appconsole__state">
      <p class="appconsole__state-title">{{ t('进入控制台失败') }}</p>
      <p class="appconsole__state-desc" role="alert">{{ errorText }}</p>
      <button class="btn btn--sm" type="button" @click="boot">{{ t('重试') }}</button>
    </div>

    <div v-else class="appconsole__stage" :style="stageStyle">
      <p v-if="!frameReady" class="appconsole__frame-hint">{{ t('正在加载控制台…') }}</p>
      <!--
        sandbox 里的 `allow-same-origin` 是**必须**的：去掉它 iframe 变成 opaque origin，
        请求不会带上 `sid_<appId>` cookie，控制台一进去就 401。

        🔴 这里的 sandbox 不是用来防应用本身（应用本来就通过 `config.js` 拿到了代码
           执行权，跟宿主同一套构建产物），它防的是**误跳转父窗口** —— 应用里一个
           没加 target 的 `<a href>` 或 `window.top.location = ...` 会把整个管理后台
           顶掉，用户以为"后台崩了"。
      -->
      <iframe
        ref="frameRef"
        :src="src"
        class="appconsole__frame"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
        referrerpolicy="no-referrer"
        :title="t('应用控制台')"
        @load="onFrameLoad"
      />
    </div>
  </div>
</template>

<style scoped>
.appconsole {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
}

.appconsole__head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.appconsole__title {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  color: var(--mauth-text);
  font-size: 16px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.appconsole__hint {
  margin: 0;
  color: var(--mauth-text-soft);
  font-size: 12.5px;
}

/* 空态 / 失败态：与其它页的 `__state` 同形（居中一列，不抢视觉） */
.appconsole__state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 36px 16px;
  text-align: center;
}

.appconsole__state-title {
  margin: 0;
  color: var(--mauth-text);
  font-size: 13px;
  font-weight: 600;
}

.appconsole__state-desc {
  margin: 0 0 4px;
  color: var(--mauth-text-soft);
  font-size: 12.5px;
}

/*
 * iframe 舞台
 *
 * 高度先按视口算：顶栏（`--topbar-h`）+ 本页头与页面留白。应用上报真实高度后
 * 由内联 `height` 接管（见 `stageStyle`），所以这里只是"上报之前的兜底"。
 */
.appconsole__stage {
  position: relative;
  /* 视口单位：`vh` 兜底（老浏览器），`dvh` 让手机浏览器地址栏收起时不留空 */
  height: calc(100vh - var(--topbar-h, 64px) - 118px);
  height: calc(100dvh - var(--topbar-h, 64px) - 118px);
  min-height: 320px;
  overflow: hidden;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
}

.appconsole__frame {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  background: var(--mauth-surface);
}

/* 加载提示盖在 iframe 上：`pointer-events: none` 保证它永远不会挡住控制台 */
.appconsole__frame-hint {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  color: var(--mauth-text-faint);
  font-size: 12.5px;
  pointer-events: none;
}
</style>

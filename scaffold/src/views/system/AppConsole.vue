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
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ExternalLink, Maximize2, Minimize2, RefreshCw } from 'lucide-vue-next';
import { ApiError } from '@/api/http';
import {
  fetchAppConsole,
  grantAppConsoleSession,
  type AppConsoleInfo,
  type AppConsoleSection
} from '@/api/system';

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

/**
 * 是否处于「全屏沉浸」状态
 *
 * 🔴 状态**只从 `fullscreenchange` 事件同步**，不在点击时乐观置真：全屏请求可能被
 *    浏览器拒绝（用户手势过期 / 被策略禁用 / iOS Safari 对非 video 元素根本不支持），
 *    乐观置真会让按钮显示「退出全屏」而实际还在壳里，用户点第二下反而什么都不发生。
 *    以事件为准，拒绝时按钮状态天然不变，不会说谎。
 */
const isFullscreen = ref(false);

/**
 * 当前环境是否支持元素级全屏
 *
 * iOS Safari 只允许 `<video>` 全屏，`requestFullscreen` 在任意元素上不可用。
 * 那种环境直接不显示这个按钮 —— 显示一个点了没反应的按钮比没有更糟。
 */
const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled === true;

/** 路由里的应用标识（`/system/app/:appId/console/:section?`） */
const appId = computed(() => String(route.params.appId || ''));

/** 标题：应用自定义文案 > 应用名 > 兜底 */
const title = computed(() => info.value?.label || appName.value || t('应用控制台'));

/**
 * 高度：应用上报过就用它，否则交给 CSS 按视口算
 *
 * 🔴 全屏时**必须忽略上报高度**：应用上报的是"我这一页内容有多高"，而全屏时我们要
 *    的是"铺满屏幕剩余空间"。两者混用会出现「全屏之后 iframe 只占半屏、下面一片空」，
 *    且因为高度已经确定，`flex: 1` 也救不回来（内联样式优先级高于样式表）。
 *    全屏下返回 `undefined`，把高度交还给 CSS 的 `flex: 1 1 auto`。
 */
const stageStyle = computed(() =>
  !isFullscreen.value && height.value > 0 ? { height: `${height.value}px` } : undefined
);

/**
 * 路由里的分区路径
 *
 * 路由是 `system/app/:appId/console/:section(.*)*` —— **可重复通配**，所以
 * `route.params.section` 是数组（`/console/policy/rules` → `['policy','rules']`），
 * 也可能是 `undefined`（不带分区，进控制台首页）。这里统一拼成 `policy/rules`。
 *
 * 🔴 不要改回单段 `:section?`：应用声明的分区路径可能是两段（`sections[].children`），
 *    单段参数会把 `policy/rules` 里的后半段直接丢掉，表现为"点了子项却停在父页"。
 */
const sectionPath = computed(() => {
  const raw = route.params.section;
  const parts = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  return parts
    .map(part => String(part).replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');
});

/**
 * 拼分区深链
 *
 * 分区走**路径**而不是查询串：控制台内部是前端路由，`/console/orders` 这种形式
 * 才能被它自己的 router 命中（`?section=orders` 只会被当成当前页的查询参数）。
 *
 * @param base 入口基址（带尾斜杠）
 * @param path 分区路径（默认取路由）
 * @returns 带分区的地址；没有分区时原样返回
 */
function withSection(base: string, path = sectionPath.value): string {
  if (!base) return '';
  const clean = String(path).trim().replace(/^\/+|\/+$/g, '');
  if (!clean) return base;
  return base.replace(/\/$/, '') + '/' + clean;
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
 * 「没有入口 / 进不去」的文案
 *
 * 服务端用 `console.reason` 把三种情况分开，因为它们对使用者是同一件事（进不去），
 * 对运维是三件完全不同的事：
 *   · `not-declared`   应用根本没打算带后台 —— 正常
 *   · `missing-entry`  声明了但产物没随包部署 —— 发版 / 解包问题
 *   · `no-mount`       产物在、但没挂上（前缀为空 / 与主挂载点同前缀 / 被别的应用抢占）
 *                      —— 配置冲突，启动日志里会有 `[WebApps] 挂载前缀冲突` 告警
 *
 * 统一成一句「该应用未提供管理控制台」会让运维只能靠猜，所以标题按 reason 分流，
 * 副文案给下一步该做什么。
 *
 * 🔴 只用于文案：能不能进只认 `reachable`，不拿 reason / `prefix === ''` 反推。
 *
 * @param consoleInfo 服务端的入口信息（null = 后端连 console 字段都没给）
 * @returns 标题 + 副文案
 */
function noEntryCopy(consoleInfo: AppConsoleInfo | null): { title: string; desc: string } {
  switch (consoleInfo?.reason) {
    case 'missing-entry':
      return {
        title: t('该应用声明了管理控制台，但产物未随包部署'),
        desc: t('请重新安装该应用，或检查安装包里是否带了 webapps 目录；产物补齐后入口会自动出现。')
      };
    case 'no-mount':
      return {
        title: t('该应用的管理控制台挂载失败'),
        desc: t('前缀为空、与主挂载点同前缀，或被其它应用占用。请检查应用声明的控制台前缀，启动日志里有挂载冲突告警。')
      };
    case 'not-declared':
      return {
        title: t('该应用未提供管理控制台'),
        desc: t('该应用没有声明控制台入口（web.console.enabled）。控制台由应用自己提供，需要时请找应用负责人。')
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
    const copy = noEntryCopy(consoleInfo);
    phase.value = 'blocked';
    blockedText.value = copy.title;
    blockedDesc.value = copy.desc;
    return;
  }
  if (!consoleInfo.reachable) {
    phase.value = 'blocked';
    blockedText.value = t('没有该应用控制台的访问权限');
    // 产物是好的（available=true），进不去纯粹是权限 —— 别把用户往"部署有问题"上带
    blockedDesc.value = t('控制台入口已就绪，但当前账号没有该应用的管理权限；请联系管理员授权。');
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
  /*
   * 🔴 先核对文档，再撤遮罩。顺序反了就有一帧「平台 404 完整可见且可点」的窗口，
   *    而那张页上的「返回工作台」正好会把整个平台嵌套进控制台 iframe。
   */
  const stray = frameDocumentMismatch();
  if (stray) {
    phase.value = 'failed';
    errorText.value =
      t('控制台没有加载成功：当前服务把这个前缀交给了平台前端，iframe 里实际是') +
      ` ${stray}。` +
      t('开发环境请在 vite 配置里代理该前缀；生产环境请检查应用的 web.console 挂载。');
    return;
  }
  frameReady.value = true;
  refreshing.value = false;
}

/**
 * 控制台应处的路径前缀（用于核对 iframe 里到底是哪一个文档）
 *
 * 用 `baseUrl` 算而不是拿字符串直接比，是为了兼容不同部署形态（同源绝对路径 /
 * 带 origin 的绝对 URL）；`baseUrl` 恒带尾斜杠，`pathname` 也就带尾斜杠。
 */
const expectedPath = computed(() => {
  if (!baseUrl.value) return '';
  try {
    return new URL(baseUrl.value, window.location.origin).pathname;
  } catch {
    return '';
  }
});

/**
 * 核对 iframe 里装的是不是控制台本身
 *
 * 🔴 为什么需要这一步：控制台地址是**站内绝对路径**（`/firewall-console/`），既不是
 *    API 也不在 `/admin/` 下。dev server 若没为它配代理，就按 SPA fallback 以 200
 *    发回**平台自己的 index.html** —— iframe 里跑起平台 SPA，路由匹配不到该前缀就
 *    渲染平台 404 版式。那张页上带「返回工作台」按钮，点一下就是把整个平台塞进
 *    控制台 iframe；而本页存在的全部意义就是避免这种套娃。
 *    所以宁可直接把 iframe 撤掉、自己把原因说清楚，也不留一张"看起来正常"的平台页。
 *    服务端那一层（`web-apps.js` 的 `missingHtml`）管的是"挂载点存在但没产物"，
 *    这里管的是"产物在，但当前服务根本没把它发出来"—— 两件事，两层各自兜住。
 *
 * @returns 装错时返回 iframe 的实际路径（拼进诊断文案）；正常 / 无从判定返回空串
 */
function frameDocumentMismatch(): string {
  const frame = frameRef.value;
  const expected = expectedPath.value;
  if (!frame || !expected) return '';
  let actual = '';
  try {
    actual = frame.contentWindow?.location.pathname || '';
  } catch {
    /* 跨源（`mode: 'embed'` 本就是同源；真跨源时无从判定）—— 交给浏览器自己报 */
    return '';
  }
  if (!actual) return '';
  /* 深链（`/firewall-console/policy/rules`）是正常情况，前缀命中即可 */
  if (actual === expected.replace(/\/+$/, '') || actual.startsWith(expected)) return '';
  return actual;
}

/**
 * 返回应用列表（空态 / 失败态上的那个按钮）
 *
 * 🔴 固定 go 列表，不 `router.back()`：这一页里嵌了 iframe，iframe 的导航会进
 *    联合会话历史，`go(-1)` 可能只是在 iframe 内部往回走，外层页面不动 ——
 *    用户会以为按钮坏了。出口只有一个，就不该依赖历史。
 *    `replace` 与外壳的 `meta.backTo` 口径一致（这一格已被消费，不必留在历史里）。
 */
function goBack(): void {
  void router.replace({ name: 'system-app' });
}

/* ── 二级导航（平台渲染，应用不自绘侧栏） ───────────────────── */

/**
 * 导航节点
 *
 * `section` 是**去掉前导斜杠的分区路径**（`policy/rules`），空串表示这个节点只是
 * 分组标题（不可点）。服务端已经把无权限的节点滤掉了，前端只负责画。
 */
interface NavNode {
  id: string;
  label: string;
  section: string;
  children: NavNode[];
}

/**
 * 把服务端下发的树转成渲染用节点
 *
 * 只做一件事：把 `path`（`/policy/rules`）变成 `section`（`policy/rules`）。
 *
 * @param item 服务端节点
 * @returns 渲染节点
 */
function toNavNode(item: AppConsoleSection): NavNode {
  return {
    id: item.id,
    label: item.label,
    section: String(item.path || '')
      .replace(/^\/+|\/+$/g, ''),
    children: (item.children || []).map(toNavNode)
  };
}

const navTree = computed<NavNode[]>(() => (info.value?.sections || []).map(toNavNode));

/** 第一个可点节点的分区（没有指定分区时用它高亮，避免"一条都不亮"） */
function firstSection(nodes: NavNode[]): string {
  for (const node of nodes) {
    if (node.section) return node.section;
    const child = firstSection(node.children);
    if (child) return child;
  }
  return '';
}

/** 当前实际所在分区（路由没写时回落第一个可点节点） */
const activeSection = computed(() => sectionPath.value || firstSection(navTree.value));

/**
 * 节点/分组是否处于激活态
 *
 * 用前缀匹配：`policy/rules` 激活时，它的父分组 `policy`（若也是页面）同样高亮。
 *
 * @param section 节点的分区路径
 * @returns 是否激活
 */
function isActive(section: string): boolean {
  if (!section) return false;
  const current = activeSection.value;
  return current === section || current.startsWith(`${section}/`);
}

/** 分组自身不可点时，只要有子项激活就高亮分组标题 */
function groupActive(node: NavNode): boolean {
  return !node.section && node.children.some(child => isActive(child.section) || groupActive(child));
}

/**
 * 切到某个分区（只改路由，iframe 的 src 由 watch 重算，不重新换签）
 *
 * 🔴 必须 `replace`，不能 `push`。二级导航是**页内 tab 切换**，不是"又进了一个新页面"：
 *    · `push` 会把每个 tab 都压进历史，返回键于是逐个 tab 往回退，永远退不出控制台；
 *    · 配合 `meta.backTo`（外壳的返回直接 go 列表），历史里这一页始终只占一格。
 *    另外 iframe 自身的导航也会进联合会话历史，`history.go(-1)` 本来就不可信 ——
 *    见 `router/index.ts` 里 `system-app-console` 的注释。
 */
function goNav(node: NavNode): void {
  const section = node.section.split('/').filter(Boolean);
  void router.replace({ name: 'system-app-console', params: { appId: appId.value, section } });
}

/* ── 刷新（只重载 iframe，不重新换签） ──────────────────────── */

const refreshing = ref(false);

/**
 * 重载 iframe
 *
 * 🔴 为什么重新换签不必要：cookie 是应用级的（`sid_<appId>`），刷新页面不会让它失效；
 *    再调一次换签端点只会白白占用一个并发会话名额（后端有上限，409 就是它）。
 * 🔴 同源直连 `contentWindow.location.reload()`；万一跨源（不该发生，控制台就是
 *    同源 iframe）抛错，退化成清空 src 再设回去 —— 宁可慢一帧，也不要静默失败。
 */
function reloadFrame(): void {
  const frame = frameRef.value;
  if (!frame || !baseUrl.value) return;
  refreshing.value = true;
  frameReady.value = false;
  height.value = 0;
  try {
    frame.contentWindow?.location.reload();
  } catch {
    const target = withSection(baseUrl.value);
    src.value = '';
    void nextTick(() => {
      src.value = target;
    });
  }
}

/* ── 全屏 / 新窗口 ─────────────────────────────────────────── */

/** 全屏目标：本页根节点 */
const rootRef = ref<HTMLElement | null>(null);

/**
 * 切换全屏
 *
 * 🔴 全屏的是**本页根节点**而不是 iframe 元素：全屏 iframe 会让浏览器把那一帧当成
 *    独立文档铺满屏幕，平台自己画的这条控制条（应用名 / 二级导航 / 刷新）跟着消失 ——
 *    而应用不自绘侧栏（见文件头「二级导航由平台渲染」），用户在全屏里就换不了分区了。
 *
 * 🔴 也不用「`position: fixed` 盖住整个视口」那种土办法：页面上任何祖先只要带
 *    `transform` / `filter` / `will-change`，fixed 的包含块就变成那个祖先而不是视口，
 *    表现为「全屏之后只占页面的一块」。原生全屏没有这个问题，且 Esc 天然可退出。
 */
async function toggleFullscreen(): Promise<void> {
  if (!canFullscreen) return;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await rootRef.value?.requestFullscreen();
  } catch {
    /* 被浏览器拒绝（用户手势过期 / 策略禁用）：保持原状，状态由 fullscreenchange 同步 */
  }
}

/** 同步全屏状态（唯一真相来源，见 `isFullscreen` 的注释） */
function onFullscreenChange(): void {
  isFullscreen.value = document.fullscreenElement === rootRef.value;
}

/**
 * 在新窗口打开控制台
 *
 * 🔴 为什么不用重新换签：`sid_<appId>` 是 HttpOnly cookie、作用域是整个站点，
 *    新标签页同源，请求天然带上它。再调一次换签只会白占一个并发会话名额
 *    （后端有上限，超了就是 409 —— 见 `grantErrorText`）。
 *
 * 🔴 `noopener` 不能省：控制台是自家产物，但它照样可能写
 *    `window.opener.location = ...`。新窗口拿到 opener 就等于能反向顶掉管理后台。
 *    代价是 `window.open` 返回 `null`，这里不需要那个句柄。
 */
function openInNewWindow(): void {
  if (!src.value) return;
  window.open(src.value, '_blank', 'noopener');
}

/*
 * 同页切换分区（`/console/a` → `/console/b`）：只改 src，不重新换签 ——
 * cookie 是应用级的，与分区无关。高度归零让应用重新上报。
 */
watch(sectionPath, () => {
  if (phase.value !== 'ready') return;
  frameReady.value = false;
  height.value = 0;
  src.value = withSection(baseUrl.value);
});

onMounted(() => {
  /*
   * 🔴 必须成对移除：切页后回调仍指向已卸载的 iframe，`frameRef.value` 会是 null
   *    （这里已判空），但监听器本身会一直挂在 window 上 —— 每进一次控制台多一个。
   */
  window.addEventListener('message', onMessage);
  document.addEventListener('fullscreenchange', onFullscreenChange);
  void boot();
});

onBeforeUnmount(() => {
  window.removeEventListener('message', onMessage);
  document.removeEventListener('fullscreenchange', onFullscreenChange);
});
</script>

<template>
  <div ref="rootRef" class="appconsole">
    <p v-if="phase === 'loading'" class="appconsole__hint" role="status">{{ t('正在进入控制台…') }}</p>

    <div v-else-if="phase === 'blocked'" class="appconsole__state">
      <p class="appconsole__state-title">{{ blockedText }}</p>
      <p v-if="blockedDesc" class="appconsole__state-desc">{{ blockedDesc }}</p>
      <button class="btn btn--sm" type="button" @click="goBack">{{ t('返回应用列表') }}</button>
    </div>

    <div v-else-if="phase === 'failed'" class="appconsole__state">
      <p class="appconsole__state-title">{{ t('进入控制台失败') }}</p>
      <p class="appconsole__state-desc" role="alert">{{ errorText }}</p>
      <button class="btn btn--sm" type="button" @click="boot">{{ t('重试') }}</button>
    </div>

    <template v-else>
      <!--
        控制条：**只有一条**。

        原来这里是「← 返回 ｜ 标题 ｜ 重试」一整行 header，而外壳顶栏已经画了返回键
        和 `ctx.title` —— 同一件事画两遍，iframe 里再画第三遍（应用自带顶栏）就是
        用户说的"套娃"。这里只保留外壳没有的三样东西：
          ① 应用自己的名字（外壳标题是静态的「应用控制台」）；
          ② 二级导航（由平台渲染，应用不再自绘侧栏）；
          ③ 刷新（只重载 iframe，不重新换签）。
      -->
      <div class="appconsole__bar">
        <span class="appconsole__name" :title="title">{{ title }}</span>
        <nav v-if="navTree.length" class="appconsole__nav" :aria-label="t('控制台导航')">
          <template v-for="node in navTree" :key="node.id">
            <button
              v-if="node.section"
              class="appconsole__navitem"
              :class="{ 'is-active': isActive(node.section) }"
              type="button"
              :aria-current="isActive(node.section) ? 'page' : undefined"
              @click="goNav(node)"
            >
              {{ node.label }}
            </button>
            <span v-else class="appconsole__navgroup" :class="{ 'is-active': groupActive(node) }">
              {{ node.label }}
            </span>
            <button
              v-for="child in node.children"
              :key="child.id"
              class="appconsole__navitem"
              :class="{ 'is-active': isActive(child.section) }"
              type="button"
              :aria-current="isActive(child.section) ? 'page' : undefined"
              @click="goNav(child)"
            >
              {{ child.label }}
            </button>
          </template>
        </nav>
        <button
          class="appconsole__action"
          type="button"
          :aria-label="t('刷新')"
          :title="t('刷新')"
          @click="reloadFrame"
        >
          <RefreshCw :size="15" :class="{ 'is-spinning': refreshing }" aria-hidden="true" />
        </button>
        <!--
          全屏 / 新窗口：应用控制台常是密集的表格与表单，被后台侧栏挤着只剩一窄条时
          基本没法用。两种出口各有用处 —— 全屏把**本页**（含这条控制条与二级导航）
          铺满屏幕，平台的顶栏与侧栏都不在视野里，退出靠 Esc 或这里的第二个按钮；
          新窗口彻底脱离平台，适合长期挂着操作。
        -->
        <button
          v-if="canFullscreen"
          class="appconsole__action"
          type="button"
          :aria-label="isFullscreen ? t('退出全屏') : t('全屏')"
          :aria-pressed="isFullscreen"
          :title="isFullscreen ? t('退出全屏') : t('全屏')"
          @click="toggleFullscreen"
        >
          <Minimize2 v-if="isFullscreen" :size="15" aria-hidden="true" />
          <Maximize2 v-else :size="15" aria-hidden="true" />
        </button>
        <button
          class="appconsole__action"
          type="button"
          :aria-label="t('新窗口打开')"
          :title="t('新窗口打开')"
          @click="openInNewWindow"
        >
          <ExternalLink :size="15" aria-hidden="true" />
        </button>
      </div>

      <div class="appconsole__stage" :style="stageStyle">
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
    </template>
  </div>
</template>

<style scoped>
/*
 * 本页root：同时是这个页面的**容器查询容器**
 *
 * 折行判据要按"本页真正拿到的宽度"算，而不是视口宽度 —— 壳的侧栏会吃掉一截，
 * 同一个 560px 的视口在这里可能只剩 400 出头。容器查询把判据钉在可用宽度上，
 * 顺带也绕开了样式守卫禁止新增裸视口断点的规定（存量裸断点只减不增）。
 */
.appconsole {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  container-type: inline-size;
  container-name: appconsole;
}

/*
 * 控制条（唯一一条）
 *
 * 三个槽位：应用名（可截断，`flex: 0 1 auto`）/ 二级导航（占满剩余宽度，横向滚动）/
 * 刷新（`flex: none`）。窄屏时导航换行到第二行（见文件末尾的媒体查询）。
 */
.appconsole__bar {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  min-height: 32px;
}

.appconsole__name {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 220px;
  overflow: hidden;
  color: var(--mauth-text);
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.appconsole__nav {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 2px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.appconsole__nav::-webkit-scrollbar {
  display: none;
}

/* 导航项：胶囊，不做下划线（下划线在窄胶囊里会和文字挤在一起） */
.appconsole__navitem {
  flex: none;
  padding: 4px 10px;
  border: 0;
  /*
   * 胶囊形状走令牌而不是 999px：本项目所有圆角由配色层 `--mauth-radius-*` 统一，
   * 写死 999px 会在换主题（wechat 那套更小的圆角）时与旁边控件不是同一套语言。
   * 这一项高度约 25px，`--mauth-radius-xl`（16~28px）已大于半高，浏览器按半高
   * 截断后渲染出来仍是完整胶囊，视觉与 999px 一致。
   */
  border-radius: var(--mauth-radius-xl);
  background: transparent;
  color: var(--mauth-text-soft);
  font: inherit;
  font-size: 12.5px;
  white-space: nowrap;
  cursor: pointer;
  transition: color 0.15s, background-color 0.15s;
}

.appconsole__navitem:hover {
  color: var(--mauth-text);
  background: var(--mauth-surface-muted, transparent);
}

.appconsole__navitem:focus-visible {
  outline: 2px solid var(--mauth-primary);
  outline-offset: 1px;
}

.appconsole__navitem.is-active {
  color: var(--mauth-primary);
  background: var(--mauth-primary-soft, transparent);
  font-weight: 600;
}

/* 不可点的分组标题：比导航项更淡，且不响应 hover（它不是按钮） */
.appconsole__navgroup {
  flex: none;
  padding: 4px 6px 4px 10px;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  white-space: nowrap;
}

.appconsole__navgroup.is-active {
  color: var(--mauth-text-soft);
}

.appconsole__action {
  display: grid;
  flex: none;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm, 6px);
  background: transparent;
  color: var(--mauth-text-soft);
  cursor: pointer;
}

.appconsole__action:hover {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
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
 * 高度先按视口算：顶栏（`--topbar-h`）+ 本页控制条与页面留白（118px ≈ 控制条 32 +
 * 间距 10 + 页面上下 padding）。应用上报真实高度后由内联 `height` 接管
 * （见 `stageStyle`），所以这里只是"上报之前的兜底"。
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

/*
 * 窄屏：控制条拆两行
 *
 * 手机宽度下「应用名 + 一堆导航项 + 刷新」挤在一行，导航会被压成只剩两三个字。
 * 让导航独占第二行并保持横向滚动，比把它压瘪好读。刷新留在第一行右侧。
 *
 * 🔴 用容器查询而不是视口媒体查询：判据是**本页可用宽度**（见 `.appconsole`
 *    上的 container-type），阈值仍保留原来的 560px，视觉行为与改动前一致；
 *    同时不再新增裸断点（样式守卫禁裸视口断点，全仓存量只减不增）。
 *    同类写法先例见 `components/business/AppImportDialog.vue` 的
 *    `@container importdlg (max-width: …)`。
 */
@container appconsole (max-width: 560px) {
  .appconsole__bar {
    flex-wrap: wrap;
    gap: 6px 10px;
  }

  .appconsole__name {
    flex: 1 1 auto;
    max-width: none;
  }

  .appconsole__nav {
    order: 3;
    flex-basis: 100%;
  }

  .appconsole__action {
    order: 2;
  }
}

/*
 * 全屏态
 *
 * 全屏元素由浏览器挪进 top layer 并铺满视口（UA 样式已给 `inset: 0` 与
 * `width/height: 100%`），但**不带任何内边距**，控制条会直接贴着屏幕边缘。
 * 这里补自己的留白，并把底色画实 —— 不画的话透出来的是 `::backdrop`
 * （浏览器默认纯黑），与主题壳的白底 / 玻璃底不是同一套语言。
 */
.appconsole:fullscreen {
  padding: 12px 14px;
  background: var(--mauth-bg);
}

.appconsole:fullscreen::backdrop {
  background: var(--mauth-bg);
}

/*
 * 全屏时舞台高度改由 flex 分配
 *
 * `.appconsole__stage` 的 `calc(100vh - --topbar-h - 118px)` 是按"壳里有顶栏"算的；
 * 全屏时顶栏不在视野里，这两项成了凭空扣掉的空白，表现为 iframe 下方空一截。
 * 换成 `flex: 1 1 auto` 后由父容器的剩余空间决定 —— 配合 `stageStyle` 在全屏时
 * 返回 `undefined`（不再下发内联 height），两条路径口径一致。
 *
 * `min-height: 0` 不能省：flex 子项的 `min-height` 默认是 `auto`（不小于内容高度），
 * iframe 的内容高度会把容器撑破，反而把控制条挤出屏幕。
 */
.appconsole:fullscreen .appconsole__stage {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
}
</style>

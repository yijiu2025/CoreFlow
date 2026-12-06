<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 应用管理
 *
 * === 这一页从"只读清单"升级成了什么 ===
 * 应用仍是代码声明的，但**运行状态**已下沉到后端的状态层：`status` 是记录态，
 * 真正生效要等冷重启。所以这一页现在要做三件旧版没做的事：
 *   1. 用四态胶囊（图标+文字+颜色）表达 enabled / disabled / uninstalled / builtin，
 *      并把 builtin 当**分类**而不是第四种运行态（旧代码误画成红色"已禁用"）；
 *   2. 顶部 banner 呈现"记录态已改、运行时态未变"的中间态，给出可点的重启请求入口
 *      —— 端点不存在时退化为"联系运维"，绝不留点了没反应的按钮；
 *   3. 点应用名进详情弹窗（只读 + 危险操作），编辑走独立弹窗，两条入口共用同一套 action。
 *
 * === 为什么不走 `<ThemeView>` ===
 * 这张表是运维清单，列与列之间是数据关系，不需要按主题包 × 设备各写一份版式。
 * 代价是自己写一点 scoped 样式（本文件底部），窄屏在组件内收成卡片。
 * 🔴 弹窗节点放在 `.panel` **外部**：panel 是 overflow:hidden，嵌进去会被裁切。
 *
 * @author yijiu2025
 * @since 2026-11-21
 */
import { computed, defineAsyncComponent, onMounted, ref, type Component } from 'vue';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  Bell,
  BookOpen,
  Boxes,
  ChartLine,
  ChevronDown,
  Database,
  FolderOpen,
  Gauge,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  MoreHorizontal,
  Plug,
  RefreshCw,
  RotateCw,
  ScrollText,
  Settings,
  Shield,
  SlidersHorizontal,
  Terminal,
  UploadCloud,
  Users,
  X
} from 'lucide-vue-next';
import { listApps, type AppConsoleAction, type AppOverview } from '@/api/system';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { useRouter } from 'vue-router';
import { useConfirmStore } from '@/stores/confirm';
import { useAuthStore } from '@/stores/auth';
import AppStateTag from '@/components/business/AppStateTag.vue';
import AppDetailDialog from '@/components/business/AppDetailDialog.vue';
import AppEditDialog from '@/components/business/AppEditDialog.vue';

/** 导入弹窗只在超管点击时加载，不进应用列表首屏 chunk */
const AppImportDialog = defineAsyncComponent(() => import('@/components/business/AppImportDialog.vue'));
import { useAppActions, pendingCountOf } from '@/composables/useAppActions';
import { useActivatedRefresh } from '@/composables/useActivatedRefresh';
import { invalidateCache } from '@/utils/requestCache';
import { apisOf, appStatusOf, metricsOf } from '@/utils/appMeta';

const device = useRenderDevice();
const router = useRouter();
const confirm = useConfirmStore();
const auth = useAuthStore();
const actions = useAppActions();

/**
 * 导入入口仅超管可见（其他角色置灰 + title，不隐藏：让人知道有这个功能、知道该找谁）。
 * 服务端仍以 `admin:app:lifecycle` + 手打 appId 为真正闸门，前端这里只是展示层。
 */
const canImport = computed(() => auth.me?.roles?.includes('superadmin') === true && auth.hasPermission('admin:app:lifecycle'));

/** 能看密钥管理 / 开发指南：读权限即可（生成、撤销等高危动作在页内再按 lifecycle 拦） */
const canManageApps = computed(() => auth.hasPermission('admin:app:read'));

/** 清单（接口不带分页：应用数量是个位数到十几个，前端过滤足够） */
const apps = ref<AppOverview[]>([]);
/** 加载中：首次与刷新共用（刷新不清空表格，避免闪一下空白） */
const loading = ref(false);
/** 首屏失败信息（刷新失败只轻提示，不把已有表格擦掉） */
const error = ref('');
/** 搜索词：命中 appId / 名称 */
const keyword = ref('');
/** 手机「···」动作面板：只描述面板开没开，不属于业务数据 */
const moreOpen = ref(false);

/**
 * 应用图标 / 语义色的稳定映射
 *
 * 同一 appId 每次渲染必须拿到同一图标、同一颜色 —— 否则刷新一次颜色就跳，
 * 用户会以为换了个应用。已知应用固定表优先，其余按 appId 哈希落到候选池。
 * 纯函数、无随机源，可单测。
 */
type AppTone = 'primary' | 'success' | 'warning' | 'danger';
const TONE_VAR: Record<AppTone, string> = {
  primary: 'var(--mauth-primary)',
  success: 'var(--mauth-success)',
  warning: 'var(--mauth-warning)',
  danger: 'var(--mauth-danger)'
};
const KNOWN_APP_VISUAL: Record<string, { icon: Component; tone: AppTone }> = {
  admin: { icon: LayoutGrid, tone: 'primary' },
  firewall: { icon: Shield, tone: 'danger' },
  notice: { icon: Bell, tone: 'warning' },
  notification: { icon: Bell, tone: 'warning' },
  user: { icon: Users, tone: 'success' },
  'user-center': { icon: Users, tone: 'success' },
  auth: { icon: KeyRound, tone: 'primary' },
  authz: { icon: KeyRound, tone: 'primary' }
};
const APP_ICONS: Component[] = [LayoutGrid, Shield, Bell, Users, KeyRound, FolderOpen, Boxes, AppWindow];
const APP_TONES: AppTone[] = ['primary', 'success', 'warning', 'danger'];

/** 取某应用的图标与语义色令牌 */
function appVisual(appId: string): { icon: Component; toneVar: string } {
  const known = KNOWN_APP_VISUAL[appId];
  let hash = 0;
  for (let i = 0; i < appId.length; i++) hash = (hash * 31 + appId.charCodeAt(i)) >>> 0;
  const tone = known?.tone ?? APP_TONES[hash % APP_TONES.length];
  return { icon: known?.icon ?? APP_ICONS[hash % APP_ICONS.length], toneVar: TONE_VAR[tone] };
}

/**
 * 模板用的四格指标
 *
 * `metricsOf` 要 `t` 才能给出中文标签；模板里 `t` 同时是 vue-i18n 注入的 `$t`，
 * 直接在表达式里传 `t` 语义含混（而且 TS 会按模板上下文推断成别的重载），
 * 所以在脚本层包一层把翻译绑死。
 */
function appMetrics(app: AppOverview) {
  return metricsOf(app, t);
}

/** 后端算好的冷重启口径（权威）；后端未返回时前端从每项 pendingRestart 兜底 */
const listMeta = ref<{ pendingRestartCount?: number; restartRequested?: boolean }>({});
const pendingCount = computed(() => listMeta.value.pendingRestartCount ?? pendingCountOf(apps.value));
const restartRequested = computed(() => !!listMeta.value.restartRequested);
/** 端点不存在（旧后端）时关掉按钮，只留"联系运维"文案 */
const restartSupported = ref(true);
const restarting = ref(false);
const restartError = ref('');

/** 状态变更播报（读屏友好；视觉上是 sr-only） */
const liveMessage = ref('');

/** 弹窗承载的应用；null = 关闭。详情、编辑、导入三者互斥，避免两层弹窗叠着抢焦点 */
const detailApp = ref<AppOverview | null>(null);
const editApp = ref<AppOverview | null>(null);
const importOpen = ref(false);

/** 过滤后的清单 */
const filtered = computed(() => {
  const key = keyword.value.trim().toLowerCase();
  if (!key) return apps.value;
  return apps.value.filter(app => app.appId.toLowerCase().includes(key) || app.name.toLowerCase().includes(key));
});

/**
 * 应用分组：平台核心 / 业务应用 / 平台能力
 *
 * 判据是「**能不能授权给业务用户**」，而不是"是不是内置的" —— 分两层时
 * `admin`（后台自身）被塞进"平台内置"里和认证、通知排在一起，读起来像
 * "后台也是一个可选装的基础设施"，但它其实是**这一层后台的宿主**：不可停用、
 * 不可卸载，也和其他应用不构成同类。所以先把它单列出来当"当前所在系统"。
 *
 * - 平台核心：`appId === 'admin'`。唯一，且一定存在（没有它就没有这个页面）。
 * - 业务应用：非内置。可授权给业务用户、有独立角色与菜单 —— 这是管理员真正要打理的
 *   一类，**空组也保留**并给出导入入口：否则新部署上这个组整段消失，用户会以为
 *   平台不支持自建应用，而不会意识到"只是还没导入过"。
 * - 平台能力：内置但非 admin。认证 / 通知 / 守卫 / 防火墙。它们不是可选装应用，
 *   却是管理入口（防火墙、通知都有自己的控制台），所以 note 里点明"有控制台的从这里进"。
 */
const CORE_APP_ID = 'admin';

const appGroups = computed(() => {
  const searching = keyword.value.trim().length > 0;
  const groups = [
    {
      key: 'core' as const,
      label: t('平台核心'),
      note: t('后台自身，不可停用 / 卸载'),
      apps: filtered.value.filter(app => app.appId === CORE_APP_ID),
      keepEmpty: false
    },
    {
      key: 'business' as const,
      label: t('业务应用'),
      note: t('可授权给用户、有独立角色与菜单'),
      apps: filtered.value.filter(app => app.appId !== CORE_APP_ID && !app.builtin),
      // 搜索时不保留空组：否则每组都挂一条"暂无"，把真实命中结果挤到屏幕外
      keepEmpty: !searching
    },
    {
      key: 'capability' as const,
      label: t('平台能力'),
      note: t('认证 / 通知 / 守卫等基础设施，不作为可授权应用；有控制台的可从这里进'),
      apps: filtered.value.filter(app => app.appId !== CORE_APP_ID && app.builtin),
      keepEmpty: false
    }
  ];
  return groups.filter(group => group.apps.length > 0 || group.keepEmpty);
});

/** 计数文案：没有筛选时只给总数，有筛选时给 `命中 / 总数` */
const countText = computed(() =>
  keyword.value.trim() ? `${filtered.value.length} / ${apps.value.length}` : String(apps.value.length)
);

/** 拉取清单 */
async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const res = await listApps();
    apps.value = res.apps;
    listMeta.value = {
      pendingRestartCount: res.pendingRestartCount,
      restartRequested: res.restartRequested
    };
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('加载失败');
    throw err;
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  /* 首次失败由 `error` 渲染成整块提示；这里吞掉拒绝，避免控制台出现未捕获异常 */
  void load().catch(() => undefined);
});
/* 被 KeepAlive 缓存后 onMounted 只跑一次；带不同 query 进来时才重新取数 */
useActivatedRefresh(() => load().catch(() => undefined));

/* ── 弹窗入口 ───────────────────────────────────────────────── */

function openDetail(app: AppOverview): void {
  detailApp.value = app;
}

/** 从详情转编辑：先关详情再开编辑，两层弹窗不同时存在 */
function openEdit(app: AppOverview): void {
  detailApp.value = null;
  editApp.value = app;
}

/**
 * 任一写操作成功：刷新清单 + 读屏播报（状态真值以刷新后的后端为准）
 *
 * 🔴 同时失效 `app:` 前缀的短时缓存：角色页的「数据范围 → 应用」下拉缓存了
 *    应用目录，导入 / 编辑 / 卸载后不清，60 秒内那一边看到的还是旧应用清单。
 */
function onChanged(): void {
  invalidateCache('app:');
  liveMessage.value = t('应用清单已刷新');
  void load().catch(() => undefined);
}

/* ── 应用包导入（单例弹窗，与详情/编辑互斥） ─────────────────── */

function openImport(): void {
  if (!canImport.value) return;
  detailApp.value = null;
  editApp.value = null;
  importOpen.value = true;
}

/**
 * 跳到密钥管理
 *
 * 🔴 先关弹窗再跳：弹窗挂在 body 上（Teleport），留着它会在新页面上方继续挡着，
 *    用户以为页面没跳过去。
 */
function goAppKeys(): void {
  importOpen.value = false;
  void router.push({ name: 'system-app-keys' });
}

/** 跳到开发指南（打包 / 开发要求 / 工具包下载） */
function goAppDevGuide(): void {
  importOpen.value = false;
  void router.push({ name: 'system-app-dev-guide' });
}

/** 导入成功：先本地落到"有待重启项"，再以后端清单刷新为准，避免 banner 闪一下又消失 */
function onImportChanged(): void {
  listMeta.value.pendingRestartCount = Math.max(pendingCount.value, 1);
  onChanged();
}

/**
 * 结果态「请求重启」：复用 doRestart 的同一套二次确认与 unsupported 退化，
 * 不在导入弹窗里另写一份确认逻辑；pendingCount 为 0 时按导入结果兜底置 1。
 */
async function onImportRestart(): Promise<void> {
  if (pendingCount.value === 0) listMeta.value.pendingRestartCount = 1;
  await doRestart();
}

/* ── 冷重启请求 ─────────────────────────────────────────────── */

/**
 * 请求重启（不是"立即重启"）
 *
 * 🔴 后端 `/apps/restart` 只落请求标记，真正重启由运维 / supervisor 完成。
 *    所以按钮写"请求重启"、成功提示写"已提交请求"，不承诺立即生效。
 * 🔴 端点 404（旧后端）时 `restart()` 返回 unsupported，这里把按钮整个撤掉，
 *    只留"请联系运维"，绝不给点了没反应的按钮。
 */
async function doRestart(): Promise<void> {
  if (restarting.value || !restartSupported.value || pendingCount.value === 0) return;
  const ok = await confirm.ask({
    title: t('请求应用配置重启'),
    message: t('将向运维提交重启请求；本操作不会立即重启服务，已保存的变更在重启完成后生效。'),
    confirmText: t('提交请求')
  });
  if (!ok) return;

  restarting.value = true;
  restartError.value = '';
  const res = await actions.restart();
  restarting.value = false;
  if (res.unsupported) {
    restartSupported.value = false;
    return;
  }
  if (!res.ok) {
    restartError.value = res.message || t('提交失败');
    return;
  }
  listMeta.value.restartRequested = true;
  liveMessage.value = t('重启请求已提交');
  void load().catch(() => undefined);
}

/** 跳接口开关（真路由页，可深链 / 返回） */
function goApis(app: AppOverview): void {
  void router.push({ name: 'system-app-apis', params: { appId: app.appId } });
}

/** 进入该应用自带的管理控制台（容器页，iframe 或跳转由服务端决定） */
function goConsole(app: AppOverview): void {
  void router.push({ name: 'system-app-console', params: { appId: app.appId } });
}

/* ── 应用自带操作（`web.console.actions`） ────────────────────── */

/**
 * 图标白名单 → lucide 组件
 *
 * 🔴 后端只下发**名字**（`shield` / `list` …），不下发 SVG：把任意标记塞进平台页面
 *    等于给每个装控制台的应用开一个跨应用 XSS 口子。名字不在表里时回落 `AppWindow`
 *    —— 未知图标要降级，不能让整张卡渲染失败。
 */
const CONSOLE_ACTION_ICONS: Record<string, Component> = {
  activity: Activity,
  bell: Bell,
  book: BookOpen,
  chart: ChartLine,
  database: Database,
  gauge: Gauge,
  key: KeyRound,
  list: List,
  lock: Lock,
  plug: Plug,
  scroll: ScrollText,
  settings: Settings,
  shield: Shield,
  sliders: SlidersHorizontal,
  terminal: Terminal,
  users: Users
};

/** 动作图标（未知名字回落默认图标） */
function actionIcon(action: AppConsoleAction): Component {
  return CONSOLE_ACTION_ICONS[action.icon] || AppWindow;
}

/** 留在卡片操作区的动作（服务端已按权限过滤，且已把超出 2 个的降级为 overflow） */
function cardActions(app: AppOverview): AppConsoleAction[] {
  return (app.console?.actions || []).filter(action => action.placement === 'card');
}

/** 收进「···」的动作 */
function overflowActions(app: AppOverview): AppConsoleAction[] {
  return (app.console?.actions || []).filter(action => action.placement === 'overflow');
}

/** 当前展开了「···」的应用（同时只展开一个，避免一排卡片各自撑开） */
const expandedActions = ref('');

/** 切换某张卡片的「···」 */
function toggleActions(appId: string): void {
  expandedActions.value = expandedActions.value === appId ? '' : appId;
}

/**
 * 执行应用声明的动作
 *
 * 🔴 只有两种去处，平台**不支持**「直接执行」类动作：卡片上直接调写接口会绕过
 *    应用页面里的二次确认、字段校验与审批链。
 * 🔴 `to` 是**控制台内相对路径**（`/rules`），这里拆成 `section` 路由参数交给控制台
 *    容器页拼到入口基址后面；前缀由服务端挂载表决定，前端不自己拼。
 */
function runAction(app: AppOverview, action: AppConsoleAction): void {
  expandedActions.value = '';
  if (action.url) {
    window.open(action.url, '_blank', 'noopener,noreferrer');
    return;
  }
  const section = action.to
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean);
  void router.push({ name: 'system-app-console', params: { appId: app.appId, section } });
}
</script>

<template>
  <div>
    <div class="page__head">
      <h2 class="page__title">{{ t('应用管理') }}</h2>
      <span class="page__sub">{{ t('共') }}{{ countText }}{{ t('个') }}</span>
    </div>

    <!-- 冷重启 banner：记录态 ≠ 运行时态。role=status + aria-live 让读屏播报计数变化 -->
    <div v-if="pendingCount > 0" class="apps__banner" role="status" aria-live="polite">
      <AlertTriangle :size="16" aria-hidden="true" />
      <span class="apps__banner-text">{{ t('有') }}{{ pendingCount }}{{ t('项变更尚未生效，需重启服务') }}</span>
      <template v-if="restartSupported">
        <button
          v-if="!restartRequested"
          class="btn btn--sm apps__restart"
          type="button"
          :disabled="restarting"
          :aria-label="t('提交应用配置重启请求')"
          @click="doRestart"
        >
          <RotateCw :size="14" :class="{ 'is-spinning': restarting }" aria-hidden="true" />
          {{ restarting ? t('提交中…') : t('请求重启') }}
        </button>
        <span v-else class="apps__banner-hint">{{ t('重启请求已提交，请等待运维完成重启') }}</span>
      </template>
      <span v-else class="apps__banner-hint">{{ t('请联系运维重启服务') }}</span>
      <p v-if="restartError" class="apps__banner-error" role="alert">{{ restartError }}</p>
    </div>

    <div class="filterbar">
      <input
        v-model="keyword"
        class="input apps__search"
        type="search"
        :placeholder="t('搜索应用标识或名称')"
        :aria-label="t('搜索应用')"
      />
      <div v-if="device !== 'mobile'" class="filterbar__actions">
        <button
          v-if="canManageApps"
          class="btn btn--sm"
          type="button"
          @click="goAppKeys"
        >
          <KeyRound :size="15" aria-hidden="true" /> {{ t('密钥管理') }}
        </button>
        <button v-if="canManageApps" class="btn btn--sm" type="button" @click="goAppDevGuide">
          <BookOpen :size="15" aria-hidden="true" /> {{ t('开发指南') }}
        </button>
        <button
          class="btn btn--sm"
          type="button"
          :disabled="!canImport"
          :title="canImport ? t('导入签名应用安装包') : t('仅超级管理员可导入')"
          @click="openImport"
        >
          <UploadCloud :size="15" aria-hidden="true" /> {{ t('导入应用') }}
        </button>
        <button class="btn btn--sm" type="button" :disabled="loading" @click="load">
          <RefreshCw :size="15" :class="{ 'is-spinning': loading }" /> {{ t('刷新') }}
        </button>
      </div>
    </div>

    <section class="panel">
      <div v-if="error && apps.length === 0" class="apps__state">
        <p class="apps__state-title">{{ t('加载失败') }}</p>
        <p class="apps__state-desc">{{ error }}</p>
        <button class="btn btn--sm" type="button" @click="load">{{ t('重试') }}</button>
      </div>

      <div v-else-if="loading && apps.length === 0" class="apps__state">
        <p class="apps__state-desc">{{ t('正在加载应用清单…') }}</p>
      </div>

      <div v-else-if="filtered.length === 0" class="apps__state">
        <LayoutGrid :size="22" class="apps__state-ico" />
        <p class="apps__state-desc">{{ apps.length === 0 ? t('还没有登记任何应用') : t('没有匹配的应用') }}</p>
        <button v-if="keyword.trim()" class="btn btn--sm" type="button" @click="keyword = ''">
          {{ t('清空搜索') }}
        </button>
      </div>

      <!-- 图标信息卡：手机 2 列 / 桌面 auto-fill，共用一套卡模板，分组结构不变 -->
      <div v-else class="apps__cards" :class="{ 'apps__cards--mobile': device === 'mobile' }">
        <section v-for="group in appGroups" :key="group.key" class="apps__groupsec">
          <header class="apps__grouphead">
            <span class="apps__group-label">{{ group.label }}</span>
            <span class="apps__group-n mono">{{ group.apps.length }}</span>
            <span class="apps__group-note">{{ group.note }}</span>
          </header>
          <div v-if="group.apps.length > 0" class="apps__grid">
            <article
              v-for="app in group.apps"
              :key="app.appId"
              class="appcard"
              :class="{ 'is-disabled': appStatusOf(app) === 'disabled' }"
            >
              <!-- 卡头：图标 / 名称点进详情 → 状态胶囊 → 内置胶囊 -->
              <div class="appcard__head">
                <button
                  class="appcard__hit"
                  type="button"
                  :aria-label="t('查看') + ' ' + app.name + ' ' + t('应用详情')"
                  @click="openDetail(app)"
                >
                  <span
                    class="appicon"
                    :class="{ 'is-off': appStatusOf(app) === 'disabled' }"
                    :style="{ '--app-tone': appVisual(app.appId).toneVar }"
                    aria-hidden="true"
                  >
                    <component :is="appVisual(app.appId).icon" :size="20" />
                  </span>
                </button>
                <span class="appcard__id">
                  <!-- 名称与 appId 都会被 ellipsis 截断（220px 卡里名称区只有约 100px），截断必须给 title -->
                  <button
                    class="apps__name-btn"
                    type="button"
                    :title="app.name"
                    :aria-label="t('查看') + ' ' + app.name + ' ' + t('应用详情')"
                    @click="openDetail(app)"
                  >
                    {{ app.name }}
                  </button>
                  <span class="appcard__appid mono" :title="app.appId">{{ app.appId }}</span>
                </span>
                <span class="appcard__tags">
                  <AppStateTag :state="appStatusOf(app)" :pending="!!app.pendingRestart" :size="12" />
                  <AppStateTag v-if="app.builtin" state="builtin" :size="12" />
                </span>
              </div>

              <!--
                排障高频信息就地保留，分两段：
                ① `appcard__facts` 是**标识**（权限命名空间 / 默认角色），一行一对；
                ② `appcard__stats` 是**量**（角色 / 菜单 / 权限码 / 客户端），数值在上、标签在下。
                原来把四个数字写成 `1/2/35/0` 再跟一行图例，窄卡上要先把数字拆开、再回头
                对一遍图例才读得懂；成对渲染后每个数字自带标签，0 值也不会看着像没加载出来。
                完整接口列表、准入策略在详情弹窗。
              -->
              <dl class="appcard__facts">
                <div class="appcard__fact">
                  <dt>{{ t('权限命名空间') }}</dt>
                  <dd class="mono">{{ app.permissionAppId }}</dd>
                </div>
                <div v-if="device !== 'mobile'" class="appcard__fact">
                  <dt>{{ t('默认角色') }}</dt>
                  <dd class="mono">{{ app.builtin ? '—' : app.defaultRole || '—' }}</dd>
                </div>
              </dl>
              <ul class="appcard__stats">
                <li
                  v-for="metric in appMetrics(app)"
                  :key="metric.key"
                  class="appcard__stat"
                  :class="{ 'is-zero': metric.value === 0 }"
                >
                  <span class="appcard__stat-n mono">{{ metric.value }}</span>
                  <span class="appcard__stat-k">{{ metric.label }}</span>
                </li>
              </ul>
              <div class="appcard__links">
                <button class="appcard__apis" type="button" @click="goApis(app)">
                  <SlidersHorizontal :size="13" aria-hidden="true" /> {{ apisOf(app).total }} {{ t('接口') }}
                </button>
                <!--
                  🔴 这里**不显示**而不是置灰，是本文件里唯一的例外。
                  其它按钮（导入 / 生命周期动作）置灰是有意义的：功能在同一套系统里，
                  灰掉等于"你有这个按钮，但现在不能用，去申请"。
                  控制台是**另一个系统的入口**：置灰一个不可用的入口只会让人反复点、
                  反复失败，还会以为是自己权限没配好。`reachable` 是服务端算好的
                  唯一判据（available && 有该应用管理码），false 时这个入口对用户
                  根本不该存在。
                -->
                <button
                  v-if="app.console?.reachable"
                  class="appcard__apis appcard__console"
                  type="button"
                  @click="goConsole(app)"
                >
                  <AppWindow :size="13" aria-hidden="true" />
                  {{ app.console?.label || t('进入控制台') }}
                </button>
              </div>

              <!--
                应用自带操作（`web.console.actions`）

                🔴 这里**没有任何权限判断**：服务端已经按当前账号过滤过，没权限的动作
                   根本不在数组里（不是 `disabled: true`）。前端只按 `placement` 分成
                   「卡片上」与「···」两处 —— 与上面控制台入口同一条口径：**不显示，不置灰**。
                🔴 卡片宽约 220px，主操作最多 2 个（服务端已按 `MAX_CARD_ACTIONS` 降级），
                   手机 2 列更窄，所以文字只在桌面显示，移动端只留图标 + `title`。
                🔴 「···」是**卡内展开**，不是浮层菜单：浮层要靠绝对定位，而本页外层
                   `.panel` 是 `overflow: hidden`，浮层会被裁掉（弹窗裁切那个老坑）。
              -->
              <div v-if="cardActions(app).length || overflowActions(app).length" class="appcard__ops">
                <button
                  v-for="action in cardActions(app)"
                  :key="action.id"
                  class="appcard__op"
                  type="button"
                  :title="action.label"
                  :aria-label="action.label"
                  @click="runAction(app, action)"
                >
                  <component :is="actionIcon(action)" :size="14" aria-hidden="true" />
                  <span v-if="device !== 'mobile'" class="appcard__op-text">{{ action.label }}</span>
                </button>
                <button
                  v-if="overflowActions(app).length"
                  class="appcard__op appcard__op--more"
                  type="button"
                  :aria-expanded="expandedActions === app.appId"
                  :aria-label="t('更多操作')"
                  @click="toggleActions(app.appId)"
                >
                  <ChevronDown
                    :size="14"
                    :class="{ 'is-flipped': expandedActions === app.appId }"
                    aria-hidden="true"
                  />
                </button>
              </div>

              <div v-if="overflowActions(app).length && expandedActions === app.appId" class="appcard__menu">
                <button
                  v-for="action in overflowActions(app)"
                  :key="action.id"
                  class="appcard__menuitem"
                  type="button"
                  @click="runAction(app, action)"
                >
                  <component :is="actionIcon(action)" :size="13" aria-hidden="true" />
                  <span>{{ action.label }}</span>
                </button>
              </div>
            </article>
          </div>

          <!--
            「业务应用」空组：不整段隐藏，而是给一句"这里还没有东西" + 导入入口。
            直接隐藏的结局是管理员在页面上找不到「自建应用」的落点，只会以为平台不支持。
          -->
          <div v-else class="apps__groupempty">
            <p class="apps__groupempty-text">
              {{ t('还没有业务应用。导入后即可在这里配置角色、菜单，并授权给用户。') }}
            </p>
            <button v-if="canImport" class="btn btn--sm" type="button" @click="openImport">
              <UploadCloud :size="14" aria-hidden="true" /> {{ t('导入应用') }}
            </button>
          </div>
        </section>
      </div>
    </section>

    <!-- 弹窗与 .panel 平级（panel / modal / overflow 容器都会裁切内部弹窗） -->
    <AppDetailDialog
      :app="detailApp"
      @close="detailApp = null"
      @edit="openEdit"
      @changed="onChanged"
    />
    <AppEditDialog
      :app="editApp"
      @close="editApp = null"
      @changed="onChanged"
    />
    <AppImportDialog
      :open="importOpen"
      :restart-supported="restartSupported"
      @close="importOpen = false"
      @changed="onImportChanged"
      @restart="onImportRestart"
      @open-keys="goAppKeys"
      @open-guide="goAppDevGuide"
    />

    <!-- 手机底部固定栏：主按钮「导入应用」常驻拇指区，刷新收进「···」（形态照 dept 样板页） -->
    <footer v-if="device === 'mobile'" class="apps__actions">
      <button
        v-if="canImport"
        class="btn btn--primary apps__actions__main"
        type="button"
        @click="openImport"
      >
        <UploadCloud :size="16" aria-hidden="true" /> {{ t('导入应用') }}
      </button>
      <button
        class="btn apps__actions__more"
        type="button"
        :aria-expanded="moreOpen"
        :aria-label="t('更多操作')"
        @click="moreOpen = true"
      >
        <MoreHorizontal :size="18" aria-hidden="true" />
      </button>
    </footer>

    <Teleport to="body">
      <Transition name="apps-sheet">
        <div v-if="device === 'mobile' && moreOpen" class="apps-sheet-mask" v-mask-close="() => (moreOpen = false)">
          <div class="apps-sheet" role="dialog" aria-modal="true" :aria-label="t('更多操作')" @click.stop>
            <header class="apps-sheet__head">
              <h3>{{ t('更多操作') }}</h3>
              <button class="apps-sheet__close" type="button" :aria-label="t('关闭')" @click="moreOpen = false">
                <X :size="18" aria-hidden="true" />
              </button>
            </header>
            <div class="apps-sheet__body">
              <button
                class="btn apps-sheet__item"
                type="button"
                :disabled="loading"
                @click="moreOpen = false; load()"
              >
                <RefreshCw :size="15" :class="{ 'is-spinning': loading }" aria-hidden="true" /> {{ t('刷新') }}
              </button>
              <button
                v-if="canManageApps"
                class="btn apps-sheet__item"
                type="button"
                @click="moreOpen = false; goAppKeys()"
              >
                <KeyRound :size="15" aria-hidden="true" /> {{ t('密钥管理') }}
              </button>
              <button
                v-if="canManageApps"
                class="btn apps-sheet__item"
                type="button"
                @click="moreOpen = false; goAppDevGuide()"
              >
                <BookOpen :size="15" aria-hidden="true" /> {{ t('开发指南') }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <p class="sr-only" aria-live="polite">{{ liveMessage }}</p>
  </div>
</template>

<style scoped>
/* 搜索框：本框架的工具条里统一用 `.input`，吃掉剩余宽度 */
.apps__search {
  flex: 1 1 auto;
  width: auto;
  min-width: 0;
}

/* ── 冷重启 banner ──────────────────────────────────────────── */
.apps__banner {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
  padding: 10px 14px;
  border: 1px solid color-mix(in srgb, var(--mauth-danger) 28%, transparent);
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-danger) 5%, transparent);
  color: var(--mauth-text);
}

.apps__banner-text {
  font-size: 12.5px;
}

.apps__banner-hint {
  font-size: 12px;
  color: var(--mauth-text-soft);
}

.apps__banner-error {
  flex: 1 1 100%;
  margin: 0;
  font-size: 12px;
  color: var(--mauth-danger);
}

.apps__restart {
  margin-left: auto;
}

/* ── 分组标题（两种视图共用） ─────────────────────────────────── */
.apps__group-label {
  color: var(--mauth-text);
  font-size: 12px;
  font-weight: 620;
}

.apps__group-n {
  margin-left: 6px;
  color: var(--mauth-text-soft);
  font-size: 10.5px;
}

.apps__group-note {
  margin-left: 10px;
  color: var(--mauth-text-soft);
  font-size: 11.5px;
}

/* 应用名：链接式按钮，点击进详情 */
.apps__name-btn {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mauth-primary);
  font: inherit;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}

.apps__name-btn:hover {
  text-decoration: underline;
}

/* ── 图标信息卡宫格 ──────────────────────────────────────────── */
.apps__cards {
  display: grid;
  gap: 18px;
  padding: 12px;
}

/* 手机底部固定操作栏，留白避免最后一张卡被盖住 */
.apps__cards--mobile {
  padding-bottom: calc(var(--control-h) + 40px + env(safe-area-inset-bottom));
}

.apps__groupsec {
  display: grid;
  gap: 10px;
}

.apps__grouphead {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.apps__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

/* 桌面：按最小宽度自动铺满，替代原表格 */
.apps__cards:not(.apps__cards--mobile) .apps__grid {
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
}

.appcard {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
}

.appcard__head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.appcard__hit {
  flex: none;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}

/*
 * 语义色图标盒：底色 = 语义色 12% 混入表面色，图标本身用该语义色。
 * 禁用态只把图标盒降到 faint，绝不给整卡加 opacity（会连带弱化文字）。
 */
.appicon {
  --app-tone: var(--mauth-primary);
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: var(--mauth-radius-md);
  background: color-mix(in srgb, var(--app-tone) 12%, var(--mauth-surface));
  color: var(--app-tone);
}

.appicon.is-off {
  background: var(--mauth-surface-2);
  color: var(--mauth-text-faint);
}

.appcard__id {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.appcard__id .apps__name-btn,
.appcard__appid {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.appcard__appid {
  color: var(--mauth-text-faint);
  font-size: 11px;
}

.appcard__tags {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  margin-left: auto;
}

/* ── 卡片信息：标识行 + 指标格 ───────────────────────────────── */

/* 标识行（权限命名空间 / 默认角色）：标签定宽，两行数值左边缘才对得齐 */
.appcard__facts {
  display: grid;
  gap: 3px;
  margin: 0;
}

.appcard__fact {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.appcard__fact dt {
  flex: none;
  width: 5.6em;
  color: var(--mauth-text-faint);
  font-size: 10.5px;
}

.appcard__fact dd {
  margin: 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

/*
 * 四类授权数据的数量：数值在上、标签在下，等宽四列
 *
 * 上下各一条细线把它夹成独立一段 —— 卡片里其实是三类信息：上面是**标识**
 * （命名空间 / 默认角色），这里是**量**，下面是**入口**（接口 / 控制台 / 应用动作、
 * 带虚线的那行）。夹线让"量"这一段不跟入口混在一起。
 */
.appcard__stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 2px;
  margin: 0;
  padding: 7px 0;
  border-block: 1px solid var(--mauth-border);
  list-style: none;
}

.appcard__stat {
  display: grid;
  gap: 1px;
  justify-items: center;
  min-width: 0;
}

.appcard__stat-n {
  color: var(--mauth-text);
  font-size: 13px;
  font-weight: 620;
  line-height: 1.15;
}

.appcard__stat-k {
  max-width: 100%;
  overflow: hidden;
  color: var(--mauth-text-faint);
  font-size: 10px;
  line-height: 1.15;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 计数为 0 只降一档色，不隐藏：0 本身是排障信息（"这个应用还没建角色"） */
.appcard__stat.is-zero .appcard__stat-n {
  color: var(--mauth-text-faint);
  font-weight: 500;
}

/* 手机 2 列宫格下卡片只有 ~150px，四格挤不下「权限码 / 客户端」 ⇒ 换 2×2 */
.apps__cards--mobile .appcard__stats {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 2px;
}

/* ── 分组空态（仅「业务应用」组会用到） ───────────────────────── */
.apps__groupempty {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 16px 14px;
  border: 1px dashed var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface-2);
}

.apps__groupempty-text {
  flex: 1 1 220px;
  margin: 0;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.6;
}

/* 卡片底部入口行：接口开关 + 控制台（控制台可缺，缺了这行只剩一个链接） */
.appcard__links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 14px;
}

.appcard__apis {
  display: flex;
  align-items: center;
  align-self: flex-start;
  gap: 6px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--mauth-primary);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}

.appcard__apis:hover {
  text-decoration: underline;
}

/* 控制台入口：与接口开关同形，只多一个「通往另一个系统」的视觉区分（不换色，保持同级） */
.appcard__console {
  font-weight: 600;
}

/*
 * 应用自带操作行
 *
 * 与上面的「接口 / 控制台」链接行刻意不同形：那两行是**平台**给的能力（看接口、
 * 进控制台），这一行是**应用**自己声明的入口 —— 用带边框的小胶囊把它和平台链接
 * 分开，用户能一眼看出"这个按钮是应用塞进来的"。
 */
.appcard__ops {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px dashed var(--mauth-border);
}

.appcard__op {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 3px 8px;
  border: 1px solid var(--mauth-border);
  /* 胶囊走令牌（同 AppConsole 导航项）：高度约 21px，xl 已大于半高，截断后仍是完整胶囊 */
  border-radius: var(--mauth-radius-xl);
  background: transparent;
  color: var(--mauth-text-soft);
  font: inherit;
  font-size: 11.5px;
  line-height: 1.4;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s, background-color 0.15s;
}

.appcard__op:hover {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
  background: var(--mauth-primary-soft, transparent);
}

.appcard__op:focus-visible {
  outline: 2px solid var(--mauth-primary);
  outline-offset: 1px;
}

/* 文字可截断：应用声明的 label 是自由文本，长标签不能把卡片撑破 */
.appcard__op-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 「···」永远贴在行尾，与左侧的主操作分开 */
.appcard__op--more {
  margin-left: auto;
  padding: 3px 5px;
}

.appcard__op--more svg {
  transition: transform 0.15s;
}

/* 展开时箭头翻转（class 挂在 svg 上，见模板的 `is-flipped`） */
.is-flipped {
  transform: rotate(180deg);
}

/* 卡内展开的溢出动作：不浮层（外层 .panel 是 overflow:hidden，浮层会被裁掉） */
.appcard__menu {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.appcard__menuitem {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 5px 8px;
  border: 0;
  border-radius: var(--mauth-radius-sm, 6px);
  background: transparent;
  color: var(--mauth-text-soft);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.appcard__menuitem:hover {
  background: var(--mauth-primary-soft, var(--mauth-surface-muted, transparent));
  color: var(--mauth-text);
}

/* 禁用态：文字降一档，状态胶囊自身颜色不受继承影响；不做整体 opacity */
.appcard.is-disabled .apps__name-btn,
.appcard.is-disabled .appcard__appid {
  color: var(--mauth-text-soft);
}

/* 四态：加载 / 失败 / 空 */
.apps__state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 36px 16px;
  text-align: center;
}

.apps__state-ico {
  color: var(--mauth-text-faint);
}

.apps__state-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

.apps__state-desc {
  margin: 0 0 4px;
  color: var(--mauth-text-soft);
  font-size: 12.5px;
}

.is-spinning {
  animation: apps-spin 0.9s linear infinite;
}

@keyframes apps-spin {
  to {
    transform: rotate(360deg);
  }
}

/* ── 手机底部固定栏（形态照 dept 样板页） ────────────────────── */
.apps__actions {
  position: fixed;
  inset: auto 0 0;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
  background: var(--mauth-surface);
  border-top: 1px solid var(--mauth-border);
  box-shadow: var(--e1);
}

.apps__actions__main {
  flex: 1;
  min-height: var(--control-h);
}

.apps__actions__more {
  flex: none;
  width: var(--control-h);
  height: var(--control-h);
  min-height: var(--control-h);
  padding: 0;
  justify-content: center;
}

/* ── 手机「···」动作面板 ─────────────────────────────────────── */
.apps-sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: flex-end;
  background: color-mix(in srgb, var(--mauth-text) 34%, transparent);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}

.apps-sheet {
  width: 100%;
  max-height: 82vh;
  overflow-y: auto;
  padding-bottom: env(safe-area-inset-bottom);
  border-top: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg) var(--mauth-radius-lg) 0 0;
  background: var(--mauth-surface);
  box-shadow: var(--e1);
}

.apps-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 8px;
}

.apps-sheet__head h3 {
  margin: 0;
  font-size: 15px;
  color: var(--mauth-text);
}

.apps-sheet__close {
  display: grid;
  place-items: center;
  width: var(--control-h);
  height: var(--control-h);
  padding: 0;
  border: 0;
  border-radius: var(--mauth-radius-sm);
  background: none;
  color: var(--mauth-text-mid);
  cursor: pointer;
}

.apps-sheet__body {
  display: grid;
  gap: 12px;
  padding: 8px 16px 16px;
}

.apps-sheet__item {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: var(--control-h);
}

.apps-sheet-enter-active,
.apps-sheet-leave-active {
  transition: opacity 0.18s ease;
}

.apps-sheet-enter-from,
.apps-sheet-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .is-spinning {
    animation: none;
  }
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>

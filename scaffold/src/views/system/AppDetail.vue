<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 应用详情（整页，二级页）
 *
 * === 为什么从弹窗改成整页 ===
 * 弹窗一屏只有 680×~560，这页要塞：4 个统计量、基本信息、接口规模、应用自带入口、
 * 登录准入、域名 / 安装时间、4 条源码挂载点、停用 / 卸载。塞进弹窗后 body 里再套一层
 * 滚动，手机上「滚不动」的老毛病当场复现。改成真路由之后：能深链、能按返回键、能
 * 滚一页到底，桌面端还能左右两栏并排。
 *
 * === 版式语言（两端共用一套） ===
 * 分节卡片 + 通栏行。**只读值右对齐灰字、不带箭头**；只有真能跳的行（接口设置 /
 * 进入控制台 / 应用自带动作）才在右侧给箭头 —— 箭头在这套语言里是"点了会离开这一页"
 * 的承诺，只读值给了箭头，用户会一直点一直没反应。
 *
 * === 为什么不走 `<ThemeView>` ===
 * 同 `Apps.vue` / `AppApis.vue`：这是运维侧的配置面板，版式是"键值对 + 行"，不是
 * 品牌首页那种需要按主题包各写一份的东西。
 *
 * === 数据来源 ===
 * 一次 `getApp(appId)` 拿全（`AppDetail extends AppOverview`），不像弹窗时代还要
 * 「清单字段来自 props、模块证据来自 detail」两处拼接 —— 那种拼法会让「刷新后
 * 状态变了但身份带还是旧的」这种 bug 反复出现。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, ref, watch, type Component } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  ArrowUpRight,
  Bell,
  BookOpen,
  ChartLine,
  ChevronRight,
  Database,
  ExternalLink,
  Gauge,
  KeyRound,
  List,
  Lock,
  LockKeyhole,
  PackagePlus,
  Pencil,
  Plug,
  Power,
  RefreshCw,
  ScrollText,
  Settings,
  Shield,
  SlidersHorizontal,
  Terminal,
  Trash2,
  Users
} from 'lucide-vue-next';
import { getApp, type AppConsoleAction, type AppDetail } from '@/api/system';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import AppStateTag from '@/components/business/AppStateTag.vue';
import AppEditDialog from '@/components/business/AppEditDialog.vue';
import { useAppActions } from '@/composables/useAppActions';
import { accessSummary, apisOf, appStatusOf, canAct, lockReason, metricsOf } from '@/utils/appMeta';
import { appVisual } from '@/utils/appVisual';
import { invalidateCache } from '@/utils/requestCache';

const route = useRoute();
const router = useRouter();
const device = useRenderDevice();
const actions = useAppActions();

/** 路由里的应用标识（`system/app/:appId`） */
const appId = computed(() => String(route.params.appId || ''));

/** 详情（清单 + 模块证据一次拿全） */
const app = ref<AppDetail | null>(null);
/** 首次加载（刷新时不清空页面，避免整页闪一下白） */
const loading = ref(false);
/** 首屏失败信息 */
const error = ref('');

/** 正在执行的写操作（同时只有一个） */
const busy = ref<'disable' | 'uninstall' | 'install' | ''>('');
/** 就地错误（贴在危险分区，失败不做乐观更新） */
const opError = ref('');

/** 编辑弹窗承载的应用；null = 关闭 */
const editApp = ref<AppDetail | null>(null);

/* ── 口径 ───────────────────────────────────────────────────── */

const status = computed(() => (app.value ? appStatusOf(app.value) : 'enabled'));
const builtin = computed(() => app.value?.builtin ?? false);
const visual = computed(() => appVisual(app.value?.appId ?? ''));
const metrics = computed(() => (app.value ? metricsOf(app.value, t) : []));
const apiStat = computed(() => (app.value ? apisOf(app.value) : { total: 0, disabled: 0 }));
const canEdit = computed(() => (app.value ? canAct(app.value, 'edit') : false));

/** 业务版本展示：缺失 / 0 显示占位，纯整数补 v 前缀（semver 原样） */
const versionLabel = computed(() => {
  const raw = app.value?.appVersion;
  if (raw == null || raw === '') return '—';
  const text = String(raw);
  return text === '0' ? '—' : /^\d+$/.test(text) ? `v${text}` : text;
});

/** 准入摘要：内置应用不进会话准入，写清"为什么不显示"而不是留个空白 */
const accessText = computed(() => {
  const a = app.value;
  if (!a) return '—';
  if (a.builtin) return t('内置应用不走会话准入');
  return accessSummary(a, t);
});

/**
 * 四类源码挂载点
 *
 * 🔴 后端目前**不下发** `modules`（`AppDetail.modules` 只是类型里留了位），所以这里
 *    展示的是约定路径 —— 它本身就是证据：「源码还在 `app/<id>`」。哪天后端补上真实
 *    路径，再加一行旁注即可，不要为了一个永远为空的字段写分支。
 */
const modulePaths = computed(() => {
  const id = app.value?.appId ?? '';
  return [
    { key: 'app', label: t('应用配置'), path: `app/${id}` },
    { key: 'api', label: t('接口清单'), path: `api/${id}` },
    { key: 'models', label: t('数据模型'), path: `models/${id}` },
    { key: 'migrations', label: t('数据库迁移'), path: `migrations/${id}` }
  ];
});

/** 应用声明的入口（`web.console.actions`，服务端已按权限过滤） */
const consoleActions = computed<AppConsoleAction[]>(() => app.value?.console?.actions ?? []);

/* ── 取数 ───────────────────────────────────────────────────── */

/**
 * 拉详情
 *
 * 失败不清空已有内容：刷新失败只留一条错误提示，页面还看得见（同 `Apps.vue` 的口径）。
 */
async function load(): Promise<void> {
  if (!appId.value) {
    error.value = t('缺少应用标识');
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    app.value = await getApp(appId.value);
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('加载失败');
  } finally {
    loading.value = false;
  }
}

/* 这一页不在 KeepAlive 白名单里（`meta.stack` 的详情页要求每次进来都是最新数据），
   所以不需要 `useActivatedRefresh`；`immediate` 顺便替掉 onMounted。 */
watch(appId, () => void load(), { immediate: true });

/**
 * 写操作成功：重新取详情 + 失效应用目录缓存
 *
 * 🔴 必须失效 `app:` 前缀的短时缓存：角色页的「数据范围 → 应用」下拉缓存了应用目录，
 *    这里改了名字 / 状态后不清，60 秒内那一边还是旧清单。
 */
function onChanged(): void {
  invalidateCache('app:');
  void load();
}

/* ── 跳转 ───────────────────────────────────────────────────── */

/** 接口开关（真路由页，可深链 / 返回） */
function goApis(): void {
  if (!appId.value) return;
  void router.push({ name: 'system-app-apis', params: { appId: appId.value } });
}

/** 进入该应用自带的管理控制台（容器页，iframe 或跳转由服务端决定） */
function goConsole(): void {
  if (!appId.value) return;
  void router.push({ name: 'system-app-console', params: { appId: appId.value } });
}

/**
 * 应用前端入口的**绝对**地址
 *
 * 🔴 用 `location.origin` 拼，**不读任何「站点域名」配置**：
 *    · 现在用 IP 访问（`http://192.168.1.5:3000`）→ `http://192.168.1.5:3000/vault/`；
 *    · 将来绑了域名（`https://vault.example.com`）→ 同一份数据自动变成
 *      `https://vault.example.com/vault/`，**不用改一行配置、也不用重新部署**。
 *
 * 分工是刻意的：**路径归服务端**（`app.web.url` 来自挂载表，做过前缀归一与去重）、
 * **主机归浏览器**（`location.origin` 天然等于"用户这次是怎么进来的"）。
 * 任何一端自己拼都会有破绽：后端拼 host 就得知道域名（换域名/加反代立刻错），
 * 前端拼路径就得抄一遍前缀（挂载点一改就漂移）。
 *
 * @returns {string} 绝对 URL；不可打开时为空串
 */
const appWebUrl = computed(() => {
  const entry = app.value?.web;
  if (!entry?.available || !entry.url) return '';
  try {
    return new URL(entry.url, window.location.origin).toString();
  } catch {
    /* `url` 不是合法路径时宁可不出入口，也不要给出一个点了 404 的按钮 */
    return '';
  }
});

/** 应用入口卡片是否该出现（前端页面 / 控制台 / 应用自带动作，任一有就显示） */
const hasEntry = computed(
  () => Boolean(appWebUrl.value) || Boolean(app.value?.console?.reachable) || consoleActions.value.length > 0
);

/**
 * 新标签打开应用前端
 *
 * 🔴 `noopener,noreferrer` 不能省：`/vault` 与后台同源，被打开的页面能通过
 * `window.opener` 反向操作这一页（拿去 cookie 之外的 DOM 信息、甚至跳转整页）。
 * 同源页面之间 `noopener` 依然生效，它不是"跨域才需要"的东西。
 */
function openApp(): void {
  const url = appWebUrl.value;
  if (!url) return;
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * 图标白名单 → lucide 组件
 *
 * 🔴 后端只下发**名字**（`shield` / `list` …），不下发 SVG：把任意标记塞进平台页面
 *    等于给每个装控制台的应用开一个跨应用 XSS 口子。名字不在表里时回落 `AppWindow`
 *    —— 未知图标要降级，不能让整个分区渲染失败。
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

/**
 * 执行应用声明的入口
 *
 * 🔴 只有两种去处，平台**不支持**「直接执行」类动作：详情页直接调写接口会绕过应用
 *    页面里的二次确认、字段校验与审批链。
 * 🔴 `to` 是控制台内相对路径（`/rules`），拆成 `section` 路由参数交给容器页拼到入口
 *    基址后面；前缀由服务端挂载表决定，前端不自己拼。
 */
function runAction(action: AppConsoleAction): void {
  if (action.url) {
    window.open(action.url, '_blank', 'noopener,noreferrer');
    return;
  }
  const section = action.to
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean);
  void router.push({ name: 'system-app-console', params: { appId: appId.value, section } });
}

/* ── 危险操作：全部复用同一套 action + 失败不乐观更新 ─────────── */

async function doDisable(): Promise<void> {
  const a = app.value;
  if (!a || busy.value || !canAct(a, 'disable') || status.value === 'disabled') return;
  busy.value = 'disable';
  opError.value = '';
  const res = await actions.setStatus(a, 'disabled');
  busy.value = '';
  if (res.cancelled) return; // 取消不是失败：不弹错误，也不当作成功
  if (!res.ok) {
    opError.value = res.message || t('停用失败');
    return;
  }
  onChanged();
}

async function doUninstall(): Promise<void> {
  const a = app.value;
  if (!a || busy.value || !canAct(a, 'uninstall')) return;
  busy.value = 'uninstall';
  opError.value = '';
  const res = await actions.uninstall(a);
  busy.value = '';
  if (res.cancelled) return;
  if (!res.ok) {
    opError.value = res.message || t('卸载失败');
    return;
  }
  onChanged();
}

async function doInstall(): Promise<void> {
  const a = app.value;
  if (!a || busy.value || !canAct(a, 'install')) return;
  busy.value = 'install';
  opError.value = '';
  const res = await actions.install({
    appId: a.appId,
    name: a.name,
    description: a.description,
    builtin: a.builtin
  });
  busy.value = '';
  if (!res.ok) {
    opError.value = res.message || t('安装失败');
    return;
  }
  onChanged();
}

/** 打开编辑弹窗（编辑是弹窗，因为它是"改两个字段"的一次性动作，不值得占一页） */
function openEdit(): void {
  if (!app.value || busy.value) return;
  editApp.value = app.value;
}
</script>

<template>
  <div class="appd" :class="{ 'appd--desktop': device !== 'mobile' }">
    <!-- 首屏失败 / 缺参数：整块提示，不渲染空壳 -->
    <section v-if="error && !app" class="panel appd-state">
      <AlertTriangle :size="22" class="appd-state__ico" aria-hidden="true" />
      <p class="appd-state__title">{{ t('打开应用详情失败') }}</p>
      <p class="appd-state__desc">{{ error }}</p>
      <div class="appd-state__acts">
        <button class="btn btn--sm" type="button" @click="load">{{ t('重试') }}</button>
        <button class="btn btn--sm" type="button" @click="router.push({ name: 'system-app' })">
          {{ t('返回应用列表') }}
        </button>
      </div>
    </section>

    <section v-else-if="!app" class="panel appd-state">
      <p class="appd-state__desc">{{ t('正在加载应用详情…') }}</p>
    </section>

    <template v-else>
      <!-- 页头：图标 + 名称 + appId / 状态 + 编辑 / 刷新 -->
      <header class="appd-head">
        <span
          class="appd-head__ico"
          :class="{ 'is-off': status === 'disabled' }"
          :style="{ '--app-tone': visual.toneVar }"
          aria-hidden="true"
        >
          <component :is="visual.icon" :size="20" />
        </span>
        <div class="appd-head__text">
          <h1 class="appd-head__name">{{ app.name }}</h1>
          <p class="appd-head__sub">
            <span class="mono">{{ app.appId }}</span>
            <AppStateTag :state="status" :pending="!!app.pendingRestart" :size="13" />
            <AppStateTag v-if="builtin" state="builtin" :size="13" />
          </p>
        </div>
        <div class="appd-head__acts">
          <button
            v-if="canEdit"
            class="btn btn--sm"
            type="button"
            :disabled="!!busy"
            :aria-label="t('编辑') + app.name"
            @click="openEdit"
          >
            <Pencil :size="14" aria-hidden="true" />
            {{ t('编辑') }}
          </button>
          <button
            class="btn btn--ghost btn--sm"
            type="button"
            :disabled="loading"
            :aria-label="t('刷新')"
            @click="load"
          >
            <RefreshCw :size="16" :class="{ 'is-spinning': loading }" aria-hidden="true" />
          </button>
        </div>
      </header>

      <!-- 四个统计量：只有"量"，没有入口，所以整块不可点 -->
      <ul class="appd-stats">
        <li v-for="metric in metrics" :key="metric.key" class="appd-stat" :class="{ 'is-zero': metric.value === 0 }">
          <span class="appd-stat__n mono">{{ metric.value }}</span>
          <span class="appd-stat__k">{{ metric.label }}</span>
        </li>
      </ul>

      <div class="appd__cols">
        <div class="appd__col">
          <!-- ① 基本信息 -->
          <section class="appd-card">
            <h2 class="appd-card__title">{{ t('基本信息') }}</h2>
            <div class="appd-rows">
              <div class="appd-row appd-row--block">
                <span class="appd-row__k">{{ t('说明') }}</span>
                <p class="appd-row__desc">{{ app.description || t('暂无说明') }}</p>
              </div>
              <div class="appd-row">
                <span class="appd-row__k">{{ t('版本号') }}</span>
                <span class="appd-row__v mono">{{ versionLabel }}</span>
              </div>
              <div class="appd-row">
                <span class="appd-row__k">{{ t('权限命名空间') }}</span>
                <span class="appd-row__v mono">{{ app.permissionAppId }}</span>
              </div>
              <div class="appd-row">
                <span class="appd-row__k">{{ t('默认角色') }}</span>
                <span class="appd-row__v mono">{{ builtin ? '—' : app.defaultRole || '—' }}</span>
              </div>
            </div>
          </section>

          <!-- ② 接口：这一行是真能跳的，所以带箭头 -->
          <section class="appd-card">
            <h2 class="appd-card__title">{{ t('接口') }}</h2>
            <div class="appd-rows">
              <button
                class="appd-row appd-row--link"
                type="button"
                :aria-label="t('打开') + app.name + t('的接口开关')"
                @click="goApis"
              >
                <span class="appd-row__k">
                  <SlidersHorizontal :size="15" aria-hidden="true" />
                  {{ t('接口设置') }}
                </span>
                <span class="appd-row__v">
                  {{ apiStat.total }} {{ t('条') }} · {{ t('关闭') }} {{ apiStat.disabled }}
                </span>
                <ChevronRight class="appd-row__chev" :size="16" aria-hidden="true" />
              </button>
            </div>
          </section>

          <!-- ③ 应用入口：前端页面 + 控制台 + `web.console.actions`，服务端已过滤，前端不判权限 -->
          <section v-if="hasEntry" class="appd-card">
            <h2 class="appd-card__title">
              {{ t('应用入口') }}
              <span class="appd-card__note">{{ t('由挂载点声明') }}</span>
            </h2>
            <div class="appd-rows">
              <!--
                前端页面：`web.enabled === true` 的主挂载点。
                右侧显示的是**拼好的绝对地址**，因为用户来这里就是想确认"到底会打开哪个地址"——
                用 IP 打开后台时它显示 IP、用域名打开时它显示域名，一眼能看出自动匹配对不对。
              -->
              <button
                v-if="app.web?.available"
                class="appd-row appd-row--link"
                type="button"
                :aria-label="t('打开') + app.name + t('的前端页面')"
                @click="openApp"
              >
                <span class="appd-row__k">
                  <ExternalLink :size="15" aria-hidden="true" />
                  {{ t('打开应用') }}
                </span>
                <span class="appd-row__v mono">{{ appWebUrl }}</span>
                <ArrowUpRight class="appd-row__chev" :size="16" aria-hidden="true" />
              </button>
              <button
                v-if="app.console?.reachable"
                class="appd-row appd-row--link"
                type="button"
                @click="goConsole"
              >
                <span class="appd-row__k">
                  <AppWindow :size="15" aria-hidden="true" />
                  {{ app.console?.label || t('进入控制台') }}
                </span>
                <ChevronRight class="appd-row__chev" :size="16" aria-hidden="true" />
              </button>
              <button
                v-for="action in consoleActions"
                :key="action.id"
                class="appd-row appd-row--link"
                type="button"
                :aria-label="action.label"
                @click="runAction(action)"
              >
                <span class="appd-row__k">
                  <component :is="actionIcon(action)" :size="15" aria-hidden="true" />
                  {{ action.label }}
                </span>
                <component :is="action.url ? ArrowUpRight : ChevronRight" class="appd-row__chev" :size="16" aria-hidden="true" />
              </button>
            </div>
          </section>

          <!-- ④ 登录准入 -->
          <section class="appd-card">
            <h2 class="appd-card__title">{{ t('登录准入') }}</h2>
            <div class="appd-rows">
              <div class="appd-row appd-row--block">
                <span class="appd-row__k">{{ t('准入条件') }}</span>
                <p class="appd-row__desc">{{ accessText }}</p>
              </div>
            </div>
          </section>

          <!-- ⑤ 部署：域名与安装时间 -->
          <section class="appd-card">
            <h2 class="appd-card__title">{{ t('部署') }}</h2>
            <div class="appd-rows">
              <div class="appd-row appd-row--block">
                <span class="appd-row__k">{{ t('域名') }}</span>
                <p v-if="app.hosts?.length" class="appd-row__desc">
                  <span v-for="host in app.hosts" :key="host" class="appd-host mono">{{ host }}</span>
                </p>
                <p v-else class="appd-row__desc appd-row__desc--muted">{{ t('不限域名') }}</p>
              </div>
              <div v-if="app.installedAt" class="appd-row">
                <span class="appd-row__k">{{ t('安装时间') }}</span>
                <span class="appd-row__v mono">{{ app.installedAt }}</span>
              </div>
            </div>
          </section>
        </div>

        <div class="appd__col">
          <!-- ⑥ 模块构成：禁用态照样显示路径证据（这是"源码还在"的凭据） -->
          <section class="appd-card">
            <h2 class="appd-card__title">
              {{ t('模块构成') }}
              <span class="appd-card__note">{{ t('源码挂载点 · 与运行状态无关') }}</span>
            </h2>
            <div class="appd-rows">
              <div v-for="m in modulePaths" :key="m.key" class="appd-row">
                <span class="appd-row__k">{{ m.label }}</span>
                <span class="appd-row__v mono">{{ m.path }}</span>
              </div>
            </div>
          </section>

          <!-- ⑦ 危险操作：红字行，全部走全局 ConfirmHost（含手打 appId 的卸载） -->
          <section class="appd-card appd-card--danger">
            <h2 class="appd-card__title appd-card__title--danger">{{ t('危险操作') }}</h2>

            <template v-if="builtin">
              <div class="appd-rows">
                <p class="appd-danger__note">
                  <LockKeyhole :size="14" aria-hidden="true" />
                  {{ t('平台内置应用不可停用 / 卸载') }}
                </p>
              </div>
            </template>

            <template v-else-if="status === 'uninstalled'">
              <p class="appd-danger__desc">{{ t('该应用已卸载，源码与数据均保留，可重新安装恢复。') }}</p>
              <div class="appd-rows">
                <button
                  class="appd-row appd-row--link appd-row--primary"
                  type="button"
                  :disabled="!!busy || !canAct(app, 'install')"
                  :title="lockReason(app, 'install', t)"
                  :aria-label="t('安装') + app.name"
                  @click="doInstall"
                >
                  <span class="appd-row__k">
                    <PackagePlus :size="15" aria-hidden="true" />
                    {{ t('安装此应用') }}
                  </span>
                  <span v-if="busy === 'install'" class="appd-row__v">{{ t('处理中…') }}</span>
                </button>
              </div>
              <p v-if="opError" class="appd-danger__error" role="alert">{{ opError }}</p>
            </template>

            <template v-else>
              <p class="appd-danger__desc">{{ t('停用与卸载均需二次确认；重启后生效，数据保留。') }}</p>
              <div class="appd-rows">
                <button
                  class="appd-row appd-row--link appd-row--danger"
                  type="button"
                  :disabled="!!busy || !canAct(app, 'disable') || status === 'disabled'"
                  :title="status === 'disabled' ? t('该应用已处于禁用状态') : lockReason(app, 'disable', t)"
                  :aria-label="t('停用') + app.name"
                  @click="doDisable"
                >
                  <span class="appd-row__k">
                    <Power :size="15" aria-hidden="true" />
                    {{ t('停用') }}
                  </span>
                  <span class="appd-row__v">{{ busy === 'disable' ? t('处理中…') : t('接口不再加载') }}</span>
                  <ChevronRight class="appd-row__chev" :size="16" aria-hidden="true" />
                </button>
                <button
                  class="appd-row appd-row--link appd-row--danger"
                  type="button"
                  :disabled="!!busy || !canAct(app, 'uninstall')"
                  :title="lockReason(app, 'uninstall', t)"
                  :aria-label="t('卸载') + app.name"
                  @click="doUninstall"
                >
                  <span class="appd-row__k">
                    <Trash2 :size="15" aria-hidden="true" />
                    {{ t('卸载') }}
                  </span>
                  <span class="appd-row__v">{{ busy === 'uninstall' ? t('处理中…') : t('数据与源码保留') }}</span>
                  <ChevronRight class="appd-row__chev" :size="16" aria-hidden="true" />
                </button>
              </div>
              <p v-if="opError" class="appd-danger__error" role="alert">{{ opError }}</p>
            </template>
          </section>
        </div>
      </div>
    </template>

    <!-- 编辑弹窗：`AppEditDialog` 自带遮罩与焦点陷阱，放在末尾与 .appd 平级 -->
    <AppEditDialog :app="editApp" @close="editApp = null" @changed="onChanged" />
  </div>
</template>

<style scoped>
.appd {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
}

/* ── 页头 ───────────────────────────────────────────────────── */
.appd-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

/* 语义色图标盒（与列表行同一条口径，见 `utils/appVisual.ts`） */
.appd-head__ico {
  --app-tone: var(--mauth-primary);
  display: grid;
  place-items: center;
  flex: none;
  width: 42px;
  height: 42px;
  border-radius: var(--mauth-radius-md);
  background: color-mix(in srgb, var(--app-tone) 12%, var(--mauth-surface));
  color: var(--app-tone);
}

.appd-head__ico.is-off {
  background: var(--mauth-surface-2);
  color: var(--mauth-text-faint);
}

.appd-head__text {
  display: grid;
  flex: 1 1 160px;
  gap: 3px;
  min-width: 0;
}

.appd-head__name {
  margin: 0;
  font-size: 17px;
  font-weight: 650;
  letter-spacing: -0.012em;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

.appd-head__sub {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  font-size: 11.5px;
  color: var(--mauth-text-faint);
}

.appd-head__acts {
  display: flex;
  align-items: center;
  flex: none;
  gap: 6px;
  margin-left: auto;
}

/* ── 统计量（手机 2×2 / 桌面一排四个） ───────────────────────── */
.appd-stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.appd--desktop .appd-stats {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.appd-stat {
  display: grid;
  gap: 2px;
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
}

.appd-stat__n {
  font-size: 20px;
  font-weight: 650;
  line-height: 1.1;
  color: var(--mauth-text);
}

/* 计数为 0 只降一档色，不隐藏：0 本身是排障信息（"这个应用还没建角色"） */
.appd-stat.is-zero .appd-stat__n {
  color: var(--mauth-text-faint);
  font-weight: 500;
}

.appd-stat__k {
  font-size: 11px;
  color: var(--mauth-text-faint);
}

/* ── 两栏（桌面并排 / 手机单列） ─────────────────────────────── */
.appd__cols {
  display: grid;
  gap: 12px;
}

.appd--desktop .appd__cols {
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  align-items: start;
}

.appd__col {
  display: grid;
  align-content: start;
  gap: 12px;
  min-width: 0;
}

/* ── 分节卡片 ───────────────────────────────────────────────── */
.appd-card {
  padding: 12px 14px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
}

.appd-card__title {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 7px;
  margin: 0 0 6px;
  font-size: 11.5px;
  font-weight: 620;
  letter-spacing: 0.02em;
  color: var(--mauth-text-soft);
}

.appd-card__note {
  font-size: 10.5px;
  font-weight: 400;
  color: var(--mauth-text-faint);
}

/* ── 行：只读值右对齐灰字；可跳的行才有箭头 ─────────────────── */
.appd-rows {
  display: flex;
  flex-direction: column;
}

.appd-rows > * + * {
  border-top: 1px solid var(--mauth-border);
}

.appd-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 40px;
  padding: 8px 0;
  border: 0;
  background: none;
  font: inherit;
  text-align: left;
}

.appd-row__k {
  display: flex;
  align-items: center;
  flex: none;
  gap: 7px;
  font-size: 13px;
  color: var(--mauth-text);
}

.appd-row__v {
  margin-left: auto;
  min-width: 0;
  font-size: 12.5px;
  color: var(--mauth-text-soft);
  text-align: right;
  overflow-wrap: anywhere;
}

.appd-row__chev {
  flex: none;
  color: var(--mauth-text-faint);
}

/* 可跳行：整行是按钮，悬停才给反馈（静态行不该有 hover 态，否则用户会去点） */
.appd-row--link {
  cursor: pointer;
  transition: color 0.15s;
}

.appd-row--link:hover .appd-row__k,
.appd-row--link:hover .appd-row__chev {
  color: var(--mauth-primary);
}

.appd-row--link:focus-visible {
  outline: 2px solid var(--mauth-primary);
  outline-offset: 2px;
  border-radius: var(--mauth-radius-xs);
}

.appd-row--link:disabled {
  cursor: not-allowed;
}

.appd-row--link:disabled .appd-row__k,
.appd-row--link:disabled .appd-row__v,
.appd-row--link:disabled .appd-row__chev {
  color: var(--mauth-text-faint);
}

/* 说明 / 准入 / 域名：长文本独占一行，标签在上（右对齐一长段话读不动） */
.appd-row--block {
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
}

.appd-row__desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
  overflow-wrap: anywhere;
}

.appd-row__desc--muted {
  color: var(--mauth-text-faint);
}

.appd-host {
  display: inline-block;
  margin: 0 6px 2px 0;
  padding: 1px 6px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  font-size: 11.5px;
  color: var(--mauth-text-soft);
}

/* ── 危险分区 ───────────────────────────────────────────────── */
.appd-card--danger {
  border-color: color-mix(in srgb, var(--mauth-danger) 22%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-danger) 3%, var(--mauth-surface));
}

.appd-card__title--danger {
  color: var(--mauth-danger);
}

.appd-row--danger .appd-row__k {
  color: var(--mauth-danger);
}

.appd-row--danger:disabled .appd-row__v,
.appd-row--danger:disabled .appd-row__chev {
  color: var(--mauth-text-faint);
}

.appd-row--primary .appd-row__k {
  color: var(--mauth-primary);
}

.appd-danger__desc {
  margin: 0 0 2px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
}

.appd-danger__note {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  padding: 10px 0;
  font-size: 12.5px;
  color: var(--mauth-text-soft);
}

.appd-danger__error {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--mauth-danger);
}

/* ── 四态：加载 / 失败 ──────────────────────────────────────── */
.appd-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 40px 16px;
  text-align: center;
}

.appd-state__ico {
  color: var(--mauth-warning);
}

.appd-state__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-text);
}

.appd-state__desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
}

.appd-state__acts {
  display: flex;
  gap: 8px;
  margin-top: 4px;
}

.is-spinning {
  animation: appd-spin 0.9s linear infinite;
}

@keyframes appd-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .is-spinning {
    animation: none;
  }
}
</style>

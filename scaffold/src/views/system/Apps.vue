<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 应用管理（列表页）
 *
 * === 这一页现在的职责 ===
 * 只做**目录**：谁是平台核心、谁是业务应用、谁是基础设施，各自什么运行状态。
 * 每个应用的细节（统计量 / 准入 / 域名 / 模块路径 / 停用卸载）全在二级页
 * `AppDetail.vue`（真路由 `system/app/:appId`）—— 原来是 680px 的弹窗，塞不下
 * 那八段内容，只能 body 里再套一层滚动，手机上"滚不动"的老毛病当场复现。
 *
 * === 版式 ===
 * 分节 + 通栏行（IoT 设置页那套语言）：
 *   · 节标题是灰字小标题，节尾给一句注释（iOS 的 footer caption，不是标题副文案）；
 *   · 应用行 = 图标 + 名称 / appId + （桌面）量条 + 状态胶囊 + 箭头；
 *   · 右侧**只留一枚状态胶囊**：内置与否由分组本身表达（「平台能力」整组都是内置），
 *     再叠一枚「内置」只会让每行两枚胶囊抢同一块位置；
 *   · 箭头 = "点了会进下一页"。本页每一行都真能跳，所以都有箭头。
 *
 * === 为什么两端同一套 DOM ===
 * 手机与桌面只差三处：页头标题（手机上外壳顶栏已经写了，见 `PersonalPage.vue` 同款
 * 做法）、量条要不要显示、统计口径要不要铺开。全用 `device` 判，不写第二条版式 ——
 * 两份实现迟早漂移成"手机能点、桌面点不动"。
 *
 * === 为什么不走 `<ThemeView>` ===
 * 这是运维清单，行与行之间是数据关系，不需要按主题包 × 设备各写一份版式。
 * 代价是自己写一点 scoped 样式（本文件底部）。
 *
 * @author yijiu2025
 * @since 2026-11-21
 */
import { computed, defineAsyncComponent, onActivated, onMounted, ref } from 'vue';
import {
  AlertTriangle,
  BookOpen,
  ChevronRight,
  KeyRound,
  LayoutGrid,
  RefreshCw,
  RotateCw,
  Search,
  UploadCloud
} from 'lucide-vue-next';
import { listApps, type AppOverview } from '@/api/system';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { useRouter } from 'vue-router';
import { useConfirmStore } from '@/stores/confirm';
import { useAuthStore } from '@/stores/auth';
import AppStateTag from '@/components/business/AppStateTag.vue';

/** 导入弹窗只在超管点击时加载，不进应用列表首屏 chunk */
const AppImportDialog = defineAsyncComponent(() => import('@/components/business/AppImportDialog.vue'));
import { useAppActions, pendingCountOf } from '@/composables/useAppActions';
import { invalidateCache } from '@/utils/requestCache';
import { apisOf, appStatusOf, metricsOf } from '@/utils/appMeta';
import { appVisual } from '@/utils/appVisual';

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
/** 加载中：首次与刷新共用（刷新不清空列表，避免闪一下空白） */
const loading = ref(false);
/** 首屏失败信息（刷新失败只轻提示，不把已有列表擦掉） */
const error = ref('');
/** 搜索词：命中 appId / 名称 */
const keyword = ref('');
/** 手机端搜索框是否展开（桌面上搜索框常驻页头，不受它控制） */
const searchOpen = ref(false);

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

/** 导入弹窗是否打开 */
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

/**
 * 回到这一页时重新取数
 *
 * 🔴 **不用 `useActivatedRefresh`**：那个 composable 的判据是「query 变了才重取」，
 *    它假设回来的路上没人动过这份数据。但本页的子路由（`system/app/:appId` 详情）
 *    能停用、卸载、改名字 —— 缓存里的旧 `status` 会让用户以为"我刚点的停用没生效"，
 *    甚至以为按钮坏了。原先是弹窗，靠 `@changed` 即时刷新躲过了这个问题；改成整页
 *    子路由之后必须显式补上。
 * 🔴 首屏由 `onMounted` 取，`onActivated` 首挂载也会触发一次，所以用 `entered` 跳过
 *    第一回，避免进页面就打两次同一个接口。
 * 🔴 刷新不清空 `apps`：`loading` 只驱动按钮转圈，列表保持原样（否则每回一次就白闪）。
 */
let entered = false;
onActivated(() => {
  if (!entered) {
    entered = true;
    return;
  }
  void load().catch(() => undefined);
});

/* ── 二级页入口 ─────────────────────────────────────────────── */

/**
 * 打开某应用的详情
 *
 * 🔴 走真路由而不是弹窗：详情要点进去看八段内容，弹窗装不下；而且真路由能深链、
 *    能按返回键回到这份清单（`meta.stack` ⇒ 外壳把汉堡换成返回箭头）。
 * 🔴 编辑不再从列表进：编辑的上下文（名称 / 说明 / 状态）在详情页全都在，从列表
 *    直接开编辑会让"我改的是哪个应用"只能靠弹窗标题认。
 */
function openDetail(app: AppOverview): void {
  void router.push({ name: 'system-app-detail', params: { appId: app.appId } });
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

/* ── 应用包导入（单例弹窗） ─────────────────────────────────── */

function openImport(): void {
  if (!canImport.value) return;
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
</script>

<template>
  <div>
    <!-- 页头：手机上标题已经在外壳顶栏（同 `PersonalPage.vue` 的做法），这里只留计数与动作 -->
    <header class="apps-head">
      <h2 v-if="device !== 'mobile'" class="page__title">{{ t('应用管理') }}</h2>
      <p class="apps-head__sub">
        {{ t('共') }}<b class="mono">{{ countText }}</b>{{ t('个') }}
        <span v-if="pendingCount > 0" class="apps-head__pending">· {{ pendingCount }}{{ t('项待重启') }}</span>
      </p>
      <div class="apps-head__acts">
        <input
          v-if="device !== 'mobile'"
          v-model="keyword"
          class="input apps-head__search"
          type="search"
          :placeholder="t('搜索应用标识或名称')"
          :aria-label="t('搜索应用')"
        />
        <button
          v-if="device === 'mobile'"
          class="btn btn--ghost btn--sm"
          type="button"
          :aria-expanded="searchOpen"
          :aria-label="t('搜索应用')"
          @click="searchOpen = !searchOpen"
        >
          <Search :size="17" aria-hidden="true" />
        </button>
        <button
          class="btn btn--sm apps-head__import"
          type="button"
          :disabled="!canImport"
          :title="canImport ? t('导入签名应用安装包') : t('仅超级管理员可导入')"
          :aria-label="t('导入应用')"
          @click="openImport"
        >
          <UploadCloud :size="15" aria-hidden="true" />
          <span v-if="device !== 'mobile'">{{ t('导入应用') }}</span>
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

    <!-- 手机端搜索：默认收起，点页头的放大镜展开（桌面上搜索框常驻页头） -->
    <div v-if="device === 'mobile' && searchOpen" class="apps-search">
      <input
        v-model="keyword"
        class="input"
        type="search"
        :placeholder="t('搜索应用标识或名称')"
        :aria-label="t('搜索应用')"
      />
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

    <!-- 四态：失败 / 加载 / 空 -->
    <section v-if="error && apps.length === 0" class="panel apps__state">
      <p class="apps__state-title">{{ t('加载失败') }}</p>
      <p class="apps__state-desc">{{ error }}</p>
      <button class="btn btn--sm" type="button" @click="load">{{ t('重试') }}</button>
    </section>

    <section v-else-if="loading && apps.length === 0" class="panel apps__state">
      <p class="apps__state-desc">{{ t('正在加载应用清单…') }}</p>
    </section>

    <section v-else-if="filtered.length === 0" class="panel apps__state">
      <LayoutGrid :size="22" class="apps__state-ico" aria-hidden="true" />
      <p class="apps__state-desc">{{ apps.length === 0 ? t('还没有登记任何应用') : t('没有匹配的应用') }}</p>
      <button v-if="keyword.trim()" class="btn btn--sm" type="button" @click="keyword = ''">
        {{ t('清空搜索') }}
      </button>
    </section>

    <div v-else class="apps-list">
      <section v-for="group in appGroups" :key="group.key" class="apps-sec">
        <header class="apps-sec__head">
          <span class="apps-sec__label">{{ group.label }}</span>
          <span class="apps-sec__n mono">{{ group.apps.length }}</span>
        </header>

        <div v-if="group.apps.length > 0" class="apps-sec__rows">
          <button
            v-for="app in group.apps"
            :key="app.appId"
            class="approw"
            type="button"
            :aria-label="t('查看') + ' ' + app.name + ' ' + t('应用详情')"
            @click="openDetail(app)"
          >
            <span
              class="approw__ico"
              :class="{ 'is-off': appStatusOf(app) === 'disabled' }"
              :style="{ '--app-tone': appVisual(app.appId).toneVar }"
              aria-hidden="true"
            >
              <component :is="appVisual(app.appId).icon" :size="18" />
            </span>
            <span class="approw__main">
              <span class="approw__name">{{ app.name }}</span>
              <span class="approw__id mono">{{ app.appId }}</span>
            </span>
            <!--
              量条只在桌面出现：手机一行只有 390px，塞进去必然折成两行、把名称压成
              「后台管…」。手机上这些数字进二级页看，列表页只回答"有哪些应用、什么状态"。
            -->
            <span v-if="device !== 'mobile'" class="approw__meta">
              <!-- 命名空间与应用标识不同才显示：相同时写两遍 "admin admin" 是纯噪音 -->
              <span v-if="app.permissionAppId !== app.appId" class="approw__ns mono" :title="t('权限命名空间')">
                {{ app.permissionAppId }}
              </span>
              <span class="approw__nums">
                <span
                  v-for="metric in appMetrics(app)"
                  :key="metric.key"
                  class="approw__num"
                  :class="{ 'is-zero': metric.value === 0 }"
                >
                  {{ metric.label }} <b class="mono">{{ metric.value }}</b>
                </span>
                <span class="approw__num" :class="{ 'is-zero': apisOf(app).total === 0 }">
                  {{ t('接口') }} <b class="mono">{{ apisOf(app).total }}</b>
                </span>
              </span>
            </span>
            <AppStateTag :state="appStatusOf(app)" :pending="!!app.pendingRestart" :size="12" />
            <ChevronRight class="approw__chev" :size="16" aria-hidden="true" />
          </button>
        </div>

        <!--
          「业务应用」空组：不整段隐藏，而是给一句"这里还没有东西" + 导入入口。
          直接隐藏的结局是管理员在页面上找不到「自建应用」的落点，只会以为平台不支持。
        -->
        <div v-else class="apps-sec__empty">
          <p class="apps-sec__empty-text">
            {{ t('还没有业务应用。导入后即可在这里配置角色、菜单，并授权给用户。') }}
          </p>
          <button class="btn btn--sm" type="button" :disabled="!canImport" :title="canImport ? '' : t('仅超级管理员可导入')" @click="openImport">
            <UploadCloud :size="14" aria-hidden="true" /> {{ t('导入应用') }}
          </button>
        </div>

        <!-- 节尾注释：放在列表下面当图例（放在标题旁会把标题挤成一长条） -->
        <p class="apps-sec__note">{{ group.note }}</p>
      </section>

      <!-- 管理工具：三个入口下沉成通栏行，不再占页头也不占底部固定栏 -->
      <section v-if="canManageApps" class="apps-sec">
        <header class="apps-sec__head">
          <span class="apps-sec__label">{{ t('管理工具') }}</span>
        </header>
        <div class="apps-sec__rows">
          <button class="approw" type="button" @click="goAppKeys">
            <span class="approw__ico approw__ico--plain" aria-hidden="true">
              <KeyRound :size="17" />
            </span>
            <span class="approw__main">
              <span class="approw__name">{{ t('密钥管理') }}</span>
              <span class="approw__id">{{ t('应用包签名与验签公钥') }}</span>
            </span>
            <ChevronRight class="approw__chev" :size="16" aria-hidden="true" />
          </button>
          <button class="approw" type="button" @click="goAppDevGuide">
            <span class="approw__ico approw__ico--plain" aria-hidden="true">
              <BookOpen :size="17" />
            </span>
            <span class="approw__main">
              <span class="approw__name">{{ t('开发指南') }}</span>
              <span class="approw__id">{{ t('打包规范、开发要求与工具包') }}</span>
            </span>
            <ChevronRight class="approw__chev" :size="16" aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>

    <!-- 弹窗与内容区平级（panel / modal / overflow 容器都会裁切内部弹窗） -->
    <AppImportDialog
      :open="importOpen"
      :restart-supported="restartSupported"
      @close="importOpen = false"
      @changed="onImportChanged"
      @restart="onImportRestart"
      @open-keys="goAppKeys"
      @open-guide="goAppDevGuide"
    />

    <p class="sr-only" aria-live="polite">{{ liveMessage }}</p>
  </div>
</template>

<style scoped>
/* ── 页头 ───────────────────────────────────────────────────── */
.apps-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-bottom: 14px;
}

.apps-head__sub {
  display: flex;
  align-items: baseline;
  gap: 2px;
  margin: 0;
  color: var(--mauth-text-soft);
  font-size: 13px;
}

.apps-head__sub b {
  color: var(--mauth-text);
  font-weight: 620;
}

.apps-head__pending {
  color: var(--mauth-warning);
}

.apps-head__acts {
  display: flex;
  align-items: center;
  flex: none;
  gap: 6px;
  margin-left: auto;
}

.apps-head__search {
  width: 220px;
  min-width: 0;
}

/* 手机端搜索行（点页头的放大镜展开） */
.apps-search {
  margin-bottom: 12px;
}

.apps-search .input {
  width: 100%;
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

/* ── 分节：标题 / 行组 / 节尾注释 ─────────────────────────────── */
.apps-list {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.apps-sec {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.apps-sec__head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 0 2px;
}

.apps-sec__label {
  color: var(--mauth-text-soft);
  font-size: 12px;
  font-weight: 620;
  letter-spacing: 0.01em;
}

.apps-sec__n {
  color: var(--mauth-text-faint);
  font-size: 11px;
}

/* 一组行 = 一张圆角卡；行之间用内描边分隔，最后一行不画 */
.apps-sec__rows {
  overflow: hidden;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
}

.apps-sec__rows > * + * {
  border-top: 1px solid var(--mauth-border);
}

.apps-sec__note {
  margin: 2px 0 0;
  padding: 0 2px;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  line-height: 1.55;
}

.apps-sec__empty {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 16px 14px;
  border: 1px dashed var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface-2);
}

.apps-sec__empty-text {
  flex: 1 1 220px;
  margin: 0;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.6;
}

/* ── 通栏应用行 ─────────────────────────────────────────────── */
.approw {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-width: 0;
  padding: 11px 12px;
  border: 0;
  background: none;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.15s;
}

.approw:hover {
  background: var(--mauth-hover);
}

.approw:focus-visible {
  outline: 2px solid var(--mauth-primary);
  outline-offset: -2px;
}

/*
 * 语义色图标盒：底色 = 语义色 12% 混入表面色，图标本身用该语义色。
 * 禁用态只把图标盒降到 faint，绝不给整行加 opacity（会连带弱化文字）。
 */
.approw__ico {
  --app-tone: var(--mauth-primary);
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--app-tone) 12%, var(--mauth-surface));
  color: var(--app-tone);
}

.approw__ico.is-off {
  background: var(--mauth-surface-2);
  color: var(--mauth-text-faint);
}

/* 管理工具的图标与"应用标识"无关，用中性底，避免看起来像某个应用的语义色 */
.approw__ico--plain {
  background: var(--mauth-surface-2);
  color: var(--mauth-text-soft);
}

.approw__main {
  display: grid;
  flex: 1 1 auto;
  gap: 1px;
  min-width: 0;
}

.approw__name {
  overflow: hidden;
  color: var(--mauth-text);
  font-size: 13.5px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.approw__id {
  overflow: hidden;
  color: var(--mauth-text-faint);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 桌面量条：命名空间 + 四格计数 + 接口数，等基线排一行 */
.approw__meta {
  display: flex;
  align-items: baseline;
  flex: none;
  gap: 12px;
  min-width: 0;
}

.approw__ns {
  max-width: 120px;
  padding: 1px 6px;
  overflow: hidden;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-soft);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.approw__nums {
  display: flex;
  align-items: baseline;
  gap: 12px;
}

.approw__num {
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  white-space: nowrap;
}

.approw__num b {
  margin-left: 2px;
  color: var(--mauth-text);
  font-weight: 620;
}

/* 计数为 0 只降一档色，不隐藏：0 本身是排障信息（"这个应用还没建角色"） */
.approw__num.is-zero b {
  color: var(--mauth-text-faint);
  font-weight: 500;
}

.approw__chev {
  flex: none;
  color: var(--mauth-text-faint);
}

.approw:hover .approw__chev {
  color: var(--mauth-primary);
}

/* ── 四态：加载 / 失败 / 空 ─────────────────────────────────── */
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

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
import { computed, defineAsyncComponent, onMounted, ref } from 'vue';
import { AlertTriangle, LayoutGrid, RefreshCw, RotateCw, SlidersHorizontal, UploadCloud } from 'lucide-vue-next';
import { listApps, type AppOverview } from '@/api/system';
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
import { accessSummary, appStatusOf, statsOf } from '@/utils/appMeta';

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

/** 清单（接口不带分页：应用数量是个位数到十几个，前端过滤足够） */
const apps = ref<AppOverview[]>([]);
/** 加载中：首次与刷新共用（刷新不清空表格，避免闪一下空白） */
const loading = ref(false);
/** 首屏失败信息（刷新失败只轻提示，不把已有表格擦掉） */
const error = ref('');
/** 搜索词：命中 appId / 名称 */
const keyword = ref('');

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
 * 按「业务应用 / 平台内置」分组
 *
 * 守卫 / 通知 / 用户中心 / 授权中心 的 `app_id` 是权限命名空间、接口是基础设施入口，
 * 和"可以授权给业务用户的应用"不是一类东西。分组后业务应用在前，内置项收在后面并标明不可授权。
 */
const appGroups = computed(() => {
  const groups = [
    {
      key: 'business' as const,
      label: t('业务应用'),
      note: t('可授权给用户、有独立角色与菜单的应用'),
      apps: filtered.value.filter(app => !app.builtin)
    },
    {
      key: 'builtin' as const,
      label: t('平台内置'),
      note: t('认证 / 通知 / 守卫等基础设施，不作为可授权应用；仅接口开关可管'),
      apps: filtered.value.filter(app => app.builtin)
    }
  ];
  return groups.filter(group => group.apps.length > 0);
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

/* ── 弹窗入口 ───────────────────────────────────────────────── */

function openDetail(app: AppOverview): void {
  detailApp.value = app;
}

/** 从详情转编辑：先关详情再开编辑，两层弹窗不同时存在 */
function openEdit(app: AppOverview): void {
  detailApp.value = null;
  editApp.value = app;
}

/** 任一写操作成功：刷新清单 + 读屏播报（状态真值以刷新后的后端为准） */
function onChanged(): void {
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
      <div class="filterbar__actions">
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
      </div>

      <!-- 窄屏卡片：卡头状态胶囊第一位，名称是可进详情的链接式按钮 -->
      <div v-else-if="device === 'mobile'" class="apps__mobile">
        <div v-for="group in appGroups" :key="group.key" class="apps__mgroup">
          <div class="apps__mgroup-head">
            <span class="apps__group-label">{{ group.label }}</span>
            <span class="apps__group-n mono">{{ group.apps.length }}</span>
            <span class="apps__group-note">{{ group.note }}</span>
          </div>
          <div class="mlist">
            <article
              v-for="app in group.apps"
              :key="app.appId"
              class="mcard"
              :class="{ 'is-builtin': app.builtin, 'is-disabled': appStatusOf(app) === 'disabled' }"
            >
              <div class="mcard__head">
                <div class="mcard__headline">
                  <AppStateTag :state="appStatusOf(app)" :pending="!!app.pendingRestart" :size="14" />
                  <button
                    class="apps__name-btn"
                    type="button"
                    :aria-label="t('查看') + ' ' + app.name + ' ' + t('应用详情')"
                    @click="openDetail(app)"
                  >
                    {{ app.name }}
                  </button>
                  <AppStateTag v-if="app.builtin" state="builtin" :size="14" />
                </div>
                <span class="mcard__sub mono">{{ app.appId }}</span>
              </div>
              <dl class="mcard__kv">
                <div><dt>{{ t('权限命名空间') }}</dt><dd class="mono">{{ app.permissionAppId }}</dd></div>
                <div><dt>{{ t('默认角色') }}</dt><dd class="mono">{{ app.builtin ? '—' : app.defaultRole || '—' }}</dd></div>
                <div>
                  <dt>{{ t('授权数据') }}</dt>
                  <dd class="mono">{{ statsOf(app).roles }}/{{ statsOf(app).menus }}/{{ statsOf(app).codes }}/{{ statsOf(app).clients }}</dd>
                </div>
              </dl>
              <div class="mcard__foot">
                <span class="mcard__meta mono">{{ app.apis?.total ?? 0 }} {{ t('接口') }}</span>
                <button class="btn btn--ghost btn--sm" type="button" @click="goApis(app)">
                  <SlidersHorizontal :size="14" /> {{ t('接口开关') }}
                </button>
              </div>
            </article>
          </div>
        </div>
      </div>

      <!-- 宽屏表格：方案 A —— 不新增列，colgroup / colspan 保持 6 -->
      <div v-else class="table-wrap">
        <table class="table">
          <colgroup>
            <col style="width: 26%" />
            <col style="width: 14%" />
            <col style="width: 14%" />
            <col style="width: 26%" />
            <col style="width: 12%" />
            <col style="width: 8%" />
          </colgroup>
          <thead>
            <tr>
              <th>{{ t('应用') }}</th>
              <th>{{ t('权限命名空间') }}</th>
              <th>{{ t('登录准入') }}</th>
              <th :title="t('角色 / 菜单 / 权限码 / 客户端')">{{ t('授权数据') }}</th>
              <th>{{ t('默认角色') }}</th>
              <th class="col-actions">{{ t('操作') }}</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="group in appGroups" :key="group.key">
              <tr class="apps__group">
                <td colspan="6">
                  <span class="apps__group-label">{{ group.label }}</span>
                  <span class="apps__group-n mono">{{ group.apps.length }}</span>
                  <span class="apps__group-note">{{ group.note }}</span>
                </td>
              </tr>
              <tr
                v-for="app in group.apps"
                :key="app.appId"
                :class="{ 'is-builtin': app.builtin, 'is-disabled': appStatusOf(app) === 'disabled' }"
              >
                <td>
                  <!-- 顺序：名称 → 状态 → 内置 → 域名；状态胶囊与内置标签解耦，可同时出现 -->
                  <span class="apps__name-wrap">
                    <button
                      class="apps__name-btn"
                      type="button"
                      :aria-label="t('查看') + ' ' + app.name + ' ' + t('应用详情')"
                      @click="openDetail(app)"
                    >
                      {{ app.name }}
                    </button>
                    <span class="mono apps__id">{{ app.appId }}</span>
                  </span>
                  <span class="apps__state-slot">
                    <AppStateTag :state="appStatusOf(app)" :pending="!!app.pendingRestart" :size="14" />
                  </span>
                  <AppStateTag v-if="app.builtin" state="builtin" :size="14" />
                  <span v-if="app.hosts.length > 0" class="tag" :title="app.hosts.join('\n')">
                    {{ app.hosts.length }}{{ t('域名') }}
                  </span>
                </td>
                <td class="mono">{{ app.permissionAppId }}</td>
                <td>
                  <span v-if="app.builtin" class="apps__na" :title="t('内置应用不是登录入口，不走会话准入')">—</span>
                  <span
                    v-else
                    :class="['tag', app.access ? 'tag--info' : '']"
                    :title="app.access ? accessSummary(app, t) : t('任何已注册账号都能登录')"
                  >
                    {{ app.access ? t('受限') : t('不限') }}
                  </span>
                </td>
                <td>
                  <span
                    class="apps__stats"
                    :title="`${t('角色')} ${statsOf(app).roles} · ${t('菜单')} ${statsOf(app).menus} · ${t('权限码')} ${statsOf(app).codes} · ${t('客户端')} ${statsOf(app).clients}`"
                  >
                    <span class="mono">{{ statsOf(app).roles }}</span
                    ><i>{{ t('角色') }}</i> <span class="mono">{{ statsOf(app).menus }}</span
                    ><i>{{ t('菜单') }}</i> <span class="mono">{{ statsOf(app).codes }}</span
                    ><i>{{ t('权限码') }}</i> <span class="mono">{{ statsOf(app).clients }}</span
                    ><i>{{ t('客户端') }}</i>
                  </span>
                </td>
                <td class="mono">
                  <span v-if="app.builtin" class="apps__na" :title="t('内置应用没有默认角色')">—</span>
                  <template v-else>{{ app.defaultRole || '—' }}</template>
                </td>
                <td class="col-actions">
                  <!-- 操作列只放接口开关；详情/编辑入口在应用名上，不放这里 -->
                  <button
                    class="btn btn--ghost btn--sm btn--icon"
                    type="button"
                    :title="`${t('打开')} ${app.name} ${t('的接口开关')}（${app.apis?.total ?? 0} ${t('个接口')}）`"
                    :aria-label="`${t('打开')} ${app.name} ${t('的接口开关')}`"
                    @click="goApis(app)"
                  >
                    <SlidersHorizontal :size="15" />
                  </button>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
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
    />

    <p class="sr-only" aria-live="polite">{{ liveMessage }}</p>
  </div>
</template>

<style scoped>
/* 搜索框：本框架的工具条里统一用 `.input`，宽度单独给 */
.apps__search {
  width: 240px;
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

/* ── 分组行 ─────────────────────────────────────────────────── */
.apps__group > td {
  padding: 8px 14px;
  border-top: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-surface-2) 55%, var(--mauth-surface));
}

.apps__group:first-child > td {
  border-top: 0;
}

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

.apps__na {
  color: var(--mauth-text-faint);
}

/* 应用名：链接式按钮，点击进详情 */
.apps__name-wrap {
  display: inline-flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
}

.apps__name-btn {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mauth-primary);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.apps__name-btn:hover {
  text-decoration: underline;
}

.apps__id {
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}

.apps__state-slot {
  display: inline-flex;
  align-items: center;
  margin-left: 8px;
  vertical-align: middle;
}

/* 禁用态：只把行内文字降一档，胶囊自身有独立颜色声明不受继承影响；不做整体 opacity */
.is-disabled > td {
  color: var(--mauth-text-soft);
}

.is-disabled .apps__name-btn {
  color: var(--mauth-text-soft);
}

/* 授权数据：一行四项 */
.apps__stats {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  font-size: 12px;
  color: inherit;
}

.apps__stats i {
  margin-right: 14px;
  color: var(--mauth-text-faint);
  font-size: 11px;
  font-style: normal;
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

/* ── 窄屏卡片 ───────────────────────────────────────────────── */
.apps__mobile {
  display: grid;
  gap: 14px;
  padding: 12px;
}

.apps__mgroup {
  display: grid;
  gap: 8px;
}

.apps__mgroup-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

/* 卡头第一行：状态胶囊 → 应用名 → 内置标签 */
.mcard__headline {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

@media (prefers-reduced-motion: reduce) {
  .is-spinning {
    animation: none;
  }
}

@media (max-width: 760px) {
  .apps__search {
    width: 100%;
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

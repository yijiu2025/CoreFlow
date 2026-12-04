<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 应用详情弹窗（只读 + 危险操作 + 编辑入口）
 *
 * 结构四段式：身份带（head 兄弟、body 之外常驻）→ 基本信息 → 模块构成 →
 * 授权数据 → 危险操作。危险操作放在 body 末尾独立分区，上边线 + danger tint，
 * 与只读信息拉开距离 —— 卸载 / 禁用是这里唯二会改系统状态的两个按钮。
 *
 * 🔴 "禁用"是第二个入口：它与编辑弹窗的状态分段控件共用 `useAppActions().setStatus`，
 *    两处永远同一套二次确认、错误码口径与 toast。
 *
 * 🔴 危险操作一律走全局 ConfirmHost（含手打 appId 的卸载），绝不自建确认弹窗：
 *    自建的那套会在 z-index / 焦点陷阱 / danger 不聚焦确认键上与全局分叉。
 *
 * 🔴 内置应用：危险分区只显示"内置应用不可停用 / 卸载"说明，不渲染按钮。
 *    非内置但被后端判不可操作（当前应用 / 最后入口）：按钮置灰 + title 说明，不隐藏。
 *
 * 🔴 失败回滚：这里不做乐观更新，失败就保持原状态，错误贴在控件旁（role=alert），
 *    绝不显示"已成功"。操作期间 aria-busy、按钮禁用显示"处理中…"。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ArrowUpRight, LockKeyhole, PackagePlus, Power, Trash2, X } from 'lucide-vue-next';
import { getApp, type AppCandidate, type AppDetail, type AppOverview } from '@/api/system';
import { useRouter } from 'vue-router';
import { useConfirmStore } from '@/stores/confirm';
import AppStateTag from '@/components/business/AppStateTag.vue';
import { useAppActions } from '@/composables/useAppActions';
import { createFocusTrap } from '@/composables/useFocusTrap';
import { accessSummary, apisOf, appStatusOf, canAct, lockReason, statsOf } from '@/utils/appMeta';

const props = defineProps<{
  /** 要展示的应用；null = 关闭 */
  app: AppOverview | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'edit', app: AppOverview): void;
  /** 任一操作成功（状态 / 安装 / 卸载），父级据此刷新清单 */
  (e: 'changed'): void;
}>();

const router = useRouter();
const confirm = useConfirmStore();
const actions = useAppActions();

/** 详情额外数据（模块路径证据）；清单字段以 props.app 为准，刷新后即时更新 */
const detail = ref<AppDetail | null>(null);
const detailLoading = ref(false);

/** 当前进行中的动作（同时只有一个） */
const busy = ref<'disable' | 'uninstall' | 'install' | ''>('');
/** 就地错误（贴在危险分区，失败回滚后显示） */
const opError = ref('');

const status = computed(() => (props.app ? appStatusOf(props.app) : 'enabled'));
const builtin = computed(() => props.app?.builtin ?? false);

/** 业务版本展示：缺失 / 0 显示占位，纯整数补 v 前缀（semver 原样） */
const versionLabel = computed(() => {
  const raw = props.app?.appVersion;
  if (raw == null || raw === '') return '—';
  const text = String(raw);
  return text === '0' ? '—' : /^\d+$/.test(text) ? `v${text}` : text;
});

/** 四类源码挂载点：后端给了就用，没给就按约定推导 —— 禁用态同样显示这些路径证据 */
const modulePaths = computed(() => {
  const id = props.app?.appId ?? '';
  const m = detail.value?.modules;
  return [
    { key: 'app', label: t('应用配置'), path: `app/${id}`, extra: m?.app },
    { key: 'api', label: t('接口清单'), path: `api/${id}`, extra: m?.api },
    { key: 'models', label: t('数据模型'), path: `models/${id}`, extra: m?.models },
    { key: 'migrations', label: t('数据库迁移'), path: `migrations/${id}`, extra: m?.migrations }
  ];
});

/** 详情打开时拉一次模块证据；失败不阻断弹窗（清单字段已够用） */
watch(
  () => props.app?.appId,
  async appId => {
    opError.value = '';
    busy.value = '';
    if (!appId) {
      detail.value = null;
      return;
    }
    detailLoading.value = true;
    try {
      detail.value = await getApp(appId);
    } catch {
      detail.value = null;
    } finally {
      detailLoading.value = false;
    }
  },
  { immediate: true }
);

/* ── 焦点陷阱 + ESC（只关栈顶；确认框有自己的 ESC 处理） ───────── */
const panel = ref<HTMLElement | null>(null);
const trap = createFocusTrap();

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !props.app) return;
  if (confirm.pending || event.defaultPrevented) return;
  if (!trap.isTop()) return;
  void requestClose();
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  trap.deactivate();
});

watch(
  () => props.app?.appId,
  async appId => {
    if (!appId) {
      trap.deactivate();
      return;
    }
    await nextTick();
    trap.activate(panel.value);
  }
);

/** 所有关闭途径（遮罩 / X / 关闭键 / ESC）共用 */
async function requestClose(): Promise<void> {
  if (busy.value) return;
  emit('close');
}

/** 成功后回写清单并关闭弹窗（状态变了，详情身份带也要跟着刷新） */
function afterChange(): void {
  emit('changed');
  emit('close');
}

/* ── 危险操作：全部复用同一套 action + 错误回滚 ─────────────────── */

async function doDisable(): Promise<void> {
  if (!props.app || busy.value || !canAct(props.app, 'disable')) return;
  busy.value = 'disable';
  opError.value = '';
  const res = await actions.setStatus(props.app, 'disabled');
  busy.value = '';
  if (res.cancelled) return; // 取消不是失败：不弹错误，也不当作成功
  if (!res.ok) {
    opError.value = res.message || t('停用失败');
    return;
  }
  afterChange();
}

async function doUninstall(): Promise<void> {
  if (!props.app || busy.value || !canAct(props.app, 'uninstall')) return;
  busy.value = 'uninstall';
  opError.value = '';
  const res = await actions.uninstall(props.app);
  busy.value = '';
  if (res.cancelled) return;
  if (!res.ok) {
    opError.value = res.message || t('卸载失败');
    return;
  }
  afterChange();
}

async function doInstall(): Promise<void> {
  if (!props.app || busy.value || !canAct(props.app, 'install')) return;
  const candidate: AppCandidate = {
    appId: props.app.appId,
    name: props.app.name,
    description: props.app.description,
    builtin: props.app.builtin
  };
  busy.value = 'install';
  opError.value = '';
  const res = await actions.install(candidate);
  busy.value = '';
  if (!res.ok) {
    opError.value = res.message || t('安装失败');
    return;
  }
  afterChange();
}

/** 跳接口开关（真路由页，可深链 / 返回） */
function goApis(): void {
  const appId = props.app?.appId;
  if (!appId) return;
  void router.push({ name: 'system-app-apis', params: { appId } });
  emit('close');
}

function edit(): void {
  if (!props.app || busy.value) return;
  emit('edit', props.app);
}
</script>

<template>
  <div v-if="app" class="modal-mask" v-mask-close="requestClose">
    <div
      ref="panel"
      class="modal modal--md ad-dialog"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="'ad-title'"
      :aria-busy="busy ? true : undefined"
    >
      <header class="modal__head">
        <h3 id="ad-title" class="modal__title">{{ t('应用详情') }}</h3>
        <span class="tag ad-head__id mono">{{ app.appId }}</span>
        <button
          class="btn btn--ghost btn--sm btn--icon ad-close"
          type="button"
          :disabled="!!busy"
          :aria-label="t('关闭')"
          @click="requestClose"
        >
          <X :size="16" />
        </button>
      </header>

      <!-- 身份带：head 兄弟、body 之外 —— 滚 body 时"我在看谁"始终可见 -->
      <div class="ad-ident">
        <span class="ad-ident__name">{{ app.name }}</span>
        <AppStateTag :state="status" :pending="!!app.pendingRestart" :size="14" />
        <AppStateTag v-if="builtin" state="builtin" :size="14" />
      </div>

      <div class="modal__body ad-body" :aria-live="busy ? 'polite' : undefined">
        <!-- ① 基本信息 -->
        <section class="ad-block">
          <h3 class="ad-block__title">{{ t('基本信息') }}</h3>
          <dl class="ad-kv">
            <div class="is-wide">
              <dt>{{ t('说明') }}</dt>
              <dd>{{ app.description || t('暂无说明') }}</dd>
            </div>
            <div>
              <dt>{{ t('版本号') }}</dt>
              <dd class="mono">{{ versionLabel }}</dd>
            </div>
            <div>
              <dt>{{ t('权限命名空间') }}</dt>
              <dd class="mono">{{ app.permissionAppId }}</dd>
            </div>
            <div>
              <dt>{{ t('默认角色') }}</dt>
              <dd class="mono">{{ builtin ? '—' : app.defaultRole || '—' }}</dd>
            </div>
            <div>
              <dt>{{ t('登录准入') }}</dt>
              <dd>
                <span v-if="builtin" class="ad-muted">{{ t('内置应用不走会话准入') }}</span>
                <span v-else>{{ accessSummary(app, t) }}</span>
              </dd>
            </div>
            <div>
              <dt>{{ t('域名') }}</dt>
              <dd>
                <template v-if="app.hosts?.length">
                  <span v-for="host in app.hosts" :key="host" class="ad-host mono">{{ host }}</span>
                </template>
                <span v-else class="ad-muted">—</span>
              </dd>
            </div>
            <div v-if="app.installedAt">
              <dt>{{ t('安装时间') }}</dt>
              <dd class="mono">{{ app.installedAt }}</dd>
            </div>
          </dl>
        </section>

        <!-- ② 模块构成：禁用态照样显示路径证据（这是"源码还在"的凭据） -->
        <section class="ad-block">
          <h3 class="ad-block__title">
            {{ t('模块构成') }}
            <span class="ad-block__note">{{ t('源码挂载点 · 与运行状态无关') }}</span>
            <span v-if="detailLoading" class="ad-block__note">{{ t('加载中…') }}</span>
          </h3>
          <ul class="ad-modules">
            <li v-for="m in modulePaths" :key="m.key" class="ad-module">
              <span class="ad-module__label">{{ m.label }}</span>
              <code class="ad-module__path mono">{{ m.path }}</code>
              <span v-if="m.extra" class="ad-module__extra" :title="m.extra">{{ m.extra }}</span>
              <span v-else class="ad-module__extra ad-muted">{{ t('约定路径') }}</span>
            </li>
          </ul>
        </section>

        <!-- ③ 授权数据 + 接口开关入口 -->
        <section class="ad-block">
          <h3 class="ad-block__title">{{ t('授权数据') }}</h3>
          <dl class="ad-kv ad-kv--stats">
            <div>
              <dt>{{ t('角色') }}</dt>
              <dd class="mono">{{ statsOf(app).roles }}</dd>
            </div>
            <div>
              <dt>{{ t('菜单') }}</dt>
              <dd class="mono">{{ statsOf(app).menus }}</dd>
            </div>
            <div>
              <dt>{{ t('权限码') }}</dt>
              <dd class="mono">{{ statsOf(app).codes }}</dd>
            </div>
            <div>
              <dt>{{ t('客户端') }}</dt>
              <dd class="mono">{{ statsOf(app).clients }}</dd>
            </div>
            <div>
              <dt>{{ t('接口总数') }}</dt>
              <dd class="mono">{{ apisOf(app).total }}</dd>
            </div>
            <div>
              <dt>{{ t('已关闭接口') }}</dt>
              <dd class="mono">{{ apisOf(app).disabled }}</dd>
            </div>
          </dl>
          <button class="ad-apis-link" type="button" :aria-label="t('打开') + app.name + t('的接口开关')" @click="goApis">
            <ArrowUpRight :size="15" aria-hidden="true" />
            {{ t('打开接口开关') }}
          </button>
        </section>

        <!-- ④ 危险操作：body 末尾独立分区，上边线 + danger tint -->
        <section class="ad-block ad-danger">
          <h3 class="ad-block__title ad-danger__title">{{ t('危险操作') }}</h3>

          <template v-if="builtin">
            <p class="ad-danger__note">
              <LockKeyhole :size="14" aria-hidden="true" />
              {{ t('平台内置应用不可停用 / 卸载') }}
            </p>
          </template>

          <template v-else-if="status === 'uninstalled'">
            <p class="ad-danger__desc">{{ t('该应用已卸载，源码与数据均保留，可重新安装恢复。') }}</p>
            <div class="ad-danger__actions">
              <button
                class="btn ad-install-btn"
                type="button"
                :disabled="!!busy || !canAct(app, 'install')"
                :title="lockReason(app, 'install', t)"
                :aria-label="t('安装') + app.name"
                @click="doInstall"
              >
                <PackagePlus v-if="busy !== 'install'" :size="15" aria-hidden="true" />
                {{ busy === 'install' ? t('处理中…') : t('安装此应用') }}
              </button>
            </div>
            <p v-if="opError" class="ad-danger__error" role="alert">{{ opError }}</p>
          </template>

          <template v-else>
            <p class="ad-danger__desc">
              {{ t('停用与卸载均需二次确认；重启后生效，数据保留。') }}
            </p>
            <div class="ad-danger__actions">
              <button
                class="btn btn--danger"
                type="button"
                :disabled="!!busy || !canAct(app, 'uninstall')"
                :title="lockReason(app, 'uninstall', t)"
                :aria-label="t('卸载') + app.name"
                @click="doUninstall"
              >
                <Trash2 v-if="busy !== 'uninstall'" :size="15" aria-hidden="true" />
                {{ busy === 'uninstall' ? t('处理中…') : t('卸载') }}
              </button>
              <button
                class="btn"
                type="button"
                :disabled="!!busy || !canAct(app, 'disable') || status === 'disabled'"
                :title="status === 'disabled' ? t('该应用已处于禁用状态') : lockReason(app, 'disable', t)"
                :aria-label="t('停用') + app.name"
                @click="doDisable"
              >
                <Power v-if="busy !== 'disable'" :size="15" aria-hidden="true" />
                {{ busy === 'disable' ? t('处理中…') : t('停用') }}
              </button>
            </div>
            <p v-if="opError" class="ad-danger__error" role="alert">{{ opError }}</p>
          </template>
        </section>
      </div>

      <footer class="modal__foot ad-foot">
        <button class="btn" type="button" :disabled="!!busy" @click="requestClose">{{ t('关闭') }}</button>
        <button class="btn" type="button" :disabled="!!busy" :aria-label="t('编辑') + app.name" @click="edit">
          {{ t('编辑此应用') }}
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
/* 宽度由 .modal--md 统一提供（680），此处只设定位锚点，不私设宽度 */
.ad-dialog {
  position: relative;
}

.ad-close {
  margin-left: auto;
}

.ad-head__id {
  font-size: 11px;
  color: var(--mauth-text-soft);
}

/* 身份带：head 与 body 之间，body 独立滚动时它不跟着走 */
.ad-ident {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 18px;
  border-bottom: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-text) 3%, var(--mauth-surface));
}

.ad-ident__name {
  font-size: 14px;
  font-weight: 650;
  color: var(--mauth-text);
}

.ad-body {
  gap: 22px;
  padding: 22px;
}

.ad-block__title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0 0 12px;
  padding-left: 10px;
  position: relative;
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-text);
}

.ad-block__title::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  width: 3px;
  height: 13px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-primary);
  transform: translateY(-50%);
}

.ad-block__note {
  font-size: 10.5px;
  font-weight: 400;
  color: var(--mauth-text-faint);
}

/* 键值对：两列自适应，长值独占一行 */
.ad-kv {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px 18px;
  margin: 0;
}

.ad-kv > div {
  min-width: 0;
}

.ad-kv > div.is-wide {
  grid-column: 1 / -1;
}

.ad-kv dt {
  margin-bottom: 3px;
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.ad-kv dd {
  margin: 0;
  font-size: 12.5px;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

.ad-kv--stats > div {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 7px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
}

.ad-kv--stats dt {
  margin: 0;
}

.ad-kv--stats dd {
  margin-left: auto;
  font-weight: 600;
}

.ad-muted {
  color: var(--mauth-text-faint);
}

.ad-host {
  display: inline-block;
  margin-right: 8px;
  padding: 1px 5px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  font-size: 11.5px;
}

/* 模块路径：四个挂载点，字体等宽、可换行（长路径不能撑破弹窗） */
.ad-modules {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ad-module {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
}

.ad-module__label {
  flex: none;
  min-width: 70px;
  font-size: 11.5px;
  color: var(--mauth-text-soft);
}

.ad-module__path {
  font-size: 12px;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

.ad-module__extra {
  margin-left: auto;
  font-size: 11px;
  color: var(--mauth-text-faint);
  overflow-wrap: anywhere;
}

.ad-apis-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 12px;
  padding: 4px 0;
  border: 0;
  background: transparent;
  color: var(--mauth-primary);
  font-size: 12.5px;
  cursor: pointer;
}

.ad-apis-link:hover {
  text-decoration: underline;
}

/*
 * 危险分区：上边线 + 极浅危险底，和上方只读信息明显分层。
 * 🔴 不再用负 margin 贴边：窄屏时组件 CSS 里 .modal__body 的 padding 会变，
 *    负 margin 写死 22px 就会溢出被 .modal 的 overflow:hidden 裁掉。做成自带内边距的
 *    区块，宽窄屏都不越界，也就不需要再补一条 @media（守卫禁止新增裸断点）。
 */
.ad-danger {
  padding: 14px 16px;
  border: 1px solid color-mix(in srgb, var(--mauth-danger) 22%, var(--mauth-border));
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-danger) 4%, transparent);
}

.ad-danger__title::before {
  background: var(--mauth-danger);
}

.ad-danger__desc {
  margin: 0 0 12px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
}

.ad-danger__note {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: 12.5px;
  color: var(--mauth-text-soft);
}

.ad-danger__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ad-install-btn {
  color: var(--mauth-primary);
  border-color: color-mix(in srgb, var(--mauth-primary) 40%, transparent);
  background: transparent;
}

.ad-danger__error {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--mauth-danger);
}
</style>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 应用编辑弹窗（v1：只开放 name / description + 运行状态）
 *
 * === 为什么只开放这两个字段 ===
 * `access` / `default_role` 改错的后果是"后台对所有人敞开"或"谁都进不来"，
 * 它们是代码声明的基础设施，不进这个表单。`app_id` / 命名空间 / hosts 同理。
 * 只读字段用"灰化容器 + 降一档文字 + 锁形图标 + title 原因"表达，
 * 🔴 不整体降 opacity：只读恰恰是最需要读懂值的时候。
 *
 * === 身份带里的状态为什么不跟着分段控件变 ===
 * 身份带展示的是**已落库的记录态**快照；分段控件才是"这次要改成什么"。
 * 身份带若跟着联动，用户选了"禁用"还没保存，头部也写"已禁用"，
 * 就会出现两个都在说状态、却只有一个是真值的漂移。这里把快照标注为"当前记录态"。
 *
 * === 为什么保存要"状态先、元信息后" ===
 * 状态切换内含二次确认（useAppActions.setStatus）。放在前面：
 *   · 用户在确认框点取消 → 只回滚分段控件，不影响已经填好的名称/说明；
 *   · 后端拒绝了状态变更 → 元信息也不提交，避免"改成功一半"难解释；
 *   · 元信息先成功而状态失败时，用户得重新填一遍才敢再试 —— 顺序反过来更糟。
 *
 * === 🔴 危险入口不在这里另写一套 ===
 * 运行状态分段控件调用的是 `useAppActions().setStatus`，与详情弹窗的"停用"按钮
 * 同一套确认、错误码口径和 toast；保存名称走 `patchMeta`。绝不直接 fetch。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { LockKeyhole, X } from 'lucide-vue-next';
import type { AppOverview, AppStatus } from '@/api/system';
import { useConfirmStore } from '@/stores/confirm';
import AppStateTag from '@/components/business/AppStateTag.vue';
import { useAppActions } from '@/composables/useAppActions';
import { createFocusTrap } from '@/composables/useFocusTrap';
import { accessSummary, appStatusOf, canAct } from '@/utils/appMeta';

const props = defineProps<{
  /** 要编辑的应用；null = 关闭 */
  app: AppOverview | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  /** 任一写操作成功，父级据此刷新清单 */
  (e: 'changed'): void;
}>();

const confirm = useConfirmStore();
const actions = useAppActions();

/* ── 表单：可写只有 name / description / status ─────────────── */
const form = ref({ name: '', description: '', status: 'enabled' as AppStatus });
/** 已落库基线（保存成功后前移；dirty 由它与 form 逐字段比对得出） */
const baseline = ref({ name: '', description: '', status: 'enabled' as AppStatus });

const saving = ref(false);
const error = ref('');

const savedStatus = computed(() => baseline.value.status);
const status = computed(() => (props.app ? appStatusOf(props.app) : 'enabled'));
const builtin = computed(() => props.app?.builtin ?? false);

/** 打开 / 换应用时重置表单（同一 app 被父级刷新不会重置，避免用户在输入中途被冲掉） */
watch(
  () => props.app?.appId,
  () => {
    const app = props.app;
    if (!app) return;
    const next = {
      name: app.name ?? '',
      description: app.description ?? '',
      status: appStatusOf(app)
    };
    form.value = { ...next };
    baseline.value = { ...next };
    error.value = '';
    saving.value = false;
  },
  { immediate: true }
);

interface StatusOption {
  value: 'enabled' | 'disabled';
  label: string;
  tone: 'ok' | 'danger';
}

const statusOptions = computed<StatusOption[]>(() => [
  { value: 'enabled', label: t('启用'), tone: 'ok' },
  { value: 'disabled', label: t('禁用'), tone: 'danger' }
]);

function statusLabel(value: AppStatus): string {
  if (value === 'enabled') return t('启用');
  if (value === 'disabled') return t('禁用');
  return t('未安装');
}

/**
 * 单个选项是否锁定：置灰 + title 说明原因，不隐藏。
 * 内置应用与已卸载应用整段锁死；其余按后端下发的 actions 置灰。
 */
function optionLocked(opt: StatusOption): boolean {
  if (!props.app || saving.value || builtin.value || status.value === 'uninstalled') return true;
  return !canAct(props.app, opt.value === 'disabled' ? 'disable' : 'enable');
}

function optionLockReason(opt: StatusOption): string {
  if (builtin.value) return t('平台内置应用不可切换运行状态');
  if (status.value === 'uninstalled') return t('应用已卸载，请先在详情中安装');
  const op = opt.value === 'disabled' ? 'disable' : 'enable';
  if (props.app && !canAct(props.app, op)) return t('当前账号无权执行此操作');
  return '';
}

const dirtyMeta = computed(
  () => form.value.name !== baseline.value.name || form.value.description !== baseline.value.description
);
const dirtyStatus = computed(
  () => form.value.status !== baseline.value.status && form.value.status !== 'uninstalled'
);
const dirty = computed(() => dirtyMeta.value || dirtyStatus.value);

/** 脏提示：明确列出"将保存什么"，比一句"有未保存更改"更可核对 */
const dirtyText = computed(() => {
  const parts: string[] = [];
  if (dirtyMeta.value) parts.push(t('基本信息'));
  if (dirtyStatus.value) {
    parts.push(`${t('运行状态')}：${statusLabel(savedStatus.value)} → ${statusLabel(form.value.status)}`);
  }
  return parts.length ? `${t('将保存')}：${parts.join('、')}` : '';
});

/* ── 关闭守卫：所有关闭途径共用 ─────────────────────────────── */
const panel = ref<HTMLElement | null>(null);
const segEl = ref<HTMLElement | null>(null);
const trap = createFocusTrap();

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !props.app) return;
  // 确认框有自己的 ESC 处理；这里只关栈顶，避免一次 Esc 关两层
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

async function requestClose(): Promise<void> {
  if (saving.value) return; // 提交中禁止关闭：请求已在途，关掉会让结果无处回写
  if (dirty.value) {
    const ok = await confirm.ask({
      title: t('放弃未保存的更改'),
      message: t('名称、说明或运行状态的改动尚未保存，关闭后将丢失。'),
      confirmText: t('放弃更改'),
      danger: true
    });
    if (!ok) return;
  }
  emit('close');
}

/* ── 分段控件键盘操作（方向键切换 + 焦点跟随） ──────────────── */
function onSegKeydown(event: KeyboardEvent): void {
  const keys = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'];
  if (!keys.includes(event.key)) return;
  event.preventDefault();
  const index = statusOptions.value.findIndex(opt => opt.value === form.value.status);
  if (index < 0) return;
  const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
  const next = (index + step + statusOptions.value.length) % statusOptions.value.length;
  const opt = statusOptions.value[next];
  if (optionLocked(opt)) return;
  form.value.status = opt.value;
  void nextTick(() => {
    const buttons = segEl.value?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons?.[next]?.focus({ preventScroll: true });
  });
}

/* ── 保存：状态先（含二次确认），元信息后 ───────────────────── */
async function save(): Promise<void> {
  if (!props.app || saving.value || !dirty.value) return;
  const name = form.value.name.trim();
  if (!name) {
    error.value = t('应用名称不能为空');
    return;
  }
  const description = form.value.description.trim();
  saving.value = true;
  error.value = '';
  let applied = false;

  if (dirtyStatus.value) {
    const res = await actions.setStatus(props.app, form.value.status as 'enabled' | 'disabled');
    if (res.ok) {
      baseline.value.status = form.value.status;
      applied = true;
    } else if (res.cancelled) {
      // 取消确认框不是失败：只把分段回滚到已保存值，不弹错误、不中断元信息保存
      form.value.status = baseline.value.status;
    } else {
      error.value = res.message || t('状态更新失败');
      saving.value = false;
      if (applied) emit('changed');
      return;
    }
  }

  if (dirtyMeta.value) {
    const res = await actions.patchMeta(props.app, { name, description });
    if (!res.ok) {
      error.value = res.message || t('保存失败');
      saving.value = false;
      if (applied) emit('changed'); // 状态已落库，父级要刷新，不能把这条变更藏起来
      return;
    }
    form.value.name = name;
    form.value.description = description;
    baseline.value.name = name;
    baseline.value.description = description;
    applied = true;
  }

  saving.value = false;
  // 全部被取消（例如只改了状态、确认框点了取消）：保持弹窗打开，不无谓关闭
  if (!applied) return;
  emit('changed');
  emit('close');
}
</script>

<template>
  <div v-if="app" class="modal-mask" v-mask-close="requestClose">
    <div
      ref="panel"
      class="modal modal--md aed-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="aed-title"
      :aria-busy="saving || undefined"
    >
      <header class="modal__head">
        <div class="aed-head">
          <h3 id="aed-title" class="modal__title">{{ t('编辑应用') }} · {{ app.name }}</h3>
          <span class="aed-head__id mono">{{ app.appId }}</span>
        </div>
        <button
          class="btn btn--ghost btn--sm btn--icon"
          type="button"
          :disabled="saving"
          :aria-label="t('关闭')"
          @click="requestClose"
        >
          <X :size="16" />
        </button>
      </header>

      <!-- 身份带：已落库状态快照，不随分段控件联动（见文件头注释） -->
      <div class="aed-ident">
        <span class="aed-ident__name">{{ app.name }}</span>
        <AppStateTag
          :state="savedStatus"
          :size="14"
          :hint="t('这是已保存的状态；本次改动以下方运行状态为准')"
        />
        <span class="aed-ident__note">{{ t('当前记录态') }}</span>
      </div>

      <div class="modal__body aed-body">
        <!-- ① 基本信息：name / description 可写，其余只读 -->
        <section class="form-section">
          <header class="form-section__head">
            <h3 class="form-section__title">{{ t('基本信息') }}</h3>
            <span class="form-section__note">{{ t('仅名称与说明可编辑') }}</span>
          </header>

          <div class="aed-fields">
            <label class="field">
              <span class="field__label">{{ t('应用名称') }}</span>
              <input
                v-model="form.name"
                class="input"
                type="text"
                :disabled="saving"
                :aria-label="t('应用名称')"
                autocomplete="off"
              />
            </label>

            <label class="field">
              <span class="field__label">{{ t('说明') }}</span>
              <textarea
                v-model="form.description"
                class="input aed-textarea"
                rows="2"
                :disabled="saving"
                :aria-label="t('应用说明')"
              ></textarea>
            </label>

            <!-- 只读字段：灰化容器 + 文字降一档 + 锁形图标 + title 原因（不整体 opacity） -->
            <div class="aed-ro-grid">
              <div class="aed-ro" :title="t('应用标识由后端注册，不可编辑')">
                <span class="aed-ro__label">
                  <LockKeyhole :size="12" aria-hidden="true" />{{ t('应用标识') }}
                </span>
                <span class="aed-ro__value mono">{{ app.appId }}</span>
              </div>
              <div class="aed-ro" :title="t('权限命名空间由代码声明，不可编辑')">
                <span class="aed-ro__label">
                  <LockKeyhole :size="12" aria-hidden="true" />{{ t('权限命名空间') }}
                </span>
                <span class="aed-ro__value mono">{{ app.permissionAppId }}</span>
              </div>
              <div class="aed-ro" :title="t('内置属性由平台决定，不可编辑')">
                <span class="aed-ro__label">
                  <LockKeyhole :size="12" aria-hidden="true" />{{ t('平台内置') }}
                </span>
                <span class="aed-ro__value">{{ builtin ? t('是') : t('否') }}</span>
              </div>
              <div class="aed-ro" :title="t('域名由部署配置声明，不可编辑')">
                <span class="aed-ro__label">
                  <LockKeyhole :size="12" aria-hidden="true" />{{ t('域名') }}
                </span>
                <span class="aed-ro__value mono">{{ app.hosts?.length ? app.hosts.join(', ') : '—' }}</span>
              </div>
            </div>
          </div>
        </section>

        <!-- ② 准入策略：只读展示（access / defaultRole 不在 v1 编辑范围） -->
        <section class="form-section">
          <header class="form-section__head">
            <h3 class="form-section__title">{{ t('准入策略') }}</h3>
            <span class="form-section__note">{{ t('只读 · 由代码声明') }}</span>
          </header>
          <div class="aed-ro-grid">
            <div class="aed-ro" :title="t('登录准入由代码声明，不可编辑')">
              <span class="aed-ro__label">
                <LockKeyhole :size="12" aria-hidden="true" />{{ t('登录准入') }}
              </span>
              <span class="aed-ro__value">{{ builtin ? t('内置应用不走会话准入') : accessSummary(app, t) }}</span>
            </div>
            <div class="aed-ro" :title="t('默认角色由代码声明，不可编辑')">
              <span class="aed-ro__label">
                <LockKeyhole :size="12" aria-hidden="true" />{{ t('默认角色') }}
              </span>
              <span class="aed-ro__value mono">{{ builtin ? '—' : app.defaultRole || '—' }}</span>
            </div>
          </div>
        </section>

        <!-- ③ 运行状态：分段控件（中性白块选中态，颜色语义留给状态点） -->
        <section class="form-section">
          <header class="form-section__head">
            <h3 class="form-section__title">{{ t('运行状态') }}</h3>
            <span class="form-section__note">{{ t('记录态 · 重启后生效') }}</span>
          </header>

          <div
            ref="segEl"
            class="uec-seg aed-seg"
            role="radiogroup"
            :aria-label="t('运行状态')"
            @keydown="onSegKeydown"
          >
            <button
              v-for="opt in statusOptions"
              :key="opt.value"
              class="tab"
              type="button"
              role="radio"
              :class="{ 'is-on': form.status === opt.value }"
              :aria-checked="form.status === opt.value"
              :tabindex="form.status === opt.value ? 0 : -1"
              :disabled="optionLocked(opt)"
              :title="optionLockReason(opt)"
              :aria-label="t('设为') + opt.label"
              @click="form.status = opt.value"
            >
              <span class="aed-dot" :data-tone="opt.tone" aria-hidden="true"></span>
              {{ opt.label }}
            </button>
          </div>
          <p class="aed-seg-note">{{ t('切换运行状态需二次确认；数据保留，可随时恢复。') }}</p>
        </section>
      </div>

      <footer class="modal__foot aed-foot">
        <div class="aed-foot__msg">
          <p v-if="dirtyText" class="aed-dirty">{{ dirtyText }}</p>
          <p v-if="error" class="aed-error" role="alert">{{ error }}</p>
        </div>
        <button class="btn btn--ghost" type="button" :disabled="saving" @click="requestClose">
          {{ t('取消') }}
        </button>
        <button class="btn btn--primary" type="button" :disabled="!dirty || saving" @click="save">
          {{ saving ? t('保存中…') : t('保存') }}
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.aed-dialog {
  position: relative;
}

.aed-head {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.aed-head__id {
  font-size: 11px;
  color: var(--mauth-text-soft);
}

/* 身份带：head 与 body 之间，body 独立滚动时它不跟着走 */
.aed-ident {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 18px;
  border-bottom: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-text) 3%, var(--mauth-surface));
}

.aed-ident__name {
  font-size: 14px;
  font-weight: 650;
  color: var(--mauth-text);
}

.aed-ident__note {
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.aed-body {
  gap: 14px;
}

/* 分节：细分隔线断开，避免一长条表单 */
.form-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.form-section + .form-section {
  padding-top: 14px;
  border-top: 1px solid var(--mauth-border);
}

.form-section__head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
}

/* eyebrow 档：版面骨架，不跟正文抢注意力 */
.form-section__title {
  margin: 0;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: var(--mauth-track-eyebrow);
  color: var(--mauth-text-faint);
}

.form-section__note {
  font-size: 10.5px;
  color: var(--mauth-text-faint);
}

.aed-fields {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* textarea 不走 .input 的固定高度 */
.aed-textarea {
  height: auto;
  min-height: 64px;
  padding: 8px 10px;
  resize: vertical;
  line-height: 1.55;
}

/* 只读字段：灰化容器 + 降一档文字，整体不降透明度 */
.aed-ro-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 8px;
}

.aed-ro {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-text) 3%, var(--mauth-surface));
}

.aed-ro__label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.aed-ro__value {
  font-size: 12.5px;
  color: var(--mauth-text-soft);
  overflow-wrap: anywhere;
}

/* 分段控件：容器沿用 .tabbar 视觉但撑满整格 */
.aed-seg {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: 2px;
  width: 100%;
  height: var(--control-h);
  padding: 3px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-tabbar-bg, var(--mauth-surface-2));
}

.aed-seg .tab {
  justify-content: center;
  gap: 6px;
  padding: 0 8px;
}

/* 选中态：中性白块 + 正文字色，不用主色（颜色语义留给状态点） */
.aed-seg .tab.is-on {
  background: var(--mauth-surface);
  color: var(--mauth-text);
  box-shadow: var(--e1);
}

.aed-seg .tab:disabled {
  cursor: not-allowed;
}

.aed-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mauth-text-faint);
}

.aed-dot[data-tone='ok'] {
  background: var(--mauth-success);
}

.aed-dot[data-tone='danger'] {
  background: var(--mauth-danger);
}

.aed-seg-note {
  margin: 0;
  font-size: 11.5px;
  color: var(--mauth-text-faint);
}

/* 底部：脏提示 + 就地错误靠左，按钮靠右 */
.aed-foot {
  align-items: center;
}

.aed-foot__msg {
  flex: 1 1 auto;
  min-width: 0;
  margin-right: 8px;
}

.aed-dirty {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  margin: 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--mauth-text-soft);
}

.aed-error {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--mauth-danger);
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

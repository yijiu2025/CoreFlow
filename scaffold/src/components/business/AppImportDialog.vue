<!--
  应用包导入弹窗（四态统一 modal--lg）

  === 结构 ===
  .modal__head（标题 + 文件名 + X，busy 禁用）
    → .ai-steps 常驻步骤条（回退只在内容区发生，高亮只进不退）
    → .modal__body 独立滚动（Transition 淡入 + 轻微上移）
    → .modal__foot（左取消/返回，右主 CTA）

  🔴 危险提权走全局 ConfirmHost：本弹窗只画「描边降款」的 .btn--danger，
     点击后 `confirm.ask({ danger:true, requireText:appId })`，焦点在输入框、输入框内比对，
     服务端再校验一次 confirmAppId —— 前端不自建第二套确认框。
  🔴 节点放在 .panel 外部（Apps.vue 里与 panel 平级），fixed 子弹窗才不会被裁切。
  🔴 弹窗宽度只用 .modal--lg；样式只用 --mauth-* 令牌与 color-mix 派生。

  @author yijiu2025
  @since 2026-12-05
-->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  AlertTriangle,
  ChevronRight,
  CircleCheck,
  CircleX,
  Database,
  FileArchive,
  FileCode2,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  UploadCloud,
  X
} from 'lucide-vue-next';
import DeltaPill from '@/components/ui/DeltaPill.vue';
import StepUpField from '@/components/business/StepUpField.vue';
import { useConfirmStore } from '@/stores/confirm';
import { useImportApp, type ImportStep } from '@/composables/useImportApp';
import type { AppImportFileGroups } from '@/api/system';
import {
  BUNDLE_DIRS,
  IMPORT_STAGES,
  IMPORT_STEPS,
  formatBytes,
  isDestructiveMigration,
  migrationLabel,
  KEY_READINESS_TEXT,
  keyReadinessOf,
  versionDelta
} from '@/utils/appImportMeta';

const props = withDefaults(defineProps<{ open: boolean; restartSupported?: boolean }>(), {
  restartSupported: true
});
const emit = defineEmits<{
  close: [];
  /** 导入成功：父页刷新清单，冷重启 banner 出现 */
  changed: [];
  /** 复用父页 doRestart() 的同一套二次确认 */
  restart: [];
  /**
   * 密钥未就绪时「去生成 / 管理密钥」
   *
   * 🔴 弹窗不自己 `router.push`：它要能脱离路由单测，且"跳走前先关自己"
   *    这件事属于父页（父页才知道关弹窗后要不要刷新清单）。
   */
  'open-keys': [];
  /** 上传态旁路入口：打包 / 开发文档 */
  'open-guide': [];
}>();

const { t } = useI18n();
const confirm = useConfirmStore();

const {
  step,
  highest,
  file,
  fileName,
  fileSize,
  pickError,
  keyStatus,
  keyStatusError,
  report,
  validateFailure,
  applyFailure,
  applyResult,
  validating,
  busy,
  appId,
  stage,
  liveMessage,
  stepupError,
  confirmMismatch,
  forbidden,
  canValidate,
  canContinue,
  failedStepIndex,
  STEP_ORDER,
  reset,
  chooseFile,
  loadKeyStatus,
  startValidate,
  backToUpload,
  continueToConfirm,
  backToReport,
  issueImportChallenge,
  verifyStepup,
  startApply,
  stageText
} = useImportApp();

const fileInput = ref<HTMLInputElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const confirmButton = ref<HTMLButtonElement | null>(null);
const stepUpRef = ref<InstanceType<typeof StepUpField> | null>(null);
const dragging = ref(false);
const expanded = ref<Record<string, boolean>>({});
const opsHint = ref(false);

watch(
  () => props.open,
  async open => {
    if (!open) return;
    reset();
    stepUpRef.value?.reset();
    expanded.value = {};
    opsHint.value = false;
    dragging.value = false;
    void loadKeyStatus();
    await nextTick();
    panel.value?.focus({ preventScroll: true });
  }
);

/** 403 FORBIDDEN：不在弹窗里画「导入被拒」卡，交给父页走既有拒绝路径 */
watch(forbidden, value => {
  if (value) emit('close');
});

/**
 * 手打 appId 不符 / 票据失效：留确认态就地 role=alert 让用户重来。
 * 旧票据可能已被消费，强制重置二次验证区重新领票。
 */
watch(confirmMismatch, async value => {
  if (!value) return;
  await nextTick();
  stepUpRef.value?.reset();
  confirmButton.value?.focus({ preventScroll: true });
});

/** busy 时遮罩 / X / ESC / 关闭键全部失效 */
function requestClose(): void {
  if (busy.value) return;
  emit('close');
}

function onPick(event: Event): void {
  const input = event.target as HTMLInputElement;
  chooseFile(input.files);
  // 允许再次选同一个文件（重新校验时很常见）
  input.value = '';
}

function onDrop(event: DragEvent): void {
  dragging.value = false;
  if (busy.value || !canUpload.value) return;
  chooseFile(event.dataTransfer?.files ?? null);
}

function toggleDir(key: string): void {
  expanded.value[key] = !expanded.value[key];
}

function filesOf(key: keyof AppImportFileGroups): string[] {
  return report.value?.files?.[key] || [];
}

function vtext(raw?: string | number): string {
  if (raw === undefined || raw === null || raw === '') return '—';
  const text = String(raw);
  return /^v/i.test(text) ? text : `v${text}`;
}

const manifest = computed(() => report.value?.manifest ?? null);
/** 后端 decision.kind = upgrade 时才有版本对照；新应用走「新增」标签 */
const upgrade = computed(() => {
  const decision = report.value?.decision;
  if (decision?.kind !== 'upgrade') return null;
  return {
    current: String(decision.currentVersion ?? ''),
    target: String(decision.targetVersion ?? ''),
    added: [] as string[],
    changed: [] as string[],
    removed: [] as string[]
  };
});
const added = computed(() => upgrade.value?.added ?? []);
const changed = computed(() => upgrade.value?.changed ?? []);
const removed = computed(() => upgrade.value?.removed ?? []);
const migrations = computed(() => report.value?.migrations ?? []);
const versionDeltaValue = computed(() =>
  upgrade.value ? versionDelta(upgrade.value.current, upgrade.value.target) : null
);
const keyReady = computed(() => keyReadinessOf(keyStatus.value, keyStatusError.value));

/**
 * 能否选包上传
 *
 * 只拦「确定的坏状态」（一把密钥都没有 / 没有生效的那把）。
 * 状态读取失败（`unknown`）**不拦** —— 那可能只是这个请求抖了一下，
 * 而服务端验签才是权威；因为读不到状态就禁用功能，等于把接口抖动放大成故障。
 */
const canUpload = computed(() => keyReady.value.tone !== 'bad');const rollbackNone = computed(() => applyFailure.value?.rollback === 'none');
const rollbackFull = computed(() => applyFailure.value?.rollback === 'full');
const rollbackPartial = computed(() => applyFailure.value?.rollback === 'partial');
const versionConflict = computed(() => applyFailure.value?.reason === 'VERSION_CONFLICT');
const highestIndex = computed(() => STEP_ORDER.indexOf(highest.value));

function stepState(key: ImportStep): 'done' | 'current' | 'fail' | 'todo' {
  const index = STEP_ORDER.indexOf(key);
  if (index === failedStepIndex.value) return 'fail';
  if (index < highestIndex.value) return 'done';
  if (index === highestIndex.value) return 'current';
  return 'todo';
}

/** 已完成段变 success；失败段与其后保持中性 */
function connectorDone(index: number): boolean {
  const fail = failedStepIndex.value;
  if (fail >= 0 && index >= fail) return false;
  return index < highestIndex.value;
}

const stageIndex = computed(() => IMPORT_STAGES.findIndex(item => item.key === stage.value));

function stageState(index: number): 'done' | 'current' | 'fail' | 'skipped' | 'todo' {
  if (stage.value === 'done') return 'done';
  const failed = applyFailure.value ? stageIndex.value : -1;
  if (failed >= 0 && index === failed) return 'fail';
  if (failed >= 0 && index > failed) return 'skipped';
  if (index < stageIndex.value) return 'done';
  if (index === stageIndex.value) return 'current';
  return 'todo';
}

function stageLabel(index: number): string {
  switch (stageState(index)) {
    case 'done':
      return t('已完成');
    case 'current':
      return t('进行中');
    case 'fail':
      return t('失败');
    case 'skipped':
      return t('已跳过');
    case 'todo':
      return t('待执行');
  }
}

/** VERSION_CONFLICT：mode 多为 none，刷新页面后再重试是安全的 */
function refreshAndClose(): void {
  emit('changed');
  emit('close');
}

/** 真正提权：全局确认框 + 手打 appId；取消时留确认态、busy 不置位 */
async function confirmImport(): Promise<void> {
  if (busy.value || !appId.value) return;

  /* 后端 apply 强制要 stepup ticket：先在确认态把码输完，避免白手打一遍 appId */
  const payload = stepUpRef.value?.buildPayload();
  if (!payload) {
    stepupError.value = t('请先完成二次验证（发送验证码或输入登录密码），再确认导入');
    return;
  }

  const ok = await confirm.ask({
    title: t('确认导入应用') + ' · ' + appId.value,
    message: [
      t('将把安装包写入服务端 app/ 与 api/ 源码目录，覆盖同名文件。'),
      t('将执行随包提供的数据库迁移，可能新增或变更数据表。'),
      t('变更需重启服务后生效；请逐字输入应用标识完成最后确认。')
    ].join('\n'),
    confirmText: t('确认导入'),
    danger: true,
    requireText: appId.value,
    requireTextHint: t('请输入下方应用标识以确认导入')
  });
  if (!ok) {
    // 取消二次确认：留在确认态、busy 不动、不弹错误，焦点还给入口按钮
    await nextTick();
    confirmButton.value?.focus({ preventScroll: true });
    return;
  }

  /* 手打 appId 通过后，用已输好的验证码 / 密码换一次性票据（绑定服务端复核的包摘要） */
  const ticket = await verifyStepup(payload);
  if (!ticket) return;

  await startApply(ticket);
  if (applyResult.value) emit('changed');
}
</script>

<template>
  <div v-if="open" class="modal-mask" v-mask-close="requestClose">
    <div
      ref="panel"
      class="modal modal--lg imp-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="imp-title"
      :aria-busy="busy ? true : undefined"
      tabindex="-1"
      @keydown.esc.stop.prevent="requestClose"
    >
      <header class="modal__head">
        <h3 id="imp-title" class="modal__title">{{ t('导入应用') }}</h3>
        <span v-if="fileName" class="tag imp-head-file mono" :title="fileName">{{ fileName }}</span>
        <button
          class="btn btn--ghost btn--sm btn--icon imp-close"
          type="button"
          :disabled="busy"
          :aria-label="t('关闭')"
          @click="requestClose"
        >
          <X :size="16" aria-hidden="true" />
        </button>
      </header>

      <!-- 步骤条常驻：四节点，第三条起在窄容器里缩成短标签 -->
      <nav class="ai-steps" :aria-label="t('导入进度')">
        <div
          v-for="(item, index) in IMPORT_STEPS"
          :key="item.key"
          class="ai-step"
          :class="[`is-${stepState(item.key)}`, { 'is-link-ok': connectorDone(index) }]"
          :aria-current="stepState(item.key) === 'current' ? 'step' : undefined"
        >
          <span class="ai-step__dot" aria-hidden="true">
            <CircleCheck v-if="stepState(item.key) === 'done'" :size="12" />
            <CircleX v-else-if="stepState(item.key) === 'fail'" :size="12" />
            <span v-else>{{ index + 1 }}</span>
          </span>
          <span class="ai-step__label">{{ item.label }}</span>
          <span class="ai-step__short">{{ item.short }}</span>
        </div>
      </nav>

      <div class="modal__body imp-body">
        <Transition name="ai-phase" mode="out-in">
          <!-- ① 上传态 -->
          <div v-if="step === 'upload'" key="upload" class="ai-phase">
            <div
              class="ai-drop"
              :class="{ 'is-dragging': dragging, 'is-blocked': !canUpload }"
              :aria-disabled="!canUpload"
              @dragover.prevent="canUpload && (dragging = true)"
              @dragleave.prevent="dragging = false"
              @drop.prevent="onDrop"
            >
              <span class="ai-drop__icon"><UploadCloud :size="26" aria-hidden="true" /></span>
              <p class="ai-drop__title">{{ t('把签名安装包拖到这里') }}</p>
              <p class="ai-drop__desc">{{ t('仅接受 .zip 格式，单个包不超过 200 MB') }}</p>
              <input
                ref="fileInput"
                class="ai-drop__input"
                type="file"
                accept=".zip,application/zip"
                :disabled="busy || !canUpload"
                :aria-label="t('选择 zip 安装包')"
                @change="onPick"
              />
              <button class="btn" type="button" :disabled="busy || !canUpload" @click="fileInput?.click()">
                <FileArchive :size="14" aria-hidden="true" />
                {{ t('选择 zip 安装包') }}
              </button>
              <p v-if="pickError" class="ai-error" role="alert">{{ pickError }}</p>
            </div>

            <div v-if="file" class="ai-picked">
              <FileArchive :size="15" aria-hidden="true" />
              <span class="mono ai-picked__name" :title="fileName">{{ fileName }}</span>
              <span class="mono ai-picked__size">{{ formatBytes(fileSize) }}</span>
            </div>

            <div class="ai-key" :class="`is-${keyReady.tone}`">
              <KeyRound :size="14" aria-hidden="true" />
              <span class="ai-key__label">{{ t('验签密钥') }}</span>
              <span class="ai-key__value">
                {{ keyReady.tone === 'loading' ? t('正在检查…') : t(KEY_READINESS_TEXT[keyReady.code]) }}
                <code v-if="keyReady.keyIdShort" class="mono ai-key__id" :title="t('当前生效密钥')">
                  {{ keyReady.keyIdShort }}
                </code>
              </span>
              <button
                v-if="keyReady.tone !== 'loading'"
                class="btn btn--sm ai-key__act"
                type="button"
                @click="emit('open-keys')"
              >
                {{ keyReady.tone === 'bad' ? t('去生成密钥') : t('管理密钥') }}
              </button>
              <button class="btn btn--sm ai-key__act" type="button" @click="emit('open-guide')">
                {{ t('打包教程') }}
              </button>
            </div>

            <p class="ai-notice">
              <AlertTriangle :size="14" aria-hidden="true" />
              {{ t('只导入来自可信发布方、经过签名的安装包；导入的包将在服务端执行代码并写入数据库。') }}
            </p>
          </div>

          <!-- ② 报告态 -->
          <div v-else-if="step === 'report'" key="report" class="ai-phase">
            <template v-if="validateFailure">
              <!-- 验签失败横幅：整态唯一允许的大面积语义底色 -->
              <div class="ai-banner is-bad" role="alert">
                <CircleX :size="20" aria-hidden="true" />
                <div>
                  <strong class="ai-banner__title">{{ validateFailure.title }}</strong>
                  <p class="ai-banner__why">{{ validateFailure.why }}</p>
                </div>
              </div>
              <div class="ai-failure">
                <p class="ai-failure__next">{{ validateFailure.next }}</p>
                <p v-if="validateFailure.detail" class="mono ai-failure__detail">{{ validateFailure.detail }}</p>
                <button
                  v-if="validateFailure.network"
                  class="btn btn--sm"
                  type="button"
                  @click="startValidate"
                >
                  {{ t('重试校验') }}
                </button>
              </div>
            </template>

            <template v-else-if="report">
              <div class="ai-banner is-ok" role="status">
                <CircleCheck :size="20" aria-hidden="true" />
                <div>
                  <strong class="ai-banner__title">{{ t('签名校验通过 · 来源可信') }}</strong>
                  <p class="ai-banner__why">{{ t('包内签名有效，清单与目录结构已通过服务端校验。') }}</p>
                </div>
              </div>

              <section v-if="manifest" class="ai-section">
                <h4 class="ai-section__title">{{ t('包信息') }}</h4>
                <dl class="ai-kv">
                  <div>
                    <dt>{{ t('应用标识') }}</dt>
                    <dd class="mono">{{ manifest.appId }}</dd>
                  </div>
                  <div>
                    <dt>{{ t('名称') }}</dt>
                    <dd>{{ manifest.name || '—' }}</dd>
                  </div>
                  <div>
                    <dt>{{ t('版本') }}</dt>
                    <dd class="mono">
                      {{ vtext(manifest.version) }}
                      <DeltaPill
                        v-if="versionDeltaValue !== null"
                        :value="versionDeltaValue"
                        suffix=""
                        :label="t('版本升级')"
                      />
                      <span v-else class="tag tag--info">{{ t('升级') }}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>{{ t('声明依赖') }}</dt>
                    <dd class="mono">{{ manifest.dependsOn?.length ? manifest.dependsOn.join('、') : '—' }}</dd>
                  </div>
                </dl>
              </section>

              <section v-if="upgrade" class="ai-section">
                <h4 class="ai-section__title">
                  {{ t('升级差分') }}
                  <span class="ai-section__note">{{ t('仅支持升级，低版本包会被拒绝') }}</span>
                </h4>
                <dl class="ai-kv">
                  <div>
                    <dt>{{ t('当前版本') }}</dt>
                    <dd class="mono">{{ vtext(upgrade.current) }}</dd>
                  </div>
                  <div>
                    <dt>{{ t('包内版本') }}</dt>
                    <dd class="mono">{{ vtext(upgrade.target) }}</dd>
                  </div>
                </dl>
                <ul class="ai-diffs">
                  <li>
                    <span class="tag tag--ok">{{ t('新增') }} {{ added.length }}</span>
                    <span class="mono ai-diffs__value">{{ added.length ? added.join('、') : '—' }}</span>
                  </li>
                  <li>
                    <span class="tag tag--info">{{ t('变更') }} {{ changed.length }}</span>
                    <span class="mono ai-diffs__value">{{ changed.length ? changed.join('、') : '—' }}</span>
                  </li>
                  <li>
                    <span class="tag">{{ t('移除') }} {{ removed.length }}</span>
                    <span class="mono ai-diffs__value">{{ removed.length ? removed.join('、') : '—' }}</span>
                  </li>
                </ul>
                <p v-if="!added.length && !changed.length && !removed.length" class="ai-hint">
                  {{ t('服务端未提供逐项差分，请对照下方目录与迁移脚本明细。') }}
                </p>
              </section>

              <section class="ai-section">
                <h4 class="ai-section__title">
                  {{ t('包内目录') }}
                  <span class="ai-section__note">{{ t('明细默认折叠') }}</span>
                </h4>
                <ul class="ai-dirs">
                  <li v-for="dir in BUNDLE_DIRS" :key="dir.key" class="ai-dir">
                    <span class="mono ai-dir__name" :title="dir.hint">{{ dir.label }}</span>
                    <span class="ai-dir__count">{{ filesOf(dir.key).length }} {{ t('个文件') }}</span>
                    <button
                      class="ai-dir__toggle"
                      type="button"
                      :aria-expanded="!!expanded[dir.key]"
                      :aria-label="(expanded[dir.key] ? t('收起') : t('展开')) + dir.label + t('明细')"
                      @click="toggleDir(dir.key)"
                    >
                      <ChevronRight :size="14" :class="{ 'is-open': expanded[dir.key] }" aria-hidden="true" />
                    </button>
                    <div v-if="expanded[dir.key] && filesOf(dir.key).length" class="ai-dir__detail">
                      <code v-for="(path, index) in filesOf(dir.key)" :key="index" class="mono">{{ path }}</code>
                    </div>
                  </li>
                </ul>
              </section>

              <section v-if="migrations.length" class="ai-section">
                <h4 class="ai-section__title">
                  {{ t('数据库迁移') }}
                  <span class="ai-section__note">{{ migrations.length }} {{ t('项') }}</span>
                </h4>
                <ul class="ai-migrations">
                  <li
                    v-for="(item, index) in migrations"
                    :key="index"
                    class="ai-migration"
                    :class="{ 'is-danger': isDestructiveMigration(item) }"
                  >
                    <Database :size="14" aria-hidden="true" />
                    <span v-if="isDestructiveMigration(item)" class="tag tag--off">{{ t('破坏性') }}</span>
                    <span class="ai-migration__kind">{{ migrationLabel(item) }}</span>
                    <span class="ai-migration__desc">{{ item.description || item.table || '—' }}</span>
                  </li>
                </ul>
              </section>
            </template>
          </div>

          <!-- ③ 确认态 -->
          <div v-else-if="step === 'confirm'" key="confirm" class="ai-phase">
            <p class="ai-eyebrow">{{ t('即将执行') }}</p>
            <p class="ai-confirm__lead">
              {{ t('导入应用') }} <span class="mono">{{ appId }}</span>
              <span v-if="manifest"> · {{ vtext(manifest.version) }}</span>
            </p>
            <!-- 双闸可见化：手打 appId（UI 手刹）→ 二次验证（服务端闸）→ 执行 -->
            <ol class="ai-gates" :aria-label="t('确认步骤')">
              <li><span class="ai-gates__n">1</span>{{ t('手打应用标识') }}</li>
              <li><span class="ai-gates__n">2</span>{{ t('二次验证') }}</li>
              <li><span class="ai-gates__n">3</span>{{ t('执行导入') }}</li>
            </ol>
            <p v-if="confirmMismatch" class="ai-error ai-confirm__error" role="alert">{{ confirmMismatch }}</p>
            <div class="ai-danger">
              <h4 class="ai-danger__title">
                <AlertTriangle :size="14" aria-hidden="true" />
                {{ t('导入会带来以下变化') }}
              </h4>
              <ol class="ai-danger__list">
                <li>
                  <FileCode2 :size="14" aria-hidden="true" />
                  <span>{{ t('写入服务端 app/ 与 api/ 源码目录，覆盖同名文件。') }}</span>
                </li>
                <li>
                  <Database :size="14" aria-hidden="true" />
                  <span>{{ t('执行随包提供的数据库迁移，可能新增或变更数据表。') }}</span>
                </li>
                <li>
                  <RotateCw :size="14" aria-hidden="true" />
                  <span>{{ t('变更在重启服务后生效；可随时停用，数据按迁移口径保留。') }}</span>
                </li>
              </ol>
            </div>
            <StepUpField
              ref="stepUpRef"
              action="user.import"
              :target-id="null"
              :target-key="appId + ':' + (report?.sha256 || '')"
              :issue="issueImportChallenge"
              :disabled="busy"
            />
            <p v-if="stepupError" class="ai-error" role="alert">{{ stepupError }}</p>
            <p class="ai-notice">
              <AlertTriangle :size="14" aria-hidden="true" />
              {{
                t(
                  '点击「确认导入」后还需逐字输入应用标识，并通过邮箱验证码或登录密码完成二次验证；任一步未完成，导入不会执行。'
                )
              }}
            </p>
          </div>

          <!-- ④ 执行态：全锁死 -->
          <div v-else-if="step === 'running'" key="running" class="ai-phase ai-running">
            <span class="ai-running__spin"><LoaderCircle :size="26" class="is-spinning" aria-hidden="true" /></span>
            <p class="ai-running__title">{{ stageText(stage) }}</p>
            <ol class="ai-stages">
              <li
                v-for="(item, index) in IMPORT_STAGES"
                :key="item.key"
                class="ai-stage"
                :class="`is-${stageState(index)}`"
              >
                <span class="ai-stage__dot" aria-hidden="true"></span>
                <span class="ai-stage__label">{{ item.label }}</span>
                <span class="ai-stage__state">{{ stageLabel(index) }}</span>
              </li>
            </ol>
            <p class="ai-hint">{{ t('执行期间不能关闭弹窗，结果以服务端为准。') }}</p>
          </div>

          <!-- ⑤ 结果态 -->
          <div v-else key="result" class="ai-phase">
            <template v-if="applyResult">
              <div class="ai-result-head is-ok">
                <CircleCheck :size="20" aria-hidden="true" />
                <div>
                  <strong>{{ t('导入完成') }}</strong>
                  <p>{{ t('源码与数据已落盘，变更将在重启后生效。') }}</p>
                </div>
              </div>
              <dl class="ai-kv">
                <div>
                  <dt>{{ t('应用标识') }}</dt>
                  <dd class="mono">{{ applyResult.app?.appId || appId }}</dd>
                </div>
                <div>
                  <dt>{{ t('已执行迁移') }}</dt>
                  <dd class="mono">{{ (applyResult.migrated || []).length }}</dd>
                </div>
              </dl>
            </template>

            <template v-else-if="applyFailure">
              <div
                class="ai-result-head"
                :class="rollbackNone ? 'is-neutral' : rollbackFull ? 'is-warning' : 'is-danger'"
              >
                <AlertTriangle :size="20" aria-hidden="true" />
                <div>
                  <strong>{{ applyFailure.title }}</strong>
                  <p>{{ applyFailure.why }}</p>
                </div>
              </div>
              <p class="ai-failure__next">{{ applyFailure.next }}</p>
              <p v-if="applyFailure.detail" class="mono ai-failure__detail">{{ applyFailure.detail }}</p>
              <p
                class="ai-rollback"
                :class="rollbackNone ? 'is-neutral' : rollbackFull ? 'is-warning' : 'is-danger'"
              >
                {{
                  rollbackNone
                    ? t('导入未执行，未产生任何变更。')
                    : rollbackFull
                      ? t('已回滚：源码与数据库均恢复至导入前。本次未产生变更。')
                      : t('部分回滚失败，需人工处理：已有数据写入，请勿重复导入本包。')
                }}
              </p>
              <p v-if="opsHint" class="ai-hint" role="status">
                {{ t('请把应用标识与发生时间提供给运维，由运维核对服务端日志后处理。') }}
              </p>
            </template>
          </div>
        </Transition>
      </div>

      <footer class="modal__foot imp-foot">
        <template v-if="step === 'upload'">
          <button class="btn btn--ghost" type="button" @click="requestClose">{{ t('取消') }}</button>
          <button
            class="btn btn--primary"
            type="button"
            :disabled="!canValidate"
            :title="!file ? t('请先选择 zip 包') : undefined"
            @click="startValidate"
          >
            <LoaderCircle v-if="validating" :size="14" class="is-spinning" aria-hidden="true" />
            <ShieldCheck v-else :size="14" aria-hidden="true" />
            {{ validating ? t('校验中…') : t('开始校验') }}
          </button>
        </template>

        <template v-else-if="step === 'report'">
          <button class="btn btn--ghost" type="button" @click="requestClose">{{ t('取消') }}</button>
          <button v-if="validateFailure" class="btn" type="button" @click="backToUpload">
            {{ t('返回上传') }}
          </button>
          <button v-else class="btn btn--primary" type="button" :disabled="!canContinue" @click="continueToConfirm">
            {{ t('继续') }}
          </button>
        </template>

        <template v-else-if="step === 'confirm'">
          <button class="btn" type="button" @click="backToReport">{{ t('返回报告') }}</button>
          <button ref="confirmButton" class="btn btn--danger" type="button" @click="confirmImport">
            <ShieldCheck :size="14" aria-hidden="true" />
            {{ t('确认导入') }}
          </button>
        </template>

        <template v-else-if="step === 'running'">
          <button class="btn" type="button" disabled>{{ t('执行中…') }}</button>
          <button class="btn btn--primary" type="button" disabled aria-busy="true">{{ t('执行中…') }}</button>
        </template>

        <template v-else>
          <template v-if="applyResult">
            <button class="btn btn--ghost" type="button" @click="requestClose">{{ t('关闭') }}</button>
            <button
              v-if="restartSupported"
              class="btn btn--primary"
              type="button"
              @click="emit('restart')"
            >
              <RotateCw :size="14" aria-hidden="true" />
              {{ t('请求重启') }}
            </button>
            <span v-else class="ai-hint">{{ t('后端未开放一键重启，请联系运维重启服务。') }}</span>
          </template>
          <template v-else-if="versionConflict">
            <button class="btn btn--ghost" type="button" @click="requestClose">{{ t('关闭') }}</button>
            <button class="btn" type="button" @click="refreshAndClose">
              <RefreshCw :size="14" aria-hidden="true" />
              {{ t('刷新重试') }}
            </button>
          </template>
          <template v-else-if="rollbackNone">
            <button class="btn btn--ghost" type="button" @click="requestClose">{{ t('关闭') }}</button>
          </template>
          <template v-else-if="rollbackFull">
            <button class="btn" type="button" @click="backToUpload">{{ t('返回上传') }}</button>
            <button class="btn btn--ghost" type="button" @click="requestClose">{{ t('关闭') }}</button>
          </template>
          <template v-else>
            <button class="btn btn--ghost" type="button" @click="requestClose">{{ t('关闭') }}</button>
            <button class="btn" type="button" @click="opsHint = true">{{ t('联系运维') }}</button>
          </template>
        </template>
      </footer>

      <p class="sr-only" role="status" aria-live="polite">{{ liveMessage }}</p>
    </div>
  </div>
</template>

<style scoped>
/* 宽度由 .modal--lg 唯一提供；容器查询负责窄屏收拢，不写裸断点 */
.imp-dialog {
  position: relative;
  container-type: inline-size;
  container-name: importdlg;
}

.imp-close {
  margin-left: auto;
  min-width: 40px;
  min-height: 40px;
}

.imp-foot .btn,
.ai-phase .btn {
  min-height: 40px;
}

.imp-head-file {
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--mauth-text-soft);
}

.imp-body {
  min-height: 0;
}

/* ── 常驻步骤条 ─────────────────────────────────────────────── */
.ai-steps {
  display: flex;
  align-items: center;
  gap: 0;
  padding: 10px 18px;
  border-bottom: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-text) 3%, var(--mauth-surface));
}

.ai-step {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 0;
  min-width: 0;
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.ai-step:last-child {
  flex: 0 0 auto;
}

.ai-step::after {
  content: '';
  flex: 1 1 auto;
  height: 1px;
  min-width: 10px;
  margin-left: 6px;
  background: var(--mauth-border);
}

.ai-step:last-child::after {
  display: none;
}

.ai-step.is-link-ok::after {
  background: var(--mauth-success);
}

/* 50% 是「圆」这个形状本身，不是绕过圆角令牌 */
.ai-step__dot {
  display: grid;
  place-items: center;
  flex: none;
  width: 20px;
  height: 20px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: 50%;
  color: var(--mauth-text-faint);
  font-size: 11px;
  font-weight: 650;
}

.ai-step.is-current .ai-step__dot {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
}

.ai-step.is-done .ai-step__dot {
  border-color: var(--mauth-success);
  color: var(--mauth-success);
  background: color-mix(in srgb, var(--mauth-success) 10%, transparent);
}

.ai-step.is-fail .ai-step__dot {
  border-color: var(--mauth-danger);
  color: var(--mauth-danger);
  background: color-mix(in srgb, var(--mauth-danger) 10%, transparent);
}

.ai-step__label,
.ai-step__short {
  white-space: nowrap;
}

.ai-step__short {
  display: none;
}

.ai-step.is-current .ai-step__label,
.ai-step.is-current .ai-step__short {
  color: var(--mauth-primary);
  font-weight: 650;
}

.ai-step.is-done .ai-step__label,
.ai-step.is-done .ai-step__short {
  color: var(--mauth-text-mid);
}

.ai-step.is-fail .ai-step__label,
.ai-step.is-fail .ai-step__short {
  color: var(--mauth-danger);
}

/* ── 通用排版 ───────────────────────────────────────────────── */
.ai-phase {
  display: grid;
  gap: 14px;
  min-width: 0;
}

.ai-section {
  display: grid;
  gap: 10px;
}

.ai-section__title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-text);
}

.ai-section__note {
  font-size: 11px;
  font-weight: 400;
  color: var(--mauth-text-faint);
}

.ai-eyebrow {
  margin: 0;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: var(--mauth-track-eyebrow);
  color: var(--mauth-text-faint);
}

.ai-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--mauth-text-soft);
}

.ai-error {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--mauth-danger);
}

.ai-notice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
  background: color-mix(in srgb, var(--mauth-warning) 5%, transparent);
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-mid);
}

.ai-notice svg {
  flex: none;
  margin-top: 1px;
  color: var(--mauth-warning);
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

/* ── 上传态 ─────────────────────────────────────────────────── */
.ai-drop {
  display: grid;
  justify-items: center;
  gap: 6px;
  padding: 18px;
  border: 1px dashed var(--mauth-border-strong);
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-text) 2%, var(--mauth-surface));
  text-align: center;
}

.ai-drop.is-dragging {
  border-color: var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 5%, transparent);
}

.ai-drop__icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  color: var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
}

.ai-drop__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-text);
}

.ai-drop__desc {
  margin: 0 0 6px;
  font-size: 12px;
  color: var(--mauth-text-soft);
}

.ai-drop__input {
  display: none;
}

.ai-picked {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
}

.ai-picked__name {
  min-width: 0;
  font-size: 12.5px;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

.ai-picked__size {
  margin-left: auto;
  font-size: 11px;
  color: var(--mauth-text-soft);
}

/*
 * 密钥就绪条
 *
 * 四种色调对应 keyReadinessOf 的 tone：ok / warn / bad / loading。
 * 🔴 用 `--tone` 变量驱动而不是给每个 tone 复制一套规则 —— 否则改一处间距要改四处，
 *    迟早漏掉某一种（这类"只有异常态才看得出来"的样式最容易漏）。
 */
.ai-key {
  --tone: var(--mauth-text-soft);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  padding: 6px 10px;
  border-radius: var(--mauth-radius-xs);
  border: 1px solid transparent;
  font-size: 12px;
  color: var(--mauth-text-soft);
}

.ai-key svg {
  flex: none;
  color: var(--tone);
}

.ai-key.is-ok {
  --tone: var(--mauth-success);
}

.ai-key.is-warn {
  --tone: var(--mauth-warning, #b8860b);
  border-color: color-mix(in srgb, var(--tone) 24%, transparent);
  background: color-mix(in srgb, var(--tone) 7%, transparent);
}

.ai-key.is-bad {
  --tone: var(--mauth-danger);
  border-color: color-mix(in srgb, var(--tone) 26%, transparent);
  background: color-mix(in srgb, var(--tone) 8%, transparent);
}

.ai-key__label {
  flex: none;
  font-weight: 600;
  color: var(--tone);
}

.ai-key__value {
  display: block;
  flex: 1 1 220px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--mauth-text);
}

.ai-key__id {
  margin-left: 6px;
  padding: 1px 5px;
  border-radius: var(--mauth-radius-xs);
  background: color-mix(in srgb, var(--mauth-text) 8%, transparent);
  font-size: 11px;
  color: var(--mauth-text-soft);
}

.ai-key__act {
  flex: none;
  margin-left: auto;
}

/* 两个动作按钮并排时，只有第一个吃 margin-left:auto 推开 */
.ai-key__act + .ai-key__act {
  margin-left: 0;
}

/* 密钥未就绪：上传区视觉上明确不可用，别让人先拖进来再被拒 */
.ai-drop.is-blocked {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ── 验签横幅 ───────────────────────────────────────────────── */
.ai-banner {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid transparent;
  border-radius: var(--mauth-radius-sm);
}

.ai-banner svg {
  flex: none;
  margin-top: 1px;
}

.ai-banner.is-ok {
  border-color: color-mix(in srgb, var(--mauth-success) 24%, var(--mauth-border));
  background: var(--mauth-success-soft);
  color: var(--mauth-success);
}

.ai-banner.is-bad {
  border-color: color-mix(in srgb, var(--mauth-danger) 24%, var(--mauth-border));
  background: var(--mauth-danger-soft);
  color: var(--mauth-danger);
}

.ai-banner__title {
  display: block;
  margin-bottom: 4px;
  font-size: 14px;
  font-weight: 600;
  color: var(--mauth-text);
}

.ai-banner__why {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-mid);
}

.ai-failure {
  display: grid;
  gap: 8px;
  justify-items: start;
}

.ai-failure__next,
.ai-failure__detail {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--mauth-text-mid);
}

.ai-failure__detail {
  padding: 6px 10px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

/* ── KV / 差分 / 目录 / 迁移 ────────────────────────────────── */
.ai-kv {
  display: grid;
  grid-template-columns: 116px minmax(0, 1fr);
  gap: 10px 12px;
  margin: 0;
}

.ai-kv > div {
  display: contents;
}

.ai-kv dt {
  font-size: 11px;
  font-weight: 400;
  color: var(--mauth-text-faint);
}

.ai-kv dd {
  margin: 0;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

.ai-diffs {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ai-diffs li {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.ai-diffs__value {
  min-width: 0;
  font-size: 12px;
  color: var(--mauth-text-mid);
  overflow-wrap: anywhere;
}

.ai-dirs {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ai-dir {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
}

.ai-dir__name {
  min-width: 0;
  font-size: 12px;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

.ai-dir__count {
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.ai-dir__toggle {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 0;
  border-radius: var(--mauth-radius-xs);
  background: transparent;
  color: var(--mauth-text-soft);
  cursor: pointer;
}

.ai-dir__toggle:hover {
  background: var(--mauth-hover);
  color: var(--mauth-text);
}

.ai-dir__toggle svg {
  transition: transform 0.2s var(--ease-out);
}

.ai-dir__toggle svg.is-open {
  transform: rotate(90deg);
}

.ai-dir__detail {
  display: grid;
  gap: 4px;
  grid-column: 1 / -1;
  max-height: 180px;
  overflow-y: auto;
  padding-top: 6px;
  border-top: 1px solid var(--mauth-border);
}

.ai-dir__detail code {
  font-size: 12px;
  color: var(--mauth-text-mid);
  overflow-wrap: anywhere;
}

.ai-migrations {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ai-migration {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
  background: color-mix(in srgb, var(--mauth-text) 2%, var(--mauth-surface));
  color: var(--mauth-text-soft);
}

.ai-migration.is-danger {
  order: -1;
  border-color: color-mix(in srgb, var(--mauth-danger) 26%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-danger) 4%, transparent);
  color: var(--mauth-danger);
}

.ai-migration__kind {
  font-size: 12px;
  font-weight: 600;
}

.ai-migration__desc {
  min-width: 0;
  font-size: 12px;
  color: var(--mauth-text-mid);
  overflow-wrap: anywhere;
}

/* ── 确认态危险分区 ─────────────────────────────────────────── */
.ai-confirm__lead {
  margin: 0;
  font-size: 13px;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

/* 双闸可见化：第 2 步（服务端闸）是当前强调点 */
.ai-gates {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.ai-gates li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ai-gates li + li::before {
  content: '›';
  margin-right: 6px;
  color: var(--mauth-border-strong);
}

.ai-gates__n {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: 50%;
  font-size: 11px;
  font-weight: 650;
  color: var(--mauth-text-mid);
}

.ai-gates li:nth-child(2) .ai-gates__n {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
}

.ai-confirm__error {
  padding: 8px 10px;
  border-radius: var(--mauth-radius-xs);
  background: color-mix(in srgb, var(--mauth-danger) 8%, transparent);
}

.ai-danger {
  padding: 14px 16px;
  border: 1px solid color-mix(in srgb, var(--mauth-danger) 22%, var(--mauth-border));
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-danger) 4%, transparent);
}

.ai-danger__title {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-danger);
}

.ai-danger__list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-mid);
}

.ai-danger__list li {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.ai-danger__list svg {
  flex: none;
  color: var(--mauth-danger);
}

/* ── 执行态 ─────────────────────────────────────────────────── */
.ai-running {
  justify-items: center;
  padding: 14px 0;
  text-align: center;
}

.ai-running__spin {
  color: var(--mauth-primary);
}

.is-spinning {
  animation: ai-spin 0.9s linear infinite;
}

@keyframes ai-spin {
  to {
    transform: rotate(360deg);
  }
}

.ai-running__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-text);
}

.ai-stages {
  display: grid;
  gap: 8px;
  width: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
  text-align: left;
}

.ai-stage {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
  font-size: 12px;
  color: var(--mauth-text-soft);
}

.ai-stage__dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--mauth-text-faint);
}

.ai-stage__state {
  margin-left: auto;
  font-size: 11px;
}

.ai-stage.is-current {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
}

.ai-stage.is-current .ai-stage__dot {
  background: var(--mauth-primary);
}

.ai-stage.is-done .ai-stage__dot {
  background: var(--mauth-success);
}

.ai-stage.is-fail {
  border-color: color-mix(in srgb, var(--mauth-danger) 30%, var(--mauth-border));
  color: var(--mauth-danger);
}

.ai-stage.is-fail .ai-stage__dot {
  background: var(--mauth-danger);
}

.ai-stage.is-skipped {
  color: var(--mauth-text-faint);
}

/* ── 结果态 ─────────────────────────────────────────────────── */
.ai-result-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-text) 3%, var(--mauth-surface));
}

.ai-result-head svg {
  flex: none;
  margin-top: 1px;
}

.ai-result-head strong {
  display: block;
  margin-bottom: 4px;
  font-size: 14px;
  font-weight: 600;
  color: var(--mauth-text);
}

.ai-result-head p {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-mid);
}

.ai-result-head.is-ok svg {
  color: var(--mauth-success);
}

.ai-result-head.is-neutral svg {
  color: var(--mauth-text-mid);
}

.ai-result-head.is-warning {
  border-color: color-mix(in srgb, var(--mauth-warning) 26%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-warning) 5%, transparent);
}

.ai-result-head.is-warning svg {
  color: var(--mauth-warning);
}

.ai-result-head.is-danger {
  border-color: color-mix(in srgb, var(--mauth-danger) 26%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-danger) 4%, transparent);
}

.ai-result-head.is-danger svg {
  color: var(--mauth-danger);
}

.ai-rollback {
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--mauth-radius-xs);
  font-size: 12px;
  font-weight: 600;
}

.ai-rollback.is-warning {
  color: var(--mauth-warning);
  background: color-mix(in srgb, var(--mauth-warning) 8%, transparent);
}

.ai-rollback.is-neutral {
  color: var(--mauth-text-mid);
  background: color-mix(in srgb, var(--mauth-text) 4%, transparent);
}

.ai-rollback.is-danger {
  color: var(--mauth-danger);
  background: color-mix(in srgb, var(--mauth-danger) 8%, transparent);
}

/* ── 态间过渡：淡入 + 轻微上移，不横滑 ─────────────────────── */
.ai-phase-enter-active,
.ai-phase-leave-active {
  transition: opacity 0.2s var(--ease-out), transform 0.2s var(--ease-out);
}

.ai-phase-enter-from {
  opacity: 0;
  transform: translateY(6px);
}

.ai-phase-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
  .ai-phase-enter-active,
  .ai-phase-leave-active,
  .is-spinning,
  .ai-dir__toggle svg {
    transition: none;
    animation: none;
  }
}

/* 窄容器：步骤条缩为序号 + 短标签；KV / 清单单列堆叠 */
@container importdlg (max-width: 760px) {
  .ai-step__label {
    display: none;
  }

  .ai-step__short {
    display: inline;
  }
}

@container importdlg (max-width: 520px) {
  .ai-kv {
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
  }

  .ai-kv dd {
    margin-bottom: 6px;
  }

  .ai-dir {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .ai-dir__count {
    grid-column: 1 / -1;
  }

  /* 窄容器：就绪条改成两行（说明一行，动作一行），别把按钮挤成竖排单字 */
  .ai-key__value {
    flex-basis: 100%;
    order: 3;
    font-size: 12px;
  }

  .ai-key__act {
    margin-left: 0;
  }

  .ai-key__act:first-of-type {
    margin-left: 0;
  }
}
</style>

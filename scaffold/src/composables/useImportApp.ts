/**
 * 应用包导入：状态机 + 错误归一（唯一出口）
 *
 * === 为什么把这一层单独抽出来 ===
 *   · 四态推进 / 回退不是几个 `v-if` 就能说清的：回退只在内容区发生，
 *     步骤高亮只进不退，执行态还要全锁死 —— 收在 `advance()` 里才不会各处漂移；
 *   · 六类失败 reason 的「为什么 + 能做什么」集中在一张表里。界面任何位置都不直出
 *     后端错误码，也不会出现「详情页说签名失败、报告页说包不合法」这种分叉；
 *   · `http` 拦截器会把业务失败信封压成 ApiError（丢掉 data.reason / rollback），
 *     这里配合 system.ts 的 `postImportForm` 把结构化细节归一成展示对象。
 *
 * 🔴 安全边界在服务端：手打 appId 由全局 ConfirmHost 比对，请求体再带一份，
 *    服务端必须再次校验 `confirmAppId === appId`。前端不做任何"可信"判定。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import { computed, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { ApiError } from '@/api/http';
import {
  AppImportError,
  applyAppImport,
  getImportKeyStatus,
  requestImportStepup,
  validateAppImport,
  verifyImportStepup,
  type AppImportApplyResult,
  type AppImportDetail,
  type AppImportFailureData,
  type AppImportKeyStatus,
  type AppImportReason,
  type AppImportValidateReport
} from '@/api/system';
import type { StepUpPayload } from '@/api/types';
import { IMPORT_MAX_BYTES, type ImportStageKey, type ImportStepKey } from '@/utils/appImportMeta';

export type ImportStep = ImportStepKey;
type RollbackMode = 'none' | 'full' | 'partial';

/** 归一后的失败展示对象：只有用户能读懂的「为什么 + 能做什么」 */
export interface ImportFailure {
  title: string;
  why: string;
  next: string;
  /** 版本对照 / 缺失依赖等明细，已拼好展示口径 */
  detail?: string;
  /** 仅内部用于判断失败步骤与文案分流，绝不渲染到界面 */
  reason?: AppImportReason;
  detailCode?: AppImportDetail;
  rollback?: RollbackMode;
  /** 网络中断：保留文件，提供「重试校验」 */
  network?: boolean;
}

const STEP_ORDER: ImportStep[] = ['upload', 'report', 'confirm', 'running', 'result'];

/** 后端确实会发的 reason（用于从 message 前缀反解，data.reason 缺失时兜底） */
const KNOWN_REASONS: string[] = [
  'SIGNATURE_INVALID',
  'VERSION_NOT_NEWER',
  'DEPENDENCY_MISSING',
  'INVALID_BUNDLE',
  'BUNDLE_TOO_LARGE',
  'APP_ID_CONFLICT',
  'IMPORT_FAILED',
  'VERSION_CONFLICT',
  'FORBIDDEN',
  'STEPUP_REQUIRED'
];

/** 后端历史码 → 现行 reason 的归并（NO_PUBLIC_KEY / BUILTIN_PROTECTED 已被并入） */
const REASON_ALIAS: Record<string, AppImportReason> = {
  NO_PUBLIC_KEY: 'SIGNATURE_INVALID',
  BUILTIN_PROTECTED: 'APP_ID_CONFLICT',
  CONFIRM_MISMATCH: 'APP_ID_CONFLICT',
  MIGRATION_FAILED: 'IMPORT_FAILED'
};

/** 从 `CODE:中文说明` 形式的 message 里取 CODE */
function reasonFromMessage(message?: string): AppImportReason | undefined {
  if (!message) return undefined;
  const matched = /^\s*([A-Z][A-Z0-9_]{2,})\s*[：:]/.exec(message);
  if (!matched) return undefined;
  const code = matched[1];
  if (KNOWN_REASONS.includes(code)) return code;
  return REASON_ALIAS[code];
}

/** 展示前剥掉机器码前缀：界面只说人话，不直出 `SIGNATURE_INVALID:` 这类串 */
function cleanMessage(message?: string): string {
  if (!message) return '';
  return message.replace(/^\s*[A-Z][A-Z0-9_]{2,}\s*[：:]\s*/, '');
}

/** err.code 在信封里是 HTTP 状态码，最后一层兜底，不再细分歧义码 */
function reasonFromStatus(status?: number): AppImportReason | undefined {
  if (status === 400) return 'INVALID_BUNDLE';
  if (status === 403) return 'SIGNATURE_INVALID';
  if (status === 409) return 'VERSION_NOT_NEWER';
  if (status === 428) return 'STEPUP_REQUIRED';
  if (status === 500) return 'IMPORT_FAILED';
  if (status === 503) return 'SIGNATURE_INVALID';
  return undefined;
}

function versionText(raw?: string | number): string {
  if (raw === undefined || raw === null || raw === '') return '—';
  const text = String(raw);
  return /^v/i.test(text) ? text : `v${text}`;
}

/**
 * 三态回滚归一
 *
 * 🔴 `none` 绝不能说成「已回滚」—— 它表示从未写入；未知值一律按 `partial`
 *    保守处理（半写入现场再导入会叠加损坏）。兼容后端先前的字符串写法。
 */
function rollbackOf(data?: AppImportFailureData | null): RollbackMode | undefined {
  const raw = data?.rollback;
  if (!raw) return undefined;
  const mode = typeof raw === 'string' ? raw : raw.mode;
  if (mode === 'none' || mode === 'full') return mode;
  return 'partial';
}

export function useImportApp() {
  const { t } = useI18n();

  /* ── reason → 用户文案（机器码 → 中文，唯一出口） ───────────── */
  const REASON_TEXT: Record<string, { title: string; why: string; next: string }> = {
    SIGNATURE_INVALID: {
      title: t('签名校验未通过'),
      why: t('包内签名与当前验签公钥不匹配，无法确认这个安装包来自可信发布方。'),
      next: t('请从可信发布方重新获取完整的签名安装包，不要修改包内任何文件。')
    },
    VERSION_NOT_NEWER: {
      title: t('包内版本没有更新'),
      why: t('包内版本不高于当前已安装版本，重复导入会覆盖现有代码与数据。'),
      next: t('请获取更高版本的安装包后重新上传。')
    },
    DEPENDENCY_MISSING: {
      title: t('缺少依赖应用'),
      why: t('当前环境还没有安装这个包声明依赖的应用。'),
      next: t('请先安装缺失的依赖应用，再重新上传本包。')
    },
    INVALID_BUNDLE: {
      title: t('安装包结构不符合规范'),
      why: t('压缩包缺少必要的清单或入口文件，无法继续校验。'),
      next: t('请按打包规范重新生成安装包后再试。')
    },
    BUNDLE_TOO_LARGE: {
      title: t('安装包超出可导入规模'),
      why: t('包体超过了服务端允许导入的大小。'),
      next: t('请精简包内文件后重新打包上传。')
    },
    /* 无 detail 时保持中性：内置应用场景不能默认给「请用升级包」这种误导建议 */
    APP_ID_CONFLICT: {
      title: t('导入未执行：应用标识存在冲突'),
      why: t('包内标识与当前目标存在冲突，无法判断应按新装还是升级处理。'),
      next: t('请核对应用标识后重试，或联系运维确认。')
    },
    IMPORT_FAILED: {
      title: t('导入失败'),
      why: t('导入过程中发生错误，服务端已按回滚口径处理。'),
      next: t('请根据下方结果处理，或联系运维。')
    },
    VERSION_CONFLICT: {
      title: t('导入未完成'),
      why: t('期间有其他变更写入，本次导入未执行。'),
      next: t('请刷新应用管理页后重试。')
    },
    STEPUP_REQUIRED: {
      title: t('二次验证未通过'),
      why: t('导入所需的二次验证凭据未通过服务端校验。'),
      next: t('请返回确认步骤重新完成二次验证。')
    }
  };

  type DetailSource = {
    upgrade?: AppImportValidateReport['upgrade'];
    decision?: AppImportValidateReport['decision'];
    dependencies?: AppImportValidateReport['dependencies'];
    manifest?: AppImportValidateReport['manifest'];
    report?: AppImportValidateReport;
    currentVersion?: string | number;
    targetVersion?: string | number;
    missingDependencies?: string[];
  } | null;

  function versionPair(source?: DetailSource): { current: string; target: string } {
    const current =
      source?.upgrade?.current ??
      source?.currentVersion ??
      source?.decision?.currentVersion ??
      source?.report?.decision?.currentVersion;
    const target =
      source?.upgrade?.target ??
      source?.targetVersion ??
      source?.decision?.targetVersion ??
      source?.report?.decision?.targetVersion;
    return { current: versionText(current), target: versionText(target) };
  }

  /**
   * 明细口径：只拼「版本对照 / 缺失依赖名」这类事实，不解释后端规则、不复述路径白名单。
   * 数据来源优先取错误信封里的结构化字段，其次取校验报告。
   */
  function detailOf(reason: AppImportReason | undefined, source?: DetailSource): string | undefined {
    if (!source) return undefined;
    if (reason === 'VERSION_NOT_NEWER') {
      const { current, target } = versionPair(source);
      if (current === '—' && target === '—') return undefined;
      return t('当前') + current + ' / ' + t('包内') + target;
    }
    if (reason === 'DEPENDENCY_MISSING') {
      const missing =
        source.dependencies?.missing ||
        source.report?.dependencies?.missing ||
        source.missingDependencies ||
        source.decision?.missingDependencies ||
        source.report?.decision?.missingDependencies ||
        [];
      if (!missing.length) return undefined;
      const shown = missing.slice(0, 5).join('、');
      return t('缺失依赖') + '：' + shown + (missing.length > 5 ? t(' 等') : '');
    }
    if (reason === 'APP_ID_CONFLICT' && source.manifest?.appId) {
      return t('应用标识') + '：' + source.manifest.appId;
    }
    return undefined;
  }

  /** 子码分流：同一个 reason 在不同阶段要说不同的话 */
  function reasonFailure(
    reason: AppImportReason | undefined,
    source?: DetailSource,
    detail?: AppImportDetail
  ): ImportFailure | null {
    const meta = reason ? REASON_TEXT[reason] : undefined;
    if (!meta) return null;
    if (reason === 'APP_ID_CONFLICT' && detail === 'DETAIL_BUILTIN') {
      return {
        ...meta,
        reason,
        detailCode: detail,
        title: t('内置应用不支持导入'),
        why: t('该应用为平台内置，不支持导入覆盖。'),
        next: t('请使用业务应用标识，或联系运维。')
      };
    }
    if (reason === 'VERSION_NOT_NEWER' && detail === 'DETAIL_ALREADY_INSTALLED') {
      const appIdText = source?.manifest?.appId || source?.report?.manifest?.appId || '';
      const { current, target } = versionPair(source);
      return {
        ...meta,
        reason,
        detailCode: detail,
        title: t('应用已存在，且包内版本没有更新'),
        why:
          t('应用已存在：包内标识「') +
          appIdText +
          t('」当前已安装（') +
          current +
          t('），本次包版本（') +
          target +
          t('）不高于已装版本，无法按新应用安装。'),
        next: t('如为升级请确认拿到更高版本；如为新应用请更换标识重新打包。')
      };
    }
    return { ...meta, reason, detailCode: detail, detail: detailOf(reason, source) };
  }

  function genericFailure(data?: AppImportFailureData | null): ImportFailure {
    return {
      title: t('导入未完成'),
      why: t('未能确认失败原因，为避免重复写入，本次操作已停止。'),
      next: t('导入未完成，请稍后重试或联系运维。'),
      rollback: rollbackOf(data)
    };
  }

  function isNetworkError(err: unknown): boolean {
    if (err instanceof ApiError && (err.status === 0 || /network|timeout|ECONNABORTED|Failed to fetch/i.test(err.message))) {
      return true;
    }
    return err instanceof Error && /network|timeout|ECONNABORTED|Failed to fetch/i.test(err.message);
  }

  /** 所有来源（校验失败 / 执行失败 / 异常）都从这里归一 */
  function normalizeError(err: unknown): ImportFailure {
    const data = err instanceof AppImportError ? err.data : null;
    const message = err instanceof Error ? err.message : undefined;
    /* 优先 data.reason；缺失时从 message 的 CODE: 前缀反解，最后才用 HTTP 状态码兜底 */
    const reason =
      data?.reason ??
      reasonFromMessage(message) ??
      reasonFromStatus(err instanceof AppImportError ? err.status : undefined);
    /* detail 缺失时按 message 关键词兜底：内置 / 手打不符 / 已安装三种场景文案完全不同 */
    let detail = data?.detail;
    if (!detail && message) {
      if (/BUILTIN_PROTECTED|DETAIL_BUILTIN/i.test(message)) detail = 'DETAIL_BUILTIN';
      else if (/DETAIL_ALREADY_INSTALLED/i.test(message)) detail = 'DETAIL_ALREADY_INSTALLED';
      else if (/CONFIRM_MISMATCH/i.test(message)) detail = 'DETAIL_CONFIRM_MISMATCH';
    }
    const mapped = reasonFailure(reason, data, detail);
    if (mapped) return { ...mapped, rollback: rollbackOf(data) };
    if (isNetworkError(err)) {
      return {
        title: t('连接中断'),
        why: t('请求未能送达服务端，你已选择的文件仍保留在本地。'),
        next: t('请检查网络后重试校验。'),
        network: true
      };
    }
    return genericFailure(data);
  }

  /* ── 状态 ─────────────────────────────────────────────────── */
  /** 内容区当前态 */
  const step = ref<ImportStep>('upload');
  /** 步骤条的最高到达态：内容回退时高亮不回退 */
  const highest = ref<ImportStep>('upload');
  const file = shallowRef<File | null>(null);
  const pickError = ref('');
  /** 验签密钥就绪状态（上传态的前置检查，null = 还没加载完） */
  const keyStatus = shallowRef<AppImportKeyStatus | null>(null);
  const keyStatusError = ref(false);
  const report = shallowRef<AppImportValidateReport | null>(null);
  const validateFailure = shallowRef<ImportFailure | null>(null);
  const applyFailure = shallowRef<ImportFailure | null>(null);
  const applyResult = shallowRef<AppImportApplyResult | null>(null);
  const validating = ref(false);
  const applying = ref(false);
  const stage = ref<ImportStageKey>('verify');
  const liveMessage = ref('');
  /** 二次验证未完成 / 失败时的就地提示（不发 toast，留在确认态） */
  const stepupError = ref('');
  /**
   * 手打 appId 不符 / 票据失效：留确认态就地告警，绝不进报告态或结果态。
   * 与 stepupError 分开，避免被「发送验证码」这类交互顺手清掉。
   */
  const confirmMismatch = ref('');
  /** 403 FORBIDDEN：不在弹窗里画「导入被拒」卡，交给父页走既有拒绝路径 */
  const forbidden = ref(false);

  const busy = computed(() => validating.value || applying.value);
  const fileName = computed(() => file.value?.name || '');
  const fileSize = computed(() => file.value?.size || 0);
  const appId = computed(() => report.value?.manifest?.appId || '');
  /** 直接用 validate 返回的服务端摘要；签名摘要排除 sig.json，浏览器整包哈希必然对不上 */
  const bundleSha256 = computed(() => report.value?.sha256 || '');
  const canValidate = computed(() => !!file.value && !busy.value);
  const canContinue = computed(() => !!report.value?.ok && !busy.value && !!appId.value);

  /** 失败节点索引：校验失败落在「校验报告」，执行失败落在「执行完成」 */
  const failedStepIndex = computed(() => {
    if (validateFailure.value) return STEP_ORDER.indexOf('report');
    if (applyFailure.value) return STEP_ORDER.indexOf('running');
    return -1;
  });

  function advance(next: ImportStep): void {
    step.value = next;
    if (STEP_ORDER.indexOf(next) > STEP_ORDER.indexOf(highest.value)) highest.value = next;
  }

  function reset(): void {
    step.value = 'upload';
    highest.value = 'upload';
    file.value = null;
    pickError.value = '';
    report.value = null;
    validateFailure.value = null;
    applyFailure.value = null;
    applyResult.value = null;
    validating.value = false;
    applying.value = false;
    stage.value = 'verify';
    liveMessage.value = '';
    stepupError.value = '';
    confirmMismatch.value = '';
    forbidden.value = false;
  }

  function chooseFile(list: FileList | File[] | null): void {
    if (busy.value) return;
    const picked = list ? Array.from(list)[0] : null;
    if (!picked) return;
    if (!/\.zip$/i.test(picked.name)) {
      pickError.value = t('请选择 .zip 格式的安装包');
      return;
    }
    if (picked.size > IMPORT_MAX_BYTES) {
      pickError.value = t('文件超过 200 MB，无法导入');
      return;
    }
    pickError.value = '';
    file.value = picked;
    report.value = null;
    validateFailure.value = null;
    applyFailure.value = null;
    applyResult.value = null;
    step.value = 'upload';
    highest.value = 'upload';
    liveMessage.value = '';
    confirmMismatch.value = '';
    stepupError.value = '';
  }

  /**
   * 读取密钥就绪状态
   *
   * 🔴 读失败**不拦上传**：验签在服务端做，这个请求只是提前告知
   *    「有可能会白跑一趟」。把它当成硬性闸门会让接口抖动直接变成功能不可用。
   */
  async function loadKeyStatus(): Promise<void> {
    try {
      keyStatus.value = await getImportKeyStatus();
      keyStatusError.value = false;
    } catch {
      keyStatus.value = null;
      keyStatusError.value = true;
    }
  }

  /** 上传态 → 报告态 */
  async function startValidate(): Promise<void> {
    if (!file.value || busy.value) return;
    validating.value = true;
    report.value = null;
    validateFailure.value = null;
    applyFailure.value = null;
    applyResult.value = null;
    stepupError.value = '';
    confirmMismatch.value = '';
    liveMessage.value = t('正在校验安装包…');
    try {
      const res = await validateAppImport(file.value);
      report.value = res;
      if (res.ok) {
        liveMessage.value = t('校验通过，请确认导入后果');
      } else {
        validateFailure.value = reasonFailure(res.reason, res) ?? genericFailure();
        liveMessage.value = validateFailure.value.title;
      }
      advance('report');
    } catch (err) {
      validateFailure.value = normalizeError(err);
      advance('report');
      liveMessage.value = validateFailure.value.title;
    } finally {
      validating.value = false;
    }
  }

  function backToUpload(): void {
    if (busy.value) return;
    // 部分回滚是半写入现场：再导一次会叠加损坏，不给「返回上传」这条路
    if (applyFailure.value?.rollback === 'partial') return;
    step.value = 'upload';
    confirmMismatch.value = '';
    liveMessage.value = '';
  }

  function continueToConfirm(): void {
    if (busy.value || !report.value?.ok) return;
    if (!appId.value) {
      validateFailure.value = {
        title: t('无法识别应用标识'),
        why: t('包内清单没有 appId，无法安全地执行导入。'),
        next: t('请重新打包后再上传。')
      };
      return;
    }
    advance('confirm');
    confirmMismatch.value = '';
    liveMessage.value = t('请核对导入后果，并手打应用标识确认');
  }

  function backToReport(): void {
    if (busy.value) return;
    step.value = 'report';
    confirmMismatch.value = '';
  }

  /** 注入给 StepUpField 的领凭据函数：复用它的发码 / 倒计时 / 密码切换交互 */
  async function issueImportChallenge(method: 'email' | 'password') {
    stepupError.value = '';
    if (!bundleSha256.value || !appId.value) {
      stepupError.value = t('校验报告缺少包摘要，无法发起二次验证，请返回上传重新校验');
      throw new Error(stepupError.value);
    }
    try {
      return await requestImportStepup({
        sha256: bundleSha256.value,
        appId: appId.value,
        // 后端 schema 要 string；manifest.version 是整数时必须 String 化
        version: report.value?.manifest?.version === undefined ? undefined : String(report.value.manifest.version),
        reason: t('通过管理后台导入签名安装包'),
        method
      });
    } catch (err) {
      stepupError.value = cleanMessage(err instanceof Error ? err.message : '') || t('二次验证发起失败，请重试');
      throw new Error(stepupError.value);
    }
  }

  /** 验证码 / 密码 → 一次性 ticket；失败留在确认态，不改 busy */
  async function verifyStepup(payload: StepUpPayload): Promise<string | null> {
    stepupError.value = '';
    try {
      const res = await verifyImportStepup(payload);
      return res.ticket;
    } catch (err) {
      const message = cleanMessage(err instanceof Error ? err.message : '');
      stepupError.value = message || t('二次验证未通过，请重试');
      return null;
    }
  }

  function stageText(key: ImportStageKey): string {
    switch (key) {
      case 'verify':
        return t('正在校验签名…');
      case 'write':
        return t('签名校验通过，正在写入源码…');
      case 'migrate':
        return t('正在执行数据迁移…');
      case 'done':
        return t('导入完成');
    }
  }

  function failedStageOf(failure: ImportFailure, data?: AppImportFailureData | null): ImportStageKey {
    const steps = data?.steps;
    if (steps?.migrate?.error || steps?.migrate?.status === 'failed') return 'migrate';
    if (steps?.write?.error || steps?.write?.status === 'failed') return 'write';
    if (failure.reason === 'IMPORT_FAILED' || /MIGRATION_FAILED/i.test(failure.reason || '')) return 'migrate';
    if (
      failure.reason === 'SIGNATURE_INVALID' ||
      failure.reason === 'VERSION_NOT_NEWER' ||
      failure.reason === 'INVALID_BUNDLE' ||
      failure.reason === 'BUNDLE_TOO_LARGE' ||
      failure.reason === 'APP_ID_CONFLICT' ||
      failure.reason === 'VERSION_CONFLICT'
    ) {
      return 'verify';
    }
    return 'write';
  }

  /** 确认框通过后才调用；按钮点击与二次确认由弹窗负责 */
  async function startApply(stepupToken: string): Promise<void> {
    if (!file.value || applying.value || !appId.value || !stepupToken) return;
    applying.value = true;
    confirmMismatch.value = '';
    forbidden.value = false;
    advance('running');
    stage.value = 'verify';
    liveMessage.value = stageText('verify');
    /* 服务端是一次性请求：本地按阶段推进播报，让用户知道卡在哪一步而不是盯着转圈 */
    const timer = window.setInterval(() => {
      if (stage.value === 'verify') stage.value = 'write';
      else if (stage.value === 'write') stage.value = 'migrate';
      liveMessage.value = stageText(stage.value);
    }, 700);
    try {
      const res = await applyAppImport(file.value, {
        confirmAppId: appId.value,
        reason: t('通过管理后台导入签名安装包'),
        // 透传服务端复核摘要，绝不把浏览器自算的整包哈希送上去
        expectedSha256: bundleSha256.value || undefined,
        stepupToken
      });
      applyResult.value = res;
      stage.value = 'done';
      liveMessage.value = t('导入完成，变更将在重启后生效');
      advance('result');
    } catch (err) {
      const data = err instanceof AppImportError ? err.data : null;
      const failure = normalizeError(err);

      /* 403 不在弹窗里画「导入被拒」卡：交给父页走既有拒绝路径 */
      if (failure.reason === 'FORBIDDEN') {
        forbidden.value = true;
        return;
      }

      /*
       * 手打 appId 不符 / 票据失效都不是「包被拒」：留在确认态就地 role=alert 让用户重来。
       * 这两条 rollback.mode 都是 none，根本没有半写入现场，回确认态是安全的。
       */
      const message = err instanceof Error ? err.message : '';
      if (
        data?.detail === 'DETAIL_CONFIRM_MISMATCH' ||
        /CONFIRM_MISMATCH/i.test(message) ||
        failure.reason === 'STEPUP_REQUIRED'
      ) {
        confirmMismatch.value =
          failure.reason === 'STEPUP_REQUIRED'
            ? t('二次验证凭据已失效或未通过，请重新完成二次验证。')
            : t('手打的应用标识与包内标识不一致，本次导入未执行。请返回确认步骤重新输入。');
        step.value = 'confirm';
        liveMessage.value = confirmMismatch.value;
        return;
      }

      applyFailure.value = failure;
      stage.value = failedStageOf(failure, data);
      liveMessage.value = failure.title;
      advance('result');
    } finally {
      window.clearInterval(timer);
      applying.value = false;
    }
  }

  return {
    // 状态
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
    applying,
    busy,
    appId,
    bundleSha256,
    stage,
    liveMessage,
    stepupError,
    confirmMismatch,
    forbidden,
    canValidate,
    canContinue,
    failedStepIndex,
    STEP_ORDER,
    // 动作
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
    stageText,
    // 归一出口（供弹窗兜底展示）
    reasonFailure,
    genericFailure,
    detailOf
  };
}

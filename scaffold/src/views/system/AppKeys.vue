<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t } = useI18n();

/**
 * 应用签名密钥（验签密钥的生命周期管理）
 *
 * === 这一页解决什么 ===
 * 导入安装包需要「用平台私钥签名、用平台公钥验签」。旧做法是运维手工把公钥放进
 * 配置文件，口令散落在聊天工具里，谁也说不清线上到底信任哪一把。
 * 现在密钥由平台生成：公钥自动生效，**私钥只在生成的那一刻出现一次**。
 * （手工放公钥那条路已整条删除 —— 平台不掌握它的私钥就永远轮换不了，
 * 所以库里不存在"平台管不了的密钥"这种条目。）
 *
 * === 为什么页面上的动作都这么"重" ===
 * 生成 / 退休 / 撤销都会改变「什么包能被装上」，属于供应链安全动作：
 * 每个动作都要填原因、过二次验证（邮箱验证码或密码）、写审计、并给**全部超管**发邮件。
 * 所以界面上不提供"一键静默"的路径 —— 包括关弹窗都要多点一下，
 * 因为私钥一旦离开屏幕就再也拿不回来。
 *
 * === 为什么不在弹窗里做 ===
 * 同 `views/system/AppApis.vue`：要能深链、能返回、能进历史栈。密钥是排障时
 * 必须能立刻打开的东西（"指纹对不上"），做成弹窗就得先回到应用列表再点。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldOff,
  ShieldQuestion
} from 'lucide-vue-next';
import StepUpField from '@/components/business/StepUpField.vue';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import {
  ackImportKey,
  generateImportKey,
  listImportKeys,
  requestImportKeyStepup,
  retireImportKey,
  revokeImportKey,
  verifyImportKeyStepup,
  type AppImportKeyAction,
  type AppImportKeyIssued,
  type AppImportKeyItem,
  type AppImportKeyList
} from '@/api/system';
import type { StepUpChallenge, StepUpPayload } from '@/api/types';
import { KEY_READINESS_HINT, KEY_READINESS_TEXT, keyReadinessOf } from '@/utils/appImportMeta';

const auth = useAuthStore();
const toast = useToastStore();
const router = useRouter();

/** 密钥清单（含 status）；null = 还没加载完 */
const data = ref<AppImportKeyList | null>(null);
const loading = ref(false);
const error = ref('');

/**
 * 高危动作权限
 *
 * 页面本身只要 `admin:app:read`（能看才能排障），但一切会改变信任根的动作
 * 都要 `admin:app:lifecycle`；后端还会再判一次**超级管理员**（持有权限码也不够）。
 */
const canOperate = computed(() => auth.hasPermission('admin:app:lifecycle'));

/** 就绪口径：状态没加载出来时区分「加载失败」与「正在加载」，两者提示不同 */
const readiness = computed(() =>
  data.value ? keyReadinessOf(data.value.status, false) : keyReadinessOf(null, !!error.value)
);

const keys = computed<AppImportKeyItem[]>(() => data.value?.keys ?? []);

/** 弹窗：null 表示关闭 */
const dialog = ref<{ mode: AppImportKeyAction; keyId: string } | null>(null);
const reason = ref('');
const dialogError = ref('');
const busy = ref(false);
const stepUpRef = ref<InstanceType<typeof StepUpField> | null>(null);

/** 生成结果（含一次性私钥）；非 null 时弹窗内容切换成「保存私钥」 */
const issued = ref<AppImportKeyIssued | null>(null);
/** 私钥是否已被复制或下载过（用于提示，不是权限判定） */
const issuedTouched = ref(false);

/** 公钥全文查看 */
const pemView = ref<AppImportKeyItem | null>(null);

const DIALOG_TITLE: Record<AppImportKeyAction, string> = {
  generate: '生成新的签名密钥',
  retire: '退休签名密钥',
  revoke: '撤销签名密钥'
};

const DIALOG_DESC: Record<AppImportKeyAction, string> = {
  generate: '将生成一对 Ed25519 密钥。公钥自动配置到服务器并立即生效，私钥只在本页显示一次 —— 关掉就没了。',
  retire: '退休后这把密钥不能再用它签新包，但用它是签过的旧包仍可正常验签。撤销才会让旧包失效。',
  revoke: '撤销后，用这把密钥签名的安装包会立刻验不过。这个动作不可逆，请确认已无可用的旧包。'
};

/** 二次验证是否可用：原因太短时后端会拒，先别让人白等一条验证码 */
const reasonReady = computed(() => reason.value.trim().length >= 4);

/**
 * 时间展示
 *
 * 不引日期库：这一页只显示"什么时候发生的"，`toLocaleString` 足够；
 * 引一个库进来只为了两列时间不值。
 *
 * @param value ISO 时间
 * @returns 可读时间（空值给破折号）
 */
function fmt(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN');
}

/**
 * 操作人展示
 *
 * @param item 密钥记录
 * @returns 形如 `admin@example.com` 的短名
 */
function actorOf(item: AppImportKeyItem): string {
  const user = item.createdBy || {};
  return String(user.username || user.email || '—');
}

/**
 * 状态标签
 *
 * @param status 密钥状态
 * @returns 中文名
 */
function statusLabel(status: AppImportKeyItem['status']): string {
  if (status === 'active') return '生效中';
  if (status === 'retired') return '已退休';
  return '已撤销';
}

/**
 * 复制到剪贴板
 *
 * 🔴 失败必须让人知道：剪贴板权限在非 https / 非用户手势下会被拒，
 *    静默失败会让用户以为复制成功了，粘贴出来是上一次的内容。
 *
 * @param text 待复制内容
 * @param okMessage 成功提示
 * @returns 是否成功
 */
async function copy(text: string, okMessage: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast.push(okMessage);
    return true;
  } catch {
    toast.push('复制失败，请手动选中文本复制', 'danger');
    return false;
  }
}

/** 加载清单 */
async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await listImportKeys();
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('加载失败');
  } finally {
    loading.value = false;
  }
}

/**
 * 打开动作弹窗
 *
 * @param mode 动作
 * @param keyId 目标密钥（生成时为空）
 */
function openDialog(mode: AppImportKeyAction, keyId = ''): void {
  if (!canOperate.value) {
    toast.push('只有超级管理员可以变更签名密钥', 'info');
    return;
  }
  dialog.value = { mode, keyId };
  reason.value = '';
  dialogError.value = '';
  issued.value = null;
  issuedTouched.value = false;
  stepUpRef.value?.reset();
}

/**
 * 关弹窗
 *
 * 🔴 私钥还在屏上时**不许关**：Mask 点击、取消按钮都拦在这里。
 *    这时候关掉等于永久丢失私钥（服务端也不再提供），而用户很可能
 *    只是手滑点了一下背景。所以必须显式点「我已保存」或「稍后再说」。
 */
function closeDialog(): void {
  if (busy.value || issued.value) return;
  dialog.value = null;
}

/**
 * 发码（注入给 StepUpField）
 *
 * 原因随挑战一起登记：票据会绑定「动作 + 目标 keyId」，而原因写进审计与邮件。
 *
 * @param method 验证方式
 * @returns 挑战信息
 */
function issueChallenge(method: 'email' | 'password'): Promise<StepUpChallenge> {
  const ctx = dialog.value;
  if (!ctx) return Promise.reject(new Error('弹窗已关闭，请重新打开'));
  if (!reasonReady.value) return Promise.reject(new Error('请先填写变更原因（至少 4 个字）'));
  return requestImportKeyStepup({
    action: ctx.mode,
    keyId: ctx.keyId || undefined,
    reason: reason.value.trim(),
    method
  });
}

/** 当前动作的主按钮文案 */
const submitLabel = computed(() => {
  const mode = dialog.value?.mode;
  if (busy.value) return mode === 'generate' ? '生成中…' : '提交中…';
  if (mode === 'generate') return '生成密钥';
  if (mode === 'retire') return '确认退休';
  return '确认撤销';
});

/**
 * 执行动作
 *
 * 两段式：先拿一次性 ticket（核验二次验证），再带着 ticket 调业务端点。
 * 票据消费成功之前，服务端不会做任何变更 —— 这也意味着**失败后必须重新验证**，
 * 所以任何失败都顺手 reset 掉验证区。
 */
async function submit(): Promise<void> {
  const ctx = dialog.value;
  if (!ctx || busy.value) return;

  const payload: StepUpPayload | null = stepUpRef.value?.buildPayload() ?? null;
  if (!payload) {
    dialogError.value = stepUpRef.value?.hint() ?? t('请先完成二次验证');
    return;
  }

  busy.value = true;
  dialogError.value = '';
  try {
    // 一次性 ticket：核验通过才有，且消费一次即作废
    const { ticket } = await verifyImportKeyStepup(payload);
    const trimmed = reason.value.trim();

    if (ctx.mode === 'generate') {
      issued.value = await generateImportKey({ ticket, reason: trimmed });
      toast.push('密钥已生成，请立即保存私钥', 'info');
      await load();
      return;
    }

    if (ctx.mode === 'retire') await retireImportKey(ctx.keyId, { ticket, reason: trimmed });
    else await revokeImportKey(ctx.keyId, { ticket, reason: trimmed });

    toast.push(ctx.mode === 'retire' ? '密钥已退休，旧包仍可验签' : '密钥已撤销，用它的包无法再导入');
    dialog.value = null;
    await load();
  } catch (err) {
    dialogError.value = err instanceof Error ? err.message : t('操作失败');
    stepUpRef.value?.reset();
  } finally {
    busy.value = false;
  }
}

/**
 * 私钥另存为 .pem
 *
 * 用 Blob 而不是打开新窗口：私钥一旦进了浏览器地址栏或下载历史代理，
 * 就等于多了一份没人管得住的副本。本地文件是用户能唯一管好的形态。
 */
function downloadPrivateKey(): void {
  const key = issued.value;
  if (!key) return;
  const blob = new Blob([key.privateKeyPem], { type: 'application/x-pem-file' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `app-signing-key-${key.key.keyId}.pem`;
  link.click();
  URL.revokeObjectURL(link.href);
  issuedTouched.value = true;
  toast.push('私钥已保存到下载目录', 'info');
}

/** 复制私钥 */
async function copyPrivateKey(): Promise<void> {
  const key = issued.value;
  if (!key) return;
  if (await copy(key.privateKeyPem, '私钥已复制到剪贴板')) issuedTouched.value = true;
}

/**
 * 确认已保存私钥并关闭
 *
 * 🔴 `ack` 只是**记录操作者的声明**，服务端不校验任何东西（它也没有私钥可比对）。
 *    失败不拦关闭：这条记录的意义是"别再提醒我"，而不是"证明我保存了"。
 */
async function ackAndClose(): Promise<void> {
  const key = issued.value;
  if (!key) return;
  try {
    await ackImportKey(key.key.keyId);
  } catch {
    // 静默：确认失败不影响密钥本身，下次进页还会再提示一次
  }
  issued.value = null;
  issuedTouched.value = false;
  dialog.value = null;
  await load();
}

/** 不确认直接关：保留「私钥未确认」警告，这是用户应得的提醒 */
function closeIssued(): void {
  issued.value = null;
  issuedTouched.value = false;
  dialog.value = null;
}

/** 去开发指南 */
function goGuide(): void {
  void router.push({ name: 'system-app-dev-guide' });
}

onMounted(() => {
  void load();
});
</script>

<template>
  <div class="appkeys">
    <header class="appkeys__head">
      <div class="appkeys__titles">
        <h1 class="appkeys__title">{{ t('应用签名密钥') }}</h1>
        <p class="appkeys__sub">
          {{ t('安装包的可信来源由这里的密钥定义：公钥自动配置到服务器并立即生效，私钥只在生成时下发一次。') }}
        </p>
      </div>
      <div class="appkeys__ops">
        <button class="btn btn--sm" type="button" @click="goGuide">
          <BookOpen :size="14" aria-hidden="true" />
          {{ t('开发指南') }}
        </button>
        <button class="btn btn--sm" type="button" :disabled="loading" @click="load">
          <RefreshCw :size="14" :class="{ 'is-spin': loading }" aria-hidden="true" />
          {{ t('刷新') }}
        </button>
        <button
          class="btn btn--primary btn--sm"
          type="button"
          :disabled="!canOperate"
          :title="canOperate ? t('生成新的签名密钥') : t('需要应用生命周期权限')"
          @click="openDialog('generate')"
        >
          <KeyRound :size="14" aria-hidden="true" />
          {{ t('生成新密钥') }}
        </button>
      </div>
    </header>

    <!-- 就绪状态：把「能不能导包」写在最显眼的地方，省掉"先传上去再被拒"的一轮 -->
    <div class="appkeys__notice" :class="`is-${readiness.tone}`">
      <component
        :is="readiness.tone === 'bad' ? AlertTriangle : readiness.tone === 'ok' ? Check : ShieldQuestion"
        :size="16"
      />
      <div class="appkeys__notice-body">
        <p class="appkeys__notice-title">
          {{ t(KEY_READINESS_TEXT[readiness.code]) }}
          <code v-if="readiness.keyIdShort" class="mono appkeys__notice-id">{{ readiness.keyIdShort }}</code>
        </p>
        <p v-if="KEY_READINESS_HINT[readiness.code]" class="appkeys__notice-hint">
          {{ t(KEY_READINESS_HINT[readiness.code]) }}
        </p>
      </div>
      <button
        v-if="readiness.tone === 'bad' && canOperate"
        class="btn btn--primary btn--sm"
        type="button"
        @click="openDialog('generate')"
      >
        {{ t('立即生成') }}
      </button>
    </div>

    <section class="panel">
      <div v-if="error && !data" class="appkeys__state">
        <p class="appkeys__state-title">{{ t('加载失败') }}</p>
        <p class="appkeys__state-desc">{{ error }}</p>
        <button class="btn btn--sm" type="button" @click="load">{{ t('重试') }}</button>
      </div>

      <div v-else-if="loading && !data" class="appkeys__state">
        <p class="appkeys__state-desc">{{ t('正在读取密钥…') }}</p>
      </div>

      <div v-else-if="keys.length === 0" class="appkeys__state">
        <KeyRound :size="22" class="appkeys__state-ico" />
        <p class="appkeys__state-title">{{ t('还没有签名密钥') }}</p>
        <p class="appkeys__state-desc">{{ t('生成一对密钥后，公钥立即生效；导入应用时会用它校验安装包签名。') }}</p>
        <button v-if="canOperate" class="btn btn--primary btn--sm" type="button" @click="openDialog('generate')">
          {{ t('生成新密钥') }}
        </button>
      </div>

      <div v-else class="table-wrap">
        <table class="table">
          <colgroup>
            <col style="width: 118px" />
            <col style="width: 210px" />
            <col style="width: 86px" />
            <col style="width: 110px" />
            <col style="width: 150px" />
            <col style="width: 118px" />
            <col style="width: 176px" />
          </colgroup>
          <thead>
            <tr>
              <th>{{ t('密钥标识') }}</th>
              <th>{{ t('公钥指纹') }}</th>
              <th>{{ t('状态') }}</th>
              <th>{{ t('创建人') }}</th>
              <th>{{ t('创建时间') }}</th>
              <th>{{ t('私钥确认') }}</th>
              <th>{{ t('操作') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in keys" :key="item.keyId">
              <td>
                <span class="mono appkeys__id" :title="item.keyId">{{ item.keyId }}</span>
              </td>
              <td>
                <button
                  class="appkeys__fp mono"
                  type="button"
                  :title="t('点击复制完整指纹')"
                  @click="copy(item.fingerprint, '指纹已复制')"
                >
                  {{ item.fingerprint.replace('SHA256:', '').slice(0, 14) }}…
                  <Copy :size="12" aria-hidden="true" />
                </button>
              </td>
              <td>
                <span
                  class="tag"
                  :class="item.status === 'active' ? 'tag--ok' : item.status === 'revoked' ? 'tag--off' : ''"
                >
                  {{ statusLabel(item.status) }}
                </span>
              </td>
              <td><span class="appkeys__who">{{ actorOf(item) }}</span></td>
              <td><span class="mono appkeys__time">{{ fmt(item.createdAt) }}</span></td>
              <td>
                <span v-if="item.confirmedAt" class="appkeys__ok">{{ t('已确认') }}</span>
                <span v-else class="appkeys__warn">{{ t('未确认') }}</span>
              </td>
              <td class="appkeys__row-acts">
                <button class="btn btn--ghost btn--sm" type="button" @click="pemView = item">
                  {{ t('公钥') }}
                </button>
                <button
                  v-if="canOperate && item.status === 'active'"
                  class="btn btn--ghost btn--sm"
                  type="button"
                  @click="openDialog('retire', item.keyId)"
                >
                  <RotateCcw :size="13" aria-hidden="true" />
                  {{ t('退休') }}
                </button>
                <button
                  v-if="canOperate && item.status !== 'revoked'"
                  class="btn btn--ghost btn--sm appkeys__danger"
                  type="button"
                  @click="openDialog('revoke', item.keyId)"
                >
                  <ShieldOff :size="13" aria-hidden="true" />
                  {{ t('撤销') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <p class="appkeys__foot-note">
      {{ t('签名的包与普通包走同一条导入链路：验签失败会在校验阶段就被拦下，不会写入任何文件或数据。') }}
    </p>

    <!-- 生成 / 退休 / 撤销 ------------------------------------------------ -->
    <Teleport to="body">
      <div v-if="dialog" class="modal-mask" v-mask-close="closeDialog">
        <div
          class="modal modal--md appkeys-dlg"
          role="dialog"
          aria-modal="true"
          aria-labelledby="appkeys-dlg-title"
          @click.stop
        >
          <header class="modal__head">
            <span id="appkeys-dlg-title" class="modal__title">
              {{ issued ? t('保存私钥') : t(DIALOG_TITLE[dialog.mode]) }}
            </span>
            <button
              class="appkeys-dlg__x"
              type="button"
              :disabled="busy || !!issued"
              :aria-label="t('关闭')"
              @click="closeDialog"
            >
              ✕
            </button>
          </header>

          <!-- 私钥一次交付：整个弹窗最重要的画面 -->
          <div v-if="issued" class="modal__body appkeys-dlg__body">
            <div class="appkeys-issued__warn" role="alert">
              <AlertTriangle :size="18" aria-hidden="true" />
              <div>
                <strong>{{ t('这是私钥唯一一次出现') }}</strong>
                <p>
                  {{ t('服务器不保存私钥，关闭后任何人也无法再取回。丢了只能重新生成（旧密钥会退休，已发布的旧包仍可验签）。') }}
                </p>
              </div>
            </div>

            <dl class="appkeys-issued__meta">
              <div>
                <dt>{{ t('密钥标识') }}</dt>
                <dd class="mono">{{ issued.key.keyId }}</dd>
              </div>
              <div>
                <dt>{{ t('公钥指纹') }}</dt>
                <dd class="mono">{{ issued.key.fingerprint }}</dd>
              </div>
              <div v-if="issued.retiredKeyId">
                <dt>{{ t('已退休的旧密钥') }}</dt>
                <dd class="mono">{{ issued.retiredKeyId }}</dd>
              </div>
              <div>
                <dt>{{ t('超管通知') }}</dt>
                <dd>{{ issued.notified.mailed }} / {{ issued.notified.total }} {{ t('人已收到邮件') }}</dd>
              </div>
            </dl>

            <label class="field">
              <span class="field__label">{{ t('私钥（PKCS#8 PEM）') }}</span>
              <textarea class="input mono appkeys-issued__pem" rows="7" readonly :value="issued.privateKeyPem" />
            </label>

            <div class="appkeys-issued__acts">
              <button class="btn btn--sm" type="button" @click="copyPrivateKey">
                <Copy :size="14" aria-hidden="true" /> {{ t('复制私钥') }}
              </button>
              <button class="btn btn--sm" type="button" @click="downloadPrivateKey">
                <Download :size="14" aria-hidden="true" /> {{ t('下载 .pem') }}
              </button>
              <span class="appkeys-issued__hint">{{ t('保存到只有你能访问的机器上，别放进仓库、别贴聊天工具。') }}</span>
            </div>
          </div>

          <!-- 动作确认 + 二次验证 -->
          <div v-else class="modal__body appkeys-dlg__body">
            <p class="appkeys-dlg__desc">{{ t(DIALOG_DESC[dialog.mode]) }}</p>

            <div
              v-if="dialog.mode !== 'generate' && dialog.keyId"
              class="appkeys-dlg__target"
            >
              <span class="appkeys-dlg__target-label">{{ t('目标密钥') }}</span>
              <code class="mono">{{ dialog.keyId }}</code>
            </div>

            <label class="field">
              <span class="field__label">{{ t('变更原因（会写进审计与超管通知）') }}</span>
              <input
                v-model="reason"
                class="input"
                maxlength="200"
                :placeholder="t('例如：例行轮换 / 私钥疑似泄露 / 首次启用')"
                :disabled="busy"
              />
            </label>
            <p v-if="!reasonReady" class="appkeys-dlg__hint">{{ t('至少 4 个字 —— 原因要能让人事后看懂为什么动了信任根。') }}</p>

            <StepUpField
              ref="stepUpRef"
              action="app.import-key"
              :target-id="null"
              :target-key="`${dialog.mode}:${dialog.keyId || '-'}`"
              :issue="issueChallenge"
              :disabled="busy || !reasonReady"
            />

            <p v-if="dialogError" class="appkeys-dlg__error" role="alert">{{ dialogError }}</p>
          </div>

          <footer class="modal__foot">
            <template v-if="issued">
              <button class="btn btn--ghost btn--sm" type="button" @click="closeIssued">
                {{ t('稍后再说') }}
              </button>
              <button class="btn btn--primary btn--sm" type="button" @click="ackAndClose">
                <Check :size="14" aria-hidden="true" /> {{ t('我已保存，关闭') }}
              </button>
            </template>
            <template v-else>
              <button class="btn btn--ghost btn--sm" type="button" :disabled="busy" @click="closeDialog">
                {{ t('取消') }}
              </button>
              <button
                class="btn btn--sm"
                :class="dialog.mode === 'revoke' ? 'btn--danger' : 'btn--primary'"
                type="button"
                :disabled="busy || !reasonReady || !stepUpRef?.ready"
                @click="submit"
              >
                <Loader2 v-if="busy" :size="14" class="is-spin" aria-hidden="true" />
                {{ submitLabel }}
              </button>
            </template>
          </footer>
        </div>
      </div>
    </Teleport>

    <!-- 公钥全文 ---------------------------------------------------------- -->
    <Teleport to="body">
      <div v-if="pemView" class="modal-mask" v-mask-close="() => (pemView = null)">
        <div class="modal modal--md" role="dialog" aria-modal="true" aria-labelledby="appkeys-pem-title" @click.stop>
          <header class="modal__head">
            <span id="appkeys-pem-title" class="modal__title">{{ t('公钥（服务端验签用）') }}</span>
            <button class="appkeys-dlg__x" type="button" :aria-label="t('关闭')" @click="pemView = null">✕</button>
          </header>
          <div class="modal__body">
            <p class="appkeys-pem__meta">
              <span class="mono">{{ pemView.keyId }}</span>
              <span class="appkeys__muted">{{ statusLabel(pemView.status) }}</span>
            </p>
            <textarea class="input mono appkeys-issued__pem" rows="9" readonly :value="pemView.publicKeyPem" />
          </div>
          <footer class="modal__foot">
            <button class="btn btn--ghost btn--sm" type="button" @click="pemView = null">{{ t('关闭') }}</button>
            <button class="btn btn--sm" type="button" @click="copy(pemView.publicKeyPem, '公钥已复制')">
              <Copy :size="14" aria-hidden="true" /> {{ t('复制公钥') }}
            </button>
          </footer>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.appkeys {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
}

.appkeys__head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}

.appkeys__titles {
  flex: 1 1 260px;
  min-width: 0;
}

.appkeys__title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.appkeys__sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--mauth-text-soft);
  line-height: 1.6;
}

.appkeys__ops {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

/* ── 就绪状态条 ─────────────────────────────────────────────── */
.appkeys__notice {
  --tone: var(--mauth-text-soft);
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 14px;
  border-radius: var(--mauth-radius-sm, 10px);
  border: 1px solid color-mix(in srgb, var(--tone) 24%, transparent);
  background: color-mix(in srgb, var(--tone) 7%, var(--mauth-surface));
  color: var(--mauth-text);
}

.appkeys__notice > svg {
  flex: none;
  margin-top: 1px;
  color: var(--tone);
}

.appkeys__notice.is-ok {
  --tone: var(--mauth-success);
}

.appkeys__notice.is-warn {
  --tone: var(--mauth-warning, #b8860b);
}

.appkeys__notice.is-bad {
  --tone: var(--mauth-danger);
}

.appkeys__notice-body {
  flex: 1 1 auto;
  min-width: 0;
}

.appkeys__notice-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--tone);
}

.appkeys__notice-id {
  margin-left: 8px;
  padding: 1px 5px;
  border-radius: var(--mauth-radius-xs);
  background: color-mix(in srgb, var(--mauth-text) 8%, transparent);
  font-size: 11px;
  color: var(--mauth-text-soft);
}

.appkeys__notice-hint {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
}

/* ── 空态 / 错误态 ──────────────────────────────────────────── */
.appkeys__state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 32px 16px;
  text-align: center;
}

.appkeys__state-ico {
  color: var(--mauth-text-soft);
}

.appkeys__state-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.appkeys__state-desc {
  margin: 0;
  font-size: 12px;
  color: var(--mauth-text-soft);
  max-width: 46ch;
  line-height: 1.6;
}

/* ── 表格 ───────────────────────────────────────────────────── */
.appkeys__id {
  display: block;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.appkeys__fp {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  font-size: 12px;
  color: var(--mauth-text-mid);
  cursor: pointer;
}

.appkeys__fp:hover {
  color: var(--mauth-primary);
}

.appkeys__who {
  font-size: 12px;
  color: var(--mauth-text-mid);
}

.appkeys__time {
  font-size: 12px;
  color: var(--mauth-text-soft);
}

.appkeys__muted {
  color: var(--mauth-text-faint);
}

.appkeys__ok {
  font-size: 12px;
  color: var(--mauth-success);
}

.appkeys__warn {
  font-size: 12px;
  /* 与上面 `.appkeys__ok` 同一套写法：警告色由配色层给，不在组件里留色值兜底 */
  color: var(--mauth-warning);
}

.appkeys__row-acts {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-wrap: wrap;
}

.appkeys__danger {
  color: var(--mauth-danger);
}

.appkeys__foot-note {
  margin: 0;
  font-size: 12px;
  color: var(--mauth-text-faint);
  line-height: 1.6;
}

/* ── 弹窗 ───────────────────────────────────────────────────── */
.appkeys-dlg__x {
  margin-left: auto;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: var(--mauth-radius-xs);
  background: transparent;
  color: var(--mauth-text-soft);
  cursor: pointer;
}

.appkeys-dlg__x:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.appkeys-dlg__body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.appkeys-dlg__desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--mauth-text-mid);
}

.appkeys-dlg__target {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--mauth-radius-sm, 8px);
  background: var(--mauth-surface-2, color-mix(in srgb, var(--mauth-text) 5%, transparent));
  font-size: 12px;
}

.appkeys-dlg__target-label {
  color: var(--mauth-text-soft);
}

.appkeys-dlg__hint {
  margin: -4px 0 0;
  font-size: 12px;
  color: var(--mauth-text-faint);
}

.appkeys-dlg__error {
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--mauth-radius-sm, 8px);
  background: color-mix(in srgb, var(--mauth-danger) 10%, transparent);
  color: var(--mauth-danger);
  font-size: 12px;
}

/* ── 私钥交付 ───────────────────────────────────────────────── */
.appkeys-issued__warn {
  display: flex;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--mauth-radius-sm, 10px);
  border: 1px solid color-mix(in srgb, var(--mauth-danger) 30%, transparent);
  background: color-mix(in srgb, var(--mauth-danger) 8%, transparent);
  color: var(--mauth-text);
}

.appkeys-issued__warn > svg {
  flex: none;
  color: var(--mauth-danger);
}

.appkeys-issued__warn strong {
  display: block;
  font-size: 13px;
  color: var(--mauth-danger);
}

.appkeys-issued__warn p {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-mid);
}

.appkeys-issued__meta {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 8px 16px;
  margin: 0;
  font-size: 12px;
}

.appkeys-issued__meta dt {
  color: var(--mauth-text-soft);
  font-size: 11px;
}

.appkeys-issued__meta dd {
  margin: 2px 0 0;
  color: var(--mauth-text);
  word-break: break-all;
}

.appkeys-issued__pem {
  width: 100%;
  resize: vertical;
  font-size: 12px;
  line-height: 1.5;
  word-break: break-all;
}

.appkeys-issued__acts {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.appkeys-issued__hint {
  font-size: 12px;
  color: var(--mauth-text-faint);
}

.appkeys-pem__meta {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 8px;
  font-size: 12px;
}

.is-spin {
  animation: appkeys-spin 0.9s linear infinite;
}

@keyframes appkeys-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .is-spin {
    animation: none;
  }
}
</style>

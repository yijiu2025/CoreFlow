<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 个人中心（访问令牌 / 修改密码 / 第三方账号）
 *
 * 三个页签都是**只动自己**的数据：接口按会话里的 userId 过滤，页面不传用户参数，
 * 因此这里不做任何"是不是我"的判断，也不出现用户选择器。
 *
 * === 令牌明文的处理 ===
 * 明文只在创建响应里出现一次。本页把它放在独立的弹窗里展示并提示复制；
 * 关闭即从内存里清掉（`created = null`），不写 localStorage、不写 URL、
 * 不进任何提示条（toast 会被截图转发，等于二次泄漏）。
 *
 * === 空态 ===
 * 空数据仍保留表头 + 一行空状态（`.table-empty`），不塌成一句灰字 —— 表格骨架
 * 本身在告诉用户"这里本该有哪些列"，与用户详情页的写法保持一致。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Link2,
  Lock,
  Mail,
  Plus,
  Trash2,
  Unlink,
  X
} from 'lucide-vue-next';
import {
  authorizeMyIdentityBind,
  createMyToken,
  listMyIdentities,
  listMyTokens,
  revokeMyToken,
  unbindMyIdentity
} from '@/api/user-center';
import type {
  ApiTokenCreated,
  ApiTokenRow,
  BoundIdentityRow,
  IdentityProviderOption,
  TokenAppOption,
  TokenPermissionOption,
  TokenScopeOption
} from '@/api/user-center';
import { changePassword, sendResetLink } from '@/api/session';
import { generateCaptcha, verifyCaptcha } from '@/api/verify';
import type { Captcha } from '@/api/verify';
import { useMaskDismiss } from '@/composables/useMaskDismiss';
import PersonalPage from '@/components/business/PersonalPage.vue';
import { useAuthStore } from '@/stores/auth';
import { useConfirmStore } from '@/stores/confirm';
import { useToastStore } from '@/stores/toast';

type Tab = 'tokens' | 'password' | 'identities';

const toast = useToastStore();
const confirmStore = useConfirmStore();
const auth = useAuthStore();

/** 当前页签 */
const tab = ref<Tab>('tokens');

/**
 * 切页签
 *
 * 第三方绑定是低频数据，首次切过去才请求；令牌是默认页，进页面就拉。
 * 改密是纯表单，不需要预加载。
 *
 * @param next 目标页签
 */
function selectTab(next: Tab): void {
  tab.value = next;
  if (next === 'identities' && !identitiesLoaded.value && !identitiesLoading.value) {
    void loadIdentities();
  }
  /* 图形码搬到弹窗里了：打开弹窗时才加载，这里不再预取 */
}

/* ── 访问令牌 ─────────────────────────────────────────────── */

const tokens = ref<ApiTokenRow[]>([]);
const scopeOptions = ref<TokenScopeOption[]>([]);
const appOptions = ref<TokenAppOption[]>([]);
const permissionOptions = ref<TokenPermissionOption[]>([]);
const selectedAppId = ref('admin');
const maxTokens = ref(20);
const tokensLoading = ref(false);
const tokensError = ref('');
/** 正在删除的令牌 id（防连点） */
const revokingId = ref<number | null>(null);

/** 已用 / 上限（页头读数） */
const tokenCountLabel = computed(() => `${tokens.value.length} / ${maxTokens.value}`);

/**
 * 拉我的令牌
 *
 * @param appId 用于计算权限候选的应用作用域（缺省由服务端回落 admin）
 */
async function loadTokens(appId?: string): Promise<void> {
  tokensLoading.value = true;
  tokensError.value = '';
  try {
    const data = await listMyTokens(appId);
    tokens.value = data.tokens;
    scopeOptions.value = data.availableScopes;
    appOptions.value = data.availableApps || [];
    permissionOptions.value = data.availablePermissions || [];
    selectedAppId.value = data.selectedAppId || 'admin';
    maxTokens.value = data.maxTokens;
  } catch (err) {
    tokensError.value = err instanceof Error ? err.message : t('令牌列表加载失败');
  } finally {
    tokensLoading.value = false;
  }
}

/** 新建弹窗 */
const createOpen = ref(false);
const formName = ref('');
const formAppId = ref('admin');
const formPermissions = ref<string[]>([]);
const formScopes = ref<string[]>(['profile']);
const formExpiresDays = ref<number | null>(90);
const creating = ref(false);
const formError = ref('');

/**
 * 默认数据范围
 *
 * `profile` 是最小可用的公开资料 scope；注册表里没有时退回第一个候选项，
 * 不硬编码一个当前版本可能不存在的 id。
 *
 * @returns 默认勾选项
 */
function defaultScopes(): string[] {
  const ids = scopeOptions.value.map(item => item.id);
  if (ids.includes('profile')) return ['profile'];
  return ids.length ? [ids[0]] : [];
}

/** 打开新建弹窗（每次重置，避免上一次的输入残留） */
function openCreate(): void {
  if (tokens.value.length >= maxTokens.value) return;
  formName.value = '';
  formAppId.value = selectedAppId.value || 'admin';
  formPermissions.value = permissionOptions.value.map(item => item.code);
  formScopes.value = defaultScopes();
  formExpiresDays.value = 90;
  formError.value = '';
  createOpen.value = true;
}

/**
 * 切换应用作用域：重新拉该应用下账号可授予的权限候选
 */
async function onAppChange(): Promise<void> {
  await loadTokens(formAppId.value);
  formPermissions.value = permissionOptions.value.map(item => item.code);
}

/** 展示明文的一次性弹窗（关闭即清空） */
const created = ref<ApiTokenCreated | null>(null);
const copyState = ref<'idle' | 'copied' | 'failed'>('idle');

/**
 * 提交新建
 *
 * 成功后先关表单、再开明文弹窗：明文只存在于这一条响应里，页面刷新即不可恢复。
 */
async function submitCreate(): Promise<void> {
  if (creating.value) return;
  const name = formName.value.trim();
  if (!name) {
    formError.value = '请填写令牌名称';
    return;
  }

  creating.value = true;
  formError.value = '';
  try {
    const row = await createMyToken({
      name,
      appId: formAppId.value,
      permissions: formPermissions.value.length ? formPermissions.value : undefined,
      scopes: formScopes.value,
      expiresInDays: formExpiresDays.value ?? undefined
    });
    createOpen.value = false;
    created.value = row;
    copyState.value = 'idle';
    toast.push(`令牌「${row.name}」已创建`);
    await loadTokens();
  } catch (err) {
    formError.value = err instanceof Error ? err.message : t('创建失败');
  } finally {
    creating.value = false;
  }
}

/**
 * 复制明文
 *
 * 优先 Clipboard API；不可用（非 HTTPS / 旧浏览器）时退回 textarea + execCommand。
 *
 * @param text 待复制文本
 * @returns 是否复制成功
 */
function fallbackCopy(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  return ok;
}

/** 复制当前明文 */
async function copySecret(): Promise<void> {
  const text = created.value?.token;
  if (!text) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copyState.value = 'copied';
      return;
    }
    copyState.value = fallbackCopy(text) ? 'copied' : 'failed';
  } catch {
    copyState.value = fallbackCopy(text) ? 'copied' : 'failed';
  }
}

/** 关闭明文弹窗：明文随之从组件状态里消失，之后只能重新创建 */
function closeSecret(): void {
  created.value = null;
  copyState.value = 'idle';
}

/**
 * 删除令牌（软吊销）
 *
 * @param row 令牌行
 */
async function askRevoke(row: ApiTokenRow): Promise<void> {
  if (revokingId.value !== null) return;
  const ok = await confirmStore.ask({
    title: t('删除访问令牌'),
    message: `删除后，使用「${row.name}」的脚本或工具会立即失效，且无法恢复。`,
    confirmText: t('删除'),
    danger: true
  });
  if (!ok) return;

  revokingId.value = row.id;
  tokensError.value = '';
  try {
    await revokeMyToken(row.id);
    toast.push('令牌已删除');
    await loadTokens();
  } catch (err) {
    toast.pushError(err, '删除失败');
  } finally {
    revokingId.value = null;
  }
}

/* ── 第三方账号 ───────────────────────────────────────────── */

const identities = ref<BoundIdentityRow[]>([]);
const providers = ref<IdentityProviderOption[]>([]);
const identitiesLoading = ref(false);
const identitiesError = ref('');
/** 是否已成功拉取过（切页签时避免重复请求） */
const identitiesLoaded = ref(false);
/** 正在解绑的行 id */
const unbindingId = ref<number | null>(null);

/** 尚未绑定的 provider（已绑定的不出现在"可绑定"列表里，避免重复入口） */
const unboundProviders = computed(() => providers.value.filter(item => !item.bound));

/** 正在发起绑定的 provider（防连点，同时决定按钮文案） */
const bindingProvider = ref<string | null>(null);

/** 轮询弹窗关闭的定时器（组件卸载时统一清掉，避免定时器泄漏） */
const popupTimers = new Set<number>();

/** 关掉全部轮询定时器 */
function clearPopupTimers(): void {
  for (const timer of popupTimers) window.clearInterval(timer);
  popupTimers.clear();
}

/**
 * 等弹窗被关闭
 *
 * 回调页在服务端渲染（浏览器 302 过来，拿不到 SPA 的上下文），它自己处理完就
 * `window.close()`；这里只负责"关了之后刷新列表"。不传 `postMessage`：
 * 跨域消息要指定 targetOrigin，而打开方 origin 与回调方 origin 不同，
 * 用 `'*'` 就变成任何页面都能伪造一个"绑定成功"，反而更差。
 *
 * @param popup 弹窗窗口对象
 */
function waitForPopupClose(popup: Window): Promise<void> {
  return new Promise<void>(resolve => {
    const timer = window.setInterval(() => {
      if (!popup.closed) return;
      window.clearInterval(timer);
      popupTimers.delete(timer);
      resolve();
    }, 500);
    popupTimers.add(timer);
    // 兜底：5 分钟后停止轮询（用户可能把弹窗丢在一边不管）
    const guard = window.setTimeout(
      () => {
        window.clearInterval(timer);
        popupTimers.delete(timer);
        resolve();
      },
      5 * 60 * 1000
    );
    popupTimers.add(guard);
  });
}

/**
 * 发起绑定：弹窗打开第三方授权页 → 用户授权 → 回调页自关 → 刷新列表
 *
 * 🔴 弹窗必须在 `await` **之前**打开，否则浏览器会认为不是用户手势而拦掉；
 *    因此先开一张空白页，拿到地址后再 `location.replace` 过去。
 *
 * @param item 可绑定平台
 */
async function bindIdentity(item: IdentityProviderOption): Promise<void> {
  if (bindingProvider.value) return;
  bindingProvider.value = item.provider;
  identitiesError.value = '';

  const popup = window.open('about:blank', 'identity-bind', 'width=520,height=680');
  if (!popup) {
    identitiesError.value = '浏览器拦截了弹窗，请允许本站弹窗后重试';
    bindingProvider.value = null;
    return;
  }

  try {
    const data = await authorizeMyIdentityBind(item.provider);
    popup.location.replace(data.authorizeUrl);
    await waitForPopupClose(popup);
    await loadIdentities();
    // 绑定结果由回调页展示，这里只提示"已完成"或"未完成"（用户可能中途关掉）
    const bound = identities.value.some(row => row.provider === item.provider);
    if (bound) toast.push(`已绑定${item.label}`);
    else toast.push('未完成绑定');
  } catch (err) {
    popup.close();
    identitiesError.value = err instanceof Error ? err.message : t('发起绑定失败');
  } finally {
    bindingProvider.value = null;
  }
}

onBeforeUnmount(clearPopupTimers);
/* 倒计时定时器必须随页面卸载清掉：留在后台每秒醒一次，也不会有第二次用到它 */
onBeforeUnmount(() => {
  if (resendTimer) {
    clearInterval(resendTimer);
    resendTimer = null;
  }
});

/** 拉我的第三方绑定 */
async function loadIdentities(): Promise<void> {
  identitiesLoading.value = true;
  identitiesError.value = '';
  try {
    const data = await listMyIdentities();
    identities.value = data.identities;
    providers.value = data.providers;
    identitiesLoaded.value = true;
  } catch (err) {
    identitiesError.value = err instanceof Error ? err.message : t('绑定列表加载失败');
  } finally {
    identitiesLoading.value = false;
  }
}

/**
 * 解绑
 *
 * 服务端会拒绝"唯一登录方式"的解绑，页面不重复判一遍 —— 两套判据迟早会不一致。
 *
 * @param row 绑定行
 */
async function askUnbind(row: BoundIdentityRow): Promise<void> {
  if (unbindingId.value !== null) return;
  const name = row.displayName ? `${row.providerLabel} · ${row.displayName}` : row.providerLabel;
  const ok = await confirmStore.ask({
    title: t('解绑第三方账号'),
    message: `确认解绑「${name}」？解绑后该账号将不再与本账号关联。`,
    confirmText: t('解绑'),
    danger: true
  });
  if (!ok) return;

  unbindingId.value = row.id;
  identitiesError.value = '';
  try {
    await unbindMyIdentity(row.id);
    toast.push('已解绑');
    await loadIdentities();
  } catch (err) {
    toast.pushError(err, '解绑失败');
  } finally {
    unbindingId.value = null;
  }
}

/* ── 修改密码 ───────────────────────────────────────────────
 *
 * 只动自己：`PUT /session/password` 由服务端按会话里的 userId 取凭证，页面不发用户参数。
 *
 * 🔴 登录设备**不在这里**：主题版式（`themes/<包>/<设备>/profile/`）已经在「个人资料」
 *    里承载了设备列表与踢下线，而且手机版式也必须能用。在账号与安全页再放一份，
 *    就是两套 UI 做同一件事 —— 改一处漏一处，用户还会疑惑"哪份是真的"。
 */

const oldPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const changingPwd = ref(false);
const pwdError = ref('');

/* ── 改密的第二道闸：图形验证码（弹窗）+ 两种改密方式 ────────
 *
 * 为什么图形码要弹窗：它是"确认是本人再发信"的一次性闸门，不是常驻表单字段。
 * 塞在表单格子里时它平时不可见（还没到发信那步），占着格子又看不清 ——
 * 弹窗把它放到"要点发送的那一刻"，图片也放得更大。
 *
 * 两种方式的分工：
 *   · 邮箱验证码 —— 记得当前密码，想换个密码：旧密码 + 邮箱码双确认，当场生效；
 *   · 邮件恢复链接 —— 忘了当前密码：发一封带一次性链接的邮件（30 分钟），点开在
 *     新页面设新密码。链接页在登录应用里（后端 `send-reset-link` 原生支持）。
 *
 * 两条路的顺序都一样：图形码验证通过 → 才允许发邮件 → 邮箱码/链接验证 → 才允许提交。
 */
const boundEmail = computed(() => auth.me?.email || '');
/** 当前改密方式：code = 邮箱验证码（当场改）；link = 邮件恢复链接（去邮件里改） */
const pwdMode = ref<'code' | 'link'>('code');

const captcha = ref<Captcha | null>(null);
const captchaValue = ref('');
const captchaLoading = ref(false);
const captchaError = ref('');
/** 弹窗开关 */
const captchaOpen = ref(false);
/** 弹窗确认后要做的动作：发邮箱码（当场改密）或发恢复链接 */
const captchaAction = ref<'send-code' | 'send-link'>('send-code');
const emailCode = ref('');
const emailSending = ref(false);
const linkSending = ref(false);
/** 发码冷却剩余秒数（后端 60s 一条，倒计时只是把规则提前显示出来） */
const resendIn = ref(0);
let resendTimer: ReturnType<typeof setInterval> | null = null;
/** 发码时用的那张图形码标识：邮箱码与它绑定，提交时必须回传同一个 */
const sentCaptchaKey = ref('');

/**
 * 换一张图形验证码
 *
 * 失败不清空旧图：清掉会让弹窗里变成一块空白，用户不知道是"没加载"还是"没图"。
 *
 * @returns {Promise<void>}
 */
async function loadCaptcha(): Promise<void> {
  captchaLoading.value = true;
  captchaError.value = '';
  try {
    captcha.value = await generateCaptcha();
  } catch (err) {
    captchaError.value = err instanceof Error ? err.message : t('验证码加载失败');
  } finally {
    captchaLoading.value = false;
  }
}

/**
 * 打开图形验证弹窗
 *
 * @param action 确认后要执行的动作
 */
function openCaptcha(action: 'send-code' | 'send-link'): void {
  pwdError.value = '';
  if (!boundEmail.value) {
    pwdError.value = '当前账号没有绑定邮箱，无法使用邮箱方式改密';
    return;
  }
  captchaAction.value = action;
  captchaValue.value = '';
  captchaError.value = '';
  captchaOpen.value = true;
  /* 每次弹窗都是新的一张：旧图可能已被消费（一次性） */
  void loadCaptcha();
}

/* 三个弹窗的遮罩关闭都要防"按住内部拖到弹窗外"误关（见 useMaskDismiss 注释） */
const captchaMask = useMaskDismiss(closeCaptcha);
const createMask = useMaskDismiss(() => (createOpen.value = false));
const secretMask = useMaskDismiss(closeSecret);

function closeCaptcha(): void {
  captchaOpen.value = false;
  captchaValue.value = '';
}

/** 开始重发倒计时 */
function startResendCountdown(seconds = 60): void {
  if (resendTimer) clearInterval(resendTimer);
  resendIn.value = seconds;
  resendTimer = setInterval(() => {
    resendIn.value -= 1;
    if (resendIn.value <= 0 && resendTimer) {
      clearInterval(resendTimer);
      resendTimer = null;
    }
  }, 1000);
}

/**
 * 弹窗确认：校验图形码，并按动作继续
 *
 * `send-code`：verify-captcha 带 email，校验通过**当场发出**邮箱码（一次请求两件事）。
 * `send-link`：verify-captcha 只标记"人已验证"，真正的发信由 `send-reset-link`
 * 完成 —— 它要求 captchaKey 处于已验证状态并消费掉（防脚本刷邮件）。
 *
 * @returns {Promise<void>}
 */
async function confirmCaptcha(): Promise<void> {
  if (captchaLoading.value || emailSending.value || linkSending.value) return;
  if (!captcha.value) {
    captchaError.value = '验证码还没加载出来，请点图片重试';
    return;
  }
  if (!captchaValue.value.trim()) {
    captchaError.value = '请填写图形验证码';
    return;
  }

  try {
    if (captchaAction.value === 'send-code') {
      emailSending.value = true;
      const result = await verifyCaptcha({
        captchaKey: captcha.value.captchaKey,
        captchaValue: captchaValue.value.trim(),
        email: boundEmail.value
      });
      if (!result.emailSent) {
        captchaError.value = '验证通过，但邮件没发出去，请联系管理员检查邮件服务';
        return;
      }
      sentCaptchaKey.value = captcha.value.captchaKey;
      captchaOpen.value = false;
      captchaValue.value = '';
      toast.push(`验证码已发送到 ${boundEmail.value}`);
      startResendCountdown(60);
    } else {
      linkSending.value = true;
      await verifyCaptcha({
        captchaKey: captcha.value.captchaKey,
        captchaValue: captchaValue.value.trim()
      });
      /* 服务端会消费这张已验证的图形码；发送后本地的它也随之作废 */
      await sendResetLink(boundEmail.value, captcha.value.captchaKey);
      captchaOpen.value = false;
      captchaValue.value = '';
      toast.push('重置链接已发送，请到邮箱查收（注意垃圾箱）');
    }
  } catch (err) {
    captchaError.value = err instanceof Error ? err.message : t('发送失败');
    /* 图形码错了也换一张：同一张反复试只会一直错 */
    await loadCaptcha();
    captchaValue.value = '';
  } finally {
    emailSending.value = false;
    linkSending.value = false;
  }
}

/** 两次输入是否不一致（只在确认框有内容时提示，不打断输入过程） */
const pwdMismatch = computed(() => confirmPassword.value.length > 0 && confirmPassword.value !== newPassword.value);

/** 是否已有密码（验证码注册/登录的账号没设过密码，不需要输入当前密码） */
const hasPassword = computed(() => auth.me?.hasPassword !== false);

/**
 * 密码强度规则（与后端 validatePasswordStrength 默认策略同口径）
 *
 * 仅用于即时展示与提交前预检；最终判定仍以服务端为准。
 */
const PASSWORD_RULES = [
  { key: 'length', label: '至少 8 位', test: (value: string) => value.length >= 8 },
  { key: 'upper', label: '包含大写字母', test: (value: string) => /[A-Z]/.test(value) },
  { key: 'lower', label: '包含小写字母', test: (value: string) => /[a-z]/.test(value) },
  { key: 'digit', label: '包含数字', test: (value: string) => /[0-9]/.test(value) },
  { key: 'bytes', label: '不超过 72 字节', test: (value: string) => new TextEncoder().encode(value).length <= 72 }
] as const;

const passwordChecks = computed(() =>
  PASSWORD_RULES.map(rule => ({ key: rule.key, label: rule.label, ok: rule.test(newPassword.value) }))
);

/**
 * 取第一条不满足的密码强度错误（文案与服务端一致）
 *
 * @param value 待校验密码
 * @returns 错误文案；空串表示通过
 */
function firstPasswordPolicyError(value: string): string {
  if (!value) return '请输入新密码';
  if (value.length < 8) return '密码长度不能少于 8 个字符';
  if (value.length > 128) return '密码长度不能超过 128 个字符';
  if (new TextEncoder().encode(value).length > 72) return '密码长度不能超过 72 字节（中文字符按 3 字节计）';
  if (!/[A-Z]/.test(value)) return '密码必须包含至少一个大写字母';
  if (!/[a-z]/.test(value)) return '密码必须包含至少一个小写字母';
  if (!/[0-9]/.test(value)) return '密码必须包含至少一个数字';
  return '';
}

/**
 * 提交改密 / 首次设置密码
 *
 * 已有密码必须验当前密码；验证码账号（无密码凭证）跳过当前密码，凭邮箱验证码设置。
 * 复杂度在前端即时提示并预检，最终仍由服务端 `validatePasswordStrength` 判定。
 *
 * @returns {Promise<void>}
 */
async function submitPassword(): Promise<void> {
  if (changingPwd.value) return;
  pwdError.value = '';
  const hadPassword = hasPassword.value;
  if (hadPassword && !oldPassword.value) {
    pwdError.value = '请输入当前密码';
    return;
  }
  const strengthError = firstPasswordPolicyError(newPassword.value);
  if (strengthError) {
    pwdError.value = strengthError;
    return;
  }
  if (newPassword.value !== confirmPassword.value) {
    pwdError.value = '两次输入的新密码不一致';
    return;
  }
  if (hadPassword && newPassword.value === oldPassword.value) {
    pwdError.value = '新密码不能与当前密码相同';
    return;
  }
  if (!hadPassword && !boundEmail.value) {
    pwdError.value = '当前账号未绑定邮箱，无法设置密码';
    return;
  }
  /*
   * 邮箱码在前端也挡一道：不是为了安全（安全由服务端判），而是避免"填完三个框、
   * 点了按钮、等一个来回"才被告知少填一个 —— 这一层的价值是省一次往返。
   */
  if (boundEmail.value && !emailCode.value.trim()) {
    pwdError.value = '请输入邮箱验证码';
    return;
  }

  changingPwd.value = true;
  try {
    await changePassword(
      hadPassword ? oldPassword.value : undefined,
      newPassword.value,
      boundEmail.value ? emailCode.value.trim() : undefined,
      boundEmail.value ? sentCaptchaKey.value : undefined
    );
    if (!hadPassword && auth.me) auth.me.hasPassword = true;
    toast.push(hadPassword ? '密码已更新，其它设备仍保持登录' : '密码已设置，下次可用密码登录');
    oldPassword.value = '';
    newPassword.value = '';
    confirmPassword.value = '';
    emailCode.value = '';
    sentCaptchaKey.value = '';
    if (boundEmail.value) await loadCaptcha();
  } catch (err) {
    pwdError.value = err instanceof Error ? err.message : t('修改失败');
  } finally {
    changingPwd.value = false;
  }
}

/* ── 展示工具 ─────────────────────────────────────────────── */

/**
 * 时间显示（本地时区，分钟精度）
 *
 * @param iso ISO 时间串
 * @returns 展示文本
 */
function when(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 作用域 / 权限摘要（表格单元格）
 *
 * @param row 令牌行
 * @returns 应用 + 权限摘要
 */
function permissionSummary(row: ApiTokenRow): string {
  const appId = row.appId || 'admin';
  if (!row.permissions) return `${appId} · 继承账号权限`;
  if (!row.permissions.length) return `${appId} · 无权限`;
  const shown = row.permissions.slice(0, 2).join('、');
  return row.permissions.length > 2
    ? `${appId} · ${shown} 等 ${row.permissions.length} 项`
    : `${appId} · ${shown}`;
}

/**
 * 权限完整说明（title 提示）
 *
 * @param row 令牌行
 * @returns 应用 / 权限 / 数据范围的多行说明
 */
function permissionTitle(row: ApiTokenRow): string {
  const permissions = row.permissions
    ? row.permissions.length
      ? row.permissions.join('\n')
      : '（无）'
    : '继承账号在该应用下的权限';
  return [`应用：${row.appId || 'admin'}`, `权限：`, permissions, `数据范围：${row.scopes.join(' · ') || '—'}`].join(
    '\n'
  );
}

/**
 * 数据范围完整说明（title 提示）
 *
 * @param row 令牌行
 * @returns 每个 scope 的「id：描述」
 */
function scopeTitle(row: ApiTokenRow): string {
  return row.scopes
    .map(id => {
      const option = scopeOptions.value.find(item => item.id === id);
      return option ? `${id}：${option.description}` : id;
    })
    .join('\n');
}

onMounted(loadTokens);
</script>

<template>
  <!-- 根节点不再自带 .page：控制台版式已把内容放进 <main class="page">，再套一层会多缩进 24px -->
  <PersonalPage :title="t('账号与安全')" :sub="t('管理你的访问令牌与第三方账号绑定')">
    <div class="tabbar" role="tablist" :aria-label="t('账号与安全页签')">
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'tokens'"
        :class="['tab', { 'is-on': tab === 'tokens' }]"
        @click="selectTab('tokens')"
      >
        {{ t('访问令牌') }}
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'password'"
        :class="['tab', { 'is-on': tab === 'password' }]"
        @click="selectTab('password')"
      >
        {{ t('修改密码') }}
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'identities'"
        :class="['tab', { 'is-on': tab === 'identities' }]"
        @click="selectTab('identities')"
      >
        {{ t('第三方账号') }}
      </button>
    </div>

    <!-- ── 访问令牌 ─────────────────────────────────────────── -->
    <section v-if="tab === 'tokens'" class="panel">
      <header class="panel__head">
        <span class="panel__title">{{ t('访问令牌') }}</span>
        <span class="panel__note">{{ tokenCountLabel }}</span>
        <div class="panel__actions">
          <button
            class="btn btn--primary btn--sm"
            type="button"
            :disabled="tokens.length >= maxTokens"
            :title="tokens.length >= maxTokens ? t('已达上限，请先删除不用的令牌') : t('创建一串只显示一次的访问令牌')"
            @click="openCreate"
          >
            <Plus :size="14" aria-hidden="true" />
            {{ t('新建令牌') }}
          </button>
        </div>
      </header>

      <div class="panel__body">

        <p v-if="tokensError" class="field__error">{{ tokensError }}</p>

        <div class="table-wrap">
          <table class="table token-table">
            <thead>
              <tr>
                <th>{{ t('名称') }}</th>
                <th>{{ t('令牌前缀') }}</th>
                <th>{{ t('作用域 / 权限') }}</th>
                <th>{{ t('最近使用') }}</th>
                <th>{{ t('到期') }}</th>
                <th>{{ t('操作') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in tokens" :key="row.id">
                <td :title="row.name">{{ row.name }}</td>
                <td class="mono" :title="`只展示前 12 个字符，完整令牌无法再次查看`">{{ row.prefix }}…</td>
                <td :title="permissionTitle(row)">{{ permissionSummary(row) }}</td>
                <td class="mono">{{ when(row.lastUsedAt) }}</td>
                <td>
                  <span v-if="!row.expiresAt" class="tag">{{ t('永不过期') }}</span>
                  <span v-else-if="row.expired" class="tag tag--off" :title="when(row.expiresAt)">{{ t('已过期') }}</span>
                  <span v-else class="mono">{{ when(row.expiresAt) }}</span>
                </td>
                <td>
                  <button
                    class="btn btn--danger btn--sm"
                    type="button"
                    :disabled="revokingId === row.id"
                    @click="askRevoke(row)"
                  >
                    <Trash2 :size="13" aria-hidden="true" />
                    {{ revokingId === row.id ? t('删除中…') : t('删除') }}
                  </button>
                </td>
              </tr>

              <tr v-if="tokensLoading">
                <td colspan="6">
                  <div class="empty">{{ t('令牌列表加载中…') }}</div>
                </td>
              </tr>
              <tr v-else-if="!tokens.length && !tokensError">
                <td colspan="6" class="table-empty-cell">
                  <div class="table-empty">
                    <KeyRound :size="24" aria-hidden="true" />
                    <p class="table-empty__title">{{ t('还没有访问令牌') }}</p>
                    <span class="table-empty__sub">
                      {{ t('创建令牌后，可以用它代表你在脚本或第三方工具里调用接口（请求头') }}
                      <code class="mono">{{ t('Authorization: Bearer &lt;令牌&gt;') }}</code>{{ t('）；明文只在创建时显示一次') }}
                    </span>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p v-if="tokens.length" class="hint hint--foot">{{ t('令牌前缀仅用于辨认，完整令牌无法再次查看。达到') }}{{ maxTokens }}{{ t('个后需要先删除不用的令牌才能继续创建。') }}</p>
      </div>
    </section>

    <!-- ── 修改密码 ─────────────────────────────────────────── -->
    <section v-else-if="tab === 'password'" class="panel">
      <header class="panel__head">
        <span class="panel__title">{{ t('修改密码') }}</span>

      </header>

      <div class="panel__body">
        <!--
          方式切换：两种改密路径服务两种处境 ——
          记得旧密码 → 邮箱验证码当场改；忘了旧密码 → 邮件链接去邮件里改。
        -->
        <div class="tabbar pwd-mode" role="tablist" :aria-label="t('改密方式')">
          <button
            type="button"
            role="tab"
            :aria-selected="pwdMode === 'code'"
            :class="['tab', { 'is-on': pwdMode === 'code' }]"
            @click="pwdMode = 'code'"
          >
            {{ t('邮箱验证码') }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="pwdMode === 'link'"
            :class="['tab', { 'is-on': pwdMode === 'link' }]"
            @click="pwdMode = 'link'"
          >
            {{ t('邮件恢复链接') }}
          </button>
        </div>

        <!-- ── 方式一：验证码当场改 ── -->
        <template v-if="pwdMode === 'code'">
          <p v-if="!hasPassword" class="field__hint pwd-initial-hint">
            {{ t('当前账号通过验证码登录，尚未设置密码；完成邮箱验证后可直接设置登录密码。') }}
          </p>
          <!--
            两列网格：密码三项占三格。`1fr` 在通栏面板里会跟着面板变宽（1400px 下每格
            450px+），而密码框里最多二十来个字符 —— 这里给两列各封顶 300px。
          -->
          <div class="pwd-grid">
            <label v-if="hasPassword" class="field">
              <span class="field__label">{{ t('当前密码') }}</span>
              <input v-model="oldPassword" class="input" type="password" autocomplete="current-password" />
            </label>
            <label class="field">
              <span class="field__label">{{ t('新密码') }}</span>
              <input
                v-model="newPassword"
                class="input"
                type="password"
                autocomplete="new-password"
                :placeholder="t('至少 8 位，含大小写字母和数字')"
              />
              <div class="pwd-rules" aria-label="密码复杂度要求">
                <span
                  v-for="rule in passwordChecks"
                  :key="rule.key"
                  :class="['pwd-rule', { 'is-ok': rule.ok }]"
                >
                  <Check v-if="rule.ok" :size="12" aria-hidden="true" />
                  <span v-else class="pwd-rule__dot" aria-hidden="true"></span>
                  {{ rule.label }}
                </span>
              </div>
            </label>
            <label class="field">
              <span class="field__label">{{ t('确认新密码') }}</span>
              <input
                v-model="confirmPassword"
                class="input"
                type="password"
                autocomplete="new-password"
                @keyup.enter="submitPassword"
              />
              <span v-if="pwdMismatch" class="field__error">{{ t('两次输入的新密码不一致') }}</span>
            </label>
            <div v-if="boundEmail" class="field">
              <span class="field__label">{{ t('邮箱验证码') }}</span>
              <div class="pwd-email__row">
                <input
                  v-model="emailCode"
                  class="input pwd-email__input"
                  inputmode="numeric"
                  maxlength="6"
                  autocomplete="one-time-code"
                  :placeholder="t('6 位数字')"
                  :aria-label="t('邮箱验证码')"
                />
                <button
                  class="btn btn--sm"
                  type="button"
                  :disabled="emailSending || resendIn > 0"
                  @click="openCaptcha('send-code')"
                >
                  {{ emailSending ? t('发送中…') : resendIn > 0 ? `${resendIn}s 后重发` : t('发送验证码') }}
                </button>
              </div>
              <span class="field__hint">{{ t('发到') }}{{ boundEmail }}{{ t('；点发送先过一道图形验证') }}</span>
            </div>
          </div>

          <p v-if="!boundEmail" class="field__hint pwd-nomail">
            {{ t('当前账号没有绑定邮箱，无法使用邮箱方式改密；先在系统里绑定邮箱后再来。') }}
          </p>
          <p v-if="pwdError" class="field__error">{{ pwdError }}</p>

          <div class="pwd-foot">
            <button
              class="btn btn--primary btn--sm"
              type="button"
              :disabled="changingPwd || !boundEmail"
              @click="submitPassword"
            >
              <Lock :size="14" aria-hidden="true" />
              {{ changingPwd ? t('提交中…') : hasPassword ? t('更新密码') : t('设置密码') }}
            </button>

          </div>
        </template>

        <!-- ── 方式二：邮件链接改密（忘记当前密码时）── -->
        <template v-else>
          <div class="pwd-link">
            <p class="pwd-link__desc">
              忘了当前密码？我们会往
              <b>{{ boundEmail || '（未绑定邮箱）' }}</b>
              发一封带重置链接的邮件，点开链接即可直接设置新密码，<b>不需要当前密码</b>。
            </p>
            <button
              class="btn btn--primary btn--sm"
              type="button"
              :disabled="!boundEmail || linkSending"
              @click="openCaptcha('send-link')"
            >
              <Mail :size="14" aria-hidden="true" />
              {{ linkSending ? '发送中…' : '发送恢复链接' }}
            </button>
            <span v-if="!boundEmail" class="field__error">未绑定邮箱，无法发送恢复链接</span>
            <p v-else class="field__hint">链接 30 分钟内有效；点发送先过一道图形验证。</p>
          </div>
        </template>

      </div>

      <!--
        图形验证码弹窗：发码前的一次性人机闸门。
        放弹窗而不是表单格子 —— 它只在"要点发送"那一刻需要，且大图才看得清笔画。
        🔴 必须 Teleport 到 body：本节点原本是 section.panel 的子元素，而 .panel 有
        overflow: hidden，glass 主题的 .panel 还带 backdrop-filter（会给 position: fixed
        的后代创建包含块）。不传送出去，弹窗会被锚定在面板框内、四角被圆角裁掉。
      -->
      <Teleport to="body">
        <div v-if="captchaOpen" class="modal-mask" @mousedown="captchaMask.mousedown" @click="captchaMask.click">
          <div class="modal modal--sm pwd-captcha-modal" role="dialog" aria-modal="true" aria-label="安全验证" @click.stop>
            <header class="modal__head">
              <span class="modal__title">安全验证</span>
              <button class="btn btn--ghost btn--sm" type="button" aria-label="关闭" @click="closeCaptcha">
                <X :size="16" />
              </button>
            </header>
            <div class="modal__body">
              <p class="pwd-captcha-modal__hint">
                确认是本人操作后才会{{ captchaAction === 'send-code' ? '发送邮箱验证码' : '发送恢复链接' }}
              </p>
              <div class="pwd-captcha">
                <input
                  v-model="captchaValue"
                  class="input pwd-captcha__input"
                  inputmode="text"
                  maxlength="6"
                  autocomplete="off"
                  placeholder="输入图中字符"
                  aria-label="图形验证码"
                  @keyup.enter="confirmCaptcha"
                />
                <button
                  class="pwd-captcha__img"
                  type="button"
                  :disabled="captchaLoading"
                  :title="captcha ? '看不清？点一下换一张' : '点击加载验证码'"
                  aria-label="换一张验证码"
                  @click="loadCaptcha"
                >
                  <img v-if="captcha" :src="captcha.captchaImage" alt="图形验证码" />
                  <span v-else>{{ captchaLoading ? '加载中…' : '点此加载' }}</span>
                </button>
              </div>
              <p v-if="captchaError" class="field__error">{{ captchaError }}</p>
            </div>
            <footer class="modal__foot">
              <button class="btn btn--sm" type="button" @click="closeCaptcha">取消</button>
              <button
                class="btn btn--primary btn--sm"
                type="button"
                :disabled="captchaLoading || emailSending || linkSending || !captcha"
                @click="confirmCaptcha"
              >
                {{
                  captchaAction === 'send-code'
                    ? emailSending
                      ? '发送中…'
                      : '验证并发送验证码'
                    : linkSending
                      ? '发送中…'
                      : '验证并发送链接'
                }}
              </button>
            </footer>
          </div>
        </div>
      </Teleport>
    </section>

    <!-- ── 第三方账号 ───────────────────────────────────────── -->
    <div v-else class="panel-stack">
      <section class="panel">
        <header class="panel__head">
          <span class="panel__title">已绑定账号</span>
          <span class="panel__note">{{ identities.length }} 个</span>
        </header>

        <div class="table-wrap">
          <table class="table table--plain-head identity-table">
            <!--
              空列表不渲染列头：面板头「已绑定账号 0 个」下面紧跟一排没有内容的列名，
              就是用户说的"双头" —— 一个空表没必要先立四根柱子。有数据时列头也退成
              字段标签（`.table--plain-head`），不与面板标题争层级。
            -->
            <thead v-if="identities.length">
              <tr>
                <th>平台</th>
                <th>账号</th>
                <th>绑定时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in identities" :key="row.id">
                <td>
                  <span class="provider-cell">
                    <Globe :size="14" aria-hidden="true" />
                    {{ row.providerLabel }}
                  </span>
                </td>
                <td>
                  <span class="provider-cell__name">{{ row.displayName || '未提供显示名' }}</span>
                  <span class="mono provider-cell__uid">{{ row.account }}</span>
                </td>
                <td class="mono">{{ when(row.boundAt) }}</td>
                <td>
                  <button
                    class="btn btn--danger btn--sm"
                    type="button"
                    :disabled="unbindingId === row.id"
                    @click="askUnbind(row)"
                  >
                    <Unlink :size="13" aria-hidden="true" />
                    {{ unbindingId === row.id ? '解绑中…' : '解绑' }}
                  </button>
                </td>
              </tr>

              <tr v-if="identitiesLoading">
                <td colspan="4">
                  <div class="empty">绑定列表加载中…</div>
                </td>
              </tr>
              <tr v-else-if="!identities.length && !identitiesError">
                <td colspan="4" class="table-empty-cell">
                  <div class="table-empty">
                    <Link2 :size="24" aria-hidden="true" />
                    <p class="table-empty__title">还没有绑定第三方账号</p>
                    <span class="table-empty__sub"
                      >绑定后该账号可作为登录与账号找回的凭证；可在下方「可绑定平台」里发起绑定</span
                    >
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p v-if="identitiesError" class="field__error identity-error">{{ identitiesError }}</p>
      </section>

      <section class="panel">
        <header class="panel__head">
          <span class="panel__title">可绑定平台</span>

        </header>
        <div class="panel__body">
          <ul v-if="unboundProviders.length" class="provider-list">
            <li
              v-for="item in unboundProviders"
              :key="item.provider"
              :class="['provider', { 'is-off': !item.available }]"
            >
              <span class="provider__icon" aria-hidden="true">
                <Globe :size="16" />
              </span>
              <span class="provider__body">
                <span class="provider__name">{{ item.label }}</span>
                <span class="provider__reason">{{ item.available ? '已完成配置，可以绑定' : item.reason }}</span>
              </span>
              <button
                v-if="item.available"
                class="btn btn--primary btn--sm"
                type="button"
                :disabled="bindingProvider !== null"
                @click="bindIdentity(item)"
              >
                <ExternalLink :size="13" aria-hidden="true" />
                {{ bindingProvider === item.provider ? '等待授权…' : '去绑定' }}
              </button>
              <span v-else class="tag tag--off">未接入</span>
            </li>
          </ul>
          <div v-else class="table-empty">
            <Link2 :size="24" aria-hidden="true" />
            <p class="table-empty__title">没有可绑定的平台</p>
            <span class="table-empty__sub">可绑定的平台都已绑定，或后端尚未登记任何 provider</span>
          </div>
        </div>
      </section>
    </div>

    <!-- ── 新建令牌 ─────────────────────────────────────────── -->
    <div v-if="createOpen" class="modal-mask" @mousedown="createMask.mousedown" @click="createMask.click">
      <div class="modal modal--sm" role="dialog" aria-modal="true" aria-label="新建访问令牌">
        <header class="modal__head">
          <span class="modal__title">新建访问令牌</span>
        </header>
        <div class="modal__body">
          <label class="field">
            <span class="field__label">名称<span class="field__required">*</span></span>
            <input
              v-model="formName"
              class="input"
              maxlength="64"
              placeholder="如：部署脚本 / 本地 CLI"
              @keyup.enter="submitCreate"
            />
          </label>

          <label class="field">
            <span class="field__label">应用作用域</span>
            <select v-model="formAppId" class="select" @change="onAppChange">
              <option v-for="item in appOptions" :key="item.id" :value="item.id">
                {{ item.name }}（{{ item.id }}）
              </option>
            </select>
            <span class="field__hint">令牌只能访问该应用下的接口；共享账号接口不受限制</span>
          </label>

          <div class="field">
            <span class="field__label">具体权限</span>
            <div class="scope-list scope-list--perm">
              <label v-for="item in permissionOptions" :key="item.code" class="scope">
                <input v-model="formPermissions" type="checkbox" :value="item.code" />
                <span class="scope__body">
                  <span class="scope__name mono">{{ item.code }}</span>
                  <span class="scope__desc">{{ item.label }}</span>
                </span>
              </label>
              <p v-if="!permissionOptions.length" class="field__hint">当前账号在该应用下没有可授予的权限</p>
            </div>
            <span class="field__hint">不勾选则继承账号在该应用下的全部权限；勾选后令牌只能使用被选中的权限</span>
          </div>

          <div class="field">
            <span class="field__label">数据范围（OIDC）</span>
            <div class="scope-list">
              <label v-for="item in scopeOptions" :key="item.id" class="scope">
                <input v-model="formScopes" type="checkbox" :value="item.id" />
                <span class="scope__body">
                  <span class="scope__name mono">{{ item.id }}</span>
                  <span class="scope__desc">{{ item.description }}</span>
                </span>
              </label>
            </div>
            <span class="field__hint">仅决定可读取的用户资料字段范围，不参与接口鉴权</span>
          </div>

          <label class="field">
            <span class="field__label">有效期</span>
            <select v-model="formExpiresDays" class="select">
              <option :value="30">30 天</option>
              <option :value="90">90 天</option>
              <option :value="180">180 天</option>
              <option :value="365">365 天</option>
              <option :value="null">永不过期</option>
            </select>
          </label>

          <p v-if="formError" class="field__error">{{ formError }}</p>
        </div>
        <footer class="modal__foot">
          <button class="btn" type="button" :disabled="creating" @click="createOpen = false">取消</button>
          <button class="btn btn--primary" type="button" :disabled="creating" @click="submitCreate">
            {{ creating ? '创建中…' : '创建' }}
          </button>
        </footer>
      </div>
    </div>

    <!-- ── 明文只显示一次 ───────────────────────────────────── -->
    <div v-if="created" class="modal-mask" @mousedown="secretMask.mousedown" @click="secretMask.click">
      <div class="modal modal--md" role="dialog" aria-modal="true" aria-label="令牌已创建">
        <header class="modal__head">
          <span class="modal__title">令牌已创建</span>
        </header>
        <div class="modal__body">
          <div class="warn-box">
            <AlertTriangle :size="16" aria-hidden="true" />
            <span>{{ created.warning }}，关闭后无法再次查看。请现在复制并保存到安全的位置。</span>
          </div>

          <div class="field">
            <span class="field__label">访问令牌</span>
            <div class="secret-row">
              <code class="secret-value mono">{{ created.token }}</code>
              <button class="btn btn--sm" type="button" @click="copySecret">
                <Check v-if="copyState === 'copied'" :size="14" aria-hidden="true" />
                <Copy v-else :size="14" aria-hidden="true" />
                {{ copyState === 'copied' ? '已复制' : '复制' }}
              </button>
            </div>
            <span v-if="copyState === 'failed'" class="field__error">复制失败，请手动选择上面的文本复制。</span>
            <span v-else class="field__hint">
              名称：{{ created.name }} · 前缀：{{ created.prefix }} · 应用：{{ created.appId }} · 到期：{{
                created.expiresAt ? when(created.expiresAt) : '永不过期'
              }}
            </span>
          </div>
        </div>
        <footer class="modal__foot">
          <button class="btn btn--primary" type="button" @click="closeSecret">我已保存，关闭</button>
        </footer>
      </div>
    </div>
  </PersonalPage>
</template>

<style scoped>
/* 改密三格：宽屏一行三列，窄屏折成一列（密码框太窄时看不清自己输了什么） */
/*
 * 改密表单：两列 + 上限宽度
 *
 * `1fr` 在通栏面板里会跟着面板一起变宽（1400px 下每格 450px+），而密码框里最多
 * 二十来个字符 —— 宽度和内容完全脱钩。这里给两列各封顶 300px：够放下"至少 8 位"
 * 这类提示，又不会把眼睛拉开。窄屏自动退成一列。
 */
.pwd-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(200px, 300px));
  gap: 12px 16px;
}

@media (max-width: 720px) {
  .pwd-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* 图形码：输入框 + 大图（SVG 原始 80×40，容器太小会把笔画压成一团看不清） */
.pwd-captcha {
  display: flex;
  align-items: center;
  gap: 10px;
}

.pwd-captcha__input {
  flex: 1 1 auto;
  min-width: 0;
}

/*
 * 图形码图：112×56（正好 2:1，与 80×40 的原图同比例，放大 1.4 倍不裁切）。
 * 之前 96×34 + `contain` 把原图压扁、笔画细颜色淡，用户原话"图形验证码看不到"。
 * 白底是硬性的 —— SVG 自带 `fill="#fff"`，外层若给灰底整张图会显得"发灰"。
 */
.pwd-captcha__img {
  display: grid;
  place-items: center;
  flex: none;
  width: 112px;
  height: 56px;
  padding: 0;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-sm);
  background: #fff;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  cursor: pointer;
  overflow: hidden;
}

.pwd-captcha__img img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

/* 弹窗：图形码居中放，输入框与图各占一半宽 */
.pwd-captcha-modal .pwd-captcha {
  align-items: stretch;
}

.pwd-captcha-modal .pwd-captcha__input {
  flex: 1 1 auto;
}

/* 方式切换：与页签同一套样式，只是位置在面板内 */
.pwd-mode {
  margin-bottom: 16px;
}

/* 邮件链接方式：说明 + 按钮 + 提示，纵向一段 */
.pwd-link {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  max-width: 460px;
}

.pwd-link__desc {
  margin: 0;
  color: var(--mauth-text-mid);
  font-size: 13px;
  line-height: 1.6;
}

/* 邮箱码：一行里放输入 + 发送按钮；窄屏折行 */
.pwd-email__row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.pwd-email__input {
  flex: 0 0 140px;
  width: 140px;
}

.pwd-nomail {
  margin-top: 14px;
}

.pwd-initial-hint {
  margin: 0 0 12px;
}

/* 密码复杂度清单：即时反馈哪条已满足，规格与服务端默认策略一致 */
.pwd-rules {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin-top: 6px;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  line-height: 1.4;
}

.pwd-rule {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.pwd-rule.is-ok {
  color: var(--mauth-success, var(--mauth-primary));
}

.pwd-rule__dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
}

/* 说明文字里的跳转：默认链接色，别让它在灰字里"消失" */
.hint a {
  color: var(--mauth-primary);
  text-decoration: none;
}

.hint a:hover {
  text-decoration: underline;
}

/* 提交按钮与说明同一行：说明是"前端为什么只管两次不一致"，贴着按钮才好读 */
.pwd-foot {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
}

/* 面板头右侧动作：标题与计数靠左，按钮整体吸右 */
.panel__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.panel__note {
  font-size: 11px;
  color: var(--mauth-text-faint);
}

/* 说明文字：收在可读宽度内，不横跨整张宽表 */
.hint {
  max-width: 62em;
  margin: 0 0 12px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--mauth-text-faint);
}

.hint--foot {
  margin: 12px 0 0;
}

/* 令牌表格：按内容长度分配列宽（名称与作用域/权限占大头），窄屏保底横向滚动 */
.token-table {
  min-width: 1040px;
}

.token-table th:nth-child(1) {
  width: 22%;
}

.token-table th:nth-child(2) {
  width: 14%;
}

.token-table th:nth-child(3) {
  width: 28%;
}

.token-table th:nth-child(4),
.token-table th:nth-child(5) {
  width: 13%;
}

.token-table th:nth-child(6) {
  width: 10%;
}

.identity-table th:last-child {
  width: 96px;
}

.identity-table th:nth-child(3) {
  width: 168px;
}

/* 绑定列表加载失败：贴着表格下方提示，不另起一块面板 */
.identity-error {
  padding: 10px 16px 0;
}

/* 平台名与图标同排；账号两行（显示名 + 打码标识） */
.provider-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.provider-cell__name {
  display: block;
  color: var(--mauth-text);
  font-size: 13px;
}

.provider-cell__uid {
  display: block;
  margin-top: 1px;
  color: var(--mauth-text-faint);
  font-size: 10.5px;
}

/* ── 可绑定平台列表 ───────────────────────────────────────── */
.provider-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.provider {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
}

/* 未接入：整体降一档对比度，但仍可读（原因必须看得清） */
.provider.is-off {
  background: color-mix(in srgb, var(--mauth-surface-2) 55%, var(--mauth-surface));
}

.provider__icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: var(--mauth-surface-2);
  color: var(--mauth-text-mid);
}

.provider__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.provider__name {
  color: var(--mauth-text);
  font-size: 13px;
  font-weight: 560;
}

.provider__reason {
  overflow: hidden;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── 新建令牌：权限/数据范围多选 ─────────────────────────── */
.scope-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 220px;
  padding: 4px;
  overflow-y: auto;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
}

.scope-list--perm {
  max-height: 180px;
}

.scope {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 8px;
  border-radius: var(--mauth-radius-xs);
  cursor: pointer;
}

.scope:hover {
  background: var(--mauth-hover);
}

.scope input {
  flex: none;
  margin-top: 2px;
}

.scope__body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.scope__name {
  color: var(--mauth-text);
  font-size: 12.5px;
}

.scope__desc {
  color: var(--mauth-text-soft);
  font-size: 11.5px;
  line-height: 1.5;
}

/* ── 明文展示 ─────────────────────────────────────────────── */
.warn-box {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--mauth-danger) 28%, var(--mauth-border));
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-danger) 7%, var(--mauth-surface));
  color: var(--mauth-text);
  font-size: 12.5px;
  line-height: 1.55;
}

.warn-box svg {
  flex: none;
  margin-top: 2px;
  color: var(--mauth-danger);
}

.secret-row {
  display: flex;
  align-items: stretch;
  gap: 8px;
}

/* 长令牌必须整串可见：换行而不截断，复制按钮保持右对齐 */
.secret-value {
  flex: 1;
  min-width: 0;
  padding: 10px 12px;
  overflow-wrap: anywhere;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
}

.secret-row .btn {
  flex: none;
  align-self: flex-start;
}

/* ── 空态（与用户详情页同一套结构与类名） ─────────────────── */
.table-empty-cell {
  padding: 0 !important;
  background: color-mix(in srgb, var(--mauth-surface-2) 42%, var(--mauth-surface));
}

.table-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 32px 16px;
  color: var(--mauth-text-faint);
  text-align: center;
}

.table-empty__title {
  margin: 6px 0 0;
  color: var(--mauth-text-mid);
  font-size: 13px;
  font-weight: 600;
}

.table-empty__sub {
  max-width: 46ch;
  color: var(--mauth-text-soft);
  font-size: 11.5px;
  line-height: 1.5;
}

@media (max-width: 820px) {
  .hint {
    margin-bottom: 10px;
  }

  .provider__reason {
    white-space: normal;
  }

  .secret-row {
    flex-direction: column;
  }

  .secret-row .btn {
    align-self: stretch;
  }
}
</style>

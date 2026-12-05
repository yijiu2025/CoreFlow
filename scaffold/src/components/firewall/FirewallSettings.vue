<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 防火墙安全策略 · 分区设置页
 *
 * 🔴 页面结构：功能区首页（卡片导航）→ 各功能区独立详情页。
 *    旧版把 12 组字段平铺在一页，找一项要滚三屏；黑名单只是三个多行文本框，
 *    既看不到"当前有谁在名单里"，也没法按人/按 IP 搜索或单独移出。
 *    现在每个功能区走独立 URL（`/monitor/firewall/settings/:section`），
 *    能深链、能返回、能只保存本区改动。
 *
 * 🔴 保存仍走 PATCH 语义：只提交与加载快照不同的字段，不做整表覆盖。
 *    名单的增删走专用 `/firewall/list` 接口（后端记审计），不复用整表 PATCH。
 *
 * 后端 `config/schema.js` 的 DEFENSE_SPEC 是"什么值合法"的唯一事实源；这里用一张
 * 声明式字段表把它逐项映射到表单。清洗与归位都在后端做 —— 前端不复制校验规则。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router';
import {
  changeFirewallList,
  firewallAudit,
  firewallBlocks,
  firewallSettings,
  firewallWhitelist,
  updateFirewallSettings
} from '@/api/monitor';
import { useAuthStore } from '@/stores/auth';
import { useConfirmStore } from '@/stores/confirm';
import TagInput from './TagInput.vue';

type FieldKind = 'bool' | 'int' | 'string' | 'stringArray' | 'enum';

interface FieldDef {
  /** 支持 a.b 路径，用于 geoRules / alert 两个嵌套对象 */
  key: string;
  label: string;
  kind: FieldKind;
  min?: number;
  max?: number;
  values?: string[];
  placeholder?: string;
  /** 语义子卡片 id；未标注的字段进「其他设置」或保持平铺 */
  subgroup?: string;
  /** 上级 bool 字段 key（可点路径）；默认 dim：弱化但保持可编辑 */
  dependsOn?: string;
  /** dim = 弱化常驻徽标；collapse = 收起但保留一行摘要 */
  dependsMode?: 'dim' | 'collapse';
  /** 视图层单位换算；form / baseline / PATCH 全程仍用原始毫秒 */
  displayUnit?: { divisor: number; label: string; zeroLabel?: string };
  /** 示例文案（帮助面板内展示） */
  example?: string;
  /** 复杂语法字段的引导类型 */
  syntax?: 'recipients';
  /** 术语徽标（附属说明，不能代替文字说明） */
  terms?: string[];
  /** 改动后需重启服务才生效 */
  restartRequired?: boolean;
  /** ≤20 字常驻摘要，用 --mauth-text-mid */
  inlineHint?: string;
  /** inline -> 只关联 aria-describedby；popover -> 原生 <details>（默认 popover） */
  helpMode?: 'inline' | 'popover';
  /** enum 选项中文名 */
  valueLabels?: Record<string, string>;
}

interface GroupDef {
  id: string;
  title: string;
  desc: string;
  fields: FieldDef[];
  /** 语义子卡片顺序；未声明时保持平铺 */
  subgroups?: Array<{ id: string; title: string; caption?: string }>;
}

interface FieldSubgroup {
  id: string;
  title: string;
  caption?: string;
  fields: FieldDef[];
}

interface ChangedField {
  field: FieldDef;
  from: any;
  to: any;
}

interface ListRow {
  id?: string;
  kind?: 'ip' | 'fingerprint' | 'device';
  value?: string;
  reason?: string;
  remainingSeconds?: number | null;
  createdAt?: string;
}

interface AuditRow {
  id?: number;
  event?: string;
  username?: string;
  ip?: string;
  details?: Record<string, unknown>;
  createdAt?: string;
}

type ListId = 'blackIps' | 'blackUsers' | 'whiteIps' | 'blocked' | 'activeWhitelist';

const props = defineProps<{ section?: string }>();
const router = useRouter();
const route = useRoute();
const auth = useAuthStore();
const confirm = useConfirmStore();
const canWrite = computed(() => auth.hasPermission('admin:firewall:write'));

/**
 * 进入安全策略时携带的来源页签（URL query `back`）。
 *
 * 🔴 进任何功能区详情页都必须把 back 继续往后带 —— 否则从遥测大盘进来、点开黑名单，
 *    页签里的 origin() 读不到来源就默认回监控，用户会觉得"切换后回不去刚才那页"。
 */
const backTab = computed<'monitor' | 'telemetry'>(() => (route.query.back === 'telemetry' ? 'telemetry' : 'monitor'));

const PROVIDERS = ['pow', 'turnstile', 'hcaptcha', 'google'];
const PROVIDER_LABELS: Record<string, string> = {
  pow: t('PoW（内置，无需密钥）'),
  turnstile: 'Cloudflare Turnstile',
  hcaptcha: 'hCaptcha',
  google: 'Google reCAPTCHA'
};

/** pattern/prefix 类字段共享的常驻提示：留空项会匹配一切 */
const EMPTY_ENTRY_HINT = '留空条目会匹配一切';

/* #region recipient-rules —— 与 TagInput.vue 同名区段保持一致，可用 Node 抽出跑边界 */
const EMAIL_RE: RegExp = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const POSITIVE_INT_RE: RegExp = /^[1-9]\d*$/;
const RECIPIENT_TYPE_LABEL: Record<string, string> = {
  email: t('邮箱'), user: t('用户'), role: t('角色'), permission: t('权限'), dept: t('部门'), all: t('全员')
};

/**
 * 与后端 parseRecipientEntries + normalizeEmails + Number() 过滤同口径的本地判定。
 * 不查库：permission 只判语法，命中不到人交给后端，前端标“无法在本地验证”。
 * 按第一个冒号切分，所以 permission:admin:firewall:read 的值保持不变。
 */
function classifyRecipient(raw: string) {
  const text = String(raw ?? '').trim();
  const idx: number = text.indexOf(':');
  let type: string;
  let value: string;
  if (text.toLowerCase() === 'all') {
    type = 'all';
    value = text;
  } else if (idx < 0) {
    type = 'email';
    value = text;
  } else {
    type = text.slice(0, idx).trim().toLowerCase();
    value = text.slice(idx + 1).trim();
  }

  const typeLabel: string = RECIPIENT_TYPE_LABEL[type] || t('未知');
  if (type === 'all') {
    // all:xxx 后端同样按全员解析（value 被忽略），所以也算有效
    return { status: 'valid', type, typeLabel, value, reason: '' };
  }
  if (type === 'email') {
    if (!value) return { status: 'invalid', type, typeLabel, value, reason: t('邮箱地址不能为空，后端会忽略') };
    if (!EMAIL_RE.test(value)) return { status: 'invalid', type, typeLabel, value, reason: t('邮箱格式不正确，后端会忽略') };
    return { status: 'valid', type, typeLabel, value, reason: '' };
  }
  if (type === 'user' || type === 'role' || type === 'dept') {
    if (!POSITIVE_INT_RE.test(value)) {
      return { status: 'invalid', type, typeLabel, value, reason: `${typeLabel} ID 必须是正整数，后端会忽略` };
    }
    return { status: 'valid', type, typeLabel, value, reason: '' };
  }
  if (type === 'permission') {
    if (!value) return { status: 'invalid', type, typeLabel, value, reason: t('权限码不能为空，后端会忽略') };
    return { status: 'unverifiable', type, typeLabel, value, reason: t('权限码语法合法，是否有人拥有需后端确认') };
  }
  return { status: 'invalid', type, typeLabel, value, reason: `未知类型「${type || text}」，后端会忽略` };
}
/* #endregion */

/** 每组一个 id = URL 里的 section；分组顺序即首页卡片顺序 */
const GROUPS: GroupDef[] = [
  {
    id: 'switches', title: t('总开关'), desc: t('防火墙总闸门与封禁拦截开关'),
    fields: [
      { key: 'enableFirewall', label: t(t('启用防火墙')), kind: 'bool', inlineHint: t(t('排障旁路，关闭后全部放行')) },
      { key: 'enableGlobalBlock', label: t(t('启用封禁拦截')), kind: 'bool' }
    ]
  },
  {
    id: 'blacklist', title: t('黑名单'), desc: t('查看、搜索、移入移出 IP / 用户黑名单'),
    fields: []
  },
  {
    id: 'whitelist', title: t('白名单'), desc: t('查看、搜索、移入移出 IP 白名单'),
    fields: []
  },
  {
    id: 'scan', title: t('扫描与豁免'), desc: t('404 扫描封禁阈值与免检路径'),
    subgroups: [
      { id: 'scan-block', title: t(t('404 封禁')), caption: t(t('探测达到阈值后自动封禁来源')) },
      { id: 'scan-exempt', title: t(t('免检前缀')), caption: t(t('命中前缀的请求跳过深度检测')) },
      { id: 'scan-probe', title: t(t('探针路径')), caption: t(t('健康检查探针始终放行')) }
    ],
    fields: [
      { key: 'enableAutoBlacklist', label: t(t('自动封禁扫描器')), kind: 'bool', subgroup: 'scan-block' },
      { key: 'maxNotFoundAttempts', label: t(t('404 封禁阈值')), kind: 'int', min: 1, subgroup: 'scan-block' },
      { key: 'notFoundWindow', label: t(t('404 计数窗口（秒）')), kind: 'int', min: 1, subgroup: 'scan-block' },
      { key: 'blacklistDuration', label: t(t('封禁时长（秒）')), kind: 'int', min: 1, subgroup: 'scan-block' },
      { key: 'safePaths', label: t(t('免检路径前缀')), kind: 'stringArray', subgroup: 'scan-exempt', inlineHint: EMPTY_ENTRY_HINT },
      { key: 'loopbackPrefixes', label: t(t('回环地址前缀')), kind: 'stringArray', subgroup: 'scan-exempt', inlineHint: EMPTY_ENTRY_HINT },
      { key: 'internalIpPrefixes', label: t(t('内网 IP 前缀')), kind: 'stringArray', subgroup: 'scan-exempt', inlineHint: EMPTY_ENTRY_HINT },
      { key: 'idcIpPrefixes', label: t(t('机房 IP 前缀')), kind: 'stringArray', subgroup: 'scan-exempt', inlineHint: EMPTY_ENTRY_HINT },
      { key: 'probePaths', label: t(t('探针路径')), kind: 'stringArray', subgroup: 'scan-probe' }
    ]
  },
  {
    id: 'ratelimit', title: t('全局限频'), desc: t('窗口请求数、端点级限流与降级容量'),
    subgroups: [
      { id: 'rate-global', title: t(t('全局限流')), caption: t(t('改动开关需重启服务才生效')) },
      { id: 'rate-endpoint', title: t(t('端点限流')), caption: t(t('与全局限流叠加，改动开关也需重启')) },
      { id: 'rate-fallback', title: t(t('降级容量')), caption: t(t('Redis 不可用时的内存上限')) }
    ],
    fields: [
      { key: 'enableRateLimit', label: t(t('启用全局限流')), kind: 'bool', subgroup: 'rate-global', restartRequired: true },
      { key: 'rateLimitRequests', label: t(t('窗口请求数')), kind: 'int', min: 1, subgroup: 'rate-global' },
      { key: 'rateLimitWindow', label: t(t('窗口（秒）')), kind: 'int', min: 1, subgroup: 'rate-global' },
      { key: 'enableEndpointRateLimit', label: t(t('启用端点级限流')), kind: 'bool', subgroup: 'rate-endpoint', restartRequired: true },
      { key: 'fallbackMaxKeys', label: t(t('降级表容量')), kind: 'int', min: 100, max: 5000000, subgroup: 'rate-fallback' }
    ]
  },
  {
    id: 'bruteforce', title: t('暴力破解'), desc: t('账号/IP 失败阈值与锁定时长'),
    fields: [
      { key: 'enableBruteForce', label: t(t('启用暴破防护')), kind: 'bool' },
      { key: 'bruteLimit', label: t(t('账号失败阈值')), kind: 'int', min: 1 },
      { key: 'bruteWindow', label: t(t('失败窗口（秒）')), kind: 'int', min: 1 },
      { key: 'accountLockTime', label: t(t('账号锁定时长（秒）')), kind: 'int', min: 1 },
      { key: 'ipBlockTime', label: t(t('IP 封禁时长（秒）')), kind: 'int', min: 1 },
      { key: 'bruteIpLimit', label: t(t('IP 失败阈值')), kind: 'int', min: 1 }
    ]
  },
  {
    id: 'connlimit', title: t('并发连接'), desc: t('单 IP 连接上限与僵尸连接回收'),
    fields: [
      { key: 'enableConnLimit', label: t(t('启用连接数闸门')), kind: 'bool' },
      { key: 'maxConn', label: t(t('单 IP 最大连接')), kind: 'int', min: 1 },
      { key: 'connCleanupIntervalMs', label: t(t('清理周期')), kind: 'int', min: 1, displayUnit: { divisor: 1000, label: t(t('秒')) } },
      { key: 'connStaleAfterMs', label: t(t('静默回收阈值')), kind: 'int', min: 1, displayUnit: { divisor: 1000, label: t(t('秒')) } },
      { key: 'connHighWater', label: t(t('活跃 IP 告警线')), kind: 'int', min: 1 }
    ]
  },
  {
    id: 'geo', title: t('地理围栏'), desc: t('敏感路径、海外限流与内部路径规则'),
    fields: [
      { key: 'enableGeoFilter', label: t(t('启用地理围栏')), kind: 'bool' },
      { key: 'geoRules.sensitivePaths', label: t(t('敏感路径')), kind: 'stringArray' },
      { key: 'geoRules.internalPrefixes', label: t(t('内部路径前缀')), kind: 'stringArray' },
      { key: 'geoRules.overseasInternalLimit', label: t(t('海外访问内部路径阈值')), kind: 'int', min: 1 },
      { key: 'geoRules.overseasLimit', label: t(t('海外限流阈值')), kind: 'int', min: 1 },
      { key: 'geoRules.overseasWindow', label: t(t('海外限流窗口（秒）')), kind: 'int', min: 1 },
      { key: 'geoRules.overseasBlockTime', label: t(t('海外封禁时长（秒）')), kind: 'int', min: 1 }
    ]
  },
  {
    id: 'bot', title: t('Bot 检测'), desc: t('UA 特征匹配与挑战阈值'),
    fields: [
      { key: 'enableBotChallenge', label: t(t('启用 Bot 检测')), kind: 'bool' },
      { key: 'botPatterns', label: t(t('Bot UA 特征')), kind: 'stringArray', terms: ['UA'], inlineHint: EMPTY_ENTRY_HINT },
      { key: 'browserPatterns', label: t('浏览器 UA 特征'), kind: 'stringArray', terms: ['UA'], inlineHint: EMPTY_ENTRY_HINT },
      { key: 'botChallengeNoUaLimit', label: t('无 UA 挑战阈值'), kind: 'int', min: 1 },
      { key: 'botChallengeBotLimit', label: t('Bot UA 挑战阈值'), kind: 'int', min: 1 },
      { key: 'botChallengeBrowserLimit', label: t('浏览器 UA 挑战阈值'), kind: 'int', min: 1 }
    ]
  },
  {
    id: 'challenge', title: t('人机挑战'), desc: t('验证方式、难度与递进策略'),
    subgroups: [
      { id: 'challenge-base', title: t(t('基础策略')), caption: t(t('所有访客共用这套基准')) },
      { id: 'challenge-reputation', title: t(t('递进难度')), caption: t(t('按该 IP 近期挑战结果上下浮动')) },
      { id: 'challenge-page', title: t(t('挑战页')), caption: t(t('留空使用内置挑战页')) }
    ],
    fields: [
      { key: 'enableChallenge', label: t(t('启用人机挑战')), kind: 'bool', subgroup: 'challenge-base' },
      {
        key: 'challengeProvider', label: t(t('验证方式')), kind: 'enum', values: PROVIDERS,
        valueLabels: PROVIDER_LABELS, subgroup: 'challenge-base', terms: ['PoW'],
        inlineHint: t('内嵌页仅支持 PoW')
      },
      { key: 'challengeDifficulty', label: t('基准难度'), kind: 'int', min: 1, max: 5, subgroup: 'challenge-base' },
      { key: 'challengeReputationEnabled', label: t('启用递进难度'), kind: 'bool', subgroup: 'challenge-reputation' },
      { key: 'challengeDifficultyMin', label: t('难度下限'), kind: 'int', min: 1, max: 5, subgroup: 'challenge-reputation' },
      { key: 'challengeDifficultyMax', label: t('难度上限'), kind: 'int', min: 1, max: 5, subgroup: 'challenge-reputation' },
      { key: 'challengeReputationHardenAfterFails', label: t('答错升档次数'), kind: 'int', min: 1, subgroup: 'challenge-reputation' },
      { key: 'challengeReputationHardenStrongAfterFails', label: t('答错强升档次数'), kind: 'int', min: 1, subgroup: 'challenge-reputation' },
      { key: 'challengeReputationRelaxAfterPasses', label: t('通过降档次数'), kind: 'int', min: 1, subgroup: 'challenge-reputation' },
      { key: 'challengeReputationWindowSec', label: t('难度计数窗口（秒）'), kind: 'int', min: 30, subgroup: 'challenge-reputation' },
      { key: 'challengePageUrl', label: t('独立挑战页地址'), kind: 'string', placeholder: t('留空使用内置页'), subgroup: 'challenge-page' }
    ]
  },
  {
    id: 'device', title: t('设备与匿名'), desc: t('设备维度封禁与匿名请求短路'),
    fields: [
      { key: 'enableDeviceBlock', label: t(t('启用设备维度封禁')), kind: 'bool' },
      { key: 'skipDeepCheckForAnonymous', label: t(t('匿名请求跳过深度检测')), kind: 'bool' }
    ]
  },
  {
    id: 'alert', title: t('攻击告警'), desc: t('邮件 / Webhook 告警与冷却时间'),
    subgroups: [
      { id: 'master', title: t(t('总开关')), caption: t(t('至少配置一个通知通道，否则不会发告警')) },
      { id: 'alert-mail', title: t(t('邮件通知')), caption: t(t('收件人写错不会发送，请核对格式')) },
      { id: 'alert-webhook', title: t(t('Webhook 通知')), caption: t(t('默认只允许公网地址，防止被诱导打到内网')) },
      { id: 'alert-cooldown', title: t(t('冷却与限流')), caption: t(t('同类告警多久合并一次')) }
    ],
    fields: [
      {
        key: 'alert.enabled', label: t(t('启用告警')), kind: 'bool', subgroup: 'master',
        helpMode: 'inline', inlineHint: t(t('关闭后不发送告警'))
      },
      {
        key: 'alert.email', label: t(t('告警邮箱')), kind: 'string', placeholder: t(t('留空不发邮件')),
        subgroup: 'alert-mail', dependsOn: 'alert.enabled',
        helpMode: 'inline', inlineHint: t(t('留空不发邮件'))
      },
      {
        key: 'alert.recipients', label: t(t('告警收件人')), kind: 'stringArray', syntax: 'recipients',
        example: t(t('all 或 user:123，多个用回车分隔')),
        subgroup: 'alert-mail', dependsOn: 'alert.enabled',
        inlineHint: 'email:/user:/role:/permission:/dept:/all'
      },
      {
        key: 'alert.webhookUrl', label: t(t('告警 Webhook')), kind: 'string', placeholder: t(t('留空不调用')),
        subgroup: 'alert-webhook', dependsOn: 'alert.enabled', terms: ['Webhook', 'SSRF'],
        helpMode: 'inline', inlineHint: t('留空不调用')
      },
      {
        key: 'alert.allowPrivateWebhook', label: t('允许内网 Webhook'), kind: 'bool',
        subgroup: 'alert-webhook', dependsOn: 'alert.enabled', terms: ['SSRF'],
        inlineHint: t('默认拒绝内网地址（SSRF 防护）')
      },
      {
        key: 'alert.cooldownMs', label: t('告警冷却'), kind: 'int', min: 0,
        displayUnit: { divisor: 60000, label: t('分钟'), zeroLabel: t('不限流') },
        subgroup: 'alert-cooldown', dependsOn: 'alert.enabled',
        helpMode: 'inline', inlineHint: t('0 表示不限流')
      }
    ]
  },
  {
    id: 'audit', title: t('操作日志'), desc: t('谁在什么时候改过防火墙配置'),
    fields: []
  }
];

/**
 * 字段说明：只给容易误解的字段写，key 与 FieldDef.key 一致。
 * 原文依据 `framework/ingress/firewall/config/schema.js` 的 DEFENSE_SPEC 注释 ——
 * 面板不自己发明语义，避免和后端校验口径打架。
 */
const FIELD_HELP: Record<string, string> = {
  enableFirewall: t('排障用的整机旁路。关闭后所有防护直接放行，连计数都不做。'),
  enableGlobalBlock: t('关闭后黑名单与连接数封禁不再拦截，其余防护照常。'),
  enableAutoBlacklist: t('404 探测达到阈值后，自动把来源 IP 封禁一段时间。'),
  maxNotFoundAttempts: t('计数窗口内的 404 次数达到此值就触发封禁。'),
  notFoundWindow: t('统计 404 次数的时间窗口（秒）。'),
  blacklistDuration: t('自动封禁持续多久（秒）。'),
  safePaths: t('这些路径前缀不参与深度检测。留空前缀等于放行一切，谨慎添加。'),
  loopbackPrefixes: t('视为本机的地址前缀，不做地理与信誉判定。'),
  internalIpPrefixes: t('内网 IP 段，豁免部分外部来源检查。'),
  idcIpPrefixes: t('机房 IP 段，用于识别代理与扫描器。'),
  probePaths: t('健康检查探针路径，始终放行，不计入异常。'),
  enableRateLimit: t('全局请求频率限制总开关。插件注册期读取，改动需重启服务生效。'),
  rateLimitRequests: t('单个窗口内允许的 requests 数，超过即限流。'),
  rateLimitWindow: t('限频窗口长度（秒）。'),
  enableEndpointRateLimit: t('对单个端点额外限频，与全局限流叠加。插件注册期读取，改动需重启服务生效。'),
  fallbackMaxKeys: t('Redis 不可用时的降级表容量上限。太小会把正常流量当攻击，太大吃内存。可用滑块粗调 + 数字框精调。'),
  enableBruteForce: t('登录失败频率防护总开关。'),
  bruteLimit: t('同一账号在窗口内失败多少次触发锁定。'),
  bruteWindow: t('账号失败次数的统计窗口（秒）。'),
  accountLockTime: t('账号达到阈值后锁定时长（秒）。'),
  ipBlockTime: t('IP 达到阈值后封禁时长（秒）。'),
  bruteIpLimit: t('同一 IP 在窗口内失败多少次触发封禁。'),
  enableConnLimit: t('单 IP 并发连接数闸门。'),
  maxConn: t('单个 IP 允许的最大在飞连接数。'),
  connCleanupIntervalMs: t('多久扫描一次僵尸连接。'),
  connStaleAfterMs: t('连接静默多久视为僵尸并回收。'),
  connHighWater: t('活跃 IP 数达到此值时记告警线。'),
  enableGeoFilter: t('地理围栏总开关。'),
  'geoRules.sensitivePaths': t('命中这些 URL 路径时才执行海外访问限制。'),
  'geoRules.internalPrefixes': t('内部路径前缀。注意这里是 URL 路径，不是 IP 网段。'),
  'geoRules.overseasInternalLimit': t('海外访问内部路径的次数阈值。'),
  'geoRules.overseasLimit': t('海外请求的限流阈值。'),
  'geoRules.overseasWindow': t('海外限流的统计窗口（秒）。'),
  'geoRules.overseasBlockTime': t('海外超限后的封禁时长（秒）。'),
  enableBotChallenge: t('UA 特征匹配与挑战阈值的总开关，关闭后 Bot 检测整条跳过。'),
  botPatterns: t('命中任一 UA 特征视为机器人。按顺序匹配，建议把最特征的放前面。'),
  browserPatterns: t('命中任一 UA 特征视为正常浏览器。'),
  botChallengeNoUaLimit: t('没有 UA 的请求累计多少次触发挑战。'),
  botChallengeBotLimit: t('命中 Bot UA 的请求累计多少次触发挑战。'),
  botChallengeBrowserLimit: t('命中浏览器 UA 的请求累计多少次触发挑战。'),
  enableChallenge: t('人机挑战总开关，关闭后不再发 428 挑战。'),
  challengeProvider: t('pow 自包含无需外部密钥；其余三种需要对应站点的密钥，且只在高难度档使用。'),
  challengeDifficulty: t('基准难度 1~5。越高客户端计算越久；5 已接近可用上限。'),
  challengeReputationEnabled: t('开启后按该 IP 近期的挑战结果浮动难度，而不是固定基准值。'),
  challengeDifficultyMin: t('递进难度下限，最低 1。'),
  challengeDifficultyMax: t('递进难度上限，最高 5；基准难度仍独立生效。'),
  challengeReputationHardenAfterFails: t('答错多少次升一档难度。'),
  challengeReputationHardenStrongAfterFails: t('答错多少次直接强升多档。'),
  challengeReputationRelaxAfterPasses: t('通过多少次降一档难度。'),
  challengeReputationWindowSec: t('升档/降档的计数窗口（秒）。太短分不开偶发和反复，太长误伤背得久。'),
  challengePageUrl: t('留空使用内置挑战页；非空填站内相对路径。'),
  enableDeviceBlock: t('按设备维度封禁，可跨 IP 拦截同一设备。'),
  skipDeepCheckForAnonymous: t('性能取舍：匿名请求跳过深度检测，只走基础封禁与限流。'),
  'alert.enabled': t('攻击告警总开关。'),
  'alert.email': t('接收告警邮件的地址，留空不发；发信走通知系统的统一 SMTP 配置。'),
  'alert.recipients': t('多源收件人，每条一个标签：email:地址 / user:用户ID / role:角色ID / permission:权限码 / dept:部门ID / all（全员）。裸邮箱合法；permission 码含冒号合法；all 不区分大小写。按权限会命中拥有该权限的角色与个人授权；部门范围以服务端实际解析为准；只发给当前正常的账号。'),
  'alert.webhookUrl': t('告警 Webhook 地址，留空不调用，由系统直接外发；默认只允许公网 http(s) 地址。'),
  'alert.allowPrivateWebhook': t('默认拦截指向内网的告警地址，防止告警被诱导打到内网服务（SSRF）。只有目标确实是你自己的内网服务时才开启，开启后请自行保证该地址可信。'),
  'alert.cooldownMs': t('同类告警多久合并一次；填 0 表示不限流（用于只发一条的调试场景）。')
};

/**
 * 首页导航分组：只决定「按什么顺序给用户看」，不复制字段定义（字段仍以 GROUPS 为唯一来源）。
 * 黑名单/白名单放到第一组 —— 用户最常进来"看谁在名单里"，不该翻完 13 张卡才找到。
 */
const NAV_GROUPS = [
  { title: t('核心管理'), hint: t('总开关与名单，日常最常用'), ids: ['switches', 'blacklist', 'whitelist'] },
  {
    title: t('防护闸门'),
    hint: t('各道防线的开关与阈值'),
    ids: ['scan', 'ratelimit', 'bruteforce', 'connlimit', 'geo', 'bot', 'challenge', 'device']
  },
  { title: t('运维与告警'), hint: t('告警通道与操作留痕'), ids: ['alert', 'audit'] }
];

const EVENT_LABEL: Record<string, string> = {
  FIREWALL_SETTINGS_UPDATE: t('修改安全策略'),
  FIREWALL_NODE_UPDATE: t('更新防御节点'),
  FIREWALL_NODE_DETECT: t('自动获取节点'),
  FIREWALL_LIST_CHANGE: t('名单变更'),
  FIREWALL_TELEMETRY_CLEAR: t('清空遥测统计')
};

const section = computed(() => props.section || '');
const currentGroup = computed(() => GROUPS.find(group => group.id === section.value));
const isListPage = computed(() => section.value === 'blacklist' || section.value === 'whitelist');
const isAuditPage = computed(() => section.value === 'audit');

/** 首页分组卡片 */
const navSections = computed(() => NAV_GROUPS.map(nav => ({
  ...nav,
  groups: nav.ids.map(id => GROUPS.find(group => group.id === id)).filter((group): group is GroupDef => Boolean(group))
})));

/** 同组内的上一区 / 下一区：连续调阈值时不用每次回首页 */
const siblingIds = computed(() => NAV_GROUPS.find(nav => nav.ids.includes(section.value))?.ids || []);
const prevSection = computed(() => {
  const ids = siblingIds.value;
  const index = ids.indexOf(section.value);
  return index > 0 ? ids[index - 1] : '';
});
const nextSection = computed(() => {
  const ids = siblingIds.value;
  const index = ids.indexOf(section.value);
  return index >= 0 && index < ids.length - 1 ? ids[index + 1] : '';
});

const form = reactive<Record<string, any>>({});
const arrayText = reactive<Record<string, string>>({});
/** 加载时的 defense 快照：保存时据此算出真正改动的字段（PATCH 语义） */
const baseline = ref<Record<string, any>>({});
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const notice = ref('');
const misplacedNotice = ref('');
const showAuditLink = ref(false);
/** 保存成功后展示的字段清单（load() 会重建 baseline，不能事后从 changedFields 推） */
const savedLabels = ref<string[]>([]);
/** 程序化刷新（保存成功 / 放弃改动）时不触发离开拦截 */
const suppressGuard = ref(false);

/** 名单页状态 */
const blocks = ref<ListRow[]>([]);
const whitelist = ref<ListRow[]>([]);
const audits = ref<AuditRow[]>([]);
const listKeyword = ref('');
const inputValue = ref('');
const listBusy = ref(false);

function getPath(obj: Record<string, any>, path: string): any {
  return path.split('.').reduce((cur: any, key: string) => (cur == null ? undefined : cur[key]), obj);
}

function setPath(obj: Record<string, any>, path: string, value: any): void {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {};
    cur = cur[key];
  }
  cur[parts[parts.length - 1]] = value;
}

/**
 * 视图层单位换算：只在这两个边界发生。
 * form / baseline / currentValue / save / PATCH 全程是原始毫秒整数。
 */
function toDisplay(field: FieldDef, raw: any): any {
  if (!field.displayUnit || field.kind === 'stringArray') return raw;
  if (typeof raw !== 'number' && typeof raw !== 'string') return raw;
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  const shown = value / field.displayUnit.divisor;
  return Number.isInteger(shown) ? String(shown) : String(Number(shown.toFixed(4)));
}

function fromDisplay(field: FieldDef, raw: string): any {
  if (!field.displayUnit) return field.kind === 'int' ? Number(raw) : raw;
  const text = String(raw).trim();
  // 空输入不写 0：min:1 的字段会被后端清洗回默认值，用户会以为"改了却没生效"
  if (!text) return undefined;
  if (field.displayUnit.zeroLabel && text === field.displayUnit.zeroLabel) return 0;
  const value = Number(text);
  if (!Number.isFinite(value)) return undefined;
  const next = Math.round(value * field.displayUnit.divisor);
  return field.min !== undefined && next < field.min ? field.min : next;
}

function hintId(field: FieldDef): string | undefined {
  return field.inlineHint ? `hint-${field.key}` : undefined;
}

/** 控件读屏描述：常驻摘要 + 未启用徽标；折叠 details 内容不进这里 */
function describedBy(field: FieldDef): string | undefined {
  const ids: string[] = [];
  if (field.inlineHint) ids.push(`hint-${field.key}`);
  if (fieldDimmed(field)) ids.push(`fw-dim-${field.key}`);
  return ids.length ? ids.join(' ') : undefined;
}

/** 显示层下限：毫秒字段按 divisor 换算，避免出现 0.001 这种荒谬下限 */
function displayMin(field: FieldDef): number | undefined {
  if (field.min === undefined) return undefined;
  if (!field.displayUnit) return field.min;
  // cooldownMs 的 0 是业务上的「不限流」，必须保留
  if (field.displayUnit.zeroLabel && field.min === 0) return 0;
  return Math.max(1, Math.ceil(field.min / field.displayUnit.divisor));
}

/** 输入框后缀徽标：只写单位或 zeroLabel，避免灰字墙 */
function unitHint(field: FieldDef): string {
  const unit = field.displayUnit;
  if (!unit) return '';
  const raw = getPath(form, field.key);
  if (raw === 0 && unit.zeroLabel) return unit.zeroLabel;
  return unit.label;
}

function fieldValue(field: FieldDef): any {
  return field.kind === 'stringArray' ? arrayText[field.key] || '' : toDisplay(field, getPath(form, field.key));
}

function onBool(field: FieldDef, event: Event): void {
  setPath(form, field.key, (event.target as HTMLInputElement).checked);
}

function onInput(field: FieldDef, event: Event): void {
  const target = event.target as HTMLInputElement | HTMLSelectElement;
  const next = fromDisplay(field, String(target.value));
  if (next === undefined) return;
  setPath(form, field.key, next);
}

/** 上级开关关闭时仅弱化：控件保持可编辑，允许先配后开 */
function fieldDimmed(field: FieldDef): boolean {
  return !!field.dependsOn && !Boolean(getPath(form, field.dependsOn));
}

function fieldCollapsed(field: FieldDef): boolean {
  return field.dependsMode === 'collapse' && fieldDimmed(field);
}

function masterLabel(field: FieldDef): string {
  if (!field.dependsOn) return '';
  return currentGroup.value?.fields.find(item => item.key === field.dependsOn)?.label || field.dependsOn;
}

/** TagInput 提示只留操作口径，详细语义走折叠帮助 */
function tagHint(field: FieldDef): string {
  if (field.syntax === 'recipients') return '回车确认一个，点 × 移除；权限条目需后端确认';
  return '回车 / 逗号 / 分号确认一个标签，点 × 移除';
}

/** 收起态的一行摘要：只展示当前值，不展示控件 */
function collapsedSummary(field: FieldDef): string {
  if (field.kind === 'stringArray') return (arrayText[field.key] || '').split('\n').filter(Boolean).join('、') || t('未填写');
  const value = getPath(form, field.key);
  return value === undefined || value === null || value === '' ? t('未填写') : String(toDisplay(field, value));
}

/**
 * 语义子卡片：只按 subgroup 切片，字段定义仍以 GROUPS 为唯一来源。
 * 没有 subgroups 声明的组保持原来的平铺结构。
 */
function fieldSubgroups(group: GroupDef | undefined): FieldSubgroup[] {
  if (!group || !group.fields.length) return [];
  const declared = group.subgroups || [];
  if (!declared.length) return [{ id: '', title: '', fields: group.fields }];

  const masters = new Set(
    group.fields
      .filter(field => field.kind === 'bool' && group.fields.some(other => other.dependsOn === field.key))
      .map(field => field.key)
  );
  const buckets = new Map<string, FieldDef[]>();
  const put = (id: string, field: FieldDef): void => {
    const list = buckets.get(id) || [];
    list.push(field);
    buckets.set(id, list);
  };
  for (const field of group.fields) {
    put(field.subgroup || (masters.has(field.key) ? 'master' : 'other'), field);
  }

  const result: FieldSubgroup[] = [];
  for (const sub of declared) {
    const fields = buckets.get(sub.id);
    if (fields?.length) result.push({ ...sub, fields });
  }
  // 被 dependsOn 指向、却没有显式声明的 bool 字段 → 自动成为 master 卡
  if (masters.size && !declared.some(sub => sub.id === 'master') && buckets.has('master')) {
    result.unshift({ id: 'master', title: t('总开关'), fields: buckets.get('master') as FieldDef[] });
  }
  const other = buckets.get('other');
  if (other?.length) result.push({ id: 'other', title: t('其他设置'), fields: other });
  return result;
}

/** 三通道状态：从当前 form 派生，不额外存一份状态 */
const channelStatus = computed(() => {
  const email = String(getPath(form, 'alert.email') || '').trim();
  const recipients = getPath(form, 'alert.recipients');
  const webhook = String(getPath(form, 'alert.webhookUrl') || '').trim();
  return [
    { key: 'email', label: t('邮箱'), ok: Boolean(email) },
    { key: 'recipients', label: t('收件人'), ok: Array.isArray(recipients) && recipients.length > 0 },
    { key: 'webhook', label: 'Webhook', ok: Boolean(webhook) }
  ];
});

/** 本区里改动后需重启的字段（限流开关），常驻提示而不是只在弹窗里说 */
const restartFields = computed(() => currentGroup.value?.fields.filter(field => field.restartRequired) || []);

/** 滑块步长：小范围逐步，大范围约 100 档，配合数字框精调 */
function sliderStep(field: FieldDef): number {
  const span = Number(field.max ?? 0) - Number(field.min ?? 0);
  if (span <= 10) return 1;
  return Math.max(1, Math.ceil(span / 100));
}

function currentValue(field: FieldDef): any {
  if (field.kind === 'stringArray') {
    return (arrayText[field.key] || '')
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
  }
  return getPath(form, field.key);
}

function equal(a: any, b: any): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, index) => value === b[index]);
  }
  return false;
}

/** 保存前提示：收件人里有多少条后端一定解析不了（permission 不算，前端判不了） */
function unparseableRecipientCount(): number {
  const field = currentGroup.value?.fields.find(item => item.key === 'alert.recipients');
  if (!field || field.kind !== 'stringArray') return 0;
  return currentValue(field).filter((entry: string) => classifyRecipient(entry).status === 'invalid').length;
}

/** save 与 dirty 判定共用同一份变更计算，避免两处口径漂移 */
function changedFields(): ChangedField[] {
  const group = currentGroup.value;
  if (!group) return [];
  return group.fields
    .map(field => ({ field, from: getPath(baseline.value, field.key), to: currentValue(field) }))
    .filter(item => !equal(item.to, item.from));
}

const isDirty = computed(() => {
  const group = currentGroup.value;
  if (!group || !group.fields.length) return false;
  return group.fields.some(field => !equal(currentValue(field), getPath(baseline.value, field.key)));
});

/** 单字段是否已改动：给字段行挂「已修改」chip */
function isFieldChanged(field: FieldDef): boolean {
  return !equal(currentValue(field), getPath(baseline.value, field.key));
}

/** 放弃改动 = 重新拉一次服务端快照 */
async function discard(): Promise<void> {
  suppressGuard.value = true;
  try {
    await load();
  } finally {
    suppressGuard.value = false;
  }
}

function hasUnsavedChanges(): boolean {
  return isDirty.value && canWrite.value && !suppressGuard.value;
}

async function guardLeave(): Promise<boolean> {
  if (!hasUnsavedChanges()) return true;
  const ok = await confirm.ask({
    title: t('放弃未保存的改动？'),
    message: t('当前区有未保存的改动，离开后将丢失。'),
    confirmText: t('放弃')
  });
  return !ok;
}

function onBeforeUnload(event: BeforeUnloadEvent): void {
  if (!hasUnsavedChanges()) return;
  event.preventDefault();
  event.returnValue = '';
}

/** 名单条数（首页卡片角标） */
/** 当前区的手动名单成员（按搜索框过滤） */
function manualValues(list: ListId): string[] {
  const key = list === 'blackUsers' ? 'manualBlacklistUsers' : list === 'whiteIps' ? 'manualWhitelistIps' : 'manualBlacklistIps';
  const values = Array.isArray(form[key]) ? form[key] : [];
  const keyword = listKeyword.value.trim().toLowerCase();
  return keyword ? values.filter((value: string) => String(value).toLowerCase().includes(keyword)) : values;
}

function dynamicRows(source: ListRow[]): ListRow[] {
  const keyword = listKeyword.value.trim().toLowerCase();
  if (!keyword) return source;
  return source.filter(row =>
    [row.value, row.kind, row.reason].some(field => String(field || '').toLowerCase().includes(keyword))
  );
}

const blacklistIps = computed(() => manualValues('blackIps'));
const blacklistUsers = computed(() => manualValues('blackUsers'));
const whitelistIps = computed(() => manualValues('whiteIps'));
const blockedRows = computed(() => dynamicRows(blocks.value));
const whitelistRows = computed(() => dynamicRows(whitelist.value));

/**
 * 按当前功能区加载：首页不拉任何配置，进哪个区只拉那个区的字段。
 * 后端 `GET /settings?keys=` 做字段投影，前端 baseline 也只包含本区字段，
 * 这样 diff 不会把别的区误判成改动。
 */
async function load(): Promise<void> {
  // 首页纯静态导航，不拉任何配置；返回时也把上一区的提示清掉
  if (!section.value) {
    error.value = '';
    notice.value = '';
    misplacedNotice.value = '';
    showAuditLink.value = false;
    return;
  }
  loading.value = true;
  error.value = '';
  notice.value = '';
  misplacedNotice.value = '';
  showAuditLink.value = false;
  try {
    if (section.value === 'audit') {
      audits.value = (await firewallAudit(100)) || [];
      return;
    }
    const group = currentGroup.value;
    // 嵌套路径（geoRules.x / alert.x）取整对象即可，后端按顶层键投影
    const keys = [...new Set((group?.fields || []).map(field => field.key.split('.')[0]))];
    if (section.value === 'blacklist') keys.push('manualBlacklistIps', 'manualBlacklistUsers');
    if (section.value === 'whitelist') keys.push('manualWhitelistIps');

    const data = await firewallSettings(keys);
    const defense = (data?.defense || {}) as Record<string, any>;
    baseline.value = JSON.parse(JSON.stringify(defense));
    for (const key of Object.keys(form)) delete form[key];
    for (const key of Object.keys(arrayText)) delete arrayText[key];
    Object.assign(form, JSON.parse(JSON.stringify(defense)));
    for (const field of group?.fields || []) {
      if (field.kind !== 'stringArray') continue;
      const value = getPath(defense, field.key);
      arrayText[field.key] = Array.isArray(value) ? value.join('\n') : '';
    }
    if (section.value === 'blacklist') {
      blocks.value = (await firewallBlocks({ pageNum: 1, pageSize: 200 })).rows || [];
    } else if (section.value === 'whitelist') {
      whitelist.value = (await firewallWhitelist()) || [];
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('加载失败');
  } finally {
    loading.value = false;
  }
}

/** 只保存当前功能区的字段（不触碰别的组） */
async function save(): Promise<void> {
  const group = currentGroup.value;
  if (!canWrite.value || saving.value || !group || group.fields.length === 0) return;

  // 与 dirty 判定共用同一份变更计算
  const changed = changedFields();
  if (!changed.length) {
    notice.value = '无变更';
    misplacedNotice.value = '';
    showAuditLink.value = false;
    return;
  }

  const defense: Record<string, any> = {};
  for (const item of changed) setPath(defense, item.field.key, item.to);
  const changedKeys = changed.map(item => item.field.key);
  const dimCount = changed.filter(item => fieldDimmed(item.field)).length;

  // 限流开关在插件注册期读取（registerRateLimit），仅在服务启动时调用一次，
  // 运行时改配置不会重建插件 —— 这里必须如实告诉用户，不能一刀切说"立即生效"。
  const needRestart = changedKeys.some(
    key => key === 'enableRateLimit' || key === 'enableEndpointRateLimit'
  );
  const effectHint = needRestart
    ? t('其中限流开关在插件注册期读取，需重启服务后才生效。')
    : t('保存后立即生效，无需重启。');
  const showValue = (item: ChangedField, value: any): string => {
    if (item.field.kind === 'stringArray') return Array.isArray(value) && value.length ? value.join('、') : t('（空）');
    if (item.field.displayUnit) return `${toDisplay(item.field, value)}${item.field.displayUnit.label}（=${value ?? 0} 毫秒）`;
    return String(value ?? t('（空）'));
  };
  const details = changed
    .map(item => `· ${item.field.label}：${showValue(item, item.from)} → ${showValue(item, item.to)}`)
    .join('\n');
  const dimHint = dimCount ? `含 ${dimCount} 项当前未启用的配置（可先配后开）。` : '';
  const invalidRecipientCount = unparseableRecipientCount();
  const recipientHint = invalidRecipientCount
    ? `告警收件人有 ${invalidRecipientCount} 条不会被解析，可能收不到告警。`
    : '';

  const ok = await confirm.ask({
    title: `保存${group.title}`,
    message: `将保存 ${changed.length} 项：\n${details}\n${effectHint}${dimHint}${recipientHint}关闭防护开关会让对应检测不再拦截，请确认后再保存。`,
    confirmText: t('保存')
  });
  if (!ok) return;

  saving.value = true;
  error.value = '';
  notice.value = '';
  misplacedNotice.value = '';
  showAuditLink.value = false;
  try {
    const result = await updateFirewallSettings({ defense });
    const applied = result.changedKeys || [];
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    const misplaced = result.misplaced || [];
    savedLabels.value = changed.map(item => item.field.label);
    // load() 会清提示，必须在它之后写回
    suppressGuard.value = true;
    try {
      await load();
    } finally {
      suppressGuard.value = false;
    }
    notice.value = applied.length
      ? `已保存 ${applied.length} 项配置（${time}）`
      : `保存成功，无变更（${time}）`;
    showAuditLink.value = true;
    if (misplaced.length) misplacedNotice.value = `后端已归位错位的键：${misplaced.join('、')}。请检查配置来源。`;
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('保存失败');
  } finally {
    saving.value = false;
  }
}

async function mutateList(list: ListId, op: 'add' | 'remove', values: string[], kind: 'ip' | 'fingerprint' | 'device' = 'ip'): Promise<boolean> {
  if (!canWrite.value || listBusy.value || values.length === 0) return false;
  listBusy.value = true;
  error.value = '';
  notice.value = '';
  try {
    const result = await changeFirewallList({ list, op, values, kind });
    const message = `${op === 'add' ? t('移入') : t('移出')} ${result.applied.length} 项${result.invalid.length ? `，忽略非法值 ${result.invalid.length} 项` : ''}`;
    await load();
    notice.value = message;
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('操作失败');
    return false;
  } finally {
    listBusy.value = false;
  }
}

/** 输入框支持换行 / 逗号 / 分号批量添加 */
async function addValues(list: ListId): Promise<void> {
  const values = inputValue.value
    .split(/[\n,，;；]+/)
    .map(value => value.trim())
    .filter(Boolean);
  if (!values.length) return;
  if (await mutateList(list, 'add', values)) inputValue.value = '';
}

async function removeValue(list: ListId, value: string): Promise<void> {
  const ok = await confirm.ask({
    title: t('移出名单'),
    message: `将 ${value} 从当前名单移出，移出后将不再享受该名单的策略。`,
    confirmText: t('移出')
  });
  if (!ok) return;
  await mutateList(list, 'remove', [value]);
}

async function unblock(row: ListRow): Promise<void> {
  const ok = await confirm.ask({
    title: t('解除封禁'),
    message: `将解除 ${row.kind || 'ip'} ${row.value || ''} 的封禁，请求会立即重新接受检测。`,
    confirmText: t('解封')
  });
  if (!ok) return;
  await mutateList('blocked', 'remove', [String(row.value || '')], row.kind || 'ip');
}

async function moveToWhitelist(row: ListRow): Promise<void> {
  const value = String(row.value || '');
  if (!value) return;
  if (await mutateList('activeWhitelist', 'add', [value], row.kind || 'ip')) {
    // 白名单优先级高于封禁，但用户看到的是"从这个列表消失"，所以同步解封
    if (await mutateList('blocked', 'remove', [value], row.kind || 'ip')) {
      notice.value = `已将 ${value} 移入白名单并解除封禁`;
    }
  }
}

/** 动态白名单是 Redis 条目，不能拿手动名单的移除接口去删 */
async function removeDynamicWhitelist(row: ListRow): Promise<void> {
  const value = String(row.value || '');
  if (!value) return;
  const ok = await confirm.ask({
    title: t('移出白名单'),
    message: `将 ${row.kind || 'ip'} ${value} 移出白名单，移出后该对象重新接受封禁检查。`,
    confirmText: t('移出')
  });
  if (!ok) return;
  await mutateList('activeWhitelist', 'remove', [value], row.kind || 'ip');
}

async function moveToBlacklist(row: ListRow): Promise<void> {
  const value = String(row.value || '');
  if (!value) return;
  // 后端这一支会写手动黑名单并解封，避免"既封禁又手动拉黑"两份状态打架
  await mutateList('blocked', 'add', [value], row.kind || 'ip');
}

function auditDetail(row: AuditRow): string {
  const details = row.details || {};
  if (Array.isArray(details.changedKeys)) return `配置项：${(details.changedKeys as string[]).join('、')}`;
  if (details.list) return `${details.list} · ${details.op} ${Array.isArray(details.values) ? (details.values as string[]).join('、') : ''}`;
  if (details.detectedIp) return `探测到 ${details.detectedIp}（${details.source || ''}）`;
  return '';
}

/** 进功能区：把来源页签一路带到详情页，避免从遥测进来后切区就丢来源 */
function go(sectionId: string): void {
  void router.push({
    name: 'firewall-settings',
    params: { section: sectionId },
    query: { back: backTab.value }
  });
}

/** 主返回：一键回到进入安全策略前的页签，不用先退首页再点页签 */
function back(): void {
  void router.push({ name: 'monitor-firewall', query: { tab: backTab.value } });
}

/** 功能区首页：还想接着改别的区时用，保留来源以便从首页点页签也能回去 */
function home(): void {
  void router.push({ name: 'firewall-settings', query: { back: backTab.value } });
}

// 上一区 / 下一区只改路由参数（组件复用，走 update）；首页 / 返回走 leave。
// 两条都挂，否则"连续调阈值时切区"会静默丢改动。
onBeforeRouteLeave(guardLeave);
onBeforeRouteUpdate(guardLeave);
onMounted(() => {
  window.addEventListener('beforeunload', onBeforeUnload);
  void load();
});
onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload));
watch(() => props.section, () => {
  void load();
});
</script>

<template>
  <div>
    <!-- 功能区首页 -->
    <template v-if="!section">
      <div class="page__head">
        <h2 class="page__title">{{ t('防火墙安全策略') }}</h2>
        <span class="page__sub">{{ t('按功能区配置，保存后即时生效（限流开关需重启）') }}</span>
      </div>
      <p v-if="error" class="tag tag--off">{{ error }}</p>
      <p v-if="!canWrite" class="tag tag--off">{{ t('当前账号没有配置防火墙的权限，可查看但无法保存') }}</p>
      <div v-for="nav in navSections" :key="nav.title" class="fw-nav-group">
        <div class="fw-nav-group__head">
          <strong>{{ nav.title }}</strong>
          <span>{{ nav.hint }}</span>
        </div>
        <div class="fw-nav">
          <button v-for="group in nav.groups" :key="group.id" type="button" class="fw-nav__card" @click="go(group.id)">
            <span class="fw-nav__title">{{ group.title }}</span>
            <span class="fw-nav__desc">{{ group.desc }}</span>
            <span class="fw-nav__meta">
              {{ group.id === 'audit' ? t('最近 100 条') : group.fields.length ? `${group.fields.length} 项配置` : t('成员管理') }}
              <em>{{ t('进入 ›') }}</em>
            </span>
          </button>
        </div>
      </div>
    </template>

    <!-- 功能区详情 -->
    <template v-else>
      <div class="toolbar fw-toolbar">
        <button type="button" class="btn btn--sm" @click="back">‹ 返回{{ backTab === 'telemetry' ? '遥测大盘' : '监控' }}</button>
        <button type="button" class="btn btn--sm" @click="home">功能区首页</button>
        <span class="fw-crumb">{{ currentGroup?.title || '未知功能区' }}</span>
        <button
          v-if="prevSection"
          type="button"
          class="btn btn--sm"
          :title="`上一区：${GROUPS.find(group => group.id === prevSection)?.title || ''}`"
          @click="go(prevSection)"
        >↑ 上一区</button>
        <button
          v-if="nextSection"
          type="button"
          class="btn btn--sm"
          :title="`下一区：${GROUPS.find(group => group.id === nextSection)?.title || ''}`"
          @click="go(nextSection)"
        >↓ 下一区</button>
        <span class="toolbar__spacer"></span>
        <button class="btn btn--sm" type="button" :disabled="loading" @click="load">重新加载</button>
        <button
          v-if="currentGroup?.fields.length"
          class="btn btn--sm btn--primary"
          type="button"
          :disabled="loading || saving || !canWrite"
          @click="save"
        >{{ saving ? '保存中…' : '保存本区' }}</button>
        <span v-if="isDirty" class="fw-dirty" role="status">
          {{ changedFields().length }} 项未保存改动 ·
          <button type="button" class="btn btn--sm" :disabled="saving" @click="save">保存</button>
          <button type="button" class="btn btn--sm" :disabled="saving" @click="discard">放弃</button>
        </span>
      </div>

      <p v-if="error" class="tag tag--off" role="alert">{{ error }}</p>
      <p v-if="notice" class="tag" role="status">
        {{ notice }}
        <span v-if="showAuditLink && savedLabels.length" class="fw-notice-fields">字段：{{ savedLabels.join('、') }}</span>
        <button v-if="showAuditLink" type="button" class="fw-link" @click="go('audit')">查看操作日志</button>
      </p>
      <p v-if="misplacedNotice" class="fw-warn" role="alert">{{ misplacedNotice }}</p>
      <p v-if="restartFields.length" class="fw-warn" role="note">
        本区限流开关在插件注册期读取，改动需重启服务后才生效。
      </p>
      <div v-if="loading" class="empty">加载中…</div>

      <!-- 普通字段区：按 subgroup 切成语义卡，字段定义仍以 GROUPS 为唯一来源 -->
      <section v-if="currentGroup?.fields.length" class="panel fw-fields" style="margin-top: 14px" role="group" :aria-labelledby="`fw-group-${currentGroup.id}`">
        <header class="panel__head">
          <h3 :id="`fw-group-${currentGroup.id}`" class="panel__title">{{ currentGroup.title }}</h3>
        </header>
        <div
          v-for="sub in fieldSubgroups(currentGroup)"
          :key="sub.id || 'flat'"
          class="fw-subgroup"
          :class="{ 'fw-subgroup--plain': !sub.id }"
          role="group"
          :aria-labelledby="sub.id ? `fw-sub-${sub.id}` : undefined"
        >
          <div v-if="sub.id" class="fw-subgroup__head">
            <h3 :id="`fw-sub-${sub.id}`" class="fw-subgroup__title">{{ sub.title }}</h3>
            <span v-if="sub.caption" class="fw-subgroup__caption">{{ sub.caption }}</span>
          </div>
          <!-- 告警三通道状态：从 form 派生，全空时一眼可见 -->
          <div v-if="currentGroup?.id === 'alert' && sub.id === 'master'" class="fw-channels">
            <p class="fw-channels__head">至少配置一个通知通道，否则不会发告警</p>
            <span
              v-for="channel in channelStatus"
              :key="channel.key"
              class="fw-channel"
              :class="{ 'is-on': channel.ok }"
            >{{ channel.label }}：{{ channel.ok ? '已配置 · 将发送' : '未配置 · 不发送' }}</span>
          </div>

          <div
            v-for="field in sub.fields"
            :key="field.key"
            class="fw-field-row"
            :class="{ 'is-dim': fieldDimmed(field) }"
          >
            <div class="fw-field__label-cell">
              <div class="fw-field__label-line">
                <label class="fw-field__label" :for="`fw-${field.key}`">
                  {{ field.label }}
                  <span v-for="term in field.terms || []" :key="term" class="fw-term">{{ term }}</span>
                  <span v-if="isFieldChanged(field)" class="fw-chip-modified">已修改</span>
                </label>
                <span
                  v-if="fieldDimmed(field)"
                  :id="`fw-dim-${field.key}`"
                  class="fw-field__badge fw-field__badge--off"
                  :title="masterLabel(field) ? `依赖「${masterLabel(field)}」开启` : undefined"
                >未启用</span>
                <span v-if="field.restartRequired" class="fw-field__badge fw-field__badge--restart">需重启</span>
                <span v-if="field.inlineHint" :id="hintId(field)" class="fw-field__inline-hint">{{ field.inlineHint }}</span>
              </div>
              <!-- details 必须放在 label 外，否则点 ? 会连带切换 bool 控件 -->
              <details v-if="field.helpMode !== 'inline' && FIELD_HELP[field.key]" class="fw-help">
                <summary :aria-label="`查看「${field.label}」的填写说明`">?</summary>
                <div class="fw-help__body">
                  {{ FIELD_HELP[field.key] }}
                  <span v-if="field.example" class="fw-help__example">示例：{{ field.example }}</span>
                </div>
              </details>
            </div>
            <div
              class="fw-field__control"
              v-show="!fieldCollapsed(field)"
              :aria-describedby="describedBy(field)"
            >
              <input
                v-if="field.kind === 'bool'"
                :id="`fw-${field.key}`"
                type="checkbox"
                :checked="Boolean(fieldValue(field))"
                :disabled="!canWrite"
                :aria-describedby="describedBy(field)"
                @change="onBool(field, $event)"
              />
              <!-- 同时有上下限的字段用滑块粗调 + 数字框精调 -->
              <div
                v-else-if="field.kind === 'int' && field.min !== undefined && field.max !== undefined"
                class="fw-field__range"
              >
                <input
                  :id="`fw-${field.key}`"
                  type="range"
                  :min="displayMin(field)"
                  :max="field.max"
                  :step="sliderStep(field)"
                  :value="fieldValue(field)"
                  :disabled="!canWrite"
                  :aria-describedby="describedBy(field)"
                  @input="onInput(field, $event)"
                />
                <input
                  class="fw-field__range-num"
                  type="number"
                  :min="displayMin(field)"
                  :max="field.max"
                  :value="fieldValue(field)"
                  :disabled="!canWrite"
                  :aria-label="`${field.label} 精确值`"
                  :aria-describedby="describedBy(field)"
                  @input="onInput(field, $event)"
                />
              </div>
              <input
                v-else-if="field.kind === 'int'"
                :id="`fw-${field.key}`"
                type="number"
                :value="fieldValue(field)"
                :min="displayMin(field)"
                :max="field.max"
                :disabled="!canWrite"
                :aria-describedby="describedBy(field)"
                @input="onInput(field, $event)"
              />
              <input
                v-else-if="field.kind === 'string'"
                :id="`fw-${field.key}`"
                type="text"
                :value="fieldValue(field)"
                :placeholder="field.placeholder"
                :disabled="!canWrite"
                :aria-describedby="describedBy(field)"
                @input="onInput(field, $event)"
              />
              <select
                v-else-if="field.kind === 'enum'"
                :id="`fw-${field.key}`"
                :value="fieldValue(field)"
                :disabled="!canWrite"
                :aria-describedby="describedBy(field)"
                @change="onInput(field, $event)"
              >
                <option v-for="value in field.values" :key="value" :value="value">
                  {{ field.valueLabels?.[value] || value }}
                </option>
              </select>
              <TagInput
                v-else
                :id="`fw-${field.key}`"
                :model-value="fieldValue(field)"
                :disabled="!canWrite"
                :placeholder="field.placeholder || '输入后按回车添加'"
                :hint="tagHint(field)"
                :syntax="field.syntax"
                :described-by="describedBy(field)"
                @update:model-value="arrayText[field.key] = $event"
              />
              <span v-if="unitHint(field)" class="fw-unit">{{ unitHint(field) }}</span>
              <span v-if="fieldCollapsed(field)" class="fw-field__badge fw-field__badge--off">{{ collapsedSummary(field) }}</span>
            </div>
          </div>
        </div>
      </section>

      <!-- 黑名单 / 白名单：成员管理 -->
      <template v-if="isListPage">
        <section class="panel" style="margin-top: 14px">
          <header class="panel__head">
            <span class="panel__title">{{ section === 'blacklist' ? '黑名单成员' : '白名单成员' }}</span>
            <span class="panel__meta">共 {{ section === 'blacklist' ? blacklistIps.length + blacklistUsers.length : whitelistIps.length }} 条</span>
          </header>
          <div class="fw-list-tools">
            <input v-model="listKeyword" class="fw-list-search" type="search" placeholder="搜索 IP / 用户标识" />
            <template v-if="canWrite">
              <input
                v-model="inputValue"
                class="fw-list-input"
                type="text"
                :placeholder="section === 'blacklist' ? '输入 IP 或用户标识，多个用换行/逗号分隔' : '输入 IP，多个用换行/逗号分隔'"
                @keyup.enter="addValues(section === 'blacklist' ? 'blackIps' : 'whiteIps')"
              />
              <button class="btn btn--sm btn--primary" type="button" :disabled="listBusy" @click="addValues(section === 'blacklist' ? 'blackIps' : 'whiteIps')">
                移入{{ section === 'blacklist' ? '黑名单' : '白名单' }}
              </button>
              <button
                v-if="section === 'blacklist'"
                class="btn btn--sm"
                type="button"
                :disabled="listBusy"
                @click="addValues('blackUsers')"
              >移入用户黑名单</button>
            </template>
          </div>

          <div class="fw-list-head">
            <span>类型</span><span>对象</span><span>说明</span><span>操作</span>
          </div>
          <div v-for="value in blacklistIps" v-show="section === 'blacklist'" :key="`bi-${value}`" class="fw-list-row">
            <span class="fw-list-tag">IP</span>
            <span class="fw-list-value">{{ value }}</span>
            <span>手动黑名单 · 认证前拦截</span>
            <span class="fw-list-actions">
              <button v-if="canWrite" type="button" class="btn btn--sm" :disabled="listBusy" @click="removeValue('blackIps', value)">移出</button>
              <button v-if="canWrite" type="button" class="btn btn--sm" :disabled="listBusy" @click="moveToWhitelist({ value })">移白</button>
            </span>
          </div>
          <div v-for="value in blacklistUsers" v-show="section === 'blacklist'" :key="`bu-${value}`" class="fw-list-row">
            <span class="fw-list-tag">用户</span>
            <span class="fw-list-value">{{ value }}</span>
            <span>手动黑名单 · 认证后拦截</span>
            <span class="fw-list-actions">
              <button v-if="canWrite" type="button" class="btn btn--sm" :disabled="listBusy" @click="removeValue('blackUsers', value)">移出</button>
            </span>
          </div>
          <div v-for="value in whitelistIps" v-show="section === 'whitelist'" :key="`wi-${value}`" class="fw-list-row">
            <span class="fw-list-tag">IP</span>
            <span class="fw-list-value">{{ value }}</span>
            <span>手动白名单 · 跳过封禁检查</span>
            <span class="fw-list-actions">
              <button v-if="canWrite" type="button" class="btn btn--sm" :disabled="listBusy" @click="removeValue('whiteIps', value)">移出</button>
            </span>
          </div>
          <div v-if="!(
            (section === 'blacklist' && (blacklistIps.length || blacklistUsers.length)) ||
            (section === 'whitelist' && whitelistIps.length)
          )" class="empty">没有匹配的成员</div>
        </section>

        <!-- 动态名单（Redis） -->
        <section class="panel" style="margin-top: 14px">
          <header class="panel__head">
            <span class="panel__title">{{ section === 'blacklist' ? '当前封禁' : '当前白名单' }}</span>
            <span class="panel__meta">{{ section === 'blacklist' ? blockedRows.length : whitelistRows.length }} 条</span>
          </header>
          <div class="fw-list-head">
            <span>维度</span><span>对象</span><span>原因 / 剩余</span><span>操作</span>
          </div>
          <div v-for="row in (section === 'blacklist' ? blockedRows : whitelistRows)" :key="row.id || `${row.kind}-${row.value}`" class="fw-list-row">
            <span class="fw-list-tag">{{ row.kind || 'ip' }}</span>
            <span class="fw-list-value">{{ row.value }}</span>
            <span>{{ row.reason || '—' }}<em v-if="row.remainingSeconds != null"> · {{ row.remainingSeconds }}s</em></span>
            <span class="fw-list-actions">
              <template v-if="section === 'blacklist'">
                <button v-if="canWrite && row.kind === 'ip'" type="button" class="btn btn--sm" :disabled="listBusy" @click="moveToBlacklist(row)">移入手动黑名单</button>
                <button v-if="canWrite" type="button" class="btn btn--sm" :disabled="listBusy" @click="moveToWhitelist(row)">移入白名单</button>
                <button v-if="canWrite" type="button" class="btn btn--sm" :disabled="listBusy" @click="unblock(row)">解封</button>
              </template>
              <button v-else-if="canWrite" type="button" class="btn btn--sm" :disabled="listBusy" @click="removeDynamicWhitelist(row)">移出</button>
            </span>
          </div>
          <div v-if="!(section === 'blacklist' ? blockedRows.length : whitelistRows.length)" class="empty">暂无数据</div>
        </section>
        <p class="fw-note">名单变更都会记入操作日志，可在「操作日志」功能区查看。</p>
      </template>

      <!-- 操作日志 -->
      <section v-if="isAuditPage" class="panel" style="margin-top: 14px">
        <header class="panel__head">
          <span class="panel__title">防火墙操作日志</span>
          <span class="panel__meta">最近 {{ audits.length }} 条</span>
        </header>
        <div v-if="!audits.length" class="empty">暂无记录</div>
        <div v-for="row in audits" :key="row.id || `${row.event}-${row.createdAt}`" class="fw-audit-row">
          <span class="fw-audit-time">{{ row.createdAt || '—' }}</span>
          <span class="fw-audit-event">{{ EVENT_LABEL[row.event || ''] || row.event || '—' }}</span>
          <span class="fw-audit-user">{{ row.username || '系统' }} · {{ row.ip || '—' }}</span>
          <span class="fw-audit-detail">{{ auditDetail(row) }}</span>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
/* 全部使用已定义令牌：守卫按 git HEAD 扫描，新增硬编码色/圆角/阴影会直接失败 */
.fw-nav-group {
  margin-top: 16px;
}
.fw-nav-group__head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 8px;
  font-size: 13px;
}
.fw-nav-group__head strong {
  color: var(--mauth-text);
}
.fw-nav-group__head span {
  font-size: 11px;
  color: var(--mauth-text-mid);
}
.fw-nav {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 12px;
  margin-top: 14px;
}
.fw-nav__card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 16px;
  text-align: left;
  border-radius: var(--mauth-radius-xl);
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
  color: var(--mauth-text);
  cursor: pointer;
  font: inherit;
}
.fw-nav__card:hover {
  border-color: var(--mauth-primary);
  transform: translateY(-1px);
}
.fw-nav__title {
  font-size: 15px;
  font-weight: 700;
}
.fw-nav__desc {
  font-size: 12px;
  color: var(--mauth-text-mid);
  line-height: 1.5;
}
.fw-nav__meta {
  display: flex;
  justify-content: space-between;
  width: 100%;
  margin-top: auto;
  font-size: 11px;
  opacity: 0.7;
}
.fw-nav__meta em {
  font-style: normal;
  color: var(--mauth-primary);
}
.fw-toolbar {
  margin-bottom: 4px;
}
.fw-crumb {
  font-size: 13px;
  font-weight: 700;
  color: var(--mauth-text-mid);
}
.fw-dirty {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border: 1px solid var(--mauth-warning);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-warning-soft);
  color: var(--mauth-warning);
  font-size: 12px;
}
.fw-notice-fields {
  margin-left: 8px;
  color: var(--mauth-text-mid);
}
.fw-link {
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--mauth-primary);
  font: inherit;
  font-size: 12px;
  text-decoration: underline;
  cursor: pointer;
}
.fw-warn {
  margin: 8px 0 0;
  padding: 8px 12px;
  border: 1px solid var(--mauth-warning);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-warning-soft);
  color: var(--mauth-warning);
  font-size: 12px;
  line-height: 1.5;
}

/* 语义子卡片 */
.fw-subgroup {
  padding: 4px 0 12px;
  border-bottom: 1px solid var(--mauth-border);
}
.fw-subgroup:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}
.fw-subgroup--plain {
  padding: 0;
  border: 0;
}
.fw-subgroup__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
  padding: 10px 16px 6px;
}
.fw-subgroup__title {
  margin: 0;
  font-size: 13px;
  color: var(--mauth-text);
}
.fw-subgroup__caption {
  font-size: 11px;
  color: var(--mauth-text-mid);
}
.fw-channels {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 0 16px 8px;
}
.fw-channels__head {
  width: 100%;
  margin: 0;
  color: var(--mauth-text-mid);
  font-size: 12px;
  font-weight: 600;
}
.fw-channel {
  padding: 3px 8px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  font-size: 11px;
}
.fw-channel.is-on {
  color: var(--mauth-success);
}

/* 字段行：label 单元格 + 控件单元格；列间距与 label-cell 内部间距都是 16px */
.fw-field-row {
  display: grid;
  grid-template-columns: minmax(200px, 240px) minmax(0, 1fr);
  align-items: start;
  gap: 16px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--mauth-border);
}
.fw-field-row:last-child {
  border-bottom: 0;
}
.fw-field__label-cell {
  grid-column: 1;
  grid-row: 1;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 16px;
  min-width: 0;
}
.fw-field__label-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.fw-field__label {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  padding-top: 2px;
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-text);
}
.fw-term {
  padding: 1px 5px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
  font-size: 10px;
  font-weight: 400;
}
.fw-chip-modified {
  padding: 1px 5px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-warning-soft);
  color: var(--mauth-warning);
  font-size: 10px;
  font-weight: 400;
}
.fw-field__badge {
  padding: 2px 6px;
  border-radius: var(--mauth-radius-xs);
  font-size: 11px;
}
.fw-field__badge--off {
  background: var(--mauth-warning-soft);
  color: var(--mauth-warning);
}
.fw-field__badge--restart {
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
}
.fw-field__inline-hint {
  font-size: 11px;
  line-height: 1.5;
  color: var(--mauth-text-mid);
}
.fw-help {
  align-self: flex-start;
}
.fw-help > summary {
  display: grid;
  place-items: center;
  width: 17px;
  height: 17px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface);
  color: var(--mauth-primary);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  list-style: none;
}
.fw-help > summary::-webkit-details-marker {
  display: none;
}
.fw-help > summary:hover,
.fw-help > summary:focus-visible {
  border-color: var(--mauth-primary);
  outline: 2px solid var(--mauth-focus);
}
.fw-help__body {
  margin-top: 6px;
  padding: 8px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-primary-soft);
  color: var(--mauth-text);
  font-size: 12px;
  font-weight: 400;
  line-height: 1.6;
}
.fw-help__example {
  display: block;
  margin-top: 4px;
  color: var(--mauth-text-mid);
}
.fw-field__control {
  grid-column: 2;
  grid-row: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.fw-field-row.is-dim .fw-field__control {
  opacity: 0.72;
}
.fw-unit {
  padding: 2px 6px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-primary-soft);
  color: var(--mauth-text-mid);
  font-size: 11px;
}
.fw-field__control input[type='text'],
.fw-field__control input[type='number'],
.fw-field__control select,
.fw-field__control textarea {
  width: 100%;
  box-sizing: border-box;
  font: inherit;
  font-size: 13px;
  padding: 5px 8px;
  border-radius: var(--mauth-radius-sm);
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
  color: var(--mauth-text);
}
.fw-field__control textarea {
  resize: vertical;
  line-height: 1.5;
}
/* 有上下限的字段：滑块粗调 + 右侧数字框精调 */
.fw-field__range {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  min-width: 0;
}
.fw-field__range input[type='range'] {
  flex: 1;
  min-width: 0;
  accent-color: var(--mauth-primary);
}
.fw-field__control .fw-field__range input[type='number'] {
  width: 96px;
  flex: none;
}
.fw-field__control input[type='checkbox'] {
  width: 16px;
  height: 16px;
  margin-top: 4px;
  accent-color: var(--mauth-primary);
}
.fw-list-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--mauth-border);
}
.fw-list-search,
.fw-list-input {
  font: inherit;
  font-size: 12px;
  padding: 5px 8px;
  border-radius: var(--mauth-radius-sm);
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
  color: var(--mauth-text);
}
.fw-list-search {
  width: 180px;
}
.fw-list-input {
  flex: 1;
  min-width: 200px;
}
.fw-list-head,
.fw-list-row {
  display: grid;
  grid-template-columns: 80px minmax(140px, 1fr) minmax(160px, 1.4fr) minmax(180px, auto);
  align-items: center;
  gap: 10px;
  padding: 9px 16px;
  border-bottom: 1px solid var(--mauth-border);
  font-size: 12px;
}
.fw-list-head {
  color: var(--mauth-text-mid);
  font-weight: 700;
}
.fw-list-row:last-child {
  border-bottom: none;
}
.fw-list-tag {
  display: inline-block;
  width: fit-content;
  padding: 2px 6px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface);
  font-size: 11px;
}
.fw-list-value {
  font-family: var(--font-mono);
  overflow-wrap: anywhere;
}
.fw-list-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.fw-audit-row {
  display: grid;
  grid-template-columns: 170px 120px minmax(120px, 1fr) minmax(180px, 2fr);
  gap: 10px;
  padding: 9px 16px;
  border-bottom: 1px solid var(--mauth-border);
  font-size: 12px;
}
.fw-audit-row:last-child {
  border-bottom: none;
}
.fw-audit-time,
.fw-audit-user,
.fw-audit-detail {
  color: var(--mauth-text-mid);
}
.fw-audit-event {
  font-weight: 700;
}
.fw-note {
  margin: 10px 2px 0;
  font-size: 12px;
  color: var(--mauth-text-mid);
}

/* 唯一断点：与基线已有的 720px 段合并，不要再写第二个 @media */
@media (max-width: 720px) {
  .fw-field-row {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .fw-field__label-cell,
  .fw-field__control {
    grid-column: 1;
    grid-row: auto;
  }
  .fw-list-head {
    display: none;
  }
  .fw-list-row,
  .fw-audit-row {
    grid-template-columns: 1fr;
    gap: 4px;
  }
}
</style>

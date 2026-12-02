/**
 * 自动响应 / 攻击告警模块
 *
 * 检测到攻击时：① 记录攻击事件；② 按阈值自动封禁；③ 发送告警（邮件 / Webhook）。
 *
 * 历史问题（本模块此前**没有任何生产调用方**，属于死代码，且内部有 3 个真实缺陷）：
 *   1. `autoConfig` 用 `{ ...DEFAULT_CONFIG.autoBlock, ...config?.defense }` 合并 ——
 *      把 `autoBlock` 子对象的键**平铺**到了配置根上，于是 `autoConfig.autoBlock`
 *      永远是 `undefined`，紧接着 `shouldAutoBlock()` 里的 `config.autoBlock?.enabled`
 *      永远为假 → **自动封禁从来不可能触发**；
 *   2. `alertConfig = { ...DEFAULT_CONFIG.alert }` 完全丢弃了传入的告警配置，
 *      `email` / `webhookUrl` 恒为空串 → 即使接入也永远不告警；
 *   3. `alertCooldown` 这个 Map 只写不清理 → 每个 (ip, type) 组合常驻内存，无界增长。
 *
 * 现拆成两个入口：
 *   - `notifyAttack()`：**只告警**，供各检测器在完成封禁后调用（不会二次封禁）；
 *   - `handleAttackEvent()`：告警 + 自动封禁，保留给外部/程序化调用。
 *
 * @author yijiu2025
 * @since 2026-08-17
 */
import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';
import { createLogger } from '../../../support/log/index.js';
import { setBlock } from '../block-manager.js';
import { recordFirewallEvent } from '../telemetry-sink.js';
import { getConfig } from '../util/shared.js';
import { parseRecipientEntries } from './alert-recipients.js';

const log = createLogger('framework.firewall.engine.auto-responder');

// ============== 邮件告警通道（依赖倒置） ==============
//
// 引擎已上移 framework，而发信能力在 notice 应用（app/notice → framework/notice）。
// framework 不得 import app，因此这里持有**函数引用**：app/firewall/index.js 在
// 初始化时把「动态 import notice 邮件服务并发送」注册进来。未注册时邮件告警
// 静默跳过（fail-open）：告警是旁路能力，不影响防护本身。
// Webhook 告警不依赖任何 app，留在本模块直接发送。

/** @type {((targets: Array<{type:string, value?:string}>, subject: string, html: string) => Promise<void>) | null} */
let emailAlertSender = null;

/**
 * 注册邮件告警发送器（由 app/firewall/index.js 在初始化时调用）
 *
 * 第一参数是**收件人描述数组**而非单个地址：解析（用户/角色/权限/部门）
 * 由 app 层注入的实现负责，framework 只把配置原样传出，不反向依赖 app。
 *
 * @param {(targets: Array<{type:string, value?:string}>, subject: string, html: string) => Promise<void>} sender 发送函数
 * @returns {void}
 */
function registerEmailAlertSender(sender) {
  if (typeof sender !== 'function') {
    throw new TypeError('registerEmailAlertSender 需要传入函数');
  }
  emailAlertSender = sender;
}

/** 默认告警配置（可被 `defense.alert` 覆盖） */
const DEFAULT_ALERT = {
  enabled: true,
  email: '',
  recipients: [],
  webhookUrl: '',
  allowPrivateWebhook: false,
  cooldownMs: 300_000
};

/** 默认自动封禁配置（可被 `defense.autoBlock` 覆盖） */
const DEFAULT_AUTO_BLOCK = {
  enabled: true,
  scanThreshold: 20,
  rateLimitThreshold: 100,
  blockDuration: 3600
};

/** 告警冷却记录：(ip|type) → 上次告警时间戳 */
const alertCooldown = new Map();
/** 冷却记录的最大条目数，超出时按插入顺序淘汰最旧的（防止无界增长） */
const ALERT_COOLDOWN_MAX = 5000;

/** Webhook 超时（毫秒）——不设超时会让一个不响应的地址挂住整个请求链 */
const WEBHOOK_TIMEOUT_MS = 5000;

/**
 * 读取自动响应配置（深层合并，不再把子对象平铺到根）
 *
 * @returns {{alert: object, autoBlock: object}} 归一化后的配置
 */
function readResponderConfig() {
  const defense = getConfig()?.defense || {};
  return {
    alert: { ...DEFAULT_ALERT, ...(defense.alert || {}) },
    autoBlock: { ...DEFAULT_AUTO_BLOCK, ...(defense.autoBlock || {}) }
  };
}

/**
 * 记录冷却时间戳（带容量上限，防止 Map 无界增长）
 *
 * @param {string} key 冷却键
 * @param {number} now 当前时间戳
 * @returns {void}
 */
function rememberCooldown(key, now) {
  // 🔴 key 已存在时不必淘汰：原实现无条件按 size 淘汰，即使这次只是给同一个
  //    (ip,type) 续期，也会无端删掉最早插入的无关 IP，让它的冷却提前失效。
  if (!alertCooldown.has(key) && alertCooldown.size >= ALERT_COOLDOWN_MAX) {
    // Map 保持插入顺序，删掉最早的若干个即可（无需精确 LRU）
    const excess = alertCooldown.size - ALERT_COOLDOWN_MAX + 1;
    let i = 0;
    for (const k of alertCooldown.keys()) {
      alertCooldown.delete(k);
      if (++i >= excess) break;
    }
  }
  alertCooldown.set(key, now);
}

/**
 * 测试专用：冷却表当前状态（前缀 __test__ 明示非公开 API）。
 * 用于压力测试断言 5000 上限与淘汰顺序，生产代码不应调用。
 *
 * @returns {{size: number, keys: string[]}}
 */
function __test__cooldownState() {
  return { size: alertCooldown.size, keys: [...alertCooldown.keys()] };
}

/**
 * 判断 IP 是否属于「不该被公网服务主动请求」的段（SSRF 目标）
 *
 * 重点挡住：环回、私网、链路本地（含云元数据 169.254.169.254）、
 * CGNAT、组播、IPv6 ULA/链路本地、IPv4-mapped IPv6。
 */
function isPrivateIp(address) {
  const version = isIP(address);
  if (version === 4) {
    const [a, b] = address.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
    if (a >= 224) return true; // 组播与保留段
    return false;
  }
  if (version === 6) {
    const lower = address.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    const head = parseInt(lower.split(':')[0] || '0', 16);
    if ((head & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((head & 0xffc0) === 0xfe80) return true; // fe80::/10 链路本地
    if (lower.startsWith('ff')) return true; // 组播
    return false;
  }
  return true; // 解析不出来一律按危险处理
}

/**
 * 校验 Webhook 目标，返回错误说明；返回 null 表示允许发送。
 *
 * 🔴 深度防御：Webhook URL 来自管理后台配置，若不校验，任何能改配置的人
 * 都能让服务器 POST 到 127.0.0.1 / 169.254.169.254 / 内网服务 —— 典型 SSRF。
 * 这里做两道：① 协议限定 http(s) 且禁止 URL 内嵌凭据；② 字面量 IP 与域名
 * 解析结果都不允许落在私网段。确需内网 Webhook 时由管理员显式打开
 * `alert.allowPrivateWebhook`（默认 false），把风险变成一次明确的配置决定。
 *
 * 局限：检查后到 fetch 之间的 DNS 重绑定无法在这里彻底根除（需要自定义
 * connector 锁定已解析 IP）；生产环境仍应以网络层出网白名单为最终边界。
 *
 * @param {string} rawUrl 配置里的 webhookUrl
 * @param {boolean} allowPrivate 是否显式允许私网目标
 * @returns {Promise<string|null>} 错误说明或 null
 */
async function validateWebhookUrl(rawUrl, allowPrivate) {
  let url;
  try {
    url = new URL(String(rawUrl || ''));
  } catch {
    return 'Webhook 地址不是合法 URL';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'Webhook 仅支持 http/https';
  if (url.username || url.password) return 'Webhook 地址不允许携带用户名/密码';

  // URL.hostname 对 IPv6 字面量带方括号（[::1]），先去掉再做 IP 判定
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    return !allowPrivate && isPrivateIp(host) ? 'Webhook 不允许指向内网/环回地址' : null;
  }
  if (allowPrivate) return null;

  let addresses;
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    return 'Webhook 域名解析失败';
  }
  if (!addresses.length) return 'Webhook 域名无解析结果';
  if (addresses.some(entry => isPrivateIp(entry.address))) {
    return 'Webhook 域名解析到内网/环回地址';
  }
  return null;
}

/**
 * HTML 转义：告警详情里的 IP / path / User-Agent 全部来自请求，
 * JSON.stringify 不转义 < > " '，直接拼进邮件 HTML 会形成注入面
 * （追踪像素、伪造链接钓鱼）。邮件客户端多禁 JS，但纵深防御仍须转义。
 *
 * @param {unknown} value 任意值（对象会先 String 化）
 * @returns {string} 可安全放进 HTML 文本节点的字符串
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 发送告警通知（邮件 / Webhook）
 *
 * 未配置 `email` 且未配置 `webhookUrl` 时是**纯空操作**，因此可以安全地在
 * 请求链路上「触发后不管」地调用。
 *
 * @param {string} ip 攻击者 IP
 * @param {string} type 攻击类型
 * @param {object} [details] 攻击详情
 * @returns {Promise<void>}
 */
async function sendAlert(ip, type, details) {
  const { alert } = readResponderConfig();
  if (!alert.enabled) return;

  const cooldownKey = `${ip}|${type}`;
  const lastAlert = alertCooldown.get(cooldownKey);
  const now = Date.now();
  if (lastAlert && now - lastAlert < alert.cooldownMs) return;
  rememberCooldown(cooldownKey, now);

  const message = `[安全告警] ${type} 攻击来自 ${ip}\n详情: ${JSON.stringify(details ?? {})}`;

  // 邮件告警（通道由 app 层注入；未注册时跳过）
  // 固定邮箱（兼容旧配置）与多源收件人合并后一次性交给注入的发送器；
  // 具体「谁有效」由 app 层解析（它能查 User/Role/SysDept），framework 不碰 DB。
  const targets = [
    ...(alert.email ? [{ type: 'email', value: alert.email }] : []),
    ...parseRecipientEntries(alert.recipients)
  ];
  if (emailAlertSender && targets.length) {
    try {
      // 🔴 先转义再换行：message 含攻击者可控的 path / User-Agent（经 JSON.stringify），
      //    直接拼 HTML 会注入追踪像素 / 伪造链接。转义后 \n 仍是字面换行，再转 <br> 安全。
      const html = `<p>${escapeHtml(message).replace(/\n/g, '<br>')}</p>`;
      await emailAlertSender(targets, `[安全告警] ${type} 攻击检测`, html);
    } catch (err) {
      log.warn(`[AutoResponder] 邮件告警失败: ${err.message}`);
    }
  }

  // Webhook 告警：先做 SSRF 校验，不合法就只记告警，绝不发出请求
  if (alert.webhookUrl) {
    const urlError = await validateWebhookUrl(alert.webhookUrl, alert.allowPrivateWebhook === true);
    if (urlError) {
      log.warn(`[AutoResponder] Webhook 告警被拒绝: ${urlError}（地址: ${alert.webhookUrl}）`);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
    try {
      await fetch(alert.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: type, ip, details, timestamp: new Date().toISOString() }),
        signal: controller.signal
      });
    } catch (err) {
      log.warn(`[AutoResponder] Webhook 告警失败: ${err.message}`);
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * 只做告警（供检测器封禁完成后调用；不会重复封禁）
 *
 * @param {string} ip 攻击者 IP
 * @param {string} type 攻击类型
 * @param {object} [details] 攻击详情
 * @returns {Promise<void>}
 */
async function notifyAttack(ip, type, details) {
  try {
    recordFirewallEvent({
      time: new Date().toISOString(),
      ip,
      method: 'ATTACK',
      url: type,
      statusCode: 0,
      blocked: true,
      details
    });
    log.warn(`[AutoResponder] 检测到攻击: ${type} from ${ip}`);
    await sendAlert(ip, type, details);
  } catch (err) {
    // 告警属于旁路能力，任何失败都不得影响主流程
    log.warn(`[AutoResponder] 告警处理失败: ${err.message}`);
  }
}

/**
 * 判断是否应该自动封禁
 *
 * @param {string} type 攻击类型
 * @param {object} autoBlock 自动封禁配置
 * @returns {boolean} 是否封禁
 */
function shouldAutoBlock(type, autoBlock) {
  if (!autoBlock?.enabled) return false;
  return ['scan', 'brute_force', 'bot_attack'].includes(type);
}

/**
 * 处理攻击事件（告警 + 自动封禁）
 *
 * @param {object} params 事件参数
 * @param {string} params.ip 攻击者 IP
 * @param {string} params.type 攻击类型
 * @param {object} [params.details] 攻击详情
 * @returns {Promise<void>}
 */
async function handleAttackEvent(params) {
  const { ip, type, details } = params || {};
  if (!ip || !type) return;

  const { autoBlock } = readResponderConfig();

  await notifyAttack(ip, type, details);

  if (!shouldAutoBlock(type, autoBlock)) return;

  try {
    // 元数据必须与封禁读取端一致：读的时候按 status / permanent / expiresAt 解释，
    // 写成 { reason, duration } 会让 expiresAt 缺失 → TTL 计算出 NaN → 临时封禁变永久封禁。
    const now = Date.now();
    await setBlock(ip, {
      status: 'BLOCKED',
      source: 'auto',
      permanent: false,
      createdAt: now,
      expiresAt: now + autoBlock.blockDuration * 1000,
      reason: `自动封禁: ${type}`
    });
    log.warn(`[AutoResponder] 已自动封禁 IP: ${ip}，时长 ${autoBlock.blockDuration}秒`);
  } catch (err) {
    log.error(`[AutoResponder] 自动封禁失败: ${err.message}`);
  }
}

export { handleAttackEvent, notifyAttack, sendAlert, registerEmailAlertSender, __test__cooldownState };

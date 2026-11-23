/**
 * 邮件追踪：打开像素 + 链接点击
 *
 * 追踪令牌用 HMAC 签名，不落库：payload 带 user/event/batch/时间（点击另带 url），
 * 端点验签后按 (user, event, batch, channel=email) 找到那条投递日志更新首开/首点时间。
 * 这样发送时不需要先写日志再回填正文（邮件正文一旦发出去就改不了）。
 *
 * 安全性：
 *   · 签名防伪造（猜 token 不能给别人记打开/点击）；
 *   · token 7 天过期，避免旧邮件长期回传；
 *   · 点击目标只允许 http(s)，不给 javascript:/data: 开放重定向机会。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import crypto from 'node:crypto';
import { isPrivateHostname, parseHttpUrl } from './url-safety.js';

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 追踪签名密钥
 *
 * 🔴 绝不能再给硬编码默认值：那样任何人都能照着源码伪造令牌，把匿名追踪端点
 * 变成开放重定向和统计污染入口。未配置时生成本进程随机密钥（重启后旧邮件链接
 * 失效，但至少不可伪造）；生产应显式配置 NOTICE_TRACK_SECRET 保证跨重启有效。
 */
let fallbackSecret = null;
function secret() {
  const configured = process.env.NOTICE_TRACK_SECRET || process.env.JWT_SECRET;
  if (configured) return configured;
  if (!fallbackSecret) fallbackSecret = crypto.randomBytes(32).toString('hex');
  return fallbackSecret;
}

/**
 * 点击跳板的目标限制
 *
 * 默认只放行公网 http(s)（邮件正文里可以挂任意外网链接），配置了
 * NOTICE_TRACK_ALLOWED_DOMAINS 后只放行这些域名；私网地址一律不跳。
 */
const ALLOWED_DOMAINS = new Set(
  String(process.env.NOTICE_TRACK_ALLOWED_DOMAINS || '')
    .split(',')
    .map(item => item.trim().toLowerCase())
    .filter(Boolean)
);

function isTrackedLinkUrl(raw) {
  const parsed = parseHttpUrl(raw);
  if (!parsed) return false;
  const host = parsed.hostname.toLowerCase();
  const allowed =
    ALLOWED_DOMAINS.size > 0 && [...ALLOWED_DOMAINS].some(domain => host === domain || host.endsWith(`.${domain}`));
  if (allowed) return true;
  if (isPrivateHostname(host)) return false;
  return ALLOWED_DOMAINS.size === 0;
}

function sign(data) {
  return crypto.createHmac('sha256', secret()).update(data).digest('base64url');
}

/**
 * 生成追踪令牌
 *
 * @param {{userId:number,eventCode:string,batchId:number|null,url?:string}} payload 追踪内容
 * @returns {string} `payload.signature`
 */
function createToken(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${data}.${sign(data)}`;
}

/**
 * 验证并解析令牌
 *
 * @param {string} token 令牌
 * @returns {object|null} 合法 payload；过期/篡改/格式错返回 null
 */
function parseToken(token) {
  const raw = String(token || '');
  const [data, signature] = raw.split('.');
  if (!data || !signature) return null;
  const expected = sign(data);
  if (signature.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!Number.isFinite(payload.ts) || Date.now() - payload.ts > TOKEN_TTL_MS) return null;
  if (!(Number(payload.u) > 0)) return null;
  return payload;
}

/** 追踪端点的基础路径（管理端与 API 同域） */
function trackBase(origin) {
  const base = String(origin || '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) return '';
  return `${base}/notice/v1/track`;
}

/**
 * 给邮件 HTML 注入追踪像素，并把正文里的外链换成点击追踪跳转
 *
 * 只对 http(s) origin 生效，避免本地/非法 origin 把用户引到奇怪的域名。
 *
 * @param {string} html 已渲染的邮件正文
 * @param {{userId:number,eventCode:string,batchId:number|null,origin:string}} context 投递上下文
 * @returns {string} 注入后的 HTML
 */
function injectTracking(html, context) {
  const base = trackBase(context.origin);
  if (!base || !context || !(Number(context.userId) > 0)) return html;

  const openToken = createToken({
    u: Number(context.userId),
    e: String(context.eventCode || ''),
    b: context.batchId ?? null,
    l: context.logId ?? null,
    ts: Date.now()
  });
  const pixel = `<img src="${base}/open?t=${encodeURIComponent(openToken)}" width="1" height="1" alt="" style="display:none" />`;

  let result = String(html || '');
  // 只替换 href 里的明文链接；已经是追踪链接或相对路径的保持原样
  result = result.replace(/href="(https?:\/\/[^"]+)"/g, (match, url) => {
    if (url.includes('/notice/v1/track/')) return match;
    if (!isTrackedLinkUrl(url)) return match;
    const clickToken = createToken({
      u: Number(context.userId),
      e: String(context.eventCode || ''),
      b: context.batchId ?? null,
      l: context.logId ?? null,
      ts: Date.now(),
      url
    });
    return `href="${base}/click?t=${encodeURIComponent(clickToken)}"`;
  });
  return `${result}${pixel}`;
}

/** 惰性取 DB 模型 */
async function getModel(name) {
  try {
    const { getModel: resolve } = await import('../../../framework/persistence/db/index.js');
    return resolve(name) || null;
  } catch {
    return null;
  }
}

/** 找到这次投递对应的邮件日志：优先按令牌里的日志主键，老邮件才回落按批次反查 */
async function findEmailLog(payload) {
  const Log = await getModel('notice.NoticeDeliveryLog');
  if (!Log) return null;
  if (payload.l && typeof Log.findByPk === 'function') {
    const byId = await Log.findByPk(Number(payload.l));
    if (byId && String(byId.channel || '') === 'email') return byId;
  }
  return Log.findOne({
    where: {
      userId: Number(payload.u),
      eventCode: String(payload.e || ''),
      batchId: payload.b ? Number(payload.b) : null,
      channel: 'email'
    },
    order: [['id', 'DESC']]
  });
}

/** 记录首次打开（幂等：同一封邮件多次打开只记第一次） */
async function recordOpen(token) {
  const payload = parseToken(token);
  if (!payload) return null;
  const log = await findEmailLog(payload);
  if (!log || log.openedAt) return log;
  await log.update({ openedAt: new Date() });
  return log;
}

/** 记录点击并落一条审计；返回目标 URL（验签和不安全 URL 都拒绝跳转） */
async function recordClick(token) {
  const payload = parseToken(token);
  if (!payload) return null;
  const url = String(payload.url || '');
  if (!isTrackedLinkUrl(url)) return null;

  const log = await findEmailLog(payload);
  if (log && !log.clickedAt) await log.update({ clickedAt: new Date() });

  const Click = await getModel('notice.NoticeLinkClick');
  if (Click) {
    await Click.create({
      logId: log ? Number(log.id) : payload.l ? Number(payload.l) : null,
      userId: Number(payload.u),
      eventCode: String(payload.e || ''),
      batchId: payload.b ? Number(payload.b) : null,
      url,
      clickedAt: new Date()
    }).catch(() => {});
  }
  return url;
}

export { createToken, parseToken, injectTracking, recordOpen, recordClick };

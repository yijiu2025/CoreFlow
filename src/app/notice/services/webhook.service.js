/**
 * 通用 Webhook 渠道
 *
 * 契约：POST 一个 JSON `{eventCode,title,body,images,timestamp}`。配置 token 时
 * 同时加 `Authorization: Bearer <token>` 与 `X-Notice-Signature: sha256=<hex>`
 * （HMAC-SHA256，密钥就是 token，签名对象是**原始 JSON 字符串**，便于接收方验签）。
 *
 * 安全：只允许公网 http(s)，拒绝私网 / 回环 / 链路本地 / 十进制 IP —— 通知配置是
 * 管理员填的，但回调地址会被服务端主动请求，放行内网等于给 SSRF 开后门。
 * 本地联调可设 `NOTICE_WEBHOOK_ALLOW_PRIVATE=1` 放开。
 *
 * 本模块**不向调用方抛异常**：超时、DNS 失败、非 2xx 都返回 `{ok:false,error}`，
 * 由投递层写 failed 日志（通知是业务成功后的副作用，不能拖垮主流程）。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import Logger from '../../../framework/support/log/index.js';
import { isAllowedWebhookUrl } from './url-safety.js';

/** 默认 8 秒超时；测试可传 options.timeoutMs 缩短 */
const DEFAULT_TIMEOUT_MS = 8000;

/** 签名头名称（接收方按此验签） */
const SIGNATURE_HEADER = 'X-Notice-Signature';

/**
 * 组装回调 JSON（字段固定，不把配置里的 token/mentionAll 混进 body）
 *
 * @param {object} payload 消息内容
 * @returns {object} 回调体
 */
function buildWebhookPayload({
  eventCode = '',
  title = '',
  body = '',
  images = [],
  timestamp = new Date().toISOString()
} = {}) {
  return {
    eventCode: String(eventCode || ''),
    title: String(title || ''),
    body: String(body || ''),
    images: Array.isArray(images) ? images : [],
    timestamp: String(timestamp)
  };
}

/**
 * 组装请求头
 *
 * @param {string} json 原始 JSON 字符串（签名对象）
 * @param {object} config webhook 配置
 * @returns {object} 请求头
 */
function buildHeaders(json, config = {}) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'User-Agent': 'nodeServers-notice-webhook/1.0'
  };
  const token = String(config.token || '');
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers[SIGNATURE_HEADER] = `sha256=${crypto.createHmac('sha256', token).update(json).digest('hex')}`;
  }
  if (config.mentionAll) headers['X-Notice-Mention-All'] = 'true';
  return headers;
}

/**
 * 真正发出 HTTP POST
 *
 * @param {string} url 已通过安全校验的地址
 * @param {string} json 请求体
 * @param {object} headers 请求头
 * @param {number} timeoutMs 超时毫秒
 * @returns {Promise<{ok:boolean,error?:string}>}
 */
function postJson(url, json, headers, timeoutMs) {
  return new Promise(resolve => {
    let target;
    try {
      target = new URL(url);
    } catch {
      resolve({ ok: false, error: 'Webhook 地址不合法' });
      return;
    }

    const transport = target.protocol === 'https:' ? https : http;
    const req = transport.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || undefined,
        method: 'POST',
        path: `${target.pathname}${target.search}`,
        headers
      },
      res => {
        const status = res.statusCode || 0;
        // 不关心响应体，但必须消费它，否则 keep-alive 连接会一直挂着
        res.resume();
        if (status >= 200 && status < 300) resolve({ ok: true });
        else resolve({ ok: false, error: `Webhook 返回 HTTP ${status}` });
      }
    );

    let settled = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    req.setTimeout(timeoutMs, () => req.destroy(new Error(`Webhook 请求超时（${timeoutMs}ms）`)));
    req.on('error', err => finish({ ok: false, error: err?.message || 'Webhook 请求失败' }));
    req.on('close', () => {
      if (!settled) finish({ ok: false, error: 'Webhook 连接提前关闭' });
    });
    req.end(json);
  });
}

/**
 * 发送一条 Webhook 回调（失败不外抛）
 *
 * @param {object} config 渠道配置 {url, token, mentionAll}
 * @param {object} payload 消息内容
 * @param {{timeoutMs?: number, allowPrivate?: boolean}} [options] 测试/联调选项
 * @returns {Promise<{ok:boolean,error?:string}>}
 */
async function sendWebhook(config = {}, payload = {}, options = {}) {
  const url = String(config?.url || '').trim();
  if (!url) return { ok: false, error: 'Webhook 地址未配置' };

  const allowPrivate =
    options.allowPrivate !== undefined
      ? Boolean(options.allowPrivate)
      : process.env.NOTICE_WEBHOOK_ALLOW_PRIVATE === '1';
  if (!isAllowedWebhookUrl(url, { allowPrivate })) {
    return { ok: false, error: 'Webhook 地址必须是公网 http(s) 地址（私网/回环地址已拒绝）' };
  }

  const message = buildWebhookPayload(payload);
  const json = JSON.stringify(message);
  const timeoutMs = Math.max(1, Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS);

  try {
    const result = await postJson(url, json, buildHeaders(json, config), timeoutMs);
    if (!result.ok) Logger.warn(`[Notice:Webhook] ${url} -> ${result.error}`);
    return result;
  } catch (err) {
    const error = err?.message || 'Webhook 请求异常';
    Logger.warn(`[Notice:Webhook] ${url} -> ${error}`);
    return { ok: false, error };
  }
}

export { DEFAULT_TIMEOUT_MS, SIGNATURE_HEADER, buildWebhookPayload, buildHeaders, postJson, sendWebhook };
export default sendWebhook;

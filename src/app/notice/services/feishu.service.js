/**
 * 飞书群机器人（个人绑定）渠道
 *
 * 飞书自定义机器人只认一种消息体：`{"msg_type":"text","content":{"text":"标题\n正文"}}`。
 * 全局不发：地址来自用户在通知偏好里填的个人绑定，没有绑定时投递层会明确报错。
 *
 * 安全与失败语义与通用 Webhook 一致：复用 url-safety 的地址判据与 postJson 的超时实现，
 * 8 秒超时、非 2xx / DNS / 网络异常一律返回 `{ok:false,error}`，绝不向调用方抛。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { DEFAULT_TIMEOUT_MS, postJson } from './webhook.service.js';
import { isAllowedWebhookUrl } from './url-safety.js';

/** 请求头：飞书机器人只要求 JSON，不需要签名；不带 token 之类的凭据 */
function buildFeishuHeaders(json) {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'User-Agent': 'nodeServers-notice-feishu/1.0'
  };
}

/**
 * 组装飞书文本消息体
 *
 * 正文来自投递层的 stripHtml 纯文本，飞书按 text 直接展示；标题与正文之间换行分隔。
 *
 * @param {object} payload 消息内容
 * @returns {object} 飞书 msg_type=text 请求体
 */
function buildFeishuPayload({ title = '', body = '' } = {}) {
  return {
    msg_type: 'text',
    content: { text: `${String(title || '')}\n${String(body || '')}` }
  };
}

/**
 * 发送一条飞书机器人消息（失败不外抛）
 *
 * @param {object} config {url: 个人绑定的机器人地址}
 * @param {object} payload {title, body}
 * @param {{timeoutMs?: number, allowPrivate?: boolean}} [options] 测试/联调选项
 * @returns {Promise<{ok:boolean,error?:string}>}
 */
async function sendFeishu(config = {}, payload = {}, options = {}) {
  const url = String(config?.url || '').trim();
  if (!url) return { ok: false, error: '飞书机器人地址未配置' };

  const allowPrivate =
    options.allowPrivate !== undefined
      ? Boolean(options.allowPrivate)
      : process.env.NOTICE_WEBHOOK_ALLOW_PRIVATE === '1';
  if (!isAllowedWebhookUrl(url, { allowPrivate })) {
    return { ok: false, error: '飞书机器人地址必须是公网 http(s) 地址（私网/回环地址已拒绝）' };
  }

  const json = JSON.stringify(buildFeishuPayload(payload));
  const timeoutMs = Math.max(1, Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS);
  try {
    return await postJson(url, json, buildFeishuHeaders(json), timeoutMs);
  } catch (err) {
    return { ok: false, error: err?.message || '飞书请求异常' };
  }
}

export { DEFAULT_TIMEOUT_MS, buildFeishuPayload, buildFeishuHeaders, sendFeishu };
export default sendFeishu;

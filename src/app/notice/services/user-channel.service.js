/**
 * 个人渠道绑定服务
 *
 * 用户在「通知偏好」里给自己的飞书群 / Webhook 填一个地址，之后手动事件的自动投递
 * 就换用这个地址（不再叠加默认邮件/站内）。明文只在本模块出现：写库前 encryptSecret，
 * 出接口 maskSecret，投递时由 delivery.service 按需解密。
 *
 * 渠道白名单从 constants.js 的 `personalBinding:true` 推导，不在此处另写一份。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import userChannelDao from '../dao/user-channel.dao.js';
import { NOTICE_CHANNEL_IDS, getChannel, isChannelPersonalBinding } from '../constants.js';
import { encryptSecret, decryptSecret, maskSecret } from '../../../framework/security/crypto/symmetric.js';
import { isAllowedWebhookUrl } from './url-safety.js';
import { sendFeishu } from './feishu.service.js';
import { sendWebhook } from './webhook.service.js';

/** 允许个人绑定的渠道 id（常量派生，新增渠道只改 constants.js） */
function bindableChannels() {
  return NOTICE_CHANNEL_IDS.filter(id => isChannelPersonalBinding(id));
}

/**
 * 校验渠道 + 地址
 *
 * @param {string} channel 渠道 id
 * @param {unknown} target 用户填的地址
 * @returns {string} 规范化后的地址
 * @throws {Error} 渠道不支持绑定 / 地址非法
 */
function validateTarget(channel, target) {
  const id = String(channel || '');
  if (!isChannelPersonalBinding(id)) {
    throw new Error(`渠道 ${id || '(空)'} 不支持个人绑定（可选：${bindableChannels().join('、')}）`);
  }
  const url = String(target || '').trim();
  if (!url) throw new Error('target 不能为空');
  const allowPrivate = process.env.NOTICE_WEBHOOK_ALLOW_PRIVATE === '1';
  if (!isAllowedWebhookUrl(url, { allowPrivate })) {
    throw new Error('target 必须是合法的公网 http(s) 地址（本地联调可设置 NOTICE_WEBHOOK_ALLOW_PRIVATE=1）');
  }
  return url;
}

/**
 * 模型行 → 接口行（永远只回掩码，不回明文和密文）
 *
 * @param {object} row 模型实例或 plain object
 * @returns {{id:number, channel:string, label:string, enabled:boolean, targetMasked:string, configured:boolean}}
 */
function serializeBinding(row) {
  const plain = row && typeof row.get === 'function' ? row.get({ plain: true }) : row || {};
  return {
    id: Number(plain.id),
    channel: String(plain.channel || ''),
    label: String(plain.label || ''),
    enabled: plain.enabled !== false,
    targetMasked: maskSecret(decryptSecret(plain.target)),
    configured: true
  };
}

/**
 * 我的绑定列表
 *
 * @param {number} userId 会话用户主键
 * @returns {Promise<{rows: Array}>}
 */
async function listBindings(userId) {
  const rows = await userChannelDao.listByUser(userId);
  return { rows: rows.map(serializeBinding) };
}

/**
 * 保存/更新我的绑定
 *
 * @param {number} userId 会话用户主键
 * @param {object} payload {channel, label, target}
 * @returns {Promise<object>} 接口行
 */
async function saveBinding(userId, { channel, label, target } = {}) {
  const url = validateTarget(channel, target);
  const name = String(label || '').trim();
  if (name.length > 64) throw new Error('label 最多 64 个字符');
  const row = await userChannelDao.upsertBinding({
    userId: Number(userId),
    channel: String(channel),
    label: name || getChannel(channel)?.label || String(channel),
    target: encryptSecret(url),
    enabled: true
  });
  return serializeBinding(row);
}

/**
 * 启用/停用我的绑定
 *
 * @param {number} userId 会话用户主键
 * @param {string} channel 渠道 id
 * @param {boolean} enabled 是否启用
 * @returns {Promise<object>} 接口行
 */
async function setEnabled(userId, channel, enabled) {
  const id = String(channel || '');
  if (!bindableChannels().includes(id)) throw new Error(`该渠道不支持个人绑定: ${id || '(空)'}`);
  if (typeof enabled !== 'boolean') throw new Error('enabled 必须是布尔值');
  const row = await userChannelDao.setEnabled(userId, id, enabled);
  if (!row) throw new Error('尚未绑定该渠道');
  return serializeBinding(row);
}

/**
 * 删除我的绑定（猜别人的 channel 也删不到：DAO 条件带 userId）
 *
 * @param {number} userId 会话用户主键
 * @param {string} channel 渠道 id
 * @returns {Promise<number>} 实际删除条数
 */
async function deleteBinding(userId, channel) {
  return userChannelDao.removeByUserAndChannel(userId, String(channel || ''));
}

/**
 * 给自己的绑定发一条测试消息（复用真实 sender，成功/失败都明确返回）
 *
 * @param {number} userId 会话用户主键
 * @param {string} channel 渠道 id
 * @returns {Promise<{ok:boolean, error?:string}>}
 */
async function sendTestMessage(userId, channel) {
  const id = String(channel || '');
  if (!isChannelPersonalBinding(id)) throw new Error(`渠道 ${id || '(空)'} 不支持个人绑定`);
  const row = await userChannelDao.findByUserAndChannel(userId, id);
  if (!row) throw new Error('尚未绑定个人机器人，请先保存绑定');
  const plain = row && typeof row.get === 'function' ? row.get({ plain: true }) : row;
  if (plain.enabled === false) throw new Error('个人机器人已停用，请先启用');

  const url = decryptSecret(plain.target);
  const title = '通知渠道测试';
  const body = `你的「${plain.label || getChannel(id)?.label || id}」已绑定成功，这是一条测试消息。`;
  const result =
    id === 'feishu'
      ? await sendFeishu({ url }, { title, body })
      : await sendWebhook({ url }, { eventCode: 'test', title, body, images: [], timestamp: new Date().toISOString() });
  if (!result.ok) throw new Error(result.error || '测试消息发送失败');
  return { ok: true };
}

export {
  bindableChannels,
  validateTarget,
  serializeBinding,
  listBindings,
  saveBinding,
  setEnabled,
  deleteBinding,
  sendTestMessage
};

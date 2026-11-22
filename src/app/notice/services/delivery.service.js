/**
 * 通知投递服务
 *
 * 一条铁律：**本服务不向调用方抛异常**。通知是"业务成功之后的副作用"，
 * 发信失败不能把注册/停用等主流程拖垮；所有失败只落 `notice_delivery_logs`，
 * 由管理页的「发送记录」回答"为什么没收到"。
 *
 * 决策顺序（与个人偏好页的展示口径完全一致）：
 *   个人偏好 → 全局订阅 → 事件常量 defaultChannels
 * 行不存在表示"跟随上一层"，不是关闭 —— 这与 `preference.service` 共用
 * `resolveEnabledChannels`，避免两处各写一份回落逻辑。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import Logger from '../../../framework/support/log/index.js';
import emailService from '../../../framework/support/notice/services/email.js';
import noticeCenterDao from '../dao/notice-center.dao.js';
import { getEvent, isChannelImplemented, isForcePopupEvent } from '../constants.js';
import { isQuietNow, resolveEnabledChannels } from './preference.service.js';
import { escapeHtml, findForEvent, renderHtml, renderTemplate } from './template.service.js';

/** 单次请求最多处理的接收人数量：再大应拆批，避免长时间占住连接与 SMTP 队列 */
const MAX_RECIPIENTS = 200;

/**
 * 生成投递计划（纯函数）
 *
 * 只决定"给谁、走哪个渠道、要不要跳过"，不做渲染与发送 —— 这样偏好回落的
 * 判据可以被单测直接钉住，不需要数据库或 SMTP。
 *
 * @param {object} options 输入
 * @param {object} options.event 事件定义
 * @param {number[]} [options.userIds] 接收人数字主键
 * @param {Array<{userId:number,channel:string,enabled:boolean,quietFrom:string|null,quietTo:string|null}>} [options.preferences] 偏好行
 * @param {Array<{channel:string,enabled:boolean}>} [options.subscriptions] 全局订阅行
 * @param {string} [options.overrideChannel] 手选模板指定的渠道：强制只发该渠道，
 *        绕过订阅/用户开关（管理员明确选了"发哪一封"，不该再被开关吃掉）；
 *        免打扰仍按该渠道的偏好行判定。
 * @param {Date} [options.now] 当前时间（测试注入）
 * @returns {Array<{userId:number, channel:string, implemented:boolean, quiet:boolean}>}
 */
function buildDeliveries({
  event,
  userIds = [],
  preferences = [],
  subscriptions = [],
  overrideChannel = null,
  now = new Date()
}) {
  const preferencesByUser = new Map();
  for (const row of preferences) {
    const bucket = preferencesByUser.get(row.userId) || [];
    bucket.push(row);
    preferencesByUser.set(row.userId, bucket);
  }

  /*
   * 送达等级（tier）旁路：
   *   critical（必达）/ popup（强制弹窗）—— 不看用户偏好、不看免打扰时段，
   *   渠道就用事件定义里的 defaultChannels（必达事件的默认渠道一定含站内）。
   *   normal 走原有链路：用户偏好 > 全局订阅 > 事件默认渠道，且免打扰跳过。
   */
  const bypassPreferences = (event.tier || 'normal') !== 'normal';

  const deliveries = [];
  for (const userId of userIds) {
    const rows = preferencesByUser.get(userId) || [];
    const channels = overrideChannel
      ? [overrideChannel]
      : bypassPreferences
        ? event.defaultChannels || []
        : resolveEnabledChannels(event, rows, subscriptions);
    for (const channel of channels) {
      const preference = rows.find(row => row.channel === channel);
      deliveries.push({
        userId,
        channel,
        implemented: isChannelImplemented(channel),
        quiet: !bypassPreferences && Boolean(preference && isQuietNow(preference.quietFrom, preference.quietTo, now))
      });
    }
  }
  return deliveries;
}

/**
 * 通过指定渠道发送一条消息
 *
 * 未接入的渠道返回 `通道未接入` 而不是静默成功：调用方（send）据此写 failed 日志，
 * 管理页能看出"配置了但平台还没接"，而不是以为已经发出去了。
 *
 * @param {string} channel 渠道 id
 * @param {object} message 消息
 * @param {string} message.target 收件地址
 * @param {string} message.subject 标题
 * @param {string} message.body HTML 正文
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
async function sendViaChannel(channel, { target, subject, body }) {
  if (!isChannelImplemented(channel)) return { ok: false, error: '通道未接入' };

  try {
    if (channel === 'email') {
      const ok = await emailService.send(target, subject, body);
      return ok ? { ok: true } : { ok: false, error: '邮件发送失败，请检查 SMTP 配置与网络' };
    }
    return { ok: false, error: '通道未接入' };
  } catch (err) {
    return { ok: false, error: err?.message || '发送异常' };
  }
}

/**
 * 站内信渠道 id
 *
 * 它与其它渠道的最大区别：**不需要收件地址**。邮件没邮箱就是发不出去，
 * 而站内信只依赖"这个用户还在"，所以下面 `!target` 的拦截要为它让路。
 */
const IN_APP_CHANNEL = 'inapp';

/**
 * 把 HTML 正文剥成纯文本
 *
 * 站内信要在页面上直接展示，存 HTML 就只能 `v-html` —— 这等于把"模板由管理员维护"
 * 当成 XSS 的免死金牌。剥成文本后前端用插值渲染，模板写什么都进不了标签位置。
 *
 * 块级标签换行、`<br>` 换行、常见实体还原：这三条是"读起来像原文"的最低要求，
 * 少了任何一条，正文会挤成一整段。
 *
 * @param {string} html 渲染后的 HTML
 * @returns {string} 纯文本
 */
function stripHtml(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 写一条站内消息
 *
 * 失败不抛：一次站内信写不进去（表未迁移等）不该让整批投递中断，
 * 调用方据 `ok` 记 failed 日志即可。
 *
 * @param {object} entry 消息字段
 * @param {number} entry.userId 收件人
 * @param {string} entry.eventCode 事件 code
 * @param {string} entry.subject 标题
 * @param {string} entry.body HTML 正文
 * @returns {Promise<{ok: boolean, error?: string}>} 写入结果
 */
async function writeInAppMessage({ userId, eventCode, subject, body, forcePopup = false }) {
  try {
    await noticeCenterDao.createMessage({
      userId,
      eventCode,
      title: subject || '通知',
      body: stripHtml(body),
      forcePopup
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || '站内消息写入失败' };
  }
}

/**
 * 写投递日志（失败不外抛）
 *
 * 日志写入失败只记应用日志：它不能反过来让一次已经成功的发送变成失败。
 *
 * @param {object} entry 日志字段
 * @returns {Promise<void>}
 */
async function writeLog(entry) {
  try {
    await noticeCenterDao.createDeliveryLog({
      userId: entry.userId ?? null,
      target: entry.target ? String(entry.target).slice(0, 200) : null,
      status: entry.status,
      error: entry.error ? String(entry.error).slice(0, 500) : null,
      eventCode: entry.eventCode,
      channel: entry.channel
    });
  } catch (err) {
    Logger.error(`[Notice:Delivery] 投递日志写入失败: ${err.message}`);
  }
}

/**
 * 生成兜底正文
 *
 * 没有模板时仍然发送：管理员还没配模板是很正常的状态，静默失败会让"通知中心"
 * 看起来完全没上线。兜底正文只放事件说明与 payload 的 JSON（已转义）。
 *
 * @param {object} event 事件定义
 * @param {object} payload 变量
 * @returns {{subject: string, body: string}}
 */
function fallbackMessage(event, payload) {
  const data = payload && Object.keys(payload).length > 0 ? JSON.stringify(payload, null, 2) : '';
  return {
    subject: `[${event.label}]`,
    body: `<p>${escapeHtml(event.description || event.label)}</p>${
      data ? `<pre style="white-space:pre-wrap;">${escapeHtml(data)}</pre>` : ''
    }`
  };
}

/**
 * 批量投递
 *
 * @param {object} request 投递请求
 * @param {string} request.eventCode 事件 code
 * @param {number[]} [request.userIds] 接收人数字主键
 * @param {object} [request.payload] 模板变量
 * @param {number|null} [request.templateId] 手选模板：只发该模板的渠道、用它渲染；
 *        不传则按事件码匹配每个渠道的模板（自动模式）。手选不要求模板编码等于事件码。
 * @param {boolean} [request.forcePopup] 强制弹窗（仅白名单事件 + 站内消息有效）
 * @returns {Promise<{eventCode: string, total: number, sent: number, failed: number, skipped: number, error?: string}>}
 */
async function send({
  eventCode,
  userIds = [],
  payload = {},
  forcePopup = false,
  allUsers = false,
  templateId = null
} = {}) {
  const summary = { eventCode, total: 0, sent: 0, failed: 0, skipped: 0 };

  // 🔴 投递层再校验一次白名单：send 接口校验是给调用方看的错误信息，
  //    这里是防止未来有人新开调用路径时绕过（双层，同一份清单）。
  const popup = forcePopup === true && isForcePopupEvent(eventCode);

  const event = getEvent(eventCode);
  if (!event) {
    Logger.warn(`[Notice:Delivery] 忽略未知事件: ${eventCode}`);
    return { ...summary, error: `未知事件: ${eventCode}` };
  }

  /*
   * 接收人两种来源：显式 userIds（上限 200）/ allUsers（全员广播）。
   * 「全员」= 全部状态正常的用户，不受 200 上限约束 —— 批量语义就该成批。
   */
  let recipients = [
    ...new Set((Array.isArray(userIds) ? userIds : []).map(Number).filter(id => Number.isInteger(id) && id > 0))
  ].slice(0, MAX_RECIPIENTS);
  if (allUsers) recipients = await noticeCenterDao.listAllActiveUserIds();
  if (recipients.length === 0) return { ...summary, error: allUsers ? '没有状态正常的用户' : 'userIds 为空' };

  /*
   * 指定模板（可选）：管理员在发送页选定某一封模板时，"发哪一封"由人决定，
   * 只投该模板的渠道并用它渲染。编码约定（code = eventCode 或 eventCode.渠道）
   * 只服务于**自动匹配**；手选时不再校验编码，否则把模板命名成 test / user.create
   * 就会在发送页永远选不到（命名不是用户的错，界面也没拦过）。
   * 仍然校验存在与启用：停用的模板不能被手选发出去。
   */
  let overrideTemplate = null;
  let overrideChannel = null;
  if (templateId !== undefined && templateId !== null) {
    const row = await noticeCenterDao.findTemplate(Number(templateId));
    if (!row) return { ...summary, error: `模板不存在: ${templateId}` };
    const plain = row.get ? row.get({ plain: true }) : row;
    if (!plain.enabled) return { ...summary, error: `模板「${plain.name}」已停用，请先启用或换一封` };
    overrideTemplate = plain;
    overrideChannel = plain.channel;
    // 强弹只写在站内消息上：手选了邮件等非站内模板时，弹窗会一封都写不出去。
    // 明确报错让人换模板，不能静默让管理员以为弹了。
    if (popup && overrideChannel !== IN_APP_CHANNEL) {
      return { ...summary, error: `强制弹窗只支持站内模板；模板「${plain.name}」是${plain.channel}渠道` };
    }
  }

  try {
    // 用户联系方式与全局订阅各查一次；个人偏好按人查（一次性把所有用户的偏好拉回来
    // 需要 "user_id IN (...)" 的专用查询，而这里的批次上限只有 200，逐人查更直观）
    const [users, subscriptionRows] = await Promise.all([
      noticeCenterDao.findUserContacts(recipients),
      noticeCenterDao.listSubscriptions(eventCode)
    ]);

    const userMap = new Map(users.map(user => [Number(user.id), user]));
    const subscriptionPlain = subscriptionRows.map(row => row.get({ plain: true }));
    const templateCache = new Map();

    const bypassPreferences = (event.tier || 'normal') !== 'normal';
    for (const userId of recipients) {
      // 必达 / 强制弹窗事件绕过偏好，逐人查偏好是白费的 N 次查询 —— 直接空表
      const preferences = bypassPreferences
        ? []
        : (await noticeCenterDao.listPreferences(userId, eventCode)).map(row => row.get({ plain: true }));
      const deliveries = buildDeliveries({
        event,
        userIds: [userId],
        preferences,
        subscriptions: subscriptionPlain,
        overrideChannel
      });
      const user = userMap.get(userId);
      const target = user?.email || '';

      for (const delivery of deliveries) {
        summary.total += 1;

        if (delivery.quiet) {
          summary.skipped += 1;
          continue;
        }

        if (!delivery.implemented) {
          summary.failed += 1;
          await writeLog({
            eventCode,
            channel: delivery.channel,
            userId,
            target,
            status: 'failed',
            error: '通道未接入'
          });
          continue;
        }

        if (!user) {
          summary.failed += 1;
          await writeLog({
            eventCode,
            channel: delivery.channel,
            userId,
            target,
            status: 'failed',
            error: '接收人不存在或已注销'
          });
          continue;
        }

        // 站内信唯一的投递条件是"收件人还在"，不查邮箱
        if (!target && delivery.channel !== IN_APP_CHANNEL) {
          summary.failed += 1;
          await writeLog({
            eventCode,
            channel: delivery.channel,
            userId,
            target,
            status: 'failed',
            error: '接收人没有可用的收件地址'
          });
          continue;
        }

        let message;
        try {
          if (overrideTemplate) {
            // 指定模板：缓存一份，渲染路径与自动匹配完全一致
            if (!templateCache.has('override')) templateCache.set('override', overrideTemplate);
          } else if (!templateCache.has(delivery.channel)) {
            templateCache.set(delivery.channel, await findForEvent(eventCode, delivery.channel));
          }
          const template = overrideTemplate ? templateCache.get('override') : templateCache.get(delivery.channel);
          message = template
            ? {
                subject: renderTemplate(template.subject || '', payload) || `[${event.label}]`,
                body: renderHtml(template.body, payload)
              }
            : fallbackMessage(event, payload);
        } catch (err) {
          summary.failed += 1;
          await writeLog({
            eventCode,
            channel: delivery.channel,
            userId,
            target,
            status: 'failed',
            error: err.message
          });
          continue;
        }

        const result =
          delivery.channel === IN_APP_CHANNEL
            ? await writeInAppMessage({
                userId,
                eventCode,
                subject: message.subject,
                body: message.body,
                forcePopup: popup
              })
            : await sendViaChannel(delivery.channel, { target, ...message });
        if (result.ok) {
          summary.sent += 1;
          await writeLog({ eventCode, channel: delivery.channel, userId, target, status: 'sent' });
        } else {
          summary.failed += 1;
          await writeLog({
            eventCode,
            channel: delivery.channel,
            userId,
            target,
            status: 'failed',
            error: result.error
          });
        }
      }
    }
  } catch (err) {
    // 兜底：DAO / 模型未迁移等异常也不能打断调用方
    Logger.error(`[Notice:Delivery] 投递流程异常 (${eventCode}): ${err.message}`);
    summary.error = err.message;
  }

  return summary;
}

export { MAX_RECIPIENTS, buildDeliveries, sendViaChannel, fallbackMessage, send };

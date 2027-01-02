/**
 * 通知投递服务
 *
 * 一条铁律：**本服务不向调用方抛异常**。通知是"业务成功之后的副作用"，
 * 发信失败不能把注册/停用等主流程拖垮；所有失败只落 `notice_delivery_logs`，
 * 由管理页的「发送记录」回答"为什么没收到"。
 *
 * 决策顺序：管理员显式渠道 > 手选模板 > 锁定事件的管理员路由/默认渠道 > 个人绑定渠道 >
 * 个人偏好 > 全局订阅 > 事件常量 defaultChannels；什么都没配置只剩站内。
 * 行不存在表示"跟随上一层"，不是关闭 —— 普通事件的回落与 `preference.service` 共用
 * `resolveEnabledChannels`，避免两处各写一份逻辑。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import Logger from '../../../framework/support/log/index.js';
import emailService from '../../../framework/support/notice/services/email.js';
import noticeCenterDao from '../dao/notice-center.dao.js';
import {
  getChannel,
  getEvent,
  isChannelImplemented,
  isEventLocked,
  isForcePopupEvent,
  NOTICE_CHANNEL_IDS
} from '../constants.js';
import { isQuietNow, resolveEnabledChannels } from './preference.service.js';
import { ensureLoaded } from './event-registry.service.js';
import { filterRecipients as filterByRateLimit } from './rate-limit.service.js';
import { injectTracking } from './tracking.service.js';
import {
  escapeHtml,
  findForEvent,
  renderHtml,
  renderMarkdown,
  renderMarkdownBody,
  renderTemplate
} from './template.service.js';
import { isSafeCardActionUrl } from './url-safety.js';
import { sanitizeNoticeHtml } from '../utils/html-sanitize.js';
import { resolveVariablesForUser } from './variable-resolver.service.js';
import { sendWebhook } from './webhook.service.js';
import { sendFeishu } from './feishu.service.js';
import { decryptSecret, maskSecret } from '../../../framework/security/crypto/symmetric.js';

/** 单次请求最多处理的接收人数量：再大应拆批，避免长时间占住连接与 SMTP 队列 */
const MAX_RECIPIENTS = 200;

/** 一张卡片最多几个按钮：再多会把正文挤出屏幕 */
const MAX_CARD_ACTIONS = 8;

/**
 * 卡片按钮白名单化
 *
 * 按钮会原样落到站内消息里被前端渲染，所以不能把调用方给的对象直接存库：
 * 链接必须是 http(s) 绝对地址或本站单 / 开头的相对路径（后者让同源导航自动带 cookie），
 * 拒绝 javascript:、// 协议相对等；动作名只留安全字符，文案也截长。
 * 没有文案或既没动作又没链接的项直接丢掉。
 *
 * @param {unknown} list 调用方传入的按钮数组
 * @returns {Array<{label: string, action?: string, url?: string}>} 可安全渲染的按钮
 */
function normalizeCardActions(list) {
  if (!Array.isArray(list)) return [];
  const result = [];
  for (const item of list.slice(0, MAX_CARD_ACTIONS)) {
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label ?? '')
      .trim()
      .slice(0, 24);
    const rawAction = String(item.action ?? '').trim();
    const rawUrl = String(item.url ?? '').trim();
    const action = /^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/.test(rawAction) ? rawAction : '';
    const url = isSafeCardActionUrl(rawUrl) ? rawUrl.slice(0, 500) : '';
    if (!label || (!action && !url)) continue;
    result.push({ label, ...(action ? { action } : {}), ...(url ? { url } : {}) });
  }
  return result;
}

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
 * @param {string[]} [options.allowedChannels] 管理员显式指定的渠道：与手选模板同口径，
 *       绕过订阅/用户开关（选了就是发了），但免打扰仍按该渠道偏好判定；
 *       空数组 = 不限制，走原有偏好回落链路。
 * @param {string|string[]} [options.overrideChannel] 手选模板的渠道（策略 A 下为数组）：
 *        仅当未显式指定 channels 时才收窄为模板渠道；显式给了渠道就以 channels 为准，
 *        手选模板只负责它自己那一路的渲染，其它渠道各自按事件码匹配模板
 *        （这样"邮件模板 + 站内渠道 + 强弹"才能落地）
 * @param {Array<{userId:number,channel:string,enabled?:boolean}>|Map} [options.personalBindings]
 *        一次查出的全部收件人个人绑定（已解密）；有启用中的绑定时替代默认渠道
 * @param {string|string[]} [options.personalFallback] 用户什么都没配置时的兜底渠道，默认站内
 * @param {Date} [options.now] 当前时间（测试注入）
 * @returns {Array<{userId:number, channel:string, implemented:boolean, quiet:boolean}>}
 */
function buildDeliveries({
  event,
  userIds = [],
  preferences = [],
  subscriptions = [],
  allowedChannels = [],
  overrideChannel = null,
  personalBindings = [],
  personalFallback = ['inapp'],
  requireInapp = false,
  now = new Date()
}) {
  // overrideChannel 兼容单值（存量测试/调用）与多渠道数组（策略 A：模板 channel 存数组）
  const overrideChannels = Array.isArray(overrideChannel) ? overrideChannel : overrideChannel ? [overrideChannel] : [];

  const preferencesByUser = new Map();
  for (const row of preferences) {
    const bucket = preferencesByUser.get(row.userId) || [];
    bucket.push(row);
    preferencesByUser.set(row.userId, bucket);
  }

  // 个人绑定按用户归组：只收启用中的，重复渠道去重；接受 Array 或 Map 两种形状
  const bindingsByUser = new Map();
  const addBinding = (userId, row) => {
    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid <= 0 || !row || row.enabled === false) return;
    const bucket = bindingsByUser.get(uid) || [];
    if (!bucket.some(item => item.channel === row.channel)) bucket.push(row);
    bindingsByUser.set(uid, bucket);
  };
  if (personalBindings instanceof Map) {
    for (const [uid, list] of personalBindings) {
      if (Array.isArray(list)) for (const row of list) addBinding(uid, row);
    }
  } else if (Array.isArray(personalBindings)) {
    for (const row of personalBindings) addBinding(row?.userId, row);
  }

  /** 什么都没配置时的最后兜底：只剩站内 */
  const fallbackChannels = Array.isArray(personalFallback)
    ? personalFallback
    : personalFallback
      ? [personalFallback]
      : ['inapp'];

  /*
   * 渠道路由优先级（从高到低）：
   *   1. 管理员显式 channels —— 仍发这些渠道；个人绑定只换目标，不改渠道集合（在 send 里处理）
   *   2. 手选模板的 overrideChannel —— 保持既有语义
   *   3. 锁定事件（userConfigurable:false）—— 个人不可关，但管理员可在路由表给它配任意渠道；
   *      传空偏好表，只认路由行与事件 defaultChannels（当前默认邮件+站内）
   *   4. 允许个人渠道且用户有启用中的绑定 —— 渠道 = 用户绑定的渠道，不叠加默认邮件/站内
   *   5. 用户既无偏好记录、也无绑定、也无全局订阅 —— 只剩站内
   *   6. 其余走原链路：用户偏好 > 全局订阅 > 事件默认渠道
   * 免打扰仍按渠道偏好判定，但 critical/popup 事件照旧跳过（tier 旁路）。
   */
  const locked = isEventLocked(event);
  const bypassPreferences = (event.tier || 'normal') !== 'normal';

  const deliveries = [];
  for (const userId of userIds) {
    const rows = preferencesByUser.get(userId) || [];
    const bindings = bindingsByUser.get(userId) || [];
    let channels;
    if (allowedChannels.length > 0) {
      channels = allowedChannels;
    } else if (overrideChannels.length > 0) {
      channels = overrideChannels;
    } else if (locked) {
      // userConfigurable=false 只锁用户侧（个人不能关、不能改渠道），不锁管理员：
      // 传空偏好表，确保个人开关/绑定不参与决策，只认管理员路由行与事件默认渠道。
      channels = resolveEnabledChannels(event, [], subscriptions);
    } else if (event.personalChannelsAllowed === true && bindings.length > 0) {
      // 顺序跟常量表，不让用户绑定顺序影响投递与日志排序
      channels = NOTICE_CHANNEL_IDS.filter(id => bindings.some(binding => binding.channel === id));
    } else if (rows.length === 0 && bindings.length === 0 && subscriptions.length === 0) {
      channels = fallbackChannels;
    } else {
      channels = resolveEnabledChannels(event, rows, subscriptions);
    }

    /*
     * 强制弹窗必须有站内载体：弹窗正文写在站内消息里，若最终渠道被个人绑定换成
     * 飞书/Webhook（不含 inapp），弹窗无处可弹但 summary 会误报成功。这里在渠道
     * 判定之后兜底补回 inapp；管理员显式选了非站内渠道的情况已在 send() 的
     * effectiveChannels 校验里明确报错，不走这条静默兜底。
     */
    if (requireInapp && !channels.includes(IN_APP_CHANNEL)) {
      channels = [IN_APP_CHANNEL, ...channels];
    }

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
 * @param {string} message.target 收件地址（webhook 用配置里的 url）
 * @param {string} message.subject 标题
 * @param {string} message.body HTML 正文
 * @param {string} [message.eventCode] 事件 code（webhook 回调体用）
 * @param {string[]} [message.images] 图片 URL（webhook 回调体用）
 * @param {object} [message.webhookConfig] webhook 全局配置
 * @param {{target:string, token?:string, label?:string}|null} [message.personalConfig]
 *        收件人的个人绑定（已解密）：feishu 必须有它才能发；webhook 用它覆盖全局 url/token
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
async function sendViaChannel(
  channel,
  { target, subject, body, eventCode = '', images = [], webhookConfig = null, personalConfig = null, tracking = null }
) {
  if (!isChannelImplemented(channel)) return { ok: false, error: '通道未接入' };

  try {
    if (channel === 'email') {
      // 追踪像素与点击跳转只注入邮件：站内/webhook/飞书都原文投递
      const outgoing = tracking ? injectTracking(body, tracking) : body;
      const ok = await emailService.send(target, subject, outgoing);
      return ok ? { ok: true } : { ok: false, error: '邮件发送失败，请检查 SMTP 配置与网络' };
    }
    if (channel === 'webhook') {
      /*
       * 个人绑定覆盖全局 url/token：用自己的地址时不继承全局 token ——
       * 否则管理员的签名密钥会被发给用户自填的地址，等于把凭据泄漏出去。
       * token 若需随个人地址使用，应写在绑定地址的查询参数里。
       */
      const config = personalConfig?.target
        ? { url: personalConfig.target, ...(personalConfig.token ? { token: personalConfig.token } : {}) }
        : webhookConfig || {};
      // 回调体带纯文本正文：HTML 只是邮件/站内渲染的中间态，不该泄漏给外部系统
      return sendWebhook(config, {
        eventCode,
        title: subject,
        body: stripHtml(body),
        images,
        timestamp: new Date().toISOString()
      });
    }
    if (channel === 'feishu') {
      // 飞书没有全局机器人：没绑定就明确失败，绝不写一条"成功"的假日志
      if (!personalConfig?.target) {
        return { ok: false, error: '该渠道需要先在通知偏好里绑定个人机器人' };
      }
      return sendFeishu({ url: personalConfig.target }, { title: subject, body: stripHtml(body) });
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
 * @param {string} entry.body 模板正文（markdown 原文 / html 原文 / text）
 * @param {boolean} [entry.rawText] markdown 模板：正文安全渲染成 HTML（图片语法→<img>），不做 stripHtml
 * @param {boolean} [entry.htmlBody] html 模板：正文走白名单清洗后入库
 * @param {string[]} [entry.images] 图片 URL 数组
 * @returns {Promise<{ok: boolean, error?: string}>} 写入结果
 */
async function writeInAppMessage({
  userId,
  eventCode,
  subject,
  body,
  forcePopup = false,
  images = [],
  batchId = null,
  rawText = false,
  htmlBody = false,
  cardActions = [],
  expiresAt = null
}) {
  try {
    // 🔴 三种格式各走一条路径：markdown 渲染成安全 HTML（图片语法→<img>，否则前端 v-html 只显示路径文本）、
    //    html 只存清洗后的安全 HTML、text 剥标签。绝不存 markdown 原文。
    const storedBody = htmlBody ? sanitizeNoticeHtml(body) : rawText ? renderMarkdownBody(body) : stripHtml(body);
    await noticeCenterDao.createMessage({
      userId,
      eventCode,
      title: subject || '通知',
      body: storedBody,
      forcePopup,
      images,
      batchId,
      cardActions,
      expiresAt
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
    const log = await noticeCenterDao.createDeliveryLog({
      userId: entry.userId ?? null,
      target: entry.target ? String(entry.target).slice(0, 200) : null,
      status: entry.status,
      error: entry.error ? String(entry.error).slice(0, 500) : null,
      eventCode: entry.eventCode,
      channel: entry.channel,
      batchId: entry.batchId ?? null,
      source: entry.source || 'manual'
    });
    return log?.id ?? null;
  } catch (err) {
    Logger.error(`[Notice:Delivery] 投递日志写入失败: ${err.message}`);
    return null;
  }
}

/**
 * 结束投递后回填日志
 *
 * 🔴 不能简单地在「回填失败」时再写一条：pending 日志已经 INSERT 过，重复写会让
 * 一次投递在日志表里出现两条（统计与排障都会被带偏）。区分两种情况：
 *   - id 为空 = pending 日志压根没写成，补写一次作为兜底；
 *   - id 存在但 DAO 不支持回填（老环境/测试桩）= pending 已经记过账，直接放弃回填。
 */
async function finishLog(id, entry) {
  if (!id) {
    await writeLog(entry);
    return;
  }
  if (typeof noticeCenterDao.updateDeliveryLog !== 'function') return;
  try {
    await noticeCenterDao.updateDeliveryLog(id, {
      status: entry.status,
      error: entry.error ? String(entry.error).slice(0, 500) : null
    });
  } catch (err) {
    Logger.error(`[Notice:Delivery] 投递日志回填失败: ${err.message}`);
  }
}

/**
 * 校验并归一图片 URL
 *
 * 只接受本项目上传接口产出的路径（/notice/images/...），拒绝外链 / data: / javascript:。
 * 原因：图片 URL 会写进邮件 HTML 与站内消息给收件人看，放行外链等于给管理员一个
 * 往别人邮箱里塞追踪像素 / 恶意资源的入口；data: 与 javascript: 更是 XSS 载体。
 *
 * @param {string[]} images 输入 URL
 * @returns {string[]} 合法 URL（去重，最多 6 张）
 */
function normalizeImages(images) {
  if (!Array.isArray(images)) return [];
  const result = [];
  for (const item of images) {
    const url = String(item || '').trim();
    if (!/^\/notice\/images\/u\/\d+\/img-[a-f0-9]{16}\.(jpg|png|webp|gif)$/.test(url)) continue;
    if (!result.includes(url)) result.push(url);
    if (result.length >= 6) break;
  }
  return result;
}

/**
 * 把图片 URL 转成绝对地址（邮件客户端不认相对路径）
 *
 * @param {string[]} images 站内相对 URL
 * @param {string} origin 站点 origin，如 https://example.com
 * @returns {string[]} 绝对 URL
 */
function absoluteImageUrls(images, origin) {
  const base = String(origin || '')
    .trim()
    .replace(/\/$/, '');
  // 只接受 http(s) origin —— 其它协议（javascript:/data:）拼进邮件 HTML 就是 XSS 载体
  if (!/^https?:\/\/[^\s/]+$/i.test(base)) return [];
  return images.map(url => `${base}${url}`);
}

/**
 * 邮件内的绝对地址（图片、追踪像素、点击跳板）的基础 origin
 *
 * 🔴 客户端传入的 origin 只用于本地/未配置场景。生产应配置 NOTICE_PUBLIC_ORIGIN：
 * 配置后强制用它，忽略请求体/Host 头，防止调用方把追踪 token（含 userId）与图片
 * 引到攻击域名。未配置时回落到请求 origin，保持本地开发可用。
 *
 * @param {string} rawOrigin 请求侧给的 origin
 * @returns {string} 收敛后的 http(s) origin
 */
function resolveMailOrigin(rawOrigin) {
  const configured = String(process.env.NOTICE_PUBLIC_ORIGIN || '')
    .trim()
    .replace(/\/+$/, '');
  const candidate =
    configured ||
    String(rawOrigin || '')
      .trim()
      .replace(/\/+$/, '');
  return /^https?:\/\/[^\s/]+$/i.test(candidate) ? candidate : '';
}

/**
 * 把正文里已嵌入的图片地址拼成绝对地址
 *
 * 模板里写 `![说明](/notice/images/u/1/x.png)` 或 HTML `<img src="/notice/images/...">`
 * 时，正文来自模板原文，不带 origin；邮件客户端会把相对路径当成无效地址。
 * 这里只改单个 / 开头的站内路径，http(s) 绝对地址原样保留，协议相对 // 与
 * data:/cid: 等一律不动（它们不是本站附件）。
 *
 * @param {string} html 已渲染的正文
 * @param {string} mailOrigin 已收敛的 http(s) origin（resolveMailOrigin 的输出）
 * @returns {string}
 */
function absolutizeInlineImages(html, mailOrigin) {
  if (!mailOrigin || !html) return html;
  return String(html).replace(/\b(src\s*=\s*)(["'])([^"']*)\2/gi, (match, prefix, quote, url) => {
    if (!url.startsWith('/') || url.startsWith('//')) return match;
    return `${prefix}${quote}${mailOrigin}${url}${quote}`;
  });
}

/**
 * 在 HTML 正文末尾追加图片
 *
 * @param {string} html 已渲染的正文
 * @param {string[]} urls 绝对图片 URL
 * @returns {string} 追加后的 HTML
 */
function appendImagesToHtml(html, urls) {
  if (!urls.length) return html;
  const tags = urls
    .map(
      url =>
        `<img src="${escapeHtml(url)}" alt="通知图片" style="max-width:100%;height:auto;display:block;margin:8px 0;" />`
    )
    .join('');
  return `${html || ''}<div style="margin-top:12px;">${tags}</div>`;
}

/**
 * 生成兜底正文
 *
 * 没有模板时仍然发送：管理员还没配模板是很正常的状态，静默失败会让"通知中心"
 * 看起来完全没上线。
 *
 * 🔴 绝不把整个渲染变量表 JSON 化进正文：resolveVariablesForUser 会把用户邮箱、
 *    UID、注册时间、appIds 等内部字段塞进 renderPayload，原样 <pre> 输出会
 *    (1) 把管理员公告正文淹没在一坨 JSON 里；(2) 把收件人隐私与内部标识下发到站内信。
 *    只展示**显式业务正文**（content / body / message / reason 等）与事件说明；
 *    其余仅在没有业务正文时打印业务自定义键名（不含自动补齐的用户字段）。
 *
 * @param {object} event 事件定义
 * @param {object} payload 变量
 * @param {object} [explicitPayload] 调用方显式传入的变量（不含自动补齐的用户字段）
 * @returns {{subject: string, body: string}}
 */
const FALLBACK_CONTENT_KEYS = ['content', 'body', 'message', 'detail', 'reason', 'description'];
const AUTO_USER_VARIABLE_KEYS = new Set([
  'username',
  'email',
  'phone',
  'uid',
  'userId',
  'createdAt',
  'deptId',
  'dept',
  'appId',
  'app',
  'appIds'
]);

function fallbackMessage(event, payload, explicitPayload = null) {
  const source = explicitPayload || payload || {};
  const text = FALLBACK_CONTENT_KEYS.map(key => source[key]).find(value => typeof value === 'string' && value.trim());
  const subject = typeof source.title === 'string' && source.title.trim() ? source.title.trim() : `[${event.label}]`;
  if (text) {
    return {
      subject,
      body: `<p style="white-space:pre-wrap;">${escapeHtml(text)}</p>`
    };
  }
  const data = Object.keys(source)
    .filter(key => !AUTO_USER_VARIABLE_KEYS.has(key))
    .reduce((acc, key) => {
      acc[key] = source[key];
      return acc;
    }, {});
  const json = Object.keys(data).length > 0 ? JSON.stringify(data, null, 2) : '';
  return {
    subject,
    body: `<p>${escapeHtml(event.description || event.label)}</p>${
      json ? `<pre style="white-space:pre-wrap;">${escapeHtml(json)}</pre>` : ''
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
 * @param {number|null} [request.templateId] 手选模板：**所有选中渠道都用这封渲染**；
 *        不传则按事件码匹配每个渠道的模板（自动模式）。手选不要求模板编码等于事件码，
 *        也不要求模板渠道等于所选渠道 —— "选了哪封就发哪封"由人决定，渠道由 channels 决定。
 * @param {string[]} [request.channels] 显式指定渠道：只往这些渠道投，绕过订阅/用户开关；
 *        不传或空数组 = 保持原有回落链路。与手选模板正交，两者互不限制。
 * @param {boolean} [request.forcePopup] 强制弹窗（仅白名单事件 + 站内消息有效）
 * @param {string[]} [request.images] 图片 URL（本项目上传接口产出）；站内以附件展示、邮件正文内嵌
 * @param {string} [request.origin] 站点 origin，用于邮件里拼图片绝对地址
 * @param {number|null} [request.batchId] 已有批次 id（草稿/定时/重试执行时传入）；不传则新建
 * @param {Array<{userId:number,channel:string}>} [request.retryPairs] 精准重发列表：只发这些 (用户, 渠道)
 * @returns {Promise<{eventCode: string, batchId: number|null, total: number, sent: number, failed: number, skipped: number, error?: string}>}
 */
/**
 * 为一次投递建立批次账本（失败不外抛）
 *
 * @param {object} config 发送配置快照
 * @returns {Promise<number|null>} 批次 id
 */
async function ensureBatch(config) {
  // 测试里 DAO 常被整体 mock 成一个没有批次方法的对象 —— 这时跳过，投递语义不变
  if (typeof noticeCenterDao.createBatch !== 'function') return null;
  try {
    const row = await noticeCenterDao.createBatch({
      eventCode: config.eventCode,
      status: 'sent',
      source: 'direct',
      config,
      createdBy: null,
      scheduledAt: null,
      startedAt: new Date(),
      finishedAt: null
    });
    const id = row && (row.id !== undefined ? row.id : row.dataValues?.id);
    return id === null || id === undefined ? null : Number(id);
  } catch (err) {
    Logger.warn(`[Notice:Delivery] 批次记录创建失败: ${err.message}`);
    return null;
  }
}

async function send({
  eventCode,
  userIds = [],
  payload = {},
  forcePopup = false,
  allUsers = false,
  templateId = null,
  channels = null,
  images = [],
  origin = '',
  language = '',
  batchId = null,
  retryPairs = null,
  cardActions = [],
  ttlMinutes = null,
  source = 'manual'
} = {}) {
  // 自定义事件在库里，getEvent 是同步 Map：发送前先把注册表对齐到库
  await ensureLoaded();
  // 通知有效期：ttlMinutes 为正时算出过期时刻；不传/非正数 = 永不过期
  const ttl = Number(ttlMinutes);
  const expiresAt = Number.isFinite(ttl) && ttl > 0 ? new Date(Date.now() + ttl * 60 * 1000) : null;
  // 本批次所有日志统一打来源标记，避免每处调用重复传参
  const logDelivery = entry => writeLog({ ...entry, source });
  const safeCardActions = normalizeCardActions(cardActions);
  const summary = {
    eventCode,
    batchId: batchId === null || batchId === undefined ? null : Number(batchId),
    total: 0,
    sent: 0,
    failed: 0,
    skipped: 0
  };
  /* 图片 URL 只认本项目上传路径，外链 / data: / javascript: 一律丢弃 —— 收件人侧是邮件 HTML */
  const safeImages = normalizeImages(images);
  // 邮件里的图片/追踪链接基础域名：配置 NOTICE_PUBLIC_ORIGIN 后忽略客户端传值，防域名注入
  const mailOrigin = resolveMailOrigin(origin);
  const mailImageUrls = absoluteImageUrls(safeImages, mailOrigin);

  /*
   * 显式渠道：管理员在发送页勾选的"发到哪几个渠道"。空 = 不限制（保持原链路）。
   * 未知渠道必须明确报错：静默丢掉会让管理员以为发了全部渠道，事后才在记录里发现少了一路。
   * 顺序按常量表（NOTICE_CHANNEL_IDS）归一，避免调用方传参顺序影响投递顺序与日志排序。
   */
  let allowedChannels = [];
  if (Array.isArray(channels) && channels.length > 0) {
    const wanted = [...new Set(channels.map(String))];
    const unknown = wanted.filter(id => !getChannel(id));
    if (unknown.length) return { ...summary, error: `未知渠道: ${unknown.join('、')}` };
    allowedChannels = NOTICE_CHANNEL_IDS.filter(id => wanted.includes(id));
  }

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

  // 精准重发：只认 DAO 查出来的失败 (userId, channel)，绝不扩大到"该用户的所有渠道"
  const retryPairMap = new Map();
  if (Array.isArray(retryPairs)) {
    for (const pair of retryPairs) {
      const uid = Number(pair?.userId);
      const channel = String(pair?.channel || '');
      if (!Number.isInteger(uid) || uid <= 0 || !channel) continue;
      const list = retryPairMap.get(uid) || [];
      if (!list.includes(channel)) list.push(channel);
      retryPairMap.set(uid, list);
    }
    if (retryPairMap.size > 0) recipients = [...retryPairMap.keys()];
  }
  /*
   * 所有收件人的个人绑定一次 IN 查询取回（逐人在投递循环里查会退化成 N 次 DB 往返）。
   * 未迁移环境 / 老测试桩里 DAO 可能没有这个方法：跳过即可，行为与迁移前完全一致。
   */
  let personalBindingRows = [];
  if (typeof noticeCenterDao.listUserChannelsByUserIds === 'function') {
    try {
      personalBindingRows = (await noticeCenterDao.listUserChannelsByUserIds(recipients)) || [];
    } catch (err) {
      Logger.warn(`[Notice:Delivery] 读取个人渠道绑定失败: ${err.message}`);
    }
  }
  const personalBindings = [];
  const bindingsByUserChannel = new Map();
  for (const row of personalBindingRows) {
    const plain = row && typeof row.get === 'function' ? row.get({ plain: true }) : row;
    if (!plain || plain.enabled === false) continue;
    const userId = Number(plain.userId);
    const channel = String(plain.channel || '');
    const target = decryptSecret(plain.target);
    const binding = { userId, channel, target, label: plain.label || '' };
    personalBindings.push(binding);
    bindingsByUserChannel.set(`${userId}|${channel}`, binding);
  }

  /*
   * 指定模板（可选）：管理员在发送页选定某一封模板时，"发哪一封内容"由人决定。
   * 🔴 模板是纯内容（无 code / 无 channel）：渠道不由模板决定，而是
   *    ① 显式 channels（发送页勾选）优先；② 否则走事件订阅路由表 / 偏好 / 默认渠道。
   * 仍然校验存在与启用：停用的模板不能被手选发出去。
   */
  let overrideTemplate = null;
  if (templateId !== undefined && templateId !== null) {
    const row = await noticeCenterDao.findTemplate(Number(templateId));
    if (!row) return { ...summary, error: `模板不存在: ${templateId}` };
    const plain = row.get ? row.get({ plain: true }) : row;
    if (!plain.enabled) return { ...summary, error: `模板「${plain.name}」已停用，请先启用或换一封` };
    overrideTemplate = plain;
  }

  /*
   * 强弹校验按最终有效渠道判定，不再看手选模板（模板已无渠道）：
   *   · 显式渠道含站内 → 站内那一路写 forcePopup；
   *   · 显式渠道不含站内 → 弹窗没有载体，明确报错；
   *   · 未显式给渠道 → buildDeliveries 的 requireInapp 兜底补回站内，不走这里的硬报错。
   */
  const effectiveChannels = allowedChannels;
  if (popup && effectiveChannels.length > 0 && !effectiveChannels.includes(IN_APP_CHANNEL)) {
    return {
      ...summary,
      error: '强制弹窗只支持站内渠道，所选渠道未包含站内'
    };
  }

  // 到这里参数都合法，才为本次投递落批次账本（直接 send 也留痕，便于统计与回执）
  if (summary.batchId === null) {
    summary.batchId = await ensureBatch({
      eventCode,
      userIds,
      payload,
      forcePopup,
      allUsers,
      templateId,
      channels,
      images,
      origin,
      // 与草稿/定时快照同源：重发要能还原卡片按钮与语言，不能在这条链路静默丢掉
      cardActions: safeCardActions,
      language: String(language || '').trim()
    });
  }

  /*
   * 频率上限：超限的人记 skipped + 一条失败日志，同批其他人照常发。
   * 必须在批次账本建立之后跑，否则超限日志的 batchId 永远是 null，按批次核对会漏账。
   * 规则表没迁移 / 查询失败时按"不限"处理，不让治理能力反过来阻断投递。
   */
  const rateResult = await filterByRateLimit(recipients, eventCode);
  if (rateResult.limited.length > 0) {
    summary.skipped += rateResult.limited.length;
    if (typeof noticeCenterDao.createDeliveryLog === 'function') {
      for (const uid of rateResult.limited) {
        await noticeCenterDao.createDeliveryLog({
          userId: uid,
          eventCode,
          channel: 'inapp',
          status: 'failed',
          error: '触发每人每日频率上限',
          batchId: summary.batchId
        });
      }
    }
    recipients = rateResult.allowed;
  }
  if (recipients.length === 0) {
    return {
      ...summary,
      error:
        rateResult.limited.length > 0 ? '所有收件人都触发了频率上限' : allUsers ? '没有状态正常的用户' : 'userIds 为空'
    };
  }

  /** 当前这一路是否用 markdown 模板（站内正文保留原文标记，不再剥 HTML） */
  let isMarkdown;
  let isHtml;

  // Webhook 配置按需加载：只在真有 webhook 投递时读，失败也不影响其它渠道
  let webhookConfigLoaded = false;
  let webhookConfig = {};
  const loadWebhookConfig = async () => {
    if (webhookConfigLoaded) return webhookConfig;
    webhookConfigLoaded = true;
    try {
      const { default: noticeDao } = await import('../dao/notice.js');
      webhookConfig = await noticeDao.getConfig('webhook');
    } catch (err) {
      Logger.warn(`[Notice:Webhook] 读取配置失败: ${err.message}`);
      webhookConfig = {};
    }
    return webhookConfig;
  };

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
    // 多语言模板：优先用发送参数 language；老调用方塞在 payload.language 里也兼容。
    // 语言是投递元数据，不参与正文变量替换 —— 先从 payload 摘掉再渲染。
    const payloadLanguage =
      typeof payload.language === 'string' && payload.language.trim() ? payload.language.trim() : '';
    const templateLanguage = String(language || '').trim() || payloadLanguage || 'zh-CN';
    if (payloadLanguage || language) {
      const renderPayload = { ...payload };
      delete renderPayload.language;
      payload = renderPayload;
    }

    const bypassPreferences = (event.tier || 'normal') !== 'normal';
    // 🔴 批量取偏好：非必达事件全员发送最多 200 人，逐人 listPreferences 就是 N 次 DB 往返。
    //    一次 IN 查询拿全按 userId 分组；老测试桩没有新方法时回退逐人查，不破坏既有链路。
    const preferencesByUser =
      !bypassPreferences && typeof noticeCenterDao.listPreferencesByUsers === 'function'
        ? await noticeCenterDao.listPreferencesByUsers(recipients, eventCode)
        : null;
    for (const userId of recipients) {
      let preferences;
      if (bypassPreferences) {
        // 必达 / 强制弹窗事件绕过偏好，连批量查询都不做
        preferences = [];
      } else if (preferencesByUser) {
        preferences = (preferencesByUser.get(Number(userId)) || []).map(row => row.get({ plain: true }));
      } else {
        preferences = (await noticeCenterDao.listPreferences(userId, eventCode)).map(row => row.get({ plain: true }));
      }
      const deliveries =
        retryPairMap.size > 0
          ? (retryPairMap.get(userId) || []).map(channel => ({
              userId,
              channel,
              implemented: isChannelImplemented(channel),
              quiet: false
            }))
          : buildDeliveries({
              event,
              userIds: [userId],
              preferences,
              subscriptions: subscriptionPlain,
              allowedChannels,
              personalBindings,
              requireInapp: popup
            });
      const user = userMap.get(userId);
      const emailTarget = user?.email || '';

      /*
       * 变量自动补齐：按 userId 查库（用户名/邮箱/部门/来源应用），显式 payload 优先。
       * 🔴 必须放在逐人循环里而不是循环外 —— 群发时 {{username}} 要各人渲染各人的，
       *    放在外面会变成所有人收到同一个名字。
       */
      const renderPayload = await resolveVariablesForUser(userId, payload, user);

      for (const delivery of deliveries) {
        summary.total += 1;
        const binding = bindingsByUserChannel.get(`${userId}|${delivery.channel}`);
        const personalTarget = binding?.target || '';
        // 外部渠道没有"收件人邮箱"概念：日志 target 记地址（个人绑定只留掩码），
        // 且不因用户没邮箱而跳过；飞书必须靠个人绑定才能发。
        let deliveryTarget = emailTarget;
        if (binding && (delivery.channel === 'webhook' || delivery.channel === 'feishu')) {
          deliveryTarget = maskSecret(personalTarget);
        } else if (delivery.channel === 'webhook') {
          deliveryTarget = String((await loadWebhookConfig()).url || '');
        } else if (delivery.channel === 'feishu') {
          deliveryTarget = '';
        }

        if (delivery.quiet) {
          summary.skipped += 1;
          continue;
        }

        if (!delivery.implemented) {
          summary.failed += 1;
          await logDelivery({
            eventCode,
            channel: delivery.channel,
            userId,
            target: deliveryTarget,
            batchId: summary.batchId,
            status: 'failed',
            error: '通道未接入'
          });
          continue;
        }

        if (!user) {
          summary.failed += 1;
          await logDelivery({
            eventCode,
            channel: delivery.channel,
            userId,
            target: deliveryTarget,
            batchId: summary.batchId,
            status: 'failed',
            error: '接收人不存在或已注销'
          });
          continue;
        }

        // 站内信、Webhook、飞书都不需要用户邮箱（飞书靠个人绑定），其余渠道没地址就是发不出去
        if (
          !emailTarget &&
          delivery.channel !== IN_APP_CHANNEL &&
          delivery.channel !== 'webhook' &&
          delivery.channel !== 'feishu'
        ) {
          summary.failed += 1;
          await logDelivery({
            eventCode,
            channel: delivery.channel,
            userId,
            target: deliveryTarget,
            batchId: summary.batchId,
            status: 'failed',
            error: '接收人没有可用的收件地址'
          });
          continue;
        }

        let message;
        let sendBody;
        try {
          /*
           * 手选模板对所有投递渠道生效：用户选了哪封就发哪封，渠道只决定"发到哪"。
           * 之前"模板只负责自己那一路、其它路按事件码匹配"的写法会让
           * "勾了邮件+站内、选了站内模板"时邮件那路静默变兜底正文 —— 与界面承诺不符。
           */
          if (overrideTemplate) {
            if (!templateCache.has('override')) templateCache.set('override', overrideTemplate);
          } else if (!templateCache.has(delivery.channel)) {
            templateCache.set(delivery.channel, await findForEvent(eventCode, delivery.channel, templateLanguage));
          }
          const template = overrideTemplate ? templateCache.get('override') : templateCache.get(delivery.channel);
          isMarkdown = Boolean(template && template.format === 'markdown');
          isHtml = Boolean(template && template.format === 'html');
          message = template
            ? {
                subject: renderTemplate(template.subject || '', renderPayload) || `[${event.label}]`,
                // 站内正文：markdown 是纯文本；html/text 走变量转义，html 的标签由 writeInAppMessage 清洗
                body: isMarkdown
                  ? renderTemplate(template.body, renderPayload)
                  : renderHtml(template.body, renderPayload)
              }
            : fallbackMessage(event, renderPayload, payload);
          // 邮件正文：markdown → 安全 HTML；html → 原样（管理员可信）；text → 变量转义后的文本
          const renderedBody = isMarkdown && template ? renderMarkdown(template.body, renderPayload) : message.body;
          // 邮件客户端不认相对路径，只有非站内渠道才把图片拼成绝对地址内嵌到正文
          // （含模板正文里用 Markdown / HTML 内嵌的 img，不只是发送时附的图片）
          sendBody =
            delivery.channel === IN_APP_CHANNEL
              ? message.body
              : appendImagesToHtml(absolutizeInlineImages(renderedBody, mailOrigin), mailImageUrls);
        } catch (err) {
          summary.failed += 1;
          await logDelivery({
            eventCode,
            channel: delivery.channel,
            userId,
            target: deliveryTarget,
            batchId: summary.batchId,
            status: 'failed',
            error: err.message
          });
          continue;
        }

        /*
         * 邮件追踪令牌必须绑定具体日志：同人同事件同批次可能发多封，按"最新一条"
         * 反查会把打开/点击算到错误的那封上。先建日志拿 id，发完再回填终态。
         */
        const pendingLogId =
          delivery.channel === 'email'
            ? await logDelivery({
                eventCode,
                channel: delivery.channel,
                userId,
                target: deliveryTarget,
                batchId: summary.batchId,
                status: 'pending'
              })
            : null;

        const result =
          delivery.channel === IN_APP_CHANNEL
            ? await writeInAppMessage({
                userId,
                eventCode,
                subject: message.subject,
                body: message.body,
                forcePopup: popup,
                images: safeImages,
                batchId: summary.batchId,
                rawText: isMarkdown,
                htmlBody: isHtml,
                cardActions: safeCardActions,
                expiresAt
              })
            : await sendViaChannel(delivery.channel, {
                target: deliveryTarget,
                subject: message.subject,
                body: sendBody,
                eventCode,
                images: mailImageUrls.length ? mailImageUrls : safeImages,
                webhookConfig: delivery.channel === 'webhook' ? await loadWebhookConfig() : null,
                personalConfig: binding
                  ? { target: personalTarget, label: binding.label, ...(binding.token ? { token: binding.token } : {}) }
                  : null,
                tracking:
                  delivery.channel === 'email'
                    ? { userId, eventCode, batchId: summary.batchId, origin: mailOrigin, logId: pendingLogId }
                    : null
              });
        if (result.ok) {
          summary.sent += 1;
          await finishLog(pendingLogId, {
            eventCode,
            channel: delivery.channel,
            userId,
            target: deliveryTarget,
            batchId: summary.batchId,
            status: 'sent',
            source
          });
        } else {
          summary.failed += 1;
          await finishLog(pendingLogId, {
            eventCode,
            channel: delivery.channel,
            userId,
            target: deliveryTarget,
            batchId: summary.batchId,
            status: 'failed',
            error: result.error,
            source
          });
        }
      }
    }
  } catch (err) {
    // 兜底：DAO / 模型未迁移等异常也不能打断调用方
    Logger.error(`[Notice:Delivery] 投递流程异常 (${eventCode}): ${err.message}`);
    summary.error = err.message;
  }

  // 汇总回写批次账本：写失败只记日志，绝不改变本次 send 的返回值
  if (summary.batchId !== null && typeof noticeCenterDao.updateBatchSummary === 'function') {
    try {
      await noticeCenterDao.updateBatchSummary(summary.batchId, { ...summary });
    } catch (err) {
      Logger.warn(`[Notice:Delivery] 批次汇总回写失败: ${err.message}`);
    }
  }

  return summary;
}

export {
  MAX_RECIPIENTS,
  buildDeliveries,
  sendViaChannel,
  fallbackMessage,
  normalizeImages,
  normalizeCardActions,
  absoluteImageUrls,
  absolutizeInlineImages,
  appendImagesToHtml,
  send
};

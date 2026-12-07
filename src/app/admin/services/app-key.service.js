/**
 * 应用导入验签密钥的业务层（生成 / 交付确认 / 轮换 / 通知 / 留痕）
 *
 * ── 与 key-store 的分工 ──
 * `framework/security/app-import/key-store.js` 只管**状态与文件**（纯函数 + 磁盘 IO，
 * 不碰 DB / 邮件 / 审计，测试可以真实加载）；本文件只管**业务编排**：谁能做、做完通知谁、
 * 记什么审计、错了怎么翻译成人话。
 *
 * 分开的理由和 `authority.js` 一样：判据如果能被真实加载，测试才有意义。
 *
 * ── 🔴 二次验证不在这里 ──
 * stepup 属于 `src/app/guard`，而 `src/app/admin` 不得 import `src/app/guard`
 * （app-isolation 约定）。所以票据的「发码 / 验码 / 消费」三步全部由 API 层
 * （`src/api/admin/v1/apps.js`）完成，本文件的 `generate()` 只在**票据已经消费成功之后**
 * 被调用。这条边界不能为了少写两行而下移 —— 一旦服务层 import 另一个 app，
 * 拆应用时第一个断的就是它。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import { logAuditEvent } from '../../../framework/security/auth/index.js';
import { createLogger } from '../../../framework/support/log/index.js';
import { emit } from '../../../framework/support/events/index.js';
import emailService from '../../../framework/support/notice/services/email.js';
import appKeyDao from '../dao/app-key.dao.js';
import {
  createKeyPair,
  confirmDelivery,
  retireKey as retireKeyInStore,
  revokeKey as revokeKeyInStore,
  getKeyStatus,
  listKeys as listKeysInStore
} from '../../../framework/security/app-import/key-store.js';

const log = createLogger('app.admin.app-key');

/** 审计事件码（🔴 前端 `scaffold/src/utils/operLogSummary.ts` 必须同步收录） */
const KEY_EVENTS = Object.freeze({
  GENERATED: 'APP_IMPORT_KEY_GENERATED',
  CONFIRMED: 'APP_IMPORT_KEY_CONFIRMED',
  RETIRED: 'APP_IMPORT_KEY_RETIRED',
  REVOKED: 'APP_IMPORT_KEY_REVOKED'
});

/** 通知事件码（后台可在通知中心为它们配站内信/更多渠道） */
const KEY_NOTICE_CODES = Object.freeze({
  GENERATED: 'app_import.key.generated',
  REVOKED: 'app_import.key.revoked'
});

/** 动作 → 中文名（审计、邮件、日志共用一份，避免三处各写一份措辞） */
const ACTION_LABEL = Object.freeze({
  generate: '生成签名密钥',
  confirm: '确认已保存私钥',
  retire: '退休签名密钥',
  revoke: '撤销签名密钥'
});

/**
 * 邮箱脱敏
 *
 * @param {string} email 原始邮箱
 * @returns {string}
 */
function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!domain) return '';
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
}

/**
 * 从 request.state.user 取操作者快照
 *
 * 🔴 只取三个字段：这会被写进密钥记录长期保存，把整个 user 对象塞进去等于把
 *    会话快照（含权限、令牌信息）持久化到磁盘。
 *
 * @param {object} request Fastify 请求
 * @returns {{userId:number|null, username:string, email:string}}
 */
function actorOf(request) {
  const user = request?.state?.user || {};
  return {
    userId: Number(user.userId) || null,
    username: String(user.username || ''),
    email: String(user.email || '')
  };
}

/**
 * 写审计（失败不影响业务结果）
 *
 * 与 `app-import.service.js:146-157` 同口径：审计是旁路，它坏了不该让超管
 * 「生成完密钥却收到 500」，那样只会让人重复生成。
 *
 * @param {object} params 参数
 * @param {string} params.type 事件码
 * @param {object} params.actor 操作者
 * @param {object} params.request Fastify 请求
 * @param {object} [params.details] 详情
 * @returns {Promise<void>}
 */
async function audit({ type, actor, request, details = {} }) {
  try {
    await logAuditEvent({
      type,
      userId: actor.userId,
      ip: request?.ip || null,
      userAgent: request?.headers?.['user-agent'] || '',
      appId: 'admin',
      details
    });
  } catch (err) {
    process.emitWarning(`[AppKeyAudit] 写入失败 type=${type}: ${err?.message}`);
  }
}

/**
 * 取全部超级管理员的联系方式
 *
 * 「全部超管」而不是「当前操作者」：密钥变更影响每一个要发包的人，
 * 只通知当事人等于让其他人下次导入时才发现密钥换了。
 *
 * 三个条件都要满足：角色未软删、授权未过期、账号未停用。
 * 少任何一个都会把已离职/已冻结的账号拉进来。
 *
 * @returns {Promise<Array<{id:number, username:string, email:string}>>}
 */
async function resolveSuperAdmins() {
  try {
    return await appKeyDao.listSuperAdmins();
  } catch (err) {
    // 通知链路自己出问题不能挡住主流程；返回空数组即可（下面会记 warn）
    log.warn(`⚠️ [AppKey] 解析超管名单失败：${err?.message}`);
    return [];
  }
}

/**
 * 安全通知邮件正文
 *
 * 🔴 只写「动作 / keyId / 指纹 / 操作者 / 时间 / IP / 原因」。
 *    公钥全文没必要，私钥绝不可能有 —— 这封邮件会进很多人的邮箱，
 *    任何密钥材料都不该出现在邮件里。
 *
 * @param {object} params 参数
 * @returns {string} HTML 片段
 */
function buildNoticeHtml({ action, keyId, fingerprint, actor, reason, ip, at, extra = '' }) {
  const rows = [
    ['动作', ACTION_LABEL[action] || action],
    ['密钥标识', keyId || '—'],
    ['公钥指纹', fingerprint || '—'],
    ['操作人', actor.username ? `${actor.username}（${maskEmail(actor.email) || '无邮箱'}）` : '未知'],
    ['时间', at],
    ['来源 IP', ip || '—'],
    ['原因', reason || '—']
  ]
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#888;white-space:nowrap;vertical-align:top;">${label}</td>` +
        `<td style="padding:6px 0;color:#222;">${String(value).replace(/[<>&]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[ch])}</td></tr>`
    )
    .join('');
  return (
    `<p>应用签名密钥发生变更，请知悉：</p>` +
    `<table style="border-collapse:collapse;font-size:14px;margin:12px 0;">${rows}</table>` +
    extra +
    `<p style="color:#888;font-size:13px;">该邮件由系统自动发送给全部超级管理员，回复无效。</p>`
  );
}

/**
 * 通知全部超管（邮件直发 + 事件总线）
 *
 * ── 为什么是两条通道 ──
 * 事件总线（通知中心）的投递预检看的是**路由表**：后台没配路由 ⇒ 静默不发。
 * 安全事件静默漏发等于没做，所以邮件必须直发，不能只依赖可配置的那条链路。
 * 事件仍然要 emit —— 它让管理员能给这个事件额外配站内信与别的渠道。
 *
 * 两条通道都失败也不抛错：密钥已经生成好了，通知失败不能回滚一件已经生效的事。
 *
 * @param {object} params 参数
 * @param {'generate'|'revoke'|'retire'|'confirm'} params.action 动作
 * @param {string} params.keyId 密钥标识
 * @param {string} [params.fingerprint] 公钥指纹
 * @param {object} params.actor 操作者
 * @param {string} [params.reason] 原因
 * @param {object} params.request Fastify 请求
 * @returns {Promise<{mailed:number, total:number}>} 送达情况（仅用于日志/接口回显）
 */
async function notifySuperAdmins({ action, keyId, fingerprint = '', actor, reason = '', request }) {
  const admins = await resolveSuperAdmins();
  if (admins.length === 0) {
    log.warn(`⚠️ [AppKey] ${action} 没有可通知的超管（未配置超管角色或都未绑邮箱）`);
    return { mailed: 0, total: 0 };
  }

  const at = new Date().toISOString();
  const ip = request?.ip || '';
  const subject = `[安全通知] 应用签名密钥${ACTION_LABEL[action] || action} · ${keyId || ''}`;
  const html = buildNoticeHtml({ action, keyId, fingerprint, actor, reason, ip, at });

  // 直发：逐个独立 try，一个邮箱坏了不影响其他人
  let mailed = 0;
  for (const admin of admins) {
    try {
      // sendTemplate 内部已带重试；这里再包一层是因为它可能抛（notice 应用未安装）
      const ok = await emailService.sendTemplate(admin.email, subject, html);
      if (ok) mailed += 1;
      else log.warn(`⚠️ [AppKey] 通知邮件发送失败 → ${maskEmail(admin.email)}`);
    } catch (err) {
      log.warn(`⚠️ [AppKey] 通知邮件异常 → ${maskEmail(admin.email)}: ${err?.message}`);
    }
  }

  // 事件总线：给通知中心留一个可配的入口（失败只记日志）
  const code = action === 'revoke' ? KEY_NOTICE_CODES.REVOKED : KEY_NOTICE_CODES.GENERATED;
  try {
    await emit(code, {
      userIds: admins.map(item => item.id),
      action: ACTION_LABEL[action] || action,
      keyId,
      fingerprint,
      operator: actor.username,
      reason,
      at
    });
  } catch (err) {
    log.warn(`⚠️ [AppKey] 事件投递失败 code=${code}: ${err?.message}`);
  }

  return { mailed, total: admins.length };
}

/**
 * 导入前置检查（超管点「导入应用」时第一个请求）
 *
 * @returns {object} key-store 的状态对象
 */
function getImportKeyStatus() {
  return getKeyStatus();
}

/**
 * 密钥列表（管理页）
 *
 * @returns {object} 列表 + 状态
 */
function listKeys() {
  return listKeysInStore();
}

/**
 * 生成密钥对
 *
 * 🔴 前置条件已由 API 层保证：调用到这里时，stepup 票据已经消费成功。
 *    本函数不再重复判超管 —— 但也不假设调用者一定守规矩，返回值里带
 *    `privateKeyPem` 这一点是**唯一**需要调用者小心处理的地方。
 *
 * 🔴 `passphrase` 是**过路参数**：它只活在这个函数的调用栈里，用来把私钥 PEM
 *    加密一次，然后随栈帧消失。不进返回值、不进审计、不进日志、不进任何文件。
 *    想验证这句话，看这个函数体就够了 —— 它没有第三个出口。
 *
 * @param {object} params 参数
 * @param {object} params.request Fastify 请求（取操作者 / IP / UA）
 * @param {string} params.reason 变更原因（审计与通知都要）
 * @param {string} [params.note] 备注
 * @param {string} params.passphrase 私钥口令（12-128；平台不保存）
 * @returns {Promise<object>} { key, privateKeyPem, retiredKeyId, notified }
 */
async function generate({ request, reason, note = '', passphrase }) {
  const actor = actorOf(request);
  const { key, privateKeyPem, retiredKeyId } = createKeyPair({ actor, note, passphrase });

  await audit({
    type: KEY_EVENTS.GENERATED,
    actor,
    request,
    details: {
      keyId: key.keyId,
      fingerprint: key.fingerprint,
      reason,
      retiredKeyId: retiredKeyId || null,
      note,
      /*
       * 只记「有没有加密」这个事实，不记口令本身。
       * 它的用途是事后回答"这把私钥当年发出去时是明文还是加密的" ——
       * 早期下发的明文密钥在审计里会呈现为 false，那正是需要被找出来的那几条。
       */
      protected: privateKeyPem.includes('BEGIN ENCRYPTED PRIVATE KEY')
    }
  });

  // 通知放在 await 里等它结束：生成接口的响应本来就慢（等邮件），
  // 而"通知没发出去"是超管必须当场知道的事，不能 fire-and-forget 后静默失联
  const notified = await notifySuperAdmins({
    action: 'generate',
    keyId: key.keyId,
    fingerprint: key.fingerprint,
    actor,
    reason,
    request
  });

  return {
    key: {
      keyId: key.keyId,
      algorithm: key.algorithm,
      publicKeyPem: key.publicKeyPem,
      fingerprint: key.fingerprint,
      status: key.status,
      createdAt: key.createdAt
    },
    /* 🔴 整个系统里唯一出现私钥的地方；且一定是口令加密后的（`BEGIN ENCRYPTED PRIVATE KEY`） */
    privateKeyPem,
    retiredKeyId: retiredKeyId || null,
    notified
  };
}

/**
 * 确认已保存私钥
 *
 * @param {object} params 参数
 * @param {string} params.keyId 密钥标识
 * @param {object} params.request Fastify 请求
 * @returns {Promise<object>} 更新后的密钥记录
 */
async function confirm({ keyId, request }) {
  const actor = actorOf(request);
  const key = confirmDelivery(keyId);
  await audit({ type: KEY_EVENTS.CONFIRMED, actor, request, details: { keyId: key.keyId } });
  return { keyId: key.keyId, confirmedAt: key.confirmedAt };
}

/**
 * 退休一把密钥（仍可验旧包）
 *
 * @param {object} params 参数
 * @param {string} params.keyId 密钥标识
 * @param {string} params.reason 原因
 * @param {object} params.request Fastify 请求
 * @returns {Promise<object>} 更新后的密钥记录
 */
async function retire({ keyId, reason, request }) {
  const actor = actorOf(request);
  const key = retireKeyInStore(keyId);
  await audit({ type: KEY_EVENTS.RETIRED, actor, request, details: { keyId: key.keyId, reason } });
  return { keyId: key.keyId, status: key.status, retiredAt: key.retiredAt };
}

/**
 * 撤销一把密钥（旧包立刻验不过）
 *
 * @param {object} params 参数
 * @param {string} params.keyId 密钥标识
 * @param {string} params.reason 原因
 * @param {object} params.request Fastify 请求
 * @returns {Promise<object>} 更新后的密钥记录
 */
async function revoke({ keyId, reason, request }) {
  const actor = actorOf(request);
  const key = revokeKeyInStore(keyId);
  await audit({ type: KEY_EVENTS.REVOKED, actor, request, details: { keyId: key.keyId, reason } });
  const notified = await notifySuperAdmins({
    action: 'revoke',
    keyId: key.keyId,
    fingerprint: key.fingerprint,
    actor,
    reason,
    request
  });
  return { keyId: key.keyId, status: key.status, revokedAt: key.revokedAt, notified };
}

export {
  KEY_EVENTS,
  KEY_NOTICE_CODES,
  ACTION_LABEL,
  maskEmail,
  actorOf,
  resolveSuperAdmins,
  getImportKeyStatus,
  listKeys,
  generate,
  confirm,
  retire,
  revoke
};

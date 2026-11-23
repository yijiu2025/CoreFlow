/**
 * 通知频率上限：每人每日每事件最多收几条
 *
 * 规则表是可选的：没配规则、规则停用、或 maxPerDay=0 都按"不限"处理，
 * 所以老环境（表还没迁移）行为与改造前完全一致。
 *
 * 🔴 DB 依赖必须惰性加载：本服务被 delivery.service 静态引用，而后者的老测试
 *    把 framework 日志门面换成窄桩（只给 default）；顶层 import db 会连带加载
 *    createLogger 命名导出并炸掉整条加载图。动态 import + try/catch 兼容老测试。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { Op } from 'sequelize';

/** 取 DB 模型（未迁移 / 桩环境返回 null） */
async function getRuleModel() {
  try {
    const { getModel } = await import('../../../framework/persistence/db/index.js');
    return getModel('notice.NoticeRateRule') || null;
  } catch {
    return null;
  }
}

/** 全部频率规则 */
async function listRules() {
  const Model = await getRuleModel();
  if (!Model) return [];
  const rows = await Model.findAll({ order: [['eventCode', 'ASC']] });
  return rows.map(row => (row.get ? row.get({ plain: true }) : row));
}

/** 保存规则（按事件码 upsert） */
async function saveRule({ eventCode, maxPerDay, enabled = true }) {
  const code = String(eventCode || '').trim();
  if (!code) throw new Error('事件码不能为空');
  const max = Number(maxPerDay);
  if (!Number.isInteger(max) || max < 0) throw new Error('每日上限必须是非负整数');
  // 只给已存在的事件配规则，避免管理页显示"已生效"但永不命中的死配置。
  // 与草稿路径（send-governance.service.js）一致：先对齐动态事件注册表再判存在。
  try {
    const { ensureLoaded, getEvent } = await import('./event-registry.service.js');
    await ensureLoaded();
    if (!getEvent(code)) throw new Error(`未知事件: ${code}`);
  } catch (err) {
    // 注册表模块不可用（老测试桩）时跳过校验，不阻断保存；真正的"未知事件"错误要透传
    if (err.message.startsWith('未知事件:')) throw err;
  }
  const Model = await getRuleModel();
  if (!Model) throw new Error('当前环境不支持频率规则');
  await Model.upsert({ eventCode: code, maxPerDay: max, enabled: Boolean(enabled) });
  const row = await Model.findOne({ where: { eventCode: code } });
  return row.get ? row.get({ plain: true }) : row;
}

/** 删除规则（恢复不限） */
async function removeRule(eventCode) {
  const Model = await getRuleModel();
  if (!Model) return false;
  return (await Model.destroy({ where: { eventCode: String(eventCode || '') } })) > 0;
}

/**
 * 过滤超出频率上限的收件人
 *
 * 一次 IN 查询取回今日所有命中计数，不逐人查库（全员发送时逐人查会退化成 N 次往返）。
 *
 * @param {number[]} userIds 候选收件人
 * @param {string} eventCode 事件码
 * @returns {Promise<{allowed:number[], limited:number[]}>}
 */
async function filterRecipients(userIds, eventCode) {
  const ids = [...new Set(userIds)];
  const Model = await getRuleModel();
  if (!Model) return { allowed: ids, limited: [] };

  const ruleRow = await Model.findOne({ where: { eventCode: String(eventCode || '') } });
  const rule = ruleRow && ruleRow.get ? ruleRow.get({ plain: true }) : ruleRow;
  const max = Number(rule?.maxPerDay || 0);
  if (!rule || rule.enabled === false || !(max > 0) || ids.length === 0) {
    return { allowed: ids, limited: [] };
  }

  try {
    const { getModel } = await import('../../../framework/persistence/db/index.js');
    const DeliveryLog = getModel('notice.NoticeDeliveryLog');
    if (!DeliveryLog) return { allowed: ids, limited: [] };
    // 用 UTC 自然日切分，避免服务器时区不同导致"今天"边界漂移
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const rows = await DeliveryLog.findAll({
      where: {
        eventCode: String(eventCode || ''),
        userId: { [Op.in]: ids },
        status: 'sent',
        createdAt: { [Op.gte]: start }
      },
      attributes: ['userId', 'batchId'],
      raw: true
    });
    /*
     * 按同一次发送计一次，而不是按日志条数：一次发送可能同时走邮件+站内，
     * 失败重发也会再写一条 sent 日志；按条数扣额度会把一次通知算成两三次。
     */
    const batchesByUser = new Map();
    for (const [index, row] of rows.entries()) {
      const id = Number(row.userId);
      if (!batchesByUser.has(id)) batchesByUser.set(id, new Set());
      batchesByUser.get(id).add(row.batchId == null ? `single-${id}-${index}` : String(row.batchId));
    }
    const counts = new Map([...batchesByUser].map(([id, set]) => [id, set.size]));
    const allowed = [];
    const limited = [];
    for (const id of ids) {
      if ((counts.get(id) || 0) >= max) limited.push(id);
      else allowed.push(id);
    }
    return { allowed, limited };
  } catch {
    // 查不到日志就按不限处理：频率控制不能把整批发送变成失败
    return { allowed: ids, limited: [] };
  }
}

export { listRules, saveRule, removeRule, filterRecipients };

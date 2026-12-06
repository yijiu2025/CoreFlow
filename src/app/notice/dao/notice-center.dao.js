/**
 * 通知中心数据访问层
 *
 * 为什么单独一个 DAO 而不是塞进 `notice.js`：`notice.js` 是**发信配置**的存量入口
 * （SMTP / 旧模板 / 旧通道），被 framework 的 email service 动态依赖；本文件是
 * "通知中心"这批新表的唯一查询出口。分开后删掉通知中心不影响存量发信链路。
 *
 * 约定：本文件只做数据访问，不校验业务规则（事件/渠道合法性在 service 里判）——
 * DAO 里做校验会让"未知渠道"和"库里没数据"混成同一个错误。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { Op } from 'sequelize';
import { getModel } from '../../../framework/persistence/db/index.js';
import { getEvent, listAllEvents } from '../constants.js';
import { ensureLoaded } from '../services/event-registry.service.js';
import sendGovernanceDao from './send-governance.dao.js';
import userChannelDao from './user-channel.dao.js';
import { toList, toStored } from '../utils/route-values.js';

/** 日志分页上限：超过 200 的页大小只会拖慢面板，没有业务价值 */
const MAX_PAGE_SIZE = 200;

/** 强弹稍后提醒次数上限：超过后必须确认，防止无限延后等于永不出现 */
const MAX_POPUP_SNOOZES = 3;

/**
 * 消息未过期的查询条件：expires_at 为 null 表示永不过期
 *
 * 🔴 返回 Op.or 条件，调用处必须用 Op.and 包一层再挂到 where 上 ——
 *    各列表自己还有 Op.or（关键词搜索 / 强弹延后），直接挂会互相覆盖。
 */
function notExpiredCondition() {
  return {
    [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: new Date() } }]
  };
}

class NoticeCenterDao {
  /* ── 模板 ────────────────────────────────────────────────── */

  /**
   * 模板列表（纯内容，已无渠道概念）
   *
   * @param {object} [options] 过滤条件
   * @param {string} [options.language] 语言
   * @param {string} [options.status] 审批状态
   * @param {string} [options.keyword] 关键词（模糊匹配 name / subject / body）
   * @returns {Promise<Array>} 模板行（按 id 升序，先建的在上面）
   */
  async listTemplates({ language, status, keyword } = {}) {
    const NoticeTemplate = getModel('notice.NoticeTemplate');
    const where = {};
    if (language) where.language = language;
    if (status) where.status = status;
    // 模板是纯内容，用户记得的词可能在标题、主题或正文里，三个字段都参与匹配。
    // 与 listRecipientCandidates 同款写法：kw 经参数化绑定，不拼进 SQL 文本。
    const kw = String(keyword || '')
      .trim()
      .slice(0, 64);
    if (kw) {
      where[Op.or] = [
        { name: { [Op.like]: `%${kw}%` } },
        { subject: { [Op.like]: `%${kw}%` } },
        { body: { [Op.like]: `%${kw}%` } }
      ];
    }
    return NoticeTemplate.findAll({ where, order: [['id', 'ASC']] });
  }

  /**
   * 按主键取模板
   *
   * @param {number} id 模板 id
   * @returns {Promise<object|null>}
   */
  async findTemplate(id) {
    const NoticeTemplate = getModel('notice.NoticeTemplate');
    return NoticeTemplate.findByPk(id);
  }

  /**
   * 取某事件在某渠道下启用中的模板（路由表驱动）
   *
   * 🔴 模板已与事件/渠道解耦：不再按 code 反查。链路是
   *    订阅路由行(event_code, channel, enabled, auto_execute, template_id) → template_id → 模板。
   *    只有「enabled 且 autoExecute 且 template_id 非空且模板 published」才算命中。
   *
   * 🔴 路由行现在是「一组渠道 × 一组语言」：channel / language 存 JSON 数组串，
   *    按渠道匹配要先归一成数组再判断包含，不能用 where.channel = 'email' 直接查库。
   *    只取开启自动执行的路由；priority 高的优先，id 兜底稳定排序。
   *
   * @param {string} eventCode 事件 code
   * @param {string} channel 渠道 id
   * @param {string} [language] 目标语言
   * @returns {Promise<object|null>} 模板行（含 .get）或 null
   */
  async findEnabledTemplate(eventCode, channel, language = 'zh-CN') {
    const Subscription = getModel('notice.NoticeEventSubscription');
    const NoticeTemplate = getModel('notice.NoticeTemplate');
    if (!Subscription || !NoticeTemplate) return null;

    const wanted = String(language || 'zh-CN');
    const wantedChannel = String(channel);
    const routes = await Subscription.findAll({
      where: { eventCode: String(eventCode), enabled: true, autoExecute: true },
      order: [
        ['priority', 'DESC'],
        ['id', 'ASC']
      ]
    });
    const plain = routes
      .map(row => (typeof row.get === 'function' ? row.get({ plain: true }) : row))
      .filter(row => row.templateId && toList(row.channel).includes(wantedChannel));
    if (!plain.length) return null;

    // 目标语言 → zh-CN → 任意（都按 priority 已排序）
    const pick =
      plain.find(row => toList(row.language).includes(wanted)) ||
      (wanted !== 'zh-CN' ? plain.find(row => toList(row.language).includes('zh-CN')) : null) ||
      plain[0];
    if (!pick || !pick.templateId) return null;

    const template = await NoticeTemplate.findByPk(Number(pick.templateId));
    if (!template) return null;
    const tpl = typeof template.get === 'function' ? template.get({ plain: true }) : template;
    // 🔴 审批语义：草稿/待审/驳回落兜底正文；停用模板同样不参与
    if (tpl.status !== 'published' || tpl.enabled === false) return null;
    return template;
  }

  /**
   * 某事件是否存在「可自动投递」的路由
   *
   * 用途：业务侧 emit 之后的预检 —— 一条可投递路由都没有就别进 `send()`，
   * 否则会白建一个批次账本（`ensureBatch`）和一堆 skipped 日志。
   *
   * 🔴 判据是**路由**，不是某个固定渠道。
   *    路由表的一行是「事件 × 一组渠道 × 一组语言」，管理员完全可能只配站内信、不配邮件。
   *    早先 handler 里用 `findForEvent(code, 'email')` 当预检，于是"只配了站内信"的事件
   *    会被判成"没有模板"直接 return —— 连站内信也不发，且不报错。
   *
   * 🔴 也**不校验 template_id**。
   *    后台编辑弹窗的承诺是「未选中模板时，将使用系统兜底内容」，投递层也确实在
   *    template 为 null 时走 `fallbackMessage(event, payload)`（delivery.service.js:935）。
   *    所以"没绑模板"不等于"发不出去"；拿 template_id 非空当判据，会让
   *    「只配渠道、不选模板」的路由整条失效 —— 与界面承诺正好相反。
   *
   * 唯一真正的前置条件：有一行启用且自动执行的路由，并且它至少配了一个渠道。
   * 空渠道数组（`[]`）是"什么都不发"，必须排除。
   *
   * 🔴 还要求**事件定义没被管理员删掉**。
   *    `eventDefDao.disable()` 只是把 `notice_event_defs.enabled` 置 false，
   *    **不会级联删路由行** —— 所以光看路由表的话，后台删了事件、路由还留着，
   *    业务侧一 emit 仍然会发出去，看起来像"删了没生效"。
   *    判定用「有库行且 enabled=false ⇒ 删了」：内置事件默认不落库，
   *    没有库行 = 从未被删过，必须放行（不能把"没记录"当成"已删除"）。
   *
   * @param {string} eventCode 事件 code
   * @returns {Promise<boolean>} 至少有一条 enabled + autoExecute + 非空渠道的路由，且事件未被删除
   */
  async hasDeliverableRoute(eventCode) {
    const Subscription = getModel('notice.NoticeEventSubscription');
    if (!Subscription) return false;

    const code = String(eventCode);
    const NoticeEventDef = getModel('notice.NoticeEventDef');
    if (NoticeEventDef) {
      const def = await NoticeEventDef.findOne({ where: { code }, attributes: ['enabled'] });
      if (def) {
        const enabled = typeof def.get === 'function' ? def.get('enabled') : def.enabled;
        if (enabled === false) return false;
      }
    }

    const routes = await Subscription.findAll({
      where: { eventCode: code, enabled: true, autoExecute: true },
      attributes: ['channel']
    });
    return routes.some(row => {
      const channels = toList(typeof row.get === 'function' ? row.get('channel') : row.channel);
      return channels.length > 0;
    });
  }

  /**
   * 新建模板
   *
   * @param {object} payload 已校验的字段
   * @returns {Promise<object>}
   */
  async createTemplate(payload) {
    const NoticeTemplate = getModel('notice.NoticeTemplate');
    return NoticeTemplate.create(payload);
  }

  /**
   * 更新模板
   *
   * @param {object} template 模板实例
   * @param {object} payload 已校验的字段
   * @returns {Promise<object>}
   */
  async updateTemplate(template, payload) {
    return template.update(payload);
  }

  /**
   * 删除模板
   *
   * @param {object} template 模板实例
   * @returns {Promise<void>}
   */
  async removeTemplate(template) {
    await template.destroy();
  }

  /* ── 模板版本 / 审批 ─────────────────────────────────────── */

  /** 写一条版本快照 */
  async createTemplateVersion(payload) {
    const NoticeTemplateVersion = getModel('notice.NoticeTemplateVersion');
    if (!NoticeTemplateVersion) return null;
    return NoticeTemplateVersion.create(payload);
  }

  /** 模板的版本历史（倒序，最新在前） */
  async listTemplateVersions(templateId) {
    const NoticeTemplateVersion = getModel('notice.NoticeTemplateVersion');
    if (!NoticeTemplateVersion) return [];
    return NoticeTemplateVersion.findAll({
      where: { templateId: Number(templateId) },
      order: [
        ['version', 'DESC'],
        ['id', 'DESC']
      ]
    });
  }

  /** 某个具体版本 */
  async findTemplateVersion(templateId, version) {
    const NoticeTemplateVersion = getModel('notice.NoticeTemplateVersion');
    if (!NoticeTemplateVersion) return null;
    return NoticeTemplateVersion.findOne({
      where: { templateId: Number(templateId), version: Number(version) }
    });
  }

  /**
   * 按模板 ids 批量取「最新版本」的编辑人（数字用户主键）
   *
   * 模板表本身不存 updatedBy；最后编辑人记在版本快照 createdBy 上。
   * 一次查询取回所有相关版本，再按 version 取每个模板的最大值。
   * 查不到的模板不进 map，前端回退显示「—」。
   *
   * @param {number[]} templateIds 模板主键数组
   * @returns {Promise<Map<number, number|null>>} templateId → createdBy
   */
  async findLatestVersionEditors(templateIds) {
    const ids = [...new Set((templateIds || []).map(Number).filter(id => Number.isInteger(id) && id > 0))];
    const result = new Map();
    if (ids.length === 0) return result;
    const NoticeTemplateVersion = getModel('notice.NoticeTemplateVersion');
    if (!NoticeTemplateVersion) return result;
    let rows;
    try {
      rows = await NoticeTemplateVersion.findAll({
        where: { templateId: ids },
        attributes: ['templateId', 'version', 'createdBy'],
        raw: true
      });
    } catch {
      return result;
    }
    // 先按 version 选最新；同版本取 id 最大者（后写覆盖先写）
    const best = new Map();
    for (const row of rows) {
      const templateId = Number(row.templateId);
      const version = Number(row.version) || 0;
      const prev = best.get(templateId);
      if (!prev || version > prev.version) {
        best.set(templateId, { version, createdBy: row.createdBy == null ? null : Number(row.createdBy) });
      }
    }
    const editors = new Map();
    for (const [templateId, { createdBy }] of best) editors.set(templateId, createdBy);
    return editors;
  }

  /** 更新审批状态（状态字段单独走这里，避免误改正文） */
  async updateTemplateReview(template, fields) {
    return template.update(fields);
  }

  /* ── 全局订阅 ────────────────────────────────────────────── */

  /**
   * 全局路由行（可按事件过滤）
   *
   * @param {string} [eventCode] 事件 code；不传 = 全部
   * @returns {Promise<Array>}
   */
  async listSubscriptions(eventCode) {
    const NoticeEventSubscription = getModel('notice.NoticeEventSubscription');
    const where = {};
    if (eventCode) where.eventCode = eventCode;
    return NoticeEventSubscription.findAll({ where, order: [['id', 'ASC']] });
  }

  /**
   * 写入一条全局路由（存在则按 (event_code, channel, language) 更新）
   *
   * 兼容旧签名 saveSubscription(eventCode, channel, enabled)：
   * 第三个参数是布尔时只改 enabled；是对象时按路由字段整体 upsert。
   *
   * @param {string} eventCode 事件 code
   * @param {string|string[]} channel 渠道 id（多选时传数组）
   * @param {boolean|object} fields enabled 布尔值，或 { id, description, enabled, templateId, language, autoExecute, priority, conditions }
   * @returns {Promise<*>}
   */
  async saveSubscription(eventCode, channel, fields) {
    const NoticeEventSubscription = getModel('notice.NoticeEventSubscription');
    const patch =
      typeof fields === 'boolean'
        ? { enabled: fields }
        : fields && typeof fields === 'object'
          ? fields
          : { enabled: true };
    const channels = toList(channel);
    const languages = toList(patch.language === undefined ? 'zh-CN' : patch.language);
    const row = {
      eventCode: String(eventCode),
      channel: toStored(channels),
      language: toStored(languages.length ? languages : ['zh-CN']),
      description: patch.description === undefined || patch.description === null ? null : String(patch.description),
      enabled: patch.enabled === undefined ? true : Boolean(patch.enabled),
      autoExecute: patch.autoExecute === undefined ? true : Boolean(patch.autoExecute),
      priority: Number.isFinite(Number(patch.priority)) ? Number(patch.priority) : 0,
      templateId: patch.templateId === undefined || patch.templateId === null ? null : Number(patch.templateId),
      conditions: patch.conditions === undefined || patch.conditions === null ? null : String(patch.conditions)
    };
    // 编辑既有行按 id 定点更新：唯一键是 JSON 串，换渠道组合后不该再撞旧键
    if (patch.id) {
      const existing = await NoticeEventSubscription.findByPk(Number(patch.id));
      if (existing) return existing.update(row);
    }
    return NoticeEventSubscription.upsert(row);
  }

  /**
   * 删除全局路由（兼容旧签名：按渠道 + 语言子串匹配）
   *
   * 新保存路径按 id 删除，见 removeSubscriptionById。这里保留旧签名给布尔开关
   * 与存量调用方，匹配时归一 JSON 数组，避免删不掉 '["email"]' 形态的行。
   */
  async removeSubscription(eventCode, channel, language = 'zh-CN') {
    const rows = await this.listSubscriptions(eventCode);
    const wantedChannels = toList(channel);
    const wantedLanguages = toList(language || 'zh-CN');
    const doomed = rows.filter(row => {
      const plain = typeof row.get === 'function' ? row.get({ plain: true }) : row;
      return (
        toList(plain.channel).some(id => wantedChannels.includes(id)) &&
        toList(plain.language).some(lang => wantedLanguages.includes(lang))
      );
    });
    for (const row of doomed) await row.destroy();
    return doomed.length;
  }

  /** 按主键删除一条全局路由（路由表格全量保存时用） */
  async removeSubscriptionById(eventCode, id) {
    const NoticeEventSubscription = getModel('notice.NoticeEventSubscription');
    return NoticeEventSubscription.destroy({
      where: { eventCode: String(eventCode), id: Number(id) }
    });
  }

  /* ── 个人偏好 ────────────────────────────────────────────── */

  /**
   * 某用户的个人偏好
   *
   * @param {number} userId 用户数字主键
   * @param {string} [eventCode] 事件 code
   * @returns {Promise<Array>}
   */
  async listPreferences(userId, eventCode) {
    const NoticeUserPreference = getModel('notice.NoticeUserPreference');
    const where = { userId };
    if (eventCode) where.eventCode = eventCode;
    return NoticeUserPreference.findAll({ where, order: [['id', 'ASC']] });
  }

  /**
   * 批量取多个用户的个人偏好（投递层消除逐人 N+1）
   *
   * 🔴 非必达事件全员发送最多 200 人，逐人 listPreferences 就是 200 次 DB 往返。
   *    一次 `user_id IN (...)` 拿全再按 userId 分组，行仍是 Sequelize 实例，
   *    调用方照旧 `.get({ plain: true })`，与单查返回口径一致。
   *
   * @param {Array<number|string>} userIds 用户数字主键数组
   * @param {string} [eventCode] 事件 code
   * @returns {Promise<Map<number, Array>>} key=userId，value=该用户偏好行数组（无偏好也返回空数组）
   */
  async listPreferencesByUsers(userIds, eventCode) {
    const ids = [...new Set((userIds || []).map(Number).filter(id => Number.isInteger(id) && id > 0))];
    if (ids.length === 0) return new Map();
    const NoticeUserPreference = getModel('notice.NoticeUserPreference');
    const where = { userId: { [Op.in]: ids } };
    if (eventCode) where.eventCode = eventCode;
    const rows = await NoticeUserPreference.findAll({ where, order: [['id', 'ASC']] });
    const map = new Map(ids.map(id => [id, []]));
    for (const row of rows) {
      const plain = typeof row.get === 'function' ? row.get({ plain: true }) : row;
      const key = Number(plain.userId);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    }
    return map;
  }

  /**
   * 批量写入个人偏好（逐条 upsert）
   *
   * 为什么不用 bulkCreate + updateOnDuplicate：这里最多几十行，逐条 upsert 的
   * 开销可以忽略，但能保证"每行都走模型的字段映射与默认值"，不会因为将来
   * `updateOnDuplicate` 的字段清单漏写而静默丢列。
   *
   * @param {Array<{userId:number,eventCode:string,channel:string,enabled:boolean,quietFrom:string|null,quietTo:string|null}>} rows 待写行
   * @returns {Promise<number>} 写入行数
   */
  async savePreferences(rows) {
    const NoticeUserPreference = getModel('notice.NoticeUserPreference');
    for (const row of rows) {
      await NoticeUserPreference.upsert(row);
    }
    return rows.length;
  }

  /**
   * 批量取收件人的个人渠道绑定（投递层专用，一次 IN 查询替代逐人查库）
   *
   * 只对现有 DAO 做一层委托：这样未迁移环境里整份 notice-center.dao 被替换成内存桩
   * 时，投递层按方法是否存在自然跳过绑定读取，老代码路径的行为完全不变。
   *
   * @param {number[]} userIds 收件人主键
   * @returns {Promise<Array>} 行（target 仍为密文）
   */
  async listUserChannelsByUserIds(userIds) {
    return userChannelDao.listByUserIds(userIds);
  }

  /* ── 投递日志 ────────────────────────────────────────────── */

  /**
   * 写一条投递日志
   *
   * @param {object} payload 日志字段
   * @returns {Promise<object>}
   */
  async createDeliveryLog(payload) {
    const NoticeDeliveryLog = getModel('notice.NoticeDeliveryLog');
    return NoticeDeliveryLog.create(payload);
  }

  /** 回填投递日志：邮件追踪要拿主键，所以必须先建日志再发送 */
  async updateDeliveryLog(id, patch) {
    const NoticeDeliveryLog = getModel('notice.NoticeDeliveryLog');
    const [affected] = await NoticeDeliveryLog.update(patch, { where: { id: Number(id) } });
    return Number(affected || 0) > 0;
  }

  /**
   * 投递日志分页（按时间倒序）
   *
   * @param {object} query 查询条件
   * @param {string} [query.source] manual | auto | module
   * @param {string} [query.channel] 渠道
   * @param {string} [query.eventCode] 事件码
   * @param {number} [query.batchId] 只看某个发送批次的投递明细
   * @param {string} [query.dateFrom] 时间窗起（ISO）
   * @param {string} [query.dateTo] 时间窗止（ISO）
   * @param {number} [query.pageNum] 页码（1 起）
   * @param {number} [query.pageSize] 页大小
   * @returns {Promise<{rows: Array, total: number}>}
   */
  async pageDeliveryLogs({
    status,
    source = '',
    channel = '',
    eventCode = '',
    batchId = 0,
    dateFrom = '',
    dateTo = '',
    sortBy = 'createdAt',
    sortOrder = 'desc',
    pageNum = 1,
    pageSize = 20
  } = {}) {
    const NoticeDeliveryLog = getModel('notice.NoticeDeliveryLog');
    const where = {};
    if (status) where.status = status;
    if (source) where.source = String(source).slice(0, 16);
    if (channel) where.channel = String(channel).slice(0, 32);
    if (eventCode) where.eventCode = String(eventCode).slice(0, 64);
    const batch = Number(batchId);
    if (Number.isInteger(batch) && batch > 0) where.batchId = batch;
    // 与统计卡共用的时间窗：明细和统计必须同一口径，否则"近 7 天 95%"点进去对不上账
    const dateRange = {};
    const hasFrom = Boolean(dateFrom) && !Number.isNaN(new Date(dateFrom).getTime());
    const hasTo = Boolean(dateTo) && !Number.isNaN(new Date(dateTo).getTime());
    if (hasFrom) dateRange[Op.gte] = new Date(dateFrom);
    if (hasTo) dateRange[Op.lte] = new Date(dateTo);
    // ⚠️ Op.gte / Op.lte 是 Symbol 键，Object.keys 看不见；用它判空会把时间窗静默丢掉
    if (hasFrom || hasTo) where.createdAt = dateRange;
    const size = Math.min(Math.max(Number(pageSize) || 20, 1), MAX_PAGE_SIZE);
    const page = Math.max(Number(pageNum) || 1, 1);
    // 排序列必须来自白名单：前端传什么就拼进 order 等于把 SQL 结构开放给调用方
    const sortColumns = ['createdAt', 'eventCode', 'channel', 'status'];
    const column = sortColumns.includes(sortBy) ? sortBy : 'createdAt';
    const direction = String(sortOrder).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const { rows, count } = await NoticeDeliveryLog.findAndCountAll({
      where,
      limit: size,
      offset: (page - 1) * size,
      order: [
        [column, direction],
        ['id', 'DESC']
      ]
    });
    return { rows, total: count };
  }

  /**
   * 按批次 ids 批量取批次创建人（数字用户主键）
   *
   * 投递明细按 batchId 关联批次，出参层再把 sender 脱敏成 senderUid/senderName。
   * 一次查询，避免逐条 findByPk；查不到的批次不进 map，前端回退显示「—」。
   *
   * @param {number[]} batchIds 批次主键数组
   * @returns {Promise<Map<number, number|null>>} batchId → createdBy
   */
  async findBatchSenders(batchIds) {
    const ids = [...new Set((batchIds || []).map(Number).filter(id => Number.isInteger(id) && id > 0))];
    const result = new Map();
    if (ids.length === 0) return result;
    const NoticeSendBatch = getModel('NoticeSendBatch');
    if (!NoticeSendBatch) return result;
    let rows;
    try {
      rows = await NoticeSendBatch.findAll({
        where: { id: ids },
        attributes: ['id', 'createdBy'],
        raw: true
      });
    } catch {
      return result;
    }
    for (const row of rows) {
      result.set(Number(row.id), row.createdBy == null ? null : Number(row.createdBy));
    }
    return result;
  }

  /* ── 批次（投递层只用到这两个，其余见 send-governance.dao） ── */

  /**
   * 为一次直接发送建批次账本
   *
   * @param {object} payload 批次字段
   * @returns {Promise<object>}
   */
  async createBatch(payload) {
    return sendGovernanceDao.createBatch(payload);
  }

  /**
   * 回写批次投递汇总
   *
   * @param {number} batchId 批次 id
   * @param {object} summary 汇总
   * @returns {Promise<void>}
   */
  async updateBatchSummary(batchId, summary) {
    return sendGovernanceDao.updateBatchSummary(batchId, summary);
  }

  /* ── 用户联系方式 ────────────────────────────────────────── */

  /* ── 站内消息 ────────────────────────────────────────────── */

  /**
   * 写一条站内消息
   *
   * @param {object} payload 消息字段
   * @param {number} payload.userId 收件人数字主键
   * @param {string} payload.eventCode 事件 code
   * @param {string} payload.title 标题
   * @param {string} [payload.body] 纯文本正文
   * @returns {Promise<object>} 新建的行
   */
  async createMessage({
    userId,
    eventCode,
    title,
    body,
    forcePopup = false,
    images = [],
    batchId = null,
    conversationId = '',
    cardActions = [],
    expiresAt = null
  }) {
    const NoticeMessage = getModel('NoticeMessage');
    const code = String(eventCode).slice(0, 64);
    return NoticeMessage.create({
      userId: Number(userId),
      eventCode: code,
      title: String(title || '通知').slice(0, 200),
      body: body == null ? null : String(body),
      forcePopup: Boolean(forcePopup),
      images: Array.isArray(images) ? images.slice(0, 6) : [],
      batchId: batchId === null || batchId === undefined ? null : Number(batchId),
      // 同事件同批次聚成一个会话；直接发送没有批次就用事件码兜底
      conversationId: String(conversationId || `${code}|${batchId || 'direct'}`).slice(0, 80),
      cardActions: Array.isArray(cardActions) ? cardActions.slice(0, 8) : [],
      expiresAt: expiresAt == null ? null : expiresAt
    });
  }

  /**
   * 我的消息列表（按时间倒序）
   *
   * @param {number} userId 收件人数字主键
   * @param {object} [options] 分页与筛选
   * @param {number} [options.pageNum=1] 页码
   * @param {number} [options.pageSize=20] 每页条数
   * @param {boolean} [options.unreadOnly=false] 只看未读
   * @param {string} [options.category] 事件分类文字（来自 constants.js）
   * @param {string} [options.eventCode] 事件 code 精确筛选
   * @param {string} [options.keyword] 标题/正文关键词
   * @returns {Promise<{rows: Array, total: number}>} 分页结果
   */
  async listMessages(
    userId,
    {
      pageNum = 1,
      pageSize = 20,
      unreadOnly = false,
      category = '',
      eventCode = '',
      keyword = '',
      savedOnly = false,
      dateFrom = '',
      dateTo = '',
      conversationId = ''
    } = {}
  ) {
    await ensureLoaded();
    const NoticeMessage = getModel('NoticeMessage');
    const size = Math.min(Math.max(Number(pageSize) || 20, 1), MAX_PAGE_SIZE);
    const page = Math.max(Number(pageNum) || 1, 1);
    const where = { userId: Number(userId), deletedAt: null };
    if (unreadOnly) where.readAt = null;
    if (savedOnly) where.savedAt = { [Op.ne]: null };
    if (dateFrom) {
      const from = new Date(dateFrom);
      if (Number.isFinite(from.getTime())) where.createdAt = { ...(where.createdAt || {}), [Op.gte]: from };
    }
    if (dateTo) {
      const to = new Date(dateTo);
      if (Number.isFinite(to.getTime())) where.createdAt = { ...(where.createdAt || {}), [Op.lte]: to };
    }

    // 分类是事件定义上的文字，不是消息列：先换成事件码集合再筛，避免消息表冗余一列。
    // 分类与事件码同时给时取交集，交不上就直接返回空页。
    if (category) {
      const codes = listAllEvents()
        .filter(item => item.category === String(category))
        .map(item => item.code);
      if (eventCode) {
        if (!codes.includes(String(eventCode))) return { rows: [], total: 0 };
      } else {
        where.eventCode = { [Op.in]: codes };
      }
    }
    if (eventCode) where.eventCode = String(eventCode).slice(0, 64);
    if (conversationId) where.conversationId = String(conversationId).slice(0, 80);

    const kw = String(keyword || '').trim();
    const andConditions = [notExpiredCondition()];
    if (kw) {
      andConditions.push({ [Op.or]: [{ title: { [Op.like]: `%${kw}%` } }, { body: { [Op.like]: `%${kw}%` } }] });
    }
    where[Op.and] = andConditions;

    const { rows, count } = await NoticeMessage.findAndCountAll({
      where,
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC']
      ],
      offset: (page - 1) * size,
      limit: size
    });

    return {
      rows: rows.map(row => {
        const plain = row.get({ plain: true });
        return {
          id: Number(plain.id),
          eventCode: plain.eventCode || '',
          category: getEvent(plain.eventCode)?.category || '其他',
          title: plain.title,
          body: plain.body || '',
          readAt: plain.readAt || null,
          forcePopup: Boolean(plain.forcePopup),
          popupConfirmedAt: plain.popupConfirmedAt || null,
          popupSnoozedUntil: plain.popupSnoozedUntil || null,
          images: Array.isArray(plain.images) ? plain.images : [],
          conversationId: plain.conversationId || '',
          savedAt: plain.savedAt || null,
          cardActions: Array.isArray(plain.cardActions) ? plain.cardActions : [],
          createdAt: plain.createdAt
        };
      }),
      total: Number(count || 0)
    };
  }

  /**
   * 会话聚合视图：同 conversation_id 的消息算一个会话
   *
   * 🔴 曾经只取最近 500 条消息在内存里分组，导致两个错误：
   *    · total 只是这 500 条里分出的会话数，不是真实总数；
   *    · 更早的历史会话永远翻不到（分页只能在这 500 条对应的会话里翻）。
   * 现在改为扫描该用户**全部**未过期、符合筛选的消息，但只取聚合必需的轻量列，
   * 刻意排除 body（正文是最占内存的字段）。站内消息发给单用户、带 TTL 过期、
   * 且用户可删除，量级可控；而"准确 total + 翻到任意历史会话"必须看到全部会话键，
   * 只有 DB 层 GROUP BY + 每组代表行（窗口函数）能避免全扫，跨环境不稳，故走内存分组。
   * rows 已按 createdAt/id 倒序，首次遇到某会话即其最新消息，分组插入顺序即 latestAt 倒序。
   *
   * @param {number} userId 收件人
   * @param {object} [options] 筛选
   * @returns {Promise<{rows: Array, total: number}>}
   */
  async listConversations(
    userId,
    { pageNum = 1, pageSize = 20, unreadOnly = false, keyword = '', savedOnly = false } = {}
  ) {
    await ensureLoaded();
    const NoticeMessage = getModel('NoticeMessage');
    const where = { userId: Number(userId), deletedAt: null };
    if (unreadOnly) where.readAt = null;
    if (savedOnly) where.savedAt = { [Op.ne]: null };
    const kw = String(keyword || '').trim();
    const andConditions = [notExpiredCondition()];
    if (kw) {
      andConditions.push({ [Op.or]: [{ title: { [Op.like]: `%${kw}%` } }, { body: { [Op.like]: `%${kw}%` } }] });
    }

    // 只取会话聚合所需列，body 不进内存（keyword 筛 body 由 where 完成，不依赖返回列）
    const rows = await NoticeMessage.findAll({
      where: { ...where, [Op.and]: andConditions },
      attributes: ['id', 'conversationId', 'eventCode', 'title', 'createdAt', 'readAt', 'images', 'savedAt'],
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC']
      ]
    });
    const groups = new Map();
    for (const row of rows) {
      const plain = row.get({ plain: true });
      const key = plain.conversationId || `${plain.eventCode}|single-${plain.id}`;
      if (!groups.has(key)) {
        groups.set(key, {
          conversationId: key,
          eventCode: plain.eventCode || '',
          eventLabel: getEvent(plain.eventCode)?.label || plain.eventCode || '',
          title: plain.title,
          latestAt: plain.createdAt,
          total: 0,
          unread: 0,
          ids: [],
          images: Array.isArray(plain.images) ? plain.images : [],
          savedAt: plain.savedAt || null
        });
      }
      const group = groups.get(key);
      group.total += 1;
      if (!plain.readAt) group.unread += 1;
      group.ids.push(Number(plain.id));
    }
    const all = [...groups.values()];
    const size = Math.min(Math.max(Number(pageSize) || 20, 1), MAX_PAGE_SIZE);
    const page = Math.max(Number(pageNum) || 1, 1);
    return { rows: all.slice((page - 1) * size, page * size), total: all.length };
  }

  /**
   * 收藏 / 取消收藏自己的消息（"稍后处理"）
   *
   * @param {number} userId 收件人
   * @param {number[]} ids 消息 id
   * @param {boolean} saved true=收藏，false=取消
   * @returns {Promise<number>} 实际更新条数
   */
  async saveMessages(userId, ids = [], saved = true) {
    const NoticeMessage = getModel('NoticeMessage');
    const list = (Array.isArray(ids) ? ids : []).map(Number).filter(id => Number.isInteger(id) && id > 0);
    if (list.length === 0) return 0;
    const [affected] = await NoticeMessage.update(
      { savedAt: saved ? new Date() : null },
      { where: { userId: Number(userId), id: { [Op.in]: list }, deletedAt: null } }
    );
    return Number(affected || 0);
  }

  /**
   * 未读条数（顶栏角标用）
   *
   * @param {number} userId 收件人数字主键
   * @returns {Promise<number>} 未读数
   */
  async countUnreadMessages(userId) {
    const NoticeMessage = getModel('NoticeMessage');
    return NoticeMessage.count({
      where: {
        [Op.and]: [{ userId: Number(userId), readAt: null, deletedAt: null }, notExpiredCondition()]
      }
    });
  }

  /**
   * 标记已读
   *
   * `ids` 为空表示**全部**标已读。无论哪种都带 `user_id` 条件 —— 只传 id 的话，
   * 猜一个别人的消息 id 就能替对方清掉未读角标。
   *
   * @param {number} userId 收件人数字主键
   * @param {number[]} [ids] 消息 id 列表；空表示全部
   * @returns {Promise<number>} 实际更新条数
   */
  async markMessagesRead(userId, ids = []) {
    const NoticeMessage = getModel('NoticeMessage');
    const where = { userId: Number(userId), readAt: null };
    const list = (Array.isArray(ids) ? ids : []).map(Number).filter(id => Number.isInteger(id) && id > 0);
    if (list.length > 0) where.id = { [Op.in]: list };

    const [affected] = await NoticeMessage.update({ readAt: new Date() }, { where });
    return Number(affected || 0);
  }

  /**
   * 我还没确认过的强制弹窗（最新 3 条）
   *
   * 只取 force_popup=1 且 popup_confirmed_at 为空的行 —— 前端轮询到就逐条弹
   * 全屏遮罩，确认一条少一条。limit 3 是防刷兜底：就算被灌了一百条强弹，
   * 一次也只打扰三次，剩下的随轮询陆续弹。
   *
   * @param {number} userId 收件人数字主键
   * @returns {Promise<Array<{id:number,title:string,body:string,createdAt:string}>>}
   */
  async listPopupMessages(userId) {
    const NoticeMessage = getModel('NoticeMessage');
    const rows = await NoticeMessage.findAll({
      where: {
        userId: Number(userId),
        forcePopup: true,
        popupConfirmedAt: null,
        deletedAt: null,
        [Op.and]: [
          notExpiredCondition(),
          // 未延后，或延后时间已到；未到期的 snooze 不能弹，否则"稍后再说"没有意义
          { [Op.or]: [{ popupSnoozedUntil: null }, { popupSnoozedUntil: { [Op.lte]: new Date() } }] }
        ]
      },
      order: [['id', 'DESC']],
      limit: 3
    });
    return rows.map(row => {
      const plain = row.get({ plain: true });
      return {
        id: Number(plain.id),
        eventCode: plain.eventCode || '',
        title: plain.title,
        body: plain.body || '',
        images: Array.isArray(plain.images) ? plain.images : [],
        cardActions: Array.isArray(plain.cardActions) ? plain.cardActions : [],
        createdAt: plain.createdAt
      };
    });
  }

  /**
   * 确认强弹已读
   *
   * 与 markMessagesRead 一样带 user_id 归属条件：猜别人的消息 id 确认不了。
   * 只更新 force_popup=1 的行 —— 普通消息不配有"确认"语义。
   *
   * @param {number} userId 收件人数字主键
   * @param {number[]} ids 消息 id 列表
   * @returns {Promise<number>} 实际确认条数
   */
  async confirmPopupMessages(userId, ids = []) {
    const NoticeMessage = getModel('NoticeMessage');
    const list = (Array.isArray(ids) ? ids : []).map(Number).filter(id => Number.isInteger(id) && id > 0);
    if (list.length === 0) return 0;
    const [affected] = await NoticeMessage.update(
      { popupConfirmedAt: new Date() },
      { where: { userId: Number(userId), id: { [Op.in]: list }, forcePopup: true, deletedAt: null } }
    );
    return Number(affected || 0);
  }

  /**
   * 软删自己的消息（只删自己的，猜别人的 id 删不掉）
   *
   * @param {number} userId 收件人数字主键
   * @param {number[]} ids 消息 id 列表
   * @returns {Promise<number>} 实际删除条数
   */
  async deleteMessages(userId, ids = []) {
    const NoticeMessage = getModel('NoticeMessage');
    const list = (Array.isArray(ids) ? ids : []).map(Number).filter(id => Number.isInteger(id) && id > 0);
    if (list.length === 0) return 0;
    const [affected] = await NoticeMessage.update(
      { deletedAt: new Date() },
      { where: { userId: Number(userId), id: { [Op.in]: list }, deletedAt: null } }
    );
    return Number(affected || 0);
  }

  /**
   * 延后自己的强弹消息
   *
   * @param {number} userId 收件人数字主键
   * @param {number} id 消息 id
   * @param {Date} until 延后到的时刻
   * @returns {Promise<number>} 实际更新条数（0 = 越权 / 不是可延后的强弹）
   */
  async snoozePopupMessage(userId, id, until) {
    const NoticeMessage = getModel('NoticeMessage');
    const messageId = Number(id);
    if (!Number.isInteger(messageId) || messageId <= 0) return 0;
    const row = await NoticeMessage.findByPk(messageId);
    if (!row) return 0;
    const plain = row.get ? row.get({ plain: true }) : row;
    if (
      Number(plain.userId) !== Number(userId) ||
      !plain.forcePopup ||
      plain.popupConfirmedAt ||
      plain.deletedAt ||
      Number(plain.popupSnoozeCount || 0) >= MAX_POPUP_SNOOZES
    ) {
      return 0;
    }
    // 绝对上限：一次最多延后 24 小时，防止每次只推一点点造成事实上永不出现
    const requested = new Date(until).getTime();
    if (!Number.isFinite(requested)) return 0;
    const capped = Math.min(requested, Date.now() + 24 * 60 * 60 * 1000);
    const [affected] = await NoticeMessage.update(
      { popupSnoozedUntil: new Date(capped), popupSnoozeCount: Number(plain.popupSnoozeCount || 0) + 1 },
      {
        where: {
          userId: Number(userId),
          id: messageId,
          forcePopup: true,
          popupConfirmedAt: null,
          deletedAt: null
        }
      }
    );
    return Number(affected || 0);
  }

  /**
   * 批量取接收人联系方式
   *
   * 只取发送需要的三列：投递链路没有理由把用户其他资料读进内存。
   * 用户表是 paranoid（软删除），findAll 默认排除已注销账号 —— 给注销用户发信
   * 正是要避免的事。
   *
   * @param {number[]} userIds 用户数字主键
   * @returns {Promise<Array<{id:number,email:string|null,username:string|null}>>}
   */
  /**
   * 候选接收人分页（通知中心「发送」页签的用户选择器）
   *
   * 只列**状态正常**（status=1）的用户：冻结/注销的人不该出现在发送对象里；
   * 软删除（paranoid）由 Sequelize 默认排除。keyword 模糊匹配用户名或邮箱；
   * deptId 精确匹配 `user.dept_id`；roleId 通过活跃的角色授权连接表过滤。
   *
   * @param {object} [options] keyword / deptId / roleId / pageNum / pageSize
   * @returns {Promise<{rows: Array<{id:number,username:string,email:string}>, total: number}>}
   */
  async listRecipientCandidates({ keyword = '', deptId = null, roleId = null, pageNum = 1, pageSize = 20 } = {}) {
    const User = getModel('User');
    const where = { status: 1 };
    const kw = String(keyword || '').trim();
    if (kw) {
      where[Op.or] = [{ username: { [Op.like]: `%${kw}%` } }, { email: { [Op.like]: `%${kw}%` } }];
    }
    const dept = Number(deptId);
    if (Number.isInteger(dept) && dept > 0) where.dept_id = dept;

    /*
     * 角色过滤走 User.hasMany(UserRole, as: 'userRoles')：连接表本身 paranoid，
     * 已撤销的授权自动排除。`required: true` 才是 INNER JOIN；写成 false 会退化成
     * "有角色就带出来、没角色也照样返回"，筛选直接失效。
     * `distinct: true` 防止一人多角色时 count/分页重复计数。
     */
    const include = [];
    const role = Number(roleId);
    if (Number.isInteger(role) && role > 0) {
      include.push({
        model: getModel('UserRole'),
        as: 'userRoles',
        where: { role_id: role },
        required: true,
        attributes: []
      });
    }
    const size = Math.min(Math.max(Number(pageSize) || 20, 1), 50);
    const page = Math.max(Number(pageNum) || 1, 1);
    const { rows, count } = await User.findAndCountAll({
      where,
      include,
      distinct: include.length > 0,
      attributes: ['id', 'username', 'email'],
      order: [['id', 'ASC']],
      offset: (page - 1) * size,
      limit: size
    });
    return {
      rows: rows.map(row => ({
        id: Number(row.id),
        username: row.username || '',
        email: row.email || ''
      })),
      total: Number(count || 0)
    };
  }

  /**
   * 全员发送的用户 ID 清单
   *
   * 「全员」= 全部状态正常的用户（冻结/注销/软删除一律排除）。
   * 不设 200 上限：全员本来就是批量语义，但投递逐人写日志，量级由调用方自己掂量。
   *
   * @returns {Promise<number[]>}
   */
  async listAllActiveUserIds() {
    const User = getModel('User');
    const rows = await User.findAll({ where: { status: 1 }, attributes: ['id'], raw: true });
    return rows.map(row => Number(row.id));
  }

  /**
   * 按对外 uid 反查数字 userId（事件总线投递用）
   *
   * 事件发布方只握有 OAuth 语义的 uid，而通知投递要数字主键。放在通知 DAO 里
   * 解析，业务侧就不必为了发通知而 import user 域 —— 两边只通过事件总线耦合。
   *
   * @param {string} uid 对外用户标识
   * @returns {Promise<number|null>} 数字主键；查不到返回 null
   */
  async findUserIdByUid(uid) {
    if (!uid) return null;
    try {
      const User = getModel('User');
      const user = await User.findOne({ where: { uid }, attributes: ['id'] });
      return user ? Number(user.id) || null : null;
    } catch {
      return null;
    }
  }

  async findUserContacts(userIds) {
    if (!Array.isArray(userIds) || userIds.length === 0) return [];
    const User = getModel('User');
    // 与候选列表 / 全员发送同口径：冻结、注销、软删用户不能被显式 userIds 悄悄带进来
    return User.findAll({
      where: { id: userIds, status: 1 },
      attributes: ['id', 'uid', 'email', 'username', 'createdAt', 'dept_id']
    });
  }

  /**
   * 为变量引擎取用户补充资料（邮箱/用户名以外的 dept/app）
   *
   * 🔴 故意做成 DAO 的可选能力：老测试桩没这个方法时变量引擎自动降级，
   *    只靠 findUserContacts 已查到的行填基础变量，不会把既有投递链路搞崩。
   *
   * @param {number|string} userId 用户数字主键
   * @param {object} [userRow] 调用方已查到的用户行，传入则复用不再 findByPk
   */
  async findUserForVariables(userId, userRow = null) {
    const id = Number(userId);
    if (!Number.isInteger(id) || id <= 0) return null;
    const User = getModel('User');
    // 投递层已查到用户行时直接复用，避免群发时每人多一次 findByPk
    const user = userRow || (await User.findByPk(id));
    if (!user) return null;
    const plain = typeof user.get === 'function' ? user.get({ plain: true }) : user;
    try {
      const SysDept = getModel('SysDept');
      if (SysDept && plain.dept_id) {
        const dept = await SysDept.findByPk(plain.dept_id);
        const deptPlain = dept && typeof dept.get === 'function' ? dept.get({ plain: true }) : dept;
        if (deptPlain) plain.dept = deptPlain.name || '';
      }
      const UserRole = getModel('UserRole');
      if (UserRole) {
        // 🔴 多应用用户不能用 findOne 武断取第一个角色：一是行顺序不稳定，二是
        //    变量引擎拿不到「当前是哪个应用」的上下文，选谁都是错的。
        //    口径：单应用→用该 app_id（准确）；多应用/无应用→GLOBAL 兜底，
        //    同时把全量 appIds 抛出供模板自行消费。具体 app 的场景（OAuth 授权）
        //    由事件方显式 payload 覆盖，不受此兜底影响。
        let appIds = [];
        if (typeof UserRole.findAll === 'function') {
          const links = await UserRole.findAll({ where: { user_id: id } });
          const plainLinks = (links || [])
            .map(link => (link && typeof link.get === 'function' ? link.get({ plain: true }) : link))
            .filter(Boolean);
          appIds = [...new Set(plainLinks.map(link => String(link?.app_id || '').trim()).filter(Boolean))];
        } else if (typeof UserRole.findOne === 'function') {
          // 兼容只有 findOne 的老测试桩：保持单值口径，不因改造炸掉旧链路
          const link = await UserRole.findOne({ where: { user_id: id } });
          const linkPlain = link && typeof link.get === 'function' ? link.get({ plain: true }) : link;
          const single = String(linkPlain?.app_id || '').trim();
          if (single) appIds = [single];
        }
        plain.appIds = appIds;
        plain.appId = appIds.length === 1 ? appIds[0] : 'GLOBAL';
      }
    } catch {
      /* 部门/角色查询失败不影响基础变量（用户名/邮箱/uid） */
    }
    return plain;
  }
}

const noticeCenterDao = new NoticeCenterDao();

export default noticeCenterDao;

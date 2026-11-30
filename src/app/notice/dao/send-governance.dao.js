/**
 * 发送治理数据访问层
 *
 * 只负责批次账本 / 回执 / 统计的查询与条件更新，不掺业务规则（草稿能不能发、
 * 定时能不能改都在 service 判）。条件更新是定时多实例互斥的关键：
 * `status` 必须作为 WHERE 条件参与，而不是"先查再改"，否则两个实例会各发一次。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { Op, fn, col } from 'sequelize';
import { getModel } from '../../../framework/persistence/db/index.js';

/** 分页上限，与 notice-center.dao 同口径 */
const MAX_PAGE_SIZE = 200;

/**
 * 容错解析配置快照
 *
 * @param {unknown} value 原始值
 * @returns {object}
 */
function parseConfig(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return {};
    }
  }
  return cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : {};
}

class SendGovernanceDao {
  /**
   * 行 → 接口结构（计数统一放进 summary 对象）
   *
   * @param {object} row Sequelize 实例或 plain
   * @returns {object|null}
   */
  serializeBatch(row) {
    if (!row) return null;
    const plain = row.get ? row.get({ plain: true }) : row;
    return {
      id: Number(plain.id),
      eventCode: plain.eventCode || '',
      status: plain.status || 'draft',
      source: plain.source || 'draft',
      scheduledAt: plain.scheduledAt || null,
      createdBy: plain.createdBy === undefined || plain.createdBy === null ? null : Number(plain.createdBy),
      // 关联用户表后补上；未迁移/查不到时保持空串，前端回退显示 #ID
      createdByName: plain.createdByName || '',
      config: parseConfig(plain.config),
      summary: {
        total: Number(plain.total) || 0,
        sent: Number(plain.sent) || 0,
        failed: Number(plain.failed) || 0,
        skipped: Number(plain.skipped) || 0
      },
      startedAt: plain.startedAt || null,
      finishedAt: plain.finishedAt || null,
      createdAt: plain.createdAt || null
    };
  }

  /**
   * 新建批次
   *
   * @param {object} payload 已校验字段
   * @returns {Promise<object>} 序列化后的批次
   */
  async createBatch(payload) {
    const NoticeSendBatch = getModel('NoticeSendBatch');
    const row = await NoticeSendBatch.create(payload);
    return this.serializeBatch(row);
  }

  /**
   * 批量补发送人用户名（一次查询，避免逐条 findByPk）
   *
   * @param {object[]} batches 序列化后的批次数组
   * @returns {Promise<object[]>} 同一批对象（原地补 createdByName）
   */
  async attachCreatorNames(batches) {
    const ids = [
      ...new Set(batches.map(batch => Number(batch?.createdBy)).filter(id => Number.isInteger(id) && id > 0))
    ];
    if (ids.length === 0) return batches;
    let users;
    try {
      users = await getModel('User').findAll({
        where: { id: ids },
        attributes: ['id', 'username'],
        raw: true
      });
    } catch {
      return batches;
    }
    const nameMap = new Map(users.map(user => [Number(user.id), user.username || '']));
    for (const batch of batches) {
      batch.createdByName = nameMap.get(Number(batch.createdBy)) || '';
    }
    return batches;
  }

  /**
   * 按主键取批次
   *
   * @param {number} id 批次 id
   * @returns {Promise<object|null>} 批次
   */
  async findBatch(id) {
    const NoticeSendBatch = getModel('NoticeSendBatch');
    const batch = this.serializeBatch(await NoticeSendBatch.findByPk(Number(id)));
    if (batch) await this.attachCreatorNames([batch]);
    return batch;
  }

  /**
   * 批次分页
   *
   * @param {object} query status / pageNum / pageSize
   * @returns {Promise<{rows: object[], total: number}>}
   */
  async pageBatches({ status = '', sortBy = 'createdAt', sortOrder = 'desc', pageNum = 1, pageSize = 20 } = {}) {
    const NoticeSendBatch = getModel('NoticeSendBatch');
    const where = {};
    if (status) where.status = String(status);
    const size = Math.min(Math.max(Number(pageSize) || 20, 1), MAX_PAGE_SIZE);
    const page = Math.max(Number(pageNum) || 1, 1);
    const sortColumns = ['createdAt', 'id', 'status', 'scheduledAt'];
    const column = sortColumns.includes(sortBy) ? sortBy : 'createdAt';
    const direction = String(sortOrder).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const { rows, count } = await NoticeSendBatch.findAndCountAll({
      where,
      limit: size,
      offset: (page - 1) * size,
      order: [
        [column, direction],
        ['id', 'DESC']
      ]
    });
    const batches = rows.map(row => this.serializeBatch(row));
    await this.attachCreatorNames(batches);
    return { rows: batches, total: Number(count || 0) };
  }

  /**
   * 审批单行 → 接口结构
   *
   * @param {object} row Sequelize 实例或 plain
   * @returns {object}
   */
  serializeApproval(row) {
    const plain = row.get ? row.get({ plain: true }) : row;
    return {
      id: Number(plain.id),
      batchId: Number(plain.batchId),
      status: String(plain.status || 'pending'),
      reason: plain.reason || null,
      reviewNote: plain.reviewNote || null,
      requestedBy: plain.requestedBy == null ? null : Number(plain.requestedBy),
      reviewedBy: plain.reviewedBy == null ? null : Number(plain.reviewedBy),
      createdAt: plain.createdAt || null,
      updatedAt: plain.updatedAt || null
    };
  }

  /**
   * 批次审批记录分页（审计视图：谁申请、谁批、结论是什么）
   *
   * eventCode / source 在批次表上：先按事件码反查 batchId 再进审批单 WHERE，
   * 保证分页与计数口径一致（不能在分页后 filter）。
   *
   * @param {object} query status / eventCode / from / to / pageNum / pageSize
   * @returns {Promise<{rows: object[], total: number, pageNum: number, pageSize: number}>}
   */
  async pageApprovals({ status = '', eventCode = '', from = null, to = null, pageNum = 1, pageSize = 20 } = {}) {
    const Approval = getModel('notice.NoticeSendApproval');
    const Batch = getModel('notice.NoticeSendBatch');
    const size = Math.min(Math.max(Number(pageSize) || 20, 1), MAX_PAGE_SIZE);
    const page = Math.max(Number(pageNum) || 1, 1);

    const where = {};
    if (status) where.status = String(status).slice(0, 16);
    if (from || to) {
      const range = {};
      if (from) range[Op.gte] = new Date(from);
      if (to) range[Op.lte] = new Date(to);
      // ⚠️ 范围键是 Symbol（Op.gte/Op.lte），Object.keys 看不见，不能用它判空
      where.createdAt = range;
    }
    if (eventCode) {
      const matched = await Batch.findAll({
        where: { eventCode: String(eventCode).slice(0, 64) },
        attributes: ['id'],
        raw: true
      });
      const ids = matched.map(row => Number(row.id)).filter(id => Number.isInteger(id) && id > 0);
      if (ids.length === 0) return { rows: [], total: 0, pageNum: page, pageSize: size };
      where.batchId = { [Op.in]: ids };
    }

    const { rows, count } = await Approval.findAndCountAll({
      where,
      limit: size,
      offset: (page - 1) * size,
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC']
      ]
    });
    const approvals = rows.map(row => this.serializeApproval(row));
    const ids = [...new Set(approvals.map(item => item.batchId).filter(id => Number.isInteger(id) && id > 0))];
    const batches = ids.length
      ? await Batch.findAll({
          where: { id: ids },
          attributes: [
            'id',
            'eventCode',
            'source',
            'status',
            'scheduledAt',
            'createdBy',
            'config',
            'total',
            'sent',
            'failed',
            'skipped'
          ]
        })
      : [];
    const batchMap = new Map(
      batches.map(row => {
        const plain = row.get ? row.get({ plain: true }) : row;
        return [Number(plain.id), plain];
      })
    );
    const templateIds = [
      ...new Set(
        [...batchMap.values()]
          .map(batch => Number(batch.config?.templateId))
          .filter(id => Number.isInteger(id) && id > 0)
      )
    ];
    const Template = getModel('notice.NoticeTemplate');
    const templates =
      templateIds.length && Template
        ? await Template.findAll({
            where: { id: templateIds },
            attributes: ['id', 'name', 'subject', 'body', 'format']
          })
        : [];
    const templateMap = new Map(
      templates.map(row => {
        const plain = row.get ? row.get({ plain: true }) : row;
        return [Number(plain.id), plain];
      })
    );
    return {
      rows: approvals.map(item => {
        const batch = batchMap.get(item.batchId) || {};
        return {
          ...item,
          eventCode: String(batch.eventCode || ''),
          source: String(batch.source || 'draft'),
          batch: batch.id
            ? {
                id: Number(batch.id),
                status: String(batch.status || ''),
                scheduledAt: batch.scheduledAt || null,
                createdBy: batch.createdBy == null ? null : Number(batch.createdBy),
                config: batch.config || {},
                templatePreview: templateMap.get(Number(batch.config?.templateId)) || null,
                summary: {
                  total: Number(batch.total) || 0,
                  sent: Number(batch.sent) || 0,
                  failed: Number(batch.failed) || 0,
                  skipped: Number(batch.skipped) || 0
                }
              }
            : null
        };
      }),
      total: Number(count || 0),
      pageNum: page,
      pageSize: size
    };
  }

  /**
   * 模板审批记录分页（只列真正提交过的模板：submittedAt 非空）
   *
   * @param {object} query status / pageNum / pageSize
   * @returns {Promise<{rows: object[], total: number, pageNum: number, pageSize: number}>}
   */
  async listTemplateApprovals({ status = '', pageNum = 1, pageSize = 20 } = {}) {
    const Template = getModel('notice.NoticeTemplate');
    const size = Math.min(Math.max(Number(pageSize) || 20, 1), MAX_PAGE_SIZE);
    const page = Math.max(Number(pageNum) || 1, 1);
    const where = { submittedAt: { [Op.ne]: null } };
    if (status) where.status = String(status).slice(0, 16);
    const { rows, count } = await Template.findAndCountAll({
      where,
      attributes: [
        'id',
        'name',
        'subject',
        'body',
        'format',
        'language',
        'version',
        'status',
        'reviewNote',
        'reviewedBy',
        'submittedAt',
        'publishedAt',
        'createdAt',
        'updatedAt'
      ],
      limit: size,
      offset: (page - 1) * size,
      order: [
        ['submittedAt', 'DESC'],
        ['id', 'DESC']
      ]
    });
    const versionMap = new Map();
    const templateIds = [...new Set(rows.map(row => Number(row.get ? row.get({ plain: true }).id : row.id)))];
    const Version = getModel('notice.NoticeTemplateVersion');
    if (templateIds.length && Version) {
      const versions = await Version.findAll({
        where: { templateId: templateIds },
        attributes: ['templateId', 'version', 'createdBy'],
        raw: true
      });
      for (const version of versions) {
        versionMap.set(`${Number(version.templateId)}:${Number(version.version)}`, version.createdBy);
      }
    }
    return {
      rows: rows.map(row => {
        const plain = row.get ? row.get({ plain: true }) : row;
        const version = Number(plain.version);
        return {
          id: Number(plain.id),
          name: String(plain.name || ''),
          subject: plain.subject || null,
          body: String(plain.body || ''),
          format: String(plain.format || 'text'),
          language: String(plain.language || ''),
          version: Number(plain.version) || 1,
          status: String(plain.status || 'draft'),
          reviewNote: plain.reviewNote || null,
          /** 提交人写在版本快照的 createdBy 上；出参层统一转成 submittedByUid/Name */
          submittedBy: versionMap.get(`${Number(plain.id)}:${version}`) ?? null,
          reviewedBy: plain.reviewedBy == null ? null : Number(plain.reviewedBy),
          submittedAt: plain.submittedAt || null,
          publishedAt: plain.publishedAt || null,
          createdAt: plain.createdAt || null
        };
      }),
      total: Number(count || 0),
      pageNum: page,
      pageSize: size
    };
  }

  /**
   * 条件状态流转（多实例互斥的核心）
   *
   * @param {number} id 批次 id
   * @param {string} from 期望的当前状态
   * @param {string} to 目标状态
   * @param {object} [extra] 同时写入的字段
   * @returns {Promise<boolean>} 是否抢到（false = 已被别的实例改走）
   */
  async transitionStatus(id, from, to, extra = {}) {
    const NoticeSendBatch = getModel('NoticeSendBatch');
    const [affected] = await NoticeSendBatch.update(
      { status: to, ...extra },
      { where: { id: Number(id), status: from } }
    );
    return Number(affected || 0) > 0;
  }

  /**
   * 拉取到期的定时批次候选 id
   *
   * @param {Date} now 当前时间
   * @param {number} [limit] 每次最多领取几个
   * @returns {Promise<number[]>}
   */
  async findDueBatchIds(now, limit = 5) {
    const NoticeSendBatch = getModel('NoticeSendBatch');
    const rows = await NoticeSendBatch.findAll({
      attributes: ['id'],
      where: { status: 'scheduled', scheduledAt: { [Op.lte]: now } },
      order: [['scheduledAt', 'ASC']],
      limit
    });
    return rows.map(row => Number(row.get ? row.get({ plain: true }).id : row.id));
  }

  /**
   * 回写投递汇总
   *
   * @param {number} batchId 批次 id
   * @param {object} summary 汇总
   * @returns {Promise<void>}
   */
  async updateBatchSummary(batchId, summary = {}) {
    const NoticeSendBatch = getModel('NoticeSendBatch');
    await NoticeSendBatch.update(
      {
        total: Number(summary.total) || 0,
        sent: Number(summary.sent) || 0,
        failed: Number(summary.failed) || 0,
        skipped: Number(summary.skipped) || 0,
        finishedAt: new Date()
      },
      { where: { id: Number(batchId) } }
    );
  }

  /**
   * 取某批次所有失败的 (userId, channel) 组合
   *
   * @param {number} batchId 批次 id
   * @returns {Promise<Array<{userId:number,channel:string}>>}
   */
  async findFailedDeliveries(batchId) {
    const NoticeDeliveryLog = getModel('NoticeDeliveryLog');
    const rows = await NoticeDeliveryLog.findAll({
      where: { batchId: Number(batchId), status: 'failed' },
      attributes: ['userId', 'channel'],
      raw: true
    });
    const seen = new Set();
    const result = [];
    for (const row of rows) {
      const userId = Number(row.userId);
      const channel = String(row.channel || '');
      if (!Number.isInteger(userId) || userId <= 0 || !channel) continue;
      const key = `${userId}|${channel}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ userId, channel });
    }
    return result;
  }

  /**
   * 软删某批次的站内消息
   *
   * @param {number} batchId 批次 id
   * @returns {Promise<number>} 实际软删条数
   */
  async recallMessages(batchId) {
    const NoticeMessage = getModel('NoticeMessage');
    const [affected] = await NoticeMessage.update(
      { deletedAt: new Date() },
      { where: { batchId: Number(batchId), deletedAt: null } }
    );
    return Number(affected || 0);
  }

  /**
   * 批次回执（该批次的站内消息 + 用户姓名 + 已读/弹窗确认时间）
   *
   * @param {number} batchId 批次 id
   * @returns {Promise<Array<object>>}
   */
  async listReceipts(batchId) {
    const NoticeMessage = getModel('NoticeMessage');
    const User = getModel('User');
    const rows = await NoticeMessage.findAll({
      where: { batchId: Number(batchId), deletedAt: null },
      order: [['id', 'DESC']]
    });
    const userIds = [...new Set(rows.map(row => Number(row.get ? row.get({ plain: true }).userId : row.userId)))];
    const users = userIds.length
      ? await User.findAll({ where: { id: userIds }, attributes: ['id', 'username'], raw: true })
      : [];
    const nameMap = new Map(users.map(user => [Number(user.id), user.username || '']));
    return rows.map(row => {
      const plain = row.get ? row.get({ plain: true }) : row;
      return {
        userId: Number(plain.userId),
        username: nameMap.get(Number(plain.userId)) || '',
        readAt: plain.readAt || null,
        forcePopup: Boolean(plain.forcePopup),
        popupConfirmedAt: plain.popupConfirmedAt || null
      };
    });
  }

  /**
   * 统计原始数据（时间窗内的投递日志 + 站内消息阅读情况）
   *
   * @param {Date} from 起始时间
   * @param {Date} to 结束时间
   * @returns {Promise<{logs: object[], batches: object[], messages: number, read: number}>} logs 为按渠道+状态聚合的行，每行带 cnt
   */
  async stats(from, to) {
    const NoticeDeliveryLog = getModel('NoticeDeliveryLog');
    const NoticeMessage = getModel('NoticeMessage');
    const NoticeSendBatch = getModel('NoticeSendBatch');
    const period = { [Op.between]: [from, to] };
    const [logs, batches, messages, read, emailSent, emailOpened, emailClicked] = await Promise.all([
      // 🔴 不要在 Node 里 findAll 全部日志再按渠道累加：用户多、渠道多、发送频繁时，
      // 时间窗内几百万行会被整表拉进内存（这才是"数据爆炸"的真正来源，分页明细反而是安全的）。
      // 把聚合下推到 DB：只返回 渠道×状态 的组合行（最多几十行），Service 按 cnt 累加。
      NoticeDeliveryLog.findAll({
        where: { createdAt: period },
        attributes: ['channel', 'status', [fn('COUNT', col('id')), 'cnt']],
        group: ['channel', 'status'],
        raw: true
      }),
      NoticeSendBatch.findAll({
        where: { createdAt: period },
        attributes: ['total', 'sent', 'failed', 'skipped'],
        raw: true
      }),
      NoticeMessage.count({ where: { createdAt: period, deletedAt: null } }),
      NoticeMessage.count({ where: { createdAt: period, deletedAt: null, readAt: { [Op.ne]: null } } }),
      NoticeDeliveryLog.count({ where: { createdAt: period, channel: 'email', status: 'sent' } }),
      NoticeDeliveryLog.count({
        where: { createdAt: period, channel: 'email', status: 'sent', openedAt: { [Op.ne]: null } }
      }),
      NoticeDeliveryLog.count({
        where: { createdAt: period, channel: 'email', status: 'sent', clickedAt: { [Op.ne]: null } }
      })
    ]);
    return {
      logs,
      batches,
      messages: Number(messages || 0),
      read: Number(read || 0),
      email: {
        sent: Number(emailSent || 0),
        opened: Number(emailOpened || 0),
        clicked: Number(emailClicked || 0)
      }
    };
  }
}

const sendGovernanceDao = new SendGovernanceDao();

export { SendGovernanceDao };
export default sendGovernanceDao;

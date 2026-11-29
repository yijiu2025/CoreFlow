/**
 * 定时发送计划数据访问层
 *
 * 只负责计划行的读写与到期领取，不掺循环规则计算（那是 schedule.service 的事）。
 * 🔴 领取必须用条件更新：WHERE 带上原 next_run_at，抢到才继续，
 * 否则多实例会同时触发同一个计划、重复发信。
 *
 * @author yijiu2025
 * @since 2026-11-29
 */
import { Op } from 'sequelize';
import { getModel } from '../../../framework/persistence/db/index.js';

/** 分页上限，与通知域其他 DAO 同口径 */
const MAX_PAGE_SIZE = 200;

/** 序列化：BIGINT 在部分驱动下是字符串，统一转 number 给前端 */
function serialize(row) {
  const plain = row && typeof row.get === 'function' ? row.get({ plain: true }) : row;
  if (!plain) return null;
  return {
    ...plain,
    id: Number(plain.id),
    runCount: Number(plain.runCount || 0),
    maxRuns: plain.maxRuns === null || plain.maxRuns === undefined ? null : Number(plain.maxRuns),
    createdBy: plain.createdBy === null || plain.createdBy === undefined ? null : Number(plain.createdBy),
    approvedBy: plain.approvedBy === null || plain.approvedBy === undefined ? null : Number(plain.approvedBy)
  };
}

class ScheduleDao {
  /** 新建计划 */
  async create(payload) {
    const Schedule = getModel('notice.NoticeSendSchedule');
    const row = await Schedule.create(payload);
    return serialize(row);
  }

  /** 按主键取计划 */
  async findById(id) {
    const Schedule = getModel('notice.NoticeSendSchedule');
    const row = await Schedule.findByPk(Number(id));
    return serialize(row);
  }

  /**
   * 计划分页列表
   *
   * @param {object} query status / repeatType / approvalStatus / sortBy / sortOrder / pageNum / pageSize
   */
  async page({
    status = '',
    repeatType = '',
    approvalStatus = '',
    sortBy = 'nextRunAt',
    sortOrder = 'asc',
    pageNum = 1,
    pageSize = 20
  } = {}) {
    const Schedule = getModel('notice.NoticeSendSchedule');
    const where = {};
    if (status) where.status = status;
    if (repeatType) where.repeatType = repeatType;
    if (approvalStatus) where.approvalStatus = approvalStatus;

    const size = Math.min(Math.max(Number(pageSize) || 20, 1), MAX_PAGE_SIZE);
    const page = Math.max(Number(pageNum) || 1, 1);
    // 排序列白名单：前端传什么就拼进 order 等于把 SQL 结构开放给调用方
    const sortColumns = ['createdAt', 'nextRunAt', 'runCount'];
    const column = sortColumns.includes(sortBy) ? sortBy : 'nextRunAt';
    const direction = String(sortOrder).toLowerCase() === 'desc' ? 'DESC' : 'ASC';

    const { rows, count } = await Schedule.findAndCountAll({
      where,
      limit: size,
      offset: (page - 1) * size,
      order: [
        [column, direction],
        ['id', 'ASC']
      ]
    });
    return { rows: rows.map(serialize), total: count };
  }

  /** 更新计划（按主键） */
  async update(id, patch) {
    const Schedule = getModel('notice.NoticeSendSchedule');
    const [affected] = await Schedule.update(patch, { where: { id: Number(id) } });
    return Number(affected || 0) > 0;
  }

  /**
   * 拉取到期的启用计划候选
   *
   * @param {Date} now 当前时间
   * @param {number} limit 每次最多领取几个
   * @returns {Promise<Array>} 已序列化的计划行
   */
  async findDue(now, limit = 5) {
    const Schedule = getModel('notice.NoticeSendSchedule');
    const rows = await Schedule.findAll({
      where: {
        status: 'active',
        approvalStatus: { [Op.ne]: 'pending' },
        nextRunAt: { [Op.ne]: null, [Op.lte]: now }
      },
      order: [['nextRunAt', 'ASC']],
      limit: Math.max(Number(limit) || 5, 1)
    });
    return rows.map(serialize);
  }

  /**
   * 🔴 条件领取：只有 nextRunAt 仍是读到那个值、状态仍是 active 才更新成功。
   * 多实例 / 重复扫描下天然只有一个进程拿到这次触发。
   *
   * @param {number} id 计划 id
   * @param {Date|string} expectedNextRunAt 领取时读到的下次时间
   * @param {object} patch 要写入的字段（新 nextRunAt / runCount / lastRunAt）
   * @returns {Promise<boolean>} 是否抢到
   */
  async claim(id, expectedNextRunAt, patch) {
    const Schedule = getModel('notice.NoticeSendSchedule');
    const [affected] = await Schedule.update(patch, {
      where: {
        id: Number(id),
        status: 'active',
        nextRunAt: expectedNextRunAt
      }
    });
    return Number(affected || 0) > 0;
  }

  /**
   * 该计划产生的批次实例（用于详情页"执行历史"下钻）
   */
  async pageBatches(scheduleId, { pageNum = 1, pageSize = 20 } = {}) {
    const Batch = getModel('notice.NoticeSendBatch');
    const size = Math.min(Math.max(Number(pageSize) || 20, 1), MAX_PAGE_SIZE);
    const page = Math.max(Number(pageNum) || 1, 1);
    const { rows, count } = await Batch.findAndCountAll({
      where: { scheduleId: Number(scheduleId) },
      limit: size,
      offset: (page - 1) * size,
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC']
      ]
    });
    return {
      rows: rows.map(row => {
        const plain = row && typeof row.get === 'function' ? row.get({ plain: true }) : row;
        return { ...plain, id: Number(plain.id), scheduleId: Number(plain.scheduleId) };
      }),
      total: count
    };
  }
}

const scheduleDao = new ScheduleDao();

export { ScheduleDao, serialize as serializeSchedule };
export default scheduleDao;

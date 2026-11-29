/**
 * 定时发送计划模型（`notice_send_schedules`）
 *
 * 一行 = 一个循环规则，不是一次发送。每次到点由调度器生成一条 NoticeSendBatch
 * 实例（带 schedule_id）走原有发送链路；本表只负责「何时触发、还能触发几次、
 * 是否启用、首次审批是否通过」。
 *
 * config / repeatRule 是 JSON 文本列：本项目 JSON 列读出常是字符串甚至双编码，
 * 统一在这里容错解析，业务层拿到的永远是对象。
 *
 * @author yijiu2025
 * @since 2026-11-29
 */

/**
 * 容错解析 JSON 文本（可能已是对象、字符串或双编码串）
 *
 * @param {unknown} value 原始值
 * @returns {object} 解析后的对象；非法值返回空对象
 */
function parseJson(value) {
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

const defineNoticeSendSchedule = (sequelize, DataTypes) => {
  const NoticeSendSchedule = sequelize.define(
    'NoticeSendSchedule',
    {
      id: {
        type: DataTypes.BIGINT,
        primaryKey: true,
        autoIncrement: true,
        comment: '计划主键'
      },
      name: {
        type: DataTypes.STRING(64),
        allowNull: false,
        comment: '任务名称'
      },
      eventCode: {
        type: DataTypes.STRING(64),
        allowNull: false,
        field: 'event_code',
        comment: '事件 code（config 快照，便于筛选）'
      },
      status: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'active',
        comment: 'active | paused | ended | pending_approval'
      },
      repeatType: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'once',
        field: 'repeat_type',
        comment: 'once | daily | weekly | interval'
      },
      repeatRule: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'repeat_rule',
        comment: '重复规则 JSON',
        get() {
          return parseJson(this.getDataValue('repeatRule'));
        },
        set(value) {
          this.setDataValue('repeatRule', JSON.stringify(value || {}));
        }
      },
      nextRunAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'next_run_at',
        comment: '下次执行时间'
      },
      lastRunAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'last_run_at',
        comment: '最近一次执行时间'
      },
      runCount: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'run_count',
        comment: '已执行次数'
      },
      maxRuns: {
        type: DataTypes.INTEGER,
        allowNull: true,
        field: 'max_runs',
        comment: '最多执行次数；空=不限'
      },
      endAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'end_at',
        comment: '结束时间；空=不限'
      },
      approvalStatus: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'none',
        field: 'approval_status',
        comment: 'none | pending | approved | rejected'
      },
      approvedBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
        field: 'approved_by',
        comment: '审批人'
      },
      approvedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'approved_at',
        comment: '审批时间'
      },
      approvalNote: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'approval_note',
        comment: '审批意见'
      },
      config: {
        type: DataTypes.TEXT,
        allowNull: false,
        comment: '发送配置快照 JSON',
        get() {
          return parseJson(this.getDataValue('config'));
        },
        set(value) {
          this.setDataValue('config', JSON.stringify(value || {}));
        }
      },
      createdBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
        field: 'created_by',
        comment: '创建人'
      }
    },
    {
      tableName: 'notice_send_schedules',
      timestamps: true,
      underscored: true,
      indexes: [
        { fields: ['status', 'nextRunAt'], name: 'idx_notice_send_schedules_due' },
        { fields: ['createdAt'], name: 'idx_notice_send_schedules_created' }
      ]
    }
  );

  return NoticeSendSchedule;
};

export default defineNoticeSendSchedule;

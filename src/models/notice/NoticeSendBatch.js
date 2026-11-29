/**
 * 发送批次模型（`notice_send_batches`）
 *
 * 一行 = 一次发送意图。直接 POST /send 也会落一行（source=direct、status=sent），
 * 管理页的草稿 / 定时 / 重发 / 回执都围绕这行展开。
 *
 * `config` 存发送参数快照：定时批次到点执行时用的是**创建时的配置**，
 * 而不是调用方后来可能改过的东西。TEXT + 读出解析（与 images/variableDefs 同口径，
 * 本项目 JSON 列读出是字符串）。
 *
 * 计数列（total/sent/failed/skipped）独立成列而不是塞进 JSON：stats 要 SUM/分组，
 * 走 JSON 解析就得全表扫进内存。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

/**
 * 容错解析 JSON 文本（可能已是对象、字符串或双编码串）
 *
 * @param {unknown} value 原始值
 * @returns {object} 解析后的对象；非法值返回空对象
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

const defineNoticeSendBatch = (sequelize, DataTypes) => {
  const NoticeSendBatch = sequelize.define(
    'NoticeSendBatch',
    {
      id: {
        type: DataTypes.BIGINT,
        primaryKey: true,
        autoIncrement: true,
        comment: '批次主键'
      },
      eventCode: {
        type: DataTypes.STRING(64),
        allowNull: false,
        field: 'event_code',
        comment: '事件 code'
      },
      status: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'draft',
        comment: 'draft | scheduled | processing | sent | cancelled | recalled'
      },
      source: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'draft',
        comment: 'direct | draft | schedule'
      },
      scheduleId: {
        type: DataTypes.BIGINT,
        allowNull: true,
        field: 'schedule_id',
        comment: '来源定时计划 id；直接/草稿发送为空'
      },
      scheduledAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'scheduled_at',
        comment: '定时发送时刻'
      },
      createdBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
        field: 'created_by',
        comment: '创建人用户主键；服务间直发为空'
      },
      config: {
        type: DataTypes.TEXT,
        allowNull: true,
        comment: '发送配置快照（JSON 文本）',
        get() {
          return parseConfig(this.getDataValue('config'));
        },
        set(value) {
          this.setDataValue('config', JSON.stringify(value || {}));
        }
      },
      total: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, comment: '投递总数' },
      sent: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, comment: '成功数' },
      failed: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, comment: '失败数' },
      skipped: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, comment: '免打扰跳过数' },
      startedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'started_at',
        comment: '实际开始投递时间（条件更新抢锁时写入）'
      },
      finishedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'finished_at',
        comment: '投递完成时间'
      }
    },
    {
      tableName: 'notice_send_batches',
      timestamps: true,
      underscored: true,
      indexes: [
        { fields: ['status', 'scheduledAt'], name: 'idx_notice_send_batches_due' },
        { fields: ['createdAt'], name: 'idx_notice_send_batches_created' }
      ]
    }
  );

  return NoticeSendBatch;
};

export default defineNoticeSendBatch;

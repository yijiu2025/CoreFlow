/**
 * 通知域模型访问的唯一出口
 *
 * 业务层不直接 `getModel`：通知的附属表（人群包 / 频率规则 / 审批单 / 邮件追踪）
 * 可能按部署裁剪，缺表时统一降级为 null，由调用方决定是否跳过该能力，
 * 不能因为一张可选表没迁移就让整页 500。
 *
 * 取模型的判据与容错口径收在这里，service 只关心"这张表在不在"，
 * 不各自写一遍 try/catch —— 口径漂移正是数据访问边界守卫要拦的东西。
 *
 * @author yijiu2025
 * @since 2026-11-24
 */

/**
 * 惰性取通知域模型（未迁移 / 桩环境返回 null）
 *
 * @param {string} name 模型名，可带命名空间（如 'notice.NoticeRateRule'）
 * @returns {Promise<object|null>} 模型；不可用时返回 null
 */
async function getNoticeModel(name) {
  try {
    const { getModel } = await import('../../../framework/persistence/db/index.js');
    return getModel(name) || null;
  } catch {
    return null;
  }
}

export { getNoticeModel };

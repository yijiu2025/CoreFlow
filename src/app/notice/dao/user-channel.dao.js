/**
 * 个人渠道绑定 DAO
 *
 * 只做数据访问：渠道白名单、URL 安全、加解密都在 service 层。唯一键
 * (user_id, channel) 保证 upsert 幂等；所有查询都带 userId 条件，不给越权留口子。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { Op } from 'sequelize';
import { getModel } from '../../../framework/persistence/db/index.js';

class UserChannelDao {
  /** 某用户的全部绑定 */
  async listByUser(userId) {
    const NoticeUserChannel = getModel('notice.NoticeUserChannel');
    return NoticeUserChannel.findAll({ where: { userId: Number(userId) }, order: [['id', 'ASC']] });
  }

  /**
   * 批量取多个用户的绑定（投递层用它避免逐人查库的 N+1）
   *
   * @param {number[]} userIds 用户主键数组
   * @returns {Promise<Array>} 模型实例数组（target 仍是密文）
   */
  async listByUserIds(userIds) {
    const ids = (Array.isArray(userIds) ? userIds : []).map(Number).filter(id => Number.isInteger(id) && id > 0);
    if (ids.length === 0) return [];
    const NoticeUserChannel = getModel('notice.NoticeUserChannel');
    return NoticeUserChannel.findAll({ where: { userId: { [Op.in]: ids } }, order: [['id', 'ASC']] });
  }

  /** 某用户在某渠道上的绑定 */
  async findByUserAndChannel(userId, channel) {
    const NoticeUserChannel = getModel('notice.NoticeUserChannel');
    return NoticeUserChannel.findOne({ where: { userId: Number(userId), channel: String(channel) } });
  }

  /**
   * 保存/更新绑定，并返回落库后的行
   *
   * 不用 upsert 的返回值：不同方言下 `returning` 的实例形态不一致，
   * 再查一次最稳（单行、带唯一键索引，开销可忽略）。
   */
  async upsertBinding({ userId, channel, label, target, enabled = true }) {
    const NoticeUserChannel = getModel('notice.NoticeUserChannel');
    await NoticeUserChannel.upsert({ userId, channel, label, target, enabled });
    return this.findByUserAndChannel(userId, channel);
  }

  /** 启用/停用某条绑定，返回更新后的行（条件带 userId，猜别人的 channel 改不到） */
  async setEnabled(userId, channel, enabled) {
    const NoticeUserChannel = getModel('notice.NoticeUserChannel');
    const [affected] = await NoticeUserChannel.update(
      { enabled: Boolean(enabled) },
      { where: { userId: Number(userId), channel: String(channel) } }
    );
    if (!affected) return null;
    return this.findByUserAndChannel(userId, channel);
  }

  /** 删除自己的绑定，返回实际删除条数 */
  async removeByUserAndChannel(userId, channel) {
    const NoticeUserChannel = getModel('notice.NoticeUserChannel');
    const [affected] = await NoticeUserChannel.destroy({
      where: { userId: Number(userId), channel: String(channel) }
    });
    return Number(affected || 0);
  }
}

const userChannelDao = new UserChannelDao();

export default userChannelDao;

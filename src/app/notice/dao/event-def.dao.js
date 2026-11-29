/**
 * 事件定义 DAO
 *
 * 只做数据访问：code 格式、渠道/等级合法性由 event-def.service 校验。
 * `enabled=false` 是软删除语义 —— 前端不再展示，但历史消息里的 eventCode
 * 仍能被 getEvent 找到分类（重载时软删事件保留在注册表但标记 disabled）。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { getModel } from '../../../framework/persistence/db/index.js';

class EventDefDao {
  /** 全部定义（含已停用，管理页要能恢复） */
  async listAll() {
    const NoticeEventDef = getModel('notice.NoticeEventDef');
    if (!NoticeEventDef) return [];
    return NoticeEventDef.findAll({
      order: [
        ['sortOrder', 'ASC'],
        ['id', 'ASC']
      ]
    });
  }

  /** 仅启用的定义（注册表加载用） */
  async listEnabled() {
    const NoticeEventDef = getModel('notice.NoticeEventDef');
    if (!NoticeEventDef) return [];
    return NoticeEventDef.findAll({
      where: { enabled: true },
      order: [
        ['sortOrder', 'ASC'],
        ['id', 'ASC']
      ]
    });
  }

  /** 按 code 查（含停用） */
  async findByCode(code) {
    const NoticeEventDef = getModel('notice.NoticeEventDef');
    if (!NoticeEventDef) return null;
    return NoticeEventDef.findOne({ where: { code: String(code || '') } });
  }

  /** 新建/覆盖定义 */
  async upsert(payload) {
    const NoticeEventDef = getModel('notice.NoticeEventDef');
    await NoticeEventDef.upsert(payload);
    return this.findByCode(payload.code);
  }

  /** 软删除（停用），不物理删行 */
  async disable(code) {
    const NoticeEventDef = getModel('notice.NoticeEventDef');
    const [affected] = await NoticeEventDef.update({ enabled: false }, { where: { code: String(code || '') } });
    return Number(affected || 0) > 0;
  }

  /** 恢复一个被停用的定义 */
  async enable(code) {
    const NoticeEventDef = getModel('notice.NoticeEventDef');
    const [affected] = await NoticeEventDef.update({ enabled: true }, { where: { code: String(code || '') } });
    return Number(affected || 0) > 0;
  }

  /**
   * 改事件码并级联「路由表 + 个人偏好」
   *
   * 🔴 只给自定义事件用：内置码绑着业务代码里的 emit('user.created')，改了就再也
   * 收不到事件。改码前先查目标码是否已被占用，否则撞 code 唯一索引报 500。
   * 历史投递日志的 event_code 有意**不**改——那是「当时发生了什么」的审计事实。
   *
   * @param {string} fromCode 原事件码
   * @param {string} toCode 新事件码
   * @returns {Promise<boolean>} 是否有定义行被改动
   */
  async renameCode(fromCode, toCode) {
    const from = String(fromCode || '');
    const to = String(toCode || '');
    if (!from || !to || from === to) return false;
    const NoticeEventDef = getModel('notice.NoticeEventDef');
    if (!NoticeEventDef) return false;

    const occupied = await NoticeEventDef.findOne({ where: { code: to } });
    if (occupied) throw new Error(`事件码已被占用: ${to}`);

    const [affected] = await NoticeEventDef.update({ code: to }, { where: { code: from } });
    if (!Number(affected || 0)) return false;

    // 路由跟着走，否则管理员刚改完码，原来配好的投递规则全部变成死配置
    const NoticeEventSubscription = getModel('notice.NoticeEventSubscription');
    if (NoticeEventSubscription) {
      await NoticeEventSubscription.update({ eventCode: to }, { where: { eventCode: from } });
    }
    // 个人偏好同理：用户显式关掉的通知不能因为改码就变成"没设置过"而重新开启
    const NoticeUserPreference = getModel('notice.NoticeUserPreference');
    if (NoticeUserPreference) {
      await NoticeUserPreference.update({ eventCode: to }, { where: { eventCode: from } });
    }
    return true;
  }
}

const eventDefDao = new EventDefDao();

export default eventDefDao;

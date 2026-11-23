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
}

const eventDefDao = new EventDefDao();

export default eventDefDao;

/**
 * 人群包服务：保存/复用收件人筛选条件
 *
 * 人群包只存"条件"不存用户 id 快照：用户调岗、注销后重新解析拿到的是当前名单，
 * 否则半年后群发会打给一批已经离职的人。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import noticeCenterDao from '../dao/notice-center.dao.js';

async function getModel() {
  try {
    const { getModel: resolve } = await import('../../../framework/persistence/db/index.js');
    return resolve('notice.NoticeAudience') || null;
  } catch {
    return null;
  }
}

/** 过滤条件归一（读出层兼容 JSON 字符串） */
function normalizeFilter(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return {};
    }
  }
  return cur && typeof cur === 'object' ? cur : {};
}

/** 全部人群包 */
async function list() {
  const Model = await getModel();
  if (!Model) return [];
  const rows = await Model.findAll({ order: [['id', 'ASC']] });
  return rows.map(row => (row.get ? row.get({ plain: true }) : row));
}

/** 新建/编辑（按名称唯一） */
async function save(payload = {}) {
  const name = String(payload.name || '').trim();
  if (!name) throw new Error('人群包名称不能为空');
  if (name.length > 64) throw new Error('人群包名称不能超过 64 字');
  const Model = await getModel();
  if (!Model) throw new Error('当前环境不支持人群包');
  const filter = normalizeFilter(payload.filter);
  const existing = payload.id ? await Model.findByPk(Number(payload.id)) : await Model.findOne({ where: { name } });
  if (existing) {
    await existing.update({
      name,
      description: payload.description || '',
      filter,
      createdBy: payload.createdBy ?? existing.createdBy
    });
    return existing.get({ plain: true });
  }
  const created = await Model.create({
    name,
    description: payload.description || '',
    filter,
    createdBy: payload.createdBy ?? null
  });
  return created.get({ plain: true });
}

/** 删除人群包 */
async function remove(id) {
  const Model = await getModel();
  if (!Model) return false;
  return (await Model.destroy({ where: { id: Number(id) } })) > 0;
}

/**
 * 把人群包条件解析成当前的用户 id 列表
 *
 * 显式 userIds 优先；否则按 keyword / deptId / roleId 分页拉取，最多 40 页（2000 人），
 * 防止一个配置错误的条件把请求拖死。全员单独走 listAllActiveUserIds。
 *
 * @param {object|string} filter 条件对象或 JSON 串
 * @returns {Promise<number[]>}
 */
async function resolveRecipients(filter) {
  const f = normalizeFilter(filter);
  const explicit = (Array.isArray(f.userIds) ? f.userIds : []).map(Number).filter(id => Number.isInteger(id) && id > 0);
  if (explicit.length > 0) return [...new Set(explicit)].slice(0, 200);
  if (f.allUsers === true) return noticeCenterDao.listAllActiveUserIds();

  const ids = [];
  for (let page = 1; page <= 40; page += 1) {
    const { rows, total } = await noticeCenterDao.listRecipientCandidates({
      keyword: f.keyword || '',
      deptId: f.deptId,
      roleId: f.roleId,
      pageNum: page,
      pageSize: 50
    });
    ids.push(...rows.map(row => row.id));
    if (rows.length === 0 || ids.length >= Number(total || 0)) break;
  }
  return [...new Set(ids)].slice(0, 2000);
}

export { list, save, remove, resolveRecipients, normalizeFilter };

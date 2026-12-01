/**
 * 通知变量自动填充引擎
 *
 * 背景（2026-11-24）：模板里的 `{{key}}` 此前只是"契约"，渲染时只读调用方传入的
 * `payload[key]`。自动事件（注册欢迎邮件等）的调用方根本不知道该填什么 —— 用户
 * 名字/邮箱/部门/来源应用都在数据库里，于是出现"模板写了 {{username}} 却发出
 * '您好，' 空话"或"模板变量缺失导致整封发不出去"。
 *
 * 本服务按 userId 查库补齐内置变量，再与调用方显式 payload 合并：
 *   · 显式传入优先（业务知道的特殊值，如停用原因、失败 IP，不能被库值覆盖）
 *   · 库里查到的只填空缺，绝不覆盖调用方
 *   · 任一查询失败都降级为空对象，不让"补变量"把主投递链路搞崩
 *
 * 🔴 app 口径：
 *    · 无具体 app 授权（注册到系统本身，无 UserRole）→ appId 兜底 GLOBAL、app 兜底「全局」；
 *    · 单应用用户 → appId 用该应用 id；
 *    · 多应用用户 → 变量引擎拿不到「当前是哪个应用」的上下文，选谁都是武断，
 *      因此 appId 同样兜底 GLOBAL，并把全量 appIds 抛出供模板自行消费。
 *    具体 app 的场景（OAuth 授权欢迎）由事件方显式 payload 覆盖 appId/app，
 *    不受此兜底影响。不兜底会让注册欢迎邮件（主题含 {{app}}）整封发不出去。
 *
 * @author yijiu2025
 * @since 2026-11-24
 */
import noticeCenterDao from '../dao/notice-center.dao.js';

/** app_id → 展示名；未在表内的原样输出 */
const APP_LABELS = {
  GLOBAL: '全局'
};

/** 时间格式化：与事件变量契约的示例（2026-11-23 10:00:00）一致 */
function formatDate(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const pad = number => String(number).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

/**
 * 按 userId 查库补齐内置变量
 *
 * @param {number|string} userId 用户数字主键
 * @param {object} [userRow] 调用方已查到的用户行（投递层 findUserContacts 已有，传进来省一次查询）
 * @returns {Promise<object>} 内置变量（查不到/查询失败返回空对象）
 */
async function resolveUserVariables(userId, userRow = null) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) return {};

  let plain = userRow ? (typeof userRow.get === 'function' ? userRow.get({ plain: true }) : userRow) : null;

  // userRow 没带 dept/app 且 DAO 有补充能力时才查库；老测试桩没这个方法就跳过
  if (
    (!plain || (plain.deptId === undefined && plain.appId === undefined)) &&
    typeof noticeCenterDao.findUserForVariables === 'function'
  ) {
    try {
      // 把已查到的行传下去：群发时省掉每人一次 findByPk
      const enriched = await noticeCenterDao.findUserForVariables(id, plain);
      if (enriched) plain = { ...(plain || {}), ...enriched };
    } catch {
      /* 补变量失败：继续用已有的基础字段，不抛出 */
    }
  }
  if (!plain) return {};

  const result = {
    username: plain.username ?? '',
    email: plain.email ?? '',
    phone: plain.phone ?? '',
    uid: plain.uid ?? '',
    userId: plain.id ?? id,
    createdAt: formatDate(plain.createdAt)
  };

  const deptId = plain.deptId ?? plain.dept_id;
  if (deptId) {
    result.deptId = deptId;
    if (plain.dept) result.dept = plain.dept;
  }

  // 🔴 无具体 app / 多应用也要给确定值，否则 {{app}} 渲染抛错 → 整封欢迎邮件发不出去
  const appId = String(plain.appId || 'GLOBAL');
  result.appId = appId;
  result.app = APP_LABELS[appId] || appId;
  // 多应用用户的全量应用 id（DAO 抛出），供模板按需消费；单应用也列出便于统一写法
  if (Array.isArray(plain.appIds) && plain.appIds.length) {
    result.appIds = plain.appIds;
  }

  return result;
}

/**
 * 显式 payload 与库值合并：显式优先，库值只填空缺
 *
 * @param {object} explicit 调用方显式传入的变量
 * @param {object} resolved 查库补出的变量
 * @returns {object} 合并后的渲染变量
 */
function mergeVariables(explicit = {}, resolved = {}) {
  return { ...(resolved || {}), ...(explicit || {}) };
}

/**
 * 一步到位：按 userId 查库补齐后合并显式变量
 *
 * @param {number|string} userId 用户数字主键
 * @param {object} [explicitPayload] 调用方显式传入的变量
 * @param {object} [userRow] 调用方已查到的用户行（省一次 User 查询）
 * @returns {Promise<object>} 可直接交给模板渲染的 payload
 */
async function resolveVariablesForUser(userId, explicitPayload = {}, userRow = null) {
  const resolved = await resolveUserVariables(userId, userRow);
  return mergeVariables(explicitPayload, resolved);
}

export { resolveUserVariables, mergeVariables, resolveVariablesForUser };

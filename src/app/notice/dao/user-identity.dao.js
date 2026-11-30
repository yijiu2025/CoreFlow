/**
 * 用户身份出参映射（内部数字主键 → 对外 uid + 展示名）
 *
 * 🔴 `User.id` 的模型注释写得很明白："专用于底层连表，绝不对外暴露"。
 * 但批次 / 审批 / 投递日志里的 createdBy、requestedBy、reviewedBy、userId
 * 历史上直接把数字主键吐给了前端，前端只能拿 `#12` 硬凑一个"用户"。
 * 本工具只在 **API 出参边界** 调用：service 层的自审校验仍用数字 id，
 * 不改内部对象，不触碰写入链路。
 *
 * 口径（每个操作人字段都输出 uid / 姓名 / 邮箱三件套）：
 *  - `createdBy`    → `createdByUid` + `createdByName` + `createdByEmail`
 *  - `requestedBy`  → `requestedByUid` + `requestedByName` + `requestedByEmail`
 *  - `reviewedBy`   → `reviewedByUid` + `reviewedByName` + `reviewedByEmail`
 *  - `approvedBy`   → `approvedByUid` + `approvedByName` + `approvedByEmail`
 *  - `submittedBy`  → `submittedByUid` + `submittedByName` + `submittedByEmail`
 *  - `userId`       → `userUid` + `username` + `userEmail`（回执/投递日志已有 username/userEmail 就保留）
 *  - `sender`       → `senderUid` + `senderName` + `senderEmail`（投递明细的批次发送人）
 *  - `editor`       → `editorUid` + `editorName` + `editorEmail`（模板的最后编辑人）
 *  - 数字主键一律从出参里删掉；查不到用户时 uid=null、姓名/邮箱为空串，
 *    绝不因为"查不到"就把内部 id 漏出去。
 *
 * 🔴 前端人员列「主要显示邮箱」：uid 只留在 title 供审计排查，不做主展示。
 *
 * @author yijiu2025
 * @since 2026-11-30
 */
import { getModel } from '../../../framework/persistence/db/index.js';

/** 只映射"操作人/收件人"语义的单数主键；userIds 是发送参数，不属于脱敏范围 */
const USER_ID_FIELDS = [
  'createdBy',
  'requestedBy',
  'reviewedBy',
  'approvedBy',
  'submittedBy',
  'userId',
  'sender',
  'editor'
];

/** 这些子树装的是业务数据（可能自带 userId 变量），不递归映射 */
const SKIP_KEYS = new Set(['config', 'payload', 'variables', 'variableDefs', 'filter', 'conditions', 'routes']);

function normalizedId(value) {
  if (value === null || value === undefined || value === '') return null;
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function collectTargets(value, targets, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 5) return;
  if (Array.isArray(value)) {
    for (const item of value) collectTargets(item, targets, depth + 1);
    return;
  }
  const fields = USER_ID_FIELDS.filter(field => Object.prototype.hasOwnProperty.call(value, field));
  if (fields.length) targets.push({ obj: value, fields });
  for (const [key, child] of Object.entries(value)) {
    if (SKIP_KEYS.has(key) || !child || typeof child !== 'object') continue;
    collectTargets(child, targets, depth + 1);
  }
}

/**
 * 把响应对象中的数字用户主键换成 uid + 姓名（原地修改并返回同一对象）
 *
 * @param {unknown} data 任意响应数据（单对象 / 数组 / 分页包）
 * @returns {Promise<unknown>} 同一份数据，已脱敏
 */
async function toPublicUserIds(data) {
  if (!data || typeof data !== 'object') return data;
  const targets = [];
  collectTargets(data, targets);
  if (targets.length === 0) return data;

  const ids = [
    ...new Set(
      targets.flatMap(({ obj, fields }) => fields.map(field => normalizedId(obj[field])).filter(id => id !== null))
    )
  ];
  let users = [];
  if (ids.length > 0) {
    try {
      users =
        (await getModel('User').findAll({
          where: { id: ids },
          attributes: ['id', 'uid', 'username', 'email'],
          raw: true
        })) || [];
    } catch {
      // 用户表不可用：照样把数字 id 抹掉，只留空 uid/姓名
      users = [];
    }
  }
  const byId = new Map(users.map(user => [Number(user.id), user]));

  for (const { obj, fields } of targets) {
    for (const field of fields) {
      const id = normalizedId(obj[field]);
      const user = id === null ? null : byId.get(id);
      const stem = field === 'userId' ? 'user' : field;
      obj[`${stem}Uid`] = user?.uid || null;
      const nameKey = field === 'userId' ? 'username' : `${field}Name`;
      if (field !== 'userId' || !obj[nameKey]) obj[nameKey] = user?.username || '';
      // 邮箱是人员列的主展示标识：uid 只留 title 供审计，主视觉走邮箱
      const emailKey = field === 'userId' ? 'userEmail' : `${field}Email`;
      if (!obj[emailKey]) obj[emailKey] = user?.email || '';
      delete obj[field];
    }
  }
  return data;
}

export { toPublicUserIds };

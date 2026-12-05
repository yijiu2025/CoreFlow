/**
 * 用户详情聚合服务（只读为主 + 单条权限编辑）
 *
 * 用户管理页点一行要回答四件事：**这个人是谁、注册了哪些应用、有哪些角色和权限、
 * 最近干了什么**。这些数据分散在 6 张表里（user / iam_role / iam_user_role /
 * sys_role_menu / audit_logs / session_logs / iam_inline_policy），
 * 前端逐个拉会变成 6 个请求且职级判定要重复 6 次 —— 所以收口成一个聚合接口。
 *
 * 职级规则（与需求一致）：
 * - **看**：职级不低于目标即可（同级能互相看）；超管不受限。
 * - **改单条权限**：必须**严格高于**目标职级（同级的两个人不能互相改权限，
 *   否则谁先动手谁就把对方降权了）；超管不受限。
 *
 * @author yijiu2025
 * @since 2026-11-12
 */
import { getModel, sequelize } from '../../../framework/persistence/db/index.js';
import { QueryTypes } from 'sequelize';
import { logAuditEvent } from '../../../framework/security/auth/index.js';
import { describeCurrentAccess } from '../services/user-access.service.js';
import userDangerService from '../services/user-danger.service.js';
import { getActorScope, getTargetScope, appLabel, activeRoleIds } from '../services/access-scope.service.js';
import userDao from '../dao/user.dao.js';
import deptDao from '../dao/dept.dao.js';
import { OPER_ONLY_SQL } from '../dao/log.dao.js';

/** 记录区展示条数（够看出"最近在忙什么"即可，完整流水在日志页） */
const RECENT_LIMIT = 10;

/*
 * 审计明细的统一投影：操作记录 / 被操作记录共用同一套字段，
 * 前端详情弹窗才能用同一份 `OperLogRow` 口径打开（见 scaffold 的 toOperRow）。
 *
 * 🔴 `user_id` 是**操作者**，`details.targetId` 才是**被操作者**。
 *    早先的 recentOps 没把 user_id 带回来 ⇒ 详情弹窗把每条本人操作都显示成
 *    「系统事件（无关联账号）」，看起来像"被操作者被记到了操作者名下"。
 *    这次把两列都带回来，口径一次说清。
 */
const AUDIT_SELECT = `SELECT a.event, a.app_id, a.ip, a.user_agent, a.details, a.created_at,
       a.user_id, u.username AS operator_name,
       JSON_UNQUOTE(JSON_EXTRACT(a.details, '$.costMs')) AS cost_ms,
       JSON_UNQUOTE(JSON_EXTRACT(a.details, '$.targetId')) AS target_id,
       JSON_UNQUOTE(JSON_EXTRACT(a.details, '$.targetUsername')) AS target_username
  FROM audit_logs a
  LEFT JOIN user_user u ON u.id = a.user_id`;

/**
 * 审计行 → 前端档案记录
 *
 * @param {object} r 查询行
 * @returns {object} 前端记录
 */
function toProfileRecord(r) {
  const targetId = r.target_id === null || r.target_id === undefined || r.target_id === '' ? null : Number(r.target_id);
  return {
    event: r.event,
    /* 历史审计里可能还是 `console`（管理后台改名前的 id），统一归并到 `admin` */
    appId: String(r.app_id || '') === 'console' ? 'admin' : r.app_id,
    ip: r.ip,
    userAgent: r.user_agent || '',
    /** 原始 details（JSON 字符串）：前端据此翻译成"删除了部门 X" */
    detail: r.details || '',
    costMs: r.cost_ms === null || r.cost_ms === undefined ? null : Number(r.cost_ms),
    /** 操作者（可能为空 = 系统写入） */
    userId: r.user_id === null || r.user_id === undefined ? null : Number(r.user_id),
    operatorName: r.operator_name || '',
    /** 被操作者（details.targetId，历史数据可能没有） */
    targetId: Number.isFinite(targetId) ? targetId : null,
    targetUsername: r.target_username || '',
    createdAt: r.created_at
  };
}

/**
 * 校验「能不能看这个人的详情」
 *
 * @param {number} actorId 操作者
 * @param {number} targetId 目标用户
 * @returns {Promise<void>}
 * @throws {Error} `FORBIDDEN:...`
 */
async function assertCanView(actorId, targetId) {
  if (Number(actorId) === Number(targetId)) return;
  const actor = await getActorScope(actorId);
  if (actor.isSuper) return;
  /*
   * 🔴 2026-11-19 起**不再按职级限制查看**。
   *
   * 列表已经改成"全部显示 + 高职级灰显不可操作"（见 `user.dao.page` 的 `manageable`）。
   * 详情若继续按职级 403，就会出现"列表里点得开、点进去报没权限"的矛盾 ——
   * 而"看得见但动不了"正是这次改法的本意。
   *
   * 现在只剩一道：**数据范围**（部门 / 应用）—— 看不见的人，详情也进不去；
   * 看得见的人，详情可以看，但能不能改由 `assertCanManageUser` 判。
   */
  const target = await getTargetScope(targetId);
  const scope = actor.dataScope;
  if (!scope) return;
  if (scope.mode === 'self') throw new Error('FORBIDDEN:你的数据范围仅限本人，不能查看他人账号');
  if (scope.mode === 'depts') {
    const allowed = new Set(scope.deptIds ?? []);
    if (!target.deptId || !allowed.has(target.deptId)) {
      throw new Error('FORBIDDEN:该用户不在你的数据范围内');
    }
  }
}

/**
 * 校验「能不能改这个人的单条权限」
 *
 * @param {number} actorId 操作者
 * @param {number} targetId 目标用户
 * @returns {Promise<void>}
 * @throws {Error} `FORBIDDEN:...`
 */
async function assertCanEditPermissions(actorId, targetId) {
  if (Number(actorId) === Number(targetId)) {
    throw new Error('FORBIDDEN:不能修改自己的权限（会把自己锁在外面）');
  }
  const actor = await getActorScope(actorId);
  if (actor.isSuper) return;
  const target = await getTargetScope(targetId);
  if (actor.maxRank <= target.maxRank) {
    throw new Error('FORBIDDEN:只能调整职级低于自己的账号');
  }
}

/**
 * 读取内联策略（该用户该应用的 Allow / Deny 列表）
 *
 * @param {number} userId 用户 ID
 * @param {string} appId 应用 ID
 * @returns {Promise<{allow: string[], deny: string[]}>}
 */
async function readInline(userId, appId) {
  const row = await getModel('InlinePolicy').findOne({ where: { user_id: Number(userId), app_id: appId } });
  const policy = row?.policy;
  const doc = typeof policy === 'string' ? JSON.parse(policy) : policy;
  const allow = [];
  const deny = [];
  for (const stmt of doc?.Statement ?? []) {
    for (const action of stmt.Action ?? []) {
      if (stmt.Effect === 'Allow') allow.push(action);
      else if (stmt.Effect === 'Deny') deny.push(action);
    }
  }
  return { allow: Array.from(new Set(allow)), deny: Array.from(new Set(deny)) };
}

class UserProfileService {
  /**
   * 用户详情（概览 / 应用 / 角色权限 / 记录）
   *
   * @param {object} params 参数
   * @param {number} params.actorId 操作者用户 ID
   * @param {number} params.targetId 目标用户 ID
   * @returns {Promise<object>} 聚合详情
   */
  async profile({ actorId, targetId }) {
    const id = Number(targetId);
    await assertCanView(actorId, id);

    /*
     * 字段显式列出（原来 `findByPk(id, { raw: true })` 取整行）：
     * 详情只用到这 9 列，写清楚之后"某个字段被悄悄加进响应"这种事不会再发生。
     */
    const user = await userDao.findBrief(id, [
      'id',
      'uid',
      'username',
      'email',
      'avatar',
      'status',
      'dept_id',
      'rank_level',
      'created_at',
      'delete_version'
    ]);
    if (!user) throw new Error('NOT_FOUND:用户不存在');

    const [dept, postRefs, roleIds, access, apps, ops, targeted, logins, inlineRows] = await Promise.all([
      user.dept_id ? deptDao.findById(user.dept_id) : null,
      this.postsOf(id),
      // 完整角色 ID（不经 `describeCurrentAccess` 的可见性裁剪）：这是**回填表单**用的，
      // 只回填看得见的那几条，保存时会把其余角色当成"用户主动摘掉"整片删掉。
      activeRoleIds(id),
      describeCurrentAccess(id),
      userDangerService.listApps(id),
      this.recentOps(id),
      this.recentTargeted(id),
      this.recentLogins(id),
      getModel('InlinePolicy').findAll({ where: { user_id: id }, raw: true })
    ]);

    // 内联策略按应用分组：前端要按"每条权限"显示 允许 / 拒绝 / 继承
    const inline = [];
    for (const row of inlineRows) {
      const { allow, deny } = await readInline(id, row.app_id);
      inline.push({ appId: row.app_id, appLabel: appLabel(row.app_id), allow, deny });
    }

    /*
     * 可操作性：与列表同一个判据（操作者职级 > 目标职级，超管恒真）。
     * 详情页的操作区据此整块灰掉 —— 列表已经灰了，点进详情却按钮全亮，
     * 用户会以为是"这里能改"，点下去才吃 403。
     */
    const actorScope = await getActorScope(actorId);
    const targetScope = await getTargetScope(id);
    // 自己那页恒可操作（改自己的资料不该被职级挡住），与 `assertCanManageUser` 同一规则
    const isSelf = Number(actorId) === Number(id);
    const manageable =
      isSelf || Boolean(actorScope.isSuper) || Number(actorScope.maxRank) > Number(targetScope.maxRank);

    return {
      manageable,
      user: {
        id: Number(user.id),
        uid: user.uid,
        username: user.username,
        email: user.email || '',
        avatar: user.avatar || '',
        status: Number(user.status),
        deptId: user.dept_id ? Number(user.dept_id) : null,
        /** 人员职级：详情页要显示，编辑弹窗用它做初值 */
        rankLevel: Number(user.rank_level) || 0,
        deptName: dept?.name || '',
        postNames: postRefs.names,
        /** 岗位 ID（编辑回填用；名字会重名 / 可改名，反查必错） */
        postIds: postRefs.ids,
        /** 完整角色 ID（编辑回填用，含当前操作者看不见的角色，见 Promise.all 注释） */
        roleIds,
        createdAt: user.created_at,
        deleteVersion: Number(user.delete_version || 0)
      },
      access,
      apps,
      inline,
      /** 该用户作为操作者做了什么（audit_logs.user_id = 该用户） */
      recentOps: ops,
      /** 该用户作为被操作者发生了什么（details.targetId = 该用户） */
      recentTargeted: targeted,
      /** 该用户的登录 / 登出流水（session_logs） */
      recentLogins: logins,
      /** 当前操作者能否编辑这个人的权限（前端据此决定开关是否可点） */
      canEdit: await this.canEdit(actorId, id)
    };
  }

  /**
   * 岗位（ID + 名称）
   *
   * 两样都要：详情页展示用名字，编辑回填只能用 ID —— 名字会重名、可改名，
   * 反查会静默选错岗位。
   *
   * @param {number} userId 用户 ID
   * @returns {Promise<{ids: number[], names: string[]}>} 岗位 ID 与名称
   */
  async postsOf(userId) {
    const rows = await getModel('SysUserPost').findAll({
      where: { user_id: userId },
      attributes: ['post_id'],
      raw: true
    });
    const ids = rows.map(r => Number(r.post_id)).filter(n => n > 0);
    if (ids.length === 0) return { ids: [], names: [] };
    const posts = await getModel('SysPost').findAll({ where: { id: ids }, attributes: ['id', 'name'], raw: true });
    return {
      // 顺序跟 `ids` 走：关联表里先挂的排前面，UI 上顺序稳定（findAll 的返回顺序不可依赖）
      ids: posts.map(p => Number(p.id)),
      names: posts.map(p => p.name)
    };
  }

  /**
   * 最近操作（审计日志）
   *
   * @param {number} userId 用户 ID
   * @returns {Promise<Array<object>>} 最近若干条
   */
  async recentOps(userId) {
    const rows = await sequelize.query(
      `${AUDIT_SELECT}
        WHERE a.user_id = :userId AND ${OPER_ONLY_SQL}
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT ${RECENT_LIMIT}`,
      { type: QueryTypes.SELECT, replacements: { userId: Number(userId) } }
    );
    return rows.map(toProfileRecord);
  }

  /**
   * 最近被操作（别人 / 系统对这个账号做了什么）
   *
   * 🔴 与 `recentOps` 是**两个正交口径**，不能混在一个列表里：
   *    - 操作记录：`audit_logs.user_id = 该用户`，回答"他做了什么"；
   *    - 被操作记录：`details.targetId = 该用户`，回答"谁把他怎么了"。
   *  系统写入（user_id 为空）也能命中这里 —— 这正是"系统改了账号"唯一的查看入口。
   *
   * @param {number} userId 用户 ID
   * @returns {Promise<Array<object>>} 最近若干条
   */
  async recentTargeted(userId) {
    const rows = await sequelize.query(
      `${AUDIT_SELECT}
        WHERE CAST(JSON_UNQUOTE(JSON_EXTRACT(a.details, '$.targetId')) AS UNSIGNED) = :userId
          AND ${OPER_ONLY_SQL}
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT ${RECENT_LIMIT}`,
      { type: QueryTypes.SELECT, replacements: { userId: Number(userId) } }
    );
    return rows.map(toProfileRecord);
  }

  /**
   * 最近登录（会话日志）
   *
   * @param {number} userId 用户 ID
   * @returns {Promise<Array<object>>} 最近若干条
   */
  async recentLogins(userId) {
    const rows = await sequelize.query(
      `SELECT l.event, l.app_id, l.ip, l.location, l.user_agent, l.details, l.created_at
         FROM session_logs l
        WHERE l.user_id = :userId
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT ${RECENT_LIMIT}`,
      { type: QueryTypes.SELECT, replacements: { userId: Number(userId) } }
    );
    return rows.map(r => ({
      event: r.event,
      appId: String(r.app_id || '') === 'console' ? 'admin' : r.app_id,
      ip: r.ip,
      location: r.location || '',
      userAgent: r.user_agent || '',
      /** 失败原因等附加信息（登录失败时前端要能说清"为什么"） */
      detail: r.details || '',
      failed: String(r.event || '').includes('FAIL'),
      createdAt: r.created_at
    }));
  }

  /**
   * 当前操作者能否改这个人的权限（前端用，不抛错）
   *
   * @param {number} actorId 操作者
   * @param {number} targetId 目标
   * @returns {Promise<boolean>} 可否编辑
   */
  async canEdit(actorId, targetId) {
    try {
      await assertCanEditPermissions(actorId, targetId);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 设置某条权限的处置：允许 / 拒绝 / 恢复继承
   *
   * 写的是 `iam_inline_policy`（PBAC 的"个人策略"），与角色 policy 叠加：
   * Deny 优先于 Allow（与 `buildUserEffectivePolicy` 同一口径）。
   *
   * @param {object} params 参数
   * @param {number} params.actorId 操作者用户 ID
   * @param {number} params.targetId 目标用户 ID
   * @param {string} params.appId 应用
   * @param {string} params.code 权限码
   * @param {'allow'|'deny'|'inherit'} params.effect 处置
   * @param {object} [params.request] Fastify 请求（审计用）
   * @returns {Promise<object>} 变更后的该应用内联策略
   */
  async setPermission({ actorId, targetId, appId, code, effect, request }) {
    const id = Number(targetId);
    await assertCanEditPermissions(actorId, id);
    const action = String(code || '').trim();
    if (!action) throw new Error('INVALID_PARAM:权限码不能为空');
    if (!['allow', 'deny', 'inherit'].includes(effect)) throw new Error('INVALID_PARAM:不支持的处置');

    const InlinePolicy = getModel('InlinePolicy');
    const row = await InlinePolicy.findOne({ where: { user_id: id, app_id: appId } });
    const current = typeof row?.policy === 'string' ? JSON.parse(row.policy) : row?.policy;
    const statements = (current?.Statement ?? []).map(stmt => ({
      Effect: stmt.Effect,
      Action: [...(stmt.Action ?? [])]
    }));

    // 先把这个码从所有分支里摘掉，再按需要挂回去 —— 保证一个码只出现在一处
    for (const stmt of statements) {
      stmt.Action = stmt.Action.filter(a => a !== action);
    }
    if (effect !== 'inherit') {
      const targetEffect = effect === 'allow' ? 'Allow' : 'Deny';
      let stmt = statements.find(s => s.Effect === targetEffect);
      if (!stmt) {
        stmt = { Effect: targetEffect, Action: [] };
        statements.push(stmt);
      }
      stmt.Action.push(action);
    }

    const cleaned = statements.filter(stmt => stmt.Action.length > 0);
    const doc = { Version: '2026-06-06', Statement: cleaned };

    if (cleaned.length === 0) {
      // 全摘干净 = 没有任何个人策略，删行而不是留一条空壳
      if (row) await row.destroy();
    } else if (row) {
      row.policy = doc;
      await row.save();
    } else {
      await InlinePolicy.create({ user_id: id, app_id: appId, policy: doc });
    }

    // 权限变了必须留痕：谁能单独改别人的权限，是最需要可追溯的动作之一。
    // 带上 targetUsername：日志列表只显示 `#26` 时，事后根本认不出是谁。
    const targetUser = await userDao.findBrief(id, ['username']);
    await logAuditEvent({
      type: 'USER_PERMISSION_INLINE',
      userId: actorId,
      ip: request?.ip,
      userAgent: request?.headers?.['user-agent'] || '',
      appId: 'admin',
      details: { targetId: id, targetUsername: targetUser?.username || '', appId, code: action, effect }
    });

    return { appId, appLabel: appLabel(appId), ...(await readInline(id, appId)) };
  }
}

const userProfileService = new UserProfileService();

export default userProfileService;

/**
 * 用户管理接口
 *
 * GET    /admin/v1/users                 —— 分页列表（含部门 / 角色 / 岗位）
 * GET    /admin/v1/users/options         —— 表单引用选项
 * POST   /admin/v1/users                 —— 新建（用户 + 凭证 + 角色 + 岗位）
 * PUT    /admin/v1/users/:id             —— 编辑
 * PUT    /admin/v1/users/:id/status      —— 启用 / 冻结
 * GET    /admin/v1/users/export          —— 导出 CSV（按列表当前的筛选条件）
 * POST   /admin/v1/users/import/challenge —— 批量导入·二次验证（绑定本批内容指纹）
 * POST   /admin/v1/users/import          —— 批量导入（需 stepUp；CSV 在前端解析成行）
 * GET    /admin/v1/users/:id/grants      —— 授权历史（授予 / 取消流水）
 * POST   /admin/v1/users/roles/batch     —— 批量授权（追加 / 移除）
 *
 * 二次验证（高危写操作的前置条件）：
 * GET    /admin/v1/stepup/factors                  —— 我可用哪些验证方式（脱敏邮箱 / 有无密码）
 * POST   /admin/v1/stepup/challenge                —— 为「某动作 + 某目标」签发一次性凭据
 *
 * 账号高危操作（请求体带 `stepUp: { challengeId, code | password }`）：
 * GET    /admin/v1/users/:id/deletion              —— 待执行的注销申请
 * POST   /admin/v1/users/:id/deletion              —— 发起删除（缓冲期，到期才清数据）
 * POST   /admin/v1/users/:id/deletion/:rid/cancel   —— 撤销注销
 * GET    /admin/v1/users/:id/apps                  —— 该用户在各应用的账号状态
 * POST   /admin/v1/users/:id/apps/:appId/deactivation —— 只注销该应用的账号
 * GET    /admin/v1/users/:id/temp-password         —— 当前有效的临时密码（无明文）
 * POST   /admin/v1/users/:id/temp-password         —— 签发临时密码（明文只返回一次）
 *
 * 🔴 **二次验证默认是邮箱验证码，不是密码**：本仓大量账号用邮箱验证码登录、从没设过
 *    密码，对它们密码框是死路。密码只在"绑了密码但没绑邮箱"时作为后备
 *    （`app/admin/services/stepup.service.js`）。
 *
 * 🔴 **仍然没有「重置密码」**，这是刻意的：管理员代改密码等于绕过"本人知情"，
 *    谁都能悄悄接管任意下级账号，前面所有职级限制都会失效。密码只能本人改 ——
 *    需要临时进入别人账号时，用**临时密码**（短时、一次性、全程留痕、可作废），
 *    而不是改掉他的密码。
 *
 * 🔴 **「删除」不是立刻抹数据**：先立注销申请（立即拒登录），到期由定时任务正式清理
 *    （见 `app/user/services/deactivation.service.js`），期间可撤销。误删不可逆，
 *    而交接期间账号往往还被别处引用着。
 *
 * 手机号为密文存储，列表与导出均不返回（脱敏口径与 `app/user` 一致）。
 *
 * @author yijiu2025
 * @since 2026-11-09
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { ADMIN_PERMISSIONS } from '../../../app/admin/permission/index.js';
import userDao from '../../../app/admin/dao/user.dao.js';
import logDao from '../../../app/admin/dao/log.dao.js';
import roleDao from '../../../app/admin/dao/role.dao.js';
import deptDao from '../../../app/admin/dao/dept.dao.js';
import grantDao from '../../../app/admin/dao/grant.dao.js';
import {
  appLabel,
  canWriteApp,
  loadRoles,
  getActorScope,
  getTargetScope,
  assertCanManageUser,
  assertGrantable,
  assertCanSetRank,
  planRoleChange
} from '../../../app/admin/services/access-scope.service.js';
import { describeCurrentAccess } from '../../../app/admin/services/user-access.service.js';
import userProfileService from '../../../app/admin/services/user-profile.service.js';
import { resolveDataScope, assertDeptWritable } from '../../../app/admin/services/data-scope.service.js';
import {
  buildRoleLookup,
  resolveImportRoles,
  importFingerprint
} from '../../../app/admin/services/import-roles.service.js';
import userDangerService from '../../../app/admin/services/user-danger.service.js';
import stepUpService from '../../../app/admin/services/stepup.service.js';
import { withFail } from '../../../app/admin/utils/respond.js';
import { logAuditEvent } from '../../../framework/security/auth/index.js';
import { listOnlineSessions } from '../../../app/admin/services/dashboard.service.js';
import { listAppIds } from '../../../framework/config/app-registry.js';
import {
  USER_EVENTS,
  auditUser,
  diffProfile,
  roleNamesOf,
  statusText
} from '../../../app/admin/services/user-audit.service.js';

/**
 * 二次验证凭据（三个高危写接口共用）
 *
 * `challengeId` 必须来自 `POST /stepup/challenge`：那是"为某动作某目标签发的一次性
 * 凭据"。`code` 与 `password` 二选一（由挑战记录里的 method 决定，服务端判定），
 * 但**都允许缺省**——缺了会得到 428「该操作需要二次验证」，前端据此引导用户先发码。
 */
const STEP_UP_SCHEMA = {
  type: 'object',
  required: ['challengeId'],
  properties: {
    challengeId: { type: 'string', minLength: 1, maxLength: 64 },
    code: { type: 'string', maxLength: 12 },
    password: { type: 'string', maxLength: 128 }
  }
};

/**
 * 批量导入的行定义
 *
 * 两个接口共用（签发凭据 `/users/import/challenge` 与真正导入 `/users/import`）：
 * 形状必须完全一致，否则会出现"按 A 形状验证、按 B 形状执行"的错位。
 */
const IMPORT_ROWS_SCHEMA = {
  type: 'array',
  minItems: 1,
  maxItems: 500,
  items: {
    type: 'object',
    required: ['username', 'password'],
    properties: {
      username: { type: 'string', minLength: 1, maxLength: 50 },
      email: { type: 'string', maxLength: 100 },
      password: { type: 'string', minLength: 8, maxLength: 128 },
      /** 部门名（按名称匹配，找不到即该行失败） */
      dept: { type: 'string', maxLength: 50 },
      /** 角色（编码或名称均可，多个用 | 分隔，由前端拆成数组） */
      roles: { type: 'array', items: { type: 'string', maxLength: 50 }, default: [] }
    }
  }
};

/**
 * 当前操作人（写授权流水用）
 *
 * 不查库：`request.state.user` 里已有会话快照的 userId / username，
 * 流水只记"谁点的"，快照足够，且避免每次写操作多一次查询。
 *
 * @param {import('fastify').FastifyRequest} request 请求
 * @returns {{ id: number|null, username: string }} 操作人
 */
function actorOf(request) {
  const user = request.state?.user;
  return {
    id: user?.userId ? Number(user.userId) : null,
    username: user?.username || '未知'
  };
}

/**
 * 取「操作者」与「目标用户」的授权范围画像
 *
 * 每次请求现查，不用会话快照：管理员自己被改过角色后，会话里的权限位可能还没刷新，
 * 拿旧快照判定会放过本该拒绝的操作。代价是两次 IN 查询（走主键索引）。
 *
 * @param {import('fastify').FastifyRequest} request 请求
 * @param {number} targetUserId 目标用户 ID
 * @param {string} [action='操作'] 动作名（用于 403 文案）
 * @returns {Promise<{operatorId: number, actor: object, target: object}>} 画像
 */
async function scopeOf(request, targetUserId, action = '操作') {
  const operatorId = Number(request.state.user?.userId);
  const [actor, target] = await Promise.all([getActorScope(operatorId), getTargetScope(targetUserId)]);
  assertCanManageUser(actor, target, targetUserId, operatorId, { action });
  return { operatorId, actor, target };
}

/** 列表查询参数 schema（没有 schema 时 limit=abc 会变成 NaN 触发 500） */
const listQuerySchema = {
  type: 'object',
  properties: {
    pageNum: { type: 'integer', minimum: 1, default: 1 },
    pageSize: { type: 'integer', minimum: 1, maximum: 200, default: 20 },
    // 账号 / 邮箱 / 设备码（三者任一命中）；前端只用一个搜索框
    keyword: { type: 'string', maxLength: 100 },
    deptId: { type: 'integer', minimum: 0 },
    /*
     * 设备码（子串）—— **AND 语义**：只留这台设备登过的账号，用于精确排查/导出。
     * 一般"找人"走 keyword 就够了（那里已把设备码并进 OR），前端也只剩一个搜索框；
     * 这个参数保留给旧链接与外部调用方。
     */
    deviceId: { type: 'string', maxLength: 100 },
    // 子应用筛选：只看在该应用里有角色的人（GLOBAL 角色不参与）
    appId: { type: 'string', maxLength: 64 },
    // -2 = 待注销（发起删除、缓冲期内）：要能作为筛选条件
    status: { type: 'integer', enum: [-2, -1, 0, 1] },
    /*
     * 只看「一个有效角色都没有」的账号
     *
     * 为什么需要：用户列表对非超管会自动只留"在他管理的应用里有角色"的人（应用域），
     * 于是**角色被撤销的账号直接从列表里消失** —— 超管想补授权都找不到入口
     * （2026-11-20 反馈：某账号只有超管看得见，观察者看不见）。
     * 这条筛选就是给超管"主动捞出来补授权"用的。
     */
    noRole: { type: 'boolean', default: false },
    /** 只看当前在线（Redis 有效会话有 uid）的用户 */
    online: { type: 'boolean', default: false },
    /** 按在线会话来源应用筛选（与 online 取交集；无需先开 online） */
    onlineApp: { type: 'string', maxLength: 64, default: '' },
    /**
     * 按相关性排序（完全相等 > 账号前缀 > 邮箱前缀 > 其它）
     *
     * 给"先搜后选"的场景用（负责人下拉）。用户列表页不开：
     * 那里"最新的在前"才是预期。
     */
    rankByKeyword: { type: 'boolean', default: false }
  }
};

/**
 * 把用户行转成 CSV 单元格（防公式注入）
 *
 * @param {unknown} value 原值
 * @returns {string} 可安全写入 CSV 的文本
 */
function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  const guarded = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${guarded.replace(/"/g, '""')}"`;
}

/**
 * 用户列表 / 导出的应用域过滤条件
 *
 * 非跨应用管理员只能看到「在他管理的应用里有角色」的用户 —— 否则列表里全是改不了的
 * 行（按钮全灰），比看不到更让人困惑。`null` = 不过滤（超管 / 后台管理员）。
 *
 * @param {import('fastify').FastifyRequest} request 请求
 * @returns {Promise<string[]|null>} 允许的应用 ID 列表（null 表示不限）
 */
function scopeAppIdsFrom(actor) {
  if (actor.isSuper || actor.crossApp) return null;
  return [...actor.apps];
}

async function registerUserRoutes(fastify) {
  registerGroupMetadata({
    name: 'adminUser',
    alias: '管理后台用户',
    description: '用户列表、创建、编辑、状态、重置密码、导出',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'adminUserList',
    alias: '用户列表',
    method: 'GET',
    url: '/users',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.READ,
    schema: { querystring: listQuerySchema },
    handler: withFail(async (request, reply) => {
      const {
        pageNum = 1,
        pageSize = 20,
        keyword = '',
        deptId = null,
        appId = null,
        status = null,
        noRole = false,
        rankByKeyword = false,
        deviceId = '',
        online = false,
        onlineApp = ''
      } = request.query;
      const actorId = request.state.user?.userId;
      /*
       * 三个限制一次取全（`getActorScope` 内部会顺带解析 dataScope，
       * 原来这里调两次等于把 UserRole/Role/Dept/RoleApp 各查两遍）：
       *   · dataScope   —— 行级范围（部门 + 应用）：**决定看得见哪些行**
       *   · scopeAppIds —— 角色应用域
       *   · actorRank   —— 操作者职级：**只决定哪些行可操作**（不再过滤可见性）
       */
      /*
       * 在线筛选：从 Redis 有效会话取**用户主键 id**，分页前落到 where.id 与其它条件取交集。
       * Redis 不可用时返回空列表，比静默返回全量更诚实（卡片会回落日志口径）。
       */
      const onlineSessions = await listOnlineSessions();
      const onlineSet = new Set(onlineSessions?.keys() ?? []);
      let onlineIds = null;
      if (onlineApp) {
        // 按在线会话来源应用筛：命中的是**用户主键 id**（不是 uid），与 DAO 的数据权限取交集
        onlineIds = [...(onlineSessions ?? [])].filter(([, apps]) => apps.has(onlineApp)).map(([userId]) => userId);
      } else if (online) {
        onlineIds = [...onlineSet];
      }
      const actor = await getActorScope(actorId);
      const dataScope = { ...(await resolveDataScope(actorId)), actorId };
      const actorRank = actor.isSuper ? null : actor.maxRank;
      const { rows, total } = await userDao.page({
        pageNum,
        pageSize,
        keyword,
        deptId,
        appId,
        status,
        deviceId,
        dataScope,
        scopeAppIds: scopeAppIdsFrom(actor),
        actorRank,
        // 自己那行恒可操作（改自己的资料不该被职级挡住）
        operatorId: Number(actorId),
        noRole,
        rankByKeyword,
        onlineIds
      });
      /*
       * 附上「待执行的注销申请」：删除是缓冲期语义，列表里必须能看出
       * "这个人已经被发起删除、还有几天到期" —— 否则管理员会以为没删成功又点一次。
       * 一次 IN 查询，不做 N+1（见 pendingByUsers）。
       */
      const userIds = rows.map(row => Number(row.id));
      const [pending, lastLogin] = await Promise.all([
        userDangerService.pendingByUsers(userIds),
        logDao.lastLoginByUsers(userIds)
      ]);
      const withDeletion = rows.map(row => {
        const uid = String(row.id);
        const login = lastLogin.get(Number(row.id));
        return {
          ...row,
          deletion: pending.get(Number(row.id)) || null,
          // 🔴 与看板同源：Redis 有效会话算在线；否则回落最近登录时间，前端显示「N 天前」
          online: onlineSet.has(uid),
          onlineApps: [...(onlineSessions?.get(uid) ?? [])],
          lastActiveAt: login?.at ?? null,
          lastLoginApp: login?.appId ?? null
        };
      });
      return reply.result.success('获取成功', { rows: withDeletion, total, pageNum, pageSize });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserOptions',
    alias: '用户引用选项',
    method: 'GET',
    url: '/users/options',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.READ,
    handler: withFail(async (request, reply) => {
      // 角色候选只取已注册应用：已卸载应用的角色不该再出现在下拉里（选了也没接口可用）
      const data = await userDao.options({ appIds: ['GLOBAL', ...listAppIds()] });
      /*
       * 选项按「当前操作者能碰到什么」标注，前端据此把不可管的角色灰掉/隐藏。
       *
       * 为什么不让前端自己算：范围规则（应用域 + 职级 + 超管）只有一套，放在后端
       * 才能保证"显示不出来"与"提交被拒"是同一个判据 —— 两边各写一份必然漂移。
       * 前端仍然会拿到 `app_label`，用于按应用分组排版。
       */
      const actor = await getActorScope(request.state.user?.userId);
      /*
       * 已卸载应用的角色不展示（2026-11-21）：库里保留行，但界面按当前注册的应用过滤 ——
       * 应用都删了，它的权限就是关闭状态，继续列出来只会让人以为还能授权。
       */
      const registeredApps = new Set(['GLOBAL', ...listAppIds()]);
      const roles = data.roles
        .filter(role => registeredApps.has(String(role.app_id || 'GLOBAL')))
        .map(role => ({
          ...role,
          app_label: appLabel(role.app_id),
          manageable: canWriteApp(actor, role.app_id) && (actor.isSuper || Number(role.rank_level) < actor.maxRank)
        }));
      /*
       * 下拉候选 = **该账号实际被授权的可见应用**（`dataScope.appIds`）。
       *
       * 不能用 `canWriteApp` 判：持 `admin` 应用角色的人（哪怕只是观察者）会被算成
       * `crossApp`，那里一律放行 —— 结果"只勾了两个应用"的角色，下拉里照样列全部。
       * 用数据范围本身当判据，才能保证"能筛的"就是"配置了可见的应用"。
       *
       * `appIds` 为 `null` 只出现在超管（或表不可用）——那时退回应用域。
       */
      const dataScope = await resolveDataScope(request.state.user?.userId);
      const visibleApps = Array.isArray(dataScope.appIds) ? new Set(dataScope.appIds.map(String)) : null;
      const apps = [...new Set(roles.map(role => role.app_id))]
        .filter(id => (visibleApps ? visibleApps.has(String(id)) : canWriteApp(actor, id)))
        .map(id => ({ id, label: appLabel(id) }));
      return reply.result.success('获取成功', {
        ...data,
        roles,
        apps,
        scope: {
          // 数据范围里的应用同样只留已注册的：卸载后的应用不再参与筛选
          appIds: [...actor.apps].filter(id => registeredApps.has(String(id))),
          crossApp: actor.crossApp,
          maxRank: actor.maxRank,
          isSuper: actor.isSuper
        }
      });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserCreate',
    alias: '新建用户',
    method: 'POST',
    url: '/users',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.CREATE,
    schema: {
      body: {
        type: 'object',
        required: ['username', 'password'],
        properties: {
          username: { type: 'string', minLength: 1, maxLength: 50 },
          email: { type: 'string', maxLength: 100 },
          password: { type: 'string', minLength: 8, maxLength: 128 },
          deptId: { type: ['integer', 'null'], minimum: 0 },
          status: { type: 'integer', enum: [-1, 0, 1], default: 1 },
          /** 人员职级（0-99）：角色里的最高权重是**下限**，这里可以更高，不能更低 */
          rankLevel: { type: 'integer', minimum: 0, maximum: 99, default: 0 },
          roleIds: { type: 'array', items: { type: 'integer', minimum: 1 }, default: [] },
          postIds: { type: 'array', items: { type: 'integer', minimum: 1 }, default: [] }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      // 新建时的角色授予同样受范围约束：否则「建个新号再给它超管」就是一条提权捷径
      const actor = await getActorScope(request.state.user?.userId);
      await assertGrantable(actor, request.body.roleIds);
      /*
       * 职级上限：新建时也不能造出一个"不低于自己"的账号 ——
       * 否则"建个新号再把它提权"就是一条绕过 `assertCanManageUser` 的捷径。
       */
      if (request.body.rankLevel) assertCanSetRank(actor, request.body.rankLevel, { action: '创建' });
      /*
       * 部门范围：能看见 != 能往里塞人。
       * 原来只有导入校验部门，创建这条路可以直接往任意部门建号 —— 建完还从自己列表里消失。
       */
      assertDeptWritable(await resolveDataScope(request.state.user?.userId), request.body.deptId ?? null, {
        action: '创建'
      });
      const user = await userDao.create(request.body, actorOf(request));
      /*
       * 新建留痕
       *
       * 建号同时会带一批角色 —— 这既是"造了一个能登录的身份"，也可能是一次提权。
       * 这条路径原来一条审计都没有，事后查不出「这个号是谁建的、给了什么角色」。
       */
      await auditUser(request, USER_EVENTS.CREATE, {
        targetId: user.id,
        targetUsername: user.username || request.body.username,
        details: {
          deptId: request.body.deptId ?? null,
          status: request.body.status ?? 1,
          statusText: statusText(request.body.status ?? 1),
          roleIds: request.body.roleIds || [],
          roleNames: await roleNamesOf(request.body.roleIds),
          postIds: request.body.postIds || []
        }
      });
      return reply.result.success('创建成功', { id: user.id, uid: user.uid });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserUpdate',
    alias: '编辑用户',
    method: 'PUT',
    url: '/users/:id',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.UPDATE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: {
        type: 'object',
        properties: {
          username: { type: 'string', minLength: 1, maxLength: 50 },
          email: { type: 'string', maxLength: 100 },
          deptId: { type: ['integer', 'null'], minimum: 0 },
          status: { type: 'integer', enum: [-1, 0, 1] },
          /*
           * 人员职级（0-99）：**人**的层级，决定他能管理多高的人。
           * 与角色权重（`iam_role.rank_level`）是两件事，别混。
           */
          rankLevel: { type: 'integer', minimum: 0, maximum: 99 },
          roleIds: { type: 'array', items: { type: 'integer', minimum: 1 } },
          postIds: { type: 'array', items: { type: 'integer', minimum: 1 } }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const targetId = Number(request.params.id);
      const { operatorId, actor, target } = await scopeOf(request, targetId, '编辑');

      /*
       * 资料字段的变更前快照
       *
       * `getTargetScope` 只返回角色画像（roleIds / 职级），不含账号、邮箱、部门、状态。
       * 审计要的是"从什么改成什么"，update 之后再查就只能看到改完的值，所以先取一次。
       */
      const beforeRow = await userDao.findBrief(targetId, ['username', 'email', 'dept_id', 'status', 'rank_level']);

      /**
       * 角色变更走「范围规划」而不是直接透传：
       *   · 只覆盖可写应用内的角色，范围外的原样保留（`replaceRoles` 是全量覆盖语义，
       *     直接透传会让一个应用管理员把别人在其他应用的角色连带删光）；
       *   · 越权应用、超越职级的授予在规划阶段就 403。
       */
      const body = { ...request.body };
      /*
       * 职级上限：不能把人设成"不低于自己"。
       *
       * 与 `assertCanManageUser` 的 `>=` 同一条线 —— 否则会出现"我把亲信提到和我同级，
       * 从此谁也管不了谁"的空洞。超管不受限（99 是天然上限）。
       */
      if (body.rankLevel !== undefined && body.rankLevel !== null) {
        assertCanSetRank(actor, body.rankLevel);
      }
      // 变更前的角色集合：审计要的是"从什么改成什么"，update 之后就取不到了
      const beforeRoleIds = Array.isArray(target?.roleIds) ? target.roleIds.map(Number) : [];
      if (Array.isArray(body.roleIds)) {
        const plan = await planRoleChange({ actor, target, submittedRoleIds: body.roleIds });
        body.roleIds = plan.finalRoleIds;
      }

      /**
       * 🔴 自己改自己的账号，能改什么（2026-11-21）
       *
       * 普通用户：**角色**不可自己改（角色变更等于权限变更，必须由职级更高的人做）；
       * 其余字段仍可维护。
       *
       * 超管：**允许账号名、邮箱、部门、岗位**。超管默认拥有全部权限（policy 是 `*`），
       * 角色对它没有意义；**状态与职级**不该由自己在用户表单里动 —— 冻结/降级自己
       * 等于自锁，需要时由另一个超管或运维处理。
       *
       * 这两条同时取代了原来「不能移除自己的全部管理权限」的自锁保护：自己已经完全
       * 不能改角色，自锁风险不复存在；而旧判据在"角色没变"时也会误伤 —— 只持有
       * `admin:user:update`（policy 里没有 `admin:*`）的账号改个昵称就会被判成自锁。
       */
      if (targetId === operatorId) {
        if (actor.isSuper) {
          const blocked = [];
          if (body.status !== undefined && Number(body.status) !== Number(beforeRow?.status ?? 1)) {
            blocked.push('状态');
          }
          if (body.rankLevel !== undefined && Number(body.rankLevel) !== Number(beforeRow?.rank_level ?? 0)) {
            blocked.push('职级');
          }
          if (Array.isArray(body.roleIds)) {
            const before = new Set(beforeRoleIds);
            const after = new Set(body.roleIds.map(Number));
            if (before.size !== after.size || [...after].some(id => !before.has(id))) blocked.push('角色');
          }
          if (blocked.length > 0) {
            throw new Error(
              `FORBIDDEN:超级管理员只能修改自己的账号、邮箱、部门与岗位（${blocked.join('、')}不可自行修改）`
            );
          }
        } else if (Array.isArray(body.roleIds)) {
          const before = new Set(beforeRoleIds);
          const after = new Set(body.roleIds.map(Number));
          const changed = before.size !== after.size || [...after].some(id => !before.has(id));
          if (changed) {
            throw new Error('FORBIDDEN:不能修改自己账号的角色，请让职级更高的管理员调整');
          }
        }
      }
      const ok = await userDao.update(targetId, body, actorOf(request));
      if (!ok) throw new Error('NOT_FOUND:用户不存在');

      /*
       * 资料字段留痕
       *
       * 原来这里只在角色变化时记 `ROLE_ASSIGNED`，改账号、改邮箱、换部门、切状态
       * 一律无痕 —— 而"把某人换到另一个部门"本身就是数据可见范围的变更。
       * 只记 diff 非空的字段，避免每次保存都刷一条"什么都没改"的日志。
       */
      const changes = diffProfile(beforeRow, body);
      if (changes.length > 0) {
        await auditUser(request, USER_EVENTS.UPDATE, {
          targetId,
          targetUsername: beforeRow?.username || '',
          details: { changes }
        });
      }

      /*
       * 角色变更留痕
       *
       * 「给某个用户加/收一个角色」是后台最敏感的动作之一（等于给了/收了一批能力），
       * 这里原先**一条都不记** —— 事后只能看到这个人某天登录过，查不出是谁给他提的权。
       * 用 `ROLE_ASSIGNED`（前端摘要已有该事件，避免再造一个事件码）：
       *   · `roleId` 保留单值（兼容既有摘要与 iam.js 的老写法）；
       *   · `added` / `removed` 给全量差集，一次改多个角色也能说清。
       */
      if (Array.isArray(body.roleIds)) {
        const afterRoleIds = body.roleIds.map(Number);
        const added = afterRoleIds.filter(id => !beforeRoleIds.includes(id));
        const removed = beforeRoleIds.filter(id => !afterRoleIds.includes(id));
        if (added.length > 0 || removed.length > 0) {
          const changed = [...added, ...removed];
          /*
           * 名字解析走 `roleDao.findNames`：与「批量授权」「新建用户」的审计同源。
           * 原来这里自己 findAll 再拼 Map，和 `user-audit.roleNamesOf` 是两份实现。
           */
          const [names, targetUser] = await Promise.all([
            roleDao.findNames(changed),
            userDao.findBrief(targetId, ['id', 'uid', 'username'])
          ]);
          const nameOf = new Map(changed.map((id, index) => [Number(id), names[index]]));
          await logAuditEvent({
            type: 'ROLE_ASSIGNED',
            userId: operatorId || null,
            ip: request.ip,
            userAgent: request.headers['user-agent'] || '',
            appId: 'admin',
            details: {
              targetId,
              targetUid: targetUser?.uid || null,
              targetUsername: targetUser?.username || '',
              roleId: added[0] ?? removed[0] ?? null,
              added,
              removed,
              addedNames: added.map(id => nameOf.get(id) || `#${id}`),
              removedNames: removed.map(id => nameOf.get(id) || `#${id}`)
            }
          });
        }
      }
      return reply.result.success('保存成功', null);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserStatus',
    alias: '更新用户状态',
    method: 'PUT',
    url: '/users/:id/status',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.UPDATE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: {
        type: 'object',
        required: ['status'],
        properties: { status: { type: 'integer', enum: [-1, 0, 1] } }
      }
    },
    handler: withFail(async (request, reply) => {
      const targetId = Number(request.params.id);
      await scopeOf(request, targetId, '冻结或启用');
      /*
       * 待注销（-2）是注销流程管理的状态，不能被"启用"顺手绕过：
       * 否则会出现"申请还在、账号已恢复正常"的分裂状态（登录仍被拦，但状态看起来正常）。
       * 前端也挡了一次；这里挡住的是直接调接口的路径。
       */
      const { requests } = await userDangerService.listDeletion(targetId);
      if (requests.length > 0) {
        throw new Error('CONFLICT:该账号有待执行的注销申请，请先在「高危操作」里撤销注销，再改状态');
      }
      // 变更前的状态与账号名：审计要能回答「从正常改成冻结」，只写目标值等于没记
      const statusBefore = await userDao.findBrief(targetId, ['username', 'status']);
      const ok = await userDao.updateStatus(targetId, request.body.status);
      if (!ok) throw new Error('NOT_FOUND:用户不存在');

      /*
       * 冻结 / 解冻留痕
       *
       * 这是用户管理页最常点、影响最直接的一个按钮（一键把人挡在门外），
       * 原来**一条日志都不写**：出了"某人突然登不上"的问题，只能靠猜。
       * 记 from → to，才能回答"是谁在什么时候把他冻结的"。
       */
      const toStatus = Number(request.body.status);
      const beforeStatus = statusBefore?.status ?? null;
      await auditUser(request, USER_EVENTS.STATUS, {
        targetId,
        targetUsername: statusBefore?.username || '',
        details: {
          from: beforeStatus,
          to: toStatus,
          verb: toStatus === 1 ? '启用' : toStatus === 0 ? '冻结' : '改为注销态',
          changes: [{ field: 'status', from: statusText(beforeStatus), to: statusText(toStatus) }]
        }
      });
      return reply.result.success('状态已更新', null);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserExport',
    alias: '导出用户',
    method: 'GET',
    url: '/users/export',
    requireLogin: true,
    // 导出是数据外带（整份名单 + 邮箱），不能只靠列表的 read 权限
    requirePermission: ADMIN_PERMISSIONS.USER.EXPORT,
    schema: { querystring: listQuerySchema },
    handler: withFail(async (request, reply) => {
      const {
        keyword = '',
        deptId = null,
        appId = null,
        status = null,
        deviceId = '',
        noRole = false,
        online = false,
        onlineApp = ''
      } = request.query;
      const actor = await getActorScope(request.state.user?.userId);
      const onlineSessions = await listOnlineSessions();
      const onlineSet = new Set(onlineSessions?.keys() ?? []);
      let onlineIds = null;
      if (onlineApp) {
        // 按在线会话来源应用筛：命中的是**用户主键 id**（不是 uid），与 DAO 的数据权限取交集
        onlineIds = [...(onlineSessions ?? [])].filter(([, apps]) => apps.has(onlineApp)).map(([userId]) => userId);
      } else if (online) {
        onlineIds = [...onlineSet];
      }
      // 导出与列表同一口径：给应用管理员导全表等于把别家应用的用户名单往外带
      const { rows } = await userDao.page({
        pageNum: 1,
        pageSize: 5000,
        keyword,
        deptId,
        appId,
        status,
        // 导出必须和列表同一套条件：否则"筛了设备码导出全量"，名单和眼前的对不上
        deviceId,
        // 行级范围同样要带：漏了它，导出就是"列表看两行、CSV 拿全表"
        dataScope: await resolveDataScope(request.state.user?.userId),
        scopeAppIds: scopeAppIdsFrom(actor),
        actorRank: actor.isSuper ? null : actor.maxRank,
        // 「无角色」也要带：否则筛完只剩一条，导出却是整份名单
        noRole,
        onlineIds
      });
      const lastLogin = await logDao.lastLoginByUsers(rows.map(row => Number(row.id)));
      const onlineLabel = uid => {
        const apps = onlineSessions?.get(String(uid));
        if (apps?.size) return `在线 · ${[...apps].map(appLabel).join('/')}`;
        const login = lastLogin.get(Number(uid));
        if (!login) return '从未登录';
        const d = new Date(login.at);
        const date = Number.isNaN(d.getTime()) ? '—' : d.toISOString().slice(0, 10);
        return login.appId ? `${date} · ${appLabel(login.appId)}` : date;
      };
      const header = ['ID', '账号', '邮箱', '部门', '角色', '岗位', '状态', '在线状态', '创建时间'];
      const lines = rows.map(r =>
        [
          r.id,
          r.username,
          r.email,
          r.dept_name,
          r.role_names,
          r.post_names,
          r.status === 1 ? '正常' : r.status === 0 ? '冻结' : '注销',
          onlineLabel(r.id),
          r.created_at
        ]
          .map(csvCell)
          .join(',')
      );
      const csv = `\uFEFF${header.join(',')}\n${lines.join('\n')}`;
      /*
       * 导出留痕
       *
       * 导出 = 把整份名单（账号 + 邮箱 + 部门 + 角色）拷出系统，是标准的数据外带面。
       * 原来查不出任何"谁导了多少人的名单"，泄露时无从回溯范围。
       * 记条数与生效的筛选条件 —— 这两项决定了这条记录的价值。
       */
      await auditUser(request, USER_EVENTS.EXPORT, {
        targetId: null,
        targetUsername: '',
        details: {
          count: rows.length,
          filters: { keyword, deptId, appId, status, deviceId, online, onlineApp }
        }
      });
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="users.csv"')
        .send(csv);
    })
  });

  /**
   * 授权历史：谁在什么时候把这个用户的哪个角色授予/取消了
   *
   * 返回的是**流水**而不是当前快照 —— 用户改名、角色改名都不会影响历史可读性
   * （写库时已快照 username / role_name / operator_name）。
   */
  /**
   * 批量导入的第一步：签发一次性二次验证凭据
   *
   * 与 `POST /users/import` 分成两步，和清除日志一致：先验证、再执行，执行时用的
   * 是同一份内容指纹（`importFingerprint`）。一次导入能建 500 个可登录账号，
   * 破坏半径比删单个账号更大，所以不该只要一个权限码就放行。
   */
  registerSecureRoute(fastify, {
    name: 'adminUserImportChallenge',
    alias: '批量导入-二次验证',
    method: 'POST',
    url: '/users/import/challenge',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.IMPORT,
    // 这个接口会真的发邮件：不限频等于把后台当邮件轰炸器
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
    schema: {
      body: {
        type: 'object',
        required: ['rows'],
        properties: {
          rows: IMPORT_ROWS_SCHEMA,
          /** 验证方式；缺省按账号可用因素推荐（有邮箱走验证码） */
          method: { type: 'string', enum: ['email', 'password'] }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const rows = request.body.rows;
      const challenge = await stepUpService.createChallenge({
        userId: request.state.user?.userId,
        request,
        action: 'user.import',
        targetId: null,
        targetKey: importFingerprint(rows),
        method: request.body.method
      });
      const message =
        challenge.method === 'email' ? `验证码已发送至 ${challenge.maskedTarget}` : '请输入你的登录密码完成验证';
      return reply.result.success(message, { ...challenge, matched: rows.length });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserImport',
    alias: '批量导入用户',
    method: 'POST',
    url: '/users/import',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.IMPORT,
    /*
     * 频控：一次导入最多 500 行，每行一次 scrypt 哈希（CPU 密集）。
     * 没有上限时，一个持有 import 权限的账号可以连续打满整机 CPU —— 这是
     * 权限内的"自伤"，但也把同机其它请求拖慢，所以按分钟限次而不是只信任角色。
     */
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    schema: {
      body: {
        type: 'object',
        required: ['rows', 'stepUp'],
        properties: {
          rows: IMPORT_ROWS_SCHEMA,
          stepUp: STEP_UP_SCHEMA
        }
      }
    },
    handler: withFail(async (request, reply) => {
      /*
       * 二次验证先过：拿"验证了 1 行"的凭据来导 500 行会被这里拒掉 ——
       * 指纹由服务端从本次 rows 派生，与签发时比对。
       */
      const { method: stepUpMethod } = await stepUpService.consumeChallenge({
        userId: request.state.user?.userId,
        request,
        action: 'user.import',
        targetId: null,
        targetKey: importFingerprint(request.body.rows),
        challengeId: request.body.stepUp.challengeId,
        code: request.body.stepUp.code,
        password: request.body.stepUp.password
      });
      const actor = await getActorScope(request.state.user?.userId);
      const operator = actorOf(request);
      const rows = request.body.rows;

      /*
       * 数据范围（部门维度）在**循环外**算一次：它要查角色 + 部门子树，逐行算等于
       * 500 次同样的查询。写操作的部门范围必须与列表过滤同源，否则会出现
       * "看不见的部门里凭空多出账号"。
       */
      const dataScope = await resolveDataScope(request.state.user?.userId);

      /*
       * 参照表一次性读出来：逐行查库会把 500 行变成上千次查询。
       * 部门按名称匹配、角色按"编码或名称"匹配 —— 前端 CSV 里人写的是名字，
       * 不是 id；要求填 id 等于让用户先去查库。
       */
      const [depts, roles] = await Promise.all([
        deptDao.listBrief(),
        // 只用当前已注册应用的角色：已卸载应用的角色不该再被批量授予
        roleDao.listBrief({ appIds: ['GLOBAL', ...listAppIds()] })
      ]);
      const deptMap = new Map(depts.map(d => [String(d.name).trim(), Number(d.id)]));
      // 重名（三个应用的"普通用户"）会让按名称匹配变得不确定，交给 lookup 报出来
      const roleLookup = buildRoleLookup(roles);

      const created = [];
      const failed = [];
      for (const [index, row] of rows.entries()) {
        const line = index + 1;
        try {
          const { roleIds, unknown: unknownRoles, ambiguous } = resolveImportRoles(roleLookup, row.roles);
          if (ambiguous.length > 0) {
            throw new Error(
              `角色名有歧义：${ambiguous.join('、')}（多个应用下同名，请改用角色编码，如 posecraft_user）`
            );
          }
          if (unknownRoles.length > 0) throw new Error(`角色不存在：${unknownRoles.join('、')}`);

          const deptName = String(row.dept || '').trim();
          const deptId = deptName ? (deptMap.get(deptName) ?? null) : null;
          if (deptName && deptId === null) throw new Error(`部门不存在「${deptName}」`);
          // 部门维度越权：只能把账号写进自己数据范围里的部门
          assertDeptWritable(dataScope, deptId, { action: '导入' });

          // 导入同样受职级约束：否则"批量导入 + 超管角色"就是绕过提权闸的后门
          await assertGrantable(actor, roleIds);

          const user = await userDao.create(
            {
              username: row.username,
              email: row.email || null,
              password: row.password,
              deptId,
              roleIds,
              postIds: []
            },
            { ...operator, remark: '批量导入' }
          );
          created.push({ line, id: user.id, username: user.username });
        } catch (err) {
          failed.push({
            line,
            username: String(row.username || ''),
            reason: String(err?.message || err).replace(/^[A-Z_]+:/, '')
          });
        }
      }

      // 一次导入 = 一次高影响写操作，留一条汇总审计（逐行流水在 user_grant_logs）
      await logAuditEvent({
        type: 'USER_IMPORT',
        userId: operator.id,
        ip: request.ip,
        userAgent: request.headers?.['user-agent'] || '',
        appId: 'admin',
        details: { total: rows.length, created: created.length, failed: failed.length, stepUp: stepUpMethod }
      });

      return reply.result.success(`导入完成：成功 ${created.length} 条，失败 ${failed.length} 条`, {
        created: created.length,
        failed
      });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserGrants',
    alias: '用户授权历史',
    method: 'GET',
    url: '/users/:id/grants',
    requireLogin: true,
    // 授权记录是越权排查入口（谁给谁授了什么），与列表的 read 分开
    requirePermission: ADMIN_PERMISSIONS.USER.GRANTS,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      querystring: {
        type: 'object',
        properties: {
          pageNum: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 200, default: 20 },
          action: { type: 'string', enum: ['', 'grant', 'revoke'] }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const { pageNum = 1, pageSize = 20, action = '' } = request.query;
      // 一次给全三样：逐条流水（分页）、当前状态、按角色聚合的生效区间。
      // 后两者都与分页无关，前端不该自己按页倒推（会误判"已撤销"）。
      const [page, current, timeline] = await Promise.all([
        grantDao.pageByUser(request.params.id, { pageNum, pageSize, action }),
        describeCurrentAccess(request.params.id),
        grantDao.roleTimeline(request.params.id)
      ]);
      return reply.result.success('获取成功', { ...page, current, timeline });
    })
  });

  /**
   * 批量授权：对多个用户追加 / 移除同一组角色
   *
   * 语义只有「追加」「移除」，**没有覆盖** —— 覆盖式批量的破坏力太大：
   * 一次误操作就会把一批人原有角色全冲掉，而授权流水只能事后解释、无法恢复。
   * 需要覆盖时逐个走单条编辑。
   *
   * 🔴 防自锁必须先**整体预检**再落库：逐个"改到一半才发现不能改自己"会留下
   *    半批已生效、半批没动的状态，用户看到的成功数是假的。
   */
  registerSecureRoute(fastify, {
    name: 'adminUserBatchGrant',
    alias: '批量授权',
    method: 'POST',
    url: '/users/roles/batch',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.UPDATE,
    schema: {
      body: {
        type: 'object',
        required: ['userIds', 'roleIds', 'mode'],
        properties: {
          userIds: { type: 'array', items: { type: 'integer', minimum: 1 }, minItems: 1, maxItems: 200 },
          roleIds: { type: 'array', items: { type: 'integer', minimum: 1 }, minItems: 1, maxItems: 100 },
          mode: { type: 'string', enum: ['add', 'remove'] }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const actor = actorOf(request);
      const operatorId = Number(actor.id);
      const { userIds, roleIds, mode } = request.body;
      const targets = Array.from(new Set(userIds.map(Number)));
      const grants = Array.from(new Set(roleIds.map(Number)));
      const scope = await getActorScope(operatorId);

      /*
       * 0. 先判「这组角色我能不能动」：
       *    add   —— 越权应用、超越职级都要拦（等同于逐条授予）；
       *    remove —— 只需应用域：撤销比自己高的角色由「目标用户职级」那道闸负责，
       *              这里放宽一级，避免把"清理下级错误授权"也堵死。
       */
      if (mode === 'add') {
        await assertGrantable(scope, grants);
      } else {
        const roles = await loadRoles(grants);
        for (const role of roles.values()) {
          if (!canWriteApp(scope, role.appId)) {
            throw new Error(`FORBIDDEN:无权撤销${appLabel(role.appId)}的角色「${role.name}」`);
          }
        }
      }

      // 1. 预检：每个用户都要过「能不能动他」，再算目标角色集合，最后判自锁
      const plans = [];
      for (const userId of targets) {
        const target = await getTargetScope(userId);
        assertCanManageUser(scope, target, userId, operatorId, { action: '批量授权' });
        const base =
          mode === 'add'
            ? Array.from(new Set([...target.roleIds, ...grants]))
            : target.roleIds.filter(id => !grants.includes(id));
        // 应用域外保留：批量同样不能把别人在其它应用的角色连带删掉
        const plan = await planRoleChange({ actor: scope, target, submittedRoleIds: base });
        /*
         * 批量同样不能给自己改角色（与单条编辑同一判据，超管也不例外 ——
         * 超管默认全权限，自己的角色不需要调整）。
         * 整批预检阶段就中止：逐个"改到一半才发现不能动自己"会留下半批已生效的状态。
         */
        if (userId === operatorId) {
          throw new Error('FORBIDDEN:批量授权不能包含你自己 —— 自己的角色需由其他管理员调整（未改动任何用户）');
        }
        plans.push({ userId, next: plan.finalRoleIds });
      }

      // 2. 落库（逐用户一个事务，任一失败即整体报错，不会静默半成功）
      for (const plan of plans) {
        await userDao.update(plan.userId, { roleIds: plan.next }, { ...actor, remark: '批量授权' });
      }

      /*
       * 批量授权留痕
       *
       * 一次能给 200 个人加上同一个管理角色，是后台里破坏半径最大的一条路径。
       * 原来只有 `user_grant_logs` 的逐用户流水（那是"授权账本"），
       * `audit_logs` 里一条都没有 —— 操作日志页看不到"谁做过一次批量提权"。
       * 这里记汇总；逐用户明细仍在流水表里，两者互补不重复。
       */
      await auditUser(request, USER_EVENTS.BATCH_GRANT, {
        targetId: null,
        targetUsername: '',
        details: {
          mode,
          count: plans.length,
          roleIds: grants,
          roleNames: await roleNamesOf(grants),
          userIds: targets.slice(0, 20),
          userIdCount: targets.length
        }
      });
      return reply.result.success(`已更新 ${plans.length} 个用户的角色`, { count: plans.length });
    })
  });

  /* ── 二次验证（高危操作的前置）─────────────────────────────────
   * 两步：先换一张绑定「动作 + 目标」的一次性凭据，再拿它执行。
   * 之所以不签长期票据：一次验证只能用于它被批准的那一次操作 —— 否则"为了看 A 而
   * 通过的验证"可以被拿去删 B（同一教训见防火墙侧 `app/guard/services/stepup.service.js`）。
   */

  registerSecureRoute(fastify, {
    name: 'adminStepUpFactors',
    alias: '二次验证方式',
    method: 'GET',
    url: '/stepup/factors',
    requireLogin: true,
    /*
     * 返回的只是"自己邮箱的脱敏前缀 + 有没有密码"，信息价值很低，但**仍然挂权限码**：
     * 否则任何登录用户（含不该进后台的业务账号）都能打这个接口。
     *
     * 用 `any` 而不是只要求 READ：自定义角色可能只给了某一个高危码而没有
     * `admin:user:read`，要求 READ 会让他们明明有权操作、却打不开验证区。
     */
    requirePermission: {
      any: [
        ADMIN_PERMISSIONS.USER.READ,
        ADMIN_PERMISSIONS.USER.PURGE,
        ADMIN_PERMISSIONS.USER.DEACTIVATE,
        ADMIN_PERMISSIONS.USER.TEMP_PASSWORD
      ]
    },
    handler: withFail(async (request, reply) => {
      const data = await userDangerService.stepUpFactors(actorOf(request));
      return reply.result.success('获取成功', data);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminStepUpChallenge',
    alias: '获取二次验证码',
    method: 'POST',
    url: '/stepup/challenge',
    requireLogin: true,
    /*
     * 限频：这里会真的发邮件，不限就变成"拿后台当邮件轰炸器"。
     * 与 service 内的小时配额（5 次/小时/人）是两层 —— 这一层挡同一客户端高频重发。
     */
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
    schema: {
      body: {
        type: 'object',
        required: ['action', 'targetId'],
        properties: {
          action: { type: 'string', enum: ['user.delete', 'user.app-deactivate', 'user.temp-password'] },
          targetId: { type: 'integer', minimum: 1 },
          method: { type: 'string', enum: ['email', 'password'] }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const data = await userDangerService.createStepUpChallenge({
        request,
        actor: actorOf(request),
        action: request.body.action,
        targetId: Number(request.body.targetId),
        method: request.body.method
      });
      const message = data.method === 'email' ? `验证码已发送至 ${data.maskedTarget}` : '请输入你的登录密码完成验证';
      return reply.result.success(message, data);
    })
  });

  /* ── 账号高危操作 ─────────────────────────────────────────────
   * 这三条写接口要求 `stepUp: { challengeId, code|password }`，校验与一次性消费
   * 都在 `services/user-danger.service.js` 里（路由只声明形状，判定只有一处）。
   */

  registerSecureRoute(fastify, {
    name: 'adminUserDeletion',
    alias: '查询待执行注销',
    method: 'GET',
    url: '/users/:id/deletion',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.READ,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: withFail(async (request, reply) => {
      const targetId = Number(request.params.id);
      // 一并给出"会话还没踢干净"的记录：执行完注销不等于清理完，残留会话是可见状态
      const [data, pendingKicks] = await Promise.all([
        userDangerService.listDeletion(targetId),
        userDangerService.listPendingKicks(targetId)
      ]);
      return reply.result.success('获取成功', { ...data, pendingKicks });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserDelete',
    alias: '删除账号（缓冲期）',
    method: 'POST',
    url: '/users/:id/deletion',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.PURGE,
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: {
        type: 'object',
        required: ['stepUp', 'confirm'],
        properties: {
          stepUp: STEP_UP_SCHEMA,
          // 邮箱可能比较长，上限放宽；具体是哪个字段由后端 resolveConfirm 决定
          confirm: { type: 'string', minLength: 1, maxLength: 128 },
          reason: { type: 'string', maxLength: 255 }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const data = await userDangerService.requestDeletion({
        request,
        actor: actorOf(request),
        targetId: Number(request.params.id),
        stepUp: request.body.stepUp,
        confirm: request.body.confirm,
        reason: request.body.reason
      });
      return reply.result.success(`已发起删除，${data.graceDays} 天后正式清理，可随时撤销`, data);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserDeleteCancel',
    alias: '撤销注销申请',
    method: 'POST',
    url: '/users/:id/deletion/:requestId/cancel',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.PURGE,
    schema: {
      params: {
        type: 'object',
        required: ['id', 'requestId'],
        properties: { id: { type: 'integer', minimum: 1 }, requestId: { type: 'integer', minimum: 1 } }
      }
    },
    handler: withFail(async (request, reply) => {
      const data = await userDangerService.cancelDeletion({
        request,
        actor: actorOf(request),
        targetId: Number(request.params.id),
        requestId: Number(request.params.requestId)
      });
      return reply.result.success('已撤销，账号恢复正常', data);
    })
  });

  /*
   * 用户详情：一次给全「概览 / 应用 / 角色权限 / 最近记录」。
   *
   * 拆成 4 个接口会让前端并发 4 次、职级判定写 4 遍，而且任何一处漏判就是越权读。
   * 职级规则在 service 里统一判：同级能看、下级看不了上级。
   */
  registerSecureRoute(fastify, {
    name: 'adminUserProfile',
    alias: '用户详情',
    method: 'GET',
    url: '/users/:id/profile',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.READ,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: withFail(async (request, reply) => {
      const data = await userProfileService.profile({
        actorId: request.state.user?.userId,
        targetId: Number(request.params.id)
      });
      return reply.result.success('获取成功', data);
    })
  });

  /*
   * 调整某一条权限：允许 / 拒绝 / 恢复继承。
   *
   * 落 `iam_inline_policy`（PBAC 个人策略），与角色 policy 叠加、**Deny 优先**；
   * `inherit` 表示把这条从个人策略里摘掉，回到"跟角色走"。
   */
  registerSecureRoute(fastify, {
    name: 'adminUserPermission',
    alias: '调整用户单条权限',
    method: 'PUT',
    url: '/users/:id/permissions',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.UPDATE,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: {
        type: 'object',
        required: ['appId', 'code', 'effect'],
        properties: {
          appId: { type: 'string', minLength: 1, maxLength: 64 },
          code: { type: 'string', minLength: 1, maxLength: 100 },
          effect: { type: 'string', enum: ['allow', 'deny', 'inherit'] }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const data = await userProfileService.setPermission({
        actorId: request.state.user?.userId,
        targetId: Number(request.params.id),
        appId: request.body.appId,
        code: request.body.code,
        effect: request.body.effect,
        request
      });
      return reply.result.success('权限已更新', data);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserApps',
    alias: '用户应用账号',
    method: 'GET',
    url: '/users/:id/apps',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.READ,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: withFail(async (request, reply) => {
      const rows = await userDangerService.listApps(Number(request.params.id));
      return reply.result.success('获取成功', { rows, total: rows.length });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserAppDeactivate',
    alias: '注销应用账号',
    method: 'POST',
    url: '/users/:id/apps/:appId/deactivation',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.DEACTIVATE,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: {
      params: {
        type: 'object',
        required: ['id', 'appId'],
        properties: {
          id: { type: 'integer', minimum: 1 },
          appId: { type: 'string', minLength: 1, maxLength: 64 }
        }
      },
      body: {
        type: 'object',
        required: ['stepUp'],
        properties: {
          stepUp: STEP_UP_SCHEMA,
          reason: { type: 'string', maxLength: 255 }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const data = await userDangerService.deactivateApp({
        request,
        actor: actorOf(request),
        targetId: Number(request.params.id),
        appId: request.params.appId,
        stepUp: request.body.stepUp,
        reason: request.body.reason
      });
      return reply.result.success(`已发起注销，${data.graceDays} 天后清理该应用数据`, data);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserTempPasswordList',
    alias: '有效临时密码',
    method: 'GET',
    url: '/users/:id/temp-password',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.READ,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: withFail(async (request, reply) => {
      const rows = await userDangerService.listTempPasswords(Number(request.params.id));
      return reply.result.success('获取成功', { rows, total: rows.length });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminUserTempPassword',
    alias: '签发临时密码',
    method: 'POST',
    url: '/users/:id/temp-password',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.USER.TEMP_PASSWORD,
    // 签发临时密码等于把账号钥匙交出去：权限一旦被撤销必须立即失效，不能等会话指纹过期。
    // 与 step-up challenge 保护面不同：后者防会话劫持，本层防"权限已撤、旧会话仍持有"。
    freshPermission: true,
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: {
        type: 'object',
        required: ['stepUp'],
        properties: {
          stepUp: STEP_UP_SCHEMA,
          ttlMinutes: { type: 'integer', minimum: 5, maximum: 1440, default: 30 },
          maxUses: { type: 'integer', minimum: 1, maximum: 10, default: 1 },
          reason: { type: 'string', maxLength: 255 }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const data = await userDangerService.issueTempPassword({
        request,
        actor: actorOf(request),
        targetId: Number(request.params.id),
        stepUp: request.body.stepUp,
        ttlMinutes: request.body.ttlMinutes,
        maxUses: request.body.maxUses,
        reason: request.body.reason
      });
      return reply.result.success('已生成临时密码，仅显示这一次', data);
    })
  });
}

export default registerUserRoutes;

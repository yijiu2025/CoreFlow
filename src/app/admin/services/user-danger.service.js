/**
 * 账号高危操作服务（删除 / 单应用注销 / 临时密码）
 *
 * 这三个动作都能"以别人的身份进入系统"或"让别人的数据消失"，所以它们不放普通权限，
 * 而是集中在同一处编排，统一满足四条硬要求：
 *
 * 1. **二次验证**：一次性凭据（默认邮箱验证码，密码仅作后备）。只靠会话不够 ——
 *    会话可能落在一台没锁屏的机器上。**不是密码**：本仓大量账号是邮箱验证码登录、
 *    从没设过密码，对它们密码框是死路（见 `services/stepup.service.js` 文件头）。
 * 2. **职级与范围**：复用 `access-scope.service` 的判定（不能动超管、不能动同级或更高、
 *    非跨应用管理员只能动本应用的用户），与本仓其它改账号的动作同一口径。
 * 3. **全流程留痕**：发起 / 撤销 / 使用临时密码都写审计，且带上发起人账号快照。
 * 4. **可逆优先**：删除走注销缓冲期（默认 7 天，到期才清理），期间可撤销；
 *    单应用注销同理。立刻抹数据只在 `force` 执行里存在（运维口子，不当接口暴露）。
 *
 * @author yijiu2025
 * @since 2026-11-11
 */
import { getModel } from '../../../framework/persistence/db/index.js';
import { logAuditEvent } from '../../../framework/security/auth/index.js';
import stepUpService from '../services/stepup.service.js';
import deactivationService from '../../user/services/deactivation.service.js';
import tempPasswordService from '../../user/services/temp-password.service.js';
import userDao from '../dao/user.dao.js';
import { getActorScope, getTargetScope, assertCanManageUser, appLabel } from '../services/access-scope.service.js';
import { listOnlineSessions } from '../services/dashboard.service.js';
import { getAppConfig } from '../../../framework/config/app-registry.js';
import adminConfig from '../config.js';

/** 审计事件名（列表页据此筛选，别散落成字面量） */
const DANGER_EVENTS = {
  DELETE_REQUEST: 'USER_DELETE_REQUEST',
  DELETE_CANCEL: 'USER_DELETE_CANCEL',
  APP_DEACTIVATE: 'USER_APP_DEACTIVATE',
  TEMP_PASSWORD: 'USER_TEMP_PASSWORD'
};

/**
 * 缓冲期天数（来自 console 配置）
 *
 * @returns {number} 天数
 */
function graceDays() {
  return Number(adminConfig?.user_deletion?.grace_days) || 7;
}

/**
 * 判定「谁能对谁做这个动作」
 *
 * 抽出来的理由：**发码与执行必须是同一套判定**。如果只在执行时判，没权限的人也能
 * 收到验证码、填完才被拒 —— 既浪费一次邮箱发送，也让人以为自己有权。
 * 这也与防火墙侧 stepup「身份门槛放在最前面」的教训一致。
 *
 * @param {object} actor 操作者（{ id, username }）
 * @param {string} action 动作键（见 stepup.service 的 ACTIONS）
 * @param {number} targetId 目标用户
 * @returns {Promise<object>} 目标 User 实例
 * @throws {Error} `FORBIDDEN:` / `NOT_FOUND:` / `INVALID_PARAM:`
 */
async function assertActionAuthority(actor, action, targetId) {
  const target = await loadTarget(targetId);
  switch (action) {
    case 'user.delete':
      await assertSuper(actor, '删除账号');
      await assertCanAct(actor, target, '删除');
      break;
    case 'user.temp-password':
      await assertSuper(actor, '签发临时密码');
      await assertCanAct(actor, target, '为账号签发临时密码');
      break;
    case 'user.app-deactivate':
      await assertCanAct(actor, target, '注销该用户的应用账号');
      break;
    default:
      throw new Error('INVALID_PARAM:不支持的操作类型');
  }
  return target;
}

/**
 * 取目标用户
 *
 * @param {number} targetId 用户 ID
 * @returns {Promise<object>} User 实例
 * @throws {Error} `NOT_FOUND:用户不存在`
 */
async function loadTarget(targetId) {
  // 走 DAO 而不是 `getModel('User').findByPk`：这里是 console 域自己那张用户表的主查询入口
  const user = await userDao.findById(Number(targetId));
  if (!user) throw new Error('NOT_FOUND:用户不存在');
  return user;
}

/**
 * 「手打确认」让用户打哪个字段
 *
 * 为什么不再固定用登录名：登录名是账号主人自己设的，可能是工号、手机尾号，
 * 甚至带空格、符号、中文或 emoji —— 让人对着抄，错一个字符就白打一次，
 * 而这个校验只起"停一下、看清是哪个账号"的作用，不该变成打字考试。
 *
 * 取「一定存在且好打」的第一个：
 *   邮箱 → 手机号 → 用户 ID（纯数字，永远都在）
 * 顺序即优先级；都为空时用 ID 兜底，所以永远有值。
 *
 * @param {object} user User 实例
 * @returns {{field: string, label: string, value: string}} 确认字段描述
 */
function resolveConfirm(user) {
  const candidates = [
    { field: 'email', label: '邮箱', value: user?.email },
    { field: 'phone', label: '手机号', value: user?.phone },
    { field: 'id', label: '用户 ID', value: user?.id }
  ];
  for (const item of candidates) {
    const value = String(item.value ?? '').trim();
    if (value) return { field: item.field, label: item.label, value };
  }
  return { field: 'id', label: '用户 ID', value: String(user?.id ?? '') };
}

/**
 * 判定「能不能对这个账号做高危操作」
 *
 * 除职级/应用域外，额外禁掉**删除自己**：删除会立刻拒登录，把自己删了就再也进不来，
 * 而且没有"另一个我"能撤销。要退出请用移交权限。
 *
 * @param {object} actor 操作者（{ id, username }）
 * @param {object} target 目标 User 实例
 * @param {string} action 动作名（拼提示语）
 * @returns {Promise<void>}
 */
async function assertCanAct(actor, target, action) {
  if (Number(target.id) === Number(actor?.id)) {
    throw new Error(`FORBIDDEN:不能${action}自己的账号`);
  }
  const [actorScope, targetScope] = await Promise.all([getActorScope(actor.id), getTargetScope(target.id)]);
  assertCanManageUser(actorScope, targetScope, target.id, actor.id, { action });
}

/**
 * 只有超级管理员能做的事
 *
 * 为什么是"超管"而不是"有某个权限码"：本仓的角色通配是 `admin:*`，而 `admin_admin`
 * 持的正是它 —— 想靠权限码把"特别高"表达出来，必须先造一个**不在 `admin:*` 之下**的
 * 命名空间，反而更难理解。这里直接用"是不是超管"表达，语义最清楚：
 *
 * - 删除账号：会立刻拒登录、到期清数据，误操作不可逆（缓冲期内尚可救）；
 * - 签发临时密码：等于把别人账号的临时钥匙交出去，比删除更危险。
 *
 * 单应用注销不在此列：影响面只有一个应用，交给 `admin:user:deactivate` 即可。
 *
 * @param {object} actor 操作者（{ id, username }）
 * @param {string} action 动作名
 * @throws {Error} `FORBIDDEN:xxx`
 */
async function assertSuper(actor, action) {
  const scope = await getActorScope(actor?.id);
  if (!scope.isSuper) {
    throw new Error(`FORBIDDEN:只有超级管理员可以${action}`);
  }
}

/**
 * 写一条审计
 *
 * @param {object} request Fastify 请求（取 ip / ua）
 * @param {string} type 事件名
 * @param {object} actor 操作者
 * @param {object} details 详情
 * @returns {Promise<void>}
 */
async function audit(request, type, actor, details) {
  await logAuditEvent({
    type,
    userId: actor?.id ?? null,
    ip: request.ip,
    userAgent: request.headers['user-agent'] || '',
    appId: 'admin',
    details
  });
}

class UserDangerService {
  /**
   * 我有哪些可用的二次验证方式
   *
   * 前端据此决定展示「发送验证码」还是密码框。这个查询本身不需要验证——
   * 它只回**脱敏后的**邮箱与布尔值，不泄露任何可用于登录的信息。
   *
   * @param {object} actor 操作者
   * @returns {Promise<object>} { email, hasPassword, recommended }
   */
  async stepUpFactors(actor) {
    return stepUpService.describeFactors(actor?.id);
  }

  /**
   * 创建二次验证挑战（发码 / 标记密码方式）
   *
   * 先做与执行**完全相同**的权限判定：没权限的人不该收到验证码 ——
   * 那既浪费一次邮件发送，也让人误以为自己有权做这个操作。
   *
   * @param {object} params 参数
   * @param {import('fastify').FastifyRequest} params.request 请求
   * @param {object} params.actor 操作者
   * @param {string} params.action 动作键（user.delete / user.app-deactivate / user.temp-password）
   * @param {number} params.targetId 目标用户
   * @param {'email'|'password'} [params.method] 验证方式
   * @returns {Promise<object>} { challengeId, method, expiresIn, maskedTarget }
   */
  async createStepUpChallenge({ request, actor, action, targetId, method }) {
    const target = await assertActionAuthority(actor, action, targetId);
    const created = await stepUpService.createChallenge({
      userId: actor.id,
      request,
      action,
      targetId: Number(targetId),
      method
    });

    /*
     * 发码也留痕。
     *
     * 成功执行时有 `USER_DELETE_REQUEST` 之类的审计，但"领了码却没执行"（放弃、超时、
     * 输错到作废）不会留下任何痕迹 —— 而这恰恰是内部人员试探、或账号被盗后短暂活动的
     * 信号。频次很低（每人每小时 ≤5 封），不会把审计刷成噪音。
     */
    await logAuditEvent({
      type: 'STEPUP_CHALLENGE',
      userId: Number(actor.id) || null,
      ip: request?.ip,
      userAgent: request?.headers?.['user-agent'] || '',
      appId: 'admin',
      details: {
        action,
        targetId: Number(target.id),
        targetUsername: target.username,
        method: created.method
      }
    });

    return created;
  }

  /**
   * 发起「删除用户」（进入缓冲期，不立刻清数据）
   *
   * @param {object} params 参数
   * @param {import('fastify').FastifyRequest} params.request 请求
   * @param {object} params.actor 操作者（{ id, username }）
   * @param {number} params.targetId 目标用户
   * @param {{challengeId?: string, code?: string, password?: string}} params.stepUp 二次验证凭据
   * @param {string} params.confirm 手打的确认值（防误点，字段见 resolveConfirm）
   * @param {string} [params.reason] 原因
   * @returns {Promise<object>} { id, scheduledAt, graceDays }
   */
  async requestDeletion({ request, actor, targetId, stepUp, confirm, reason }) {
    const target = await assertActionAuthority(actor, 'user.delete', targetId);

    /*
     * 顺序很关键：**先校验手打的确认值，再消费验证码**。
     * 反过来的话，填错也会把码用掉，用户得重新等一封邮件 —— 而这个校验本来就
     * 只是防手滑，先做零成本。
     *
     * 比对不区分大小写并去空格：邮箱、ID 都可能带大小写差异，收紧到"逐字符相同"
     * 只会制造无意义的失败。
     */
    const expected = resolveConfirm(target);
    if (
      String(confirm ?? '')
        .trim()
        .toLowerCase() !== expected.value.toLowerCase()
    ) {
      throw new Error(`INVALID_PARAM:请输入该用户的${expected.label}以确认删除`);
    }

    await stepUpService.consumeChallenge({
      userId: actor.id,
      request,
      action: 'user.delete',
      targetId: Number(target.id),
      challengeId: stepUp?.challengeId,
      code: stepUp?.code,
      password: stepUp?.password
    });

    const request_ = await deactivationService.createAdminRequest({
      target: { id: target.id, uid: target.uid, username: target.username },
      scope: 'all',
      actor,
      graceDays: graceDays(),
      reason
    });

    await audit(request, DANGER_EVENTS.DELETE_REQUEST, actor, {
      targetId: Number(target.id),
      targetUsername: target.username,
      deactivationId: Number(request_.id),
      scheduledAt: request_.scheduled_at,
      reason: reason || null
    });

    return { id: Number(request_.id), scheduledAt: request_.scheduled_at, graceDays: graceDays() };
  }

  /**
   * 撤销某条注销申请
   *
   * 撤销不要求二次验证：它只会让"即将被删的账号"回到正常，不会造成破坏；
   * 真正危险的是发起。加验证反而会让人在紧急恢复时卡住。
   *
   * @param {object} params 参数
   * @param {import('fastify').FastifyRequest} params.request 请求
   * @param {object} params.actor 操作者
   * @param {number} params.targetId 目标用户
   * @param {number} params.requestId 申请 ID
   * @returns {Promise<object>} 结果
   */
  async cancelDeletion({ request, actor, targetId, requestId }) {
    const target = await loadTarget(targetId);
    await assertCanAct(actor, target, '撤销注销');
    const result = await deactivationService.cancelRequest(target.id, requestId, actor);
    await audit(request, DANGER_EVENTS.DELETE_CANCEL, actor, {
      targetId: Number(target.id),
      targetUsername: target.username,
      deactivationId: Number(requestId)
    });
    return result;
  }

  /**
   * 某用户当前的待执行注销（全部 / 各应用）
   *
   * @param {number} targetId 用户 ID
   * @returns {Promise<object>} { requests }
   */
  async listDeletion(targetId) {
    // 连确认字段一起给：前端只负责显示与比对，字段选择只有这一处（避免两边各判一套）
    const target = await loadTarget(targetId);
    const requests = await deactivationService.listPending(Number(targetId));
    return { requests, confirm: resolveConfirm(target) };
  }

  /**
   * 批量查「待执行的注销申请」（列表页用）
   *
   * 一页 20 个用户就是 20 次查询的话，翻页会明显变慢 —— 这里一次 IN 查完再分组。
   *
   * @param {number[]} userIds 用户 ID 列表
   * @returns {Promise<Map<number, object>>} userId → 申请（scope=all 优先展示）
   */
  async pendingByUsers(userIds) {
    const ids = (userIds || []).map(Number).filter(n => Number.isInteger(n) && n > 0);
    const map = new Map();
    if (ids.length === 0) return map;

    /*
     * 查询归 user 域：注销申请（`user_user_deactivation`）由用户域持有，
     * 后台只是"读一批"。原来这里直接取用户域的注销表模型，
     * 等于让后台绕过用户域去摸它的表 —— 那次清理逻辑一改，这里就悄悄读错。
     *
     * 分组与"scope=all 优先展示"仍留在本域：那是**展示规则**，不是数据访问。
     */
    const rows = await deactivationService.pendingByUserIds(ids);
    for (const row of rows) {
      const key = Number(row.user_id);
      const hit = map.get(key);
      // scope=all 比单个应用严重，优先展示它（但保留最早那条的时间）
      if (!hit || (hit.scope !== 'all' && row.scope === 'all')) {
        map.set(key, {
          id: Number(row.id),
          scope: row.scope,
          app_id: row.app_id,
          scheduled_at: row.scheduled_at,
          requested_by_name: row.requested_by_name
        });
      }
    }
    return map;
  }

  /**
   * 该用户「会话未踢干净」的记录（Redis 不可用时的残留）
   *
   * 管理端展示用：让管理员知道"注销执行了，但还有会话没清掉"，而不是以为一切干净。
   *
   * @param {number} targetId 用户 ID
   * @returns {Promise<Array<object>>} 记录
   */
  async listPendingKicks(targetId) {
    return deactivationService.listPendingKicks(Number(targetId));
  }

  /**
   * 该用户在各应用里的账号状态
   *
   * 数据来源三处（都不跨域 JOIN，各查一次再合并）：OAuth 授权、OAuth 令牌、会话。
   * 注销子应用看的就是"他在这个应用里还有没有关系" —— 三条都没有的应用不列出来。
   *
   * 两条口径必须守住，否则这张表会自己长出不存在的行：
   *
   * 1. **只列有界面的应用**（`config.web`）。`firewall` / `guard` / `notice` / `user`
   *    都是平台内部件，用户从来没有"在防火墙里的账号"，列出来既暴露实现，
   *    又会给一个毫无意义的「注销该应用」按钮。
   * 2. **「在线」只认 Redis 活会话**。`session_tokens.revoked = false` 只说明
   *    "没被踢过"，过期行会永久残留 —— 防火墙那条 2026-12-07 的登录就是这样
   *    在列表上挂着，看起来像"今天刚登过防火墙"。
   *
   * @param {number} targetId 用户 ID
   * @returns {Promise<Array<object>>} 应用列表
   */
  async listApps(targetId) {
    const target = await loadTarget(targetId);

    const [approvals, tokens, sessions, online] = await Promise.all([
      safeFindAll('oauth21.OauthApproval', { sub: target.uid, status: 1 }, ['app_id', 'last_auth_at']),
      safeFindAll('oauth21.OauthToken', { sub: target.uid, revoked: false }, ['client_id', 'created_at']),
      safeFindAll('session.SessionToken', { user_id: Number(target.id), revoked: false }, ['app_id', 'updated_at']),
      // 唯一能反映"会话还活着"的口径，与看板、"只看在线"筛选共用（见 dashboard.service 头注）
      listOnlineSessions()
    ]);

    /**
     * 这个应用值不值得列出来
     *
     * 判据是**应用有没有给用户一个界面**（`config.web`），不是"有没有数据"。
     * 未登记（应用已卸载）的保持原样 —— 那是真实发生过的登录，不能因为代码删了
     * 就把历史记录一起抹掉，`appLabel` 会退回显示原始 id。
     *
     * @param {string} appId 应用标识
     * @returns {boolean} 是否列入
     */
    const isUserFacing = appId => {
      const config = getAppConfig(appId);
      return config ? Boolean(config.web) : true;
    };

    const merged = new Map();
    /**
     * 合并一条
     *
     * @param {string} appId 应用
     * @param {string} key 该来源对应的标记
     * @param {Date|null} at 时间
     */
    const touch = (appId, key, at) => {
      if (!appId || !isUserFacing(appId)) return;
      const hit = merged.get(appId) || {
        app_id: appId,
        authorized: false,
        has_token: false,
        has_session: false,
        last_active_at: null
      };
      hit[key] = true;
      const time = at ? new Date(at).getTime() : 0;
      if (time && (!hit.last_active_at || time > new Date(hit.last_active_at).getTime())) {
        hit.last_active_at = at;
      }
      merged.set(appId, hit);
    };

    /**
     * 历史应用名归并
     *
     * `console` 是管理后台改名前的登录应用（现在是 `admin`）。数据侧已有迁移去改会话行，
     * 这里再兜一层：审计/审批表里若还留着旧值，列表也不会多出一条查不到名字的「console」。
     *
     * @param {string} appId 原始应用标识
     * @returns {string} 归并后的应用标识
     */
    const normalizeApp = appId => (String(appId || '') === 'console' ? 'admin' : appId);

    /*
     * 「在线」的活性来源
     *
     * 🔴 键是**用户主键 id**（`session-refresh.js:125` 的 `String(user.id)`），
     *    不是 `uid`。取错键不会报错，只会永远拿到 undefined ⇒ 活性判定静默失效。
     *
     * `online` 为 null 表示 Redis 不可用 —— 此时**退回 DB 口径**（revoked=false 即算）：
     * 宁可多显示一条"在线"，也不能让管理员以为"这人没在任何应用登录过"。
     */
    const liveApps = online?.get(String(target.id)) ?? null;

    /*
     * 时间戳仍取自 DB 行：Redis 的会话值里没有可靠的"最后活跃"字段。
     * 同一应用多行时取最新的一行。
     */
    const sessionAt = new Map();
    for (const row of sessions) {
      const appId = normalizeApp(row.app_id);
      const time = row.updated_at ? new Date(row.updated_at).getTime() : 0;
      if (time && time > (new Date(sessionAt.get(appId) ?? 0).getTime() || 0)) {
        sessionAt.set(appId, row.updated_at);
      }
    }

    for (const row of approvals) touch(normalizeApp(row.app_id), 'authorized', row.last_auth_at);
    for (const row of tokens) touch(normalizeApp(row.client_id), 'has_token', row.created_at);
    if (liveApps) {
      // 有活会话的应用由 Redis 说了算；DB 行只用来补时间（可能压根没有对应行）
      for (const appId of liveApps) {
        const normalized = normalizeApp(appId);
        touch(normalized, 'has_session', sessionAt.get(normalized) ?? null);
      }
    } else {
      for (const row of sessions) touch(normalizeApp(row.app_id), 'has_session', row.updated_at);
    }

    const pending = await deactivationService.listPending(Number(target.id));
    const pendingApps = new Map(pending.filter(item => item.scope === 'app').map(item => [item.app_id, item]));

    return [...merged.values()]
      .map(item => ({
        ...item,
        app_label: appLabel(item.app_id),
        last_active_at: item.last_active_at || null,
        pending: pendingApps.get(item.app_id) || null
      }))
      .sort((a, b) => String(a.app_label).localeCompare(String(b.app_label), 'zh-CN'));
  }

  /**
   * 注销某用户在某应用里的账号（不动主账号）
   *
   * 走的是同一套注销申请：立刻拒绝该应用的登录，到期后清理该应用的 OAuth 授权 /
   * 令牌 / 会话 / 偏好设置，期间可撤销。主账号与其它应用完全不受影响。
   *
   * @param {object} params 参数
   * @param {import('fastify').FastifyRequest} params.request 请求
   * @param {object} params.actor 操作者
   * @param {number} params.targetId 目标用户
   * @param {string} params.appId 应用标识
   * @param {{challengeId?: string, code?: string, password?: string}} params.stepUp 二次验证凭据
   * @param {string} [params.reason] 原因
   * @returns {Promise<object>} 结果
   */
  async deactivateApp({ request, actor, targetId, appId, stepUp, reason }) {
    const target = await assertActionAuthority(actor, 'user.app-deactivate', targetId);
    await stepUpService.consumeChallenge({
      userId: actor.id,
      request,
      action: 'user.app-deactivate',
      targetId: Number(target.id),
      challengeId: stepUp?.challengeId,
      code: stepUp?.code,
      password: stepUp?.password
    });

    const created = await deactivationService.createAdminRequest({
      target: { id: target.id, uid: target.uid, username: target.username },
      scope: 'app',
      appId,
      actor,
      graceDays: graceDays(),
      reason
    });

    await audit(request, DANGER_EVENTS.APP_DEACTIVATE, actor, {
      targetId: Number(target.id),
      targetUsername: target.username,
      appId,
      deactivationId: Number(created.id),
      scheduledAt: created.scheduled_at
    });

    return { id: Number(created.id), appId, scheduledAt: created.scheduled_at, graceDays: graceDays() };
  }

  /**
   * 签发临时密码
   *
   * 允许操作者看一次明文，之后库里只有哈希 —— 所以响应里那句"仅显示一次"是字面意思。
   *
   * @param {object} params 参数
   * @param {import('fastify').FastifyRequest} params.request 请求
   * @param {object} params.actor 操作者
   * @param {number} params.targetId 目标用户
   * @param {{challengeId?: string, code?: string, password?: string}} params.stepUp 二次验证凭据
   * @param {number} [params.ttlMinutes] 有效期（分钟）
   * @param {number} [params.maxUses] 可用次数
   * @param {string} [params.reason] 原因
   * @returns {Promise<object>} { password, expiresAt, maxUses }
   */
  async issueTempPassword({ request, actor, targetId, stepUp, ttlMinutes, maxUses, reason }) {
    const target = await assertActionAuthority(actor, 'user.temp-password', targetId);
    await stepUpService.consumeChallenge({
      userId: actor.id,
      request,
      action: 'user.temp-password',
      targetId: Number(target.id),
      challengeId: stepUp?.challengeId,
      code: stepUp?.code,
      password: stepUp?.password
    });

    const issued = await tempPasswordService.issue({
      userId: Number(target.id),
      actor,
      ttlMinutes,
      maxUses,
      reason
    });

    await audit(request, DANGER_EVENTS.TEMP_PASSWORD, actor, {
      targetId: Number(target.id),
      targetUsername: target.username,
      tempPasswordId: issued.id,
      expiresAt: issued.expiresAt,
      maxUses: issued.maxUses,
      reason: reason || null
    });

    return issued;
  }

  /**
   * 该用户当前有效的临时密码（不含明文）
   *
   * @param {number} targetId 用户 ID
   * @returns {Promise<Array<object>>} 记录
   */
  async listTempPasswords(targetId) {
    return tempPasswordService.listActive(Number(targetId));
  }
}

/**
 * 安全地查一张表
 *
 * 模型可能在某些部署里没注册（按应用裁剪过 models/），缺表不该让整个页面 500 ——
 * 这个接口是"给人看的辅助信息"，宁可少一段也不要整页打不开。
 *
 * @param {string} modelName 模型名
 * @param {object} where 条件
 * @param {string[]} attributes 字段
 * @returns {Promise<object[]>} 行
 */
async function safeFindAll(modelName, where, attributes) {
  const model = getModel(modelName);
  if (!model) return [];
  try {
    return await model.findAll({ where, attributes, raw: true });
  } catch {
    return [];
  }
}

const userDangerService = new UserDangerService();

export { DANGER_EVENTS, graceDays };
export default userDangerService;

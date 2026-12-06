/**
 * 用户注销服务层
 *
 * 业务流程：
 * 1. 提交注销申请（scope=app/all）→ 申请后立即拒登录（登录拦截在 login.service.js）
 * 2. 7 天撤销期内：用户登录时提示"有注销申请待处理"，可撤销；撤销后正常登录
 * 3. 7 天到期：管理员执行正式注销（或定时任务自动执行）
 *
 * 正式注销清理范围：
 * - scope=app：清该 app 的 OAuth 授权(approval/consent/token) + 吊销该 app 的 session_tokens + 踢 Redis 该 app session
 * - scope=all：清所有 app 的上述数据 + 软删 user_user（status=-1, delete_version 设置）+ 踢所有 session
 *
 * @author yijiu2025
 * @since 2026-08-23
 */
import { getModel, sequelize } from '../../../framework/persistence/db/index.js';
import { Op } from 'sequelize';
import deactivationDao from '../dao/deactivation.js';
import { DEACTIVATION_SCOPE, DEACTIVATION_STATUS } from '../dao/deactivation.js';
import userDao from '../dao/user.js';
import {
  markAppAccessRevoked,
  clearAppAccessRevoked,
  invalidateSessionUserCache
} from '../../../framework/security/auth/index.js';
import { createLogger } from '../../../framework/support/log/index.js';
import { emit } from '../../../framework/support/events/index.js';

const log = createLogger('app.user.services.deactivation.service');

/**
 * 应用私有"账号数据"模型（按 user_id 持有）
 *
 * 注销时这些必须清：它们是账号在该应用里的注册产物（偏好、API Key），
 * 留着等于"账号注销了，但它的密钥还在库里"。
 *
 * 业务内容（作品 / 任务 / 收藏）**不在这里** —— 见 `APP_CONTENT_MODELS`。
 */
const APP_SETTINGS_MODELS = {
  retroweb: ['retroweb.UserSettings', 'retroweb.LlmProfile'],
  posecraft: ['posecraft.UserSettings']
};

/**
 * 业务内容模型（注销时**不清**，仅在结果里回报）
 *
 * 判断依据：这些是用户产出的内容，不是"账号凭证"。清掉不可逆，而它们通常还被
 * 别人引用（分享 / 协作 / 复现），删除账号不该连带毁掉别人的引用。
 * 需要连内容一起清时，由对应应用自己提供清理钩子，而不是在通用注销流程里硬删。
 */
const APP_CONTENT_MODELS = [
  'posecraft.Work',
  'posecraft.Template',
  'posecraft.UserCollect',
  'posecraft.UserLike',
  'posecraft.UserHistory',
  'retroweb.Task',
  'retroweb.Scheme',
  'retroweb.Job'
];

class DeactivationService {
  /**
   * 提交注销申请
   * @param {object} user - 当前登录用户（含 id, uid）
   * @param {object} body - { scope, app_id?, reason? }
   * @returns {Promise<object>} 创建的申请记录
   */
  async applyDeactivation(user, body) {
    const { scope, app_id, reason } = body;
    if (![DEACTIVATION_SCOPE.APP, DEACTIVATION_SCOPE.ALL].includes(scope)) {
      throw new Error('DEACTIVATION_FAILED:scope 必须为 app 或 all');
    }
    if (scope === DEACTIVATION_SCOPE.APP) {
      const valid = await this.validateAppId(app_id);
      if (!valid) throw new Error(`DEACTIVATION_FAILED:应用 ${app_id} 不存在`);
    }

    /*
     * 自助申请只对 scope=app 立即生效（写标记），**不动 scope=all 的账号状态**：
     * 全量注销的撤销入口在登录流程里（登录时提示"是否撤销"），把状态改成待注销
     * 会让他连登录页都进不去，等于堵死自己的撤销路径。
     */
    if (scope === DEACTIVATION_SCOPE.APP) {
      await markAppAccessRevoked(Number(user.id), app_id);
    }

    const created = await deactivationDao.createRequest({
      user_id: user.id,
      uid: user.uid,
      scope,
      app_id: scope === DEACTIVATION_SCOPE.APP ? app_id : null,
      reason
    });

    /*
     * 账号级注销申请提交后给本人发一封留档邮件（事件码 `user.deactivated`）。
     *
     * 🔴 触发点必须在这里，不能等「执行注销」时再发：
     *    `executeAllDeactivation` 会把 username 改成「已注销用户#id」、
     *    email / phone / avatar 清空（见本文件 executeAllDeactivation 内的注释），
     *    执行完之后这个账号已经没有收件地址，邮件根本投不出去。
     *    提交申请这一步 PII 还在，是唯一能送达的时机。
     *
     * scope=app 不发：那是「注销某个应用」，账号本身仍然正常，
     * 与事件名「账号停用/注销」不是一回事。
     *
     * `void` 不等待：通知失败绝不能影响注销申请本身（事件总线内部也只记 warn）。
     */
    if (scope === DEACTIVATION_SCOPE.ALL) {
      const username = await this.readUsername(user.id);
      void emit('user.deactivated', {
        userId: Number(user.id),
        username,
        reason: reason || '用户主动申请注销'
      });
    }

    return created;
  }

  /**
   * 读用户名
   *
   * 注销申请只带 id/uid，而邮件模板的变量契约是 username / reason。
   * 读不到就返回空串 —— 模板里渲染成空，不能让一次查询失败把注销申请带崩。
   *
   * @param {number|string} userId 用户 id
   * @returns {Promise<string>} 用户名，失败为空串
   */
  async readUsername(userId) {
    try {
      /*
       * 🔴 走 `userDao.findUsername` 而不是自己 `getModel('User')`：
       *    User 的查询在业务层是受控的（`__tests__/conventions/model-access-boundary.test.js`
       *    「只减不增」）。注销通知只是要一个展示名，不值得为它开一条基线。
       */
      return await userDao.findUsername(userId);
    } catch (err) {
      log.warn('⚠️ [Deactivation] 读取用户名失败，注销通知将不带用户名', err);
      return '';
    }
  }

  /**
   * 管理员发起的注销（后台"删除用户" / "注销某应用"）
   *
   * 与用户自助的区别只有三点，但都很重要：
   * - 记发起人（`requested_by` + 账号快照）—— 本仓最高危的写操作，审计必须能回答"谁点的"；
   * - 撤销期天数由调用方（后台配置）决定，而不是写死 7 天；
   * - 不校验"是不是本人"，改由调用方做职级/范围判定（见 `console/services/user-danger.service.js`）。
   *
   * @param {object} params 参数
   * @param {object} params.target 目标用户（{ id, uid, username }）
   * @param {'all'|'app'} params.scope 注销范围
   * @param {string} [params.appId] scope=app 时必填
   * @param {object} params.actor 发起人（{ id, username }）
   * @param {number} [params.graceDays] 撤销期天数
   * @param {string} [params.reason] 原因
   * @returns {Promise<object>} 创建的申请
   */
  async createAdminRequest({ target, scope, appId, actor, graceDays, reason }) {
    if (![DEACTIVATION_SCOPE.APP, DEACTIVATION_SCOPE.ALL].includes(scope)) {
      throw new Error('DEACTIVATION_FAILED:scope 必须为 app 或 all');
    }
    if (scope === DEACTIVATION_SCOPE.APP) {
      const valid = await this.validateAppId(appId);
      if (!valid) throw new Error(`DEACTIVATION_FAILED:应用 ${appId} 不存在或未注册`);
    }
    /*
     * 先改状态 / 写标记，再落申请：
     *
     * - scope=all → 账号状态改成 `-2`（待注销）。`isSessionUserActive` 只认 status===1，
     *   所以这一步让**已存在的会话在下一个请求就失效**，而不是等 7 天后执行时才断。
     *   同时清一次用户状态缓存（30 秒 TTL），否则会有半分钟的"已注销但还能用"。
     * - scope=app → 不动主账号（用户本身仍正常），改用一个带 TTL 的 Redis 标记堵住
     *   该应用里的残留会话（见 session-access-guard.js）。
     *
     * 任一副作用失败都不阻断申请：申请本身才是主闸门（登录时 checkLoginBlocked），
     * 这里只是把窗口缩短。
     */
    let prevStatus = null;
    if (scope === DEACTIVATION_SCOPE.ALL) {
      prevStatus = await this.markPendingDeletion(target.id);
    } else {
      await markAppAccessRevoked(Number(target.id), appId);
    }

    const created = await deactivationDao.createRequest({
      user_id: Number(target.id),
      uid: target.uid,
      scope,
      app_id: scope === DEACTIVATION_SCOPE.APP ? appId : null,
      reason,
      requestedBy: actor?.id ?? null,
      requestedByName: actor?.username ?? null,
      graceDays,
      prevStatus
    });

    // 申请落库后再补一次标记：万一上面标记成功但落库失败，撤销流程不会留下悬空标记
    if (scope === DEACTIVATION_SCOPE.APP) await markAppAccessRevoked(Number(target.id), appId);
    return created;
  }

  /**
   * 把账号标成「待注销」（status = -2）并记录原状态
   *
   * 为什么不直接复用 updateStatus：这里要读旧值、写新值、清缓存三件事一次做完，
   * 且调用方需要拿到旧值写进申请（撤销时恢复）。
   *
   * @param {number} userId 用户 ID
   * @returns {Promise<number|null>} 原 status（读不到时 null）
   */
  async markPendingDeletion(userId) {
    const User = getModel('User');
    if (!User) return null;
    try {
      const user = await User.findByPk(Number(userId));
      if (!user) return null;
      const prev = Number(user.status);
      if (prev === -2) return prev; // 已经是待注销，别把 -2 记成"原状态"
      user.status = -2;
      await user.save();
      await invalidateSessionUserCache(user.uid || userId);
      return prev;
    } catch (err) {
      log.error('⚠️ [Deactivation] 标记待注销状态失败', err);
      return null;
    }
  }

  /**
   * 撤销「待注销」状态（恢复发起前的 status）
   *
   * @param {number} userId 用户 ID
   * @param {number|null} prevStatus 发起前状态
   * @returns {Promise<void>}
   */
  async restorePendingStatus(userId, prevStatus) {
    const User = getModel('User');
    if (!User) return;
    try {
      const user = await User.findByPk(Number(userId));
      if (!user || Number(user.status) !== -2) return;
      // 没有旧值（历史数据）就恢复成正常：待注销是本功能引入的，旧申请不存在
      user.status = prevStatus === null || prevStatus === undefined ? 1 : Number(prevStatus);
      await user.save();
      await invalidateSessionUserCache(user.uid || userId);
    } catch (err) {
      log.error('⚠️ [Deactivation] 恢复账号状态失败', err);
    }
  }

  /**
   * 撤销某条注销申请（管理员）
   *
   * 只允许撤销 PENDING：已执行的申请撤销没有意义（数据已经清了）。
   *
   * @param {number} userId 目标用户（用于校验归属）
   * @param {number} requestId 申请 ID
   * @param {object} actor 操作人（{ id }）
   * @returns {Promise<object>} 结果
   */
  async cancelRequest(userId, requestId, actor) {
    const req = await deactivationDao.findById(requestId);
    if (!req) throw new Error('NOT_FOUND:注销申请不存在');
    if (Number(req.user_id) !== Number(userId)) throw new Error('INVALID_PARAM:该申请不属于此用户');
    if (Number(req.status) !== DEACTIVATION_STATUS.PENDING) {
      throw new Error('CONFLICT:该申请已撤销或已执行，无法再撤销');
    }
    const affected = await deactivationDao.revoke(requestId, actor?.id ?? null);
    if (!affected) throw new Error('CONFLICT:撤销失败，申请状态已变更');

    /*
     * 撤销要**把副作用一起撤掉**，否则会出现"申请已撤销、但账号还是待注销/某应用仍被拦"：
     * - scope=all → 恢复发起前的 status（-2 → 原值）；
     * - scope=app → 删掉该应用的撤销标记。
     */
    if (req.scope === DEACTIVATION_SCOPE.APP) {
      await clearAppAccessRevoked(Number(req.user_id), req.app_id);
    } else {
      await this.restorePendingStatus(req.user_id, req.prev_status);
    }
    return { id: Number(requestId), status: DEACTIVATION_STATUS.REVOKED };
  }

  /**
   * 某用户的活跃注销申请（含发起人）
   *
   * @param {number} userId 用户 ID
   * @returns {Promise<Array<object>>} 申请列表
   */
  async listPending(userId) {
    const rows = await deactivationDao.findPendingByUser(userId);
    return rows.map(row => ({
      id: Number(row.id),
      scope: row.scope,
      app_id: row.app_id,
      reason: row.reason,
      requested_at: row.requested_at,
      scheduled_at: row.scheduled_at,
      requested_by: row.requested_by === null ? null : Number(row.requested_by),
      requested_by_name: row.requested_by_name,
      prev_status: row.prev_status === null || row.prev_status === undefined ? null : Number(row.prev_status)
    }));
  }

  /**
   * 校验 app_id 是否为系统已注册的应用
   * 从 oauth_clients 表查（scope=app 注销的是 OAuth 授权关系，需 client 存在）
   */
  async validateAppId(appId) {
    if (!appId) return false;
    const OauthClient = getModel('oauth21.OauthClient');
    if (!OauthClient) return false;
    const count = await OauthClient.count({ where: { client_id: appId } });
    return count > 0;
  }

  /**
   * 撤销注销申请（用户自助）
   * @param {number} userId - 当前用户 id
   * @param {number} deactivationId - 申请 id
   */
  async revokeDeactivation(userId, deactivationId) {
    const req = await deactivationDao.findById(deactivationId);
    if (!req) throw new Error('DEACTIVATION_FAILED:注销申请不存在');
    if (req.user_id !== userId) throw new Error('DEACTIVATION_FAILED:无权撤销他人的申请');
    if (req.status !== DEACTIVATION_STATUS.PENDING) {
      throw new Error('DEACTIVATION_FAILED:该申请已处理，无法撤销');
    }
    const affected = await deactivationDao.revoke(deactivationId, userId);
    if (!affected) throw new Error('DEACTIVATION_FAILED:撤销失败，申请可能已被处理');
    return { id: deactivationId, status: DEACTIVATION_STATUS.REVOKED };
  }

  /**
   * 登录流程内撤销（用户在登录弹窗点"撤销"时调用）
   * 不校验 userId 归属（登录流程已验证身份），直接撤销指定申请。
   * @param {number} deactivationId
   * @param {number} userId - 用于 revoked_by 记录
   */
  async forceRevokeForLogin(deactivationId, userId) {
    const affected = await deactivationDao.revoke(deactivationId, userId);
    if (!affected) throw new Error('DEACTIVATION_FAILED:撤销失败，申请可能已被处理');
    return { id: deactivationId, revoked_by: userId };
  }

  /**
   * 查自己的待撤销申请（个人中心展示用）
   */
  async getMyPending(userId) {
    return deactivationDao.findPendingByUser(userId);
  }

  /**
   * 登录时检查是否被注销申请拦截
   * @param {number} userId
   * @param {string} appId - 当前登录的 app
   * @returns {Promise<object|null>} 命中的申请（前端据此弹"是否撤销"）；无则 null
   */
  async checkLoginBlocked(userId, appId) {
    return deactivationDao.findBlockingPending(userId, appId);
  }

  /**
   * 列表查询（管理员用）
   */
  async listForAdmin(query) {
    return deactivationDao.list(query);
  }

  /**
   * 正式执行注销（管理员触发或定时任务触发）
   *
   * @param {number} id - 申请 id
   * @param {object} ctx - { adminUserId?, force? } 管理员执行时填 adminUserId
   * @returns {Promise<object>} 执行结果
   */
  async executeDeactivation(id, ctx = {}) {
    const req = await deactivationDao.findById(id);
    if (!req) throw new Error('DEACTIVATION_FAILED:注销申请不存在');
    if (req.status !== DEACTIVATION_STATUS.PENDING) {
      throw new Error('DEACTIVATION_FAILED:该申请已处理');
    }

    // 非强制执行时，要求已到期
    if (!ctx.force && new Date(req.scheduled_at) > new Date()) {
      throw new Error('DEACTIVATION_FAILED:申请未到期，无法执行（可使用强制执行）');
    }

    let result;
    if (req.scope === DEACTIVATION_SCOPE.APP) {
      result = await this.executeAppDeactivation(req.user_id, req.uid, req.app_id, id);
    } else {
      result = await this.executeAllDeactivation(req.user_id, req.uid, id);
    }

    // 标记申请已执行
    await deactivationDao.markExecuted(id);

    return {
      id,
      scope: req.scope,
      app_id: req.app_id,
      executed_at: new Date(),
      detail: result
    };
  }

  /**
   * 执行单个应用注销：清该 app 的 OAuth 授权 + 吊销 session
   */
  async executeAppDeactivation(userId, uid, appId, requestId = null) {
    const result = { oauth_approval: 0, oauth_consents: 0, oauth_tokens: 0, session_tokens: 0, app_settings: 0 };

    // 1. 删 OAuth 授权关系（oauth_user_approval：sub=uid AND app_id=appId）
    const OauthApproval = getModel('oauth21.OauthApproval');
    if (OauthApproval) {
      result.oauth_approval = await OauthApproval.destroy({ where: { sub: uid, app_id: appId } });
    }

    // 2. 删 OAuth 同意记录（oauth_consents：sub=uid AND client_id=appId）
    const OauthConsent = getModel('oauth21.OauthConsent');
    if (OauthConsent) {
      result.oauth_consents = await OauthConsent.destroy({ where: { sub: uid, client_id: appId } });
    }

    // 3. 吊销 OAuth 刷新令牌（oauth_tokens：sub=uid AND client_id=appId）
    const OauthToken = getModel('oauth21.OauthToken');
    if (OauthToken) {
      result.oauth_tokens = await OauthToken.update(
        { revoked: true },
        { where: { sub: uid, client_id: appId, revoked: false } }
      );
    }

    // 4. 吊销该 app 的 session_tokens + 踢 Redis 该 app 的活跃 session
    const kick = await this.revokeSessionsByApp(userId, appId);
    result.session_tokens = kick.revoked;
    result.session_kick = { ok: kick.ok, error: kick.error };
    // 🔴 踢失败必须落库：scope=app 时**用户本身仍是正常的**，残留会话在那个应用里
    // 依然有效（直到 TTL）—— 只能等下次登录补踢，而登录时得知道"有这回事"
    if (!kick.ok && requestId) await this.markKickPending(requestId, kick.error);

    // 5. 清该应用的账号数据（偏好设置 / API Key）。业务内容不清，见 APP_CONTENT_MODELS
    result.app_settings = await this.purgeAppSettings(userId, [appId]);

    /*
     * 6. 刷新「该用户在此应用的访问已撤销」标记（TTL 与长期会话对齐）
     *
     * 这一步是给"踢会话失败"兜底的：DB 已 revoke、Redis 里的会话可能还在，
     * 标记命中会让它在下一个请求就失效，而不是活到自己的 TTL。
     * 成功路径上也要写 —— 只靠失败标记不够，因为踢成功也可能有并发新建的会话。
     */
    await markAppAccessRevoked(Number(userId), appId);

    return result;
  }

  /**
   * 执行全部数据注销：清所有 app + 软删 user_user + 踢所有 session
   */
  async executeAllDeactivation(userId, uid, requestId = null) {
    const result = {
      oauth_approval: 0,
      oauth_consents: 0,
      oauth_tokens: 0,
      session_tokens: 0,
      user_deleted: false,
      account: { user_roles: 0, inline_policies: 0, user_posts: 0, temp_passwords: 0, app_settings: 0 },
      /** 未清理的业务内容（回报给调用方，界面要如实告知） */
      retained: APP_CONTENT_MODELS.slice()
    };

    // 🔴 破坏性多表写入必须在一个事务内：此前无事务，中途失败会留下「半注销」状态
    //（OAuth 已清、identity 已删、user 未软删 → 用户还能登录部分应用但数据不完整）。
    await sequelize.transaction(async transaction => {
      // 1. 清所有 OAuth 授权（sub=uid）
      const OauthApproval = getModel('oauth21.OauthApproval');
      if (OauthApproval) {
        result.oauth_approval = await OauthApproval.destroy({ where: { sub: uid }, transaction });
      }
      const OauthConsent = getModel('oauth21.OauthConsent');
      if (OauthConsent) {
        result.oauth_consents = await OauthConsent.destroy({ where: { sub: uid }, transaction });
      }
      const OauthToken = getModel('oauth21.OauthToken');
      if (OauthToken) {
        const [affected] = await OauthToken.update(
          { revoked: true },
          { where: { sub: uid, revoked: false }, transaction }
        );
        result.oauth_tokens = affected || 0;
      }

      // 2. 软删 user_user（status=-1 已注销，配合 delete_version 软删除钩子）
      const User = getModel('User');
      if (User) {
        // 先显式软删 user_identity：Sequelize 的 hasMany 关联级联软删（hooks:true）
        // 只在 user.destroy 预加载 include 时才触发，此处未 include，级联不跑，
        // user_identity 会遗留（deleted_at=null/delete_version=0），其唯一索引
        // uk_identity_type_identifier=(identity_type,identifier,delete_version)
        // 占着 (password,email,0) 坑 → 邮箱无法重新注册（ER_DUP_ENTRY 被翻译成"邮箱已存在"）。
        // 逐条 instance.destroy 触发 beforeDestroy 钩子写 delete_version=id，释放唯一索引。
        //
        // 🔴 2026-11-11 起**先抹掉 PII 再软删**：
        // 框架的软删除钩子禁止硬删 paranoid 模型（softDeleteHooks 会抛错），而软删本身
        // 会把「identifier（邮箱 / 账号名）+ credential（密码哈希）」原样留在行里 ——
        // 账号都注销了，这两列没有任何保留价值，留着就是泄露面。
        // 所以：identifier 改成不可反解的占位串、credential 置空，再软删释放唯一索引。
        // （要彻底删行只能绕过钩子写裸 SQL —— 那等于和框架约定对着干，不值得。）
        const UserIdentity = getModel('UserIdentity');
        if (UserIdentity) {
          const identities = await UserIdentity.findAll({ where: { user_id: userId }, transaction });
          for (const id of identities) {
            id.identifier = `purged:${id.id}`;
            id.credential = null;
            id.failed_attempts = 0;
            id.locked_until = null;
            await id.save({ transaction });
            await id.destroy({ transaction });
          }
        }

        // 3. 清账号与授权类数据（角色 / 内联策略 / 岗位 / 临时密码 / 应用偏好）
        result.account = await this.purgeAccountScoped(userId, transaction);

        const user = await User.findByPk(userId, { transaction });
        if (user) {
          /*
           * 快照必须在下面三行**之前**写：一旦 username 被改成占位名、email 置空，
           * 就再也拿不到原值了。留档只进注销申请表（管理侧日志追溯用），不回写主表 ——
           * 主表要保持"已注销即不可识别"，否则任何按 id 查用户的地方都会重新拿到 PII。
           *
           * requestId 为空说明不是从申请单触发的（直接调用），此时没有可写的行，
           * 宁可没有快照也不要凭空造一条申请记录。
           */
          if (requestId) {
            await deactivationDao.saveIdentitySnapshot(requestId, user.username, user.email, transaction);
          }

          /*
           * 主表**不硬删**，但要抹掉个人身份信息：
           *
           * 硬删会让审计（audit_logs.user_id）、授权流水、注销申请里的引用变成悬空 ——
           * 排查"这个账号当年被谁删的"就断了。所以保留行本身，把 PII 清成不可识别的值：
           * username（NOT NULL）改成带 id 的占位名，邮箱 / 手机号 / 头像清空。
           * 唯一索引按 (username, delete_version) 建，软删后 delete_version=id，
           * 不影响同名重新注册。
           */
          user.status = -1; // 标记已注销
          user.username = `已注销用户#${userId}`;
          user.email = null;
          user.phone = null;
          user.avatar = null;
          await user.save({ transaction });
          await user.destroy({ transaction }); // 软删除（paranoid + delete_version 钩子）
          result.user_deleted = true;
        }
      }
    });

    // 3. 事务提交成功后再吊销所有 session（DB revoke + Redis 踢下线）。
    // Redis 无法回滚，故放在事务外；revoke 幂等，失败不阻断注销但**必须留下痕迹**。
    const kick = await this.revokeAllSessions(userId);
    result.session_tokens = kick.revoked;
    result.session_kick = { ok: kick.ok, error: kick.error };
    if (!kick.ok && requestId) await this.markKickPending(requestId, kick.error);

    return result;
  }

  /**
   * 吊销某用户某 app 的所有 session（DB revoke + Redis 踢下线）
   *
   * @param {number} userId 用户 ID
   * @param {string} appId 应用标识
   * @returns {Promise<{revoked: number, ok: boolean, error: string|null}>} 吊销条数与踢会话结果
   */
  async revokeSessionsByApp(userId, appId) {
    const SessionToken = getModel('session.SessionToken');
    if (!SessionToken) return { revoked: 0, ok: true, error: null };

    // DB: 标记该 app 的 session_tokens 为 revoked
    const [affected] = await SessionToken.update(
      { revoked: true },
      { where: { user_id: userId, app_id: appId, revoked: false } }
    );

    // Redis: 踢该用户该 app 的活跃 session（逆索引遍历 + 按 appId 过滤）
    const kick = await this.kickRedisSessionsByApp(userId, appId);
    return { revoked: affected || 0, ok: kick.ok, error: kick.error };
  }

  /**
   * 吊销某用户所有 app 的 session（DB + Redis）
   *
   * @param {number} userId 用户 ID
   * @returns {Promise<{revoked: number, ok: boolean, error: string|null}>} 吊销条数与踢会话结果
   */
  async revokeAllSessions(userId) {
    const SessionToken = getModel('session.SessionToken');
    if (!SessionToken) return { revoked: 0, ok: true, error: null };
    const [affected] = await SessionToken.update({ revoked: true }, { where: { user_id: userId, revoked: false } });

    // Redis: 用 session.js 的 kickAllSessions 踢所有
    let ok = true;
    let error = null;
    try {
      const { kickAllSessions } = await import('../../../framework/security/auth/index.js');
      if (typeof kickAllSessions === 'function') {
        await kickAllSessions(userId);
      }
    } catch (e) {
      // error：踢下线失败意味着注销后用户仍持有有效会话，有安全后果
      ok = false;
      error = e?.message || String(e);
      log.error('⚠️ [Deactivation] Redis 踢所有 session 失败（已落库，登录时补踢）', e);
    }
    return { revoked: affected || 0, ok, error };
  }

  /**
   * 踢某用户某 app 的 Redis 活跃 session
   * 遍历用户逆索引（zset）里的所有 sid，按 session 数据里的 appId 过滤后删除
   */
  async kickRedisSessionsByApp(userId, appId) {
    try {
      const { getStore } = await import('../../../framework/persistence/redis/index.js');
      const sessionStore = getStore('session', { timeout: 3000 });
      // 命名空间必须与 session.js 的 userSessionsStore 逐字一致（'user_sessions'）。
      // 曾写成驼峰 'userSessions'，getStore 按 prefix 隔离命名空间 → 读到空 zset →
      // 下方 for 循环零次执行、注销清理静默失效（AUDIT-REPORT-2026-09-12.md 🔴-3）。
      const userSessionsStore = getStore('user_sessions', { timeout: 3000 });
      const { deleteRefreshTokensForSession, sidHash } = await import('../../../framework/security/auth/index.js');
      const SessionToken = getModel('session.SessionToken');
      const SessionLog = getModel('session.SessionLog');

      // 逆索引 zRangeByScore 拿该用户所有 raw sid
      const sids = await userSessionsStore.zRangeByScore(String(userId), '-inf', '+inf');
      const hashes = [];
      for (const sid of sids) {
        const sd = await sessionStore.get(sid);
        // 仅删 appId 匹配的 session（不匹配的保留，其他 app 仍可在线）
        if (sd && sd.appId === appId) {
          const familyId = sd.familyId || null;
          await sessionStore.delete(sid);
          await deleteRefreshTokensForSession(userId, sid, familyId);
          hashes.push(sidHash(sid));
        }
      }
      if (hashes.length && SessionToken) {
        await SessionToken.update({ revoked: true }, { where: { token: { [Op.in]: hashes } } });
      }
      if (SessionLog && hashes.length) {
        await SessionLog.create({
          user_id: userId,
          app_id: appId,
          event: 'KICK',
          details: { reason: 'deactivation_app', count: hashes.length }
        });
      }
      return { ok: true, error: null };
    } catch (e) {
      // error：注销后对应 app 的会话仍在，有安全后果 —— 由调用方落库，登录时补踢
      log.error(`⚠️ [Deactivation] 踢 app=${appId} 的 Redis session 失败（已落库，登录时补踢）`, e);
      return { ok: false, error: e?.message || String(e) };
    }
  }

  /**
   * 清账号与授权类数据（全部注销）
   *
   * 为什么必须补这一段：原实现只清了 OAuth + 凭证 + 会话 + 用户主表。于是注销后
   * 库里还留着这个人的**角色关联、内联策略、岗位、临时密码、各应用偏好与 API Key** ——
   * 它们都带 user_id，账号一旦重建（同一个邮箱重新注册会拿到新 id，但"注销"这件事
   * 在审计上必须是干净的），这些悬空数据就成了无法解释的残留。
   *
   * 🔴 必须在事务内：与 OAuth / 用户软删同成败，不能出现"角色清了但账号还在"。
   *
   * @param {number} userId 用户 ID
   * @param {object} transaction 事务
   * @returns {Promise<object>} 各类清理条数
   */
  async purgeAccountScoped(userId, transaction) {
    const result = { user_roles: 0, inline_policies: 0, user_posts: 0, temp_passwords: 0, app_settings: 0 };

    // iam_user_role：paranoid 模型不能硬删（softDeleteHooks 会抛错），逐条 destroy
    // 才能让钩子把 delete_version 置为 id、释放 (user_id, role_id, app_id) 唯一索引
    const UserRole = getModel('iam.UserRole');
    if (UserRole) {
      const rows = await UserRole.findAll({ where: { user_id: userId }, transaction });
      for (const row of rows) {
        await row.destroy({ transaction });
        result.user_roles += 1;
      }
    }

    // iam_inline_policy：同上
    const InlinePolicy = getModel('iam.InlinePolicy');
    if (InlinePolicy) {
      const rows = await InlinePolicy.findAll({ where: { user_id: userId }, transaction });
      for (const row of rows) {
        await row.destroy({ transaction });
        result.inline_policies += 1;
      }
    }

    // sys_user_post：联合主键、无 paranoid，直接删
    const SysUserPost = getModel('admin.SysUserPost');
    if (SysUserPost) {
      result.user_posts = await SysUserPost.destroy({ where: { user_id: userId }, transaction });
    }

    // 临时密码：注销后还能用它登录就太荒唐了
    const UserTempPassword = getModel('user.UserTempPassword');
    if (UserTempPassword) {
      // 连"已作废但未过期"的一起清：它们仍是这个人的凭据残留，没有保留必要
      result.temp_passwords = await UserTempPassword.destroy({
        where: { user_id: userId },
        transaction,
        force: true
      });
    }

    // 各应用的账号数据（偏好 / API Key）
    result.app_settings = await this.purgeAppSettings(userId, Object.keys(APP_SETTINGS_MODELS), transaction);

    return result;
  }

  /**
   * 清指定应用的账号数据
   *
   * @param {number} userId 用户 ID
   * @param {string[]} appIds 应用标识
   * @param {object} [transaction] 事务
   * @returns {Promise<number>} 清理条数
   */
  async purgeAppSettings(userId, appIds, transaction) {
    let total = 0;
    for (const appId of appIds) {
      const modelNames = APP_SETTINGS_MODELS[appId] || [];
      for (const modelName of modelNames) {
        const model = getModel(modelName);
        if (!model) continue;
        // 硬删：偏好与 API Key 属"账号数据"，没有保留审计的价值，留着反而是泄露面
        const deleted = await model.destroy({ where: { user_id: userId }, transaction, force: true });
        total += Number(deleted) || 0;
      }
    }
    return total;
  }

  /**
   * 标记「会话未踢干净」
   *
   * @param {number} requestId 注销申请 ID
   * @param {string|null} error 失败原因
   * @returns {Promise<void>}
   */
  async markKickPending(requestId, error) {
    try {
      await deactivationDao.markKickPending(requestId, error || 'unknown');
    } catch (e) {
      // 连标记都写不进去只能记日志：这已经是"数据库也不可用"的级别了
      log.error(`⚠️ [Deactivation] 标记会话待补踢失败（申请 #${requestId}）`, e);
    }
  }

  /**
   * 补踢：把之前没踢掉的会话再踢一次
   *
   * 调用时机是**登录成功之后、签发令牌之前** —— 先把旧的残留会话清掉，再放行新会话，
   * 顺序反了会把刚拿到的新会话也踢掉。
   *
   * 幂等：成功即清标记；失败则累加 `kick_attempts` 并更新最后错误，等下次登录再试。
   * 不抛异常（登录不能因为清理失败而失败），失败只记日志。
   *
   * @param {number} userId 用户 ID
   * @returns {Promise<{retried: number, cleared: number, failed: number}>} 补踢统计
   */
  async retryPendingKicks(userId) {
    const summary = { retried: 0, cleared: 0, failed: 0 };
    let rows;
    try {
      rows = await deactivationDao.findKickPendingByUser(userId);
    } catch (e) {
      log.warn('[Deactivation] 查询待补踢会话失败', e);
      return summary;
    }
    return this.applyKickRetries(rows, summary);
  }

  /**
   * 补踢**全库**待清理的会话（定时任务用）
   *
   * 为什么不能只靠登录触发：用户可能再也不登录了（离职 / 交接），而他的残留会话
   * 在 Redis 里还活着 —— 只等登录等于永远不清。定时任务兜住这一类。
   *
   * @param {number} [limit=100] 单轮最多处理多少条
   * @returns {Promise<{retried: number, cleared: number, failed: number}>} 统计
   */
  async retryAllPendingKicks(limit = 100) {
    const summary = { retried: 0, cleared: 0, failed: 0 };
    let rows;
    try {
      rows = await deactivationDao.findKickPending(limit);
    } catch (e) {
      log.warn('[Deactivation] 查询全库待补踢会话失败', e);
      return summary;
    }
    return this.applyKickRetries(rows, summary);
  }

  /**
   * 逐条补踢（两个入口共用）
   *
   * @param {object[]} rows 待补踢的申请
   * @param {{retried: number, cleared: number, failed: number}} summary 累加器
   * @returns {Promise<{retried: number, cleared: number, failed: number}>} 统计
   */
  async applyKickRetries(rows, summary) {
    for (const row of rows) {
      summary.retried += 1;
      try {
        const kick =
          row.scope === DEACTIVATION_SCOPE.APP
            ? await this.revokeSessionsByApp(Number(row.user_id), row.app_id)
            : await this.revokeAllSessions(Number(row.user_id));
        if (kick.ok) {
          await deactivationDao.clearKickPending(Number(row.id));
          summary.cleared += 1;
          log.info(`🧹 [Deactivation] 申请 #${row.id} 的残留会话已补踢成功`);
        } else {
          await deactivationDao.markKickPending(Number(row.id), kick.error);
          summary.failed += 1;
        }
      } catch (e) {
        summary.failed += 1;
        log.warn(`[Deactivation] 补踢申请 #${row.id} 异常`, e);
      }
    }

    if (summary.cleared > 0) {
      log.info(`✅ [Deactivation] 补踢完成：成功 ${summary.cleared} / 待重试 ${summary.failed}`);
    }
    return summary;
  }

  /**
   * 某用户「会话未踢干净」的记录（管理端展示用）
   *
   * @param {number} userId 用户 ID
   * @returns {Promise<Array<object>>} 记录
   */
  /**
   * 批量查多个用户的活跃注销申请（管理端列表用）
   *
   * 字段形状与 `listPending` 一致，额外带上 `user_id` 供调用方分组。
   * 只回数据、不做"哪条优先"的判断 —— 那是展示层的事。
   *
   * @param {number[]} userIds 用户 ID 列表
   * @returns {Promise<Array<object>>} 申请列表
   */
  async pendingByUserIds(userIds) {
    const rows = await deactivationDao.findPendingByUserIds(userIds);
    return rows.map(row => ({
      user_id: Number(row.user_id),
      id: Number(row.id),
      scope: row.scope,
      app_id: row.app_id,
      scheduled_at: row.scheduled_at,
      requested_by_name: row.requested_by_name
    }));
  }

  async listPendingKicks(userId) {
    const rows = await deactivationDao.findKickPendingByUser(userId);
    return rows.map(row => ({
      id: Number(row.id),
      scope: row.scope,
      app_id: row.app_id,
      attempts: Number(row.kick_attempts),
      last_error: row.kick_last_error,
      updated_at: row.kick_updated_at
    }));
  }
}

const deactivationService = new DeactivationService();

export default deactivationService;

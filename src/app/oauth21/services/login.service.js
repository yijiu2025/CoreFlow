/**
 * 登录业务服务
 *
 * 从 api/oauth21/v1/auth/login.js 下沉：统一直接登录 + 授权确认的业务编排。
 * 路由层只调本服务 + reply。
 *
 * 职责：解密/异常检测/用户验证/客户端检查/授权确认/令牌签发/审计。
 *
 * @author yijiu
 * @since 2026-08-16
 */
import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';
import { decryptLoginRequest, verifyEmailCode } from './decrypt.service.js';
import { issueDirectTokens } from './token-issuer.service.js';
import { buildTokenResponse } from './cookies.service.js';
import verifyConfig from '../../../framework/security/verify/config.js';
import { DEFAULT_SCOPE } from '../config/constants.js';
import ApprovalDao from '../dao/approval.dao.js';
import UserDao from '../dao/user.dao.js';
import ClientDao from '../dao/client.dao.js';
import { logLogin } from '../../../framework/security/auth/index.js';
import { detectLoginAnomaly, DETECT_RESULT } from '../../../framework/security/auth/index.js';
import { logLoginFailure } from '../../../framework/security/auth/index.js';
import { logAuditEvent } from '../../../framework/security/auth/index.js';
import { getStore } from '../../../framework/persistence/redis/index.js';
import captchaService from '../../../framework/security/verify/captcha/service.js';
import { clientContext } from '../../../framework/security/verify/context.js';
import { emailDao } from '../../../framework/security/verify/email/index.js';
import { AuthorizationService } from './authorization.service.js';
import deactivationService from '../../user/services/deactivation.service.js';
import tempPasswordService from '../../user/services/temp-password.service.js';
import { checkScopeSubset, resolveScopeDetails } from '../config/scope-registry.js';
import { detectLoginEnvironmentAnomaly } from '../../../framework/security/auth/index.js';
import {
  computeDeviceFingerprint,
  getDeviceIdAndWrapResponse,
  resolveLoginClient
} from '../../../framework/security/auth/index.js';
import { isAccountLocked } from '../../../framework/ingress/firewall/engine/detectors/brute-force.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.oauth21.services.login.service');

const authService = new AuthorizationService();

/**
 * 用临时密码登录（真实密码不匹配时的唯一后备）
 *
 * 成功时：消费一次额度、写登录成功日志与审计，返回适配后的用户对象。
 * 失败时：返回 null，**不消费**额度（否则别人拿错密码试三次就把凭据废了）。
 *
 * @param {string} username 登录标识（账号名 / 邮箱）
 * @param {string} password 明文
 * @param {import('fastify').FastifyRequest} request 请求（取 ip / ua）
 * @returns {Promise<object|null>} 用户或 null
 */
async function tryTempPasswordLogin(username, password, request) {
  const user = await UserDao.findByUsername(username);
  if (!user) return null;

  const hit = await tempPasswordService.verify(user.id, password);
  if (!hit.ok) return null;

  log.info('[directLogin] 临时密码登录命中: userId=%s, tempId=%s (%s/%s)', user.id, hit.id, hit.usedCount, hit.maxUses);

  await logLogin({
    userId: user.id,
    ip: request.ip,
    userAgent: request.headers['user-agent'] || '',
    appId: 'oauth21',
    success: true,
    reason: '临时密码登录'
  });

  await logAuditEvent({
    type: 'USER_TEMP_PASSWORD_USED',
    userId: user.id,
    ip: request.ip,
    userAgent: request.headers['user-agent'] || '',
    appId: 'oauth21',
    details: { tempPasswordId: hit.id, usedCount: hit.usedCount, maxUses: hit.maxUses }
  });

  return user;
}

/**
 * 客户端指纹（IP + UA hash，启用设备指纹时合并 canvas/WebGL）
 * consentKey 绑定此指纹：发起授权确认的客户端必须与换令牌的客户端一致，
 * 防 consentKey 泄露后被另一客户端冒用绕过二次确认。
 */
function clientFingerprint(request) {
  const ip = request?.ip || '';
  const ua = request?.headers?.['user-agent'] || '';
  let material = `${ip}|${ua}`;
  // 设备指纹启用时合并（config.device.enabled），抵制代理池换 IP+UA 绕过
  const deviceFp = request?.headers?.['x-device-fp'];
  if (verifyConfig.device.enabled && deviceFp) {
    material += `|${deviceFp}`;
  }
  return crypto.createHash('sha256').update(material).digest('hex').slice(0, 32);
}

/**
 * 邮箱打码：2270105975@qq.com → 227*****75@qq.com
 * 本地/短名打码失败时返回星号占位
 */
function maskEmail(email) {
  if (!email || typeof email !== 'string') return '***';
  const atIndex = email.indexOf('@');
  if (atIndex < 3) return '***' + email.slice(atIndex);
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex);
  if (local.length <= 2) return '*'.repeat(local.length) + domain;
  // 保留前 3 + 后 2，中间用 5 个星
  const head = local.slice(0, 3);
  const tail = local.slice(-2);
  return `${head}*****${tail}${domain}`;
}

/**
 * 统一直接登录
 *
 * @param {object} request - Fastify request
 * @param {object} reply - Fastify reply
 * @param {object} fastify - Fastify 实例（H5 token 等用）
 * @returns {Promise<object>} reply 结果
 */
async function directLogin(request, reply, fastify) {
  const { client_id, scope } = request.body;
  const oidcNonce = request.body.oidcNonce;

  // 1. 解密与验证（RSA + 时间戳 + Nonce）
  const decryptResult = await decryptLoginRequest(request);
  if (!decryptResult.success) {
    return reply.code(decryptResult.statusCode || 400).send({
      code: decryptResult.statusCode || 400,
      message: decryptResult.error,
      data: null
    });
  }

  const { username, password, type, email, code, keepLogin } = decryptResult.data;

  // 1.2 图形验证码校验（按 type 分支）
  // - 密码登录：必须传 captchaKey 且对应图形码已 verify，校验通过后删除（一次性，防重放）
  //   未传 captchaKey 直接拒绝（防绕过图形验证暴力登录）
  // - 邮箱码登录：图形码已在 verify-captcha 发邮箱码时消费，此处只校验邮箱码（阶段 2）
  // 复用 captchaService.consume（校验 verified + 一次性删除），与 verifyAndSendEmail 发码消费同逻辑
  const { captchaKey } = request.body;
  if (type !== 'email') {
    if (!captchaKey) {
      return reply.code(400).send({ code: 400, message: '请先完成图形验证', data: null });
    }
    const captchaStore = getStore('captcha');
    // consume 时校验指纹：必须与 generate 时同一客户端（防 tag 盗用绕过）
    const consumed = await captchaService.consume(captchaKey, captchaStore, clientContext(request));
    if (!consumed) {
      return reply.code(400).send({ code: 400, message: '图形验证码错误或已过期，请重新验证', data: null });
    }
  }

  // 1.5. 异常登录检测（暴力破解锁定）
  const loginEmail = email || username;
  if (loginEmail) {
    const anomaly = await detectLoginAnomaly({
      email: loginEmail,
      ip: request.ip,
      userAgent: request.headers['user-agent'] || ''
    });
    if (anomaly.status === DETECT_RESULT.BLOCK) {
      await logLogin({
        userId: null,
        ip: request.ip,
        userAgent: request.headers['user-agent'] || '',
        appId: 'oauth21',
        success: false,
        reason: anomaly.reason
      });
      return reply.code(429).send({
        code: 429,
        message: anomaly.reason,
        data: null
      });
    }
  }

  // 1.6 防火墙账号锁定检查（暴力破解防护的「账号维度」执行点）
  //
  // 历史缺口：brute-force.js 命中阈值后 setFlag(lock:{user}) 锁定账号，但
  // isAccountLocked 全仓零调用 —— 账号维度只写不执行。引擎上移 framework 后，
  // 本处（app → framework 方向）成为合法接入点：锁定标记由 firewall 引擎的
  // 登录结果观测写入（onResponse）；firewall 应用卸载时标记永远不会产生，
  // 本检查退化为恒 false 的空操作，不构成对 firewall 的硬依赖。
  // 423 在 pipeline 的 CREDENTIAL_FAILURE_CODES 内，锁定期间的尝试仍会被
  // 观测计数（重新攒满阈值才会续锁，不会因单次失败无限续期）。
  if (loginEmail && (await isAccountLocked(loginEmail))) {
    await logLogin({
      userId: null,
      ip: request.ip,
      userAgent: request.headers['user-agent'] || '',
      appId: 'oauth21',
      success: false,
      reason: 'firewall 账号锁定中'
    });
    return reply.code(423).send({
      code: 423,
      message: '该账号因多次登录失败已被临时锁定，请稍后再试',
      data: null
    });
  }

  // 2. 验证用户
  let user;

  if (type === 'email') {
    const emailVerify = await verifyEmailCode(email, code, request);
    if (!emailVerify.success) {
      return reply.code(400).send({
        code: 400,
        message: emailVerify.error,
        data: null
      });
    }

    user = await UserDao.findByEmail(email);
    if (!user) {
      await logLoginFailure({
        email,
        appId: 'oauth21',
        ip: request.ip,
        userAgent: request.headers['user-agent'] || '',
        reason: '邮箱未注册',
        client: resolveLoginClient(request)
      });
      return reply.code(404).send({
        code: 404,
        message: '该邮箱尚未注册账户',
        data: null
      });
    }
  } else {
    if (!username || !password) {
      return reply.code(400).send({
        code: 400,
        message: '用户名和密码不能为空',
        data: null
      });
    }

    user = await authService.authenticateUser(username, password);
    /*
     * 临时密码回退：管理员为排障 / 交接签发的**短时一次性**凭据。
     *
     * 只在真实密码**不匹配**时才走这条路 —— 用户自己的密码永远优先：如果他的密码
     * 恰好等于某个临时密码（极不可能，长度与字符集都不同），也不该走临时通道。
     * 命中后立刻消费一次（次数满即失效），并写审计与登录日志，避免"谁用过"无从追查。
     */
    if (!user) {
      const viaTemp = await tryTempPasswordLogin(username, password, request);
      if (viaTemp) user = viaTemp;
    }
    if (!user) {
      await logLoginFailure({
        email: username,
        appId: 'oauth21',
        ip: request.ip,
        userAgent: request.headers['user-agent'] || '',
        reason: '密码错误',
        client: resolveLoginClient(request)
      });
      return reply.code(401).send({
        code: 401,
        message: '账号或密码错误',
        data: null
      });
    }
  }

  // 2.2 账号禁用判定（2026-11-08 修复）
  //
  // 此前两条登录路径都不看 `status`：`findByUsername` 甚至不返回这个字段，
  // 于是 status=0（管理员禁用 / 注销）的账号仍能走完登录、拿到 session_token，
  // 真正拦住它的是**下一个请求**的 `isSessionUserActive` —— 表现为"登录成功但立刻被登出"，
  // 期间还照常写 LOGIN_SUCCESS 审计、发 session_token、跑一遍设备环境检测。
  // 这里提前拒绝，语义与 session 层一致（`Number(...)` 归一：DB 驱动可能返回字符串 '0'）。
  /*
   * 待注销（status = -2）：申请删除的当下账号就被置成这个状态。
   * 单独给出提示，别落进下面的"已被禁用"——两者处理方式不同（这个可以撤销）。
   */
  if (Number(user.status) === -2) {
    await logLogin({
      userId: user.id || null,
      ip: request.ip,
      userAgent: request.headers['user-agent'] || '',
      appId: 'oauth21',
      success: false,
      reason: '账号待注销'
    });
    return reply.code(403).send({
      code: 403,
      message: '该账号已提交注销申请，正在等待处理；如需恢复请联系管理员撤销',
      data: null
    });
  }

  if (Number(user.status) === 0) {
    await logLogin({
      userId: user.id || null,
      ip: request.ip,
      userAgent: request.headers['user-agent'] || '',
      appId: 'oauth21',
      success: false,
      reason: '账号已禁用'
    });
    return reply.code(403).send({
      code: 403,
      message: '该账号已被禁用，请联系管理员',
      data: null
    });
  }

  /*
   * 2.4 补踢上一次注销没清掉的残留会话
   *
   * 注销时 DB 的 session_tokens 一定被 revoke，但 Redis 里的活跃会话要靠一次网络调用
   * 删掉；Redis 不可用时那一步只会落一条 `kick_pending` 标记（见 deactivation.service）。
   * `scope=app` 的情况尤其要紧：用户本身还是正常的，残留会话在那个应用里仍然有效。
   *
   * 🔴 必须在**签发令牌之前**：先清旧的再发新的。顺序反了会把刚拿到的新会话一起踢掉。
   * 🔴 失败不能影响登录（内部只记日志 + 累加尝试次数），否则 Redis 抖动就等于全员登不进来。
   */
  try {
    await deactivationService.retryPendingKicks(user.id);
  } catch (err) {
    log.warn('[directLogin] 补踢残留会话失败（不影响登录）: %s', err?.message || err);
  }

  // 2.5 密码登录环境异常检测（密码验证通过后、签发令牌前）
  // 比对本次 device_id/IP/UA 与用户最近 session_token 基准：
  // - warn（指纹变，换设备/UA）→ 返回 needs_email_verify，前端弹邮箱码二次验证
  // - info（IP 变梯子 / 无基准）→ 不拦，继续登录
  // - safe → 继续
  // 仅密码登录做（邮箱码登录已验证邮箱所有权，无需二次验证）
  log.info('[directLogin] 环境检测入口: type=%s, userId=%s', type, user.id);
  if (type !== 'email' && user.id) {
    try {
      const deviceId = await getDeviceIdAndWrapResponse(request, reply);
      const userAgent = request.headers['user-agent'] || '';
      const envCheck = await detectLoginEnvironmentAnomaly({
        userId: user.id,
        uid: user.uid,
        deviceId,
        userAgent,
        ip: request.ip
      });
      log.info('[directLogin] 环境检测结果: %s, reason=%s', envCheck.status, envCheck.reason);

      if (envCheck.status === 'warn') {
        // 签发临时二次验证令牌存 Redis（5 分钟），前端带它调 /login/verify-email
        const verifyToken = uuidv4();
        const verifyStore = getStore('login_email_verify');
        await verifyStore.set(
          verifyToken,
          {
            userId: user.id,
            uid: user.uid,
            email: user.email,
            clientId: client_id,
            scope: scope || '',
            oidcNonce: oidcNonce || null,
            keepLogin: keepLogin === true,
            // 记录本次环境（指纹材料与 createSession 基准一致：不掺 platformHint）
            deviceId,
            userAgent,
            ip: request.ip,
            fingerprint: computeDeviceFingerprint({ deviceId, userAgent, uid: user.uid })
          },
          300
        );

        // 直接发一次邮箱码（二次验证不需图形码，用户已过登录图形码）
        try {
          const emailCodeStore = getStore('email_code');
          await emailDao.sendCode(user.email, verifyToken, emailCodeStore, {
            ip: request.ip,
            ua: request.headers['user-agent'] || ''
          });
          log.info('[directLogin] 二次验证邮箱码已发送:', user.email);
        } catch (sendErr) {
          log.error('[directLogin] 二次验证邮箱码发送失败:', sendErr.message);
          // 发码失败不阻断，前端可点重发
        }

        return reply.send({
          code: 200,
          message: '检测到登录环境变更，需邮箱二次验证',
          data: {
            action: 'needs_email_verify',
            verifyToken,
            email: maskEmail(user.email),
            reason: envCheck.reason
          }
        });
      }
    } catch (err) {
      log.error('[directLogin] 环境检测异常:', err);
      // 检测异常不阻断登录，继续走签发流程（降级放行）
    }
  }

  // 3. 检查客户端与授权状态
  // client_id 必传：所有 app（一方/三方）都在 oauth_clients 表注册，有真实 client_id
  if (!client_id) {
    return reply.code(400).send({
      code: 400,
      message: 'client_id 不能为空',
      data: null
    });
  }
  const client = await ClientDao.findById(client_id);
  if (!client) {
    return reply.code(400).send({
      code: 400,
      message: '无效的客户端 ID',
      data: null
    });
  }

  // 3.5 注销申请拦截：用户若提交了注销申请（scope=all 拦截所有 app，scope=app 仅拦截该 app），
  //     不直接登录，返回 deactivation_pending 状态，前端弹"是否撤销"。
  //     用户确认撤销 → 带 confirmRevoke: true 重新提交登录 → 此处先撤销再继续登录流程。
  //     不撤销则前端不重发，登录被拒。撤销也可走 POST /user/v1/deactivation/revoke（已登录态）。
  const pendingDeactivation = await deactivationService.checkLoginBlocked(user.id, client.client_id);
  if (pendingDeactivation) {
    // 用户在登录弹窗点了"撤销"：直接撤销该申请，继续走登录流程
    if (request.body?.confirmRevoke) {
      await deactivationService.forceRevokeForLogin(pendingDeactivation.id, user.id);
      // 撤销后继续向下签发令牌（不 return）
    } else {
      return reply.code(403).send({
        code: 403,
        message:
          pendingDeactivation.scope === 'all'
            ? '您已提交全部数据注销申请，是否撤销？'
            : `您已提交应用 ${client.client_id} 的注销申请，是否撤销？`,
        data: {
          action: 'deactivation_pending',
          deactivationId: pendingDeactivation.id,
          scope: pendingDeactivation.scope,
          app_id: pendingDeactivation.app_id,
          scheduled_at: pendingDeactivation.scheduled_at
        }
      });
    }
  }

  const finalScopes = (scope || client.scope || DEFAULT_SCOPE).split(' ');
  const scopeString = finalScopes.join(' ');

  // scope 边界校验：请求 scope 必须 ⊆ client 注册 scope，防越权请求
  const scopeCheck = checkScopeSubset(scopeString, client.scope);
  if (!scopeCheck.valid) {
    return reply.code(400).send({
      code: 400,
      message: `invalid_scope: 请求了未授权的 scope: ${scopeCheck.exceeded.join(' ')}`,
      data: null
    });
  }

  // scope 详情（带描述，供前端授权页渲染"人话"而非裸字符串）
  const scopeDetails = resolveScopeDetails(scopeString, client.scope_metadata || {});

  // 4. 检查用户是否已授权该应用
  // 首次登录（无 Approval）：
  //   - 一方应用 skip_consent=true → 自动写 Approval + 默认权限，静默签发令牌
  //   - 其他应用 → 返回 consent 确认页，用户同意后写 Approval + 默认权限再签发
  // 已授权（有 Approval）→ 静默签发
  const approval = await ApprovalDao.getEffectiveApproval(user.uid, client.client_id);
  if (!approval) {
    // 一方应用配置了 skip_consent=true：自动写 Approval + 默认权限，静默签发令牌，不弹 consent 页。
    // 三方应用保持 false，走 consent 确认页（OAuth 2.1 安全要求）。
    // 自动授权失败时降级走 consent，不阻断登录。
    if (client.skip_consent) {
      try {
        await ApprovalDao.saveApproval({
          uid: user.uid,
          appId: client.client_id,
          scopes: finalScopes
        });
        log.info('[directLogin] skip_consent 自动授权完成', {
          uid: user.uid,
          clientId: client.client_id
        });
        // 落到下方第 5 步签发令牌（不 return consent）
      } catch (err) {
        log.error('[directLogin] 自动授权失败，降级走 consent:', err);
      }
    } else {
      const consentKey = uuidv4();
      const consentStore = getStore('consent_session');
      const writeFp = clientFingerprint(request);
      // 绑定客户端指纹：confirmDirectConsent 时校验同一客户端，防 consentKey 泄露被冒用
      await consentStore.set(
        consentKey,
        {
          // 🔴 键名 uid（= 用户 UUID）——UserDao.findById 现按 uid 查；
          // 本仓 userId 既定语义 = 数字主键，别再用 userId 装 uid
          uid: user.uid,
          clientId: client.client_id,
          scopes: finalScopes,
          scopeStr: scopeString,
          oidcNonce,
          fingerprint: writeFp
        },
        300
      );
      log.info('[directLogin] 写入 consentKey', {
        consentKey,
        uid: user.uid,
        clientId: client.client_id,
        fingerprint: writeFp,
        ip: request?.ip,
        ua: request?.headers?.['user-agent'] || '',
        deviceFp: request?.headers?.['x-device-fp'] || 'none',
        envDeviceFp: verifyConfig.device.enabled
      });

      return reply.send({
        code: 200,
        message: '需要授权确认',
        data: {
          action: 'consent',
          consentKey,
          client_id: client.client_id,
          client_name: client.client_name,
          scope: scopeString,
          scopeDetails,
          // 与签发成功时的 user 同源：`id` 必须下发 —— 前端 `loginUserSchema`
          // 以它为用户标识（缺了会让 consent 响应被判成"格式异常"，
          // 授权确认面板根本弹不出来）。avatar 一并给，展示层不必二次请求。
          user: {
            id: user.id,
            username: user.username,
            name: user.name || user.username,
            email: user.email,
            avatar: user.avatar || null
          }
        }
      });
    }
  }

  // 5. 签发令牌
  try {
    const result = await issueDirectTokens(user, client, scopeString, oidcNonce, request, reply, fastify, {
      rememberMe: keepLogin === true
    });

    // 审计日志：登录成功
    await logLogin({
      userId: user.id,
      ip: request.ip,
      userAgent: request.headers['user-agent'] || '',
      appId: client.client_id,
      success: true
    });

    return buildTokenResponse(result);
  } catch (err) {
    // 审计日志：登录失败
    await logLogin({
      userId: user.id,
      ip: request.ip,
      userAgent: request.headers['user-agent'] || '',
      appId: client.client_id,
      success: false,
      reason: err.message
    });

    if (err.message === 'invalid_client') {
      return reply.code(401).send({
        code: 401,
        message: '客户端认证失败',
        data: null
      });
    }
    throw err;
  }
}

/**
 * 快捷登录确认授权（consentKey 换令牌）
 */
async function confirmDirectConsent(request, reply, fastify) {
  const { consentKey } = request.body;
  if (!consentKey) {
    return reply.code(400).send({
      code: 400,
      message: 'consentKey 不能为空',
      data: null
    });
  }

  const consentStore = getStore('consent_session');
  const session = await consentStore.get(consentKey);
  if (!session) {
    log.warn('[confirmConsent] consentKey 不存在', {
      consentKey,
      storeKeys: typeof consentStore.keys === 'function' ? 'has-keys-fn' : 'no-keys-fn'
    });
    return reply.code(400).send({
      code: 400,
      message: '授权会话已过期，请重新登录',
      data: null
    });
  }

  // 客户端指纹一致性校验：发起授权确认的客户端必须与换令牌的客户端一致
  // 防 consentKey 泄露后被另一客户端冒用绕过二次确认
  const currentFp = clientFingerprint(request);
  if (session.fingerprint && session.fingerprint !== currentFp) {
    log.warn('[confirmConsent] 指纹不符', {
      stored: session.fingerprint,
      current: currentFp,
      ip: request?.ip,
      ua: request?.headers?.['user-agent'] || '',
      deviceFp: request?.headers?.['x-device-fp'] || 'none',
      envDeviceFp: verifyConfig.device.enabled
    });
    // 指纹不符：疑似冒用，静默拒绝（不暴露具体原因）
    await consentStore.delete(consentKey);
    return reply.code(400).send({
      code: 400,
      message: '授权会话已过期，请重新登录',
      data: null
    });
  }

  const user = await UserDao.findById(session.uid);
  if (!user) {
    return reply.code(404).send({
      code: 404,
      message: '用户不存在',
      data: null
    });
  }

  // 查真实 client 传入（issueDirectTokens 期望 client 对象，传 clientId 字符串会导致
  // client.client_id 为 undefined，saveApproval 报 "app_id has invalid undefined value"）
  const client = await ClientDao.findById(session.clientId);
  if (!client) {
    return reply.code(400).send({
      code: 400,
      message: '客户端不存在',
      data: null
    });
  }

  await ApprovalDao.saveApproval({
    uid: user.uid,
    appId: client.client_id,
    scopes: session.scopes
  });

  await consentStore.delete(consentKey);

  try {
    request.body.client_id = client.client_id;
    const result = await issueDirectTokens(user, client, session.scopeStr, session.oidcNonce, request, reply, fastify);
    return buildTokenResponse(result, '授权确认成功');
  } catch (err) {
    if (err.message === 'invalid_client') {
      return reply.code(401).send({
        code: 401,
        message: '客户端认证失败',
        data: null
      });
    }
    throw err;
  }
}

/**
 * 邮箱二次验证登录（环境异常后二次确认）
 *
 * 流程：directLogin 环境异常 → 返回 verifyToken（Redis 存用户信息+本次环境）
 * → 前端发邮箱码 → 用户输码 + verifyToken → 本接口校验邮箱码 → 签发令牌
 * 验证通过后用本次环境作为新基准（createSession 会写 session_tokens）
 *
 * @param {object} request
 * @param {object} reply
 * @param {object} fastify
 */
async function verifyEmailLogin(request, reply, fastify) {
  const { verifyToken, code } = request.body;

  if (!verifyToken || !code) {
    return reply.code(400).send({ code: 400, message: 'verifyToken 和验证码不能为空', data: null });
  }

  const verifyStore = getStore('login_email_verify');
  const data = await verifyStore.get(verifyToken);
  if (!data) {
    return reply.code(400).send({ code: 400, message: '验证令牌已过期，请重新登录', data: null });
  }

  // 校验邮箱码（绑客户端指纹一致性，复用 verifyEmailCode）
  const emailVerify = await verifyEmailCode(data.email, code, request);
  if (!emailVerify.success) {
    return reply.code(400).send({ code: 400, message: emailVerify.error, data: null });
  }

  // 验证通过，删除临时令牌（一次性）
  await verifyStore.delete(verifyToken);

  // 查回用户
  const user = await UserDao.findByEmail(data.email);
  if (!user) {
    return reply.code(404).send({ code: 404, message: '用户不存在', data: null });
  }

  // 注销中拦截复用（二次验证也可能在注销期，保持一致）
  const blocked = await deactivationService.checkLoginBlocked(user.id, data.clientId);
  if (blocked) {
    return reply.code(403).send({
      code: 403,
      message: '账号正在注销中，请先撤销注销申请',
      data: { action: 'deactivation_pending', ...blocked }
    });
  }

  // 签发令牌（环境已验证通过，createSession 会用本次 device/fingerprint 写新基准）
  // 查真实 client 传入（所有 app 都在 oauth_clients 表注册）
  const resolvedClient = await ClientDao.findById(data.clientId);
  if (!resolvedClient) {
    return reply.code(400).send({ code: 400, message: '客户端不存在', data: null });
  }
  const result = await issueDirectTokens(user, resolvedClient, data.scope, data.oidcNonce, request, reply, fastify, {
    rememberMe: data.keepLogin === true
  });

  return reply.send({ code: 200, message: '登录成功', data: result });
}

export { directLogin, confirmDirectConsent, verifyEmailLogin };

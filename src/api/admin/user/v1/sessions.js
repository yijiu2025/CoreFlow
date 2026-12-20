/**
 * 用户会话管理接口（管理端）
 *
 * 落 /admin/user/v1/sessions/*。鉴权走 **PBAC 权限码**（与用户管理的其它操作同一套）：
 *   · 查看设备会话 → `admin:user:read`（与列表 / 详情同权）
 *   · 踢设备下线   → `admin:user:update`（与编辑 / 冻结同权）
 *
 * 🔴 这两条原来用 `allowRoles` 角色白名单，等于与控制台的菜单/按钮授权完全脱钩：
 *    把「用户管理」页面和「高危操作」按钮取消之后，持有那几个角色的人照样能看设备指纹、
 *    照样能把人踢下线。而且白名单写死了角色名 —— 新建的管理员角色永远用不了，
 *    已有的角色也永远撤不掉。改成权限码后，它才和"取消勾选 = 按钮消失 + 接口 403"一致。
 *
 * GET  /admin/user/v1/sessions/list          — 某用户的所有设备会话（供"设备管理"页展示）
 * POST /admin/user/v1/sessions/kick-by-device — 按 device_id 精准踢单设备会话
 *
 * 设计：踢出走 session.kickDeviceEverywhere —— Redis 会话 + DB 令牌 + 孤儿 refresh token
 * 三步一起做。**不能只删 Redis**：设备的「活跃/已下线」徽标读的是 `session_tokens.revoked`，
 * 会话自然过期后 DB 行仍是 revoked=0，只删 Redis 会让那一行永远停在"活跃"，
 * 而点下线时又因为找不到会话返回 0 条（用户看到的就是"提示没有活跃会话，但没下线"）。
 *
 * @author yijiu2025
 * @since 2026-09-03
 */
import { registerGroupMetadata, registerSecureRoute } from '../../../guard.js';
import { ADMIN_PERMISSIONS } from '../../../../app/admin/permission/index.js';
import { getModel } from '../../../../framework/persistence/db/index.js';
import {
  kickDeviceEverywhere,
  logAuditEvent,
  // 会话表的读侧在 framework 的 session-repo 里（与自助接口同一份实现）
  currentTokenHash,
  listDeviceRows,
  // 「已过期」用精确存活集合判，而不是按 30 天 TTL 猜（见 session-liveness 头注）
  listLiveSessions,
  mergeLiveSessionRows,
  mergeSameDeviceRows,
  resolveStale
} from '../../../../framework/security/auth/index.js';

async function registerSessionsRoutes(fastify) {
  registerGroupMetadata({
    name: 'userSessionsAdmin',
    alias: '用户会话管理',
    description: '查看用户设备会话与远程踢单设备（admin）',
    prefix: '/user/v1',
    enabled: true,
    requireLogin: true
  });

  /**
   * GET /admin/user/v1/sessions/list
   * 某用户的所有设备会话列表
   * query: { userId, appId?, revoked? }
   *
   * 返回每个设备的：device_id、device_fingerprint、app_id、ip、user_agent、last_active、revoked。
   * 同 user_id+device_id 设备幂等（session_tokens upsert），故列表是去重后的设备视图。
   */
  registerSecureRoute(fastify, {
    name: 'listUserSessions',
    alias: '用户设备会话列表',
    method: 'GET',
    url: '/sessions/list',
    requireLogin: true,
    // 看设备 = 看用户数据的一部分，与列表/详情同权
    requirePermission: ADMIN_PERMISSIONS.USER.READ,
    handler: async (request, reply) => {
      const { userId, appId, revoked } = request.query;
      if (!userId) {
        return reply.result.fail('userId 不能为空');
      }
      // user_id 是数字列：uid/UUID 会被 Number() 转成 NaN，静默查空
      const numericUserId = Number(userId);
      if (!Number.isInteger(numericUserId) || numericUserId <= 0) {
        return reply.result.fail('userId 必须是数字主键（正整数），不接受 uid/UUID');
      }

      /*
       * 当前请求的会话：管理员查看**自己**的设备时，要能认出"这台就是我现在用的"，
       * 否则在列表里分不清哪一行是自己，一点就把自己踢下线。
       * token 只用于比对，不回传（下面 `{ token, ...rest }` 把它摘掉）。
       */
      const currentHash = currentTokenHash(request.state.user?.sessionId);

      /*
       * 默认只列「此刻还登着的设备」。
       *
       * 这一页回答的是"这个账号**现在**在哪些设备上"，不是"登录过几次"。
       * `session_tokens` 一行 = 一次登录（登出/被踢只置 revoked、不删行），
       * 全铺开会让同一台电脑显示成十几条"已下线"。历史登录属于「登录日志」，
       * 要看历史必须**显式**传 `revoked`（运维排查用），不传就是"只活在当下的"。
       */
      const includeHistory = revoked !== undefined;
      const wantRevoked = revoked === 'true' || revoked === true;

      const rows = await listDeviceRows({
        userId: numericUserId,
        appId: appId || undefined,
        revoked: includeHistory ? wantRevoked : false
      });

      /*
       * 精确存活集合：Redis 里还存在的会话才有对应的 token 哈希。
       * 不取它就只能按"最后活跃 + 30 天 TTL"推断 —— 短会话过期后要挂一个月才显示「已过期」，
       * 期间「下线」按钮点下去只会得到 `kicked = 0`。
       *
       * 同时把「Redis 里活着但 DB 行缺失」的会话补成合成行：历史脏数据或清理后
       * session_tokens 可能没有对应当前会话的记录，只读 DB 会显示「设备（0）」，
       * 而账号其实仍在线；补行后至少能在设备页看到并踢掉它（按 device_id 踢走 Redis 会话）。
       */
      const liveSessions = await listLiveSessions(numericUserId);
      const liveTokens = liveSessions ? new Set(liveSessions.map(item => item.token)) : null;
      const mergedRows = mergeLiveSessionRows(rows, numericUserId, liveSessions);

      /*
       * 同一 (app_id, device_id) 的历史重复行先合并成一条再投影，否则「设备管理」里
       * 同一台设备会出现两条一模一样的记录（console → admin 的存量迁移所致）。
       * 代表行的选取与 stale 口径都在 framework 的 session-view 里，与自助端共用。
       */
      const merged = mergeSameDeviceRows(mergedRows, {
        isCurrent: row => Boolean(currentHash) && row.token === currentHash
      });

      const list = merged.map(row => {
        /*
         * stale 必须在摘掉 token **之前**算：存活判定的输入就是 `token`（sha256(sid)），
         * 先解构再算会永远拿到 undefined ⇒ 所有行都被判成"已过期"。
         */
        const stale = resolveStale(row, liveTokens);
        // token 是会话凭证的哈希，不能出接口：只拿它算出 is_current / stale 后丢掉
        // device_id_original 只是 mergeSameDeviceRows 的合并键兜底（去重迁移会把已撤销
        // 重复行的 device_id 置 NULL、原值留在这一列），不是这一屏要展示的东西，一并摘掉
        const { token, device_id_original, ...plain } = row;
        return {
          ...plain,
          is_current: Boolean(currentHash) && token === currentHash,
          stale
        };
      });

      /*
       * 默认口径再滤一道 `stale`：`revoked = false` 里仍会有"记录还在、Redis 会话早没了"
       * 的残留行（短会话过期不会写 revoked）。它们既不能踢、也不代表任何真实设备，
       * 留着只会让标题的数字对不上"现在有几台设备在登录"。
       */
      return reply.result.success('获取成功', includeHistory ? list : list.filter(item => !item.stale));
    }
  });

  /**
   * POST /admin/user/v1/sessions/kick-by-device
   * 按 device_id 精准踢单设备会话（远程踢下线）
   * body: { userId, appId, deviceId }
   *
   * 只踢 user_id+app_id+device_id 指定的那台设备的活跃 Redis session，
   * 不影响该用户其他设备。返回实际踢出的会话数（0=该设备当前无活跃 session）。
   */
  registerSecureRoute(fastify, {
    name: 'kickSessionByDevice',
    alias: '踢单设备',
    method: 'POST',
    url: '/sessions/kick-by-device',
    requireLogin: true,
    // 踢设备 = 动别人账号，与编辑/冻结同权（同一个 update 码）
    requirePermission: ADMIN_PERMISSIONS.USER.UPDATE,
    handler: async (request, reply) => {
      const { userId, appId, deviceId } = request.body || {};

      if (!userId || !appId || !deviceId) {
        return reply.result.fail('userId / appId / deviceId 不能为空');
      }
      const numericUserId = Number(userId);
      if (!Number.isInteger(numericUserId) || numericUserId <= 0) {
        return reply.result.fail('userId 必须是数字主键（正整数），不接受 uid/UUID');
      }

      const result = await kickDeviceEverywhere(numericUserId, appId, deviceId);

      /*
       * 文案必须区分三种情况，否则用户会以为"操作没生效"：
       *   - 真踢掉了会话 → 已下线
       *   - 会话已过期、但清掉了历史令牌 → 也是"已下线"，只是说明原因
       *   - 本来就没有任何痕迹 → 如实说没有可下线的会话
       */
      const message =
        result.kicked > 0
          ? `已下线该设备（${result.kicked} 个会话）`
          : result.revoked > 0
            ? `该设备已无活跃会话，已撤销 ${result.revoked} 条历史令牌`
            : '该设备没有需要下线的会话';

      /*
       * 审计：踢设备是"动了别人账号"的动作，必须留痕。
       *
       * `userId` 记**操作者**（与部门/角色等事件一致：列表"账号"列显示的是谁干的），
       * 被踢的人与应用、设备码放 details —— 摘要据此写成
       * 「将「张三」的设备 WEB-… 下线（应用 console）」。原先这里一条都不记，
       * 事后只能看到"某人某时登录过"，查不出是谁把他踢下去的。
       */
      const target = await getModel('User').findByPk(numericUserId, { attributes: ['id', 'username'] });
      await logAuditEvent({
        type: 'SESSION_KICK_DEVICE',
        userId: request.state.user?.userId ? Number(request.state.user.userId) : null,
        ip: request.ip,
        userAgent: request.headers['user-agent'] || '',
        appId: 'admin',
        details: {
          targetUserId: numericUserId,
          targetUsername: target?.username || '',
          targetAppId: appId,
          deviceId,
          kicked: result.kicked,
          revoked: result.revoked,
          self: Number(request.state.user?.userId) === numericUserId
        }
      });

      return reply.result.success(message, result);
    }
  });
}

export default registerSessionsRoutes;

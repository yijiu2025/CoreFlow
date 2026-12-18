/**
 * 藏宝阁 · 当前账号
 *
 * `GET /api/vault/v1/me` —— 顶栏「这是谁的库」的唯一来源。
 *
 * 🔴 必须由藏宝阁**自己**回答，不能借用 `/api/admin/v1/session/me`。
 *    本应用登录后拿到的是 `sid_vault`（见 `src/app/vault/config.js` 的
 *    `oauth_client`），而后台那条只认 `sid_admin`：只登录过藏宝阁、没登录过
 *    后台的用户在它上面恒 401 —— 旧实现让前端静默回落成「我的库」，看起来
 *    "能用"，代价是顶栏永远不知道自己在谁的库里。
 *
 * 🔴 本端点只答「这是谁」：**纯账号字段**（uid / username / email / avatar / displayName / appId）。
 *    不下发数据库自增主键 `id`（内部寻址用，前端一律用 `uid`），也不下发任何角色
 *    或会员等级（appRoles / memberLevel 已移除）——那些是权限族信息，不属于账号身份。
 *    `displayName` 是藏宝阁应用内昵称（`vault_user_profiles.display_name`），与登录名
 *    `username` 不是一回事；没设过则空串，由前端回落 username。
 *    「能做什么」由独立的 `GET /api/vault/v1/permissions` 下发扁平 roles/permissions，
 *    前端按码自行匹配（vault/src/utils/permission.ts）。三者分工，探活只需本端点。
 *
 * 🔴 本端点不下发任何权限信息（角色码、权限码、能力布尔、会员等级都不发）：
 *    权限判定与安全边界一律在 service 层（access.service.js#canWrite）用会话码复核。
 *
 * [!] 设备列表**不在这里自举**：登录设备数据由框架 `session_tokens` 统一记录，
 *    前端走 `/api/vault/v1/devices`（按 app_id='vault' 过滤）读取。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import { createLogger } from '../../../framework/support/log/index.js';
import { getModel } from '../../../framework/persistence/db/index.js';
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';

const log = createLogger('api.vault');

/**
 * 读当前头像 —— **优先 vault 自己的覆盖值**，回落共享账号头像
 *
 * 🔴 藏宝阁有自己的应用内档案（`vault_user_profiles.avatar_override`），
 *    用户在设置里换的头像写在这里，**不碰共享 User.avatar**（那是「人」的头像，
 *    影响同一账号下的其它应用）。所以这里先读 vault 覆盖值：有就返回 vault 自己的
 *    下发接口 `/api/vault/v1/avatar`（带 cookie 鉴权读私有文件）；没有才回落共享
 *    User.avatar，兼容还没有设置过 vault 头像的老用户。
 *
 * 🔴 会话载荷里的 `avatar` 是登录那一刻的快照，绝不作为首选 —— 否则换完头像顶栏
 *    还是旧图，看起来像"改了没生效"。只在两次读库都失败时才用它兜底。
 *
 * @param {object} user 会话里的用户（`request.state.user`）
 * @returns {Promise<string>} 头像地址（空串 ⇒ 前端画首字圆牌）
 */
async function loadAvatar(user) {
  const fallback = user?.avatar || '';
  const userId = Number(user?.userId) || 0;
  if (!userId) return fallback;

  // 1) vault 自己的头像覆盖值（应用内档案）
  try {
    const profile = await getModel('VaultUserProfile').findOne({
      where: { userId },
      attributes: ['avatarOverride'],
      raw: true
    });
    if (profile?.avatarOverride) return '/api/vault/v1/avatar';
  } catch (err) {
    log.warn('读取 vault 头像覆盖值失败，继续回落共享头像', { error: err?.message });
  }

  // 2) 共享账号头像（老用户兜底）
  try {
    const row = await getModel('User').findOne({
      where: { id: userId },
      attributes: ['avatar'],
      raw: true
    });
    return row?.avatar || fallback;
  } catch (err) {
    log.warn('读取共享头像失败，回落会话快照', { error: err?.message });
    return fallback;
  }
}

async function registerMeRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultMe',
    alias: '藏宝阁账号',
    description: '当前会话的账号信息（顶栏展示用；权限见 /permissions）',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultGetMe',
    alias: '获取当前账号',
    method: 'GET',
    url: '/me',
    requireLogin: true,
    handler: async (request, reply) => {
      /*
       * `request.state.user` 由 auth 插件按会话写入（`plugin.js`）：
       * 只对外暴露 `uid`（UUID）——数据库的数字主键 `userId` 是内部寻址键，
       * 不下发前端（防止后端主键结构外泄，前端也用不到它）。
       */
      const user = request.state?.user || {};
      const userId = Number(user.userId) || 0;
      let displayName = '';
      if (userId) {
        try {
          const profile = await getModel('VaultUserProfile').findOne({
            where: { userId },
            attributes: ['displayName'],
            raw: true
          });
          displayName = profile?.displayName || '';
        } catch (err) {
          log.warn('读取应用内昵称失败，回落登录名', { error: err?.message });
        }
      }
      return reply.result.success('获取成功', {
        uid: user.uid || null,
        username: user.username || '',
        email: user.email || '',
        avatar: await loadAvatar(user),
        /** 应用内昵称（vault_user_profiles.display_name）；空串 = 用户没设过 */
        displayName,
        /** 本会话归属的应用（正常应为 `vault`；调试时能一眼看出拿错了 cookie） */
        appId: user.appId || null
      });
    }
  });
}

export default registerMeRoutes;

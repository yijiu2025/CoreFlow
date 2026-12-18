/**
 * 藏宝阁 · 当前会话权限快照
 *
 * `GET /api/vault/v1/permissions` —— 前端权限判定的**唯一数据来源**。
 *
 * 契约与 admin `/session/me` 的权限部分对齐（扁平码表，不是 PBAC 对象、不是能力布尔）：
 * ```json
 * { "roles": ["superadmin", "vault_admin", "vault_member"],
 *   "permissions": ["vault:item:write", "vault:template:write"] }
 * ```
 *
 * 🔴 只下发**原始码表**，不在服务端算成 `canXxx` 布尔：判据口径交给前端
 *    `vault/src/utils/permission.ts#matchPermission`（通配 `*`/`xxx:*` 与后端
 *    `access.service.js#hasCode` 同语义），一处规则前后端共用，避免能力布尔那套
 *    「后端算一遍、前端读一遍」的两层分叉。
 *
 * 🔴 下发 ≠ 授权：这只是**显隐素材**，真正的写入判定始终在 service 层
 *    （`access.service.js#canWrite` / 路由 `requirePermission`）用同一份会话码复核。
 *    硬闯接口、伪造前端码都写不进数据。
 *
 * 🔴 与 `/me` 分工：`/me` 只答"这是谁"（账号/头像/会员等级），本端点只答
 *    "能做什么"。登录探活只需 `/me`；权限快照单独拉取，两者互不阻塞。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { permissionSnapshot, membershipExpiresAt } from '../../../app/vault/services/access.service.js';
import { entitlementSnapshot } from '../../../app/vault/services/entitlements.service.js';

async function registerPermissionsRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultPermissions',
    alias: '藏宝阁权限快照',
    description: '当前会话的角色与权限码（扁平数组，供前端显隐与路由闸门）',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultGetPermissions',
    alias: '获取当前权限快照',
    method: 'GET',
    url: '/permissions',
    requireLogin: true,
    handler: async (request, reply) => {
      const user = request.state?.user || {};
      const entitlement = entitlementSnapshot(user);
      // 会员到期时间来自 IAM user_role.expire_at（框架已支持到期自动失效），这里只读透出
      entitlement.memberExpiresAt = await membershipExpiresAt(user);
      return reply.result.success('获取成功', {
        ...permissionSnapshot(user),
        /** 会员权益快照（档位/配额/等级/到期），由角色推导，配置驱动 */
        entitlement
      });
    }
  });
}

export default registerPermissionsRoutes;

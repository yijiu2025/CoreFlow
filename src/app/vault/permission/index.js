/**
 * 藏宝阁 · 权限定义入口
 *
 * 按 notice 范式（`src/app/notice/permission/index.js`）声明权限码：loader 自动
 * `existsSync` + import，`createPermissionRegistry` 在 import 期把元数据压入
 * `actionMetaRegistry`，管理端 `GET /admin/iam/v1/actions/dictionary` 直接可取。
 *
 * 分组原则：按**资源类型**分组，不按会员等级（等级只决定谁持有哪枚码，见 roles.js）。
 *
 * 🔴 权限码的挂载口径（§11 服务商运营库）—— 与实际路由实现一致：
 *    · **管理面写操作**（模板/积木/集合/配置）在路由挂 `requirePermission` 拦截，
 *      service 再复核；
 *    · **数据面写操作**（条目/文件新建、修改、上传）路由**不挂码**，由
 *      `access.service.js#canWrite` 在 service 层按 `vault:item:write` + creator_id 复核本人；
 *    · **数据面删操作**（条目/文件删除）路由**不挂码**，由
 *      `access.service.js#canDelete` 在 service 层按 `vault:item:delete` + creator_id 复核本人
 *      （管理员放行；写与删分码）。这样 AI / 个人 API Token 通道也能走创作者写入（挂码会 403）；
 *    · **读操作**不挂码：按 `visibility` + IAM 会员角色分层（canRead），
 *      所有登录用户都能进，AI 与个人 API Token 的读取通道不受影响。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { createPermissionRegistry } from '../../../framework/security/pbac/index.js';

const VAULT_PERMISSIONS = createPermissionRegistry('vault', '藏宝阁', {
  ITEM: {
    READ: { code: 'vault:item:read', label: '查看条目', type: 'read' },
    WRITE: { code: 'vault:item:write', label: '管理条目', type: 'write' },
    DELETE: { code: 'vault:item:delete', label: '删除条目', type: 'write' },
    REVIEW: { code: 'vault:item:review', label: '审核条目（通过公开 / 驳回）', type: 'write' }
  },
  TEMPLATE: {
    READ: { code: 'vault:template:read', label: '查看模板与积木定义', type: 'read' },
    WRITE: { code: 'vault:template:write', label: '管理模板与积木定义', type: 'write' }
  },
  COLLECTION: {
    WRITE: { code: 'vault:collection:write', label: '管理集合目录', type: 'write' }
  },
  ADMIN: {
    CONFIG: { code: 'vault:admin:config', label: '管理藏宝阁配置', type: 'write' }
  }
});

export { VAULT_PERMISSIONS };
export default VAULT_PERMISSIONS;

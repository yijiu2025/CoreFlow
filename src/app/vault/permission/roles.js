/**
 * 藏宝阁 · 会员等级（本应用自己的角色）
 *
 * 🔴 **会员等级是藏宝阁自己的概念，不是平台全局角色。**
 *    别去 `roles.app_id = 'GLOBAL'` 里找 `*_vip` / `*_creator` 那种东西 ——
 *    那是平台级身份（跨所有应用共享），拿它当某个应用的会员等级等于把
 *    "这个库的会员"错说成"这个平台的会员"，两件事的归属、发放、过期全都不一样。
 *    本文件声明的角色 `app_id` 恒为 `'vault'`，只在本应用内有效。
 *
 * 与 `permission/index.js`（权限码）的分工，别混：
 *   · `permission/index.js` —— **本应用有**（与此前的错误结论相反）。权限码按
 *     notice 范式用 `createPermissionRegistry('vault', ...)` 声明，loader 自动
 *     import、import 期自动注册，`GET /admin/iam/v1/actions/dictionary` 可取。
 *   · `permission/roles.js`（本文件）—— 声明**身份档位**，并按档给 `policy.Statement`
 *     挂上对应权限码。三档身份也用于 `/api/vault/v1/me` 回答"这个人在这个库里
 *     是什么等级"，给顶栏和个人信息浮层渲染徽章。
 *
 * 🔴 两层判据互不替代（`docs/architecture.md` §11）：
 *    · 角色 policy 挂的权限码决定"能不能进写操作这个门"；
 *    · 具体"能不能改某条数据"由 `access.service.js#canWrite` 复核
 *      —— 平台管理员放行全部，创作者只能改自己创建的内容（creator_id）。
 *    · 读不靠权限码：按 `visibility` + IAM 会员角色分层（canRead）。
 *
 * 🔴 会员分档（member/vip/admin）与"创作者"是两件事：普通会员/高级会员默认只读；
 *    "创作者"不是第四档角色，而是**额外授予 `vault:item:write` 权限码**的普通/高级会员。
 *    所以下方 member/vip 的 policy 只挂读码，写码由管理员按需单独授权。
 *
 * 🔴 `vault_admin` **必须存在**，哪怕它看起来像"管理角色"而不是"会员等级"：
 *    `permission-loader.js:160-171` 会给 GLOBAL 超管在非 GLOBAL 应用下自动追加
 *    `${appId}_admin` 这个 code（只追加字符串，不保证 DB 里有对应行）。
 *    这里缺了它，超管打开藏宝阁时 `/me` 反查不到角色行 ⇒ 会员等级徽章空着，
 *    而他明明是最高档。三档的 rank 也要保持递增，`memberLevel` 取 rank 最大那个。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */

import { defineRoles } from '../../../framework/security/pbac/index.js';
import { VAULT_PERMISSIONS } from './index.js';

/**
 * 权限策略：按档位授予，空 Statement 只用于尚未分配任何码的占位场景。
 *
 * 🔴 不要写 `Action: ['*']` —— 那会让持有者变成通配放行者。权限码按资源类型逐枚列。
 *    owner 判据（access.service.js）与权限码是两层，各管各的，互不替代。
 */
// §11：普通会员/高级会员默认只读。写码（vault:item:write / delete）不随档位发放，
// 由管理员对"创作者"单独授权；管理员档位才持有全部写码。
const readerPermissions = [VAULT_PERMISSIONS.ITEM.READ, VAULT_PERMISSIONS.TEMPLATE.READ];

const writerPermissions = [VAULT_PERMISSIONS.ITEM.WRITE, VAULT_PERMISSIONS.ITEM.DELETE];

const policyOf = actions => ({ Version: '2026-12-13', Statement: [{ Effect: 'Allow', Action: actions }] });

defineRoles([
  {
    code: 'vault_member',
    app_id: 'vault',
    name: '普通会员',
    rank_level: 10,
    description: '藏宝阁普通会员：默认只读（可读 public 内容）。成为创作者由管理员额外授予写权限码',
    policy: policyOf(readerPermissions)
  },
  {
    code: 'vault_vip',
    app_id: 'vault',
    name: '高级会员',
    rank_level: 50,
    description: '藏宝阁高级会员：可读 public + vip_only 内容；写权限同样需管理员单独授予',
    policy: policyOf(readerPermissions)
  },
  {
    code: 'vault_admin',
    app_id: 'vault',
    name: '藏宝阁管理员',
    rank_level: 80,
    description:
      '藏宝阁最高档身份：全量读写 + 模板/积木/集合/配置管理权。平台超管进入本应用时由 permission-loader 自动追加该 code',
    policy: policyOf([
      ...readerPermissions,
      ...writerPermissions,
      VAULT_PERMISSIONS.ITEM.REVIEW,
      VAULT_PERMISSIONS.TEMPLATE.WRITE,
      VAULT_PERMISSIONS.COLLECTION.WRITE,
      VAULT_PERMISSIONS.ADMIN.CONFIG
    ])
  }
]);

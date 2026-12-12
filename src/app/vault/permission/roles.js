/**
 * 藏宝阁 · 会员等级（本应用自己的角色）
 *
 * 🔴 **会员等级是藏宝阁自己的概念，不是平台全局角色。**
 *    别去 `roles.app_id = 'GLOBAL'` 里找 `*_vip` / `*_creator` 那种东西 ——
 *    那是平台级身份（跨所有应用共享），拿它当某个应用的会员等级等于把
 *    "这个库的会员"错说成"这个平台的会员"，两件事的归属、发放、过期全都不一样。
 *    本文件声明的角色 `app_id` 恒为 `'vault'`，只在本应用内有效。
 *
 * 与 `permission/index.js`（权限码）的区别，别混：
 *   · `permission/index.js` —— **本应用刻意没有**。vault 的判据只有 owner 归属，
 *     而且个人 API Token 的权限命名空间被钉在 `admin`（见 `config.js` 头注），
 *     声明 `vault:*` 权限码会让 AI 的 Token 通道整体 403。
 *   · `permission/roles.js`（本文件）—— 只声明**身份档位**，`policy.Statement` 为空，
 *     不授予任何权限码。它存在的唯一目的是让 `/api/vault/v1/me` 能回答
 *     "这个人在这个库里是什么等级"，给顶栏和个人信息浮层渲染一枚徽章。
 *     loader 对两个文件分别 `existsSync`，只有 roles.js 不会带来任何权限面。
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

/**
 * 空策略：授了角色但没有任何权限码
 *
 * `defineRoles` 只校验 `Statement` 是数组，空数组合法。这是 vault 的**正确形态** ——
 * 会员等级是身份标签，不是权限集合。写成 `Action: ['*']` 才是事故：
 * 那会让任何一个"普通会员"在 PBAC 判定里变成通配放行者。
 */
const NO_PERMISSION = { Version: '2026-12-08', Statement: [] };

defineRoles([
  {
    code: 'vault_member',
    app_id: 'vault',
    name: '普通会员',
    rank_level: 10,
    description: '藏宝阁普通会员：可读写自己的库。会员等级的最低档，新授权用户默认获得',
    policy: NO_PERMISSION
  },
  {
    code: 'vault_vip',
    app_id: 'vault',
    name: '高级会员',
    rank_level: 50,
    description: '藏宝阁高级会员：在普通会员之上，用于区分更高一档的会员身份',
    policy: NO_PERMISSION
  },
  {
    code: 'vault_admin',
    app_id: 'vault',
    name: '藏宝阁管理员',
    rank_level: 80,
    description: '藏宝阁最高档会员身份。平台超管进入本应用时由 permission-loader 自动追加该 code',
    policy: NO_PERMISSION
  }
]);

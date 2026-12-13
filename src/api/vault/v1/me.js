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
 * 只回展示需要的字段：**不下发权限码、也不下发应用域角色策略**。权限判定一律在
 * 后端按「可见性 + 权限码」走（见 §11 服务商运营库模型），多给一份权限快照只会
 * 诱使前端去做它不该做的权限判断。
 *
 * 唯一的例外是 `appRoles` / `memberLevel` —— **本应用自己的角色**（`app_id='vault'`，
 * 见 `src/app/vault/permission/roles.js`），语义是「会员等级」，纯展示用。
 *
 * [!] 设备列表**不在这里自举**：登录设备数据由框架 `session_tokens` 统一记录，
 *    前端走 `/api/vault/v1/devices`（按 app_id='vault' 过滤）读取。
 *
 * 🔴 **会员等级属于藏宝阁，不属于平台。** 不要改成 `app_id='GLOBAL'` 去捞
 *    `*_vip` / `*_creator` 那种全局角色：那是跨所有应用共享的平台身份，
 *    拿它当某个应用的会员等级，等于把"这个库的会员"错说成"这个平台的会员"，
 *    发放口径、有效期、归属全都不一样，而且会让 A 应用的等级在 B 应用里显示出来。
 * 🔴 前端**不得**据此做任何权限判断；它只是顶栏/个人信息里的一枚徽章。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import { Op } from 'sequelize';
import { createLogger } from '../../../framework/support/log/index.js';
import { getModel } from '../../../framework/persistence/db/index.js';
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';

const log = createLogger('api.vault');

/** 会员等级所属应用 —— 恒为本应用，不从请求里取 */
const APP_ID = 'vault';

/**
 * 查当前账号在本应用的角色（会员等级）
 *
 * 失败一律降级成空数组：顶栏连「这是谁的库」都读不出来，比少一枚等级徽章严重得多。
 *
 * `app_id` 钉死 `'vault'` 而不是从 `user.appId` 取：会话里的 `appId` 是登录应用，
 * 理论上等于 vault，但它是运行期数据（换签/调试时可能不同）；等级归属必须是编译期常量，
 * 否则一次异常的会话就能让本应用显示别的应用的等级。
 *
 * @param {unknown} codes 会话里的角色 code 数组（含 GLOBAL 与本应用，这里只挑本应用的）
 * @returns {Promise<Array<{code: string, name: string, rankLevel: number}>>}
 */
async function loadAppRoles(codes) {
  if (!Array.isArray(codes) || codes.length === 0) return [];
  try {
    const rows = await getModel('Role').findAll({
      where: { code: { [Op.in]: codes }, app_id: APP_ID, delete_version: 0 },
      attributes: ['code', 'name', 'rank_level'],
      order: [['rank_level', 'DESC']]
    });
    return rows.map(row => ({
      code: row.code,
      name: row.name,
      rankLevel: Number(row.rank_level) || 0
    }));
  } catch (err) {
    log.warn('读取本应用角色失败，会员等级降级为空', { error: err?.message });
    return [];
  }
}

/**
 * 读当前头像 —— **实时读库**，不用会话里的快照
 *
 * 🔴 会话载荷里的 `avatar` 是**登录那一刻**的快照（`session-store.js` 写进 Redis 的那份）。
 *    用户在「个人中心」换完头像后，旧会话里那一份还是老图 —— 顶栏于是继续显示首字或者
 *    上一个头像，看起来像"改了没生效 / 头像不能设置"。
 *
 * 藏宝阁**没有自己的账号体系**，头像就是平台账号的头像，所以这里每次都现读一次库，
 * 让它真正「跟随系统」。读不到（用户行不存在、DB 抖动）时才回落会话快照：
 * 顶栏宁可用一张旧图，也不能没有头像。
 *
 * @param {object} user 会话里的用户（`request.state.user`）
 * @returns {Promise<string>} 头像地址（空串 ⇒ 前端画首字圆牌）
 */
async function loadAvatar(user) {
  const fallback = user?.avatar || '';
  if (!user?.userId) return fallback;
  try {
    const row = await getModel('User').findOne({
      where: { id: user.userId },
      attributes: ['avatar'],
      raw: true
    });
    return row?.avatar || fallback;
  } catch (err) {
    log.warn('读取头像失败，回落会话快照', { error: err?.message });
    return fallback;
  }
}

async function registerMeRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultMe',
    alias: '藏宝阁账号',
    description: '当前会话的账号信息（顶栏展示用，不含权限）',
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
       * `userId` 是数字主键、`uid` 是 UUID。两个都给，前端只用 `uid`/`username`
       * 展示，保留 `id` 是为了与其它应用 `/session/me` 的字段口径一致
       * （同一个前端组件换个后端也能读）。
       */
      const user = request.state?.user || {};
      const appRoles = await loadAppRoles(user.roles);
      return reply.result.success('获取成功', {
        id: user.userId ?? null,
        uid: user.uid || null,
        username: user.username || '',
        email: user.email || '',
        avatar: await loadAvatar(user),
        /** 本会话归属的应用（正常应为 `vault`；调试时能一眼看出拿错了 cookie） */
        appId: user.appId || null,
        /** 本应用的会员等级档位（`app_id='vault'`，展示用，**不得**据此做权限判断） */
        appRoles,
        /** 会员等级 = 本应用角色里 rankLevel 最高的那个；没有则 null */
        memberLevel: appRoles[0] ?? null,
        /** 是否可管理模板（由服务端基于会话角色计算，前端仅作按钮显隐） */
        canManageTemplates: Array.isArray(user.roles) && user.roles.includes('vault_admin')
      });
    }
  });
}

export default registerMeRoutes;

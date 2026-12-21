/**
 * 藏宝阁（vault）应用配置
 * 供 loader 扫描时读取
 *
 * 形态：**可导入的独立应用包**（`builtin: false`）。源码在仓库常规位置开发，
 * 由 `scripts/vault-pack.mjs` 收成 zip + 签名，走「应用管理 → 导入应用」落地。
 * 导入包强制要求 `builtin: false`，否则会被当成平台内置件、既不能停用也不能卸载。
 *
 * 🔴 权限体系：**建 `permission/index.js`**（按 notice 范式），权限码由 loader 自动
 *    加载并注册，`GET /admin/iam/v1/actions/dictionary` 可直接取全量权限字典。
 *    `permission/roles.js` 声明三档会员身份并按档挂权限码。
 *
 *    判据按 §11 服务商运营库模型，分三层互不替代：
 *      · 读（条目/文件/搜索 = AI 与 Token 主通道）：按 `visibility` + IAM 会员角色
 *        分层（public / vip_only / admin_only），路由**不挂** `vault:*` 码，
 *        所有登录用户可读，AI/Token 通道不受影响。
 *      · 数据面写（条目/文件）：路由不挂码，由 service 的 `canWrite` 按权限码 +
 *        `creator_id` 复核"只能改自己创建的内容"（保证 AI / Token 通道也能写入）。
 *      · 管理面写（模板/积木/集合/配置）：挂对应 `vault:*:write` 码；
 *        Token 取不到 ⇒ 403 是期望行为（管理员操作本就不该走 Token 通道）。
 *
 *    不声明 `access` 闸门：登录即放行；整库归服务商、全局唯一，普通用户只读。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import syncSeeds from './services/seed-sync.js';

/**
 * 启动期同步内置积木种子到数据库（§3 DB 驱动积木定义）
 *
 * 由 `10-apps` loader 在扫描本应用时 `app.register(init)`，在 app.ready() 时执行。
 * 放在这里而不是 framework loader，是为了让"积木入数据库"这件事完全归属 vault 应用自身，
 * 不修改框架启动链。
 *
 * 🔴 不阻断启动：同步失败只记日志，积木功能降级为"列表为空"，可运维介入。
 */
async function initVaultSeed(app) {
  try {
    const stats = await syncSeeds();
    app?.log?.info?.(
      `[VaultSeed] 内置积木种子同步完成 insert=${stats.inserted} update=${stats.updated} ` +
        `skip=${stats.skipped} softDelete=${stats.softDeleted}`
    );
  } catch (err) {
    app?.log?.error?.(`[VaultSeed] 内置积木种子同步失败（积木列表可能为空）: ${err?.message || err}`);
  }
}

const vaultConfig = {
  app_id: 'vault',
  name: '藏宝阁',
  /** 可导入的独立应用包（不是平台内置件） */
  builtin: false,
  description: 'AI 读得懂的个人资源库：闭集品类 + 角色化文件 + 元数据检索，供任意 AI 通过 API 检索与写入',

  /**
   * 前端产物挂载（同源路径前缀部署）
   *
   * 构建产物在 `webapps/vault/`，挂到 `/vault/`。`web-apps.js` 只认这一段：
   *   · `dir` —— index.html 所在子目录（默认取 appId，这里显式写，避免目录名一改就静默 404）；
   *   · `spa: true` —— 深链刷新回退 index.html；
   *   · `injectBase: true` —— 注入 `<base href="/vault/">`，让产物里的 `./assets/…`
   *     在 `/vault/item/xxx` 这类深链下也能正确解析。
   * 注意 `prefix` 与静态根 `/vault/` 同名是刻意为之：前端页面走 SPA，数据面一律
   * `/api/vault/v1/…`，两者不重叠。
   */
  web: {
    enabled: true,
    prefix: '/vault',
    dir: 'vault',
    spa: true,
    injectBase: true,
    /**
     * 应用自带管理控制台（形态 B，规范见 docs/standards/app-console-integration.md）
     *
     * 控制台产物由 vault 前端额外构建到 `webapps/vault/console/`，平台按
     * `web.console.prefix` 挂载为独立前缀；应用管理页自动发现并展示入口，
     * 进入时换签 `sid_vault`，**不往 admin 的 sys_menu / admin 权限域里加任何东西**。
     */
    console: {
      enabled: true,
      mode: 'embed',
      prefix: '/vault-console',
      dir: 'vault/console',
      requireAuth: true,
      label: '藏宝阁管理',
      sections: [{ id: 'review', label: '内容审核', path: '/review' }]
    }
  },

  /**
   * OAuth 2.1 客户端声明 —— 让藏宝阁成为**独立的登录入口**
   *
   * 启动期由 `10-apps` 同步到 `oauth_clients` 表（查不到 create、查到 update，
   * `client_secret` 只在 create 时写）。前端登录页的 iframe 走
   * `/auth/mini-login?appName=vault`；oauth21 把 `appName` 当 `client_id` 解析，
   * 于是登录票据的 `appId` 就是 `vault` ⇒ `POST /api/auth/v1/bind-session` 直接
   * 下发 `sid_vault`，**不需要再拿 `sid_admin` 换签**。
   *
   * 🔴 不复用 `admin` 客户端。`admin` 声明了 `access.anyPermission: ['admin:*']`，
   *    借它登录等于「只有管理员能打开自己的库」；而藏宝阁是每个登录用户各有一份，
   *    准入必须由本应用自己的策略决定（本应用不声明 `access` ⇒ 登录即放行）。
   *    这也是 `cookieScopedByApp` 下唯一正确的姿势：cookie 名由 appId 推导，
   *    appId 错了就永远拿不到本应用要的那张 cookie。
   *
   * 🔴 `skip_consent: false`：**必须**弹授权确认页。
   *
   * 早先写的是 `true`，理由是一方应用只读 `openid profile`、不存在第三方授权关系。
   * 那个理由站不住：藏宝阁要拿的是**邮箱**和**头像**，属于用户身份信息 ——
   * "一方应用"是服务端的视角，不是用户的视角。用户看到的是"我登录了一个库，
   * 它悄悄拿走了我的邮箱"，这正是他提出质疑的点。
   *
   * 代价只有一次：确认过的授权会写进 `oauth_user_approval`，之后
   * `login.service.js` 的 `getEffectiveApproval` 命中就不再弹。所以这不是
   * "每次登录都要点一次"，而是"第一次要你点头"。
   */
  oauth_client: {
    client_id: 'vault',
    client_name: '藏宝阁',
    client_secret: null,
    /** 只用于授权码流程的合法性校验；本应用走直登，不发起 authorize 跳转 */
    redirect_uris: ['http://localhost:5178/', 'http://localhost:3000/vault/'],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    scope: 'openid profile email',
    token_endpoint_auth_method: 'none',
    application_type: 'web',
    skip_consent: false,
    /** scope 描述 —— 授权确认页据此渲染"人话"，不是裸 scope 字符串 */
    scope_metadata: {
      profile: { name: '公开资料', desc: '获取你的用户名、昵称、头像，用于顶栏显示「这是谁的库」' },
      email: { name: '邮箱', desc: '获取你的邮箱，用于账号识别与安全告警' }
    }
  },

  /**
   * 默认角色：用户获得本应用授权时自动授予「普通会员」
   *
   * §11：藏宝阁是服务商统一运营的库，普通用户默认**只读**（policy 只挂读码
   * `vault:item:read` / `vault:template:read`）。成为创作者由管理员额外授予
   * `vault:item:write`，不是默认就给写权。会员等级也用于顶栏徽章展示。
   *
   * 写编码而不是靠 `is_default: true`：单一来源，改档位只改这一行。
   * `src/framework/security/pbac/default-role.js` 会校验两边一致。
   */
  default_role: 'vault_member',

  /**
   * 应用 init 插件：由 10-apps loader 在 app.ready() 阶段执行。
   * 只做内置积木种子同步（DB 驱动积木定义），不注册任何钩子 —— 避免作用域陷阱。
   */
  init: initVaultSeed
};

export default vaultConfig;

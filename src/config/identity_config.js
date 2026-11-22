/**
 * 第三方账号绑定配置 —— **可选的静态覆盖层**
 *
 * ⚠️ 本文件可以整个删掉，服务照常用 core 保底值启动。
 * 这里只写**你想改的键**，未写的键一律走 core 默认值：
 *   默认值 + 各平台端点的取值理由 → src/app/user/config/identity.js（IDENTITY_DEFAULTS）
 *   运行期热改（无需重启）→ data/identity_config.json
 *
 * ════════════════════════════════════════════════════════════════════
 * 🔴 密钥不要写在这里
 * ════════════════════════════════════════════════════════════════════
 * 本文件是**仓库里的源码**，写上 clientSecret 就等于提交进版本库。
 * 密钥写 `data/identity_config.json`（随 app-data 卷持久化、不入库、可热改）。
 *
 * 可用键：
 *   stateTtl      一次性 state 有效期（秒）
 *   httpTimeout   调对方令牌 / 用户信息接口的超时（毫秒）
 *   returnUrl     绑定成功后的回跳地址；留空 = 回调渲染自闭合页面（弹窗流程用）
 *   providers.<provider>.{ clientId, clientSecret, authorizeUrl, tokenUrl,
 *                          userInfoUrl, scope, usePkce, uidField, nameField }
 *
 * 只写 clientId / clientSecret 就能让某个平台变成"可绑定"：
 *   端点、scope、字段映射都已有保底值，不需要重复抄一遍。
 *
 * 示例（**本地调试用，别提交真实密钥**）：
 *   const IDENTITY_CONFIG = {
 *     providers: {
 *       github: { clientId: 'xxx', clientSecret: 'xxx' }
 *     }
 *   };
 */
const IDENTITY_CONFIG = {};

export { IDENTITY_CONFIG };

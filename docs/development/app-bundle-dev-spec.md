# 可导入 App 开发规范（AI 执行版） {#app-bundle-dev-spec}

> **适用对象**：被指派开发 CoreFlow「可通过签名压缩包导入」的 app 的 AI / 开发者。
> **目标产物**：一个 zip 包，能通过平台五关校验、导入落盘、自动迁移成功。
> **本文自包含**：按本文执行即可，不需要先读其他文档。所有模板可直接复制。
> **执行要求**：逐条满足第 1 节硬性约束；交付前逐条走第 11 节自检清单；不允许跳过任何一条。

---

## 0. 先明确你要产出什么 {#deliverable}

一个 zip 包，目录结构**必须**是：

```
<appId>.zip
├── manifest.json                       # 必需，根文件
├── app/<appId>/config.js               # 必需（可再含 permission/ dao/ services/ init.js 等）
├── api/<system>/system.json            # 必需（system = manifest.apiSystems 里的值）
├── api/<system>/v1/*.js                # 路由文件（至少 1 个）
├── models/<appId>/*.js                 # 数据模型（无模型时可为空）
├── migrations/<appId>/*.js             # 数据库迁移（强烈建议至少 1 个）
└── sig.json                            # 必需，最后放入（见第 10 节）
```

导入后平台把四类目录分别落到：

```
src/app/<appId>/     src/api/<system>/     src/models/<appId>/     migrations/<appId>/
```

**关键认知**：导入只是把文件搬到对应目录，代码写法与直接放进 `src/` **完全一致**。

---

## 1. 硬性约束（违反任一即拒包） {#hard-rules}

| # | 约束 | 判据 |
| - | ---- | ---- |
| 1 | 顶层只允许 `app/ api/ models/ migrations/` 与两个根文件 | 其他顶层目录一律拒包 |
| 2 | 只接受 `.js` / `.json` 文件 | 大小写不敏感；其他扩展名拒包 |
| 3 | 路径安全 | 拒绝符号链接、`..` 穿越、反斜杠 `\`、盘符开头、控制字符 |
| 4 | 体积上限 | ≤ 500 文件、≤ 50MB 总量、≤ 10MB 单文件 |
| 5 | `app/`、`models/`、`migrations/` 第一层目录名 = `appId` | 不一致 → `INVALID_BUNDLE` |
| 6 | `api/` 第一层目录名 ∈ `manifest.apiSystems` | 未声明 → `INVALID_BUNDLE` |
| 7 | `manifest.builtin` 必须为 `false` | `true` 或缺省 → 拒包（签名包不允许覆盖内置应用） |
| 8 | 必须含 `manifest.json` 与 `sig.json`，各恰好 1 个 | 缺失或重复 → 拒包 |
| 9 | `version` 必须为正整数或语义化版本串 | 升级时必须严格大于已装版本 |
| 10 | `appId` 正则 `^[A-Za-z0-9][A-Za-z0-9_-]*$` | 系统标识正则 `^[A-Za-z0-9][A-Za-z0-9._-]*$` |

---

## 2. 第一步：定 appId 与版本 {#identity}

`appId` 是应用的**全局唯一标识**，一经发布不可更改。它同时用于：

- `src/app/<appId>/`、`src/models/<appId>/`、`migrations/<appId>/` 目录名
- `manifest.json` 的 `appId` 字段
- `config.js` 的 `app_id` 字段
- `system.json` 的 `app_id` 字段

版本号规则：

- 形式：正整数（`1`）或语义化版本串（`1.2.0`、`1.2.0-beta.1`）。
- 比较：整数 `3` 等价于 `3.0.0`；预发布版排在正式版之前。
- 升级：导入版本必须**严格大于**当前已装版本，否则 `VERSION_NOT_NEWER`。
- 首次导入：任意合法版本均可（平台无已装版本）。

---

## 3. manifest.json（必填） {#manifest}

```json
{
  "appId": "myapp",
  "name": "我的应用",
  "builtin": false,
  "version": 1,
  "apiSystems": ["Myapp"],
  "dependsOn": []
}
```

| 字段 | 类型 | 要求 |
| ---- | ---- | ---- |
| `appId` | string | 正则 `^[A-Za-z0-9][A-Za-z0-9_-]*$`，与三类目录名一致 |
| `name` | string | 1～64 字符 |
| `builtin` | boolean | **必须为 `false`** |
| `version` | number/string | 正整数或语义化版本串 |
| `apiSystems` | string[] | 元素为合法系统标识；`api/` 目录名从这里取 |
| `dependsOn` | string[] | 依赖的其他 appId；不能依赖自身 |

> **易错**：`apiSystems` 是路由域的**系统名**，不是 appId。若 `apiSystems: ["Myapp"]`，
> 则目录必须是 `api/Myapp/`，`system.json` 的 `name` 也必须是 `Myapp`。

---

## 4. `app/<appId>/config.js`（必填） {#config}

```js
/**
 * <应用名> 应用配置
 *
 * @author <作者>
 * @since <日期>
 */
const myappConfig = {
  app_id: 'myapp',
  name: '我的应用',
  builtin: false,
  description: '应用简述',

  /**
   * 授权即送的默认角色（普通档 rank <= 20），与 roles.js 的 is_default: true 配套。
   * 🔴 若本应用声明了 access 准入闸门，这里必须是 null，roles.js 也不要标 is_default，
   *    否则默认角色会直接跨过闸门。
   */
  default_role: 'myapp_user',

  // 可选：Fastify 插件初始化钩子
  init: myappInit,

  // 可选：OAuth 2.1 客户端（对外 API 需要时声明）
  oauth_client: {
    client_id: 'myapp',
    client_name: '我的应用',
    client_secret: null,
    redirect_uris: ['http://localhost:5173/myapp/callback'],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    scope: 'openid profile email',
    token_endpoint_auth_method: 'none',
    application_type: 'web'
  }
};

export default myappConfig;
```

字段说明：

- `app_id`：必须与 `appId`、目录名完全一致。
- `default_role`：有 `access` 闸门时**必须为 `null`**；一个应用最多一个默认角色且 rank ≤ 20。
- `init`：可选，Fastify 插件函数；**不要用 `addHook`**（封装子作用域对业务路由无效），全局钩子走 `rootPlugins`。
- `oauth_client`：仅对外 API 应用需要；`client_secret: null` 表示公共客户端。

---

## 5. permission/（可选，需要权限体系时） {#permission}

`app/<appId>/permission/index.js`：

```js
import { createPermissionRegistry } from '../../../framework/security/pbac/index.js';

const MYAPP_PERMISSIONS = createPermissionRegistry('myapp', '我的应用', {
  ARTICLE: {
    READ: { code: 'myapp:article:read', label: '查看', type: 'read' },
    WRITE: { code: 'myapp:article:write', label: '编辑', type: 'write' },
    DELETE: { code: 'myapp:article:delete', label: '删除', type: 'high_risk' }
  },
  ADMIN: {
    ALL: { code: 'myapp:admin:*', label: '管理员全量通配符', type: 'wildcard' }
  }
});

export { MYAPP_PERMISSIONS };
```

`app/<appId>/permission/roles.js`：

```js
import { defineRoles } from '../../../framework/security/pbac/index.js';
import { MYAPP_PERMISSIONS } from './index.js';

defineRoles([
  {
    code: 'myapp_user',
    app_id: 'myapp',
    name: '普通用户',
    rank_level: 10,
    is_default: true,
    policy: {
      Version: '2026-05-18',
      Statement: [{ Effect: 'Allow', Action: [MYAPP_PERMISSIONS.ARTICLE.READ] }]
    }
  },
  {
    code: 'myapp_admin',
    app_id: 'myapp',
    name: '应用管理员',
    rank_level: 80,
    policy: {
      Version: '2026-05-18',
      Statement: [{ Effect: 'Allow', Action: [MYAPP_PERMISSIONS.ADMIN.ALL] }]
    }
  }
]);
```

> `defineRoles` 在 import 期强校验：`code/app_id/name/rank_level(0~99)/policy.Statement` 全部必填，
> `code` 全局唯一。缺失会直接启动失败（这是故意的，防止静默跑偏）。

---

## 6. `api/<system>/`（路由域） {#api}

`api/<system>/system.json`：

```json
{
  "name": "Myapp",
  "app_id": "myapp",
  "alias": "我的应用",
  "prefix": "/myapp",
  "description": "我的应用接口",
  "enabled": true,
  "requireLogin": true,
  "allowIps": [],
  "allowRoles": []
}
```

`api/<system>/v1/articles.js`：

```js
/**
 * 文章路由
 *
 * @author <作者>
 * @since <日期>
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import articleDao from '../../../app/myapp/dao/article.dao.js';
import articleService from '../../../app/myapp/services/article.service.js';

async function registerMyappRoutes(fastify) {
  registerGroupMetadata({
    name: 'article',
    description: '文章管理',
    prefix: '/v1',
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'getArticles',
    alias: '获取文章列表',
    method: 'GET',
    url: '/articles',
    requireLogin: true,
    handler: async (request, reply) => {
      const articles = await articleDao.findByUser(request.state.user.userId);
      return reply.result.success('获取成功', articles);
    }
  });

  registerSecureRoute(fastify, {
    name: 'createArticle',
    alias: '创建文章',
    method: 'POST',
    url: '/articles',
    requireLogin: true,
    handler: async (request, reply) => {
      const article = await articleService.createArticle(request.state.user.userId, request.body);
      return reply.result.success('创建成功', article);
    }
  });
}

export default registerMyappRoutes;
```

**路由层铁律**：

- 用 `registerSecureRoute()` 注册（自动附加三级安全守卫），不要裸 `fastify.get`。
- 路由层**不直接碰模型**，统一走 DAO / service（`app.db` 只在 loader 期可用）。
- 响应用 `reply.result.success/fail`。
- 相对 import 层数按真实目录数：`api/<system>/v1/x.js` → `../../guard.js` 是 `api/guard.js`；
  `../../../app/<appId>/...` 才是 `src/app/...`。

DAO 模板（`app/<appId>/dao/article.dao.js`）：

```js
import { getModel } from '../../../framework/persistence/db/index.js';

class ArticleDao {
  getModel() {
    return getModel('Article');
  }

  async findByUser(userId, options = {}) {
    return await this.getModel().findAll({
      where: { user_id: userId },
      order: [['created_at', 'DESC']],
      limit: options.limit || 20,
      offset: options.offset || 0
    });
  }
}

export default new ArticleDao();
```

> 模型按领域命名空间注册：`src/models/<appId>/Article.js` → `getModel('Article')`。

---

## 7. `models/<appId>/`（数据模型） {#models}

`models/<appId>/Article.js`：

```js
/**
 * 文章模型
 *
 * @author <作者>
 * @since <日期>
 */
const defineArticle = (sequelize, DataTypes) => {
  const Article = sequelize.define(
    'Article',
    {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.BIGINT, allowNull: false, comment: '用户内部 ID' },
      title: { type: DataTypes.STRING(200), allowNull: false, comment: '标题' },
      content: { type: DataTypes.TEXT, allowNull: true, comment: '内容' }
    },
    {
      tableName: 'myapp_article',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: 'updated_at',
      comment: '文章'
    }
  );

  return Article;
};

export default defineArticle;
```

**模型铁律**：

- 导出工厂函数 `(sequelize, DataTypes) => Model`，`export default` 收拢文件末尾。
- JS 内存用 `camelCase`，SQL 磁盘用 `snake_case`（字段名 `user_id`、映射 `createdAt: 'created_at'`）。
- 时间戳列统一 `created_at` / `updated_at` / `deleted_at`。
- 软删除的 `delete_version` 用 `BIGINT NOT NULL DEFAULT 0`。
- 不写 `DB_SYNC=true`（生产禁止）；表结构只能由迁移文件管理。

---

## 8. `migrations/<appId>/`（数据库迁移） {#migrations}

文件名格式 `YYYYMMDDHHMMSS-描述.js`，例如 `20261205000001-create-myapp-tables.js`：

```js
/**
 * 创建 myapp 文章表
 *
 * 幂等：建表/加索引前先判存在；down 完全回滚 up。
 *
 * @author <作者>
 * @since <日期>
 */
export async function up({ queryInterface, Sequelize }) {
  async function createTableIfNotExists(tableName, columns) {
    const [tables] = await queryInterface.sequelize.query('SHOW TABLES');
    const exists = tables.some(t => Object.values(t)[0] === tableName);
    if (!exists) await queryInterface.createTable(tableName, columns);
  }

  async function addIndexIfNotExists(tableName, columns, options = {}) {
    try {
      await queryInterface.addIndex(tableName, columns, options);
    } catch (err) {
      if (!err.message.includes('Duplicate key name')) throw err;
    }
  }

  await createTableIfNotExists('myapp_article', {
    id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true },
    user_id: { type: Sequelize.BIGINT, allowNull: false },
    title: { type: Sequelize.STRING(200), allowNull: false },
    content: { type: Sequelize.TEXT, allowNull: true },
    delete_version: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
    created_at: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
    },
    updated_at: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
    },
    deleted_at: { type: Sequelize.DATE, allowNull: true }
  });

  await addIndexIfNotExists('myapp_article', ['user_id'], { name: 'idx_myapp_article_user' });
}

export async function down({ queryInterface }) {
  await queryInterface.dropTable('myapp_article');
}
```

**迁移铁律**：

- 必须导出 `up` 和 `down` 两个异步函数。
- `up` 必须幂等（重复执行无副作用）。
- `down` 必须能**完全回滚** `up`——导入时迁移失败会自动执行 `down`。
- 运行器按文件名时间戳前缀排序；`sequelize_meta` 记录纯 basename。

---

## 9. 代码规范铁律（全仓通用） {#code-rules}

| 规则 | 说明 |
| ---- | ---- |
| export 收拢末尾 | 仅 `src/` 生效；定义处不写 export，文件末尾统一 `export default` / `export {}` |
| `src` 禁 import `scripts` | 违反会造成依赖倒挂 |
| `src/app/<A>` 禁 import `src/app/<B>` | 应用之间不得直接互相引用 |
| 行尾一律 LF | 仅 `*.cmd` / `*.bat` 用 CRLF |
| 禁 `*Sync(` | 除启动期必要的同步读（如配置加载） |
| 禁 `bcryptjs` | 用项目既有密码哈希方案 |
| 禁 `process.exit` 伪装绿 | 失败要让退出码真实反映 |
| 鸭子类型判据由接口派生 | 不要手写 magic string 判断 |
| 测试有效性 | 真实加载被测代码；禁手写常量自测；`KNOWN_INEFFECTIVE_TESTS` 只减不增 |

---

## 10. 打包与签名（交付步骤） {#package-sign}

签名工具是仓库根的 `scripts/app-bundle-sign.mjs`；打包脚本 `build.mjs` 见 §10.2。

### 10.1 拿到私钥（平台方一次，只有这一条路）

密钥由**超级管理员在后台生成**：「系统 → 应用管理 → 应用签名密钥」→ 填变更原因 →
邮箱验证码二次验证 → 生成。页面会**一次性**给出私钥与 `keyId`，之后服务端再也拿不出来，
丢了只能重新生成。

公钥不用你操心 —— 平台自己写进 `data/app-import/keys.json` 就立刻生效（不用重启）。

🔴 **没有「本地 keygen + 手工配公钥」这条路**（`scripts/app-bundle-keygen.mjs` 已删除，
`data/app-import/public-keys.json` 与 `src/config/app-import-public-keys.json` 都不再被读取）。
自己用 openssl 造一对密钥，平台不认识，签出来的包只会一直 `SIGNATURE_INVALID`：
平台不掌握你的私钥 ⇒ 这把密钥永远无法轮换，所以干脆不接受外部公钥。

### 10.2 写包 + 打包 + 签名

```bash
# ① 按第 0 节结构写好源码，用零依赖脚本打 zip（无 sig.json）
node docs/development/app-bundle-example/build.mjs

# ② 签名（输入：zip + 私钥；输出：sig.json）
node scripts/app-bundle-sign.mjs <appId>.zip \
  --key <私钥路径> \
  --out <sig.json路径> \
  --key-id <keyId>

# ③ 再打一次包，把 sig.json 放进 zip 根
node docs/development/app-bundle-example/build.mjs
```

`build.mjs` 检测到 `dist/sig.json` 存在就自动打进 zip 根。摘要计算**排除 `sig.json` 自身**，
所以第二次打包不会让签名失效。

### 10.3 sig.json 结构（签名程序产出，不要手写）

```json
{
  "appId": "myapp",
  "version": 1,
  "sha256": "包内容摘要（排除 sig.json 自身）",
  "signature": "Ed25519 签名的 base64",
  "keyId": "0696c01502d14e61",
  "algorithm": "Ed25519",
  "signedAt": "2026-12-05T..."
}
```

签名的材料是 `{appId, version, sha256}` 的规范化 JSON，改任何一个都会失配。

---

## 11. 交付前自检清单（逐条打勾） {#checklist}

- [ ] `manifest.json` 的 `appId / name / builtin:false / version / apiSystems / dependsOn` 齐全合法
- [ ] `app/<appId>/`、`models/<appId>/`、`migrations/<appId>/` 第一层目录名 = `appId`
- [ ] `api/<system>/` 第一层目录名 ∈ `manifest.apiSystems`
- [ ] `config.js` 的 `app_id` = `appId`；有 `access` 闸门时 `default_role: null`
- [ ] `system.json` 的 `name` = `<system>`，`app_id` = `appId`
- [ ] 路由用 `registerSecureRoute()`，响应走 `reply.result.success/fail`
- [ ] 模型导出工厂函数，字段 `snake_case`，时间戳 `created_at/updated_at`
- [ ] 迁移有 `up`/`down`，`up` 幂等，`down` 能完全回滚
- [ ] export 全部收拢文件末尾；无 `src/app/<A>` import `src/app/<B>`
- [ ] 所有文件 LF 行尾；只含 `.js` / `.json`；无符号链接 / `..` / 反斜杠
- [ ] 体积 ≤ 500 文件 / 50MB / 10MB 单文件
- [ ] 私钥来自后台「应用签名密钥」的一次性生成（不是自己 keygen 的）
- [ ] `sig.json` 已打进 zip 根目录，且 `keyId` 与平台当前的 `active` 密钥一致
- [ ] 已用真实 `verifyBundle()` 校验通过（`ok: true`、验签有效）

---

## 12. 导入后的行为与常见失败 {#failures}

导入成功后平台会：落盘四类目录 → 执行 `migrations/<appId>/` 迁移 → 更新生命周期状态。
**必须冷重启**服务，新 app 才会被 loader 扫描进内存。

| 现象 | 原因 | 处理 |
| ---- | ---- | ---- |
| `INVALID_BUNDLE` (400) | 结构 / manifest / 目录归属不合法 | 对照第 1、3 节修 |
| `NO_PUBLIC_KEY` (503) | 平台还没有可用密钥（新部署默认即如此） | 让超管在后台「应用签名密钥」生成一把 |
| `SIGNATURE_INVALID` (403) | 摘要 / 签名不匹配、keyId 不在验签表 | 重新签名；确认私钥对应当前 `active` 密钥 |
| `VERSION_NOT_NEWER` (409) | 包内版本 ≤ 已装版本 | 提高 `manifest.version` |
| `DEPENDENCY_MISSING` (409) | `dependsOn` 未装 | 先装依赖 app |
| `MIGRATION_FAILED` (500) | 迁移失败 | 看 `rollback.mode`：`full` 已回滚、`partial` 需人工处理 |
| 导入成功但接口 404 | 未冷重启 | 重启服务 |

完整示例包见 `docs/development/app-bundle-example/`（可直接改），平台侧操作见
`docs/development/app-bundle.md`。

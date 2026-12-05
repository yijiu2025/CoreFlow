# 签名压缩包导入应用 {#app-bundle}

✅ 已落地。发布方把 app 代码打成 zip、用 Ed25519 私钥签名，平台用配置的公钥自动验签，
校验通过后落盘到四类目录、自动执行迁移。入口在后台「系统 → 应用管理 → 导入应用」。

完整规范见 [app-bundle-example/README.md](./app-bundle-example/README.md)（可直接改的最小包）。

## 一、角色与密钥归属 {#roles}

先纠正一个常见误解：**包里既不放私钥也不放公钥**，只放签名的结果 `sig.json`。

| 角色 | 持有什么 | 做什么 | 绝不做什么 |
| --- | --- | --- | --- |
| 平台方 | `private.pem`（离线保管） + 公钥配置 | 生成密钥对；把公钥配进 `data/app-import/public-keys.json` | 不把私钥放进包、不提交私钥 |
| app 开发者 | `private.pem`（平台信任的那一把） | 用私钥对 zip 签名，产出 `sig.json`；把公钥交给平台 | 不把私钥放进包、不自行改平台公钥 |
| 上传包 | `manifest.json` + `sig.json` + 四类目录 | 作为唯一文件字段 `file` 上传 | 不含两把密钥 |

- **私钥 = 签发权**：谁持有谁就能发布被平台信任的 app。
- **公钥 = 验证权**：配在平台侧，验签时从平台配置读取，**不依赖包内任何声明**。
- 因此包被篡改、或被塞入假公钥/假签名，平台仍用自己配置的公钥验，必然失配。

## 二、包结构与校验约束 {#layout}

```
demoapp.zip
├── manifest.json                    # 根文件，必需
├── sig.json                         # 根文件，必需（签名结果）
├── app/<appId>/                     # 应用代码（config.js 等）
├── api/<system>/                    # API 路由（system.json + v1/*.js）
├── models/<appId>/                  # 数据模型
└── migrations/<appId>/              # 数据库迁移
```

| 约束 | 规则 |
| --- | --- |
| 顶层白名单 | 只认 `app/ api/ models/ migrations/` 与两个根文件 |
| 文件类型 | 只允许 `.js` / `.json` |
| 路径安全 | 拒绝符号链接、`..` 穿越、反斜杠、盘符开头 |
| 体积上限 | 500 文件 / 50 MB 总量 / 10 MB 单文件 |
| 目录归属 | `app/`、`models/`、`migrations/` 的第一层目录名 = `appId` |
| API 归属 | `api/` 的第一层目录名必须在 `manifest.apiSystems` 中声明 |

## 三、manifest.json {#manifest}

```json
{
  "appId": "demoapp",
  "name": "示例应用",
  "builtin": false,
  "version": 1,
  "apiSystems": ["Demo"],
  "dependsOn": []
}
```

| 字段 | 要求 |
| --- | --- |
| `appId` | `^[A-Za-z0-9][A-Za-z0-9_-]*$`，与四类目录名一致 |
| `name` | 1～64 字符字符串 |
| `builtin` | **必须为 `false`**，签名包不允许覆盖平台内置应用代码 |
| `version` | 正整数或语义化版本串；升级必须严格大于当前已装版本 |
| `apiSystems` | 数组，元素为合法系统标识；`api/` 目录名从这里取 |
| `dependsOn` | 数组，依赖的 appId；不能依赖自身 |

`version` 是业务版本，与生命周期状态里的 CAS `version` 是两个概念；比较支持整数与语义化
版本混比（`3` 等价于 `3.0.0`）。

## 四、密钥与平台公钥配置 {#keys}

生成密钥对（平台方初始化一次）：

```bash
node scripts/app-bundle-keygen.mjs --out ./app-import-keys
```

输出 `public.pem` + `private.pem`，并打印 `keyId` 与配置片段。`keyId` = 公钥 DER 的
SHA-256 前 16 位。

平台公钥配置写入（热更，每次从磁盘读，改完不用重启）：

```
data/app-import/public-keys.json
```

```json
{
  "keys": { "0696c01502d14e61": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----" },
  "activeKeyId": "0696c01502d14e61"
}
```

优先级：`data/app-import/public-keys.json` > `src/config/app-import-public-keys.json` > 内置空表。
后者是逐字段覆盖（`keys` / `activeKeyId` 分别判断），不用 `||` 兜底，`false`/空串不会被吞。

::: warning 当前是演示公钥
仓库自带的 `src/config/app-import-public-keys.json` 私钥已丢弃，仅供接口联调。
**生产必须**用你自己 `keygen` 生成的公钥覆盖，否则谁都没有私钥、一个包也导不进来。
:::

## 五、打包与签名 {#sign}

`sig.json` 由签名 CLI 生成：

```json
{
  "appId": "demoapp",
  "version": 1,
  "sha256": "包内容摘要（排除 sig.json 自身）",
  "signature": "Ed25519 签名的 base64",
  "keyId": "0696c01502d14e61",
  "algorithm": "Ed25519",
  "signedAt": "2026-12-04T..."
}
```

签名材料是固定顺序的 `{appId, version, sha256}` 规范化 JSON，所以只改 manifest 版本号
复用旧签名会立刻失配。

出包顺序（用示例包的 `build.mjs`，它零依赖）：

```bash
# 先打不含 sig.json 的包 → 签名 → 再打一次把 sig.json 放进 zip 根
node docs/development/app-bundle-example/build.mjs
node scripts/app-bundle-sign.mjs \
  docs/development/app-bundle-example/dist/demoapp.zip \
  --key <密钥目录>/private.pem \
  --out docs/development/app-bundle-example/dist/sig.json \
  --key-id <keyId>
node docs/development/app-bundle-example/build.mjs
```

::: tip 为什么先签名再入包
摘要计算**排除了 `sig.json` 自身**（按文件名排序，逐个累加名字 + 长度 + 内容做 SHA-256）。
所以先把不含签名的 zip 签掉，再把 `sig.json` 放进 zip 根重新打包，摘要不变、签名仍有效。
后端从 zip 的 root 条目读 `sig.json`，所以它必须在包内，不能作为单独文件字段上传。
:::

## 六、后端自动验证 {#verify}

上传后后端跑一条固定流水线，`validate` 与 `apply` 各执行一次：

| 关卡 | 检查内容 | 失败码 |
| --- | --- | --- |
| 1. ZIP 结构 | 路径穿越 / 符号链接 / 文件数 / 体积 | `INVALID_BUNDLE` 400 |
| 2. manifest | `appId` / `version` / `builtin:false` / 依赖 / 系统标识 | `INVALID_BUNDLE` 400 |
| 3. 目录归属 | 四类目录名与 `appId`、`apiSystems` 对齐 | `INVALID_BUNDLE` 400 |
| 4. 摘要比对 | 排除 `sig.json` 的包内容摘要，与 sig 中的 `sha256` 一致 | `SIGNATURE_INVALID` 403 |
| 5. Ed25519 验签 | 用平台配置公钥验 `signature`，并比对 `appId` / `version` | `SIGNATURE_INVALID` 403 / `NO_PUBLIC_KEY` 503 |

- `POST /apps/import/validate`：五关通过后返回报告 + 升级决策 + `sha256`，**不改任何状态**。
- `POST /apps/import/apply`：**重新跑一遍五关**，再落盘、执行迁移、更新生命周期状态。

防调包有两道锁：

1. 前端必须透传 validate 返回的 `sha256`（不能自己算整包哈希），apply 会比对
   `expectedSha256`，不一致直接 409「包内容与校验时不一致」。
2. 二次验证票据把 `sha256 / appId / version / action` 编码进票据 patch，按复核后的包内容
   重算，换包旧票必失配。

### 签名文件被复制 / 重放的风险 {#replay}

`sig.json` 被复制走，**不能**拿来给另一个 app 签名：

- 签名材料是 `{appId, version, sha256}` 的规范化 JSON，三样全被私钥签过。
- 换 zip → 包内容摘要变了 → `SIGNATURE_INVALID:ZIP 摘要与签名文件不匹配`。
- 改 `manifest.json` 的 `appId` / `version` 去迁就签名 → zip 内容同样变了，摘要失配；
  且没有私钥伪造不出新签名。
- 整包原样重传（zip + sig 一起复制）→ 装的是同一个 app；旧版本还会被
  `VERSION_NOT_NEWER` 拒绝。
- `sig.json` 里的 `signedAt` 不参与签名，改它不影响代码身份，也不会带来权限提升。

### 上传接口的权限闸门 {#authz}

`validate` / `apply` / `uninstall` 三个写接口都走 `registerSecureRoute`，四道门：

| 闸门 | 位置 | 作用 |
| --- | --- | --- |
| 登录 | `requireLogin: true` | 无会话直接 401 |
| 权限码 | `ADMIN_PERMISSIONS.APP.LIFECYCLE` | 无码 403 |
| 超管 | handler 内 `assertImportSuperAdmin()` | 有码但非超管仍 403 |
| 二次验证 | stepup 票据（绑定 `sha256` / `appId` / `version`，一次性）+ 手打 `appId` | 防越权与误操作 |

限流：validate 20 次/分、apply 5 次/分、uninstall 10 次/分。
`GET /apps/import/public-key` 只需登录 + `APP.READ`（公钥本身不是秘密）。

实现位置：`src/framework/security/app-import/{zip,signature,public-keys,verify}.js`、
`src/app/admin/services/app-import.service.js`、`src/api/admin/v1/apps.js`。

## 七、后台导入操作 {#import}

1. 仅**超级管理员**可见入口（非超管按钮禁用，提示「仅超级管理员可导入」）。
2. 上传 zip → 看校验报告（验签结果、四类目录明细、升级差分、迁移列表、危险后果）。
3. 手打 `appId` 确认（防手滑）→ 二次验证（邮箱验证码或密码）换票据。
4. 执行导入：验签 → 落盘 → 迁移 → 完成四阶段播报；迁移失败自动 `down` 回滚。
5. **冷重启**服务，新 app 才会被 loader 扫描进内存（当前需手动重启）。

## 八、错误码与排查 {#errors}

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `NO_PUBLIC_KEY` (503) | 平台没配公钥 | 配 `data/app-import/public-keys.json` |
| `SIGNATURE_INVALID` (403) | 摘要或签名不匹配、keyId 未配置、改过 manifest | 重新签名；确认平台有对应公钥 |
| `VERSION_NOT_NEWER` (409) | 包内版本 ≤ 已装版本 | 提高 `manifest.version`（detail=`DETAIL_ALREADY_INSTALLED`） |
| `DEPENDENCY_MISSING` (409) | `dependsOn` 未安装 | 先装依赖 app |
| `MIGRATION_FAILED` (500) | 迁移执行失败 | 看 `rollback.mode`：`full` 已回滚、`partial` 需人工处理 |
| 导入成功但接口 404 | 没冷重启 | 重启服务，loader 只在启动时扫描目录 |

卸载导入的 app 会删除四类源码目录，但**保留** `migrations/<appId>/` 与 SequelizeStorage
迁移记录，避免重装时重复建表。

## 九、示例包 {#example}

[app-bundle-example/README.md](./app-bundle-example/README.md) 提供可直接改的最小包：
`manifest.json` + 四类目录骨架 + `build.mjs` 零依赖打包脚本 + 已签名的
`dist/demoapp.zip`。已用真实 `verifyBundle()` 验证通过（`ok: true`、验签有效）。

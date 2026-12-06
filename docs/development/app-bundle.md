# 签名压缩包导入应用 {#app-bundle}

✅ 已落地。发布方把 app 代码打成 zip、用 Ed25519 私钥签名，平台用**自己密钥库里的公钥**
自动验签，校验通过后落盘到四类目录、自动执行迁移。入口在后台「系统 → 应用管理 → 导入应用」。

完整规范见 [app-bundle-example/README.md](./app-bundle-example/README.md)（可直接改的最小包）。
密钥生命周期（生成 / 一次性交付私钥 / 轮换 / 撤销 / 审计与全员超管通知）见
[app-import-key-lifecycle.md](../standards/app-import-key-lifecycle.md)。

::: tip 密钥只能由平台生成，没有手工配置这条路
后台「系统 → 应用管理 → 应用签名密钥」（`/system/app/keys`）生成密钥对：
私钥**只在那一次响应里出现**，由操作者自行保存；公钥自动写入平台验签表，无需改文件、无需重启。
导入页不再显示当前公钥（展示公钥等于给攻击者一个"该用哪把钥匙"的提示）。

🔴 手工放公钥那条路**已整条删除**，不是"仍可作兜底"。详见 §4.2。
:::

## 一、角色与密钥归属 {#roles}

先纠正一个常见误解：**包里既不放私钥也不放公钥**，只放签名的结果 `sig.json`。

| 角色 | 持有什么 | 做什么 | 绝不做什么 |
| --- | --- | --- | --- |
| 平台方 | 私钥（**仅一次性下载**，离线保管） + 平台验签表里的公钥 | 在后台生成密钥对，把下载到的私钥交给打包者 | 不把私钥放进包、不留在服务器、不二次提供下载 |
| app 开发者 | `private.pem`（平台信任的那一把） | 用私钥对 zip 签名，产出 `sig.json` | 不把私钥放进包 |
| 上传包 | `manifest.json` + `sig.json` + 四类目录 | 作为唯一文件字段 `file` 上传 | 不含两把密钥 |

- **私钥 = 签发权**：谁持有谁就能发布被平台信任的 app。所以它只交付一次，丢了只能重新生成
  （重新生成即轮换：旧密钥转 `retired` 仍可验旧包，新包必须用新密钥签）。
- **公钥 = 验证权**：落在平台侧，验签时从平台密钥库读取，**不依赖包内任何声明**，也**不再回显给导入者**。
- 因此包被篡改、或被塞入假公钥/假签名，平台仍用自己保存的公钥验，必然失配。
- 包里既不放私钥也不放公钥，只放签名的结果 `sig.json`。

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

## 四、密钥生成与平台配置 {#keys}

### 4.1 唯一方式：后台生成（一次点击，公钥自动配置） {#keys-ui}

「系统 → 应用管理 → 应用签名密钥」，**超级管理员**操作，流程是两段式：

1. 填「变更原因」（≥4 字，写进审计与通知邮件）→ 邮箱验证码二次验证；
2. 票据消费成功后生成密钥对，页面弹出**唯一一次**私钥交付画面：
   - 只能复制或下载 **这一次**；关掉（含点遮罩）后永久不再提供；
   - 同时提供 `keyId`、公钥指纹、`sig.json` 模板；
   - 点「我已保存」会写一条 `APP_IMPORT_KEY_CONFIRMED` 审计（这是操作者的**声明**，
     服务端并没有验证过"确实存好了"）。

生成时自动完成的事：

| 动作 | 说明 |
| --- | --- |
| 公钥入库 | 写入 `data/app-import/keys.json`（**全平台就这一份**），验签链路每次请求现算，立刻生效、不用重启 |
| 旧密钥轮换 | 原 `active` 自动转 `retired`（仍可验旧包，不能再签新包），不会静默删除 |
| 审计 | `APP_IMPORT_KEY_GENERATED`（含 keyId / 指纹 / 原因 / 轮换掉谁） |
| 通知 | **邮件直发 + 事件总线**双通道给**全部超管**（含操作者自己） |

`keyId` = 公钥 SPKI DER 的 SHA-256 前 16 位。撤销（`revoke`）会让用它的包**立刻验不过**，
所以撤销同样要二次验证 + 全员超管告警；重复撤销直接报 409，避免连点两下让所有人收到两封
「私钥疑似泄露」。

### 4.2 没有第二条路：不能手工放公钥 {#keys-manual}

::: danger 手工放置公钥这条路已经删除
`scripts/app-bundle-keygen.mjs` 已从仓库移除，`data/app-import/public-keys.json` 与
`src/config/app-import-public-keys.json` 也都不再被读取。你自己用 openssl 生成的密钥对，
平台**不认识**，签出来的包只会一直 `SIGNATURE_INVALID`。

原因是这类公钥**永远无法轮换**：平台不掌握它的私钥，撤销它只会让线上旧包突然失效，
而私钥还在外面继续流传——纯损失。所以干脆不留这条路，避免「后台看得见、却管不了」
的密钥条目，也避免两处会各自漂移的真相。
:::

**默认状态是空库。** 全新部署的平台上 `data/app-import/keys.json` 根本不存在，
`GET /apps/import/keys/status` 返回 `ready:false` / `reason:'no-key'`，
导入页的上传区是灰的并给出「去生成密钥」的入口。没有任何兜底的演示公钥。

所以初始化流程就是：**超管进「应用签名密钥」点一次生成，把私钥存好**。
这一步不可跳过，也正是留下审计与全员通知的那一步。

::: tip 换机器 / 灾备怎么办
密钥记录在 `data/app-import/keys.json` 里，**备份这一个文件**即可。
但私钥不在里面（平台从不保存），所以迁移后旧包的签名仍然有效、能继续验过，
而**新包**必须用你本地保存的那份私钥签；私钥真的丢了就只能再生成一把
（新包用新密钥签，旧包因为旧密钥转 `retired` 仍可验）。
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

导入页的「验签密钥是否就绪」提示读 `GET /apps/import/keys/status`（只需登录 + `APP.READ`），
它只回 `ready` / `reason` / `activeKeyId` / `fingerprint`，**不回公钥本身**（原
`GET /apps/import/public-key` 已删除）。密钥的生成 / 轮换 / 撤销走
`/apps/import/keys/*`，全部要求 `APP.LIFECYCLE` + 超管 + stepup 票据，票据把
「动作」与「目标 keyId」编码进 patch，换动作或换目标都验不过。

实现位置：`src/framework/security/app-import/{zip,zip-writer,key-store,signature,verify}.js`、
`src/app/admin/services/{app-import,app-key,app-devkit}.service.js`、`src/api/admin/v1/apps.js`。

## 七、后台导入操作 {#import}

1. 仅**超级管理员**可见入口（非超管按钮禁用，提示「仅超级管理员可导入」）。
2. 打开导入弹窗第一眼是「验签密钥」状态行：未就绪会给出**去生成密钥**的入口，
   并**禁用选包上传**（省得包传上去才发现白跑）。读状态失败不拦上传 —— 服务端验签才是权威。
3. 上传 zip → 看校验报告（验签结果、四类目录明细、升级差分、迁移列表、危险后果）。
4. 手打 `appId` 确认（防手滑）→ 二次验证（邮箱验证码或密码）换票据。
5. 执行导入：验签 → 落盘 → 迁移 → 完成四阶段播报；迁移失败自动 `down` 回滚。
6. **冷重启**服务，新 app 才会被 loader 扫描进内存（当前需手动重启）。

要写 app 但手上没有打包脚本时，走「系统 → 应用管理 → 应用开发指南」：
里面有打包四步、包结构、manifest 字段表、签名命令、开发要求与常见失败排查，
并可一键下载**开发工具包**（zip，含与服务端逐字一致的签名 / 打包代码 + 最小示例包）。

## 八、错误码与排查 {#errors}

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `NO_PUBLIC_KEY` (503) | 平台没有生效中的验签密钥（新部署默认就是空的） | 后台「应用签名密钥」生成一把（见 §4.2） |
| 导入按钮点不动 / 上传区灰掉 | 前置检查读到 `ready:false`（一把都没有 / 没有 `active`） | 先解决密钥，再回来导入 |
| `SIGNATURE_INVALID` (403) | 摘要或签名不匹配、keyId 不在验签表、改过 manifest | 重新签名；确认签名用的私钥对应当前 `active` 密钥 |
| 自己 keygen 出的私钥签的包永远 `SIGNATURE_INVALID` | 平台只认自己生成的密钥，手工公钥那条路已删除 | 改用后台生成的密钥重签（见 §4.2） |
| `VERSION_NOT_NEWER` (409) | 包内版本 ≤ 已装版本 | 提高 `manifest.version`（detail=`DETAIL_ALREADY_INSTALLED`） |
| `DEPENDENCY_MISSING` (409) | `dependsOn` 未安装 | 先装依赖 app |
| `MIGRATION_FAILED` (500) | 迁移执行失败 | 看 `rollback.mode`：`full` 已回滚、`partial` 需人工处理 |
| 导入成功但接口 404 | 没冷重启 | 重启服务，loader 只在启动时扫描目录 |

卸载导入的 app 会删除四类源码目录，但**保留** `migrations/<appId>/` 与 SequelizeStorage
迁移记录，避免重装时重复建表。

## 九、示例包 {#example}

[app-bundle-example/README.md](./app-bundle-example/README.md) 提供可直接改的最小包：
`manifest.json` + 四类目录骨架 + `build.mjs` 零依赖打包脚本。

它是**模板**，不带已签名的 zip，也不带任何密钥文件 —— 签名用的私钥只能来自
§4.1 那次生成。`build.mjs` 打出来的包结构已用真实 `verifyBundle()` 验证过
（四类目录、manifest、摘要口径都对），你补上自己的 `sig.json` 就能导入。

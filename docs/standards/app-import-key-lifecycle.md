# 应用导入：验签密钥生命周期

> 适用范围：平台「应用管理 → 导入应用」这条通道的**签名密钥**，以及围绕它的
> 生成 / 交付 / 验证 / 轮换 / 通知 / 教程分发。
> 相关：`app-console-integration.md`（应用包与控制台）、`theme-replacement.md`。
> 代码位置：`src/framework/security/app-import/`、`src/app/admin/services/app-key.service.js`、
> `scaffold/src/views/system/AppKeys.vue`。

## 0. 一句话模型

> **平台生成密钥对，公钥自动生效，私钥只在生成那一刻交给操作者一次，此后服务端再也拿不出来。**

这条决定了后面所有的设计：平台**不保存私钥**，所以「私钥只能下载一次」不是靠
下载次数限制实现的，而是**物理上只有那一瞬间存在**。丢了就重新生成，没有找回。

## 1. 为什么不再让运维手工放公钥

改造前：公钥由运维在本地跑 `scripts/app-bundle-keygen.mjs` 生成，再手工写进
`data/app-import/public-keys.json` 或 `src/config/app-import-public-keys.json`，
导入对话框还会把当前公钥的指纹**显示给所有能进导入页的人**。

三个问题：

| 问题 | 后果 |
|---|---|
| 手工放公钥 | 忘放 / 放错 / 放成测试密钥，只有真正导入时才暴露，且报错是「验签失败」，看不出是配置问题 |
| 私钥在运维个人机器上 | 无交接、无轮换、无审计；离职即失控 |
| 公钥指纹对导入者可见 | 无意义的信息暴露，且让人误以为「能看到公钥 = 能验签」 |

改造后：密钥由**超管在后台点击生成**，公钥自动落盘生效，私钥一次性交付，
全过程有邮箱验证、审计与全员通知。导入者只看得到「密钥已就绪 / 未就绪」。

🔴 **手工配置那条路已经整条删除**（不是隐藏，是删代码）：

- 不再有 `public-keys.js`，不再读 `data/app-import/public-keys.json` 与
  `src/config/app-import-public-keys.json`（后者已从仓库移除）；
- `scripts/app-bundle-keygen.mjs` 已删除 —— 它只能在本地产出一对**平台根本不认**的
  公私钥，那个脚本留在仓库里就是一个坑；
- 密钥记录不再有 `managed` 字段。**能出现在库里的密钥，平台都掌握它的来历**。

理由是同一个：平台不掌握私钥的公钥**永远无法轮换**（撤销它只会让线上旧包突然失效，
而私钥还在外面流传），留着它就是留一个「后台看得见、却管不了」的条目，
外加两处会漂移的真相。代价是初始化多一步「超管点一次生成」——这一步正是要留下审计与
全员通知的那一步。

**默认状态就是空库**：不生成就没有密钥，`ready:false` / `reason:'no-key'`，
导入页禁用上传并给「去生成密钥」的入口。没有任何兜底的演示公钥。

## 2. 密钥库

### 2.1 存储

单一事实来源：`data/app-import/keys.json`（运行期数据，不进 git、可备份）。
**整个密钥体系只有这一个文件**——目录里再没有第二个。

```json
{
  "version": 1,
  "activeKeyId": "9f2c1ab34de56780",
  "keys": [
    {
      "keyId": "9f2c1ab34de56780",
      "algorithm": "Ed25519",
      "publicKeyPem": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----",
      "fingerprint": "SHA256:1f3a…9c2e",
      "status": "active",
      "createdAt": "2026-12-06T12:00:00.000Z",
      "createdBy": { "userId": 1, "username": "admin", "email": "a***@example.com" },
      "deliveredAt": "2026-12-06T12:00:00.120Z",
      "confirmedAt": "2026-12-06T12:00:31.400Z",
      "retiredAt": null,
      "revokedAt": null,
      "note": "首次生成"
    }
  ]
}
```

**私钥不出现在这个文件里，也不出现在任何其它文件里。**

`normalizeKey()` 是唯一的读入闸门：只认上表里的字段，其余一律丢弃。
旧版本留下的 `managed` 残留字段会被静默丢掉——它是布尔值，丢了不影响任何判断，
不需要迁移脚本。

### 2.2 验签表是现算的（没有派生文件）

验签链路只需要「keyId → PEM」这张表。它是每次请求时从 `keys.json` **现算**出来的：

```js
// key-store.js
function getVerifierConfig(options = {}) {
  return toVerifierConfig(loadStore(options));
}
```

不落第二份文件。原先有过一层派生（`data/app-import/public-keys.json`），理由是
「让验签链路完全不知道密钥生命周期」。代价是多一份需要同步的真相：生成 / 退休 / 撤销
之后只要漏写一次派生，验签表就和事实不同步，而且**没有任何自检能发现**
（两个文件各自都合法，只是内容不同）。

职责划分靠函数边界就够了，不必靠文件：`toVerifierConfig()` 是唯一把记录投影成
「keyId → PEM」的地方，验签代码依然看不到 `status` / `createdAt` / `createdBy`。

🔴 于是撤销是**立刻**从验签表里消失，不是「下次保存时才消失」，也不需要重启。

### 2.3 状态机

| 状态 | 出现在验签表里 | 含义 | 谁能让它进入 |
|---|---|---|---|
| `active` | ✅ | 当前生效，新包必须用它签 | 生成 |
| `retired` | ✅ | 已轮换，**仍可验旧包** | 生成新密钥时旧的自动转入 |
| `revoked` | ❌ | 撤销，旧包立刻验不过 | 超管显式撤销（需二次验证） |

🔴 **同一时刻有且只有一把 `active`。** 生成新密钥时旧的 active 自动转 `retired`，
不是删除——删了等于让所有已发布的旧包失效，那是事故。

🔴 `revoked` 不进验签表的 `keys` 映射，这是它与 `retired` 唯一的实质区别，
落点就是 `toVerifierConfig()` 里的那一行 `if (item.status === 'revoked') continue;`。

## 3. 一次性私钥交付

### 3.1 时序

```
超管                     平台后端                        邮件
 │ POST keys/generate/stepup/challenge (reason, method=email)
 ├───────────────────────>│  校验 isSuperAdmin + 邮箱白名单
 │                        │  emailDao 发 6 位码（600s，绑定 challengeId）
 │<───────────────────────┤  202 { challengeId, maskedTarget }
 │ POST keys/generate/stepup/verify (code)
 ├───────────────────────>│  验码 → 签发 ticket（5 分钟、一次性、绑定 patchHash）
 │<───────────────────────┤  200 { ticket }
 │ POST keys/generate (ticket, reason, passphrase)
 ├───────────────────────>│  ① consumeTicket（patchHash 必须等于本次生成意图）
 │                        │  ② 校验口令（12-128 位、非全同字符）
 │                        │  ③ generateKeyPairSync('ed25519')，私钥用 aes-256-cbc 加密
 │                        │  ④ 公钥 → keys.json（原子）；口令随栈帧丢弃，不落盘
 │                        │  ⑤ **加密后的**私钥 → 只在本次响应体
 │                        │  ⑥ 审计（记 protected:true）+ 通知全部超管（邮件 + 事件）
 │<───────────────────────┤  200 { keyId, publicKeyPem, privateKeyPem（加密）, fingerprint }
 │ 立刻 Blob 下载 private.pem
 │ POST keys/:keyId/ack   （确认已保存，仅写 confirmedAt）
 ├───────────────────────>│
```

### 3.2 四条不变量

1. **私钥只出现在生成响应里**。任何 `GET` 接口都不返回私钥；
   列表接口返回的 `privateKeyPem` 字段恒为 `null`。
2. **私钥一律口令加密后才离场**，没有「明文下发」这个分支，也没留开关
   （头是 `-----BEGIN ENCRYPTED PRIVATE KEY-----`）。
   见 §3.4：不给依赖方一个"图省事就不加密"的默认值。
3. **`ack` 不返回私钥**，它只记录「操作者声称已保存」。未 ack 的密钥在页面上
   显示「私钥未确认保存」，提示「若已丢失请重新生成」——因为真的没有第二条路。
4. **响应体不落日志**。生成接口的 `reply` 里含加密私钥，
   任何 request/response 日志中间件都不得记录 body（`critical: true` 路由已排除）。
   口令同理：它连响应体都不进，只活在一次调用栈里。

### 3.3 为什么不用「一次性下载 token」

常见做法是生成后存一个 5 分钟有效的下载 token，凭 token 再取一次私钥。本设计不做：

- 那要求私钥在服务端**暂存**，哪怕 5 分钟——暂存就要考虑加密、清理、并发、进程重启；
- 「暂存过」意味着「可能被 dump 过」，安全属性从「从未存在」降级为「存在过但应该删了」；
- 用户的真实痛点是「生成完忘了保存」，用一次响应 + 显式确认（ack）已经覆盖。

### 3.4 私钥口令

#### 为什么是「操作者自选」而不是「平台随机生成」

平台随机生成一个口令再随 PEM 一起下发，看起来更安全，实际更糟：
操作者要保存**两个**秘密，而人在保存两个相伴而生的东西时，几乎一定会把它们放在
同一个地方（同一个目录、同一个压缩包、同一封邮件）。把钥匙和锁放在一起，口令就白加了。

操作者自选的口令可以只存在人的记忆和密码管理器里，与 PEM 文件天然分离。

#### 为什么是必填

`crypto.generateKeyPairSync` 的 `privateKeyEncoding` 支持不传 `cipher`，
所以"可选加密"技术上很容易。**但不做可选**：一个可选的加密开关，默认值一定是"不加密"，
而它的代价是「一个文件 = 在平台上执行任意代码的权力」（见 §1 与 dev-kit §7）。

CI 的无人值守签名不靠"不加密"来解决，靠环境变量：

```bash
APP_SIGN_KEY_PASSPHRASE="$SIGN_KEY_PASSPHRASE" \
node scripts/app-bundle-sign.mjs app.zip --key ./private.pem --out ./sig.json
```

口令的三个来源，优先级从高到低：

| 来源 | 适用场景 | 注意 |
|---|---|---|
| `--passphrase-file <path>` | 本地机器 / 挂载了 secret 文件的 CI | 口令别和 `.pem` 同目录 |
| 环境变量 `APP_SIGN_KEY_PASSPHRASE` | CI secret 的标准用法 | 别 echo、别进镜像层 |
| 都没有 | — | 直接报错并说明缺什么 |

🔴 CLI **不接受** `--passphrase <明文>`：命令行会进 shell history、`ps` 输出和 CI 日志。
允许它就等于它会成为最常见的用法，而那种用法下口令比私钥更容易泄露。

#### 校验规则（单一来源 `key-store.js` 的 `assertPassphrase`）

- 长度 **12–128**：下限是"人能长期记住的口令短语"的下限；
- 不接受**全同一个字符**（`aaaaaaaaaaaa`）；
- **不做复杂度强制**（大小写+数字+符号）。强制复杂度只会把人逼出 `Passw0rd!2026`，
  它的熵远低于一句 4 个词的短语。长度是这条链上唯一有效且不反人性的约束。

API schema 里也写了 `minLength: 12 / maxLength: 128`，但那只是让明显不合法的请求
早一点死在 schema；**判据仍在服务层**，前端不重复这套规则（它只做即时提示）。

#### 口令去哪了

只在这个调用栈里存在一次：

```
POST /keys/generate  →  app-key.service.generate({ passphrase })
                     →  key-store.createKeyPair({ passphrase })
                     →  crypto.generateKeyPairSync({ privateKeyEncoding: { cipher, passphrase } })
                     →  返回
```

不进返回值、不进审计、不进日志、不落任何文件。审计里只记一个布尔
`protected: true/false` —— 它的用途是事后回答「这把私钥当年是明文发出去的吗」，
早期下发的明文密钥在审计里会呈现为 `false`，那正是需要被找出来的那几条。

#### 忘记口令怎么办

没有找回。口令不在服务端，PEM 又是它加密的 —— 这跟丢了私钥是同一件事：
**重新生成一把**，旧密钥自动退休（旧包仍可验签）。

#### 向后兼容

平台早期（口令保护之前）下发的私钥是明文 PKCS#8。它**仍然能签**：
`resolvePrivateKey()` 检测到没有 `ENCRYPTED PRIVATE KEY` 头就按明文解析，
即使此时传了口令也会被忽略（不能报错——否则一个全局环境变量会把所有人挡在老密钥之外）。
CLI 遇到明文私钥会往 stderr 打一行警告，提示该轮换了。


## 4. 前置检查（导入前必须先过）

`GET /apps/import/keys/status` 返回：

```json
{
  "ready": true,
  "reason": null,
  "activeKeyId": "9f2c1ab34de56780",
  "fingerprint": "SHA256:1f3a…9c2e",
  "createdAt": "2026-12-06T12:00:00.000Z",
  "ageDays": 210,
  "privateKeyConfirmed": true,
  "warnings": ["key-age-warn"]
}
```

判据：

| `ready` | `reason` | 何时 |
|---|---|---|
| `false` | `no-key` | 一把密钥都没有 |
| `false` | `no-active` | 有密钥但没有 active（全部 retired/revoked） |
| `true` | `null` | 有 active 密钥 |

`warnings` 目前有三种取值，都**只提示不拦截**：

| warning | 何时 | 页面提示 |
|---|---|---|
| `private-key-unconfirmed` | 密钥已生成、但操作者从未 ack | 私钥可能没保存好，新包将无法签名 |
| `key-age-warn` | 生效密钥已使用 ≥ **180** 天 | 建议排期轮换 |
| `key-age-stale` | 生效密钥已使用 ≥ **365** 天 | 标成陈旧（换一种颜色） |

🔴 阈值只在 `key-store.js` 的 `KEY_ROTATION_WARN_DAYS` / `KEY_ROTATION_STALE_DAYS` 定义一次。
列表接口给每一行下发 `ageDays` + `ageLevel`（`ok|warn|stale|null`），
**前端不允许自己解析 `createdAt` 算天数** —— 那会让「180」前后端各写一遍，改一处必漏一处。

🔴 `ageDays` 解析不出来时是 `null` 而不是 `0`：`0` 会被读成"刚生成"，
那是**最不该**触发提醒的结论 —— 用错方向等于把陈旧密钥粉饰成新的。

🔴 **不做强制有效期。** 强制过期会让「周五半夜密钥过期」变成一次生产事故，
而密钥有没有真的泄露，跟它用了多少天没有因果关系。天龄是排期信号，不是安全判据。

🔴 **导入对话框不再显示公钥**。改造前它在 `.ai-key` 块里显示当前公钥指纹，
现在只显示「验签密钥 · 已就绪 · `<keyId 前 8 位>`」，未就绪时直接拦住上传区
（连选包都不给选），并给一个跳去密钥管理页的按钮。判据由后端给（`ready` / `reason`），
前端不自己拼——文案单一来源在 `scaffold/src/utils/appImportMeta.ts` 的
`KEY_READINESS_TEXT` / `KEY_READINESS_HINT`，弹窗与密钥管理页共用。

🔴 `warnings` **只提示不拦截**：验签不受影响，而拦下来会让「私钥其实存好了、
只是忘了点确认」这种完全正常的情况导不进包。这个提示的正确用法是让人去点一下确认，
不是禁止他继续。

## 5. 审计与通知

### 5.1 审计

每次状态变更都写 `logAuditEvent`，`appId: 'admin'`：

| type | 时机 | details |
|---|---|---|
| `APP_IMPORT_KEY_GENERATED` | 生成成功 | keyId / fingerprint / reason / retiredKeyId / note |
| `APP_IMPORT_KEY_CONFIRMED` | 操作者确认已保存私钥 | keyId |
| `APP_IMPORT_KEY_RETIRED` | 显式退休 | keyId / reason |
| `APP_IMPORT_KEY_REVOKED` | 撤销 | keyId / reason |

🔴 这四个码与 `scaffold/src/utils/operLogSummary.ts` 的 `case` **逐字一致**。
改了一边不改另一边，操作日志里就只剩一行 `APP_IMPORT_KEY_GENERATED（未附带详情）`
——恰好是最需要看清的那几条。

审计写入失败**不影响业务结果**（与 `app-import.service.js:146-157` 同口径），
只 `process.emitWarning`。

### 5.2 通知：双通道，缺一不可

| 通道 | 实现 | 为什么需要它 |
|---|---|---|
| **邮件直发** | `framework/support/notice/services/email.js` 的 `sendTemplate()` | 安全事件必须**保证送达**，不能依赖后台是否配过路由 |
| **事件总线** | `emit('app_import.key.generated' / '.revoked', { userIds, … })` | 让通知中心能额外配站内信 / 更多渠道，且后台可改模板 |

🔴 **只走事件总线是不够的。** 通知域的投递预检看的是**路由表**
（`hasDeliverableRoute`：有 `enabled && autoExecute` 且渠道数组非空的行）。
后台没配路由 ⇒ 静默不发。安全通知静默漏发等于没做，所以邮件必须直发。

收件人 = **全部超管**（`iam_role.code = 'superadmin'` 且未软删、未过期的用户），
不是「当前操作者」。目的是让所有超管都知道密钥变了——包括没在场的那几个。

邮件正文只包含：动作、keyId、指纹、操作者、时间、IP、原因。
**绝不包含私钥或公钥全文**。

### 5.3 事件种子

在 `src/app/notice/constants.js` 的 `NOTICE_EVENTS` 里加：

- `app_import.key.generated`（生成）
- `app_import.key.revoked`（撤销）

两者 `tier: 'critical'`、`userConfigurable: false`、`personalChannelsAllowed: false`
——安全事件不允许个人在偏好里关掉。

🔴 它们归 `category: '系统类'`，因此**不进个人偏好页的 `lockedEvents`**
（那里只列 `用户个人类` 的必达事件）。收件人是全部超管，不是「我自己」，
摆进个人偏好只会让一个普通超管对着既改不了也不明白为什么要管的开关发懵；
这类事件在通知中心的「事件治理」里配。

只有 `generate` 与 `revoke` 会真的发通知：`retire` 由轮换流程内部完成，
已经在 `generate` 那一封里覆盖了。

## 6. 开发工具包分发

`GET /apps/import/dev-kit` 下发 `app-dev-kit.zip`，内容**直接取自仓库真实文件**：

```
app-dev-kit/
  README.md                         ← 打包教程 + 开发要求（生成时写入）
  package.json                      ← {"type":"module","dependencies":{"yauzl":"^3"}}
  scripts/app-bundle-sign.mjs       ← 仓库原文件
  src/framework/security/app-import/{zip,signature,verify,key-store}.js
  src/framework/config/{app-manifest,paths}.js
  example-app/                      ← 最小可导入应用模板（生成时写入）
    manifest.json
    config.js
    api/Demo/system.json
    api/Demo/v1/ping.js
```

清单 = `scripts/app-bundle-sign.mjs` 的 import 闭包，少一个就是 `ERR_MODULE_NOT_FOUND`。

### 为什么是「拷真实文件」而不是「另写一份独立脚本」

工具包里的签名逻辑必须与服务端验签逻辑**逐字一致**。另写一份独立脚本，
两边迟早漂移（改了一边忘了另一边），而漂移的表现是「本地签名成功、服务端验签失败」——
最难排查的一类问题。

保持相对路径不变，脚本里 `import '../src/framework/security/app-import/signature.js'`
在包里同样成立，所以**零改写**。用户 `npm i && node scripts/app-bundle-sign.mjs …` 即可。

### 工具包里没有 keygen

🔴 不含任何生成密钥的脚本。密钥**只能**由平台生成、私钥一次性下发。
塞一个 keygen 进包里，用户会照着跑出一对**平台根本不认**的公私钥，
然后卡在「验签失败」上——那种「工具包里有个能跑的脚本」，实际是给人挖坑。

### 打包器

仓库只有 `yauzl`（读），没有写 zip 的库。为不引入新依赖，新增一个最小 ZIP 写入器
（deflate + CRC32 + 中央目录，`zip-writer.js`）。

🔴 回环校验**用 `yauzl` 读回，不能用 `readBundleEntries()`**：后者是**应用安装包**专用
解析器，白名单只有 `app/api/models/migrations/web` + 根 `manifest.json/sig.json`，
拿它读工具包会报「顶层目录不在白名单: README.md」。「产出必须能被自家解析器读回」
这条只对安装包成立。

## 7. 前端入口

| 路由 | 页面 | 权限 |
|---|---|---|
| `system/app` | `apps` 列表（两个入口按钮：密钥管理 / 开发指南） | `admin:app:read` |
| `system/app/keys` | `views/system/AppKeys.vue` | 读用 `admin:app:read`，写动作页内再判 `admin:app:lifecycle` |
| `system/app/dev-guide` | `views/system/AppDevGuide.vue` | `admin:app:read` |

- 导入对话框（`AppImportDialog.vue`）的密钥块改为**就绪检查**，`ready:false` 时连上传区一起禁用；
  跳转意图用 `@open-keys` / `@open-guide` 交给父页（弹窗不持有 router，才能脱离路由单测）。
- 密钥管理页的生成流程是**两段式**：填原因 + 填私钥口令 → 过 `StepUpField` 二次验证 →
  换一次性 ticket → 调 `/keys/generate`；成功后同一弹窗内切换成「保存私钥」画面，
  且**遮罩点击不再关闭**（私钥在屏上时手滑一下就是永久丢失）。
- 🔴 口令没填完就**不能发验证码**：`StepUpField` 的 `:disabled` 含 `!passphraseReady`。
  发码是有成本的副作用（真的有邮件、真的占限流额度），不该在口令还没填对时就消耗掉。
- 🔴 私钥在屏上时，页面要主动清剪贴板：
  - 复制后 60 秒倒计时，到点**先比对内容再清**——剪贴板里已经不是那段私钥（用户去粘了别的）
    就什么都不做，无条件清空会把用户自己的东西弄丢；
  - 关弹窗 / 离开页面时**先拿住私钥文本再清剪贴板，最后才置空 `issued`**。
    顺序反了的话清理逻辑手里没有可比对的内容，等于放任私钥留在剪贴板里；
  - 另给一个显式的「清空剪贴板」按钮，覆盖浏览器拒绝 `readText` 的情况。
- 口令输入只出现在 `generate` 分支，`retire` / `revoke` 不受影响。
- 列表的「创建时间」列在天龄 ≥180 天时多显示一行 `已使用 N 天`（warn/stale 两档颜色），
  就绪状态条按 `warnings` 显示 `stale` 文案 —— 两处都读后端的 `ageLevel` / `warnings`，
  前端不判天数。
- 🔴 重复撤销返回 `CONFLICT`（409），不静默成功：撤销会触发「审计 + 给全部超管发安全邮件」，
  静默成功会让双击变成两封「私钥疑似泄露」的告警，而这类告警的代价是让人开始忽略告警。

## 8. 明确不做

- ❌ 不保存私钥（任何形式，包括加密暂存）。
- ❌ 不提供「再次下载私钥」。
- ❌ 不提供**明文私钥**这个下发分支（没有"可选加密"的开关，见 §3.4）。
- ❌ 不保存、不代理、不代填私钥口令。找回口令等同找回私钥，两件事都不存在。
- ❌ 不强制密钥有效期（只提示轮换：180 天 warn / 365 天 stale）。
- ❌ CLI 不接受命令行明文口令（只认 `--passphrase-file` 与环境变量）。
- ❌ 不允许删除密钥行（只 retired / revoked），否则审计断链。
- ❌ 不在导入对话框显示公钥内容。
- ❌ 不让密钥生成绕过邮箱验证（即使操作者是超管本人）。
- ❌ 不把密钥管理放进应用控制台（它属于平台，见 `app-console-integration.md §8.2`）。
- ❌ 不提供「手工放置公钥」这条兼容路（平台不掌握私钥 ⇒ 永远无法轮换）。

# app-bundle-example：签名导入示例包 {#app-bundle-example}

✅ 已落地。一个可直接改、可直接上传的最小 app 包，配套 [`app-bundle.md`](../app-bundle.md) 使用。

## 这个包里有什么

```
app-bundle-example/
├── manifest.json                          # 应用清单（appId / version / apiSystems）
├── app/demoapp/config.js                  # 应用配置
├── api/Demo/system.json                   # 路由域配置
├── api/Demo/v1/notes.js                   # 一条最小路由
├── models/demoapp/DemoNote.js             # 一个 Sequelize 模型
├── migrations/demoapp/20261204000001-…    # 建表迁移（up / down）
├── build.mjs                              # 零依赖打包脚本（STORE 模式 zip）
├── demo-public-key.json                   # 演示公钥配置片段
└── dist/
    ├── demoapp.zip                        # 最终上传包（已含 sig.json）
    └── sig.json                           # 签名文件（打包时会被放进 zip 根）
```

## 直接试：导入这个示例

1. 把 [`demo-public-key.json`](./demo-public-key.json) 的内容合并进
   `data/app-import/public-keys.json`（平台侧验签公钥，热更免重启）。
2. 后台「系统 → 应用管理 → 导入应用」上传 `dist/demoapp.zip`。
3. 校验报告确认 `appId=demoapp`、`version=1`、四类目录齐全后，手打 `demoapp`，
   走二次验证，执行导入。
4. **冷重启**服务，新 app 才会被 loader 加载进内存。

::: warning 演示密钥只能联调
`demo-public-key.json` 对应的私钥未随仓库分发，所以这个包可以验证通过、可以导入，
但你**改不了代码后重新签名**。真要做自己的 app，按下面的流程自己生成密钥对。
:::

## 改成自己的 app

1. 改 `manifest.json`：`appId`、`name`、`version: 1`、`apiSystems`；`builtin` 必须保持 `false`。
2. 改目录名，三处要对齐：
   - `app/<appId>/`、`models/<appId>/`、`migrations/<appId>/` 的第一层目录名 = `appId`；
   - `api/<system>/` 的第一层目录名 = `manifest.apiSystems` 里的值（本例是 `Demo`）。
3. 改迁移文件名的时间戳前缀与内容（格式 `YYYYMMDDHHMMSS-描述.js`），`down` 必须能回滚 `up`。
4. 代码写法与直接放进 `src/` 完全一致，详见
   [应用模块开发](../app-module.md) / [数据模型](../models.md) / [API 路由](../api-routes.md) /
   [数据库迁移](../migrations.md)。

## 出包三步

在仓库根执行；`<keyId>` 和私钥路径来自 `keygen` 的输出：

```bash
# ① 平台方生成密钥对（一次即可，私钥离线保管）
node scripts/app-bundle-keygen.mjs --out <密钥目录>

# ② 开发者：先打待签名包 → 签名 → 再打一次把 sig.json 放进包
node docs/development/app-bundle-example/build.mjs
node scripts/app-bundle-sign.mjs \
  docs/development/app-bundle-example/dist/demoapp.zip \
  --key <密钥目录>/private.pem \
  --out docs/development/app-bundle-example/dist/sig.json \
  --key-id <keyId>
node docs/development/app-bundle-example/build.mjs
```

`build.mjs` 检测到 `dist/sig.json` 存在就会把它打进 zip 根目录。摘要计算排除了
`sig.json` 自身，所以第二次打包不会让签名失效。

## 本包的验证记录

真实 `verifyBundle()` 对这个 `dist/demoapp.zip` 的校验结果：

- `ok: true`，`errors: []`，`warnings: []`
- `signature.valid: true`，`keyId: 0696c01502d14e61`
- `sha256: c6f125da3064b0a8870d68bf2a73349161ab585511a9421801b1ff259d67217b`
- 四类文件：`app/config.js`、`api/Demo/system.json` + `api/Demo/v1/notes.js`、
  `models/DemoNote.js`、`migrations/20261204000001-create-demoapp-note.js`

# app-bundle-example：签名导入示例包 {#app-bundle-example}

一个可直接改、可直接上传的最小 app 包模板，配套 [`app-bundle.md`](../app-bundle.md) 使用。

## 这个包里有什么

```
app-bundle-example/
├── manifest.json                          # 应用清单（appId / version / apiSystems）
├── app/demoapp/config.js                  # 应用配置
├── api/Demo/system.json                   # 路由域配置
├── api/Demo/v1/notes.js                   # 一条最小路由
├── models/demoapp/DemoNote.js             # 一个 Sequelize 模型
├── migrations/demoapp/20261204000001-…    # 建表迁移（up / down）
└── build.mjs                              # 零依赖打包脚本（STORE 模式 zip）
```

::: tip 这里是模板，不是「已签名成品」
**不附带**已签名的 zip，也**不附带**任何公钥 / 私钥文件。签名必须用你自己平台上那一把私钥 ——
平台只认它自己生成的密钥（见 `app-bundle.md §4.2`）。随仓库分发一个「别人私钥签的包」
既导不进去，又会让人以为签名这一步可以跳过。
:::

## 先备好密钥（只有一条路）

1. 超管登录后台 →「系统 → 应用管理 → 应用签名密钥」→ 点生成，过邮箱验证码二次验证。
2. 弹出画面里**保存私钥**（存成 `private.pem`），并记下 `keyId`。这一次关掉就再也没有了。
3. 密钥没就绪时，导入页的上传区是灰的、`GET /apps/import/keys/status` 返回
   `ready:false` / `reason:'no-key'` —— 这是全新部署的**默认状态**，不是故障。

## 出包三步

在仓库根执行：

```bash
# ① 先打待签名包
node docs/development/app-bundle-example/build.mjs

# ② 用后台给你的私钥签名（<keyId> 来自生成画面）
node scripts/app-bundle-sign.mjs \
  docs/development/app-bundle-example/dist/demoapp.zip \
  --key ./private.pem \
  --out docs/development/app-bundle-example/dist/sig.json \
  --key-id <keyId>

# ③ 再打一次，把 sig.json 放进 zip 根
node docs/development/app-bundle-example/build.mjs
```

`build.mjs` 检测到 `dist/sig.json` 存在就会把它打进 zip 根目录。摘要计算排除了
`sig.json` 自身，所以第二次打包不会让签名失效。

## 导入

1. 后台「系统 → 应用管理 → 导入应用」上传 `dist/demoapp.zip`。
2. 校验报告确认 `appId=demoapp`、`version=1`、四类目录齐全后，手打 `demoapp`，
   走二次验证，执行导入。
3. **冷重启**服务，新 app 才会被 loader 加载进内存。

## 改成自己的 app

1. 改 `manifest.json`：`appId`、`name`、`version: 1`、`apiSystems`；`builtin` 必须保持 `false`。
2. 改目录名，三处要对齐：
   - `app/<appId>/`、`models/<appId>/`、`migrations/<appId>/` 的第一层目录名 = `appId`；
   - `api/<system>/` 的第一层目录名 = `manifest.apiSystems` 里的值（本例是 `Demo`）。
3. 改迁移文件名的时间戳前缀与内容（格式 `YYYYMMDDHHMMSS-描述.js`），`down` 必须能回滚 `up`。
4. 代码写法与直接放进 `src/` 完全一致，详见
   [应用模块开发](../app-module.md) / [数据模型](../models.md) / [API 路由](../api-routes.md) /
   [数据库迁移](../migrations.md)。

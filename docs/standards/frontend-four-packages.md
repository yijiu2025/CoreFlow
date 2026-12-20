# 前端应用四件套接入规范

> 适用范围：CoreFlow 生态里**所有新建前端应用**（SPA / 多页挑战页），包括但不限于
> vault、oauth21、admin、firewall、posecraft。
> 最后更新：2026-12-20

## 1. 四件套是什么

新开发前端应用时，以下 4 个共享包**必须全部接入**（各司其职，缺一不可）：

| 包 | npm | 仓库 | 职责 | 接入方式 |
| --- | --- | --- | --- | --- |
| **skinsuite** | [skinsuite](https://www.npmjs.com/package/skinsuite) | [yijiu2025/theme](https://github.com/yijiu2025/theme) | 主题内核：多主题 / 多版式、令牌化配色、CSS 变量 token 安全校验、`virtual:theme` 扫描插件 | alias + Vite 插件 |
| **wb-logkit** | [wb-logkit](https://www.npmjs.com/package/wb-logkit) | [yijiu2025/log](https://github.com/yijiu2025/log) | 统一日志：分级、模块级配置、脱敏、requestId、文件滚动（Node）/ 控制台降级（浏览器） | alias |
| **stable-deviceid** | [stable-deviceid](https://www.npmjs.com/package/stable-deviceid) | [yijiu2025/deviceid](https://github.com/yijiu2025/deviceid) | 设备身份：结构化稳定设备 ID（生成/校验/自愈）、SSO 跨 origin 归一、axios 一站式接入 | alias + axios 装配 |
| **challenge-client** | [challenge-client](https://www.npmjs.com/package/challenge-client) | [yijiu2025/challenge-client](https://github.com/yijiu2025/challenge-client) | 人机挑战：PoW 求解、issue/verify、状态机、挑战卡片 UI（428 自解） | alias + 独立 challenge.html 入口 |

四件套在 CoreFlow 主库里全部以 **submodule** 挂载（`.gitmodules`），仓库归属各自独立；
消费方一律**源码直供**（见 §3），submodule 只是让 monorepo checkout 自洽。

## 2. 为什么必须接入

- **skinsuite**：不接 → 没有主题/版式体系，配色硬编码，浅深模式无法自适应；
- **wb-logkit**：不接 → 日志格式散乱、无脱敏、无 requestId，排障时拼不出链路；
- **stable-deviceid**：不接 → 会话绑定缺少设备维度，风控（IP + 指纹 + 设备 ID）无法闭环；
- **challenge-client**：不接 → 被防火墙 428 拦截的用户无法自解，只能人工放行。

## 3. 接入方式：双形态源码直供（对齐 oauth21/vault）

**单一来源**：每个应用建 `config/aliases.ts`（参考 `vault/config/aliases.ts`、
`oauth21/config/aliases.ts`），vite.config 消费它。规则：

1. **本地形态**（仓内有 `packages/<包>/`）：alias 指向 `packages/<包>/src/...` ——
   改包源码即时生效，用于调试最新版；
2. **纯 npm 形态**（packages/ 不存在，CI / 独立部署）：`existsSync` 探不到就回落
   `node_modules/<pkg>/...`（skinsuite / wb-logkit / challenge-client 的 `files` 带
   `src`，源码随包发布；stable-deviceid 只发 dist，自然回落标准解析）；
3. **package.json 只声明 npm 版本号**（lockfile / 供应链审计成立），运行期真伪以
   aliases 为准；
4. 🔴 **子路径 alias 排在父路径之前**（Vite 前缀匹配，`skinsuite` 在前会吃掉
   `skinsuite/vue`）；
5. 🔴 **`vue` 钉到宿主安装的那份**（防止本地包自带 vue 形成双份声明 → pinia
   RefSymbol 不认）；
6. 🔴 **探不到的 alias 不注册**（alias 键在、文件不存在 = `Failed to resolve
   import`，不会自动回落）。

tsconfig `paths` 手抄对照（静态 JSON 无法求值 TS 模块，唯一无法消除的重复）。

## 4. 各包的装配要点

### skinsuite

- vite.config 挂 `themeAssets({ eagerPages: ['shell', 'library'] })` 插件；
- `VITE_THEME_DIR` 指向主题目录（缺省 `src/theme`）；
- 首屏页（shell / library）进 `eagerPages`，其余页面走路由懒加载 chunk。

### wb-logkit

- 全局以 `createLogger('<app>:<module>')` 取记录器，不裸用 console；
- Node 侧文件滚动、浏览器侧控制台降级由库自动处理。

### stable-deviceid

- 应用初始化早期装配 `setupDeviceId`（含 axios 接入：响应头身份同步）；
- 每个应用用**独立会话 cookie 名**（`sid_<appId>`），不跨应用共享。

### challenge-client

- 🔴 挑战页是**独立构建入口**（`challenge.html`），不是 SPA 深链路由——主应用
  启动即请求业务接口会立刻撞 428 自我打死；
- vite build `rollupOptions.input` 里双入口（main + challenge）；
- 挑战页与主应用共享同一份 `challenge-client` 逻辑（卡片 UI、重试状态机）。

## 5. 新应用接入清单（checklist）

- [ ] `config/aliases.ts` 建好（四件套 + `@` + `vue` 钉宿主），vite.config 消费；
- [ ] tsconfig `paths` 手抄对照；
- [ ] package.json 声明四件套 npm 版本号；
- [ ] skinsuite 主题目录 + `themeAssets` 插件挂好；
- [ ] wb-logkit 记录器替换裸 console；
- [ ] stable-deviceid 装配（独立 `sid_<appId>`）；
- [ ] challenge.html 独立入口 + challenge-client 接入；
- [ ] vite dev 代理：`/api`、`/auth`、`/user`（头像）、`/vault-live`（如需 HTML 预览）按需配置；
- [ ] 构建产物部署到后端 `webapps/<app>/`（后端注入 `<base href="/<app>/">`）。

## 6. 版本与发布

- 四件套各自独立仓独立发版：改了包源码要在**包自己的仓库**提交 + push；
- 发 npm：推 tag（`v*`）触发各仓 `release-npm.yml`（Trusted Publishing / OIDC，
  仓库里不放 token；首次需在 npmjs.com 给包配 Trusted Publisher）；
- 宿主应用的 `package.json` 版本号随手 bump（^ 区间即可），保证 lockfile 审计说得通。

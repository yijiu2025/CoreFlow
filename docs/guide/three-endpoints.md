# 三端一键联调（后端 + oauth21 + 管理前端）

> 状态：✅ 已落地 —— `npm run dev:all` / `dev:all:down` / `dev:all:status`（脚本 `scripts/dev-all.mjs`）

本仓的开发形态是**三个进程**：后端 API、oauth21 登录页、管理前端（scaffold）。
三者各跑各的 dev server，Cookie 靠 `*.localhost` 按 host 隔离。本文把启动、停止、
排错与生产部署一次讲清。

## 三端一览

| 端 | 目录 | 端口 | 启动命令 | 说明 |
| --- | --- | --- | --- | --- |
| 后端 API | 仓库根 | `3000` | `npm run dev` | Fastify；Redis 可选、MySQL 必填 |
| oauth21 登录 | `oauth21/` | `5174` | `npm run dev`（目录内） | SSO 登录页，被 iframe 嵌入 |
| 管理前端 | `scaffold/` | `5175` | `npm run dev --prefix scaffold` | Console 后台，依赖 oauth21 登录 |

```
浏览器
  ├─ admin.localhost:5175 ──SPA──▶ /admin/*、/notice/* … ──vite proxy──▶ :3000
  │        └─ iframe ──▶ oauth.localhost:5174/mini-login
  └─ oauth.localhost:5174 ──vite proxy──▶ /oauth2.1/* /api/* … ──▶ :3000
```

## 一键启动

```bash
# 前置：Node >= 24、依赖已装、.env 已配、迁移已跑（见下方「前置条件」）
npm run dev:all            # 起三端（已在跑的自动跳过）

npm run dev:all:status     # 查三端是否就绪（退出码 0 = 全就绪）
npm run dev:all:down       # 全停（按记录的 pid 连进程树停，幂等）
```

启动后访问：

- 后端：`http://localhost:3000`（`curl /v1/health/live` 应为 200）
- oauth21：`http://oauth.localhost:5174`
- 管理前端：`http://admin.localhost:5175`

三端日志分别写到 `.tmp/dev-all/{backend,oauth21,scaffold}.log`，命令返回后可关终端窗口
（进程 detached，继续存活）。

### 为什么必须用 `*.localhost`，不能用 `localhost:端口`

**Cookie 只按 host 划分，端口不参与**（RFC 6265）。三个 dev server 都用 `localhost` 时
共享同一个 `sid`：在 oauth21 登录会顶掉管理前端的会话，表现为「登录完一进后台就掉线」。
`oauth.localhost` / `admin.localhost` 都解析到 `127.0.0.1`，无需改 hosts，Cookie 却按 host
天然隔离。

若生产必须同 host，可打开按应用分名的 sid（`cookieScopedByApp: true`，见
[快速上手](./quick-start#多应用本地联调会话隔离)）；本地仍建议用不同 hostname。

### 前置条件

```bash
node -v                         # 必须 >= 24（.nvmrc / package.json engines）
npm install                     # 后端 + workspaces
npm install --prefix oauth21    # oauth21 不在 workspaces 内
npm install --prefix scaffold   # scaffold 不在 workspaces 内
cp .env.example .env            # 改 DB / 三处密钥
npm run migrate                 # 建表
npm run setup:admin             # 首次建超级管理员
```

`:warning:` `npm run dev:all` **不自动装依赖、不自动迁移** —— 这两件事不可逆且耗时，
必须人显式做。脚本只做前置检查：Node 版本、三端目录的 `node_modules`、端口状态。

### 端口被占时的行为

| 状态 | 脚本行为 |
| --- | --- |
| 端口已有 HTTP 服务 | 跳过该端（不杀别人的进程），其余照常起 |
| 端口被占但不是 HTTP | 报错退出 —— 先腾地方，vite 只会 `EADDRINUSE` |
| 端口空闲 | 起服务，等 HTTP 200 就绪（最多 120s，冷缓存够用） |

`down` 只停 `dev:all` 自己记录的 pid，不会误杀手工启动的其它服务。

## 登录链路（联调时出问题先看这里）

```
admin.localhost:5175 /login
  → iframe 加载 oauth.localhost:5174/mini-login
  → 校验 event.origin + event.source（双校验，缺一不可）
  → SSO_READY（关加载态）
  → LOGIN_SUCCESS → adoptDeviceId(deviceId)
  → POST /auth/v1/bind-session（换 sid/sid_r Cookie）
  → GET /admin/v1/session/me + /session/routes
  → 跳 redirect 或 /dashboard
```

🔴 顺序不可颠倒：**先 `adoptDeviceId` 再 `bind-session`**，否则登录基准指纹与后续请求
不一致，触发「设备环境变更」风控（403 + 人机验证）。

## 联调前该跑哪些测试

| 端 | 命令 | 覆盖 |
| --- | --- | --- |
| 后端 | `npm test` | 260 个测试文件 / 约 2800 用例（权限、防火墙、通知、迁移、守卫…） |
| 后端静态关卡 | `npm run verify:all` | 队列原子性 / 锁互斥 / 守卫同步 / 文档链接 |
| oauth21 单测 | `npm test --prefix oauth21` | Vitest 单测 |
| oauth21 静态门禁 | `node e2e/verify-all.mjs --only static`（目录内） | 12 组：别名单一来源 / 主题目录 / 环境四文件 / 包体积… |
| 管理前端单测 | `npm test --prefix scaffold` | Vitest（权限匹配 / 列表状态 / i18n） |
| 管理前端类型与样式 | `npm run typecheck --prefix scaffold` | 8 道守卫（含样式基线） |
| 主题库 | `npm test --prefix packages/theme-core` | 内核测试 |

详见 [测试策略与发布就绪度](./testing-strategy)。

## 生产部署：oauth21 要不要打包进后端？

**结论：不要。** 生产把两个前端各自 build 成静态站点，交给 nginx 按域名分流；后端只做 API。

原因：

1. 后端 `public/` 是**用户上传的公开资源目录**（头像 / 作品图 / logo），不是站点根目录；
   把 SPA 塞进去会和上传物混在一起，清理脚本也不敢动它。
2. 后端没有 SPA history 回退（无 `setNotFoundHandler`），直接访问 `/login` 会 404。
   要支持就得往后端加一套静态回退逻辑，等于让 Node 伺候静态文件，收益为零。
3. oauth21 与管理前端必须**分 host**（见上文 Cookie 规则），塞进同一个后端 origin 反而
   把这条边界抹掉。
4. 两个前端的 Vite `base` 都是 `/`，同域挂不同路径会让 `/assets/*` 互相覆盖。

```bash
npm run build:web
# → dist-web/oauth21/   部署为 oauth.<域> 站点根
# → dist-web/scaffold/  部署为 admin.<域> 站点根
```

nginx 片段见 `deployment/nginx/full-stack.conf.example`（含 SPA 回退、静态长缓存、
API 反代与真实 IP 透传）。后端的 Docker 编排仍按 `docs/deployment/docker.md` 跑，
两个前端静态站点独立发布。

::: tip 什么时候才考虑把前端塞进后端
只有单机 demo / 离线内网这种「一个进程搞定」的场景才值得。那时需要同时补：
SPA 回退、静态资源缓存策略、`public/` 与上传物隔离 —— 成本比多起一个 nginx 高。
:::

## 相关文档

- [快速上手](./quick-start) —— 后端安装、环境、迁移、超级管理员
- [项目结构](./project-structure) —— 目录分层
- [Docker 部署](../deployment/docker) —— 后端 + MySQL + Redis 编排

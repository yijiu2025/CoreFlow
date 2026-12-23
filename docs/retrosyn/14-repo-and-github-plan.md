# 14 · 根仓库结构（E:\retrosyn）、开发 Skill 与 GitHub 计划

> 📐 设计稿·未实现（2026-12-23 更新）。用户决定：新建根仓库 `E:\retrosyn`，里面分别建立**前端、模型后端、后端**；
> 后端从现有 CoreFlow 复制相关文件到 `backend/`，支持独立部署。

## 1. 根仓库 `E:\retrosyn`

```
E:\retrosyn/                    # 根仓库（git init，main）
├─ README.md                    # 总说明
├─ .gitignore / .gitattributes / .editorconfig / .prettierrc.json
├─ docs/
│  ├─ README.md                 # 文档总入口
│  └─ retrosyn/                 # 本设计文档（01–14）
├─ frontend/                    # 前端（待初始化；原 retrosyn-web）
│  └─ README.md
├─ model-backend/               # 模型提供后端（待初始化；原 retrosyn-infer）
│  └─ README.md
└─ backend/                     # 服务器后端（已从 CoreFlow 复制基础工程，可独立部署）
   ├─ index.js / src/ / migrations/ / scripts/
   ├─ package.json / jest.config.js / eslint.config.js / jsconfig.json
   ├─ Dockerfile / docker-compose.yml / docker/ / deployment/
   ├─ .env.example / .env.docker.example / .env（本地自建，不入库）
   ├─ data/ logs/ public/ storage/（运行期目录，仅 .gitkeep 入库）
   └─ packages/challenge-client/（测试依赖）
```

### 1.1 后端复制范围（已执行）

- 已复制：`index.js`、`src/`、`migrations/`、`scripts/` 后端子集、`docker/`、`deployment/`、
  `Dockerfile`、`.dockerignore`、`docker-compose.yml`、`package.json`、`jest.config.js`、`eslint.config.js`、
  `jsconfig.json`、`.env.example`、`.env.docker.example`、`.editorconfig`、`.gitattributes`、`.prettierrc.json`、
  `.prettierignore`、`.gitignore`、`LICENSE`、`packages/challenge-client/`。
- 未复制：`.env` / `.env.production`（含密钥）、`node_modules/`、`.git/`、`oauth21/`、`vault/`、`scaffold/`、
  `docs/`（设计文档在根 `docs/retrosyn/`）、`webapps/`、`public/`/`storage/` 运行期数据、`scripts/vault`（12M 前端构建数据）。
- 已清理：`backend/package.json` 改为 `retrosyn-backend` 独立包（移除 workspaces/前端/文档脚本/无用 devDeps）；
  删除旧 `package-lock.json`（待首次 `npm install` 重新生成）；移除 `packages/challenge-client/.git`。
- 待办：按 [08](./08-backend-structure.md) 在 `backend/src/app/retrosyn`、`backend/src/api/retrosyn`、
  `backend/src/models/retrosyn`、`backend/migrations/retrosyn` 新增 `retrosyn` 模块；按 skill 走需求/KX 与 CI。

### 1.2 运行方式

```bash
cd E:\retrosyn\backend
cp .env.example .env
npm install
npm run migrate
npm run setup:admin
npm run dev            # http://127.0.0.1:3000
```

独立部署：`backend/Dockerfile` + `backend/docker-compose.yml` + `backend/.env.docker.example` 可直接构建运行。

## 2. 三个开发物边界

| 目录 | 定位 | 技术栈 | 状态 |
| --- | --- | --- | --- |
| `frontend/` | 前端（手机端为主 + 电脑大屏；PWA + Tauri 2 Android；同逻辑按断点适配） | Vue 3.5 + TS + Vite + Pinia + LiquidGlass-Vue + SQLite/FTS5 + Tauri 2 | 待初始化 |
| `model-backend/` | 模型提供后端（多用户；官方/自建/社区 Provider） | Python 3.9 + FastAPI + RetroChimera/syntheseus/RDKit + Docker + `/admin` + `--connect` | 待初始化 |
| `backend/` | 服务器后端（认证/PBAC/项目/路线/步骤/实验/笔记/消息/同步/LLM/Provider 中心） | Fastify 5 + Sequelize 6 + MySQL + Redis | 基础工程已复制 |

- 边界：前端只调 `backend` 对外 API；`backend` 调 `model-backend`（内网/自定义/社区 Provider）；`model-backend` 不存业务数据、不接触用户 LLM key。

## 3. 前端双端形态（同一套逻辑）

| 断点 | 布局 | 交互 |
| --- | --- | --- |
| 手机 `<768px` | 底部 4 Tab（项目/笔记/工具/我的）、单列、GlassSheet 抽屉 | 触摸、横屏画布、相机拍照、下拉刷新 |
| 平板 `768–1199px` | 双栏（项目列表 + 详情）、侧栏可展开 | 侧栏/分栏 |
| 桌面 `≥1200px` | 左侧侧边导航（替代底部 Tab）+ 顶栏；项目/路线主从双栏；宽投料表/画布 | 鼠标悬浮/右键、键盘快捷键、拖拽、多列 |

- 共用路由/Store/API/SQLite/同步逻辑；仅布局与交互细节按断点调整。桌面端可选 Tauri 桌面壳或 PWA。

## 4. 开发 Skill（已读取，必须遵守）

`C:\Users\22701\Desktop\nodeServers\.claude\skills\fullstack-rules`（v2.14.0）：

- **固定执行顺序**：外部 API 先 curl → 写后端路由 → curl 验证 → 写前端 → 全链路验证；禁止假数据/半截功能。
- **新项目/新 App**：先需求文档（`guide/requirements.md`）→ 多轮确认 → KX 架构文件（`.kx`）→ 用户确认 → 开发。
- **前端**：feature-first（F1–F5）；图标 `lucide-vue-next`，禁止 emoji；UI D1–D7（少标签、单主色、无渐变、≤4 字号、8px 间距、不卡片套卡片、无假数据、Linear 风格）。
  - **用户指定例外**：LiquidGlass-Vue 液态玻璃壳层/动态彩色背景优先（覆盖 D2 仅限壳层/空态；内容/表格/画布仍守 D1/D3–D7）。
- **代码**：单文件 ≤1000 行；一个文件一个模块；函数文档注释；精简中文注释；错误不吞噬；统一 JSON 信封；分页/流式除外。
- **Git**：`main` 唯一长期分支 + `feature|hotfix|docs|chore/*` 短支线；Conventional Commits 中文；合并即删支线；LF 强制；不提交 `.env`/密钥。
- **测试/CI**：真实 import 被测代码；每仓/根 `.github/workflows/ci.yml` 唯一门禁入口 + 共享门禁 + 专属关卡；docs 两级入口。
- **验证**：curl 验证 API（状态码+结构+边界）；前端 loading/empty/error/disabled；重型库懒加载；`vue-tsc -b`。

## 5. GitHub 初始化计划（开始开发时执行）

- 用户已确认原则：**等开始开发时再建 GitHub 仓库**；当前只准备本地根仓库 `E:\retrosyn` 与目录。
- 方案：根仓 GitHub 仓库名建议 **`retrosyn`**（Public）；三目录同仓跟踪。若后续需要独立仓，可把
  `frontend/`、`model-backend/`、`backend/` 拆成 `retrosyn-web` / `retrosyn-infer` / `retrosyn-backend`（重新 `git init` 并保留各自历史）。
- 建仓步骤：
  1. 确认 GitHub 凭据（本机无 `gh` CLI，用 git credential manager / HTTPS remote；不打印/不提交 token）。
  2. 创建 Public 空仓 `retrosyn`（不自动生成 README/.gitignore/LICENSE）；本地 `E:\retrosyn` 设 `origin`。
  3. 首推 `main`；各目录按 skill 建 `guide/requirements.md` + KX 架构文件、`docs/README.md`、`.gitignore`、`.gitattributes`。
  4. 接入 CI：`backend` 用 Python/Node 后端门禁（lint/test/verify）；`frontend` 按 `ci-conventions.md` 分发 `ci-quality.yml` + `ci.yml`；`model-backend` 用 Python CI（ruff + pytest + smoke 可选）。
  5. 分支流程：`feature/*` → PR → CI 绿 → 合并 → 删支线；提交信息中文 Conventional Commits；tag 发版。
- 注意：`backend/` 已复制基础工程；首次 `npm install` 后生成 `backend/package-lock.json` 再提交。

## 6. 分仓/目录开发顺序

1. **P0**：页面/交互评审 + 根仓库骨架（已建）。
2. **P1 / backend**：`retrosyn` 模块（数据/API/同步/Provider 中心）。
3. **P2 / model-backend**：`retrosyn-infer`（RSIP + 多用户 + 模型生命周期 + `/admin` + `--connect`）。
4. **P3–P7 / frontend**：前端基座、页面（先手机后桌面）、投料表/实验/TLC、笔记/消息/搜索、LLM/识别、Provider 节点页。
5. **P8–P9**：联调、Android 打包、安全加固、发布。

## 7. GitHub 仓库（2026-12-23 已创建并推送）

| 本地目录 | GitHub 仓库（Public） | 状态 |
| --- | --- | --- |
| `E:\retrosyn`（根仓库，仅文档/README） | https://github.com/yijiu2025/retrosyn | main 已推送 |
| `E:\retrosyn\frontend` | https://github.com/yijiu2025/retrosyn-web | main 已推送（初始骨架） |
| `E:\retrosyn\model-backend` | https://github.com/yijiu2025/retrosyn-infer | main 已推送（初始骨架） |
| `E:\retrosyn\backend` | https://github.com/yijiu2025/retrosyn-backend | main 已推送（CoreFlow 后端复制 + 清理 vault） |

- 四个目录各自独立 git 仓库（根仓库 `.gitignore` 忽略三个子目录）；后续各仓独立提交/推送/发版。

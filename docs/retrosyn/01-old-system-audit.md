# 01 · 旧系统分析报告

> 📐 设计稿·未实现。核对对象：旧后端 `F:\retrochimera`、旧前端 `C:\Users\22701\Desktop\开发其他文件\retroweb`、当前 CoreFlow 仓库（含残留 `migrations/retroweb` 与 5 张空表）。
> 目的：保留真正有价值的部分，避免把旧问题带进新项目。

## 1. 旧系统组成

| 层 | 旧实现 | 关键事实 |
| --- | --- | --- |
| 模型 | Microsoft RetroChimera（vendored 在 `core/`） | Python 3.9.7 + torch 2.2.2 + PyG + syntheseus 0.8 + RDKit 2023.9.6 + rdchiral；RTX 4070 实测 |
| 权重 | `models/` 约 9GB | pistachio 4.2GB（主推）、uspto50k 0.3GB（基准/较弱）、uspto_full 4.6GB、forwardchimera 0.8GB（可行性过滤） |
| 推理服务 | Flask API `:8000` + 常驻模型进程 `:8001` | 4 个规则子进程约 18GB 内存；模型加载 40–90 秒；job 存内存（上限 200 条，重启即失） |
| API 能力 | `/api/models`、`/api/load`、`/api/forward/load`、`/api/predict`、`/api/search`、`/api/jobs*`、`/api/parse`、`/api/depict`、`/api/substance`、`/api/llm/*`、`/api/feedback`、`/api/model-service/*` | Flask `app.py` 1740 行；LLM 配置为服务端全局一份 `web/llm_settings.json` |
| 前端 | Vue 3.5 + TypeScript + Vite + Pinia + Element Plus + Ketcher 3.14 + RDKit WASM + smiles-drawer | 四页签：目标分析 / 逆合成树 / 路线网络 / 步骤详情；桌面优先；登录走 oauth21 iframe SSO |
| 前端体量 | `stores/workspace.ts` 曾 3057 行；`RunParams.vue` 2580 行、`RouteCanvas.vue` 1979、`StepAnalysis.vue` 1809、`TargetInput.vue` 1111 | Ketcher 约 16MB、RDKit WASM 约 7.4MB，虽懒加载但移动端仍重 |
| 数据 | 最初 localStorage（任务上限 10、历史 30）；后规划 Node 中转 | 当前 CoreFlow 中 `src/app/retroweb`、`src/models/retroweb`、`src/api/retroweb` 已于 `8faae1435`（2026-11-21）移除；`migrations/retroweb` 与 5 张表仍在，当前全空 |
| 桌面打包 | PyInstaller 启动壳 + 便携 Python 3.9 + 前端 dist | CPU 版解压 1.74GB / GPU 版约 4GB；7z 233MB / 1.3–1.6GB；模型另下；仅 Windows |

## 2. 旧系统做得好的地方（保留）

1. **模型服务与 API 进程分离**：重启 API 不重载模型，模型可常驻。
2. **任务中心（job）**：长任务异步化，带阶段、日志、进度、取消。
3. **领域模型清晰**：任务（目标 + 路线树）、方案（多路线对照）、步骤、单步 vs 多步语义。
4. **LLM 分析模块化**：12 个模块（summary / mechanism / order / conditions / workup / outcome / byproducts / lcms / nmr / tlc / safety / toxicity），并坚持「RDKit 算确定性数值，LLM 只做经验解读」。
5. **已有 Node 中转规划**：任务/方案/job 落库、用户绑定、配额、LLM key 加密、job stale 状态等思路可直接继承。
6. **模型运行时解耦**：`model_runtime.py` 与 Flask 无关，模型表/搜索逻辑单一来源。

## 3. 为什么「不太行」（根因）

| # | 根因 | 表现 |
| --- | --- | --- |
| 1 | **本地重型运行时** | 便携 Python + torch + CUDA + 9GB 模型；安装包大、启动慢、内存高、仅 Windows 桌面，手机完全不可行 |
| 2 | **前端桌面优先** | 大屏四页签 + 左右栏 + 鼠标/ChemDraw 工作流；无移动断点；超大组件与 store；移动端交互/性能都吃力 |
| 3 | **数据与认证割裂** | localStorage → 服务端反复切换；Node retroweb 模块后来被整体移除；Python job 存内存；LLM key 全站共享；旧配额判定 `Array.isArray(perms)` 恒 false |
| 4 | **工程化不足** | 前后端契约缺自动化测试；Flask 单文件偏大；打包脚本复杂、依赖环境敏感 |
| 5 | **范围铺得太宽** | 单步、多步、路线网络、步骤编辑、LLM 12 模块、物质查询、反馈学习、模型管理同时做，没有移动 MVP 分层 |

## 4. 新需求相对旧系统的缺口

| 新需求 | 旧系统状况 | 结论 |
| --- | --- | --- |
| 手机端使用 | 无 | 移动优先重写前端 + Tauri 2 Android |
| 离线可用 | 无（强依赖本地后端） | 本地 SQLite + 离线优先同步；远程分析不可用时本地功能照常 |
| 手机本地大量数据 | 仅 localStorage 小容量 | 重新设计本地存储（SQLite + 文件目录 + 附件） |
| 手动编辑路线 | 旧前端以模型展开为主，编辑能力有限 | 新增路线编辑模式与手动步骤/方案 |
| 实验记录 | 无 | 新增完整实验记录模块（含附件、投料表、表征数据） |
| GPU 在云端 / 本地自部署 / 用户自定义 API | 仅本机 Python | 推理服务协议化、可配置推理源（官方 / 自建 / 自定义 API） |
| 多用户 / 配额 / 分享 / 会员 | 规划过但模块被移除 | 在 CoreFlow 重建 `retrosyn` 应用模块，沿用 oauth21 + PBAC |
| 仅 Android | 仅 Windows 桌面 | PWA + Tauri 2 Android，不做 iOS |

## 5. 可复用资产清单

| 资产 | 位置 | 复用方式 |
| --- | --- | --- |
| RetroChimera 源码 | `F:\retrochimera\core`（v1.3.0 vendored） | 直接作为 `retrosyn-infer` 的依赖/子目录，不重写 |
| 模型运行时逻辑 | `F:\retrochimera\web\model_runtime.py`、`model_server.py`、`jobhub.py` | 重构为 FastAPI 服务与常驻模型进程；模型表/搜索参数单一来源保留 |
| CDXML/结构解析细节 | `F:\retrochimera\web\app.py` 中 parse/depict、RDKit 版本要点 | 迁入 `chem_toolkit.py`，补测试 |
| LLM 分析模块与提示词原则 | `F:\retrochimera\web\llm_prompts.py`、`llm_stream.py` | 迁入 Node 的 `llm-prompt.service.js` / `llm-stream.service.js`；12 模块后续按界面需要启用 |
| 领域概念与界面信息 | 旧前端 views/components、使用说明 | 作为功能对照，不复制桌面布局与超大组件 |
| Node 数据表思路 | `migrations/retroweb/20261009000001-create-retroweb-tables.js` | 重新设计为 `retrosyn_*` 规范化表；旧表不迁移数据 |

## 6. 关键结论

- **不要重写模型**：RetroChimera 的 PyTorch/PyG + syntheseus + RDKit/rdchiral 生态不可替代。
- **不要继续桌面打包路线**：改为服务端推理 + 移动薄客户端。
- **不要复用旧前端代码结构**：只复用领域理解与交互经验，前端按移动优先重新分层。
- **不要沿用旧 localStorage 数据**：用户已确认不导入，重新设计本地存储与同步。

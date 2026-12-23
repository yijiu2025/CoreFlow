# 03 · 总体架构（已整理）

> 📐 设计稿·未实现。安全细节见 [04](./04-security-and-auth.md)，数据见 [05](./05-data-storage-and-sync.md)，页面见 [06](./06-ui-pages-and-buttons.md)。

## 1. 总图

```
┌──────────────────────────── 客户端 ────────────────────────────┐
│ Android (Tauri 2 / Rust) + PWA + 桌面浏览器                      │
│ Vue 3.5 + TS + Vite + Pinia + LiquidGlass-Vue                   │
│ 4 Tab：项目 / 笔记 / 工具 / 我的；顶栏：搜索、消息、同步          │
│ 本地 SQLite（权威离线副本）+ 附件目录 + Outbox + 同步引擎        │
│ 离线：项目/路线/步骤/实验/笔记/草稿可看可改；远程分析不可用      │
└───────────────────────────────┬─────────────────────────────────┘
                                │ HTTPS REST + SSE
┌───────────────────────────────▼─────────────────────────────────┐
│ CoreFlow（Fastify 5）—— 控制面 & BFF & 唯一对外后端             │
│ 认证 oauth21（Web Cookie / Android PKCE / Device Flow）+ PBAC   │
│ 模块 retrosyn：project/route/step/experiment/event/note/message │
│ 作业：job 持久化、调度、并发、租约/重试、stale、SSE              │
│ 推理适配：官方推理 / 自定义 API / 社区算力（Provider Pool）     │
│ LLM：官方/自建 profile、key 加密、prompt、SSE                    │
│ 识别：瓶子拍照识别（OCR + 物质库 + RDKit 校验）             │
│ 同步/附件/分享/反馈/设置/审计                                    │
│ 存储：MySQL + Redis（队列/缓存/锁）+ 私有文件存储                │
└───────────────────────────────┬─────────────────────────────────┘
                                │ 内网 HTTP（RSIP v1）
┌───────────────────────────────▼─────────────────────────────────┐
│ retrosyn-infer（Python 3.9 / FastAPI）—— 计算面                  │
│ API 进程（秒起）+ 模型常驻进程（RetroChimera/syntheseus/RDKit） │
│ chem: parse / depict / descriptors                              │
│ jobs: predict / search / feasibility（正向模型）                 │
│ 本地精简后台 /admin（概览/模型/共享/任务/设置）                  │
│ 可选 --connect：连接中心，空闲时接社区任务（Provider 模式）      │
└─────────────────────────────────────────────────────────────────┘
```

## 2. 部署形态

| 形态 | 说明 |
| --- | --- |
| A 官方云端 | CoreFlow + MySQL + Redis 在云；`retrosyn-infer` 在 GPU 云主机（内网/白名单）；App 默认指向官方 |
| B 本地/自建 | 用户在自己机器/LAN 用 Docker Compose 起全套；App「配置服务器」指向自建 CoreFlow；局域网/本机推理由部署级 env 指向 `retrosyn-infer` |
| C 自定义推理 API | 用户部署兼容 RSIP v1 的公网服务，在 App「推理服务」填 `base_url + api_key`；CoreFlow `CustomProvider` 调用，URL 走 SSRF 守卫 |
| D 社区算力（Provider Pool） | 用户自部署 `retrosyn-infer --connect` 主动出站连接中心；空闲时拉取他人任务并回传结果；中心统一调度与租约；提供者离线不影响业务 |
| E 纯离线 | App 本地 SQLite 正常工作；远程分析/LLM/识别/同步不可用；联网后同步与提交 |

## 3. 关键流程

### 3.1 项目/路线/步骤/实验

```
项目列表(首页) → 项目详情（目标产物 + 路线列表）
  → 路线详情（步骤链：第一步→最后一步；可切树/网络）
    → 步骤详情（反应详情 + 多条实验记录 + 分析 + 笔记）
      → 实验详情（投料表 + 条件 + 操作 + 时间线/TLC + 附件）
```

### 3.2 路线生成（5 种方式）

1. **AI 自动多步**：目标 → 多步搜索（Retro*/BFS）→ 生成多条路线（多条 Route）。
2. **AI 单步分析**：选分子 → 单步预测候选前体（概率/置信度）→ 选中生成步骤。
3. **逐步手动生成**：选中分子/末端 → 单步预测或手动输入 → 选候选前体 → 追加下一步，循环。
4. **手动画路线**：路线画布添加分子节点、反应步骤、连接反应物→产物、排布；可 AI 正向可行性分析。
5. **空白手动路线**：手动添加步骤（从零或导入结构）。

- 路线 `creation_mode`：`auto_multi | auto_step | manual_step | manual_draw | mixed`。
- 步骤 `origin`：`model | manual | drawn | imported`。

### 3.3 正向可行性分析

```
用户点「AI 正向可行性分析」（步骤或整条路线）
  → CoreFlow 创建 job(kind=feasibility)
  → retrosyn-infer 用 ForwardChimera 正向模型对每步「前体→产物」预测/匹配评分
  → Node 可选调用 LLM 解释条件合理性/风险/替代建议
  → 结果存 analysis(scope=step|route, module=forward_feasibility)
  → UI：路线总分 + 每步分数/状态/说明 + 问题步骤高亮/跳转编辑/重新分析
```

### 3.4 反应条件与投料表

```
路线/步骤生成后
  → 「生成反应条件」：AI 条件枚举（多套）或手动添加
  → 选一套条件 → 生成/编辑投料表（Stoichiometry Table）
  → 输入任一物料质量/体积 → 纯函数实时计算其他物料（含含量折算/密度/浓度/单位）
  → 可保存为步骤推荐条件；每条实验保存自己的投料表快照
```

### 3.5 实验记录与时间线

```
步骤详情 → 添加实验记录（可多条）
  → 实验详情：投料表、条件、操作步骤、现象、结果/表征、附件
  → 「添加记录」ActionSheet：拍照 / 点板(TLC) / 观察 / 加料 / 取样 / 终点 / 其他
  → 每条事件自动记录 occurred_at（设备时间）+ server_received_at；照片自动读取拍摄时间
  → 点板 TLC 记录：照片、展开剂比例、显色方式、Rf/斑点、结论；可标记反应终点
```

### 3.6 拍照识别化合物

```
拍照/选图 → 压缩预览 → POST /chem/recognize
  → OCR 提取标签文本（名称/CAS/分子式/浓度/批号）
  → PubChem/ChemIndex/本地缓存匹配 → RDKit 校验规范化 SMILES
  → 返回候选列表（名称/CAS/SMILES/分子式/分子量/密度/浓度/置信度/依据）
  → 用户点「采用」回填（原料/目标/物质），不自动无确认写入
  → 离线：照片可存为附件/待识别，联网后重试
```

### 3.7 笔记、消息、搜索

- **笔记**：本地优先（SQLite），可关联项目/路线/步骤/实验；Markdown + 标签 + 附件；同步走 Outbox。
- **消息**：作业完成/失败、同步冲突/失败、分享、系统、配额提醒；写 `retrosyn_message`；未读数在顶栏铃铛；点击跳转关联对象。
- **搜索**：独立页 `/search`；本地 FTS5 优先 + 联网合并服务端；范围覆盖项目/目标产物/路线/步骤/实验（含时间线/投料表）/笔记/物质缓存；点结果跳详情，返回保留搜索状态与滚动位置。

### 3.8 作业与 Provider Pool

- **Job 状态机**：`queued → dispatching → running → done / failed / cancelled / stale`。
- **官方/自定义**：Node 直接调 provider（RSIP v1，内网或自定义公网 URL）。
- **社区算力**：
  - 提供者 `retrosyn-infer --connect` 主动出站连接中心（无需公网暴露）。
  - 注册 token；心跳 10–15s（状态/模型/负载/是否可接单）；45s 无心跳标离线。
  - 拉任务：`POST /providers/claim` 长轮询（挂起 20–30s）或 WebSocket。
  - 租约：`lease_id + lease_expires_at`（60–120s）；执行中续约/报进度；可接收取消。
  - 仅空闲接单：`idle_only` 默认开；本地自己的作业优先，可释放社区任务租约回队。
  - 队列：等待 TTL（默认 5 分钟，可配）+ 最大队列长度 + 每用户待处理上限 + 队列满 429；超时返回 `NO_PROVIDER` 或回退官方。
  - 租约过期/提供者掉线：自动回队重试（最多 2 次），再回退/失败。
  - 安全：任务不带用户身份/密钥；社区算力需用户主动允许；结果 schema/数值校验；私有池/公开池；声誉/黑名单后续。
- **提供者精简后台**：`retrosyn-infer /admin`（本机/管理员 token）：概览、模型管理、算力共享、任务、设置；App「我的 → 推理服务 → 我的算力节点」可远程查看/控制。

## 4. 分层职责

| 层 | 负责 | 不负责 |
| --- | --- | --- |
| 客户端 | UI/交互、本地 SQLite、离线编辑、Outbox、SSE、缓存、拍照/选图 | 权威数据、官方推理直连、明文长期密钥 |
| CoreFlow | 唯一对外 API、认证/PBAC/配额、项目/路线/步骤/实验/事件/笔记/消息持久化、作业调度、LLM 编排、识别编排、同步、分享、Provider Pool 中心 | 化学计算、加载模型 |
| retrosyn-infer | parse/depict/descriptors、predict/search/feasibility、模型生命周期、/admin、--connect | 用户/业务数据/LLM key |
| MySQL / SQLite | 服务端权威 / 本地离线副本 | — |

## 5. 协议总览

### 5.1 对外 API（`/api/retrosyn/v1`）

| 分组 | 端点 |
| --- | --- |
| 项目 | `GET/POST /projects`、`GET/PATCH/DELETE /projects/:id`、`POST /projects/:id/duplicate` |
| 路线 | `GET/POST /projects/:id/routes`、`GET/PATCH/DELETE /routes/:id`、`POST /projects/:id/routes/reorder` |
| 步骤 | `GET/POST /routes/:id/steps`、`GET/PATCH/DELETE /steps/:id`、`POST /routes/:id/steps/reorder` |
| 分析 | `GET/PUT /steps/:id/analysis`、`GET/PUT /routes/:id/analysis` |
| 实验 | `GET/POST /experiments`、`GET/PATCH/DELETE /experiments/:id`、`POST /experiments/:id/duplicate` |
| 时间线事件 | `GET/POST /experiments/:id/events`、`PATCH/DELETE /events/:id` |
| 附件 | `POST /attachments`、`GET/DELETE /attachments/:id`、`GET /attachments/:id/download` |
| 笔记 | `GET/POST /notes`、`GET/PATCH/DELETE /notes/:id`、`POST /notes/:id/links`、`DELETE /notes/:id/links/:targetId` |
| 消息 | `GET /messages`、`POST /messages/:id/read`、`POST /messages/read-all`、`DELETE /messages/:id` |
| 搜索 | `GET /search?q=&type=&cursor=` |
| 作业 | `POST /jobs`、`GET /jobs/:id`、`POST /jobs/:id/cancel`、`POST /jobs/:id/retry`、`GET /jobs/:id/events`（SSE） |
| 化学 | `POST /chem/parse`、`POST /chem/depict`、`POST /chem/descriptors`、`POST /chem/recognize`、`POST /chem/substance`、`GET /chem/models`、`POST /chem/models/load`、`POST /chem/models/unload` |
| LLM | `GET/PUT /llm/profiles`、`POST /llm/analyze`、`POST /llm/conditions`、`POST /llm/followup` |
| 设置/推理源 | `GET/PUT /settings`、`GET/PUT /compute-profiles`、`POST /compute-profiles/:id/test` |
| 提供者 | `GET/POST /providers`、`PATCH/DELETE /providers/:id`、`POST /providers/:id/rotate-token`、`POST /providers/:id/commands`；提供者侧 `POST /provider/register`、`/provider/heartbeat`、`/provider/claim`、`/provider/jobs/:id/progress|result|fail|release`、WS `/provider/ws` |
| 反馈/分享 | `POST/GET /feedback`、`POST /shares`、`GET/DELETE /shares/:id`、`GET /shares/resolve/:token` |
| 健康 | `GET /health` |

### 5.2 RSIP v1（`retrosyn-infer`，内网/提供者）

`GET /v1/health`、`GET /v1/models`、`POST /v1/models/load|unload`、`POST /v1/chem/parse|depict|descriptors`、`POST /v1/jobs`（kind: `predict|search|feasibility`）、`GET /v1/jobs/:id`、`POST /v1/jobs/:id/cancel`。

### 5.3 SSE

- 作业进度：`GET /jobs/:id/events`（snapshot/progress/log/done/failed/cancelled/stale）；支持 `Last-Event-ID`。
- LLM：`delta/done/error`；客户端可中断。

## 6. 三仓库拓扑（2026-12-23）

```
E:\retrosyn\frontend                  E:\retrosyn\model-backend          E:\retrosyn\backend
┌────────────────────┐  HTTPS  ┌────────────────────┐  RSIP  ┌────────────────────┐
│ Vue 3.5 + Tauri 2  │────────▶│ FastAPI + 模型进程  │◀───────│ Fastify + MySQL    │
│ 手机优先 / 桌面大屏 │         │ 多用户 / 配额 / 队列 │        │ retrosyn 模块      │
│ SQLite + Outbox    │         │ /admin + --connect  │        │ Provider Pool 中心 │
└────────────────────┘         └────────────────────┘        └────────────────────┘
```

- 三个目录各自独立 GitHub 仓库（`retrosyn-web` / `retrosyn-infer` / `retrosyn-backend`），根仓库 `E:\retrosyn` 存文档。
- 前端不直连 `model-backend`；模型后端可独立多用户运行，也可作为 `backend` 的官方/自建/社区 Provider。
- 三端共用接口契约：`backend` 对外 `/api/retrosyn/v1`；`backend` ↔ 推理为 RSIP v1；类型/字段以本目录 05/08/09 为准。

- 默认模型 `uspto50k`；全部模型支持手动切换；本地与云端模型服务使用同一份代码，仅通过环境变量配置地址/模型目录。

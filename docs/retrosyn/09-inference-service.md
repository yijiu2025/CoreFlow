# 09 · Python 推理服务（retrosyn-infer）设计（已整理）

> 📐 设计稿·未实现。该服务只做化学计算与模型管理；不认识用户、不存业务数据、不保存 LLM key。
> 三种运行方式：官方内网服务 / 自建服务 / `--connect` 社区算力提供者。

## 1. 原则

1. 保留 RetroChimera 内核（`F:\retrochimera\core` v1.3.0），不重写。
2. **两进程**：API 进程（FastAPI，秒起）+ 模型常驻进程（`model_worker`，加载模型/规则子进程/执行作业）；重启 API 不重载模型。
3. 单 GPU 串行；预测/搜索排队；作业权威状态在 CoreFlow MySQL；服务重启后由 CoreFlow 标 `stale`。
4. 只监听内网/本机 + Bearer token；不暴露公网（`--connect` 模式出站连接中心）。
5. 本地精简后台 `/admin`（loopback + 管理员 token）管理模型与共享。

## 2. 目录结构

```
retrosyn-infer/
├─ pyproject.toml / requirements.txt
├─ Dockerfile                       # CPU/GPU build-arg
├─ app/
│  ├─ main.py / config.py / deps.py
│  ├─ schemas/{common,chem,models,jobs,feasibility}.py
│  ├─ api/routes/{health,models,chem,jobs}.py
│  ├─ services/
│  │  ├─ model_manager.py           # 模型目录/状态/加载/进度/健康/卸载
│  │  ├─ model_worker_client.py     # API ↔ 模型进程
│  │  ├─ job_manager.py             # 内存作业表(TTL)/提交/查询/取消
│  │  ├─ chem_toolkit.py            # RDKit parse/depict/descriptors
│  │  ├─ predict_service.py         # 单步预测
│  │  ├─ search_service.py          # 多步搜索（Retro*/BFS）
│  │  ├─ feasibility_service.py     # 正向可行性（ForwardChimera 评分）
│  │  └─ progress.py
│  ├─ workers/model_worker.py       # 模型常驻进程；predict/search/feasibility；取消
│  ├─ provider_agent/               # --connect 社区算力模式
│  │  ├─ agent.py                   # 出站 WS/长轮询、重连、心跳
│  │  ├─ scheduler.py               # 空闲判定、仅空闲接单、本地作业优先
│  │  └─ executor.py                # 执行 claim 到的任务、报进度/结果/取消
│  ├─ admin/                        # 本地精简后台 /admin
│  │  ├─ routes.py                  # 概览/模型/共享/任务/设置
│  │  ├─ templates/                 # 轻量单页或模板
│  │  └─ auth.py                    # loopback + admin token
│  └─ bridge/{model_runtime.py,core_loader.py}
├─ core/                            # RetroChimera vendored（含 LICENSE/NOTICE）
├─ scripts/{download_model.py,check_install.py,smoke_test.py}
├─ tests/
└─ models/                          # gitignored；挂载卷
```

## 3. RSIP v1 协议

### 3.1 端点

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/v1/health` | `{status, version, protocol_version, gpu, memory, workers}` |
| GET | `/v1/models` | 模型状态/进度/当前 + forward 模型 + service |
| POST | `/v1/models/load` | `{ model, forward? }` 异步加载/切换 |
| POST | `/v1/models/unload` | 卸载 |
| POST | `/v1/chem/parse` | CDXML/MOL/SDF/SMILES → 规范 SMILES/分子式/分子量/原子数 |
| POST | `/v1/chem/depict` | SMILES → SVG / molfile |
| POST | `/v1/chem/descriptors` | SMILES[] → RDKit 描述符（logP/TPSA/HBD/HBA/可旋转键/芳环/精确质量） |
| POST | `/v1/chem/ocr` | 图片（multipart）→ OCR 文本（拍照识别瓶子标签） |
| POST | `/v1/jobs` | `{ kind: "predict"|"search"|"feasibility", params, client_request_id? }` → `{ job_id, status }` |
| GET | `/v1/jobs/:id` | 状态/进度/日志/结果/错误 |
| POST | `/v1/jobs/:id/cancel` | 取消 |

错误体 `{ code, message, detail? }`；`X-RSIP-Version: 1`；Bearer token。

### 3.2 jobs 参数/结果
- **predict**：`{ model, smiles, num_results }` → `{ reactions:[{reactants, product, probability, confidence, meta}] }`。
- **search**：`{ model, smiles, algorithm, max_calls, max_depth, max_heavy_atoms, max_routes, time_limit, num_candidates, use_forward_filter, forward_top_k, value_fn, purchasable, required_materials }` → `{ routes:[{steps, stats}], filtered_out, echo }`。
- **feasibility**：`{ model?: "forward_pistachio", steps:[{ step_index, product, reactants, conditions? }] }` → `{ overall_score, steps:[{ step_index, score, status, matched_product, forward_top_k, details }], issues:[] }`（正向模型批量预测 + 匹配评分；LLM 解释由 CoreFlow 另做）。

## 4. 模型生命周期

- 状态：`idle / loading / ready / failed / unavailable`；进度阶段 checkpoint → 子模型 → 规则子进程 → ready。
- 切换串行；先卸载/回收旧模型与规则子进程；`RETROSIN_RULE_WORKERS` 默认 2（低配可 1，旧 4 约 18GB）。
- forward 模型独立字段（`forward_pistachio` 0.8GB），用于可行性过滤与 feasibility job。
- 单实例锁（文件锁/端口锁）防重复占显存；优雅退出回收进程；模型进程崩溃标记 failed 可重载。

## 5. 作业与并发

- `JobManager` 内存 Map + TTL（默认 1h）；API 进程只转发；模型进程串行执行。
- predict 优先于 search；取消标记在候选循环/搜索回调/子进程边界检查。
- 重启后作业丢失 → CoreFlow 查询 404 标 `stale`。

## 6. 社区算力模式（`--connect`）

- 启动：`retrosyn-infer --connect --server <CoreFlow URL> --token <provider token>`。
- 主动出站连接中心（WebSocket 或长轮询），无需公网端口。
- 注册/心跳（10–15s）：上报模型、GPU、负载、`accepting_jobs`、当前任务；45s 无心跳中心判离线。
- **仅空闲时接单**（默认）：
  - 本地模型 ready 且无本地作业、GPU/CPU 占用低于阈值、App 前台/用户正在使用本地推理时暂停接单；
  - 本地自己的作业优先；本地作业到来时可释放社区任务租约（回队）或排队（配置）；
  - 共享开关/仅空闲/可接模型/最大并发可在 `/admin` 与 App 远程控制。
- 执行：claim 拿到 `{job, lease_id, lease_expires_at}` → 本地执行 → 报 progress/result/fail；心跳续约；收到取消指令中止。
- 租约丢失/中心不可达：停止接单、本地结果可丢弃（中心会重排）；断线自动重连。

## 7. 本地精简后台 `/admin`

仅 loopback 或管理员 token 访问；轻量单页（无需重前端）：

| 页面 | 内容/按钮 |
| --- | --- |
| 概览 | 服务状态、GPU/显存、中心连接状态、共享状态（空闲可接单/本地忙/已暂停/离线）、当前任务、今日服务数 |
| 模型管理 | 模型列表/安装状态、`加载` / `切换` / `卸载`、进度、正向模型、模型目录 |
| 算力共享 | `共享算力` 开关、`仅空闲时接单` 开关、可接模型/任务类型、最大并发、`暂停共享`/`恢复共享` |
| 任务 | 当前社区/本地任务、进度、`取消`、最近历史、日志 |
| 设置 | 节点名称、provider token（显示/轮换）、服务重启、日志级别 |

App「我的 → 推理服务 → 我的算力节点」通过 CoreFlow 指令通道远程查看/控制同款能力。

## 8. 部署

- 云端官方：`retrosyn-infer` Docker GPU 模式，模型卷挂载；CoreFlow 用 `RETROSIN_INFER_URL/TOKEN`。
- 本地自建：Docker Compose `coreflow + mysql + redis + retrosyn-infer`（CPU 默认 uspto50k / GPU pistachio）；App 配自建服务器地址。
- 社区提供者：用户用 `retrosyn-infer --connect` 连中心；在 App「我的算力节点」出示 provider token；中心统一调度。
- 自定义 API：用户自行部署兼容 RSIP v1 的公网服务；CoreFlow `CustomProvider` 调（URL 走 SSRF 守卫）。
- 识别：v1 使用 **OCR**（`model-backend /v1/chem/ocr` 输出标签文本，CoreFlow 做物质库匹配 + RDKit 校验）；结构式图片识别（DECIMER/MolScribe）二期评估。
- 默认模型 `uspto50k`，全部模型支持手动切换；本地与云端使用同一份代码，通过 env 配置模型目录/服务地址/token。
- `core/` 已从 F:\retrochimera\core 复制进本仓 `core/`；模型权重放置与分发见 [15-model-weights-distribution.md](./15-model-weights-distribution.md)。

## 9. 测试与验收

- pytest：`chem_toolkit`、`model_manager` 状态机、`job_manager` 取消/TTL、`feasibility_service` mock、`provider_agent` 空闲调度/心跳/重连。
- 契约：RSIP schema；CoreFlow Official/Custom/Community provider 对接 mock。
- 冒烟：uspto50k 起服务 → parse/depict/descriptors → predict → search → feasibility（forward mock/真实）→ cancel。
- 验收：重启推理服务后 CoreFlow stale/重试成功；`--connect` 节点可在中心 claim 并回传；`/admin` 模型控制有效。

## 10. 多用户支持（2026-12-23 补充）

模型提供后端（目录 `E:\retrosyn\model-backend`）需要支持多用户访问，分两种部署模式：

### 10.1 独立模式（对外直接提供服务）

- 用户/API Key：本地 SQLite 用户表（`infer_users`: id, name, api_key_hash, role, quota_json, disabled_at）+ 管理端 `/admin` 创建/禁用/轮换 Key。
- 鉴权：`Authorization: Bearer <user_api_key>`；请求归属 `user_id`。
- 配额/并发：每用户 `max_concurrent`、每日/每小时请求数、可访问模型列表；超限 429（`Retry-After`）。
- 作业隔离：`JobManager` 记录 `owner_user_id`；只能查询/取消自己的 job；结果 TTL 独立；日志不含其他用户数据。
- 队列公平：按用户轮转（round-robin）或加权；单用户长 search 不饿死其他用户；predict 快车道。
- /admin 增加「用户与令牌」页：创建用户、显示/轮换 key（仅创建时展示一次）、配额设置、禁用、查看该用户作业。

### 10.2 网关模式（作为 CoreFlow 的官方/自建/社区 Provider）

- CoreFlow 负责最终用户认证/PBAC/配额；`retrosyn-infer` 只信任内网服务 token（`RETROSIN_INFER_TOKEN`）或 provider token。
- CoreFlow 通过签名头传递租户：`X-Retrosyn-User: <userId>`、`X-Retrosyn-Timestamp`、`X-Retrosyn-Signature: HMAC(secret, user+ts+body)`；推理服务校验后用于**每用户并发/公平队列/作业隔离**，不存用户身份信息。
- 社区模式（`--connect`）：节点本地不直接对外提供 HTTP；拉取中心任务执行，用户隔离由中心保证；本地 `/admin` 只展示任务进度/模型/共享开关。
- 多用户要求：同一模型实例可被多用户排队共享；不可把一个用户的 job/result 暴露给另一个用户；API Key/provider token 哈希存储、可吊销、不写日志。

### 10.3 接口补充

- `GET /v1/health` 返回 `mode: standalone|gateway|provider`、`users_online?`、`queue: { queued, running }`。
- 独立模式新增：`GET /v1/me`（当前用户/配额/并发）、`/admin/api/users*`、`/admin/api/tokens*`（仅管理端）。
- 网关/Provider 模式：仍以 RSIP v1 为主；多用户头仅内部使用。

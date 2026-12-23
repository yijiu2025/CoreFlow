# 05 · 数据模型、本地存储与同步（已整理）

> 📐 设计稿·未实现。实体层级：**项目 → 路线 → 步骤 → 实验 → 时间线事件**；笔记/消息/搜索/提供者在下方。

## 1. 原则

- 服务端 MySQL 为登录用户权威源；本地 SQLite 是完整离线副本 + 草稿区。
- 本地优先写入（事务 + Outbox），联网同步；每条记录带 `public_id`、`rev`、`updated_at`、`deleted_at`。
- 实体规范化（避免整棵树塞 JSON 导致同步冲突）；大文件不进 SQLite（附件放应用数据目录）。
- 所有记录自动带时间：`occurred_at`（设备/业务时间）+ `server_received_at`（服务端收到时间）；附件 `captured_at`（EXIF/设备拍摄时间）。
- 旧 `retroweb_*` / 旧 localStorage 不迁移。

## 2. 服务端 MySQL（`retrosyn_*`，`src/models/retrosyn/`）

> 遵循 CoreFlow 规范：`underscored:true`、`paranoid:false`、软删 `deleted_at` + `delete_version` 规范、查询走 Sequelize 模型。公共列：`id`、`public_id`、`user_id`、`rev`、`created_at`、`updated_at`、`deleted_at`。

### 2.1 核心业务表

| 表 | 关键列 |
| --- | --- |
| `retrosyn_project` | `name`、`target_smiles`、`target_canonical_smiles`、`target_name`、`target_cas`、`formula`、`molecular_weight`、`status(draft/active/completed/archived)`、`source`、`route_count`、`tags JSON`、`settings_json` |
| `retrosyn_route` | `project_id`、`name`、`description`、`creation_mode(auto_multi/auto_step/manual_step/manual_draw/mixed)`、`is_primary`、`sort_order`、`stats_json`、`layout_json`（画布坐标/视图） |
| `retrosyn_step` | `project_id`、`route_id`、`step_index`、`product_smiles`、`product_name`、`reactants_json`（投料/物料数组，见 §2.2）、`conditions_json`、`probability`、`confidence`、`origin(model/manual/drawn/imported)`、`locked`、`status(draft/confirmed/verified/failed)`、`yield_value`、`notes`、`model_meta_json` |
| `retrosyn_experiment` | `project_id`、`route_id`、`step_id`（默认必填，允许 null 的项目级探索实验）、`title`、`status(planned/running/completed/failed)`、`started_at`、`finished_at`、`objective`、`procedure_md`、`observations`、`conditions_json`、`reagents_json`（投料表快照，同 §2.2）、`result_json`、`tags JSON` |
| `retrosyn_experiment_event` | `experiment_id`、`project_id`、`step_id`、`type(photo/tlc/observation/addition/sampling/condition/endpoint/other)`、`occurred_at`（设备/填写时间）、`server_received_at`、`title`、`content_json`、`client_time_corrected`（是否人工改过时间） |
| `retrosyn_attachment` | `owner_type(project/route/step/experiment/experiment_event/note)`、`owner_id`、`kind(image/pdf/spectrum/other)`、`file_name`、`mime`、`size_bytes`、`storage_key`、`sha256`、`captured_at`（EXIF/拍摄时间）、`width/height?` |
| `retrosyn_analysis` | `scope(step/route/experiment/project)`、`target_id`、`module`（12 分析模块 + `forward_feasibility`）、`content_json`、`model`、`prompt_version`、`source(official/personal)` |
| `retrosyn_note` | `title`、`content_md`、`tags JSON`、`pinned`、`archived_at` |
| `retrosyn_note_link` | `note_id`、`user_id`、`target_type(project/route/step/experiment)`、`target_public_id`（唯一约束 note+target） |
| `retrosyn_message` | `user_id`、`type(job/sync/share/system/quota)`、`title`、`body`、`link_type`、`link_public_id`、`read_at`、`created_at` |
| `retrosyn_job` | `project_id?`、`route_id?`、`step_id?`、`kind(predict/search/feasibility/analyze/conditions/followup/parse/depict/descriptors/recognize)`、`provider(official/custom/community)`、`provider_id?`、`provider_job_id?`、`lease_id?`、`lease_expires_at?`、`queue_expires_at?`、`dispatch_mode(push/pull)`、`client_request_id?`、`status(queued/dispatching/running/done/failed/cancelled/stale)`、`params_json`、`progress_json`、`result_json`、`error_code/error_text`、`attempts`、`started_at/finished_at` |
| `retrosyn_provider` | `owner_user_id`、`name`、`token_hash`、`mode(pull/push)`、`status(online_available/online_busy_local/paused/offline)`、`shared_enabled`、`idle_only`、`models_json`、`max_concurrency`、`protocol_version`、`last_heartbeat_at`、`trust_level(private/public)`、`stats_json` |

### 2.2 物料/投料表结构（`reactants_json` / `reagents_json` 元素）

```json
{
  "public_id": "mat_xxx",
  "name": "氢化钠",
  "name_en": "Sodium hydride",
  "cas": "7646-69-7",
  "smiles": "[H-].[Na+]",
  "role": "reagent",
  "mw": 24.00,
  "calc_mode": "equiv",
  "equiv": 1.2,
  "is_reference": false,
  "assay_percent": 60,
  "use_assay": true,
  "form_note": "60% dispersion in mineral oil",
  "formula_form": "",
  "density": null,
  "concentration": null,
  "concentration_unit": "M",
  "mass_value": null,
  "mass_unit": "mg",
  "volume_value": null,
  "volume_unit": "mL",
  "source": "ai|manual|photo|draw|search|common|step",
  "notes": ""
}
```

- `calc_mode`：`equiv`（当量制）/ `mass` / `volume`（液体密度）/ `solution`（mol/L）/ `volume_ratio`（溶剂按 V）。
- 折算：`n = mass × (use_assay ? assay_percent/100 : 1) / mw`；`mass = n × mw / (assay_percent/100)`；液体 `volume = mass/density`；溶液 `volume(mL) = n / C × 1000`（溶液浓度已为有效浓度，不再乘含量）。
- 前端 `utils/stoich.ts` 与后端 `utils/stoich.js` 同一套纯函数公式（离线可用 + 服务端校验）。

### 2.3 点板 TLC 事件 `content_json`

```json
{
  "solvent_system": "PE:EA",
  "ratio": "5:1",
  "solvent_note": "",
  "visualization": "UV254",
  "rf": "0.35",
  "spots": "原料 Rf 0.45，产物 Rf 0.30，点板有拖尾",
  "conclusion": "部分转化",
  "is_endpoint": false
}
```

## 3. 本地 SQLite（手机端）

- Tauri 2 `tauri-plugin-sql`（SQLite）`retrosyn.db`；附件目录 `attachments/<yyyy>/<mm>/<uuid>.<ext>`；缩略图 `thumbnails/`；导出 `exports/`；备份 ZIP。
- 所有业务表镜像服务端 + 公共同步字段：`local_id`、`server_id?`、`public_id`、`rev`、`created_at`、`updated_at`、`deleted_at`、`sync_state(local_new/synced/dirty/deleted_pending/conflict)`、`last_synced_at`。
- 表：`projects`、`routes`、`steps`、`experiments`、`experiment_events`、`attachments`、`analyses`、`notes`、`note_links`、`messages`、`jobs`、`providers_cache`、`llm_profiles_cache`、`compute_profiles_cache`、`user_settings_cache`、`molecule_cache`。
- 同步辅助：`outbox`（entity_type, entity_public_id, op, base_rev, payload_json, attempts, state）、`conflicts`、`sync_meta`（server_url, user_id, pull_cursor, last_pull_at, last_push_at）。
- 搜索：SQLite **FTS5** 虚表 `search_index`（type, public_id, title, body, tags, updated_at），索引项目、目标产物、路线、步骤、实验、事件、笔记、物质缓存；离线搜索可用。
- 数据量：文本全量本地；附件原图默认保留，可设置「仅保留缩略图/按需下载」；设置页可清缓存不删业务数据。

## 4. 同步协议

### 4.1 Push（`POST /api/retrosyn/v1/sync/push`）

- 请求：`{ device_id, changes:[{ entity, op, public_id, base_rev, payload, client_updated_at }] }`
- 按依赖顺序：project → route → step → experiment → experiment_event → attachment → analysis/note/note_link。
- `create` 幂等（public_id 已存在转 update）；`update` 校验 `base_rev`，不匹配返回 `conflict + server`；`delete` 写 `deleted_at` 墓碑。
- 响应逐条 `{ status: ok|conflict|error, rev, server?, error? }`；失败项留 Outbox。

### 4.2 Pull（`GET /api/retrosyn/v1/sync/pull?since=&cursor=&limit=`）

- 按 `(updated_at, id)` 游标增量返回 upsert/delete（含墓碑）；分页 `next_cursor/has_more`。
- 客户端先 upsert 后 delete；本地未推送修改的实体标冲突不覆盖；首次全量拉取。

### 4.3 冲突

| 实体 | 策略 |
| --- | --- |
| 设置/消息已读 | 最后写入或字段合并 |
| 项目/路线/步骤/实验/事件/笔记 | `base_rev` 冲突 → 弹窗：保留本地 / 使用服务端 / 另存副本 |
| 附件 | sha256 去重；删除按服务端墓碑 |
| 分析 | `(scope, target, module, prompt_version)` 唯一；冲突保留最新提示 |

### 4.4 附件/照片同步

- 本地先落盘 + `attachments(upload_state=pending)`；联网 `POST /attachments`（multipart + owner_type/owner_public_id/kind + captured_at）→ 回填 public_id/sha256。
- 下载 `GET /attachments/:id/download` 鉴权；按需缓存。
- 离线拍的照片可作为实验事件附件保存，识别请求进本地待识别队列（联网后可重试），识别结果确认后回填物料。

### 4.5 触发与离线矩阵

- 触发：启动、网络恢复、手动下拉刷新/同步、本地写入 debounce、前台定时轻量 pull。
- 离线可用：项目/路线/步骤/实验/时间线/笔记/草稿/手动编辑/投料表计算/导出/备份/搜索本地/拍照存附件。
- 离线不可用：单步/多步/可行性分析、LLM 分析与条件枚举/追问、拍照识别、物质在线查询、分享、同步、登录。

## 5. 搜索数据流

- 本地：FTS5 检索 → 分组（项目/产物/步骤/实验/笔记/物质）。
- 联网：`GET /api/retrosyn/v1/search?q=&type=&cursor=` 服务端合并 MySQL（LIKE/全文）返回；客户端按 public_id 合并去重。
- 点击结果：query 进路由 + Pinia 缓存/keep-alive；返回保留关键词、筛选、结果与滚动位置。

## 6. 提供者/共享数据流

- `retrosyn_provider` 记录提供者能力/状态/心跳；`retrosyn_job` 记录 `provider_id/lease_id/lease_expires_at/queue_expires_at/dispatch_mode`。
- 提供者 `--connect` 心跳 10–15s；claim 长轮询 20–30s；lease 60–120s；45s 无心跳标离线；lease 过期回队（重试≤2）。
- 提供者本地状态在 `retrosyn-infer /admin` 管理，中心只存能力/状态摘要；用户可在 App 查看/远程控制自己的节点。

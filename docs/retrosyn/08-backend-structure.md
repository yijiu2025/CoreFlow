# 08 · CoreFlow 后端结构、文件与函数设计（已整理）

> 📐 设计稿·未实现。根仓 `nodeServers/` 新增 `retrosyn` 应用：`src/app/retrosyn`、`src/api/retrosyn`、`src/models/retrosyn`、`migrations/retrosyn`、`src/__tests__/retrosyn`。
> 遵守仓库硬约束：末尾导出、LF、Sequelize 模型查询、Redis 走 `framework/persistence/redis/`、测试真实 import。

## 1. 配置与权限

### 1.1 `src/app/retrosyn/config.js`

```js
const retrosynConfig = {
  app_id: 'retrosyn',
  name: 'RetroSyn 有机合成分析',
  builtin: true,
  description: '项目化逆合成分析、实验记录与笔记应用',
  default_role: 'retrosyn_user',
  permission_app_id: 'retrosyn',
  web: { enabled: true, prefix: '/retrosyn', dir: 'retrosyn', spa: true, injectBase: true },
  init: initRetrosyn // 启动恢复调度器/Provider 离线检测/消息
};
export default retrosynConfig;
```

### 1.2 权限/角色
- 权限码见 [04](./04-security-and-auth.md) §2：`project/experiment/note/job/llm/compute/provider/share/admin/quota` 前缀 `retrosyn:`。
- 角色：`retrosyn_user`（默认）、`retrosyn_member`、`retrosyn_admin`（必须存在）。
- 开关 env：`RETROSIN_REGISTRATION_ENABLED`、`RETROSIN_MEMBER_ENABLED`、`RETROSIN_SHARE_ENABLED`、`RETROSIN_PROVIDER_SHARE_ENABLED`、`RETROSIN_QUOTA_FREE`、`RETROSIN_QUOTA_MEMBER`。

## 2. 目录树

```
src/app/retrosyn/
├─ config.js / index.js
├─ permission/{index.js,roles.js}
├─ dao/
│  ├─ project.dao.js, route.dao.js, step.dao.js, analysis.dao.js
│  ├─ experiment.dao.js, event.dao.js, attachment.dao.js
│  ├─ note.dao.js, note-link.dao.js, message.dao.js
│  ├─ job.dao.js, provider.dao.js
│  ├─ settings.dao.js, llm-profile.dao.js, compute-profile.dao.js
│  ├─ feedback.dao.js, share.dao.js
├─ services/
│  ├─ project.service.js, route.service.js, step.service.js
│  ├─ single-step.service.js（单步分析/候选采用/逐步生成）
│  ├─ feasibility.service.js（正向可行性）
│  ├─ experiment.service.js, event.service.js, attachment.service.js
│  ├─ note.service.js, message.service.js, search.service.js
│  ├─ job.service.js, job-dispatcher.service.js
│  ├─ provider.service.js, provider-queue.service.js（注册/心跳/claim/lease/超时）
│  ├─ chem.service.js, recognition.service.js, substance.service.js
│  ├─ stoich.service.js（投料表校验/重算镜像）
│  ├─ quota.service.js, share.service.js, export.service.js, settings.service.js, feedback.service.js
│  ├─ url-guard.service.js
│  ├─ inference/{provider.js,official.provider.js,custom.provider.js,community.provider.js,provider-registry.js}
│  └─ llm/{llm-profile.service.js,llm-prompt.service.js,llm-client.service.js,llm-stream.service.js}
├─ scheduler/job-recovery.js, provider-watchdog.js
└─ utils/{constants,errors,smiles,stoich,route-graph,reagent-search,public-id}.js

src/api/retrosyn/
├─ system.json
└─ v1/
   ├─ projects.js, routes.js, steps.js, analysis.js
   ├─ experiments.js, events.js, attachments.js
   ├─ notes.js, messages.js, search.js
   ├─ jobs.js, chem.js, substance.js, llm.js
   ├─ settings.js, compute-profiles.js, providers.js, provider-agent.js
   ├─ feedback.js, share.js, health.js

src/models/retrosyn/
├─ Project.js, Route.js, Step.js, Analysis.js
├─ Experiment.js, ExperimentEvent.js, Attachment.js
├─ Note.js, NoteLink.js, Message.js
├─ Job.js, Provider.js
├─ UserSettings.js, LlmProfile.js, ComputeProfile.js
├─ Feedback.js, Share.js

migrations/retrosyn/20261223000001-create-retrosyn-tables.js（+ 索引/后续增量）
src/__tests__/retrosyn/{unit,api,contract,helpers}/
```

## 3. 模型（`src/models/retrosyn/`）

- 字段见 [05](./05-data-storage-and-sync.md) §2；`underscored:true`、`paranoid:false`、软删 `deleted_at` + 仓库软删规范、公共 `public_id/rev/created_at/updated_at/deleted_at`。
- 命名空间：`app.db.retrosyn.Project / Route / Step / Experiment / ExperimentEvent / Note / NoteLink / Message / Job / Provider ...`。
- 关联：Project hasMany Route/Experiment/NoteLink；Route hasMany Step；Step hasMany Experiment/Analysis；Experiment hasMany ExperimentEvent/Attachment；Note hasMany NoteLink；User hasMany Provider/Message。

## 4. DAO 函数

| 文件 | 函数 |
| --- | --- |
| `project.dao.js` | `listByUser`、`findOwned`、`create`、`updateByPublicId`、`softDelete`、`countActive`、`listChangedSince` |
| `route.dao.js` | `listByProject`、`findOwned`、`create`、`updateByPublicId`、`softDelete`、`reorder`、`listChangedSince` |
| `step.dao.js` | `listByRoute`、`findOwned`、`create`、`updateByPublicId`、`softDelete`、`reorder`、`listChangedSince` |
| `experiment.dao.js` | `listByUser/filters`、`findOwned`、`create`、`updateByPublicId`、`softDelete`、`listByStep`、`listChangedSince` |
| `event.dao.js` | `listByExperiment`、`findOwned`、`create`、`updateByPublicId`、`softDelete`、`listChangedSince` |
| `attachment.dao.js` | `listByOwner`、`findOwned`、`create`、`softDelete`、`findBySha256`、`listChangedSince` |
| `analysis.dao.js` | `listByTarget`、`findByTargetModule`、`upsert`、`softDelete`、`listChangedSince` |
| `note.dao.js` | `listByUser`、`findOwned`、`create`、`updateByPublicId`、`softDelete`、`listChangedSince` |
| `note-link.dao.js` | `listByNote`、`listByTarget`、`add`、`remove` |
| `message.dao.js` | `listByUser`、`unreadCount`、`markRead`、`markAllRead`、`create`、`softDelete` |
| `job.dao.js` | `create`、`findOwned`、`updateByPublicId`、`listActive`、`listQueued`、`claimNext`、`releaseLease`、`markStaleByProvider`、`findByClientRequestId` |
| `provider.dao.js` | `listByOwner`、`findByTokenHash`、`findById`、`create`、`update`、`touchHeartbeat`、`markOfflineTimeout`、`listEligible` |
| `settings/llm-profile/compute-profile/feedback/share.dao.js` | 同前版（CRUD/softDelete/findActive/做掩码） |

## 5. Service 函数

### 5.1 项目/路线/步骤/分析
- `project.service.js`：`listProjects`、`getProject`（含 routes）、`createProject`（配额校验）、`updateProject`、`deleteProject`、`duplicateProject`、`recalcProjectStats`、`assertOwned`。
- `route.service.js`：`listRoutes`、`createRoute`（`creation_mode`）、`getRoute`、`updateRoute`、`deleteRoute`、`reorderRoutes`、`saveLayout`、`applySearchResult`（多路线落库）、`recalcRouteStats`。
- `step.service.js`：`listSteps`、`createStep`、`updateStep`、`deleteStep`、`reorderSteps`、`toggleLock`、`markStatus`、`applyModelStep`。
- `single-step.service.js`：`analyzeSingleStep(userId, payload)`（调 provider 单步预测并返回候选）、`applyCandidate(userId, routePublicId, payload)`（追加/替换步骤）、`continueFromPrecursor`。
- `feasibility.service.js`：`runRouteFeasibility(userId, routeId)`、`runStepFeasibility(userId, stepId)`（创建 feasibility job；调 ForwardChimera + 可选 LLM 解释）、`getFeasibility(userId, scope, targetId)`。
- `analysis.service.js`：`listAnalyses`、`saveAnalysis`、`deleteAnalysis`。

### 5.2 实验/事件/附件
- `experiment.service.js`：`listExperiments`、`getExperiment`、`createExperiment`、`updateExperiment`、`deleteExperiment`、`duplicateExperiment`、`linkToStep`、`applyStoichSnapshot`。
- `event.service.js`：`listEvents`、`createEvent`（自动补 `occurred_at`/`server_received_at`）、`updateEvent`（允许改时间但记录审计）、`deleteEvent`、`markEndpoint`（可选更新步骤状态）。
- `attachment.service.js`：`upload`（owner_type 含 experiment_event/note 等）、`download`、`delete`、`validateFile`、`storeFile`、`removeFile`、`extractCapturedAt`。

### 5.3 笔记/消息/搜索
- `note.service.js`：`listNotes`、`getNote`、`createNote`、`updateNote`、`deleteNote`、`link`、`unlink`；写笔记时更新 FTS/搜索文本。
- `message.service.js`：`createMessage`（供作业/同步/分享/配额调用）、`listMessages`、`markRead`、`markAllRead`、`deleteMessage`、`unreadCount`。
- `search.service.js`：`globalSearch(userId, { q, type, cursor, limit })`：MySQL 搜索 projects/routes/steps/experiments/events/notes/molecule cache；返回分组 + 高亮片段；分页。

### 5.4 作业/推理/识别/投料
- `job.service.js`：`submitJob`（kind: predict/search/feasibility/analyze/conditions/followup/recognize/parse/depict/descriptors；幂等 `client_request_id`）、`getJob`、`cancelJob`、`retryJob`、`getJobEvents`（SSE）、`finalizeJob`、`failJob`。
- `job-dispatcher.service.js`：`startDispatcher`、`dispatchNext`、`dispatchJob`、`pollRunningJobs`、`recoverStaleJobs`、`selectProvider`（official/custom/community）、`enforceConcurrency`。
- `provider.service.js`：`registerProvider`、`listOwnProviders`、`updateProvider`（shared/idle_only/models/concurrency）、`rotateToken`、`deleteProvider`、`sendCommand`（load_model/pause_share/resume_share）。
- `provider-queue.service.js`：`heartbeat`（状态/负载/可接单）、`claim`（事务选 queued 社区 job + 生成 lease，长轮询最多 20–30s）、`progress`、`result`、`fail`、`release`、`expireLeases`（租约超时回队/重试/回退）、`expireQueued`（队列 TTL）、`queueLength`、`assertQueueCapacity`（满 429）。
- `chem.service.js`：`parseStructure`、`depict`、`descriptors`、`recognizeImage`（调 recognition）、`lookupSubstance`、`getModels`、`loadModel`、`unloadModel`。
- `recognition.service.js`：`recognizeImage(userId, file, context)`、`ocrExtract`（视觉/OCR LLM 或 OCR 服务）、`matchSubstances`（PubChem/ChemIndex/本地缓存）、`buildCandidates`、`validateWithChem`。
- `substance.service.js`：`lookupPubChem`、`lookupChemIndex`、`getCached`、`putCached`。
- `stoich.service.js`：`validateMaterials`、`recalcMaterials`（与前端同一纯函数公式，用于服务端校验/标准化）、`materialSearch`（本地常用试剂 + 查询合并）。
- `url-guard.service.js`：`assertSafeOutboundUrl`、`resolveAndCheckHost`、`isBlockedIp`、`safeFetch`、`validateRedirect`。
- `quota.service.js`：`getQuota`、`assertCanCreateProject`、`isMember`。
- `share.service.js`：`createShare`、`listShares`、`revokeShare`、`resolve`、`saveSharedItem`、`hashToken`。
- `export.service.js`：`exportProject`、`exportRoute`、`exportExperiment`、`exportNote`。
- `llm/*`：`listProfiles/saveProfile/deleteProfile/setActive/testProfile/resolveActiveProfile`；`buildAnalyzeMessages/buildConditionsMessages/buildFollowupMessages`；`streamChat/testConnection`；`analyze/conditions/followup` SSE + `saveAnalysisResult`。

### 5.5 推理 Provider 适配

| 文件 | 函数 |
| --- | --- |
| `inference/provider.js` | `InferenceProvider` 接口（health/models/load/parse/depict/descriptors/submitJob/getJob/cancelJob）、`createProvider` |
| `official.provider.js` | 基于 `RETROSIN_INFER_URL` + token 的 RSIP 客户端 |
| `custom.provider.js` | 用户自定义 base_url（先 `assertSafeOutboundUrl`）+ api_key + 协议版本校验 |
| `community.provider.js` | 通过 Provider Pool 派单（非直接 HTTP 调用：入队 → claim → lease）；提供 result 校验 |
| `provider-registry.js` | `resolveProviderForJob(userId, { computeProfileId, kind, model })` 选择 official/custom/community |

## 6. 路由（`src/api/retrosyn/v1/`）

`system.json`：`app_id: retrosyn`、`prefix: /api/retrosyn`、`requireLogin: true`、`owner_app_id: retrosyn`。

| 文件 | 端点 |
| --- | --- |
| `projects.js` | `GET/POST /v1/projects`、`GET/PATCH/DELETE /v1/projects/:id`、`POST /v1/projects/:id/duplicate` |
| `routes.js` | `GET/POST /v1/projects/:id/routes`、`GET/PATCH/DELETE /v1/routes/:id`、`POST /v1/projects/:id/routes/reorder`、`PUT /v1/routes/:id/layout` |
| `steps.js` | `GET/POST /v1/routes/:id/steps`、`GET/PATCH/DELETE /v1/steps/:id`、`POST /v1/routes/:id/steps/reorder`、`POST /v1/steps/:id/single-step`（候选/采用） |
| `analysis.js` | `GET/PUT /v1/steps/:id/analysis`、`GET/PUT /v1/routes/:id/analysis`（含 feasibility） |
| `experiments.js` | `GET/POST /v1/experiments`、`GET/PATCH/DELETE /v1/experiments/:id`、`POST /v1/experiments/:id/duplicate` |
| `events.js` | `GET/POST /v1/experiments/:id/events`、`PATCH/DELETE /v1/events/:id`、`POST /v1/events/:id/endpoint` |
| `attachments.js` | `POST /v1/attachments`（multipart）、`GET/DELETE /v1/attachments/:id`、`GET /v1/attachments/:id/download` |
| `notes.js` | `GET/POST /v1/notes`、`GET/PATCH/DELETE /v1/notes/:id`、`POST/DELETE /v1/notes/:id/links` |
| `messages.js` | `GET /v1/messages`、`POST /v1/messages/:id/read`、`POST /v1/messages/read-all`、`DELETE /v1/messages/:id` |
| `search.js` | `GET /v1/search` |
| `jobs.js` | `POST/GET /v1/jobs`、`GET /v1/jobs/:id`、`POST /v1/jobs/:id/cancel|retry`、`GET /v1/jobs/:id/events`（SSE） |
| `chem.js` | `POST /v1/chem/parse|depict|descriptors|recognize`、`GET /v1/chem/models`、`POST /v1/chem/models/load|unload` |
| `substance.js` | `POST /v1/chem/substance` |
| `llm.js` | `GET/PUT/DELETE /v1/llm/profiles`、`POST /v1/llm/analyze|conditions|followup`（SSE） |
| `settings.js` | `GET/PUT /v1/settings`、`GET /v1/features` |
| `compute-profiles.js` | `GET/PUT/DELETE /v1/compute-profiles`、`POST /v1/compute-profiles/:id/active|test` |
| `providers.js` | `GET/POST /v1/providers`、`PATCH/DELETE /v1/providers/:id`、`POST /v1/providers/:id/rotate-token|commands` |
| `provider-agent.js` | 提供者侧（Bearer provider token）：`POST /v1/provider/register`、`/heartbeat`、`/claim`（长轮询）、`/jobs/:id/progress|result|fail|release`；WS `/v1/provider/ws` |
| `feedback.js` / `share.js` / `health.js` | 反馈 / 分享（含公开 resolve）/ 健康 |

权限挂载：项目/路线/步骤/实验/事件/附件/笔记/消息/搜索 按登录+归属 service 复核；作业 `retrosyn:job:run`；LLM `llm:use/profile`；推理源 `compute:profile`；Provider `provider:share`；模型 `admin:model`。

## 7. 调度与恢复

- `job-recovery.js`：启动/定时对账 `dispatching/running`；provider 404/不可达标 `stale`；清理过期 queued。
- `provider-watchdog.js`：45s 无心跳标 `offline`；过期 lease 回队/重试/回退；超时队列清理；多实例用 Redis 锁选主。
- 所有定时器在 `app.addHook('onClose')` 清理。

## 8. 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `RETROSIN_INFER_URL` / `RETROSIN_INFER_TOKEN` | `http://127.0.0.1:8001` / — | 官方推理 RSIP |
| `RETROSIN_INFER_TIMEOUT_MS` | 30000 | 同步 chem 调用超时 |
| `RETROSIN_MODEL_DEFAULT` | `uspto50k` | 默认模型 |
| `RETROSIN_QUOTA_FREE` / `RETROSIN_QUOTA_MEMBER` | 2 / 50 | 项目配额 |
| `RETROSIN_REGISTRATION_ENABLED` / `MEMBER_ENABLED` / `SHARE_ENABLED` / `PROVIDER_SHARE_ENABLED` | true | 功能开关 |
| `RETROSIN_ATTACHMENT_MAX_MB` | 50 | 附件上限 |
| `RETROSIN_RECOGNITION_PROVIDER` | `llm` | 识别来源（视觉 LLM / OCR） |
| `RETROSIN_PROVIDER_QUEUE_TTL_MS` | 300000 | 社区队列等待 TTL |
| `RETROSIN_PROVIDER_LEASE_MS` | 90000 | 租约时长 |
| `RETROSIN_PROVIDER_HEARTBEAT_TIMEOUT_MS` | 45000 | 无心跳判离线 |
| `RETROSIN_PROVIDER_MAX_RETRY` | 2 | 租约失败重试次数 |
| `RETROSIN_PROVIDER_CLAIM_WAIT_MS` | 25000 | claim 长轮询挂起 |
| `RETROSIN_JOB_CONCURRENCY_SEARCH/PREDICT` | 1 / 2 | 官方并发 |

## 9. 测试（`src/__tests__/retrosyn/`）

- 单元：`quota`、`url-guard`（SSRF 用例）、`stoich`（含 NaH 60%、2.5M、密度、mg/mL）、`route-graph`、`reagent-search`、`single-step`。
- API：projects/routes/steps/experiments/events/notes/messages/search/jobs/chem/llm/share/sync/providers；越权 403、配额 429、软删/墓碑。
- 契约：Official/Custom/Community provider 与 RSIP mock；SSE；provider heartbeat/claim/lease/expire/retry。
- 测试辅助：in-memory mock provider、mock LLM、mock OCR；不启动真实模型。

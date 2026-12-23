# 07 · 前端目录、文件与函数设计（已整理）

> 📐 设计稿·未实现。工程位置：`E:\retrosyn\frontend/`，产物 `E:\retrosyn\backend\webapps\retrosyn/`（或部署前端 dist）（gitignored）；Tauri 2 壳同工程 `src-tauri/`。
> **必须遵守 fullstack-rules v2.14.0**：feature-first（F1–F5，功能页面/专用组件/composable/类型同目录，公共层仅跨功能复用）、`lucide-vue-next` 图标（禁 emoji）、D1–D7（LiquidGlass 壳层彩色背景为用户指定例外）、`vue-tsc -b`、无假数据。
> 技术栈：Vue 3.5 + TS + Vite + Pinia + Vue Router + `@thegw/liquidglass-vue` + Tauri 2 + SQLite(FTS5)。

## 1. 顶层目录

```
E:\retrosyn\frontend/
├─ package.json / vite.config.ts / tsconfig*.json / index.html
├─ .env.example / .env.development / .env.production.example
├─ public/                          # PWA manifest、图标、离线壳
├─ scripts/                         # verify 脚本
├─ src/
├─ src-tauri/                       # Tauri 2 Rust 壳（Android + 桌面）
├─ tests/
└─ docs/README.md
```

## 2. 功能目录（feature-first，按 skill F1–F5 收敛）

```
src/views/
├─ auth/           LoginView / ServerConfigView / 专用组件
├─ projects/       ProjectsHomeView / ProjectDetailView / NewProjectSheet / RouteCard / 专用 composable
├─ route/          RouteDetailView / RouteDrawView / RouteStepChain / RouteCanvasEditor / SingleStepSheet
├─ step/           StepDetailView / StepConditionPanel / StepExperimentsPanel / StepAnalysisPanel
├─ stoich/         StoichiometryTable / AddMaterialSheet / MaterialPickerSheet / StructureEditorSheet
├─ experiment/     ExperimentDetailView / ExperimentForm / ExperimentTimeline / TlcEventSheet
├─ notes/          NotesListView / NoteDetailView / NoteCard / NoteLinkPicker
├─ tools/          ToolsHomeView / SubstanceLookupView / StructureToolView / StoichCalculatorView
├─ search/         SearchView / SearchResultGroup
├─ messages/       MessagesView / MessageCard
├─ settings/       ProfileView / Settings*View / ProviderNodePanel
└─ share/          ShareView
```

> 只有被 ≥2 个功能使用的组件/composable/类型才提到 `src/components/common`、`src/composables`、`src/types`；页面专用件留在对应 `views/<功能>/`。

## 3. `src/` 公共层目录

```
src/
├─ main.ts / App.vue / bootstrap.ts
├─ router/{index.ts,routes.ts,guards.ts}
├─ config/{app.ts,server.ts,constants.ts,feature-flags.ts}
├─ types/
│  ├─ api.ts,user.ts,project.ts,route.ts,step.ts,material.ts,stoich.ts
│  ├─ experiment.ts,event.ts,note.ts,message.ts,analysis.ts,job.ts,attachment.ts
│  ├─ sync.ts,llm.ts,compute.ts,provider.ts,share.ts,search.ts
├─ api/
│  ├─ http/{client.ts,errors.ts,sse.ts,upload.ts}
│  ├─ auth.api.ts,projects.api.ts,routes.api.ts,steps.api.ts
│  ├─ experiments.api.ts,events.api.ts,attachments.api.ts
│  ├─ notes.api.ts,messages.api.ts,search.api.ts
│  ├─ jobs.api.ts,chem.api.ts,llm.api.ts,settings.api.ts
│  ├─ compute.api.ts,providers.api.ts,feedback.api.ts,share.api.ts
├─ db/
│  ├─ sqlite.ts,schema.ts,migrations/001-init.ts
│  └─ repositories/{base,project,route,step,experiment,event,attachment,analysis,note,message,job,settings,molecule-cache,outbox,sync-meta,search}.repo.ts
├─ sync/{sync-engine.ts,outbox.ts,conflict.ts,attachment-sync.ts,sync-status.ts}
├─ stores/
│  ├─ auth.store.ts,settings.store.ts,network.store.ts,sync.store.ts
│  ├─ project.store.ts,route.store.ts,step.store.ts,experiment.store.ts
│  ├─ note.store.ts,message.store.ts,search.store.ts,tools.store.ts
│  ├─ provider.store.ts,ui.store.ts
├─ composables/
│  ├─ useNetwork.ts,useOffline.ts,useSync.ts,useJobProgress.ts,useSse.ts
│  ├─ useStructure.ts,usePermission.ts,useToast.ts,useBackButton.ts
│  ├─ usePullToRefresh.ts,useDebounce.ts,useFilePicker.ts,useCamera.ts
│  ├─ useStoich.ts,useRecognition.ts,useLocalSearch.ts,useMaterialSearch.ts
├─ components/
│  ├─ layout/{AppShell,TopBar,BottomTabBar,OfflineBanner,SyncBadge}.vue
│  ├─ common/{ConfirmDialog,ActionSheet,EmptyState,ErrorState,LoadingOrbs,PullToRefresh,SearchBar,TagChip,FormField,NumberStepper,StatusBadge,CopyButton,GlassSheet,SectionCard,DateTimePicker}.vue
│  ├─ mol/{StructureView,ReactionScheme,SmilesInput,MolCard,MoleculePicker,StructureEditorLazy}.vue
│  ├─ project/{ProjectCard,NewProjectSheet,TargetCard,RouteCard,NewRouteSheet,SingleStepSheet}.vue
│  ├─ route/{RouteStepChain,RouteTree,RouteNetwork,RouteCanvasEditor,RouteEditToolbar,StepCard,StepEditorSheet,FeasibilityPanel}.vue
│  ├─ step/{StepDetailHeader,StepConditionPanel,StepExperimentsPanel,StepAnalysisPanel,StepNotesPanel,StepFeasibilityPanel}.vue
│  ├─ stoich/{StoichiometryTable,MaterialCell,AddMaterialSheet,MaterialPickerSheet,ConditionsSheet,MaterialSourceBadge}.vue
│  ├─ experiment/{ExperimentCard,ExperimentForm,ExperimentTimeline,ExperimentEventCard,EventEditorSheet,TlcEventSheet,AttachmentGrid,AttachmentPicker}.vue
│  ├─ note/{NoteCard,NoteForm,NoteLinkPicker}.vue
│  ├─ search/{SearchBar,SearchResultGroup,SearchResultItem}.vue
│  ├─ message/{MessageCard,MessageList}.vue
│  └─ settings/{ServerForm,ComputeProfileForm,ProviderNodePanel,LlmProfileForm,SyncPanel,BackupPanel}.vue
├─ views/
│  ├─ BootView.vue,LoginView.vue,ServerConfigView.vue
│  ├─ ProjectsHomeView.vue,ProjectDetailView.vue,NewRouteView.vue
│  ├─ RouteDetailView.vue,RouteDrawView.vue,StepDetailView.vue
│  ├─ ExperimentDetailView.vue
│  ├─ NotesListView.vue,NoteDetailView.vue
│  ├─ ToolsHomeView.vue,SubstanceLookupView.vue,StructureToolView.vue,StoichCalculatorView.vue
│  ├─ SearchView.vue,MessagesView.vue,ShareView.vue
│  ├─ ProfileView.vue,SettingsServerView.vue,SettingsComputeView.vue,SettingsProviderView.vue
│  ├─ SettingsLlmView.vue,SettingsAppearanceView.vue,SettingsNotificationsView.vue
│  ├─ SettingsStorageView.vue,SettingsAboutView.vue,AdminModelsView.vue
├─ utils/{smiles,stoich,reagents,recognize,search,uuid,date,format,files,export,platform,url,validators,errors,logger}.ts
└─ styles/{tokens,base,glass,layout}.css
```

## 4. 路由与守卫

| 文件 | 函数 | 职责 |
| --- | --- | --- |
| `router/routes.ts` | `APP_ROUTES` | 与 [06](./06-ui-pages-and-buttons.md) §1.3 对齐；懒加载 |
| `router/guards.ts` | `installGuards`、`requireAuth`、`requirePermission`、`redirectToLogin` | 登录/权限/离线；保留搜索返回状态 |
| `bootstrap.ts` | `bootstrapApp()` | 初始化 SQLite/FTS5、加载设置、恢复登录、注册深链/返回键、启动同步 |
| `config/constants.ts` | `DEFAULT_MODELS`、`PROJECT_STATUS`、`ROUTE_CREATION_MODES`、`TLC_PRESETS`、`COMMON_REAGENTS`、`ANALYSIS_MODULES` | 常量 |

## 5. API 函数

| 文件 | 函数 |
| --- | --- |
| `api/http/client.ts` | `createHttpClient`、`request`、`get/post/patch/delete`、`setAuthTokenProvider`、`setServerBase` |
| `api/http/sse.ts` | `openSse(url, handlers, signal)`、`parseSseChunk` |
| `api/http/upload.ts` | `uploadFile(path, file, fields, onProgress)` |
| `auth.api.ts` | `getUserInfo`、`getPermissions`、`logout`、`startPkceLogin`、`exchangeCode`、`refreshToken`、`startDeviceFlow`、`pollDeviceToken` |
| `projects.api.ts` | `listProjects`、`getProject`、`createProject`、`updateProject`、`deleteProject`、`duplicateProject`、`recognizeTarget?` |
| `routes.api.ts` | `listRoutes`、`createRoute`、`getRoute`、`updateRoute`、`deleteRoute`、`reorderRoutes`、`saveRouteLayout` |
| `steps.api.ts` | `listSteps`、`createStep`、`updateStep`、`deleteStep`、`reorderSteps`、`analyzeStep`（单步候选） |
| `experiments.api.ts` | `listExperiments`、`getExperiment`、`createExperiment`、`updateExperiment`、`deleteExperiment`、`duplicateExperiment` |
| `events.api.ts` | `listEvents`、`createEvent`、`updateEvent`、`deleteEvent` |
| `attachments.api.ts` | `uploadAttachment`、`getAttachment`、`deleteAttachment`、`downloadAttachment` |
| `notes.api.ts` | `listNotes`、`getNote`、`createNote`、`updateNote`、`deleteNote`、`linkNote`、`unlinkNote` |
| `messages.api.ts` | `listMessages`、`markRead`、`markAllRead`、`deleteMessage`、`getUnreadCount` |
| `search.api.ts` | `globalSearch({ q, type, cursor })` |
| `jobs.api.ts` | `submitJob`、`getJob`、`cancelJob`、`retryJob`、`openJobEvents` |
| `chem.api.ts` | `parseStructure`、`depict`、`descriptors`、`recognizeImage`（multipart）、`lookupSubstance`、`getModels`、`loadModel`、`unloadModel` |
| `llm.api.ts` | `listLlmProfiles`、`saveLlmProfile`、`deleteLlmProfile`、`setActiveLlmProfile`、`testLlmProfile`、`runAnalyzeSse`、`runConditionsSse`、`runFollowupSse` |
| `settings.api.ts` | `getSettings`、`updateSettings`、`getFeatureFlags` |
| `compute.api.ts` | `listComputeProfiles`、`saveComputeProfile`、`deleteComputeProfile`、`testComputeProfile`、`setActiveComputeProfile` |
| `providers.api.ts` | `listProviders`、`createProvider`、`updateProvider`、`deleteProvider`、`rotateProviderToken`、`sendProviderCommand` |
| `share.api.ts` | `createShare`、`listShares`、`revokeShare`、`resolveShare`、`saveSharedItem` |

## 6. 本地 DB 与 Repository

| 文件 | 函数 |
| --- | --- |
| `db/sqlite.ts` | `openLocalDb`、`getDb`、`withTransaction`、`runMigrations` |
| `db/schema.ts` | 表/FTS5 定义（对应 [05](./05-data-storage-and-sync.md) §3） |
| `project.repo.ts` | `listProjects`、`getProject`、`createLocalProject`、`updateLocalProject`、`softDeleteProject`、`countActiveProjects` |
| `route.repo.ts` | `listRoutes`、`createLocalRoute`、`updateLocalRoute`、`deleteLocalRoute`、`reorderRoutes` |
| `step.repo.ts` | `listSteps`、`createLocalStep`、`updateLocalStep`、`deleteLocalStep`、`reorderSteps`、`replaceRouteSteps` |
| `experiment.repo.ts` | `listExperiments`、`createLocalExperiment`、`updateLocalExperiment`、`deleteLocalExperiment` |
| `event.repo.ts` | `listEvents`、`createLocalEvent`、`updateLocalEvent`、`deleteLocalEvent` |
| `note.repo.ts` | `listNotes`、`createLocalNote`、`updateLocalNote`、`deleteLocalNote`、`linkNote`、`unlinkNote` |
| `message.repo.ts` | `listMessages`、`markRead`、`markAllRead`、`deleteLocalMessage`、`unreadCount` |
| `attachment.repo.ts` | `addLocalAttachment`、`markUploaded`、`markDeleted`、`getPendingUploads` |
| `analysis.repo.ts` | `listAnalyses`、`upsertAnalysis`、`deleteAnalysis` |
| `molecule-cache.repo.ts` | `getMolecule`、`putMolecule`、`searchMoleculeCache`、`clearMoleculeCache` |
| `search.repo.ts` | `rebuildFtsIndex`、`searchLocal(q, type, limit)` |
| `outbox.repo.ts` | `enqueueChange`、`nextBatch`、`markSending`、`markDone`、`markFailed`、`discard`、`countPending` |
| `sync-meta.repo.ts` | `getCursor`、`setCursor`、`getSyncMeta`、`setLastPullAt/PushAt` |

## 7. 同步引擎

| 文件 | 函数 |
| --- | --- |
| `sync-engine.ts` | `SyncEngine.pull/push/syncAll/scheduleSync/resume/pause/getStatus` |
| `outbox.ts` | `enqueueEntityChange`、`flushOutbox`、`sortChangesByDependency` |
| `conflict.ts` | `detectConflict`、`resolveKeepLocal`、`resolveUseServer`、`resolveSaveCopy`、`listConflicts` |
| `attachment-sync.ts` | `uploadPendingAttachments`、`downloadMissingAttachments`、`deleteRemoteAttachments` |
| `sync-status.ts` | `computeSyncBadge`、`formatSyncText` |

## 8. Store（Pinia）

| 文件 | 关键 actions |
| --- | --- |
| `auth.store.ts` | `loginWithPkce`、`loginWithDeviceCode`、`logout`、`refreshUser`、`hasPermission`、`enterOfflineMode` |
| `settings.store.ts` | `load`、`saveServer`、`testServer`、`loadFeatureFlags`、`setAppearance` |
| `network.store.ts` | `start`、`stop`、`check` |
| `sync.store.ts` | `syncNow`、`refreshStatus` |
| `project.store.ts` | `loadProjects`、`loadProject`、`createProject`、`renameProject`、`deleteProject`、`duplicateProject`、`toggleFavorite` |
| `route.store.ts` | `loadRoutes`、`createRoute`、`loadRoute`、`updateRoute`、`deleteRoute`、`setPrimary`、`saveLayout`、`enterEdit/exitEdit`、`undo/redo`、`addStep/updateStep/deleteStep/reorder` |
| `step.store.ts` | `loadStep`、`updateStep`、`runSingleStep`、`applyCandidate`、`updateConditions`、`saveStoichTable`、`linkNote` |
| `experiment.store.ts` | `loadExperiment`、`createExperiment`、`updateExperiment`、`addEvent`、`updateEvent`、`deleteEvent`、`addAttachment`、`removeAttachment` |
| `note.store.ts` | `loadNotes`、`openNote`、`createNote`、`updateNote`、`deleteNote`、`link/unlink` |
| `message.store.ts` | `loadMessages`、`markRead`、`markAllRead`、`deleteMessage`、`refreshUnread` |
| `search.store.ts` | `setQuery`、`search`、`loadMore`、`recent`、`restoreState` |
| `tools.store.ts` | `lookupSubstance`、`parseStructure`、`recognizeImage`、`searchMaterials`、`calculatorState` |
| `provider.store.ts` | `loadProviders`、`createProvider`、`updateProvider`、`rotateToken`、`sendCommand`、`loadNodeStatus` |
| `ui.store.ts` | `toast`、`confirm`、`openActionSheet`、`openSheet` |

## 9. Composables

| 文件 | 函数 |
| --- | --- |
| `useNetwork/useOffline/useSync/usePermission/useToast/useBackButton/usePullToRefresh/useDebounce/useFilePicker/useCamera` | 基础能力（相机封装 Tauri camera/系统相机） |
| `useStructure.ts` | `render(smiles)`：本地缓存 → 服务端 depict → smiles-drawer 离线兜底 |
| `useJobProgress.ts` | 作业 SSE + 重连 + 取消/重试 + 完成后刷新路由/步骤 |
| `useStoich.ts` | `calc(rows, anchorId, field, value)`、`setReference`、`applyAssay`、`convertUnit`（调 `utils/stoich.ts`） |
| `useRecognition.ts` | `takePhoto(pickFromCamera/pickFromGallery)`、`recognize(file, context)`、`applyCandidate` |
| `useMaterialSearch.ts` | 中文/英文/别名/CAS/SMILES 搜索推荐；合并本地字典 + 缓存 + 在线查询 |
| `useLocalSearch.ts` | FTS5 搜索 + 防抖 + 分组 |

## 10. 核心组件

| 组件 | 说明 |
| --- | --- |
| `ProjectCard` / `TargetCard` / `RouteCard` | 项目卡片 / 目标产物卡 / 路线卡片 |
| `NewProjectSheet` | 目标输入（SMILES/名称/CAS/拍照/画结构/文件）+ 解析预览 + 创建 |
| `NewRouteSheet` | 5 种新建路线入口 |
| `RouteStepChain` / `RouteTree` / `RouteNetwork` | 步骤链（默认）/树/网络 |
| `RouteCanvasEditor` | 手动画路线画布 + 工具栏 |
| `SingleStepSheet` | 单步候选列表 + 采用 + 继续分析 |
| `StepCard` / `StepEditorSheet` | 步骤卡片 / 步骤编辑表单 |
| `StoichiometryTable` / `MaterialCell` | 投料表 + 单元格编辑/计算 |
| `AddMaterialSheet` | 添加物料 ActionSheet（搜索/画结构/拍照/常用/导入/手动） |
| `MaterialPickerSheet` | 物料搜索推荐（本地字典 + 远程） |
| `StructureEditorLazy` | Ketcher/RDKit 懒加载结构绘制 |
| `ConditionPanel` / `ConditionsSheet` | 条件展示 / AI 条件枚举选择 |
| `FeasibilityPanel` | 路线/步骤正向可行性评分 |
| `ExperimentForm` / `ExperimentTimeline` | 实验表单 / 时间线 |
| `TlcEventSheet` / `EventEditorSheet` | 点板记录 / 通用事件编辑 |
| `AttachmentGrid` / `AttachmentPicker` | 附件网格 / 拍照·相册·文件 |
| `CameraRecognizeSheet` | 拍照识别预览 + 候选结果 |
| `NoteCard` / `NoteForm` / `NoteLinkPicker` | 笔记 |
| `SearchResultGroup` / `SearchResultItem` | 搜索 |
| `MessageCard` / `MessageList` | 消息 |
| `ProviderNodePanel` | 我的算力节点控制（共享开关/模型/任务） |

## 11. 工具函数

| 文件 | 函数 |
| --- | --- |
| `utils/stoich.ts` | `computeStoich(rows, options)`、`calcFromAnchor`、`massToMoles`、`molesToMass`、`volumeFromMass`、`massFromVolume`、`volumeFromSolution`、`molesFromVolume`、`applyAssay`、`formatEquiv`、`formatMass`、`formatVolume` |
| `utils/reagents.ts` | `COMMON_REAGENTS`（含中文名/别名/CAS/SMILES/MW/密度/常见浓度/规格如 NaH 60%）、`searchCommonReagents(q)`、`presets` |
| `utils/recognize.ts` | `compressImage`、`extractCandidates`、`mergeCandidates` |
| `utils/search.ts` | `highlight(text, q)`、`groupResults`、`normalizeQuery` |
| `utils/smiles.ts` | `isLikelySmiles`、`extractSmiles`、`splitSmilesList` |
| `utils/export.ts` | `exportProjectMarkdown/Json`、`exportRouteMarkdown`、`exportExperimentMarkdown`、`buildBackupZip` |
| `utils/validators.ts` | 项目/路线/步骤/实验/TLC/物料/配置表单校验 |
| `utils/date.ts` / `format.ts` / `files.ts` / `url.ts` / `platform.ts` / `errors.ts` / `logger.ts` | 时间、格式化、文件、URL、平台、错误、脱敏日志 |

## 12. Tauri 2 壳（`src-tauri/`）

| 文件 | 函数/配置 |
| --- | --- |
| `tauri.conf.json` | identifier `com.retrosyn.app`、窗口、CSP、插件、Android 配置 |
| `src/commands/secure_store.rs` | `save_refresh_token`、`get_refresh_token`、`clear_refresh_token` |
| `src/commands/file.rs` | `pick_image`、`pick_file`、`save_export_file`、`get_app_data_dir` |
| `src/commands/camera.rs` | `take_photo`、`pick_from_gallery`（或系统选择器） |
| `src/commands/app_info.rs` | `get_app_info` |
| `src/commands/deep_link.rs` | `get_initial_deep_link`、`handle_deep_link` |
| `src/commands/network.rs` | `check_server_reachable` |

## 13. 测试

`tests/unit/{stoich,reagents,repos,sync,stores,search}.test.ts`；`tests/e2e/mobile/*`（项目→路线→步骤→实验→TLC→投料表→笔记→搜索→消息→设置）；`tests/e2e/offline/*`（离线编辑、拍照存附件、恢复联网同步、冲突）；`tests/e2e/recognition/*`（mock 识别接口）。

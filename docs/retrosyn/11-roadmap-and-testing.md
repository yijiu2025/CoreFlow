# 11 · 开发计划、验收、测试与风险（已整理）

> 📐 设计稿·未实现。当前只整理文档与页面设计；**用户明确说「开始写代码」后才进入实现**。
> 排期 1–2 人估算；先评审页面/交互（[06](./06-ui-pages-and-buttons.md)），再锁 MVP 范围。

## 1. 阶段总览

| 阶段 | 周期 | 目标 | 交付 | 验收 |
| --- | --- | --- | --- | --- |
| P0 页面/交互评审 | 2–4 天 | 锁页面、导航、按钮、MVP | 页面清单确认；MVP 勾选表；待确认项清零 | 用户确认 [06](./06-ui-pages-and-buttons.md) |
| P1 后端数据/API | 7–10 天 | CoreFlow `retrosyn` 模块 | models/migrations/dao/services/routes（项目/路线/步骤/实验/事件/附件/笔记/消息/搜索/作业/分享/配额）；mock 推理；测试 | Fastify inject 全链路通过；无模型可 CRUD/同步/搜索/配额 |
| P2 推理服务 | 7–10 天 | `retrosyn-infer` RSIP v1 | FastAPI + 模型进程 + chem_toolkit + predict/search/feasibility + `/admin` + `/connect` 骨架 + Docker | uspto50k 端到端；feasibility mock/真实；cancel/stale |
| P3 前端基座 | 7–10 天 | 移动优先骨架 + 离线层 | Vue 工程、路由、LiquidGlass 壳层、SQLite/FTS5/repos、Outbox/Sync、HTTP/SSE、PKCE/Device、PWA | 375px 可登录/离线；本地 CRUD/搜索/同步测试通过 |
| P4 项目/路线/步骤页面 | 10–14 天 | 主流程 UI | 项目首页/详情、路线列表/详情（步骤链/树/网络）、新建项目、新建路线 5 方式、路线画布、步骤详情、StepEditor、SingleStepSheet、FeasibilityPanel | 按 [06](./06-ui-pages-and-buttons.md) 逐按钮验收；离线/在线两条路径 |
| P5 投料表/实验/时间线 | 7–10 天 | 核心实验闭环 | StoichiometryTable、条件生成/手动、物料搜索/画结构/拍照识别、实验详情、时间线、TLC、附件、时间戳 | 计算用例（NaH 60%/2.5M/密度/单位）全过；照片时间正确 |
| P6 笔记/消息/搜索/工具 | 5–7 天 | 辅助能力 | 笔记 CRUD/关联/附件；消息中心；全局搜索（FTS5+服务端）；物质查询/结构工具/投料计算器；分享页 | 搜索返回保留状态；笔记离线同步；消息未读/跳转 |
| P7 LLM 与识别 | 5–7 天 | AI 分析 + 拍照识别 | Node LLM 编排（官方/自建、SSE、模块按 P0 确认）；条件枚举/追问；`/chem/recognize` | mock/真实 LLM 流式；识别候选确认回填；key 安全 |
| P8 Provider Pool/节点后台 | 5–7 天 | 社区算力 | provider 注册/心跳/claim/lease/超时；`--connect` 空闲接单；`/admin`；App 我的算力节点页 | 两节点联调：空闲接单、暂停、断线回队、回退官方 |
| P9 Android 打包/加固发布 | 7–10 天 | 可上线 beta | Tauri 工程/插件/相机/深链/签名；安全审查；限频/监控/备份；部署文档；UAT | Android 验收清单通过；断网/冲突/重启演练通过 |

**MVP 发布点建议**：P3+P4+P5 核心 = 项目→路线→步骤→实验/投料表/TLC→离线同步→PWA；Tauri/笔记/消息/搜索/LLM/识别/Provider 可紧随其后（按 P0 勾选）。

## 2. 测试矩阵

| 层 | 工具 | 重点 |
| --- | --- | --- |
| 后端单元/API | Jest + Fastify inject | quota、SSRF 守卫（localhost/私网/元数据/重定向/十进制 IP/IPv6 映射）、stoich、route-graph、projects/routes/steps/experiments/events/notes/messages/search/share/sync/providers |
| 后端契约 | mock RSIP/LLM/OCR | Official/Custom/Community provider、SSE、stale、lease 过期/重试、识别候选 schema |
| 推理 | pytest + smoke | chem_toolkit、model_manager、job_manager、feasibility、provider_agent 空闲调度 |
| 前端单元 | Vitest | `utils/stoich`（NaH 60%、2.5M、密度、单位切换）、reagents 中文搜索、FTS、outbox、stores |
| 前端 E2E | Playwright 390×844 | 项目→路线→步骤→实验→TLC→投料表→笔记→搜索→消息→设置；离线/同步冲突；画布/画结构 |
| Android | 手工/自动化 | 相机拍照、TLC 照片时间、SQLite/FTS、深链登录、离线、通知、物理返回 |
| 安全 | 单测+手工 | SSRF、越权、密钥泄漏、附件上传、Provider token、分享 token |

### 关键用例
- **投料表**：输入基准质量联动；mg/g、mL/L 切换；液体密度换算；2.5 M 溶液体积；NaH 60% 实际称量=`理论/0.6`；溶液模式不二次乘含量；修改任一格成为新锚点。
- **时间**：事件 occurred_at 自动、照片 captured_at 读取、离线同步保留、人工修正保留原值。
- **搜索**：本地 FTS5 + 在线合并；点结果返回保留关键词/筛选/滚动。
- **Provider**：空闲/忙/暂停/离线状态；本地作业优先；lease 过期回队≤2 次后回退；45s 无心跳离线；队列满 429/队列 TTL 超时。
- **正向可行性**：步骤/路线评分、问题步骤高亮、重新分析、离线禁用。

## 3. 风险与应对

| 风险 | 应对 |
| --- | --- |
| 页面/交互需求继续迭代 | 先评审 [06](./06-ui-pages-and-buttons.md)，记录到反馈日志后统一更新 |
| 投料表计算边界多 | 纯函数 + 表格化测试；前端离线与后端校验同公式；单位/含量/浓度用例覆盖 |
| 拍照识别准确率 | 候选列表 + 用户确认 + 手动修正；v1 标签 OCR/视觉 + 物质库匹配；结构式图片识别放二期 |
| 手动画布复杂 | 首版最小可用（加节点/步骤/连接/拖动/保存/可行性），高级布局迭代 |
| Provider Pool 可靠性 | 租约/心跳/重试/回退/队列背压；先私有/小范围再公开池 |
| Tauri 插件/相机构建 | P3 早期先起最小 Tauri 验证 SQL/相机/深链；PWA 兜底 |
| 离线同步冲突 | 规范化实体 + rev 乐观锁 + 显式冲突选择 + 备份 |
| LiquidGlass 低端机性能 | CSS 降级、限制玻璃组件、画布不用玻璃、真机早测 |

## 4. 待 P0 确认（不阻塞文档整理）

1. LLM 模块：**12 个全部启用**，按步骤内位置放按钮触发（已确认）。
2. 默认模型：**`uspto50k`**，全部模型支持手动切换（已确认）。
3. 官方云端 GPU 地址与部署方式。
4. 注册/会员/分享/Provider 共享默认开关。
5. PDF 导出：**非首期，不做**。
6. Android 包名：**`com.retrosyn.app`**（已确认）。
7. 拍照识别：**v1 使用 OCR**。

## 5. 下一步

1. 用户评审 [06](./06-ui-pages-and-buttons.md) 页面/交互与 [12-feedback-log.md](./12-feedback-log.md) 汇总。
2. 评审后输出 MVP 功能勾选表 + 接口 JSON Schema + 最终数据字段。
3. 用户说「开始写代码」后，P1/P2 并行启动。

## 6. 2026-12-23 调整：三端开发与仓库准备

- P0 增加：确认三仓名/可见性；开始开发时按 [14-repo-and-github-plan.md](./14-repo-and-github-plan.md) 配置 GitHub、建空仓、接 CI、建 `guide/requirements.md` + KX 架构文件（skill requirement-intake）。
- 阶段归属：
  - P1 → `E:\retrosyn\backend`（服务器后端，`retrosyn` 模块）
  - P2 → `E:\retrosyn\model-backend`（模型提供后端，多用户模式 + `/admin` + `--connect` + 社区 Provider）
  - P3–P7 → `E:\retrosyn\frontend`（前端，手机优先 + 桌面大屏适配）
- 遵循 fullstack-rules v2.14.0：固定执行顺序（外部 API curl → 后端 → curl → 前端 → 全链路）、无假数据、curl 验证、feature-first、lucide 图标、D1–D7（LiquidGlass 为例外）、单文件≤1000 行、分支/提交规范、CI 门禁。

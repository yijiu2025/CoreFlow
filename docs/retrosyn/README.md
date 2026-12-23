# retrosyn 设计文档总入口

> 📐 **设计稿·未实现**（2026-12-22 立项，2026-12-23 按用户反馈整理汇总）
>
> 本目录是新一代有机合成分析软件 **retrosyn** 的架构与开发计划。按主题分文件，
> 每份文件只讲一件事，避免把架构、界面、数据、后端、推理、打包混在一起。

## 一句话定位

**项目化、移动优先的有机合成分析与实验记录应用**：保留旧版 RetroChimera 逆合成模型能力，
以 CoreFlow 作为唯一业务后端，Android（Tauri 2）与 PWA 共用一套 Vue 前端；
**本地离线可用**（查看/编辑路线、实验记录、草稿），**远程分析按需联网**（单步/多步搜索、LLM 工艺分析）。

## 文档地图

| 文档 | 内容 |
| --- | --- |
| [01-old-system-audit.md](./01-old-system-audit.md) | 旧系统（F:\retrochimera + retroweb）盘点：组成、优点、问题根因、可复用资产 |
| [02-goals-and-decisions.md](./02-goals-and-decisions.md) | 目标、范围、已确认决策、非目标、术语表 |
| [03-architecture.md](./03-architecture.md) | 总体架构、部署形态、分层职责、关键流程、协议总览 |
| [04-security-and-auth.md](./04-security-and-auth.md) | 认证（Web/Android）、PBAC、配额、分享、SSRF 外发 URL 守卫、密钥与文件安全 |
| [05-data-storage-and-sync.md](./05-data-storage-and-sync.md) | 服务端 MySQL 模型、手机端 SQLite 模型、离线优先与同步协议、手动路线编辑数据 |
| [06-ui-pages-and-buttons.md](./06-ui-pages-and-buttons.md) | 页面/导航/逐按钮规格（项目→路线→步骤→实验→TLC/投料表；笔记/搜索/消息/工具/设置/Provider） |
| [07-frontend-structure.md](./07-frontend-structure.md) | 前端目录、文件、组件、store、composable、工具函数清单 |
| [08-backend-structure.md](./08-backend-structure.md) | CoreFlow 的 `src/app/retrosyn`、`src/api/retrosyn`、`src/models/retrosyn`、迁移与函数清单 |
| [09-inference-service.md](./09-inference-service.md) | Python 推理服务 `retrosyn-infer`：目录、协议、模型生命周期、部署与本地/云端模式 |
| [10-mobile-packaging.md](./10-mobile-packaging.md) | PWA + Tauri 2（Android 优先）打包、离线存储、原生能力、为何不用 PakePlus |
| [11-roadmap-and-testing.md](./11-roadmap-and-testing.md) | 分阶段开发计划、验收标准、测试矩阵、风险与待确认项 |
| [12-feedback-log.md](./12-feedback-log.md) | 快速交流记录与设计调整（用户口头建议、待确认项；未实现） |
| [13-working-rules.md](./13-working-rules.md) | 工作规则：优先 UI 设计与交互，文档与回答保持精简 |
| [14-repo-and-github-plan.md](./14-repo-and-github-plan.md) | 三仓库分工、开发 skill 约束、GitHub 建仓与初始化计划 |
| [15-model-weights-distribution.md](./15-model-weights-distribution.md) | 9GB 模型权重放置与分发分析（默认 uspto50k、对象存储 + 清单 + 下载脚本） |
| [16-local-first-and-hazard-policy.md](./16-local-first-and-hazard-policy.md) | 本地优先数据/云端仅备份；危险化学品分析限制（L0–L3 分级与拦截落点） |

## 阅读顺序

1. 先看 [01](./01-old-system-audit.md) / [02](./02-goals-and-decisions.md) 了解为什么重做、要做什么。
2. 再看 [03](./03-architecture.md) 建立整体心智模型。
3. 界面评审看 [06](./06-ui-pages-and-buttons.md)（页面与按钮是后续 MVP 边界的依据）。
4. 开发分工：前端 [07](./07-frontend-structure.md)、后端 [08](./08-backend-structure.md)、推理 [09](./09-inference-service.md)、打包 [10](./10-mobile-packaging.md)。
5. 排期与验收看 [11](./11-roadmap-and-testing.md)。

## 状态标记约定

- 📐 设计稿·未实现：本目录全部文档当前均为该状态。
- 后续实现时，在对应条目更新为「✅ 已落地」并附上代码路径/测试路径。
- 本目录是 CoreFlow 仓库文档的一部分，新增/改名文件时同步更新本页与 [docs/README.md](../README.md)。

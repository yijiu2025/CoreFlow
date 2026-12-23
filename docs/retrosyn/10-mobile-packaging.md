# 10 · 移动端打包与离线能力（已整理）

> 📐 设计稿·未实现。决策：**Android 优先（Tauri 2），不做 iOS**；Rust 只做 Tauri 2 壳与未来局部 WASM；不用 PakePlus 做正式产品。

## 1. 方案结论

| 方案 | 结论 | 原因 |
| --- | --- | --- |
| PWA | 必做（基线/兜底） | 零上架、秒更新、桌面/移动共用 |
| Tauri 2 | Android 主方案（+ 桌面可选） | Rust 壳、小包、Android 支持稳定、可接原生相机/SQLite/深链 |
| PakePlus | 不用于正式产品 | 前端闭源、仅个人使用/禁商用、云构建公开仓、移动签名上架未覆盖 |
| Capacitor | 未来 iOS 备选 | 如需 iOS 再评估（复用同一 dist） |

## 2. Tauri 2 Android

- 工具链：Node 22+、Rust + Android targets、Android SDK/NDK、JDK 17、签名 keystore（不入库）。
- 配置：`identifier: com.retrosyn.app`、CSP 白名单、`frontendDist: ../dist`；插件最小权限：
  `tauri-plugin-sql`、`fs`、`dialog`、`deep-link`、`notification`、`os`、`http`、`stronghold` 或 keyring、相机（系统相机/文件选择器或 `tauri-plugin-camera`）。
- Android 权限：`INTERNET`、`ACCESS_NETWORK_STATE`、`POST_NOTIFICATIONS`、相机/相册按需（优先系统选择器减少权限）。
- 原生模块：`secure_store.rs`（refresh token）、`file.rs`（文件选择/保存/目录）、`camera.rs`（拍照/相册）、`deep_link.rs`、`app_info.rs`、`network.rs`。
- 构建：`npm run tauri android build -- --apk`（或 `--aab`）；PWA 产物 `webapps/retrosyn/`。

## 3. 本地存储

```
App 私有数据目录/
├─ retrosyn.db              # SQLite + FTS5 搜索索引
├─ attachments/<yyyy>/<mm>/<uuid>.<ext>
├─ thumbnails/
├─ exports/
└─ logs/（脱敏，可关闭）
```

- 本地表/同步字段见 [05](./05-data-storage-and-sync.md) §3；附件按需保留/清理；支持导出/导入 ZIP 备份。
- 离线优先：所有编辑先写本地事务 + Outbox。

## 4. 离线行为（已按新功能更新）

| 能力 | 离线 | 说明 |
| --- | --- | --- |
| 项目/路线/步骤查看、手动编辑 | ✅ | SQLite + 本地重算路线图 |
| 路线画布手动画/拖拽 | ✅ | 本地保存 layout + Outbox |
| 反应条件/投料表编辑与计算 | ✅ | `utils/stoich.ts` 纯函数离线算（含量折算/密度/浓度/单位） |
| 实验记录/时间线/点板 TLC | ✅ | 自动时间本地保留；照片本地保存待上传 |
| 拍照/相册 | ✅ | 照片落盘；可存为实验事件附件；识别需联网（进待识别队列） |
| 笔记读写 | ✅ | 本地 SQLite + 同步 |
| 搜索 | ✅ | 本地 FTS5 搜项目/产物/步骤/实验/笔记；联网合并服务端 |
| 导出 Markdown/JSON/备份 | ✅ | 本地生成并保存/分享 |
| 物质查询 | ⚠️ | 仅本地缓存/收藏/内置常用试剂 |
| 单步/多步/正向可行性 | ❌ | 按钮禁用；可保存草稿/待分析队列 |
| LLM 分析/条件枚举/追问 | ❌ | 禁用，提示需联网 |
| 拍照识别（OCR） | ❌ | 照片可先存，联网后重试 |
| 分享/同步/登录/消息发送 | ❌ | 需联网；消息显示本地缓存 |

## 5. 登录与深链

- PKCE：系统浏览器 `/oauth2.1/authorize`（`client_id=retrosyn-mobile`、`retrosyn://auth/callback`）→ 深链校验 state → `/oauth2.1/token`。
- 备选 Device Flow：`/oauth2.1/device_authorization` + `/oauth2.1/device/token`。
- refresh_token 入 Keystore；access_token 仅内存。
- 深链：`retrosyn://auth/callback`、`project/:id`、`route/:id`、`step/:id`、`experiment/:id`、`note/:id`、`share/:token`。

## 6. 拍照与时间

- 相机/相册入口：投料表添加物料、新建项目目标、结构式工具、实验附件、TLC 点板、事件添加。
- 拍摄图片自动读取 EXIF/设备时间写 `captured_at`；事件 `occurred_at` 自动记录（可改，保留原始）；离线保留本地时间。
- 图片压缩后再上传/保存；缩略图本地生成。

## 7. 发布与验收

- 门禁：type-check、lint、单测、Playwright 移动 E2E（项目→路线→步骤→实验→TLC→投料表→笔记→搜索→消息）、离线 E2E、后端测试。
- 产物：APK（侧载/内测）、AAB（商店）、PWA dist；签名 secrets 注入，不出现在仓库。
- Android 验收补充：
  - [ ] 拍照→存为实验事件/TLC 照片，时间自动带出
  - [ ] 离线画路线/编辑投料表（含 NaH 60%/2.5M）计算正确
  - [ ] 本地 FTS 搜索项目/步骤/实验/笔记，返回保留状态
  - [ ] 恢复联网同步与冲突处理
  - [ ] 我的算力节点页可查看/暂停共享（如已绑定）
  - [ ] 深链 / 物理返回 / 横屏画布

## 8. 手机优先 + 电脑大屏适配（2026-12-23 补充）

- 同一套 `E:\retrosyn\frontend` 代码与逻辑（路由/Store/API/SQLite/同步），按断点适配：
  - `<768px`：底部 4 Tab、单列、GlassSheet 抽屉、相机、下拉刷新。
  - `768–1199px`：双栏主从（项目列表 + 详情）、侧栏可展开；底部 Tab 或侧边导航二选一。
  - `≥1200px`：左侧侧边导航（替代底部 Tab）+ 顶栏；项目/路线主从双栏；宽投料表、宽路线画布；鼠标悬浮/右键、键盘快捷键、拖拽。
- 桌面端交付：PWA 直接浏览器使用；可选 Tauri 2 桌面壳（复用同一 `src-tauri` 工程），Android 仍为主要移动端。
- 交互差异只影响布局/输入方式，不改业务逻辑；测试覆盖手机与桌面两档视口。

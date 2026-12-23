# 04 · 安全、认证、权限与外发 URL 守卫（已整理）

> 📐 设计稿·未实现。覆盖认证、PBAC、配额、分享、Provider Pool、拍照识别、SSRF 守卫、密钥与文件安全。

## 1. 认证

| 端 | 登录方式 | 凭证 |
| --- | --- | --- |
| PWA / 桌面浏览器 | CoreFlow oauth21 会话 | `sid` HttpOnly Cookie（`sid_r` 续期） |
| Android（Tauri 2） | OAuth 2.1 PKCE（系统浏览器）或 Device Flow | access_token 仅内存；refresh_token 存 Keystore/Stronghold |
| 离线使用 | 不强制登录 | 本地 SQLite；不存服务端 token；联网后可登录绑定并同步 |

- Android 登录：`GET /oauth2.1/authorize`（`client_id=retrosyn-mobile`、`redirect_uri=retrosyn://auth/callback`、PKCE S256）→ 深链回调校验 state → `POST /oauth2.1/token`；备选 `/oauth2.1/device_authorization` + `/device/token`。
- 🔴 不用 iframe SSO 塞进 Android WebView。
- access_token 不写 localStorage/IndexedDB/SQLite；refresh_token 只进系统安全存储；日志不打印 token/key/Cookie。

## 2. 权限（PBAC）

| 权限码 | 说明 |
| --- | --- |
| `retrosyn:project:read` / `write` / `delete` | 项目（含路线/步骤/分析）读/写/删 |
| `retrosyn:job:run` | 提交预测/搜索/可行性/识别/LLM 作业 |
| `retrosyn:experiment:read` / `write` / `delete` | 实验记录与时间线事件/附件 |
| `retrosyn:note:read` / `write` / `delete` | 笔记 |
| `retrosyn:llm:use` / `retrosyn:llm:profile` | LLM 分析与个人配置 |
| `retrosyn:compute:profile` | 推理源（官方/自建/自定义/我的节点） |
| `retrosyn:provider:share` | 注册/启用自己的算力节点、共享算力 |
| `retrosyn:share:create` | 创建分享 |
| `retrosyn:admin:model` / `retrosyn:admin:config` | 模型管理 / 应用配置 |
| `retrosyn:quota:member` | 会员配额 |

角色：`retrosyn_user`（默认）、`retrosyn_member`、`retrosyn_admin`（必须存在，供超管自动追加）。

## 3. 配额与开关

- 普通 2 个项目 / 会员 50（`RETROSIN_QUOTA_FREE/MEMBER` 可配）；判定按 `{allows, denies}` 权限集合（修正旧 `Array.isArray(perms)` 错误）。
- 校验入口：新建项目、复制项目、导入；软删项目仍占配额。
- 开关：`RETROSIN_REGISTRATION_ENABLED`、`RETROSIN_MEMBER_ENABLED`、`RETROSIN_SHARE_ENABLED`、`RETROSIN_PROVIDER_SHARE_ENABLED`；后端强制校验，前端只隐藏入口。

## 4. 分享安全

- token 高熵随机，服务端存哈希；支持过期、撤销、访问计数。
- 只读范围：project/route/experiment/note 可选；不暴露用户信息、LLM/推理配置、内部 ID。
- 公开解析 `GET /shares/resolve/:token` 限频；保存副本需登录并计入配额；撤销立即失效。

## 5. 密钥与 LLM 安全

- 用户 LLM profile `api_key` 用 `framework/keys` 加密存储；接口只回掩码；更新留空不改 key。
- 官方 key 只存在服务端环境；Node 调 LLM 时内存解密使用，不写日志、不传 Python。
- 自定义推理 profile key 同样加密；备份导出剔除所有 key。

## 6. 外发 URL 守卫（SSRF，强制）

> 🔴 服务端发起的、目标地址来自用户配置/请求参数的请求（LLM base_url、自定义推理 base_url、拍照识别外部服务、物质查询抓取等）必须先过 `assertSafeOutboundUrl()`。

1. 仅允许 `http:` / `https:`；拒绝 `file:`/`ftp:`/`gopher:`/`data:` 等；拒绝带用户名密码 URL。
2. DNS 解析所有 A/AAAA 并检查：拒绝 `localhost`/`*.local`；环回 `127.0.0.0/8`、`::1`；私有 `10/8`、`172.16/12`、`192.168/16`、`fc00::/7`；链路本地/元数据 `169.254/16`、`fe80::/10`；保留/组播/未指定 `0.0.0.0/8`、`100.64/10`、`224/4`、`240/4`、`::`、`ff00::/8`；拒绝 IPv4-mapped IPv6 绕过。
3. 解析后按已校验 IP 连接（防 DNS rebinding）；重定向最多 3 跳，每跳重检。
4. 超时与响应体上限；流式 SSE 单独限制首包/空闲超时。
5. 报错不泄露解析到的内网 IP。
6. 例外：部署级 `RETROSIN_INFER_URL`（Docker 内网服务名/IP）由运维 env 配置，非用户输入，仍校验协议；用户自定义 API / LLM 必须公网地址。局域网推理请用自建 CoreFlow 部署（形态 B）。

## 7. 文件与拍照识别安全

- 上传/附件需登录 + 对应写权限；大小限制（图片默认 20MB、文件 50MB）；扩展名+MIME+文件头魔数；拒绝脚本/可执行文件。
- 存私有存储 `storage/retrosyn/u/<ownerId>/...`；下载走鉴权；分享页用短期签名/代理；文件名不参与路径。
- 拍照识别：图片上传压缩；私有存储；识别结果需用户确认才回填；会话/用户隔离；临时图可删或保留为附件。
- 时间戳：`occurred_at`（设备）+ `server_received_at`（服务端）；允许用户修正 occurred_at 但保留原始值审计；不信任客户端时间做安全判断。

## 8. Provider Pool（社区算力）安全

| 风险 | 措施 |
| --- | --- |
| 提供者伪造/错误结果 | 结果 schema 校验 + SMILES 规范化/概率范围/步骤完整性校验；失败记录；后续声誉/黑名单 |
| 数据隐私（SMILES/路线可能敏感） | 任务不含用户身份、邮箱、LLM key；消费端需主动勾选「允许发送到社区算力」；区分私有池（本人/指定）与公开池；提供者端不落盘任务数据（执行后清理） |
| 提供者冒充/滥用 | 每个提供者独立高熵 token（哈希存储）；可轮换/吊销；心跳+租约；限频/限并发 |
| 提供者离线/失联 | 45s 无心跳标离线；lease 过期自动回队（最多重试 2 次）再回退官方/失败；不阻塞消费端 |
| 空闲接单影响本地使用 | `idle_only` 默认开；本地作业优先；可释放社区租约；共享可一键暂停 |
| 中心被提供者拉爆 | claim 长轮询限频；队列上限/TTL；每提供者并发上限；队列满 429 |
| 提供者后台安全 | `/admin` 仅 loopback + 管理员 token；App 远程控制经中心鉴权下发指令；token 掩码显示 |

## 9. Tauri / Android 安全

- CSP 白名单只允许 self、配置的服务器域、必要资源；禁止任意 eval。
- Tauri capabilities 最小权限：SQL/fs/dialog/deep-link/notification/os/http/stronghold（或 keyring）；不启用 shell。
- 深链只处理 `retrosyn://auth/callback`、`/project/:id`、`/route/:id`、`/step/:id`、`/experiment/:id`、`/note/:id`、`/share/:token`。
- 本地 SQLite 在应用私有目录；Android 备份默认关闭或提示；导出备份可选加密（后续）。

## 10. 限频与审计

- 登录/注册/验证码沿用 oauth21；`/shares/resolve`、`/chem/substance`、`/chem/recognize`、`/llm/*`、`/provider/claim` 单独限频。
- 作业提交按用户限并发（普通同时 1 个 search）；超限 429 明确提示。
- 审计：项目/实验/笔记删除、分享创建撤销、模型加载、管理员配置、Provider 注册/吊销、SSRF 拒绝；错误不泄露堆栈/路径，统一 `RETROSIN_*` 错误码。

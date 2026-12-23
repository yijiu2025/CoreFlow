# coc-tracker

《部落冲突》升级数据解析与邮件提醒小服务：粘贴游戏导出的 JSON 快照，自动计算每项升级的完成时间，并按规则发邮件提醒。

独立小服务，自带网页界面和定时调度，**不依赖也不影响 CoreFlow 主服务**。

## 功能

- **网页粘贴解析**：将游戏导出的 JSON 整段粘贴进页面，解析所有带 `timer` 的升级项（建筑、陷阱、兵种、攻城机器、英雄、法术、宠物、英雄装备，含夜世界分组）
- **升级完成通知**：按 `数据时间 + timer` 推算完成时刻，到点发邮件
- **完成前提醒**：每项升级完成前 60 分钟（可配置）发邮件
- **每晚清单**：每天 20:00（可配置）汇总未来 12 小时（可配置）内将完成的升级，有内容才发
- **每日汇总**：每天 22:00（可配置）发送进行中 / 过去 24 小时已完成 / 未来 12 小时将完成统计
- **刷新快照不重复通知**：同一升级项在同一完成时间只通知一次

## 本地运行

```bash
cd coc-tracker
npm install
# 用 JSON 调试模式（不真正发信，邮件打印到控制台）先跑通
COC_MAIL_MODE=json COC_ACCESS_PASSWORD=test COC_MAIL_TO=me@example.com node server.js
```

打开 <http://127.0.0.1:8787>，用户 `admin` / 密码 `test`（Basic Auth），粘贴数据即可。

运行测试：

```bash
node --test
```

## 部署到服务器（Docker Compose）

```bash
# 1. 将仓库（或整个 coc-tracker 目录）放到服务器
cd coc-tracker

# 2. 配置环境变量
cp .env.example .env
vi .env   # 至少修改 COC_ACCESS_PASSWORD、COC_MAIL_TO、SMTP_* 配置

# 3. 构建并启动
docker compose up -d --build

# 4. 查看日志
docker compose logs -f

# 5. 访问
#    http://服务器IP:8787  （端口由宿主机 .env 的 COC_HOST_PORT 控制）
#    或通过现有 nginx 反向代理到 127.0.0.1:8787 并启用 HTTPS
```

启动后在页面点击「发送测试邮件」验证 SMTP，然后粘贴数据并保存。

状态文件保存在命名卷 `coc-data`（容器内 `/app/data/state.json`），重建容器不丢失。

### 更新

```bash
git pull
cd coc-tracker
docker compose up -d --build
```

## 环境变量

| 变量                          | 默认值               | 说明                                                  |
| ----------------------------- | -------------------- | ----------------------------------------------------- |
| `PORT`                        | `8787`               | 监听端口（容器内固定 8787）                           |
| `COC_HOST_PORT`               | `8787`               | Docker Compose 宿主机映射端口                         |
| `COC_TZ`                      | `Asia/Shanghai`      | 展示与每日定时判断使用的时区                          |
| `COC_ACCESS_USER`             | `admin`              | Basic Auth 用户名                                     |
| `COC_ACCESS_PASSWORD`         | 空                   | Basic Auth 密码；**留空表示无访问保护**，强烈建议设置 |
| `COC_MAIL_TO`                 | `SMTP_USER`          | 收件邮箱                                              |
| `SMTP_SERVER`                 | 空                   | SMTP 服务器地址（兼容别名 `SMTP_HOST`）               |
| `SMTP_PORT`                   | `465`                | SMTP 端口                                             |
| `SMTP_USE_SSL`                | 端口 465 时为 `true` | 是否使用 SSL（非 SSL 强制 STARTTLS）                  |
| `SMTP_USER` / `SMTP_PASSWORD` | 空                   | SMTP 账号与授权码/密码                                |
| `SMTP_FROM`                   | `SMTP_USER`          | 发件人                                                |
| `COC_MAIL_PREFIX`             | `【部落冲突提醒】`   | 邮件主题前缀                                          |
| `COC_MAIL_MODE`               | `smtp`               | 设为 `json` 时只打印邮件内容，不真正发信              |
| `COC_EVENING_TIME`            | `20:00`              | 每晚清单发送时间                                      |
| `COC_EVENING_WINDOW_HOURS`    | `12`                 | 每晚清单统计未来多少小时内完成的升级                  |
| `COC_REMIND_BEFORE_MIN`       | `60`                 | 完成前多少分钟提醒                                    |
| `COC_SUMMARY_TIME`            | `22:00`              | 每日汇总时间                                          |
| `COC_TICK_INTERVAL_MS`        | `15000`              | 调度轮询间隔（毫秒）                                  |
| `COC_DATA_DIR`                | `coc-tracker/data`   | 状态目录（容器内 `/app/data`）                        |

## 说明与限制

- 部落冲突官方 API 不提供升级倒计时与建筑/英雄库存，因此本工具基于**你最后一次粘贴的快照**计时；粘贴新快照会替换旧快照并重新安排提醒。
- 如果长时间不更新快照，实际升级可能早于推算时间；每日汇总和邮件里会对超过 24 小时的快照给出提醒。
- 去重键 = 分组 + 数据 ID + 预计完成时间（同一秒多座相同建筑按顺序编号），刷新快照只要完成时间不变就不会重复发信；发送失败会每 60 秒重试。
- 页面里的建筑、兵种等以「类型 + 数据 ID」展示（英雄有中文名），因为快照本身不含名称映射；这不影响倒计时与提醒。
- 服务监听 `0.0.0.0:8787`，请至少设置 `COC_ACCESS_PASSWORD`，公网部署建议配合 nginx + HTTPS。

## HTTP 接口

除 `/healthz` 外都需要 Basic Auth。

| 方法   | 路径              | 说明                                                                |
| ------ | ----------------- | ------------------------------------------------------------------- |
| `GET`  | `/healthz`        | 健康检查，返回 `{ ok: true }`                                       |
| `GET`  | `/`               | 网页界面                                                            |
| `GET`  | `/api/state`      | 当前快照、升级列表、设置与发送记录                                  |
| `POST` | `/api/snapshot`   | 保存新快照；请求体可为 `{ "text": "<粘贴的JSON>" }` 或直接粘贴 JSON |
| `POST` | `/api/test-email` | 用当前配置发一封测试邮件                                            |

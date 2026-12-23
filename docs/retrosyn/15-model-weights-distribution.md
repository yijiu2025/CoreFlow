# 15 · 模型权重（9GB）放置与分发分析

> 📐 设计稿·未实现（2026-12-23）。决策：`F:/retrochimera/core` 复制进 `model-backend/core/`（代码已入库）；
> 权重不进 git、不进镜像；默认模型 `uspto50k`，全部模型支持手动切换。

## 1. 现状盘点（本机 F:/retrochimera/models 实测）

| 模型 key | 目录 | 解压后 | 压缩包 | 说明 |
| --- | --- | --- | --- | --- |
| `uspto50k` | `retrochimera_uspto50k` | 约 408MB | 约 272MB | **默认模型**（轻量、启动快） |
| `pistachio` | `retrochimera_pistachio` | 约 4.4GB | 约 4.0GB | 主推，性能最强（正式推荐） |
| `uspto_full` | `retrochimera_uspto_full` | 约 4.9GB | 约 4.3GB | USPTO 全量 |
| `forward_pistachio` | `forwardchimera_denovo_pistachio` | 约 875MB | 约 797MB | 正向可行性过滤/feasibility（附件模型） |

- 全部解压后约 10.6GB；压缩包约 9.4GB（“9GB 权重”口径）。
- `models/` 已在 `.gitignore` 中忽略；只入 git 的是 `model-backend/core/`（约 2MB 源码）。
- 权重目录通过 `RETROSIN_MODELS_DIR` 配置；模型后端按目录名扫描安装状态。

## 2. 放置位置

| 部署形态 | 权重放哪 | 推荐 |
| --- | --- | --- |
| 本地开发/自建 | `<repo>/model-backend/models/` 或任意目录（`RETROSIN_MODELS_DIR`） | 可直接把 `F:/retrochimera/models` 拷过去 |
| 官方云端 GPU | GPU 主机持久化磁盘/云盘 `/opt/retrosyn-models`（容器只读挂载 `/models`） | `RETROSIN_MODELS_DIR=/models`；**不要 COPY 进 Docker 镜像** |
| 云主机冷启动 | 对象存储（OSS/S3/R2）→ 初始化脚本下载到本地盘 | 首次下载后可复用；多实例共享同一对象存储缓存 |
| 社区算力节点 | 提供者自己机器 `models/` | 只加载愿意共享的模型；未安装模型不参与接单 |
| 自定义推理 API | 用户自行部署的 `model-backend` | 同 `RETROSIN_MODELS_DIR` 约定 |

- 不建议 Git LFS / npm / GitHub Release 托管 4GB 单文件（仓库和下载体验差、限流、不能断点续传）。
- 不要把权重打进 Docker 镜像（镜像层 9GB，构建慢、分发难、更新成本高）。

## 3. 分发方案（推荐：对象存储 + 清单 + 下载脚本）

```
manifest.json（随仓库/服务端提供）
{
  "version": "1",
  "models": {
    "uspto50k": { "dir": "retrochimera_uspto50k", "size": 272000000, "sha256": "...", "urls": ["https://..."] },
    "pistachio": { "dir": "retrochimera_pistachio", "size": 4000000000, "sha256": "...", "urls": ["...", "官方 figshare"] },
    "uspto_full": { ... },
    "forward_pistachio": { ... }
  }
}
```

- `model-backend/scripts/download_model.py`（后续实现）：按 key 下载 → 断点续传 → SHA256 校验 → 解压到 `models/<dir>` → 写 `.installed.json`；支持 `--model uspto50k|pistachio|all`、`--checksum`、`--mirror`。
- 官方分发包放对象存储/CDN（带鉴权或公开只读），同时保留上游 figshare 链接作为备用；国内/海外可多镜像。
- 默认只预装 `uspto50k`（约 272MB 压缩包），其余按需下载/在 `/admin` 模型管理中触发。
- 权重升级：新版本放新目录/新 manifest 版本，校验 SHA256；旧版本保留回滚；`models/` 不随数据库备份，重新下载即可。

## 4. 各场景流程

1. **官方云端**：GPU 主机挂载持久盘 → 初始化任务下载/解压默认 `uspto50k` → 管理员在 `/admin` 或 App「模型管理」切换到 `pistachio`（按需下载）→ 权重常驻。
2. **本地自建**：用户直接拷贝 `F:/retrochimera/models` 到 `model-backend/models/`，或运行下载脚本；Docker 挂载 `-v /host/models:/models:ro`。
3. **社区提供者（`--connect`）**：节点安装模型后启动；心跳上报 `models`/`accepting_jobs`；中心只派发节点已安装模型的作业；仅空闲接单。
4. **离线/内网**：从官方压缩包/网盘导入到 `models/`，无需联网下载；校验目录名与模型表一致。

## 5. 验收与注意

- 权重目录不含任何密钥/用户数据；模型服务只读挂载。
- 默认 `uspto50k` 缺失时 `/v1/models` 标记 `unavailable`，服务仍可启动并报明确错误；不会自动谎报 ready。
- 下载脚本必须校验 SHA256；解压后校验关键文件（`combined.ckpt`、模板库等）。
- 模型权重授权遵循上游条款，不随 MIT 代码许可分发；自建/第三方部署需遵守上游模型许可。
- 后续如需多机共享：NFS/对象存储缓存；GPU 推理服务单实例单 GPU，多实例需独立权重缓存。

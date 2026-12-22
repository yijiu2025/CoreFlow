/**
 * 一次性内容种子：GitHub 项目收藏 —— OXR
 *
 * 来源视频：抖音 @阿甘探AI《国产开源模型拿下三榜第一，OCR“新物种”，OXR》（2026-10-27）
 *   https://www.douyin.com/jingxuan?modal_id=7701322822542560566
 * 官方仓库：https://github.com/SoMarkAI/OXR
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `github-favorite`「GitHub 项目收藏」（14 个积木，含 github-project 项目卡；tags 补 `github`）；
 *   2. 集合「开源项目 / GitHub 收藏」；
 *   3. 条目「OXR：开源文档解析模型（1.3B 参数，三榜第一）」，visibility=admin_only（进入审核），tags 含 `github`；
 *   4. 7 张截图（视频关键帧 + 官方 README 图，role=gallery-image）+ 自包含 HTML 交互预览（media-html）+ 截图满版封面（role=cover）。
 *
 * 用法：node --env-file=.env scripts/vault/seed-oxr.mjs
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import { loadAllModels } from '../../src/framework/persistence/db/models.js';
import { getModel } from '../../src/framework/persistence/db/index.js';
import { logStdout } from '../../src/framework/support/log/index.js';
import templateService from '../../src/app/vault/services/template.service.js';
import collectionService from '../../src/app/vault/services/collection.service.js';
import itemService from '../../src/app/vault/services/item.service.js';
import fileService from '../../src/app/vault/services/file.service.js';
import itemDao from '../../src/app/vault/dao/item.dao.js';
import fileDao from '../../src/app/vault/dao/file.dao.js';
import { SCREENSHOTS, SHOTS, buildHtmlDemo, COVER_HTML } from './oxr-demo.mjs';

const TEMPLATE_CODE = 'github-favorite';
const TEMPLATE_BLOCKS = [
  'content-head',
  'media-block',
  'gallery-block',
  'file-block',
  'github-project',
  'workflow-block',
  'principles-block',
  'compare-block',
  'steps-block',
  'prompt-block',
  'checklist-block',
  'faq-block',
  'markdown-block',
  'links-block'
];

const ITEM_TITLE = 'OXR：开源文档解析模型（1.3B 参数，三榜第一）';
const ITEM_SUMMARY =
  'SoMark 团队开源文档解析模型 OXR（Optical Everything Recognition）：1.3B 参数，在 olmOCR-Bench / OmniDocBench / DocParsingBench 三榜第一；把 PDF 与文档图片解析成带布局坐标与阅读顺序的 Markdown / JSON，识别 13 类文档元素，版面分析独立可插拔，并用 RSI 自我迭代闭环做后训练。';
const ITEM_TAGS = ['github', 'GitHub 项目', 'OXR', 'OCR', '文字识别', '文档解析', '开源模型', 'VLM', 'SoMark'];
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7701322822542560566';

const TEMPLATE_AI_PROMPT = `用于生成「GitHub 项目收藏 / 开源项目档案」类条目。要求：
1) 先用 github-project 积木写项目卡：repo / repoUrl / homepageUrl / downloadUrl、version / platform / language / license / stars、tagline / description、features（功能亮点数组）；地址只填 http/https，不编造网址与数据；
2) 用 compare-block 对比版本或替代方案，steps-block 写下载与安装步骤，principles-block 写使用 / 评估原则，checklist-block 写安装前检查项；
3) prompt-block 提供可直接复制的提示词（选版本 / 安装排障 / 二次开发评估），faq-block 回答常见问题；
4) markdown-block 存完整笔记与速查表，links-block 列官方仓库、官网、Releases、原视频与上游项目；
5) 以视频与官方仓库 README 为准，标注视频版本与仓库当前版本的差异。`;

const COLLECTION_DOC = `# GitHub 收藏

收集值得收藏的 GitHub 开源项目：用「GitHub 项目卡」积木集中展示项目功能、地址（仓库 / 官网 / 下载）与项目描述，再配版本对比、安装步骤和常见问题，方便自己回查，也方便直接交给 AI 了解和使用。

## 当前条目

- **HaloTV：开源无广告电视桌面（基于 Aerial）**：Null9797/halo-tv，视频介绍 3.0，仓库当前 5.2。
- **OXR：开源文档解析模型（1.3B 参数，三榜第一）**：SoMarkAI/OXR，把 PDF / 图片解析成带布局坐标的 Markdown / JSON，13 类文档元素，RSI 后训练闭环。

## 条目结构

1. **GitHub 项目卡**：项目名 / 一句话介绍 / 徽章（版本、平台、语言、协议、Star）/ 地址（可复制、可打开）/ 功能亮点 / 项目描述；
2. **版本对比与安装步骤**：标准版 / 守护版 / 轻量版怎么选，怎么装；
3. **常见问题与完整笔记**：视频讲了什么、仓库现在是什么状态、许可与注意事项。`;

/* ── 积木内容 ─────────────────────────────────────────────────────────── */

const projectOther = {
  tagline: '把 PDF 和文档图片变成 Agent-Friendly 数据的开源文档解析模型',
  description:
    'OXR（Optical Everything Recognition）是 SoMark 团队开源的新一代文档解析模型：从零预训练，1.3B 参数，在 olmOCR-Bench、OmniDocBench、DocParsingBench 三个文档解析榜单同时排名第一；把 PDF 与文档图片解析成带布局坐标和阅读顺序的 Markdown / JSON，支持 13 类文档元素。版面分析模块独立可插拔，可替换自定义版面模型；后训练阶段使用 RSI（递归自我改进）闭环，从真实文档寻找弱项并自动生成训练数据。',
  features: [
    {
      title: '三榜第一',
      desc: 'olmOCR-Bench 87.84、OmniDocBench 97.18、DocParsingBench 87.76（官方 README 数据），三个文档解析榜单同时排名第一。'
    },
    {
      title: '1.3B 参数 · 速度领先',
      desc: '仅 1.3B 参数；官方称在 RTX PRO 6000 的开源文档解析模型速度测试中排名第一，视频评价“速度也快的不像话”。'
    },
    {
      title: '13 类文档元素',
      desc: '标题、正文、表格、公式、图片、代码块、页眉、页脚、脚注、说明文字、印章、化学方程式、化学结构，均带 bounding box 坐标。'
    },
    {
      title: 'Markdown / JSON 输出',
      desc: '把文档转成 Agent 友好的 Markdown 或 JSON，附带布局坐标与阅读顺序，可直接进入 RAG、知识库与智能体工作流。'
    },
    {
      title: '可插拔版面分析',
      desc: 'Layout Analysis 独立成模块，可替换成自定义版面模型；OXR 保留内容识别与阅读顺序能力，适配不同业务版面。'
    },
    {
      title: 'RSI 自我迭代闭环',
      desc: 'RSI（Recursive Self-Improvement）在真实文档上找错例 / 弱例，自动归因并生成训练数据，无需人工标注问题所在。'
    },
    {
      title: '复杂文档适配',
      desc: '支持 A3 试卷、报纸、竖排文字、中英文手写体、复杂表格与化学结构等困难文档与版式。'
    },
    {
      title: '表格 / 公式 / 化学结构',
      desc: '表格输出 HTML / Markdown；公式输出 LaTeX；化学方程式 LaTeX（mhchem，\\ce）；化学结构 SMILES / Image；代码块输出 Markdown code block。'
    },
    {
      title: '免费 API + 在线 Demo',
      desc: 'free-oxr.somark.ai 免注册在线体验 / 免费 API（有队列、稳定性不保证，不建议用于生产）；也可本地 Docker 启动 /demo。'
    },
    {
      title: '本地部署与生态',
      desc: 'Linux + NVIDIA GPU（CUDA 13.0），24GB 显存起步、≥48GB 推荐；提供 Docker 与三服务启动方式，兼容 SoMark API 与 somark-py / somark-js。'
    }
  ],
  repo: 'SoMarkAI/OXR',
  repoUrl: 'https://github.com/SoMarkAI/OXR',
  homepageUrl: 'https://somark.ai/oxr',
  downloadUrl: 'https://huggingface.co/SoMarkAI/OXR-1.0',
  version: 'OXR-1.0',
  platform: 'Linux · NVIDIA GPU（CUDA 13.0）',
  language: 'Python',
  license: 'OXR Open Source License（基于 Apache 2.0 附加条款）',
  stars: '约 4.7k（2026-12-22 观察）',
  note:
    '视频发布于 2026-10-27（@阿甘探AI）；仓库数据为 2026-12-22 观察。免费 API 仅用于测试，不建议生产；商业使用注意许可阈值（融资 / 年收入超过 200 万美元）与 "Powered by SoMark OXR" 署名要求。'
};

const workflowOther = {
  title: '从上传到可用：OXR 文档解析 5 步',
  subtitle: '先试在线 Demo / 免费 API，再用本地 Docker 部署，最后把 Markdown / JSON 接进知识库',
  stages: [
    {
      no: '01',
      name: '准备文档',
      tool: 'PDF / 图片',
      description:
        '准备需要解析的 PDF 或文档图片。免费 API 的在线 Demo 显示上限约 10 MiB / 20 pages；本地部署可处理更长文档，但长文档 / 高并发建议 ≥48GB 显存。',
      output: '待解析 PDF / 图片',
      hint: '先用少量真实业务样本验收，再决定是否批量接入'
    },
    {
      no: '02',
      name: '选择入口',
      tool: '在线 Demo / 免费 API / 本地 Docker',
      description:
        '想快速体验：打开 free-oxr.somark.ai 上传文件；想写代码：用 somark CLI 调免费 API；想稳定 / 生产：按官方 Docker 或源码启动本地服务。',
      output: '可用的解析入口',
      hint: '免费 API 有队列且稳定性不保证，不建议用于生产'
    },
    {
      no: '03',
      name: '版面分析',
      tool: 'Layout Analysis 模型',
      description:
        '版面模型先识别页面区域（标题 / 正文 / 表格 / 图片 / 公式等）。OXR 把版面分析独立成可插拔模块，可替换成自定义版面模型。',
      output: '文档区域与边界框',
      hint: '不同业务版式不同，需要自定义版面时从这一层替换'
    },
    {
      no: '04',
      name: 'OXR 识别与阅读顺序',
      tool: 'OXR Model（1.3B）',
      description:
        'OXR 在识别阶段同时处理 13 类文档元素与阅读顺序，输出 Markdown / JSON 与布局坐标；表格、公式、代码块、化学结构按对应格式输出。',
      output: 'Markdown / JSON + 布局坐标',
      hint: 'JSON 里带 layout 坐标与阅读顺序，适合后续结构化处理'
    },
    {
      no: '05',
      name: '接入 RAG / 知识库',
      tool: 'Markdown / JSON',
      description:
        '把 Markdown 直接进知识库 / RAG，或把 JSON（含坐标）做二次结构化；需要批量处理时用 /v1/parse/sync 或 somark CLI。',
      output: '可检索的 Agent-Friendly 数据',
      hint: '本地部署默认 /demo 上传缓存 1 小时过期，记得及时下载结果'
    }
  ],
  note:
    '免费 API 适合试玩与验证效果；生产使用请本地部署或选择官方服务。许可与署名要求见仓库 LICENSE 与下方清单。'
};

const principlesOther = {
  title: '评估 / 使用 OXR 的 5 条原则',
  subtitle: '先看输出格式与业务样本，再选在线 / 本地；注意硬件与许可边界',
  principles: [
    {
      no: '01',
      title: '先看输出格式与结构',
      rule: 'OXR 的价值不是“多认几个字”，而是把整份文档变成 Markdown / JSON + 布局坐标 + 阅读顺序；先确认你要的输出格式（表格 HTML / Markdown、公式 LaTeX、化学结构 SMILES / Image 等）。',
      why: '传统 OCR 往往只给文本；RAG / Agent 需要结构化数据，输出格式决定后续能不能直接使用。',
      example: '知识库导入优先 Markdown；需要按区域回查或做版面分析时保留 JSON 布局坐标。',
      antiPattern: '只比较文字识别率，却忽略表格 / 公式 / 阅读顺序的输出质量。'
    },
    {
      no: '02',
      title: '用真实业务样本验收',
      rule: '上线前拿自己的文档类型做小样本验收：A3 试卷、报纸、竖排、手写、复杂表格、公式、化学式等，检查元素分类、阅读顺序与最终 Markdown 是否可用。',
      why: '榜单第一不代表所有业务文档都完美；复杂版式仍可能出现顺序或结构错误，需要按业务验收。',
      example: '从真实文档抽 10–20 页覆盖标题、表格、公式、图片、手写，人工对照解析结果。',
      antiPattern: '只看三榜第一就直接全量接入，不测自己的版式。'
    },
    {
      no: '03',
      title: '免费 API 只做测试',
      rule: '官方免费 API / 在线 Demo 适合试玩与验证效果；官方说明有队列、稳定性不保证，不建议用于生产。',
      why: '免费服务有排队与容量限制，生产依赖它会有可用性与延迟风险。',
      example: '测试阶段用 free-oxr.somark.ai；生产按官方 Docker 本地部署或使用官方服务。',
      antiPattern: '把免费 API 直接写进线上业务流程，遇到排队 / 限流就整条链路超时。'
    },
    {
      no: '04',
      title: '本地部署先看硬件与系统',
      rule: '本地运行要求 Linux、NVIDIA GPU（驱动兼容 CUDA 13.0）、Python 3.12；24GB 显存可做低并发测试，长文档 / 高并发建议 ≥48GB。',
      why: 'OXR-1.0 是 BF16 模型，服务由版面分析、OXR 模型、解析 API 三部分组成，显存与 GPU 不达标跑不起来或吞吐很低。',
      example: '先用 Docker allinone 在单卡上跑通 /demo，再按并发调 GPU 显存占用与 max-num-seqs。',
      antiPattern: '在无 NVIDIA GPU 的机器上硬装，或在 24GB 卡上直接压高并发长文档。'
    },
    {
      no: '05',
      title: '许可与署名先确认',
      rule: 'OXR 使用 OXR Open Source License（基于 Apache 2.0 附加条款）：合并融资或年收入超过 200 万美元需商业授权；对外提供产品或服务需显著显示 "Powered by SoMark OXR" 并链接仓库；个人与非商业研究豁免。',
      why: '这是带附加条款的开源许可，不等于无条件商用；忽略署名与商业阈值会有合规风险。',
      example: '对外产品 UI 或文档里展示 "Powered by SoMark OXR" 并链接 https://github.com/SoMarkAI/OXR；达到营收 / 融资阈值前联系官方取得商业授权。',
      antiPattern: '直接集成进对外收费产品，既不看 LICENSE 也不署名。'
    }
  ],
  note: '以上依据官方 README / LICENSE 与视频（2026-10-27）；实际许可以仓库最新 LICENSE 与 FAQ 为准。'
};

const compareOther = {
  columns: [
    { title: '传统 OCR', note: '识别文字为主' },
    { title: 'OXR', note: '开源文档解析模型' },
    { title: '通用 VLM OCR', note: '大模型直接读图' }
  ],
  rows: [
    {
      label: '输出形态',
      cell1: '文本 / 坐标，通常需要额外版面分析',
      cell2: 'Markdown / JSON + 布局坐标 + 阅读顺序，13 类元素',
      cell3: '自然语言 / Markdown，格式与稳定性看提示词'
    },
    {
      label: '表格 / 公式 / 化学',
      cell1: '复杂表格与公式较弱，化学结构基本不支持',
      cell2: '表格 HTML / Markdown；公式 LaTeX；化学式 LaTeX（mhchem）；化学结构 SMILES / Image',
      cell3: '能读但输出格式不统一，复杂表格 / 化学结构容易错'
    },
    {
      label: '阅读顺序 / 版面',
      cell1: '通常靠规则或额外模型拼接',
      cell2: '版面分析独立可插拔；阅读顺序融入识别阶段',
      cell3: '整页读图，多栏 / 复杂版式容易顺序混乱'
    },
    {
      label: '部署与成本',
      cell1: '轻量、便宜，但结构化能力有限',
      cell2: '1.3B 参数可本地 GPU 部署；免费 API 可测试；生态兼容 SoMark API',
      cell3: '通常依赖大模型 API 或更大显存，成本更高'
    }
  ],
  summary:
    '一句话：传统 OCR 解决“看见文字”，通用 VLM 能读但不保证格式稳定；OXR 瞄准的是“把整份文档变成结构化、可被 Agent 直接使用的数据”。'
};

const stepsOther = {
  steps: [
    {
      title: '用在线 Demo / 免费 API 试一份',
      description: '打开 free-oxr.somark.ai 上传 PDF / 图片，或安装 somark CLI 调免费 API；免注册，有队列，仅用于测试。',
      command:
        'pip install somark\nsomark --base-url https://free-oxr.somark.ai/api/v1 --api-key dummy parse document.pdf --formats md,json --out ./parsed-output/',
      note: '免费 API 稳定性不保证，不建议生产使用'
    },
    {
      title: '下载代码与 OXR-1.0 权重',
      description: '从 GitHub 克隆仓库，再用 Hugging Face 或 ModelScope 下载 OXR-1.0 模型权重（含 layout_analysis 目录）。',
      command:
        'git clone https://github.com/SoMarkAI/OXR.git\ncd OXR\nhf download SoMarkAI/OXR-1.0 --local-dir ./models/OXR-1.0',
      note: '需要 Python 3.12 与 NVIDIA GPU 环境'
    },
    {
      title: 'Docker 启动（推荐）',
      description: '构建 all-in-one 镜像并运行，挂载模型目录；首次启动可能较慢（默认启动超时 900s）。',
      command:
        'docker build -f docker/Dockerfile.allinone -t oxr-1.0 .\ndocker run --rm --gpus all --ipc=host \\\n  -p 127.0.0.1:8000:8000 \\\n  -v "$PWD/models/OXR-1.0:/models/oxr-model:ro" \\\n  oxr-1.0',
      note: '显存 24GB 起步；长文档 / 高并发建议 ≥48GB'
    },
    {
      title: '打开 Demo 或调用解析接口',
      description: '打开 http://localhost:8000/demo 上传文档，查看原文、Markdown 预览、layout 框与阅读顺序；或调用 /v1/parse/sync。',
      command:
        'curl --fail-with-body http://localhost:8000/v1/parse/sync \\\n  -F \'file=@document.pdf\' -F \'api_key=dummy\' \\\n  -F \'output_formats=markdown\' -F \'output_formats=json\'',
      note: '本地 demo 临时缓存默认 1 小时过期，记得下载结果'
    },
    {
      title: '接入 RAG / 知识库',
      description: '把 Markdown 直接导入知识库，或把 JSON（含布局坐标与阅读顺序）做二次结构化；批量任务用 API / CLI 统一处理。',
      command: '',
      note: '兼容 SoMark API 与 somark-py / somark-js，改 baseURL 即可切换本地服务'
    }
  ]
};

const promptOther = {
  items: [
    {
      title: '判断 OXR 是否适合我的文档场景',
      prompt:
        '我想评估 OXR（https://github.com/SoMarkAI/OXR）是否适合我的文档解析场景。我的文档类型是 {类型：合同 / 论文 / 试卷 / 报纸 / 扫描件 / 手写笔记 / 化学文献}，主要需要提取 {文本 / 表格 / 公式 / 化学结构 / 图片 / 代码块}，后续要接入 {RAG / 知识库 / 数据入库}，可用硬件是 {GPU 型号与显存 / 没有本地 GPU}。请根据 OXR 官方 README 说明：1) 它的输出格式与 13 类元素是否覆盖；2) 应该用免费 API 还是本地部署；3) 需要重点验收的版式风险；4) 建议的 5 条验收用例。不要编造未在 README 出现的功能。',
      hint: '把文档类型、输出格式、后续用途与硬件情况填进去'
    },
    {
      title: 'OXR 本地部署排障助手',
      prompt:
        '我在本地部署 OXR（SoMarkAI/OXR）遇到问题：{现象，例如模型下载慢 / Docker 启动超时 / 8080 8081 8000 服务起不来 / GPU 显存不足 / 打开 /demo 失败 / /v1/parse/sync 返回错误}。我的环境是 {Linux 发行版 / NVIDIA 驱动 / GPU 显存 / CUDA 版本}。请按官方 README 给出分步排查：先确认硬件与 CUDA 13.0 兼容、模型权重目录、三个服务启动顺序（layout 8081 → OXR 8080 → 解析 API 8000），再检查 config.yaml 地址、端口、显存占用与日志。给出可复制命令。',
      hint: '把现象与环境填进去，按官方三服务结构排查'
    },
    {
      title: '用 OXR 搭一个文档 RAG 管线',
      prompt:
        '请帮我设计一个基于 OXR（https://github.com/SoMarkAI/OXR）的文档 RAG / 知识库管线，输入是 {PDF / 扫描图片}，规模约 {页数}，输出要进入 {向量库 / 全文检索}。要求：1) 用 OXR 输出 Markdown 还是 JSON + 布局坐标，如何选；2) 表格 / 公式 / 图片 / 化学结构如何保留或转文本；3) 如何分块与保留页码 / 坐标元数据；4) 本地部署还是 API 的方案对比；5) 验收清单与失败回退策略。只基于 OXR README 与通用 RAG 实践，不要编造接口。',
      hint: '把输入类型、规模与目标检索系统填进去'
    }
  ]
};

const checklistOther = {
  title: 'OXR 使用与部署检查清单',
  groups: [
    {
      title: '使用前 · 场景确认',
      items:
        '[ ] 已确认文档类型（A3 试卷 / 报纸 / 竖排 / 手写 / 复杂表格 / 公式 / 化学结构等）\n[ ] 已确认需要的输出格式：Markdown / JSON（是否保留布局坐标与阅读顺序）\n[ ] 已准备 10–20 页真实业务样本做验收\n[ ] 已确认免费 API 只做测试，生产用本地部署或官方服务'
    },
    {
      title: '本地部署 · 环境与启动',
      items:
        '[ ] Linux + NVIDIA GPU（驱动兼容 CUDA 13.0）\n[ ] 显存 24GB 起步；长文档 / 高并发 ≥48GB\n[ ] 已下载 OXR-1.0 权重（Hugging Face / ModelScope，含 layout_analysis）\n[ ] Docker 或三服务（Layout 8081 / OXR 8080 / 解析 API 8000）启动成功\n[ ] 能打开 http://localhost:8000/demo 并成功调用 /v1/parse/sync 输出 markdown / json'
    },
    {
      title: '合规 · 许可与署名',
      items:
        '[ ] 已阅读 OXR Open Source License（Apache 2.0 + 附加条款）\n[ ] 对外提供产品 / 服务已显著显示 "Powered by SoMark OXR" 并链接 https://github.com/SoMarkAI/OXR\n[ ] 合并融资或年收入超过 200 万美元时已取得商业授权\n[ ] 个人 / 非商业研究用途已确认豁免范围'
    }
  ]
};

const faqOther = {
  items: [
    {
      question: 'OXR 和传统 OCR 有什么区别？',
      answer:
        '传统 OCR 主要识别文字；OXR 是文档解析模型：把 PDF / 图片解析成带 **布局坐标** 与 **阅读顺序** 的 Markdown / JSON，能区分 13 类文档元素（标题、正文、表格、公式、图片、代码块、化学方程式、化学结构等）。视频把它称为“光学万物识别（Optical Everything Recognition）”。'
    },
    {
      question: '三榜第一是哪三个榜单？',
      answer:
        '官方 README 列出：**olmOCR-Bench 87.84**、**OmniDocBench 97.18**、**DocParsingBench 87.76**，OXR-1.0 在三个榜单同时排名第一；另外在 RTX PRO 6000 的开源文档解析模型速度测试中排名第一。完整结果与复现见仓库 `docs/benchmark.md`。'
    },
    {
      question: '免费 API 能直接用于生产吗？',
      answer:
        '不建议。官方说明免费 API 免注册、有队列、稳定性不保证，只适合试玩与验证；生产请按 README 本地 Docker / 源码部署，或使用官方服务。'
    },
    {
      question: '本地部署需要什么硬件？',
      answer:
        '官方要求 Linux + NVIDIA GPU（驱动兼容 CUDA 13.0），Python 3.12；24GB 显存可做低并发测试，长文档 / 高并发建议 ≥48GB 显存。部署由版面分析、OXR 模型、文档解析 API 三个服务组成，推荐用 `docker/Dockerfile.allinone` 一键启动。'
    },
    {
      question: 'RSI 是什么？',
      answer:
        'RSI = Recursive Self-Improvement（递归自我改进），用在 OXR 的后训练阶段：用真实文档寻找模型弱项，自动分类 / 归因 / 生成训练数据，无需人工标注问题所在。视频拆成三步：**预测与分类**（rollout + 扰动找错例 / 弱例）→ **归因与训练规划**（原因聚类）→ **数据生成**（按错误类型生成对抗样本），形成自我迭代闭环。'
    },
    {
      question: 'OXR 的开源协议是什么？可以商用吗？',
      answer:
        'OXR 使用 **OXR Open Source License**：基于 Apache 2.0 并附加条款。个人与非商业研究豁免；如果合并融资或年收入超过 **200 万美元**，需要先取得商业授权；对外提供产品或服务时需显著显示 “Powered by SoMark OXR” 并链接 https://github.com/SoMarkAI/OXR 。具体以仓库 `LICENSE` 为准。'
    }
  ]
};

const markdownDocs = [
  {
    title: '完整笔记：OXR 开源文档解析模型（视频 + 官方 README）',
    content: `> 来源视频：抖音 @阿甘探AI《国产开源模型拿下三榜第一，OCR“新物种”，OXR》· 2026-10-27 · 约 46 秒
> 视频链接：<${SOURCE_URL}>
> 官方仓库：<https://github.com/SoMarkAI/OXR> · 官网：<https://somark.ai/oxr> · 在线 Demo：<https://free-oxr.somark.ai>
> 数据说明：视频发布于 2026-10-27；仓库 Star / README 数据为 2026-12-22 观察。

## 一句话总结

OXR（Optical Everything Recognition，光学万物识别）是 SoMark 团队开源的文档解析模型：仅 1.3B 参数，在 olmOCR-Bench、OmniDocBench、DocParsingBench 三榜第一；把 PDF / 文档图片解析成带布局坐标与阅读顺序的 Markdown / JSON，支持 13 类文档元素，版面分析独立可插拔，并用 RSI（递归自我改进）闭环做后训练。

## 视频讲了什么

- **三榜第一**：画面展示 OmniDocBench、olmOCR-Bench、DocParsingBench 三个榜单，OXR-1.0 同时排名第一；
- **不是传统 OCR**：从 OCR（Optical Character Recognition）升级到 OXR（Optical Everything Recognition），不只是识别文字，而是解析整份文档；
- **复杂文档**：能区分标题、正文、表格、图片、代码块；覆盖 A3 试卷、中文手写、化学方程式、化学结构等；
- **结构化输出**：把内容转换成 Markdown，以及 HTML / LaTeX 等大模型更容易理解的结构化数据；
- **可插拔版面分析**：版面分析模块独立，可替换自定义版面模型；
- **RSI 自我迭代**：用真实文档寻找自身弱项，驱动后训练迭代；预测与分类 → 归因与训练规划 → 数据生成，全程无需人工标注问题所在；
- **1.3B 参数与速度**：参数只有 1.3B，视频称“速度也快的不像话”；
- **在线 Demo**：free-oxr.somark.ai 可上传文件体验，之后做知识库 RAG / 智能体又多一个新选择。

## 为什么值得关注

1. **SOTA 精度**：olmOCR-Bench 87.84 / OmniDocBench 97.18 / DocParsingBench 87.76，三榜第一，表格解析优势明显；
2. **1.3B 小参数**：在 RTX PRO 6000 开源文档解析速度测试中排名第一，精度与速度兼顾；
3. **13 类文档元素**：Caption、Footnote、Formula、Text、Footer、Header、Figure、Title、Table、Stamp、Chemical Equation、Code Block、Chemical Structure；
4. **输出 Agent-Friendly 数据**：Markdown / JSON，JSON 带布局坐标与阅读顺序，直接接 RAG / 知识库 / Agent；
5. **可插拔版面分析**：Layout Analysis 独立成模块，可替换成自定义模型；OXR 负责内容识别与阅读顺序；
6. **RSI 后训练闭环**：真实文档自动找弱项并生成训练数据，无需人工标注问题所在。

## 输出格式速查

| 元素 | JSON type | 输出格式 |
| --- | --- | --- |
| Caption / Footnote / Text / Title | Caption / Footnote / Text / Title | Plain text |
| Header / Footer | Page-header / Page-footer | Plain text（默认过滤） |
| Formula | Formula | LaTeX |
| Table | Table | HTML / Markdown |
| Figure | Picture | Image |
| Stamp | Stamp | Plain text / Image |
| Chemical Equation | Chemical Equation | LaTeX（\\ce，mhchem） |
| Code Block | Code Block | Markdown code block |
| Chemical Structure | Chemical Structure | SMILES / Image |

## 快速开始

### 免费 API（仅测试）

\`\`\`bash
pip install somark
somark --base-url https://free-oxr.somark.ai/api/v1 --api-key dummy \\
  parse document.pdf --formats md,json --out ./parsed-output/
\`\`\`

> 免费 API 免注册、有队列、稳定性不保证，官方不建议用于生产。

### 本地部署（Docker 推荐）

环境：Linux、NVIDIA GPU（驱动兼容 CUDA 13.0）、Python 3.12；显存 24GB 起步，长文档 / 高并发建议 ≥48GB。

\`\`\`bash
git clone https://github.com/SoMarkAI/OXR.git
cd OXR
hf download SoMarkAI/OXR-1.0 --local-dir ./models/OXR-1.0

docker build -f docker/Dockerfile.allinone -t oxr-1.0 .
docker run --rm --gpus all --ipc=host \\
  -p 127.0.0.1:8000:8000 \\
  -v "$PWD/models/OXR-1.0:/models/oxr-model:ro" \\
  oxr-1.0
\`\`\`

启动后打开 \`http://localhost:8000/demo\` 上传 PDF / 图片，或调用 \`POST /v1/parse/sync\`（传 \`output_formats=markdown\` / \`json\`）。本地 Demo 临时缓存默认 1 小时过期。

## 许可与使用边界

- **协议**：OXR Open Source License，基于 Apache 2.0 并附加条款；
- **商业阈值**：合并融资或年收入超过 **200 万美元**，需取得书面商业授权；
- **署名**：对外提供产品或服务时，需显著显示 **"Powered by SoMark OXR"** 并链接 <https://github.com/SoMarkAI/OXR>；
- **豁免**：个人使用与非商业研究（含学术研究、基准测试、评估与教学）不受商业阈值限制；
- 具体条款以仓库 \`LICENSE\` 与 \`docs/FAQ.md\` 为准。

## 参考

- GitHub：<https://github.com/SoMarkAI/OXR>
- 官网：<https://somark.ai/oxr>
- 在线 Demo：<https://free-oxr.somark.ai>（镜像 <https://free-oxr.somark.cn>）
- 模型权重：<https://huggingface.co/SoMarkAI/OXR-1.0> · <https://modelscope.cn/models/SoMark/OXR-1.0>
- API 文档：<https://docs.somark.ai/api-reference>
- 许可：<https://github.com/SoMarkAI/OXR/blob/main/LICENSE>
- 原视频：<${SOURCE_URL}>`
  },
  {
    title: '速查：三榜数据、13 类元素与接入命令',
    content: `## 三榜数据（官方 README）

| 榜单 | OXR-1.0 分数 | 说明 |
| --- | --- | --- |
| olmOCR-Bench | 87.84 | 文档解析综合榜第一 |
| OmniDocBench | 97.18 | 综合文档解析榜第一 |
| DocParsingBench | 87.76 | 文档解析榜第一 |

> 另：RTX PRO 6000 开源文档解析模型速度测试第一；完整复现见仓库 \`docs/benchmark.md\`。

## 13 类文档元素

Caption / Footnote / Formula（LaTeX）/ Text / Footer（默认过滤）/ Header（默认过滤）/ Figure（Image）/ Title / Table（HTML / Markdown）/ Stamp / Chemical Equation（LaTeX mhchem）/ Code Block（Markdown code block）/ Chemical Structure（SMILES / Image）。

## 接入命令速查

\`\`\`bash
# 免费 API（仅测试）
pip install somark
somark --base-url https://free-oxr.somark.ai/api/v1 --api-key dummy \\
  parse document.pdf --formats md,json --out ./parsed-output/

# 本地 Docker（推荐）
git clone https://github.com/SoMarkAI/OXR.git && cd OXR
hf download SoMarkAI/OXR-1.0 --local-dir ./models/OXR-1.0
docker build -f docker/Dockerfile.allinone -t oxr-1.0 .
docker run --rm --gpus all --ipc=host -p 127.0.0.1:8000:8000 \\
  -v "$PWD/models/OXR-1.0:/models/oxr-model:ro" oxr-1.0

# 直接调用解析接口
curl --fail-with-body http://localhost:8000/v1/parse/sync \\
  -F 'file=@document.pdf' -F 'api_key=dummy' \\
  -F 'output_formats=markdown' -F 'output_formats=json'
\`\`\`

## 关键数字

- 参数：1.3B
- 元素类型：13 类
- 本地显存：24GB 起步 / ≥48GB 推荐
- 许可：Apache 2.0 附加条款；融资或年收入 > 200 万美元需商业授权；对外署名 "Powered by SoMark OXR"`
  }
];

const linksOther = {
  links: [
    {
      title: 'GitHub — SoMarkAI/OXR',
      url: 'https://github.com/SoMarkAI/OXR',
      description: 'OXR 官方仓库：README、模型下载、Docker / 源码部署、Benchmark 与许可',
      tag: 'GitHub 仓库'
    },
    {
      title: 'OXR 官网',
      url: 'https://somark.ai/oxr',
      description: 'SoMark OXR 官方介绍页',
      tag: '官网'
    },
    {
      title: 'OXR 在线 Demo',
      url: 'https://free-oxr.somark.ai',
      description: '免注册在线体验（有队列、稳定性不保证，不建议生产）；国内镜像 free-oxr.somark.cn',
      tag: '在线体验'
    },
    {
      title: 'Hugging Face — OXR-1.0',
      url: 'https://huggingface.co/SoMarkAI/OXR-1.0',
      description: 'OXR-1.0 模型权重（BF16，含 layout_analysis）',
      tag: '模型权重'
    },
    {
      title: 'ModelScope — OXR-1.0',
      url: 'https://modelscope.cn/models/SoMark/OXR-1.0',
      description: 'ModelScope 镜像模型权重',
      tag: '模型权重'
    },
    {
      title: 'SoMark API 文档',
      url: 'https://docs.somark.ai/api-reference',
      description: 'OXR 兼容 SoMark 文档解析 API 与 CLI / SDK 用法',
      tag: 'API 文档'
    },
    {
      title: 'OXR 开源许可协议',
      url: 'https://github.com/SoMarkAI/OXR/blob/main/LICENSE',
      description: 'OXR Open Source License（Apache 2.0 附加条款：商业阈值与署名要求）',
      tag: '许可协议'
    },
    {
      title: '原视频：国产开源模型拿下三榜第一，OCR“新物种”，OXR（@阿甘探AI）',
      url: SOURCE_URL,
      description: '2026-10-27 · 约 46 秒 · 本条目来源视频',
      tag: '来源视频'
    }
  ]
};

const galleryOther = {
  title: 'OXR 图集：从三榜第一到 RSI 闭环',
  subtitle: '7 张图看懂 OXR：榜单、OCR→OXR、解析输出、复杂文档、架构、RSI 与在线 Demo；标签可点击筛选',
  items: SCREENSHOTS.map(shot => ({
    title: shot.name,
    desc: shot.detail,
    tags: shot.tags || '',
    url: ''
  }))
};

const blockMap = {
  'content-head': {},
  'media-block': {},
  'gallery-block': galleryOther,
  'file-block': {},
  'github-project': projectOther,
  'workflow-block': workflowOther,
  'principles-block': principlesOther,
  'compare-block': compareOther,
  'steps-block': stepsOther,
  'prompt-block': promptOther,
  'checklist-block': checklistOther,
  'faq-block': faqOther,
  'markdown-block': { documents: markdownDocs, toc: true },
  'links-block': linksOther
};

/* ── 落库 ─────────────────────────────────────────────────────────────── */

async function resolveActor() {
  const Role = getModel('Role');
  const UserRole = getModel('UserRole');
  const role = await Role.findOne({ where: { code: 'superadmin', app_id: 'GLOBAL' }, raw: true });
  if (role) {
    const hit = await UserRole.findOne({
      where: { role_id: role.id, delete_version: 0 },
      order: [['user_id', 'ASC']],
      raw: true
    });
    if (hit?.user_id) return Number(hit.user_id);
  }
  const User = getModel('User');
  const user = await User.findOne({ order: [['id', 'ASC']], raw: true, attributes: ['id'] });
  if (!user) throw new Error('没有可用用户，无法确定创建者');
  return Number(user.id);
}

async function ensureTemplate(actorId) {
  const ctx = { actorId, roles: ['superadmin'], permissions: {} };
  const existing = await templateService.getTemplate(TEMPLATE_CODE).catch(() => null);
  const blocks = TEMPLATE_BLOCKS.map((blockCode, index) => ({
    blockCode,
    sortOrder: (index + 1) * 10,
    enabled: true,
    config: {}
  }));
  const input = {
    code: TEMPLATE_CODE,
    category: '开源项目',
    name: 'GitHub 项目收藏',
    description:
      'GitHub 开源项目收藏模板：GitHub 项目卡（功能 / 地址 / 描述）、使用流程、版本对比、安装步骤、提示词、检查清单、FAQ、完整笔记与链接。',
    tags: ['github', 'GitHub 项目', '开源项目', '项目收藏', '开源工具'],
    version: '1.0',
    visibility: 'public',
    aiPrompt: TEMPLATE_AI_PROMPT,
    enabled: true,
    sortOrder: 70,
    blocks
  };
  if (existing) {
    const updated = await templateService.updateTemplate({ ...ctx, code: TEMPLATE_CODE, input });
    logStdout(`♻️  模板已更新：${TEMPLATE_CODE}（${updated.blocks.length} 块积木）`);
    return updated;
  }
  const created = await templateService.createTemplate({ ...ctx, input });
  logStdout(`✅ 模板已创建：${TEMPLATE_CODE}（${created.blocks.length} 块积木）`);
  return created;
}

async function ensureCollection(actorId) {
  const Collection = getModel('VaultCollection');
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  let parent = await Collection.findOne({ where: { parentId: null, name: '开源项目' }, raw: true });
  if (!parent) {
    const created = await collectionService.create({
      ...ctx,
      input: { name: '开源项目', description: '值得收藏的开源项目与工具合集', sortOrder: 30 }
    });
    parent = { id: created.id };
    logStdout(`✅ 已创建父集合：开源项目（id=${created.id}）`);
  }
  let child = await Collection.findOne({ where: { parentId: Number(parent.id), name: 'GitHub 收藏' }, raw: true });
  if (!child) {
    const created = await collectionService.create({
      ...ctx,
      input: {
        name: 'GitHub 收藏',
        parentId: Number(parent.id),
        description: 'GitHub 开源项目收藏：功能、地址与项目描述',
        docMd: COLLECTION_DOC,
        sortOrder: 10
      }
    });
    child = { id: created.id };
    logStdout(`✅ 已创建子集合：GitHub 收藏（id=${created.id}）`);
  } else {
    await collectionService.update({
      ...ctx,
      id: child.id,
      input: {
        description: 'GitHub 开源项目收藏：功能、地址与项目描述',
        docMd: COLLECTION_DOC
      }
    });
    logStdout(`♻️  子集合已更新：GitHub 收藏（id=${child.id}）`);
  }
  return { parentId: Number(parent.id), collectionId: Number(child.id) };
}

function buildBlocks() {
  return TEMPLATE_BLOCKS.map(blockCode => ({ blockCode, other: blockMap[blockCode] || {} }));
}

async function ensureItem(actorId, collectionId) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  const Item = getModel('VaultItem');
  const existing = await Item.findOne({ where: { title: ITEM_TITLE, deletedAt: null }, raw: true });
  if (existing) {
    const result = await itemService.updateItem({
      ...ctx,
      publicId: existing.publicId,
      input: {
        summary: ITEM_SUMMARY,
        tags: ITEM_TAGS,
        collectionId,
        visibility: 'admin_only',
        blocks: buildBlocks()
      }
    });
    logStdout(`♻️  条目已更新：${existing.publicId}`);
    return result.item;
  }
  const result = await itemService.createItem({
    ...ctx,
    input: {
      templateCode: TEMPLATE_CODE,
      title: ITEM_TITLE,
      summary: ITEM_SUMMARY,
      tags: ITEM_TAGS,
      collectionId,
      visibility: 'admin_only',
      blocks: buildBlocks()
    }
  });
  logStdout(`✅ 条目已创建：${result.item.publicId}`);
  return result.item;
}

async function ensureFile(actorId, publicId, { role, content, filename, coverType }) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const buffer = Buffer.from(content, 'utf8');
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === role);
  if (existing.some(f => f.sha256 === sha)) {
    logStdout(`♻️  ${role} 已是最新（index 0）`);
    return;
  }
  if (role === 'cover' || role === 'media-html') {
    let remaining = existing.length;
    while (remaining > 0) {
      await fileService.removeFile({
        viewerId: actorId,
        roles: ['superadmin'],
        permissions: {},
        publicId,
        role,
        index: 0
      });
      remaining -= 1;
    }
  }
  const view = await fileService.upload({
    item: row,
    role,
    buffer,
    filename,
    clientMime: 'text/html',
    coverType
  });
  logStdout(`✅ ${role} 已上传：index=${view.index} mime=${view.mime} name=${view.name}`);
}

async function ensureImages(actorId, publicId) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'gallery-image');
  const incoming = SHOTS.map(shot => ({
    shot,
    buffer: shot.buffer,
    sha: crypto.createHash('sha256').update(shot.buffer).digest('hex')
  }));
  const same =
    existing.length === incoming.length && incoming.every((item, i) => existing[i] && existing[i].sha256 === item.sha);
  if (same) {
    logStdout('♻️  gallery-image 截图已是最新');
    return;
  }
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({
      viewerId: actorId,
      roles: ['superadmin'],
      permissions: {},
      publicId,
      role: 'gallery-image',
      index: 0
    });
    remaining -= 1;
  }
  for (const item of incoming) {
    const view = await fileService.upload({
      item: row,
      role: 'gallery-image',
      buffer: item.buffer,
      filename: item.shot.uploadName,
      clientMime: 'image/jpeg'
    });
    logStdout(`✅ 截图已上传：${item.shot.name} → ${view.name}（index=${view.index}）`);
  }
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  logStdout(`👤 使用创建者 user.id=${actorId}`);
  await ensureTemplate(actorId);
  const { collectionId } = await ensureCollection(actorId);
  const item = await ensureItem(actorId, collectionId);
  await ensureImages(actorId, item.publicId);
  await ensureFile(actorId, item.publicId, {
    role: 'media-html',
    content: buildHtmlDemo(),
    filename: 'OXR-文档解析速览.html'
  });
  await ensureFile(actorId, item.publicId, {
    role: 'cover',
    content: COVER_HTML,
    filename: 'cover-oxr.html',
    coverType: 'html'
  });
  logStdout(`\n🎉 完成：${ITEM_TITLE}`);
  logStdout(
    `   publicId=${item.publicId}  visibility=${item.visibility || 'admin_only'}  reviewStatus=${item.reviewStatus || 'pending'}`
  );
  process.exit(0);
}

main().catch(err => {
  console.error('❌ 种子脚本失败：', err);
  process.exit(1);
});

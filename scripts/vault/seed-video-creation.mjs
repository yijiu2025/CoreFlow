/**
 * 一次性内容种子：视频创作教程《爆款视频是怎么做的？Opus 5.5 凭什么做出爆款视频？》
 *
 * 落库四件事（幂等，可重复执行）：
 *   1. 模板 `video-creation`「爆款视频制作」—— 绑定 14 个积木（含 file-block，用于声明 cover 等自定义 role）；
 *   2. 集合「视频生成经验 / 爆款视频制作」；
 *   3. 完整条目「爆款视频是怎么做的？Opus 5.5 全流程拆解」，visibility=admin_only（进入审核）；
 *   4. 条目媒体槽位上传自包含 HTML 交互速览页（media-html），并生成自包含 HTML 封面（role=cover）。
 *
 * 用法：node --env-file=.env scripts/vault/seed-video-creation.mjs
 */
import 'dotenv/config';
import { loadAllModels } from '../../src/framework/persistence/db/models.js';
import { getModel } from '../../src/framework/persistence/db/index.js';
import { logStdout } from '../../src/framework/support/log/index.js';
import templateService from '../../src/app/vault/services/template.service.js';
import collectionService from '../../src/app/vault/services/collection.service.js';
import itemService from '../../src/app/vault/services/item.service.js';
import fileService from '../../src/app/vault/services/file.service.js';
import itemDao from '../../src/app/vault/dao/item.dao.js';
import fileDao from '../../src/app/vault/dao/file.dao.js';

const TEMPLATE_CODE = 'video-creation';
const TEMPLATE_BLOCKS = [
  'content-head',
  'media-block',
  'file-block',
  'workflow-block',
  'crew-block',
  'storyboard-block',
  'principles-block',
  'compare-block',
  'scorecard-block',
  'steps-block',
  'prompt-block',
  'checklist-block',
  'markdown-block',
  'links-block'
];

const ITEM_TITLE = '爆款视频是怎么做的？Opus 5.5 全流程拆解';
const ITEM_SUMMARY =
  '拆解 Mr.Leslie《爆款视频是怎么做的？Opus 5.5 凭什么做出爆款视频？》：从选题、写稿、分镜、写代码、录制、配音到合成，整理一套可复用的 AI 视频生产流程、写稿铁律、AI 剧组分工、Skills 取舍、720P 小样评审与发布前验收清单。';
const ITEM_TAGS = ['爆款视频', 'AI 视频', 'Opus 5.5', 'Vibe Studio', '内容创作', '工作流'];
const SOURCE_URL_REAL = 'https://www.douyin.com/jingxuan?modal_id=7707189604202555306';

const TEMPLATE_AI_PROMPT = `用于生成「爆款视频制作」类完整教程条目。写作要求：
1) 先明确受众与最终目标，开头 5 秒给最强钩子或反常识结论，结尾闭环回答开头问题；
2) workflow-block 写端到端流程（阶段 / 工具 / 动作 / 产出 / 要点），crew-block 写 AI 剧组分工，storyboard-block 写逐镜分镜；
3) principles-block 写可执行铁律（正例 / 反例），compare-block 写方案取舍，scorecard-block 写小样评审打分，steps-block 写发布前操作步骤；
4) prompt-block 提供可直接复制的提示词，checklist-block 提供发布前验收项，markdown-block 存完整章节笔记，links-block 标注来源；
5) 语言用费曼式大白话，事实来自一手资料，不堆术语，不编造数据。`;

const COLLECTION_DOC = `# 爆款视频制作

收集「AI 视频 / 爆款短视频」从选题到成片的实战经验：工作流拆解、模型分工、写稿铁律、分镜与节奏、小样评审、发布前检查。

## 当前条目

- **爆款视频是怎么做的？Opus 5.5 全流程拆解**：Mr.Leslie 视频教程的完整结构化笔记（8 章 · 3 分 12 秒）。

## 怎么用

1. 先看「生产流程」与「AI 剧组」建立全局图；
2. 按「分镜脚本 / 写稿铁律 / 评审打分卡」逐项落地；
3. 复制「提示词」直接交给模型执行；
4. 发布前过一遍「验收清单」。`;

/* ── 积木内容 ─────────────────────────────────────────────────────────── */

const workflowOther = {
  title: '一句话出成片：AI 视频生产流水线',
  subtitle: '从选题到成片不打开剪辑软件，全部在浏览器里完成',
  stages: [
    {
      no: '01',
      name: '选题与素材',
      tool: 'Opus 5.5（联网检索）',
      description:
        '先想清楚「给谁看、看完能获得什么」，再让模型联网检索一手资料：论文、官方文档、行业数据库、一线工具的真实用法，而不是二手总结。',
      output: '选题方向 + 事实素材清单',
      hint: '观众画像先于选题；素材必须能追溯来源'
    },
    {
      no: '02',
      name: '写旁白',
      tool: 'Gemini / Opus',
      description:
        '用费曼式大白话写口播稿：先给结论再解释；按高度（最终目标）、深度（专家怎么用）、广度（多专家视角）三条铁律打磨。',
      output: '可朗读的旁白稿',
      hint: '读一遍不顺口的句子，观众一定也听不懂'
    },
    {
      no: '03',
      name: '写分镜',
      tool: 'Opus 5.5',
      description:
        '把旁白拆成镜头表：标清时间、场景、画面、字幕与备注；前 5 秒先把最强视觉冲击或反常识结论给出来，开头的问题结尾必须闭环回答。',
      output: '逐镜分镜表',
      hint: '每个镜头只承担一个信息点；画面、旁白、字幕说同一件事'
    },
    {
      no: '04',
      name: '写代码生成画面',
      tool: 'Opus 5.5 / HTML·CSS·JS',
      description:
        '按分镜直接写网页动画与交互页面，用代码渲染每一帧画面、字幕与转场，不需要打开传统剪辑软件。',
      output: '可播放的网页动画',
      hint: '时间常数决定节奏；先想清楚这一镜要让观众「看到什么」'
    },
    {
      no: '05',
      name: '录制画面',
      tool: '浏览器 / Vibe Studio',
      description: '在浏览器里逐镜录制页面动画，按分镜时间点对齐旁白与字幕。',
      output: '原始画面片段',
      hint: '先出 720P 小样验证节奏，确认后再录 1080P/4K'
    },
    {
      no: '06',
      name: '配音与音效',
      tool: 'TTS / Suno',
      description: '生成旁白配音、背景音乐与转场音效，按镜头时间铺轨；音乐只烘托情绪，不能盖过人声。',
      output: '完整音轨',
      hint: '先定情绪曲线，再分段生成音乐'
    },
    {
      no: '07',
      name: '合成视频',
      tool: 'Vibe Studio',
      description: '把画面、旁白、字幕、音乐与音效合成输出成片；合成前在新窗口独立评审，不达标就回到对应阶段返工。',
      output: '可发布成片',
      hint: '观众决定好不好看；评审通过后再出高清'
    }
  ],
  note:
    '这条流水线的核心不是某一个工具，而是把「导演判断」留在人这边：你决定给谁看、什么值得做、什么该删，模型负责把执行速度拉满。'
};

const crewOther = {
  title: '组一个 AI 剧组',
  intro:
    '把专业视频团队拆成岗位，再让最擅长的模型各司其职。人负责判断与审美，模型负责执行；导演位必须由同一个模型贯穿到底，避免风格分裂。',
  roles: [
    {
      role: '导演',
      agent: 'Opus 5.5',
      responsibility:
        '统筹全片节奏与风格：决定选题取舍、分镜编排、画面代码与最终合成，对成片质量负总责。',
      strength: '长上下文、审美判断与代码执行',
      tip: '导演位不要中途换模型；所有分镜与风格指令都回到这一份上下文里'
    },
    {
      role: '编剧',
      agent: 'Gemini',
      responsibility: '写旁白与文案：把复杂概念翻译成费曼式大白话，控制句式节奏与情绪起伏。',
      strength: '写作流畅、语感自然、改写稳定',
      tip: '先给受众画像与最终目标，再让它动笔；写完必须朗读检查'
    },
    {
      role: '角色设计',
      agent: 'ChatGPT',
      responsibility: '设计角色设定、台词口吻与互动细节，保证人物前后一致、有记忆点。',
      strength: '角色塑造与对话感',
      tip: '把角色小传固定成一份设定，后续镜头沿用同一份'
    },
    {
      role: '视频片段',
      agent: 'Seedance',
      responsibility: '生成需要的实拍感视频片段、氛围镜头与转场素材。',
      strength: '画面生成质量高、镜头感强',
      tip: '只生成关键镜头，其余交给代码动画，控制成本与一致性'
    },
    {
      role: '配乐',
      agent: 'Suno',
      responsibility: '生成背景音乐与情绪转折段落，按时间轴铺进音轨。',
      strength: '曲风覆盖广、出歌快',
      tip: '先定情绪曲线再分段生成；音乐音量必须压在人声之下'
    }
  ],
  note: '剧组里最贵的不是工具，而是「谁来做判断」——导演位不能空着。'
};

const storyboardOther = {
  title: '全片 8 章分镜节奏（03:12）',
  duration: '03:12',
  ratio: '16:9',
  shots: [
    {
      no: '01',
      time: '00:00–00:24',
      scene: '万赞的秘密',
      visual: '纯黑背景，白色大字逐字弹出「爆款视频是怎么做的？」，一条橙色时间线快速推进，前 5 秒直接给最强问题。',
      narration: '爆款视频到底是怎么做出来的？为什么用的是同一个模型，别人却能做出爆款？',
      onscreen: '万赞的秘密？',
      note: '第 1 章｜开场 5 秒必须给最强视觉冲击或反常识结论；所有爆款视频背后是同一套模型'
    },
    {
      no: '02',
      time: '00:24–00:48',
      scene: '一句话出成片',
      visual: '浏览器分屏：左侧是流程清单，右侧实时渲染出七步流水线，最后合成播放按钮。',
      narration: '答案是一条全自动流水线：选题素材、写旁白、写分镜、写代码、录制画面、配音效、合成视频。',
      onscreen: '一句话出成片',
      note: '第 2 章｜Vibe Studio 全流程：不打开剪辑软件，帧就是代码'
    },
    {
      no: '03',
      time: '00:48–01:06',
      scene: '先想给谁看',
      visual: '观众留存曲线从第 5 秒陡降，随后弹出「开头的问题 ↔ 结尾的回答」闭环示意。',
      narration: '先想清楚给谁看：前 5 秒决定观众留不留下；开头抛出的问题，结尾必须闭环回答。',
      onscreen: '先想给谁看',
      note: '第 3 章｜5.0″ 第一眼；最强画面或反转前置；留存曲线'
    },
    {
      no: '04',
      time: '01:06–01:24',
      scene: '组个 AI 剧组',
      visual: '五张岗位卡依次翻面：导演、编剧、角色、视频片段、配乐，各自挂上对应模型徽标。',
      narration: '把专业团队拆成岗位：导演、编剧、角色、视频片段、配乐，让最擅长的模型各司其职。',
      onscreen: '组个 AI 剧组',
      note: '第 4 章｜Opus 导演 / Gemini 编剧 / ChatGPT 角色 / Seedance 视频 / Suno 配乐'
    },
    {
      no: '05',
      time: '01:24–02:06',
      scene: '写稿三铁律',
      visual: '三张铁律卡逐条点亮：说人话、高度、深度、广度；旁边弹出正例 / 反例对照。',
      narration:
        '写稿守住三条铁律：用费曼式大白话讲清楚；高度写最终目标而不是下一步；深度写专家怎么用而不是学腔调；广度请多个专家视角一起看。',
      onscreen: '写稿三铁律',
      note: '第 5 章｜一手资料优先：论文 / 官方文档 / 数据库 / 一线工具；学动作不学语气'
    },
    {
      no: '06',
      time: '02:06–02:26',
      scene: 'Skills 要不要装？',
      visual: '屏幕左侧堆出 20 个风格 Skill 标签，右侧只留一张「内容方向」卡片，镜头推向右侧。',
      narration: 'Skills 不是越多越好：与其装二十种风格，不如把一条爆款喂给模型反向拆解，再沉淀自己的内容方向 Skill。',
      onscreen: 'Less is more',
      note: '第 6 章｜从爆款视频反推风格 / 文案 / 节奏；Skill 只定内容方向：前 5 秒钩子、闭环、最终目标；太多 Skill 会限制创作'
    },
    {
      no: '07',
      time: '02:26–02:52',
      scene: '先小样，再高清',
      visual: '720P 小样窗口旁弹出评分卡：脚本 8.6 / 画面 6.2 / 音频 4.1，音频项标红并出现「打回重做」。',
      narration: '先做 720P 小样省 token，换一个新窗口独立评审打分；不过关就打回重做，通过后再出 1080P/4K。',
      onscreen: '先小样，再高清',
      note: '第 7 章｜新窗口评审；脚本 / 画面 / 音频分项打分；观众决定好不好看'
    },
    {
      no: '08',
      time: '02:52–03:12',
      scene: '爆款靠什么',
      visual: '三块拼图落位：选题、审美、读得懂你的模型；结尾出现点赞 / 收藏 / 分享引导。',
      narration: 'AI 猜不到观众口味，爆款不是一键生成：选题、审美、和一个读得懂你的模型，才是最后的差距。',
      onscreen: '爆款靠什么？',
      note: '第 8 章｜AI 猜不到观众喜好；不要指望一键出爆款；结尾做点赞 / 收藏 / 分享 CTA'
    }
  ],
  note: '每个镜头只承担一个信息点；画面、旁白、字幕说的是同一件事。'
};

const principlesOther = {
  title: '写稿铁律：说人话 + 高度、深度、广度',
  subtitle: '费曼式大白话是底色，三条铁律决定稿子能不能被看懂、记住、转发',
  principles: [
    {
      no: '01',
      title: '说人话：费曼式大白话',
      rule: '把复杂概念讲成外行也能听懂的话：先讲结论，再用生活化类比解释，最后才给细节。',
      why: '观众不是来考试的；听不懂就会划走，再深的内容也没有机会被看见。',
      example: '把「扩散模型去噪」说成「从一团雪花里慢慢擦出清晰画面」。',
      antiPattern: '堆术语、长句、被动语态，像在朗读论文摘要。'
    },
    {
      no: '02',
      title: '高度：写最终目标，不写下一步',
      rule: '先回答「观众看完能达成什么」，而不是把操作步骤罗列一遍。',
      why: '下一步只是路径，最终目标才是观众愿意花时间看下去的理由。',
      example: '「3 分钟学会用 AI 做出一条能直接发布的成片」——先给结果，再拆步骤。',
      antiPattern: '「第一步打开软件，第二步点击新建……」——只有动作，没有目的地。'
    },
    {
      no: '03',
      title: '深度：学专家怎么用，不学专家怎么说话',
      rule: '找一手论文、官方文档、数据库和一线工具的真实用法，写清楚「在什么场景下选什么工具、为什么」。',
      why: '二手总结往往只剩结论；真正的深度来自专家在真实场景里的工具选择与权衡。',
      example: '引用官方文档里的参数限制，并说明为什么这条视频选它而不是另一个方案。',
      antiPattern: '模仿专家的语气词和专业术语，却说不清工具的实际用法。'
    },
    {
      no: '04',
      title: '广度：请多个专家视角，而不是一个声音',
      rule: '同一个选题让编剧、调查记者、心理学家等不同角色分别给视角，再合并成稿。',
      why: '单一视角容易漏掉反例与真实读者关心的问题；多视角能互相校验。',
      example: '编剧给结构，调查记者给事实核查清单，心理学家给观众情绪曲线。',
      antiPattern: '只让一个模型一口气写完，再让另一个模型润色措辞。'
    }
  ],
  note: '铁律不是限制创意，而是保证内容「有人看、看得懂、记得住」。'
};

const compareOther = {
  columns: [
    { title: '堆 20 个风格 Skills', note: '风格模板很多' },
    { title: '只留自己的内容方向 Skill', note: 'Less is more' },
    { title: '完全不装 Skill', note: '自由发挥' }
  ],
  rows: [
    {
      label: '灵感来源',
      cell1: '现成风格清单，容易跟风同质化',
      cell2: '从一条爆款视频反向拆解 + 沉淀自己的内容方向',
      cell3: '每次都从零开始，质量不稳定'
    },
    {
      label: '对创作的影响',
      cell1: '风格约束太多，容易限制模型发挥',
      cell2: '只约束内容方向：前 5 秒钩子、闭环、最终目标',
      cell3: '没有稳定方法，难以复用成功经验'
    },
    {
      label: '适用阶段',
      cell1: '初期找感觉可以看，但不要长期堆着',
      cell2: '形成个人方法论之后，长期保留并迭代',
      cell3: '临时测试可以，不适合做系列内容'
    }
  ],
  summary:
    'Less is more：先从爆款视频里反推风格、文案与节奏，再把「内容方向」沉淀成自己的 Skill；风格 Skill 装太多会限制创作，不要本末倒置。'
};

const scorecardOther = {
  title: '720P 小样评审打分（示例）',
  verdict: '打回重做：先修音轨再进高清',
  items: [
    {
      dimension: '脚本',
      score: '8.6',
      fullScore: '10',
      weight: '40%',
      comment: '开头钩子够强，问题与答案首尾闭环；中段有一处信息密度偏高，可以再拆一个镜头。'
    },
    {
      dimension: '画面',
      score: '6.2',
      fullScore: '10',
      weight: '35%',
      comment: '整体配色统一，但第 4 镜转场略生硬，字幕与画面主体有遮挡。'
    },
    {
      dimension: '音频',
      score: '4.1',
      fullScore: '10',
      weight: '25%',
      comment: '背景音乐盖过人声，旁白停顿不自然；需要重新铺音轨并补转场音效。'
    }
  ],
  summary:
    '在新窗口里以观众视角独立评分：先按分项评语修改，再重新打分；全部达标后再录 1080P/4K，把最终决定权交给观众。'
};

const stepsOther = {
  steps: [
    {
      title: '先出 720P 小样',
      description: '不要一上来就录高清：先用 720P 跑完整条流水线，节省 token 与录制时间，重点验证节奏、信息密度与钩子。',
      command: '',
      note: '小样阶段允许粗糙，重点是尽快看到完整结构'
    },
    {
      title: '换一个新窗口独立评审',
      description: '关掉创作上下文，像观众一样从头看一遍；让模型按脚本、画面、音频三个维度分别打分并写评语。',
      command: '',
      note: '示例分数：脚本 8.6 / 画面 6.2 / 音频 4.1（满分 10）'
    },
    {
      title: '按分项评语打回重做',
      description: '哪个维度不达标就回到对应阶段返工：音频差就重铺音轨，画面差就改分镜与代码动画，不要带着问题硬出高清。',
      command: '',
      note: '「打回重做」比「再多改几遍高清」便宜得多'
    },
    {
      title: '通过后再录 1080P / 4K',
      description: '小样定稿后再录制高清版本，避免高清重录浪费时间；输出前再检查一遍字幕与画面主体是否遮挡。',
      command: '',
      note: '观众决定好不好看，分数只是辅助判断'
    },
    {
      title: '发布并做互动引导',
      description: '发布时给出清晰的点赞 / 收藏 / 分享 CTA，发布后记录数据并复盘：哪一镜留存最好、哪一镜掉得最多。',
      command: '',
      note: 'AI 猜不到观众口味，真实数据才是下一条的选题依据'
    }
  ]
};

const promptOther = {
  items: [
    {
      title: 'AI 导演总提示词',
      prompt:
        '你是一个 AI 视频导演。请按 7 步流水线帮我制作一条 3 分钟左右的视频：1) 先问我受众与最终目标，再联网检索一手资料；2) 用费曼式大白话写旁白；3) 拆成逐镜分镜，前 5 秒必须给最强视觉冲击或反常识结论，开头问题结尾闭环回答；4) 用 HTML/CSS/JS 为每个镜头写可直接录制的网页动画；5) 先输出 720P 小样方案；6) 规划旁白、音乐与音效铺轨；7) 合成前在新窗口按脚本/画面/音频三项打分，不达标就打回重做。每一步先给方案再执行。',
      hint: '新建项目时先发给导演模型，后续所有镜头沿用同一份上下文'
    },
    {
      title: '写稿三铁律提示词',
      prompt:
        '请按「写稿铁律」重写下面这段旁白：1) 说人话：用费曼式大白话，先给结论再用生活化类比；2) 高度：写观众最终能达成什么，不写下一步操作清单；3) 深度：引用一手论文、官方文档或一线工具的真实用法，说明场景与权衡，学专家怎么用而不是学语气；4) 广度：分别以编剧、调查记者、心理学家三个视角给出意见并合并。不要堆术语和形容词，每句读起来要顺口。\n\n原始素材：\n……',
      hint: '写完务必朗读一遍，拗口的句子继续改'
    },
    {
      title: '前 5 秒钩子提示词',
      prompt:
        '为这条视频设计 5 个开场前 5 秒方案。每个方案包含：黑屏或强视觉的第一帧、反常识结论或冲突问题、屏幕大字、旁白第一句。要求：第一眼就能看懂冲突；画面或结论必须有反转；5 秒内不要出现背景介绍；每个方案结尾都能自然引出正片问题，并且这个问题会在结尾闭环回答。',
      hint: '从 5 个里挑 1 个，再把最强的视觉与文案拼在一起'
    },
    {
      title: '720P 小样评审提示词',
      prompt:
        '你现在是一位第一次看到这条视频的普通观众兼内容制片人。请忽略创作者意图，只根据你实际看到、听到的内容打分：脚本（钩子、信息密度、开头问题是否结尾闭环）、画面（构图、转场、字幕是否遮挡）、音频（人声清晰度、音乐是否盖过人声、节奏）三项各 0–10 分，并给出总分与结论（通过 / 打回重做）。对每一项列出：做得好的 1 点 + 必须修改的 1 点。',
      hint: '一定换新窗口发这段提示词，避免模型被创作上下文带偏'
    },
    {
      title: '爆款 Skill 反向拆解提示词',
      prompt:
        '请把下面这条爆款视频当作研究样本，而不是模仿对象：1) 逐段拆解它的风格（画面、配色、镜头节奏）、文案结构（开头钩子、信息推进、结尾 CTA）和节奏（镜头时长、音乐情绪转折）；2) 总结它为什么会让目标观众停下来；3) 提炼一份只约束「内容方向」的 Skill 草稿：前 5 秒钩子规则、首尾闭环规则、最终目标规则；4) 明确写出不要包含哪些风格限制（避免限制创作）。\n\n视频文案/分镜：\n……',
      hint: '沉淀自己的内容方向 Skill，而不是收藏 20 个风格 Skill'
    }
  ]
};

const checklistOther = {
  title: '爆款视频发布前验收清单',
  groups: [
    {
      title: '选题与脚本',
      items:
        '[x] 已明确观众是谁、看完能获得什么\n[x] 开头 5 秒有最强视觉冲击或反常识结论\n[x] 开头抛出的问题在结尾闭环回答\n[ ] 用费曼式大白话朗读一遍，没有生硬术语\n[ ] 关键事实来自一手资料 / 官方文档'
    },
    {
      title: '画面与分镜',
      items:
        '[x] 每个镜头只承担一个信息点\n[ ] 画面、旁白、字幕说的是同一件事\n[ ] 字幕不遮挡主体，转场不突兀\n[ ] 720P 小样已在新窗口独立评审'
    },
    {
      title: '音频与节奏',
      items:
        '[x] 背景音乐不盖过人声\n[ ] 旁白停顿自然，关键句有重音\n[ ] 转场音效对齐画面节点\n[ ] 整体节奏与分镜时间表一致'
    },
    {
      title: '流程与工具',
      items:
        '[x] AI 剧组分工明确（导演 / 编剧 / 角色 / 视频 / 配乐）\n[x] 先出 720P 小样，再出 1080P / 4K\n[ ] 没有堆砌风格 Skills 限制创作\n[ ] 已沉淀可复用的内容方向 Skill'
    },
    {
      title: '发布',
      items:
        '[ ] 标题、封面、标签与内容一致\n[ ] 结尾有明确的点赞 / 收藏 / 分享引导\n[ ] 发布后记录数据并复盘留存曲线'
    }
  ]
};

const markdownDocs = [
  {
    title: '八章完整笔记',
    content: `> 来源视频：Mr.Leslie《爆款视频是怎么做的？Opus 5.5 凭什么做出爆款视频？》· 03:12 · 8 章

## 01 万赞的秘密（00:00–00:24）

- 很多看起来风格各异的爆款视频，背后其实是**同一个模型（Opus 5.5）**做出来的。
- 真正的秘密不是「用了什么神仙工具」，而是**生产方式和判断标准**变了：画面不再靠剪辑软件逐帧拖，而是**每一帧都由代码生成**。
- 开场先抛出一个反常识问题：为什么同一个模型，别人做出来能爆，你做出来却没人看？

**行动点**：把你的开场当成一条 5 秒广告来设计，第一帧就要有冲突或反差。

## 02 一句话出成片（00:24–00:48）

Vibe Studio 把整条链路压进浏览器，不需要打开传统剪辑软件：

1. 选题与素材
2. 写旁白
3. 写分镜
4. 写代码生成画面
5. 录制画面
6. 配音与音效
7. 合成视频

**关键认知**：帧就是代码。会写提示词只是入口，能把「画面、节奏、字幕、转场」写成可执行的结构，才是 AI 视频和普通生成视频的差别。

## 03 先想给谁看（00:48–01:06）

- **5.0″ 第一眼**：前 5 秒决定观众会不会划走；把全片最强的视觉、最强的冲突或最大的反转放在最前面。
- **留存曲线**：不是做完才看数据，而是在分镜阶段就按「哪一秒会让观众想走」来设计钩子。
- **首尾闭环**：开头抛出的问题，结尾必须给出回答。观众愿意看完，是因为他一直在等那个答案。

**行动点**：写分镜时给每个镜头标注「这一镜解决观众什么疑问」，删掉不解决任何疑问的镜头。

## 04 组个 AI 剧组（01:06–01:24）

| 岗位 | 模型 / 工具 | 负责什么 |
| --- | --- | --- |
| 导演 | Opus 5.5 | 统筹节奏、风格、分镜与最终取舍，写画面代码并盯合成 |
| 编剧 | Gemini | 写旁白与文案，费曼式大白话 |
| 角色设计 | ChatGPT | 角色设定、台词口吻与互动细节 |
| 视频片段 | Seedance | 生成关键实拍感镜头与转场素材 |
| 配乐 | Suno | 背景音乐与情绪转折 |

**关键认知**：不是让一个模型全包，也不是每个环节都换最强的模型；是**按岗位分工**，让每个模型做最擅长的事，而导演位保持同一个模型贯穿。

## 05 写稿三铁律（01:24–02:06）

### 铁律一：说人话（费曼式大白话）

先讲结论，再用生活化类比解释；观众听不懂就会划走。

### 铁律二：高度 —— 写最终目标，不写下一步

不要罗列操作步骤，先告诉观众「看完能达成什么」。下一步只是路径，最终目标才是观看理由。

### 铁律三：深度与广度

- **深度**：找一手论文、官方文档、数据库、一线工具的真实用法；学**专家怎么用**，不要学专家怎么说话。
- **广度**：同一个选题请编剧、调查记者、心理学家等不同专家视角分别看，再合并成稿，避免单一视角的盲区。
- **警惕二手总结**：二手摘要往往只剩结论，缺少使用场景与权衡。

**行动点**：稿件完成后至少做一次「朗读检查」和一次「多专家审稿」。

## 06 Skills 要不要装？（02:06–02:26）

- 网上常见「20 种风格 Skills 清单」，看起来很强，但**装太多会限制创作**：风格约束越细，模型越难在你的选题上发挥。
- **Less is more**：技能不在多，关键是把自己的**内容方向**沉淀下来。
- 沉淀方法：把一条爆款视频喂给模型，让它反向拆解**风格、文案结构、镜头节奏**；再从拆解结果里提炼自己的 Skill。
- 自己的 Skill 只保留内容方向的三条底线：**前 5 秒钩子、首尾闭环、最终目标**。

**行动点**：把「风格 Skill」当参考资料看，把「内容方向 Skill」当长期资产维护。

## 07 先小样，再高清（02:26–02:52）

- **先做 720P 小样**：省 token、省录制时间，先验证结构、节奏与钩子。
- **新窗口独立评审**：关掉创作上下文，像观众一样看一遍；按脚本、画面、音频三个维度分别打分（示例：脚本 8.6 / 画面 6.2 / 音频 4.1）。
- **不过关就打回重做**：哪个维度低就回到对应阶段返工；不要带着问题硬出高清。
- **通过后再录 1080P / 4K**：把高清录制留给定稿方案。
- **观众决定好不好看**：分数只是辅助，最终要接受真实观众检验。

## 08 爆款靠什么？（02:52–03:12）

- **AI 猜不到观众口味**：模型可以帮你更快做出来，但「什么值得看」仍然需要人的判断。
- **不是一键生成**：爆款 = 选题 + 审美 + 一个读得懂你的模型。
- **选题**决定有没有人关心；**审美**决定观众愿不愿意停留；**读得懂你的模型**决定执行效率与一致性。
- 结尾别忘了明确的互动引导：**点赞、收藏、分享**，并认真复盘数据。

## 一页总结

1. 前 5 秒给最强钩子，开头问题结尾闭环；
2. 用费曼式大白话写稿，守住高度、深度、广度；
3. 组 AI 剧组按岗位分工，导演位保持同一个模型；
4. Skills 少而精，只沉淀内容方向；
5. 先出 720P 小样，新窗口独立评审，打回重做后再出高清；
6. 爆款靠选题、审美和读得懂你的模型，而不是一键生成。`
  },
  {
    title: '金句与延伸思考',
    content: `## 金句摘录

> 他们的视频，每一帧都是代码。

> 先想给谁看：前 5 秒决定观众留不留下；开头抛出的问题，结尾必须闭环回答。

> 高度写最终目标，深度写专家怎么用，广度请多个专家一起看。

> 学专家的动作，不学专家的语气。

> Skills 不是越多越好，Less is more。

> 先小样，再高清；观众决定好不好看。

> AI 猜不到观众口味，爆款不是一键生成。

## 延伸思考

### 1. 「高度 / 深度 / 广度」怎么落到选题表里？

- **高度**：写一句「观众看完能做成什么」作为标题与结尾；
- **深度**：列出 2–3 个一手来源（论文 / 官方文档 / 一线工具），每条注明「在什么场景下用、有什么限制」；
- **广度**：把同一份素材发给 3 个不同角色，记录它们分别担心什么，再合并进脚本。

### 2. 为什么「新窗口评审」有效？

同一个对话里，模型会不自觉地替自己的上一轮输出辩护。换一个新窗口、清空创作上下文，只给评审提示词与成片信息，更容易得到接近观众的判断。

### 3. 自己的「内容方向 Skill」应该包含什么？

- 前 5 秒钩子的判断标准（冲突 / 反转 / 反常识 / 强视觉）；
- 首尾闭环检查（开头问题是否在结尾被回答）；
- 最终目标检查（观众看完得到什么）；
- 明确不写的风格限制（避免限制模型发挥）。

### 4. 哪些环节适合交给模型，哪些必须人来定？

- **适合模型**：检索一手素材、写初稿、拆镜头、写画面代码、生成配音与配乐、按维度打分；
- **必须人定**：给谁看、什么值得做、审美取舍、最终是否发布、如何回应真实观众数据。`
  }
];

const linksOther = {
  links: [
    {
      title: '原视频：爆款视频是怎么做的？Opus 5.5 凭什么做出爆款视频？',
      url: SOURCE_URL_REAL,
      description: 'Mr.Leslie · 03:12 · 8 章｜本条目内容依据该视频整理',
      tag: '来源视频'
    }
  ]
};

const HTML_DEMO = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>爆款视频是怎么做的？全流程速览</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; background: #0b1020; color: #f7f8fc; font-family: "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; overflow: hidden; }
  .wrap { display: grid; grid-template-columns: 1.05fr 1fr; height: 100%; }
  .left { padding: 22px 24px; display: flex; flex-direction: column; gap: 12px; justify-content: center; background: radial-gradient(120% 120% at 0% 0%, rgba(139, 92, 246, .35), transparent 55%), radial-gradient(100% 100% at 100% 100%, rgba(249, 115, 22, .32), transparent 55%); }
  .kicker { font-size: 11px; letter-spacing: .18em; color: #fdba74; font-weight: 700; }
  h1 { margin: 0; font-size: clamp(20px, 3.2vw, 34px); line-height: 1.18; letter-spacing: -.01em; }
  .sub { margin: 0; font-size: clamp(11px, 1.35vw, 14px); line-height: 1.65; color: #cbd5e1; }
  .hint { margin-top: 4px; font-size: 11px; color: #94a3b8; }
  .right { padding: 18px; display: flex; flex-direction: column; gap: 8px; overflow: hidden; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { padding: 4px 9px; border: 1px solid rgba(255,255,255,.14); border-radius: 999px; background: rgba(255,255,255,.05); color: #cbd5e1; font-size: 10.5px; cursor: pointer; }
  .chip.on { border-color: #fb923c; background: rgba(251,146,60,.18); color: #fff; }
  .card { flex: 1; min-height: 0; padding: 13px 14px; border: 1px solid rgba(255,255,255,.12); border-radius: 14px; background: rgba(255,255,255,.055); display: flex; flex-direction: column; gap: 8px; overflow: auto; }
  .card h2 { margin: 0; font-size: clamp(15px, 1.9vw, 20px); color: #fff; }
  .time { font-size: 10.5px; color: #fdba74; font-variant-numeric: tabular-nums; }
  .card p { margin: 0; font-size: clamp(11px, 1.3vw, 13px); line-height: 1.65; color: #cbd5e1; }
  .pts { display: flex; flex-direction: column; gap: 6px; margin: 2px 0 0; padding: 0; list-style: none; }
  .pts li { padding: 7px 9px; border-radius: 9px; background: rgba(15, 23, 42, .45); font-size: clamp(10.5px, 1.2vw, 12.5px); line-height: 1.55; color: #e2e8f0; }
  .pts li b { color: #fdba74; }
  @media (max-width: 720px) { .wrap { grid-template-columns: 1fr; grid-template-rows: auto 1fr; } .left { padding: 14px 16px; gap: 7px; } .right { padding: 10px 12px; } }
</style>
</head>
<body>
<div class="wrap">
  <section class="left">
    <span class="kicker">OPUS 5.5 · 8 章 · 3:12</span>
    <h1>爆款视频是怎么做的？</h1>
    <p class="sub">同一个模型，为什么别人能做出爆款？答案不是某个神器，而是「前 5 秒钩子 + 首尾闭环 + AI 剧组分工 + 先小样再高清」的一整套流程。</p>
    <p class="hint">点右侧章节标签切换速览 · 完整笔记见条目正文</p>
  </section>
  <section class="right">
    <div class="chips" id="chips"></div>
    <article class="card" id="card"></article>
  </section>
</div>
<script>
  const chapters = [
    { short: '01 万赞的秘密', time: '00:00–00:24', title: '万赞的秘密', desc: '很多爆款视频背后是同一个模型：Opus 5.5。差别在于生产方式——每一帧都是代码。', pts: ['开场 5 秒先给最强问题或反常识结论', '帧就是代码，改画面等于改代码'] },
    { short: '02 一句话出成片', time: '00:24–00:48', title: '一句话出成片', desc: 'Vibe Studio 把整条链路放进浏览器：选题素材 → 写旁白 → 写分镜 → 写代码 → 录制画面 → 配音效 → 合成视频。', pts: ['不打开剪辑软件', '浏览器里完成全部生产'] },
    { short: '03 先想给谁看', time: '00:48–01:06', title: '先想给谁看', desc: '前 5 秒决定观众留不留下；开头抛出的问题，结尾必须闭环回答。', pts: ['5.0″ 第一眼：最强视觉或反转前置', '用留存曲线反推分镜节奏'] },
    { short: '04 组个 AI 剧组', time: '01:06–01:24', title: '组个 AI 剧组', desc: '导演 Opus 5.5、编剧 Gemini、角色 ChatGPT、视频片段 Seedance、配乐 Suno——让最擅长的模型各司其职。', pts: ['导演位由同一个模型贯穿到底', '按岗位分工，不是每个环节都换最强模型'] },
    { short: '05 写稿三铁律', time: '01:24–02:06', title: '写稿三铁律', desc: '说人话（费曼式大白话）+ 高度（最终目标）+ 深度（专家怎么用）+ 广度（多专家视角）。', pts: ['一手论文 / 官方文档 / 一线工具优先', '学专家的动作，不学专家的语气'] },
    { short: '06 Skills 要不要装', time: '02:06–02:26', title: 'Skills 要不要装？', desc: '20 种风格 Skills 不如一条爆款视频的反向拆解；Less is more。', pts: ['把爆款喂给模型拆解风格 / 文案 / 节奏', '自己的 Skill 只定内容方向：前 5 秒钩子、闭环、最终目标', '太多 Skill 会限制创作'] },
    { short: '07 先小样再高清', time: '02:26–02:52', title: '先小样，再高清', desc: '先做 720P 小样省 token，换新窗口独立评审打分：脚本 8.6 / 画面 6.2 / 音频 4.1。', pts: ['不达标就打回重做', '通过后再录 1080P / 4K', '观众决定好不好看'] },
    { short: '08 爆款靠什么', time: '02:52–03:12', title: '爆款靠什么？', desc: 'AI 猜不到观众口味，爆款不是一键生成：选题 + 审美 + 一个读得懂你的模型。', pts: ['选题决定有没有人关心', '审美决定愿不愿意停留', '结尾做点赞 / 收藏 / 分享引导'] }
  ];
  let active = 0;
  const chips = document.getElementById('chips');
  const card = document.getElementById('card');
  function render() {
    chips.innerHTML = '';
    chapters.forEach((c, i) => {
      const btn = document.createElement('button');
      btn.className = 'chip' + (i === active ? ' on' : '');
      btn.textContent = c.short;
      btn.addEventListener('click', () => { active = i; render(); });
      chips.appendChild(btn);
    });
    const c = chapters[active];
    card.innerHTML = '';
    const time = document.createElement('span');
    time.className = 'time';
    time.textContent = c.time;
    const h2 = document.createElement('h2');
    h2.textContent = c.title;
    const p = document.createElement('p');
    p.textContent = c.desc;
    const ul = document.createElement('ul');
    ul.className = 'pts';
    c.pts.forEach(text => {
      const li = document.createElement('li');
      const b = document.createElement('b');
      b.textContent = '· ';
      li.appendChild(b);
      li.appendChild(document.createTextNode(text));
      ul.appendChild(li);
    });
    card.appendChild(time);
    card.appendChild(h2);
    card.appendChild(p);
    card.appendChild(ul);
  }
  render();
</script>
</body>
</html>`;

const COVER_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><style>
html,body{margin:0;height:100%;overflow:hidden;background:#070b18;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
.bg{position:fixed;inset:0;background:radial-gradient(circle at 18% 16%,rgba(249,115,22,.28),transparent 46%),radial-gradient(circle at 82% 78%,rgba(139,92,246,.3),transparent 50%),radial-gradient(circle at 58% 32%,rgba(34,211,238,.14),transparent 52%);animation:drift 10s ease-in-out infinite alternate}
.wrap{position:relative;width:100%;height:100%;display:grid;place-items:center;padding:5%}
.card{position:relative;width:min(88%,560px);height:min(78%,420px);border-radius:6%;border:1px solid rgba(255,255,255,.16);background:linear-gradient(155deg,rgba(255,255,255,.09),rgba(7,11,24,.78));box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 24px 60px rgba(0,0,0,.55);overflow:hidden;display:flex;flex-direction:column;justify-content:center;gap:3.2vmin;padding:6% 7%}
.card::before{content:"";position:absolute;inset:-30%;background:linear-gradient(118deg,rgba(255,255,255,.12),transparent 40%,rgba(249,115,22,.1) 78%,transparent);pointer-events:none}
.kicker{font-size:1.7vmin;letter-spacing:.16em;color:#fdba74;font-weight:700}
h1{margin:0;font-size:6.4vmin;line-height:1.12;color:#fff;letter-spacing:-.02em}
h1 em{font-style:normal;background:linear-gradient(90deg,#fdba74,#c4b5fd 65%,#67e8f9);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{margin:0;font-size:2.3vmin;line-height:1.5;color:#cbd5e1}
.flow{display:flex;align-items:center;gap:1.1vmin;margin-top:1vmin;flex-wrap:nowrap}
.flow span{font-size:1.55vmin;color:#e2e8f0;padding:.55vmin 1.2vmin;border-radius:999px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12);white-space:nowrap}
.flow i{width:1.1vmin;height:1px;background:linear-gradient(90deg,#fb923c,#8b5cf6);flex:none}
.foot{display:flex;align-items:center;justify-content:space-between;gap:2vmin;margin-top:1vmin}
.tags{display:flex;gap:1.2vmin;flex-wrap:wrap}
.tags b{font-size:1.45vmin;font-weight:600;color:#fdba74;background:rgba(249,115,22,.13);border:1px solid rgba(249,115,22,.3);padding:.5vmin 1.1vmin;border-radius:999px}
.play{flex:none;width:5.4vmin;height:5.4vmin;border-radius:50%;background:linear-gradient(145deg,#fb923c,#8b5cf6);display:grid;place-items:center;box-shadow:0 8px 24px rgba(139,92,246,.45);animation:pulse 2.8s ease-in-out infinite}
.play::after{content:"";width:0;height:0;border-style:solid;border-width:1.1vmin 0 1.1vmin 1.8vmin;border-color:transparent transparent transparent #fff;margin-left:.35vmin}
@keyframes drift{from{transform:scale(1) translate3d(0,0,0)}to{transform:scale(1.07) translate3d(1.2%,-1.2%,0)}}
@keyframes pulse{0%,100%{transform:scale(1);box-shadow:0 8px 24px rgba(139,92,246,.45)}50%{transform:scale(1.06);box-shadow:0 12px 32px rgba(249,115,22,.5)}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important}}
</style></head><body><div class="bg"></div><div class="wrap"><div class="card"><div class="kicker">OPUS 5.5 · 8 章 · 03:12</div><h1>爆款视频<br><em>是怎么做的？</em></h1><p class="sub">一句话出成片 · 前 5 秒钩子 · 首尾闭环</p><div class="flow"><span>选题</span><i></i><span>旁白</span><i></i><span>分镜</span><i></i><span>代码</span><i></i><span>录制</span><i></i><span>配音</span><i></i><span>合成</span></div><div class="foot"><div class="tags"><b>先小样</b><b>再高清</b><b>AI 剧组</b></div><div class="play"></div></div></div></div></body></html>`;

/* ── 执行 ─────────────────────────────────────────────────────────────── */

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
    category: '视频创作',
    name: '爆款视频制作',
    description:
      '爆款视频 / AI 视频从选题到成片的完整教程模板：生产流程、AI 剧组、分镜脚本、写稿铁律、方案对比、评审打分、步骤、提示词、验收清单、Markdown 笔记与来源链接。',
    tags: ['视频创作', 'AI 视频', '爆款视频', '工作流'],
    version: '1.0',
    visibility: 'public',
    aiPrompt: TEMPLATE_AI_PROMPT,
    enabled: true,
    sortOrder: 30,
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
  let parent = await Collection.findOne({
    where: { parentId: null, name: '视频生成经验' },
    raw: true
  });
  if (!parent) {
    const created = await collectionService.create({
      ...ctx,
      input: { name: '视频生成经验', description: 'AI 视频与爆款短视频创作经验合集', sortOrder: 10 }
    });
    parent = { id: created.id };
    logStdout(`✅ 已创建父集合：视频生成经验（id=${created.id}）`);
  }
  let child = await Collection.findOne({
    where: { parentId: Number(parent.id), name: '爆款视频制作' },
    raw: true
  });
  if (!child) {
    const created = await collectionService.create({
      ...ctx,
      input: {
        name: '爆款视频制作',
        parentId: Number(parent.id),
        description: '爆款视频 / AI 视频的生产流程、写稿铁律、分镜评审与发布清单',
        docMd: COLLECTION_DOC,
        sortOrder: 10
      }
    });
    child = { id: created.id };
    logStdout(`✅ 已创建子集合：爆款视频制作（id=${created.id}）`);
  } else {
    await collectionService.update({
      ...ctx,
      id: child.id,
      input: {
        description: '爆款视频 / AI 视频的生产流程、写稿铁律、分镜评审与发布清单',
        docMd: COLLECTION_DOC
      }
    });
    logStdout(`♻️  子集合已更新：爆款视频制作（id=${child.id}）`);
  }
  return { parentId: Number(parent.id), collectionId: Number(child.id) };
}

function buildBlocks() {
  const map = {
    'content-head': {},
    'media-block': {},
    'file-block': {},
    'workflow-block': workflowOther,
    'crew-block': crewOther,
    'storyboard-block': storyboardOther,
    'principles-block': principlesOther,
    'compare-block': compareOther,
    'scorecard-block': scorecardOther,
    'steps-block': stepsOther,
    'prompt-block': promptOther,
    'checklist-block': checklistOther,
    'markdown-block': { documents: markdownDocs, toc: true },
    'links-block': linksOther
  };
  return TEMPLATE_BLOCKS.map(blockCode => ({ blockCode, other: map[blockCode] || {} }));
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

async function ensureDemoFile(publicId) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const buffer = Buffer.from(HTML_DEMO, 'utf8');
  const view = await fileService.upload({
    item: row,
    role: 'media-html',
    buffer,
    filename: '爆款视频-全流程交互速览.html',
    clientMime: 'text/html'
  });
  logStdout(`✅ HTML 交互速览已上传：role=${view.role} index=${view.index} mime=${view.mime}`);
}

/**
 * 确保条目封面为指定 HTML（幂等：同 sha 跳过；内容变了先删旧 cover 再传，避免 index 0 仍是旧封面）
 * @param {number} actorId 操作者
 * @param {string} publicId 条目对外标识
 * @returns {Promise<void>}
 */
async function ensureCover(actorId, publicId) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const buffer = Buffer.from(COVER_HTML, 'utf8');
  const sha = (await import('node:crypto')).createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'cover');
  if (existing.some(f => f.sha256 === sha)) {
    logStdout('♻️  封面已是最新（role=cover）');
    return;
  }
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({
      viewerId: actorId,
      roles: ['superadmin'],
      permissions: {},
      publicId,
      role: 'cover',
      index: 0
    });
    remaining -= 1;
  }
  const view = await fileService.upload({
    item: row,
    role: 'cover',
    buffer,
    filename: 'cover-video-creation.html',
    clientMime: 'text/html',
    coverType: 'html'
  });
  logStdout(`✅ HTML 封面已上传：role=${view.role} index=${view.index} mime=${view.mime}`);
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  logStdout(`👤 使用创建者 user.id=${actorId}`);
  await ensureTemplate(actorId);
  const { collectionId } = await ensureCollection(actorId);
  const item = await ensureItem(actorId, collectionId);
  await ensureDemoFile(item.publicId);
  await ensureCover(actorId, item.publicId);
  logStdout(`\n🎉 完成：${ITEM_TITLE}`);
  logStdout(`   publicId=${item.publicId}  visibility=${item.visibility || 'admin_only'}  reviewStatus=${item.reviewStatus || 'pending'}`);
  process.exit(0);
}

main().catch(err => {
  console.error('❌ 种子脚本失败：', err);
  process.exit(1);
});

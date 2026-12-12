/**
 * 藏宝阁（vault）入库规范生成器
 *
 * 唯一职责：`buildIngestGuide({ baseUrl })` 返回一份**自包含**的 Markdown 入库说明书。
 * 这份文本由 `GET /api/vault/v1/ingest-guide` 原样返回，真实用法是「整段复制给任意 AI」——
 * 那个 AI 不知道这个项目，只看这段文字就要能正确整理素材并调接口上传。
 *
 * 三条不能退化的约束：
 *   1. **正文里不出现任何仓库路径与内部实现名词**。读者是外部 AI，它不知道也不关心
 *      「常量在哪个文件里」；出现路径只会让它困惑，或者让它去编造一个不存在的地址。
 *   2. **所有闭集表格由 import 的常量生成**，不许手抄枚举。常量一改规范自动跟着变，
 *      这是唯一能防漂移的办法。
 *   3. **出现接口就必须给可运行的 curl**，不许只写「调用上传接口」。
 *
 * 判据：一个完全不知道本项目的 AI，只看输出就能把条目建对、文件传对。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import {
  KINDS,
  ROLES,
  REQUIRED_ROLE_GROUPS,
  REQUIRED_ROLES,
  OPTIONAL_ROLES,
  KIND_META,
  missingRequiredRoles
} from '../utils/kind.js';
import { ROLE_MIME } from '../utils/mime.js';

/** 代码围栏（单独提出来，避免在字符串里反复拼三个反引号） */
const FENCE = '```';
/** 行内代码反引号 */
const BT = '`';

/**
 * 行内代码
 * @param {string} text 内容
 * @returns {string} 带反引号的文本
 */
function code(text) {
  return BT + String(text) + BT;
}

/**
 * Markdown 表格单元格转义（管道符与换行会把表格撑坏）
 * @param {unknown} value 原始值
 * @returns {string} 单行文本
 */
function cell(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/**
 * 生成 Markdown 表格（含表头分隔行）
 * @param {string[]} headers 表头
 * @param {Array<Array<unknown>>} rows 数据行
 * @returns {string[]} 表格各行
 */
function table(headers, rows) {
  const lines = [];
  lines.push('| ' + headers.map(cell).join(' | ') + ' |');
  lines.push('| ' + headers.map(() => '---').join(' | ') + ' |');
  for (const row of rows) lines.push('| ' + row.map(cell).join(' | ') + ' |');
  return lines;
}

/**
 * 代码块
 * @param {string} lang 语言标记（空串表示无）
 * @param {string[]} body 内容各行
 * @returns {string[]} 代码块各行
 */
function block(lang, body) {
  return [lang ? FENCE + lang : FENCE, ...body, FENCE];
}

/**
 * MIME 前缀的展示写法：`image/` → `image/*`，`*` → `任意类型`
 * @param {string} prefix 白名单前缀
 * @returns {string} 展示文本
 */
function mimeLabel(prefix) {
  if (prefix === '*') return '任意类型';
  return prefix.endsWith('/') ? prefix + '*' : prefix;
}

/**
 * 某个 role 接受的 MIME 列表（由 `ROLE_MIME` 生成）
 * @param {string} role 文件角色
 * @returns {string} 展示文本
 */
function mimeCell(role) {
  const prefixes = ROLE_MIME[role] || [];
  if (!prefixes.length) return '（未定义）';
  return prefixes.map(mimeLabel).join('、');
}

/**
 * 某个 kind 的必填 role 展示文本（组内「或」，组间「+」）
 * @param {string} kind 品类
 * @returns {string} 展示文本
 */
function requiredCell(kind) {
  const groups = REQUIRED_ROLE_GROUPS[kind] || [];
  if (!groups.length) return '无必需文件';
  return groups.map(group => (group.length > 1 ? group.map(code).join(' 或 ') : code(group[0]))).join(' + ');
}

/** role → 「放什么」的人工说明（role 闭集本身来自常量，说明只需覆盖语义） */
const ROLE_NOTE = {
  cover: '列表卡片用的封面（1:1 或 4:3）',
  preview: '效果图 / 截图（详情页大图）',
  thumb: '缩略图（可省，缺省时用 cover）',
  source: '源码（单文件或 zip）',
  bundle: '构建产物（打开就能跑的 demo）',
  model: '主模型文件（glb 优先）',
  texture: '贴图',
  'turnaround-front': '正视图像（六视图之一）',
  'turnaround-back': '背视图像（六视图之一）',
  'turnaround-left': '左视图像（六视图之一）',
  'turnaround-right': '右视图像（六视图之一）',
  'turnaround-top': '俯视图像（六视图之一）',
  'turnaround-bottom': '仰视图像（六视图之一）',
  script: '剧本正文',
  storyboard: '分镜（图片或分镜视频）',
  video: '成片',
  audio: '音轨 / 配音',
  subtitle: '字幕',
  doc: '规范正文',
  data: '结构化数据',
  original: '原始文件（图片的未压缩版）',
  attachment: '兜底附件（放不进以上任何一格的）'
};

/** 品类决策表：素材形态 → kind → 判据 */
const KIND_DECISION = [
  [
    '一个能**独立打开**的完整页面：整页截图 + 对应源码、或一份现成的 html 文件',
    'layout',
    '它是「页面」，不是「页面里的零件」'
  ],
  ['页面里的一块：卡片、表格、导航、弹窗、按钮组、动效块', 'component', '它必须被嵌进别的页面才有意义'],
  ['只有颜色：色板、暗色方案、渐变集，可能附带一张色卡图', 'theme', '价值在配色数值，要写进 meta.tokens'],
  ['单张图：生成图、参考图、纹理、背景、插画', 'image', '价值在画面本身，主体文件走 original'],
  ['3D 模型：glb / gltf / obj / fbx，可能带贴图与六视图', 'model3d', '有可被 3D 查看器加载的主模型文件'],
  ['短剧相关：剧本、分镜、角色设定、分集计划、成片', 'drama', '属于同一部作品的连续内容'],
  ['一段可复用的提示词 + 若干填空位', 'prompt', '核心是正文字符串 + meta.vars 参数声明'],
  ['规则文档：设计规范、代码规范、风格指南、组件使用约定', 'spec', '人与 AI 读它，是为了「遵守约束」'],
  ['结构化样本：语料、标注集、csv / json 数据表', 'dataset', '能按行、按字段被机器消费']
];

/** 常见错误对照表（❌ 错误 → 原因 → ✅ 正确） */
const COMMON_MISTAKES = [
  [
    '`kind` 写 `page` / `ui` / `design` / `template`',
    '品类是闭集，只有 9 个合法值，其余一律被拒',
    '整页版式写 ' + code('layout') + '；页面里的零件写 ' + code('component')
  ],
  [
    '同一个 role 传了两张图，以为后传的会把先传的挤掉',
    '同一个 role 可以传多张，按上传顺序排列（第一张是主图），不会被覆盖；但同一张内容重复上传是去重（返回原来那张）',
    '要多张就同一个 role 再传一次，第 2 张起用 ' +
      code('?i=1') +
      '、' +
      code('?i=2') +
      ' 取；确实用途不同就换 role（' +
      code('cover') +
      ' / ' +
      code('preview') +
      ' / ' +
      code('thumb') +
      '）'
  ],
  [
    '`summary` 写「一个漂亮的页面，设计感很强」',
    '零信息量，别的 AI 无法判断要不要取这个条目',
    '写清版式 + 配色 + 场景 + 限制四要素（见第 4 节）'
  ],
  ['`title` 写成 60 字的宣传语', '列表会被截断，且不含可检索关键词', '控制在 40 字内，直接说「是什么」'],
  [
    '`role` 写 ' + code('img') + ' / ' + code('main') + ' / ' + code('preview1') + ' / ' + code('cover-1'),
    'role 闭集里没有这些名字，一律 INVALID_ROLE',
    '从第 5 节表里取现成的：' + code('preview') + '、' + code('original') + '、' + code('cover') + '…'
  ],
  [
    '把所有文件都塞进建条目的那次请求',
    '建条目接口只收元数据，不收文件（会 415 / 字段被忽略）',
    '先 ' + code('POST /items') + ' 拿 publicId，再逐个 ' + code('POST /items/{publicId}/files')
  ],
  [
    '配色的十六进制值只写在 ' + code('summary') + ' 里',
    'theme 的价值是结构化色值，机器读不到就等于没存',
    '写进 ' + code('meta.tokens') + '，summary 只做描述'
  ],
  [
    '`meta.vars` 里的 ' + code('type') + ' 写 ' + code('text') + ' / ' + code('float') + ' / ' + code('select'),
    '参数类型只允许 7 种，别的值前端渲染不出来',
    '改成 ' + code('string') + ' / ' + code('number') + ' / ' + code('enum')
  ],
  [
    '`meta` 里传字符串化的 JSON（一个带转义引号的长字符串）',
    '平台按 JSON 对象读，字符串会被原样返回，前端渲染不出表单',
    '传真正的 JSON 对象'
  ],
  [
    '把 png 用 ' + code('role: model') + ' 传，想着「模型预览图」',
    'model 只收 3D 文件，图片会被类型白名单直接拒绝',
    '模型预览图用 ' + code('preview') + ' 或 ' + code('cover') + ''
  ],
  [
    '视频用 ' + code('role: preview') + ' 传',
    'preview 只收图片',
    '成片用 ' + code('video') + '；分镜视频用 ' + code('storyboard')
  ],
  [
    '建条目时随手写一个集合名字',
    '接口只认已存在的集合 id，写名字等于没写',
    '拿不准就留空，事后再归；不要为了分类临时造集合'
  ],
  [
    '`tags` 写成一句话「这是一个适合做官网首页的深色页面」',
    '标签是检索关键词，整句等于没有标签',
    '3~6 个短词，如 ' + code('["saas","官网","深色","定价页"]')
  ]
];

/**
 * 每个 kind 除必填之外「按惯例该补」的 role（仅作建议，最终会被 role 闭集过滤一遍）
 *
 * 不直接把 `OPTIONAL_ROLES` 全量列进规范：一个条目可选 20 个 role 全铺出来，
 * 外部 AI 会以为「凑够 role 才完整」，反而乱传。这里只给惯例组合。
 */
const RECOMMENDED_EXTRA = {
  layout: ['cover', 'thumb'],
  component: ['cover', 'thumb'],
  theme: ['cover', 'thumb'],
  image: ['preview', 'cover', 'thumb'],
  model3d: ['texture', 'preview', 'cover'],
  drama: ['cover', 'video', 'audio', 'subtitle'],
  prompt: ['cover'],
  spec: ['preview'],
  dataset: ['preview', 'doc']
};

/**
 * 取某个 kind 的惯例补充 role（过滤掉不在闭集里的，保证规范永不写错枚举）
 * @param {string} kind 品类
 * @returns {string[]} role 数组
 */
function recommendedExtra(kind) {
  return (RECOMMENDED_EXTRA[kind] || []).filter(role => ROLES.includes(role));
}

/**
 * 生成入库规范全文
 * @param {{baseUrl?: string}} [options] 选项
 * @param {string} [options.baseUrl] 接口根地址（唯一需要外部传入的绝对地址）
 * @returns {string} Markdown 文本，行尾 LF
 */
function buildIngestGuide(options) {
  const baseUrl = (options && options.baseUrl) || '/api/vault/v1';
  const lines = [];

  // ── 标题与定位 ────────────────────────────────────────────────
  lines.push('# 藏宝阁（vault）入库规范');
  lines.push('');
  lines.push('> 这是一份**自包含**的入库说明书。把它整段复制给任意 AI，连同手头的素材一起发过去，');
  lines.push('> 它就能照着把素材整理成条目并上传。不需要任何额外上下文。');
  lines.push('');

  // ── 1 ────────────────────────────────────────────────────────
  lines.push('## 1. 这是什么，你要做什么');
  lines.push('');
  lines.push('「藏宝阁」是一个**给 AI 读的个人素材库**。它和网盘的区别只有一条：**元数据比文件重要**。');
  lines.push('一个条目 = 一份素材 + 一套机器可读的描述（品类、标题、摘要、标签、文件角色）。');
  lines.push('别的 AI 通过接口发现它时，靠这些描述判断「库里有我要的东西吗、要不要取这个文件」。');
  lines.push('');
  lines.push('所以你的任务是**整理 + 入库**，不是甩文件：');
  lines.push('');
  lines.push('1. **读闭集**：先请求一次 `' + baseUrl + '/taxonomy`，拿到平台认可的品类与文件角色（第 2 节）。');
  lines.push(
    '2. **拆分归类**：把素材切成「一个条目一份素材」的粒度，逐条定 ' +
      code('kind') +
      '、`title`、`summary`、`tags`（第 3、4 节）。'
  );
  lines.push('3. **建条目拿 id**：`POST ' + baseUrl + '/items` 提交元数据，拿回 `publicId`（第 7 节）。');
  lines.push(
    '4. **逐个传文件**：`POST ' + baseUrl + '/items/{publicId}/files`，一次一个文件、带上 `role`（第 5、7 节）。'
  );
  lines.push('');
  lines.push('三条红线，违反必被拒：');
  lines.push('');
  lines.push(
    '- `kind` 与 `role` 都是**闭集**，只能取第 3、5 节表格里的值，拼错立刻报错（`INVALID_KIND` / `INVALID_ROLE`）。'
  );
  lines.push('- 一个条目里**同一个 role 可以传多张**：按上传顺序排列，第一张是主图；要多张就用同一个 role 再传一次。');
  lines.push('- 文件类型必须匹配它的 role（第 5 节）；服务端按**文件内容**嗅探真实类型，不看你说它是什么。');
  lines.push('');
  lines.push('正文里只有一个变量：`{baseUrl}`，本节已展开为 `' + baseUrl + '`。');
  lines.push('');

  // ── 2 ────────────────────────────────────────────────────────
  lines.push('## 2. 第一步永远是：先读闭集，再动手');
  lines.push('');
  lines.push('**不要凭想象写品类。** 每次开工前先发这一个请求，把平台认可的全部取值拿到手：');
  lines.push('');
  lines.push(...block('bash', ['curl -s "' + baseUrl + '/taxonomy" \\', '  -H "Authorization: Bearer <令牌>"']));
  lines.push('');
  lines.push('返回里至少包含：');
  lines.push('');
  lines.push('- `kinds`：可用品类，含中文名与用途说明（第 3 节表格就是它的内容）；');
  lines.push('- `roles`：可用文件角色（第 5 节表格就是它的内容）；');
  lines.push('- `requiredRoles`：每个品类的必填角色（第 5.2 节表格）；');
  lines.push('- `varsTypes`：模板参数的合法类型（第 6 节）。');
  lines.push('');
  lines.push('规则：');
  lines.push('');
  lines.push(
    '- `kind` 只能是第 3 节的 ' +
      KINDS.length +
      ' 个之一。写 `page`、`ui`、`design`、`video`、`template` 之类一律被拒。'
  );
  lines.push(
    '- `role` 只能是第 5 节的 ' + ROLES.length + ' 个之一。写 `img`、`main`、`cover1`、`preview2` 之类一律被拒。'
  );
  lines.push(
    '- 品类是**闭集**，不能自创，也不能运行期新增。选不到完全贴切的，就选**最接近**的那个，差异用 `tags` 和 `summary` 补足。'
  );
  lines.push('');
  lines.push('> 拿到闭集后先在心里对一遍：每个条目准备写哪个 `kind`？它在表里吗？不在就换，别硬写。');
  lines.push('');

  // ── 3 ────────────────────────────────────────────────────────
  lines.push('## 3. 三轴分类：kind / collection / tags');
  lines.push('');
  lines.push(
    ...table(
      ['轴', '是什么', '谁定', '怎么写'],
      [
        ['`kind`', '品类，**闭集** ' + KINDS.length + ' 个', '平台固定', '必填，从 3.1 节表里选一个'],
        [
          '`collectionId`',
          '集合，用户建的三层树',
          '库里已有',
          '传集合的**数字 id**（整数），来自 `GET /api/vault/v1/collections` 的 `tree[].id`；拿不准就留空'
        ],
        ['`tags`', '开放标签', '你随手打', '3~6 个短词，同义词只留一个']
      ]
    )
  );
  lines.push('');
  lines.push('### 3.1 kind 闭集（' + KINDS.length + ' 个）');
  lines.push('');
  lines.push(
    ...table(
      ['kind', '中文', '该拿它装什么'],
      KINDS.map(kind => [
        code(kind),
        (KIND_META[kind] && KIND_META[kind].label) || '—',
        (KIND_META[kind] && KIND_META[kind].description) || '—'
      ])
    )
  );
  lines.push('');
  lines.push('### 3.2 素材 → kind 决策表');
  lines.push('');
  lines.push('按「我手上这份东西长什么样」找一行，不要按「我想让它叫什么」找。');
  lines.push('');
  lines.push(...table(['素材长这样', '选这个 kind', '判据'], KIND_DECISION));
  lines.push('');
  lines.push('### 3.3 四个最常混的组合');
  lines.push('');
  lines.push('**`layout` vs `component`** — 唯一判据是「它能不能单独打开成一个页面」。');
  lines.push(
    '能（有 `<html>`、能独立预览、有完整信息架构）→ `layout`；必须被塞进别人的页面才有意义（一个卡片、一段表格样式）→ `component`。'
  );
  lines.push('同一个东西既有整页版也有零件版，就**拆成两个条目**，互不冲突。');
  lines.push('');
  lines.push('**`image` vs `theme`** — 看你想让下游 AI 拿到什么。想拿「这张图」→ `image`；');
  lines.push('想拿「这套配色的具体数值」→ `theme`，把色值写进 `meta.tokens`，截图只作为 `preview` 的辅助。');
  lines.push('只有色板截图、没有任何图注说明 → 更可能是 `theme`。');
  lines.push('');
  lines.push(
    '**`spec` vs `prompt`** — `spec` 是**约束**（人和 AI 做事时要遵守的规则），`prompt` 是**输入**（直接喂给模型的一段话）。'
  );
  lines.push('「按钮高度必须 44px、间距用 8 的倍数」→ `spec`；「赛博朋克夜景街道，霓虹反光，16:9」→ `prompt`。');
  lines.push('');
  lines.push('**`drama` vs `image` / `video`** — 一部作品的连续内容（剧本 + 分镜 + 角色设定 + 多集）→ `drama`；');
  lines.push('单独一张剧照、一段宣传片 → `image`（主体走 `original`）。');
  lines.push('`dataset` 与 `spec` 的边界同理：能被逐行解析的数据 → `dataset`，散文式规则 → `spec`。');
  lines.push('');
  lines.push('### 3.4 collection 与 tags 的用法');
  lines.push('');
  lines.push(
    '- `collectionId`：用户建的三层树，平台上已经存在。传集合的**数字 id**（整数），来源是 `GET /api/vault/v1/collections` 返回的 `tree[].id`（该端点发 `{ tree }`，树里每个节点有 `id` / `name` / `depth` / `children`）；**拿不准就留空** —— 归错集合比不归更难改。'
  );
  lines.push(
    '  注意：写入字段是 `collectionId`，值是**数字 id**，不是集合的 `publicId` —— 传字符串会被判 `collectionId 必须是正整数` 直接 400。'
  );
  lines.push('  写接口只处理条目，不负责新建集合，所以不要为了分类临时造集合。');
  lines.push('- `tags`：开放词表，3~6 个短词，全库统一用词（都写 `暗色`，就别混用 `dark` / `深色` / `夜间`）。');
  lines.push('  标签是用来「模糊捞」的，不是用来写描述的。');
  lines.push('');

  // ── 4 ────────────────────────────────────────────────────────
  lines.push('## 4. title 与 summary 怎么写');
  lines.push('');
  lines.push(
    '这是最容易被写坏的地方。下游 AI 先看 `title` 判断「像不像我要的」，再靠 `summary` 决定「要不要取文件」。'
  );
  lines.push('两个字段都写空话，等于这个条目入库即失踪。');
  lines.push('');
  lines.push('### 4.1 title');
  lines.push('');
  lines.push(
    '规则：**≤ 40 字，只写「是什么」**，带上关键限定词（类型 / 技术栈 / 风格 / 数量 / 尺寸）。不写感叹句，不写营销词。'
  );
  lines.push('');
  lines.push('- ❌ ' + code('超酷炫的高端大气的页面设计') + ' —— 没有名词，搜不到');
  lines.push('- ❌ ' + code('一个页面') + ' —— 等于没起名');
  lines.push('- ✅ ' + code('SaaS 定价页：三档套餐 + 年付切换（Tailwind）'));
  lines.push('- ✅ ' + code('赛博朋克夜景街角 1536×1024'));
  lines.push('');
  lines.push('### 4.2 summary');
  lines.push('');
  lines.push('**必须同时回答三件事，缺一件就是没写完**：');
  lines.push('');
  lines.push('1. **长什么样**：布局结构、区块顺序、配色、圆角/阴影/密度、视觉风格；');
  lines.push('2. **什么场景用**：谁在做什么任务时会想要它；');
  lines.push('3. **有什么限制**：技术栈、是否需要构建、是否响应式、外部依赖、许可、已知缺陷。');
  lines.push('');
  lines.push('建议 60~200 字。禁止形容词堆砌，禁止「设计感强」「很实用」这类无法验证的句子。');
  lines.push('');
  lines.push('- ❌ ' + code('一个很漂亮的落地页，配色好看，适合做官网。'));
  lines.push('  —— 三个形容词，零可执行信息');
  lines.push(
    '- ✅ ' +
      code(
        '深色单页落地页：顶部大标题 + 三个功能卡横排 + 底部 CTA，主色 #2563eb，卡片圆角 12px；适合 SaaS 产品官网首屏；纯 HTML + Tailwind CDN，无构建步骤，768px 以下标题降为两行。'
      )
  );
  lines.push('');
  lines.push('### 4.3 其它文字字段');
  lines.push('');
  lines.push('- `tags`：3~6 个短词，如 ' + code('["saas","官网","深色","定价页"]') + '。不写整句。');
  lines.push('- `meta` 里所有说明性字符串同样守这条：**写不出有效信息就不要写这个键**。');
  lines.push('');

  // ── 5 ────────────────────────────────────────────────────────
  lines.push('## 5. 文件 role：放什么、收什么格式');
  lines.push('');
  lines.push('### 5.1 role 全表（' + ROLES.length + ' 个）');
  lines.push('');
  lines.push('「接受的类型」由服务端按**文件内容魔数**嗅探后判定，与你声明的 Content-Type 无关。');
  lines.push('');
  lines.push(
    ...table(
      ['role', '放什么', '接受的类型'],
      ROLES.map(role => [code(role), ROLE_NOTE[role] || '—', mimeCell(role)])
    )
  );
  lines.push('');
  lines.push('### 5.2 每个 kind 的必填 role');
  lines.push('');
  lines.push('「最少要传」是**完整性**的判据，既不是上传时的拦截条件，也不是发布时的拦截条件：');
  lines.push('你是逐个传文件的，服务端知道你会补齐，所以传第一个文件时不会因为还缺别的必填项被拒。');
  lines.push('发布同样不会被缺项拦住，但 `POST /publish` 的返回里会带 `missingRequiredRoles`，');
  lines.push('列出还缺什么 —— 那是**提示**，不是拒绝。缺项就意味着这个条目还不完整，下游 AI 拿到也用不起来。');
  lines.push('');
  lines.push(
    ...table(
      ['kind', '最少要传（才算完整）', '按惯例再补', '闭集内其余 role'],
      KINDS.map(kind => [
        code(kind),
        requiredCell(kind),
        recommendedExtra(kind).length ? recommendedExtra(kind).map(code).join('、') : '—',
        (OPTIONAL_ROLES[kind] ? OPTIONAL_ROLES[kind].length : 0) + ' 个，多数用不上'
      ])
    )
  );
  lines.push('');
  lines.push('「闭集内其余 role」那一列只是告诉你**没有别的约束**：只要名字在 5.1 节表里就能传，');
  lines.push('但别为了「看起来完整」乱传 —— 库里多一个无关文件，下游 AI 就多一次误判。');
  lines.push('');
  const multiGroupKinds = KINDS.filter(kind => (REQUIRED_ROLE_GROUPS[kind] || []).some(group => group.length > 1));
  if (multiGroupKinds.length) {
    lines.push('二选一的品类（组内任意一个即算满足）：');
    lines.push('');
    for (const kind of multiGroupKinds) {
      lines.push(
        '- ' +
          code(kind) +
          '：候选 ' +
          REQUIRED_ROLES[kind].map(code).join('、') +
          '，传其中**任意一个**就满足；两个都传更好（剧本 + 分镜是常见组合）。'
      );
    }
    lines.push('');
  }
  const demoKind = KINDS.find(kind => (REQUIRED_ROLE_GROUPS[kind] || []).length > 1);
  if (demoKind) {
    const demoPresent = REQUIRED_ROLE_GROUPS[demoKind][0][0];
    const demoMissing = missingRequiredRoles(demoKind, [demoPresent]);
    lines.push('完整性检查怎么算，举个例子：' + code(demoKind) + ' 只传了 ' + code(demoPresent) + ' 时，');
    lines.push('检查结果还差 ' + (demoMissing.map(code).join('、') || '（无）') + '，补齐它这个条目才算完整。');
    lines.push('');
  }
  lines.push('### 5.3 三条格式规则');
  lines.push('');
  lines.push('1. **同一个 role 可以传多张。** 每传一次就多一张，按上传顺序排列，**第一张是主图**；');
  lines.push('   要先传主图再传其余效果图，顺序即展示顺序。取第 N 张在地址后加 ' + code('?i=N-1') + '（从 0 起），');
  lines.push(
    '   不带 ' +
      code('?i=') +
      ' 时取主图。删掉中间一张，后面的会前移 —— ' +
      code('?i=') +
      ' 永远按**当前顺序**算，不是历史位置。'
  );
  lines.push('   同一张内容重复上传是**去重**（返回原来那张，不新增），不是覆盖，也不会报错；');
  lines.push('   只是不同用途的图才该换 role（第 5.1 节表里挑）。');
  lines.push('   并发传**不同** role、或同 role 的不同图都没有问题，批量上传可以放心并行。');
  lines.push('2. **类型由服务端判定。** 你传一个改名为 `.png` 的 webp，它仍按 `image/webp` 校验；');
  lines.push('   不接受就在上传时被拒（`MIME_NOT_ALLOWED`），此时**换 role 或转格式**，不要反复重试。');
  lines.push('3. **单文件 ≤ 100MB。** 超限返回 413：图片先压缩，3D 模型优先导出 glb，多贴图打成一个 zip。');
  lines.push('   文件名随意（中文、空格都行），落盘扩展名由服务端决定，你不需要关心。');
  lines.push('');

  // ── 6 ────────────────────────────────────────────────────────
  lines.push('## 6. meta 字段契约');
  lines.push('');
  lines.push(
    '`meta` 是一个 JSON 对象，只放该 kind 用得上的键。**没在下面列出的键不要传**（传了也只是躺在库里没人读）。'
  );
  lines.push('所有嵌套结构必须是**真正的 JSON 对象/数组**，不要传字符串化的 JSON。');
  lines.push('');
  lines.push('### 6.1 通用：模板参数 vars');
  lines.push('');
  lines.push('`vars` 描述「这份模板有哪些填空位」，下游 AI 读了才知道怎么用。每个键是一个变量，值是对象：');
  lines.push('');
  lines.push(
    ...table(
      ['键', '含义'],
      [
        [
          '`type`',
          '**必填**，只能是 ' +
            code('string') +
            ' / ' +
            code('number') +
            ' / ' +
            code('boolean') +
            ' / ' +
            code('color') +
            ' / ' +
            code('enum') +
            ' / ' +
            code('array') +
            ' / ' +
            code('object')
        ],
        ['`label`', '给人看的字段名'],
        ['`default`', '默认值'],
        ['`values`', '`type=enum` 时的候选值数组'],
        ['`maxLength`', '`type=string` 时的长度上限'],
        ['`item` / `fields`', '`type=array` 时的元素类型与字段声明']
      ]
    )
  );
  lines.push('');
  lines.push(
    ...block('json', [
      '{',
      '  "title":   { "type": "string", "label": "主标题", "default": "产品名", "maxLength": 40 },',
      '  "accent":  { "type": "color",  "label": "主色",   "default": "#2563eb" },',
      '  "density": { "type": "enum",   "label": "密度",   "values": ["compact", "comfortable"], "default": "comfortable" },',
      '  "items":   { "type": "array",  "label": "卡片列表", "item": "object",',
      '               "fields": { "icon": "string", "title": "string", "desc": "string" } }',
      '}'
    ])
  );
  lines.push('');
  lines.push('### 6.2 各 kind 的专属字段');
  lines.push('');
  lines.push(
    '**`layout` / `component`** — 技术栈与参数位。`interactions` 写这件东西支持哪些操作（字符串数组），详情页动态预览下方那行提示**直接读它**，不是框架写死的：'
  );
  lines.push('');
  lines.push(
    ...block('json', [
      '{ "tech": ["vue3", "tailwind"], "vars": { "title": { "type": "string", "label": "主标题" } },',
      '  "interactions": ["点击卡片居中", "左右箭头", "键盘方向键", "鼠标滚轮", "触摸横滑"] }'
    ])
  );
  lines.push('');
  lines.push(
    '**`theme`** — `tokens` 是「语义名 → 值」的扁平对象，同一个含义全库用同一个名字（`bg` / `fg` / `accent` / `muted` / `border`）：'
  );
  lines.push('');
  lines.push(
    ...block('json', [
      '{',
      '  "mode": "dark",',
      '  "tokens": {',
      '    "bg": "#0b0f19", "fg": "#e5e7eb", "accent": "#2563eb",',
      '    "muted": "#6b7280", "border": "#1f2937", "radius": "12px", "font": "Inter"',
      '  }',
      '}'
    ])
  );
  lines.push('');
  lines.push('**`image`** — 宽高比与风格，便于按尺寸筛：');
  lines.push('');
  lines.push(...block('json', ['{ "width": 1536, "height": 1024, "ratio": "3:2", "style": ["cyberpunk", "neon"] }']));
  lines.push('');
  lines.push('**`model3d`** — 面数、格式、已提供的视图（见第 9 节）：');
  lines.push('');
  lines.push(
    ...block('json', [
      '{',
      '  "format": "glb", "polygons": 42000, "textures": 3,',
      '  "turnaround": { "front": true, "back": true, "left": true, "right": false, "top": false, "bottom": false }',
      '}'
    ])
  );
  lines.push('');
  lines.push('**`drama`** — 分集、角色、生成参数（见第 8 节）：');
  lines.push('');
  lines.push(
    ...block('json', [
      '{',
      '  "episodes": [{ "no": 1, "title": "第一话", "shots": 24, "durationMs": 95000 }],',
      '  "characters": [{ "name": "主角", "ref": "<另一个条目的 publicId>" }],',
      '  "genParams": { "model": "...", "seed": 12345, "style": "anime" }',
      '}'
    ])
  );
  lines.push('');
  lines.push('**`prompt`** — 提示词正文就写在 `summary` 里（把整段 prompt 原样放进去），参数位放 `vars`：');
  lines.push('');
  lines.push(
    ...block('json', [
      '{',
      '  "model": "任意图像模型", "negative": "low quality, blurry",',
      '  "vars": { "subject": { "type": "string", "label": "主体" }, "ratio": { "type": "enum", "values": ["16:9", "1:1"], "default": "16:9" } }',
      '}'
    ])
  );
  lines.push('');
  lines.push('**`spec`** — 适用范围，便于判断「这条规范管不管我」：');
  lines.push('');
  lines.push(...block('json', ['{ "appliesTo": ["前端", "组件库", "移动端"] }']));
  lines.push('');
  lines.push('**`dataset`** — 行数与字段结构（`schema` 的键就是列名，值是类型）：');
  lines.push('');
  lines.push(
    ...block('json', [
      '{ "rows": 12000, "lang": "zh", "schema": { "text": "string", "label": "string", "source": "string" } }'
    ])
  );
  lines.push('');

  // ── 7 ────────────────────────────────────────────────────────
  lines.push('## 7. 写入流程：两个阶段，顺序不能反');
  lines.push('');
  lines.push('**先建条目拿 id，再逐个传文件。** 原因很实在：文件可能很大、可能传到一半断掉；');
  lines.push('元数据先落库，服务端就能立刻校验「这个 kind 允不允许这个 role」，传失败也能续传，不用整体重来。');
  lines.push('');
  lines.push('### 7.1 第一阶段：`POST /items` 交元数据，拿 `publicId`');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -H "Content-Type: application/json" \\',
      "  -d '{",
      '    "kind": "image",',
      '    "title": "赛博朋克夜景街角 1536×1024",',
      '    "summary": "竖构图的城市街角夜景：霓虹招牌 + 湿滑路面倒影，主色品红/青蓝对撞；适合海报背景、概念图参考；无人物，1536×1024，可用于印刷以外的任意场景。",',
      '    "tags": ["赛博朋克", "夜景", "霓虹", "背景"],',
      '    "meta": { "width": 1536, "height": 1024, "ratio": "3:2", "style": ["cyberpunk"] },',
      '    "visibility": "private"',
      "  }'"
    ])
  );
  lines.push('');
  lines.push('请求体字段：');
  lines.push('');
  lines.push(
    ...table(
      ['字段', '必填', '说明'],
      [
        ['`kind`', '是', '第 3 节的 ' + KINDS.length + ' 个之一'],
        ['`title`', '是', '≤ 40 字，写「是什么」'],
        ['`summary`', '是', '四要素齐全，60~200 字'],
        ['`tags`', '否', '短词数组，3~6 个'],
        ['`meta`', '否', '第 6 节的 kind 专属字段'],
        [
          '`collectionId`',
          '否',
          '集合的**数字 id**（整数），来自 `GET /api/vault/v1/collections` 的 `tree[].id`；不填就是未归类'
        ],
        ['`visibility`', '否', '`private`（默认）/ `public`。不确定就留默认，发布时再说'],
        ['`status`', '否', '不用传，默认 `draft`，走 7.3 的发布接口']
      ]
    )
  );
  lines.push('');
  lines.push('成功返回一个 JSON，里面有 `publicId`；**立刻记下来**，后面所有文件上传都挂在它下面：');
  lines.push('');
  lines.push(...block('json', ['{ "publicId": "k3M9xT4bQ2nR", "kind": "image", "fileCount": 0 }']));
  lines.push('');
  lines.push('`publicId` 是服务端返回的**不透明字符串，恰好 12 位**（大小写字母、数字，可能含 `-` 与 `_`）。');
  lines.push('**不要自己构造、不要猜、不要从别处复制** —— 它每次都是新生成的；');
  lines.push('唯一的来源就是这一步 `POST ' + baseUrl + '/items` 的返回。');
  lines.push('本文所有 id 都只是占位示例，拿示例 id 去请求只会 404，而且 404 不代表接口坏了，');
  lines.push('只代表你用了没生成过的 id。');
  lines.push('');
  lines.push('### 7.2 第二阶段：`POST /items/{publicId}/files` 逐个传文件');
  lines.push('');
  lines.push('multipart 表单，两个字段：`role`（第 5 节的闭集）+ `file`（文件本身）。**一次一个文件**。');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items/k3M9xT4bQ2nR/files" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -F "role=original" \\',
      '  -F "file=@./cyber-night.png"'
    ])
  );
  lines.push('');
  lines.push(
    '同一个 role 再传一次是**追加**，不是覆盖：按上传顺序排列，第一张是主图，多张效果图就用同一个 role 连着传。'
  );
  lines.push('（同一张内容重复上传会被去重，返回原来的那张，不新增也不报错。）');
  lines.push('');
  lines.push('### 7.3 第三阶段（可选）：发布');
  lines.push('');
  lines.push('`draft` 状态的条目只有自己看得到。要让别的账号（或别的账号的 AI）也能读到，就发布：');
  lines.push('`public` 的语义是**跨用户可读** —— 任何**已登录**用户、以及持有个人 API Token 的 AI 都能读，');
  lines.push('但仍然必须带令牌，**未登录一律 401**，不存在匿名直链，也不会生成任何静态副本文件。');
  lines.push(
    '取文件永远走 `GET ' +
      baseUrl +
      '/items/{publicId}/files/{role}`（同 role 多张时末尾加 `?i=` 取第 N 张，不带则取主图）。要发布：'
  );
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items/k3M9xT4bQ2nR/publish" \\',
      '  -H "Authorization: Bearer <令牌>"'
    ])
  );
  lines.push('');
  lines.push('发布同时把 `status` 从 `draft` 置为 `ready` 并刷新 `updatedAt`（集合和标签都不变）。');
  lines.push('发布**不会**因为缺必填 role 失败（可以先发布、后补文件），返回里带 `missingRequiredRoles`');
  lines.push('提示还缺什么；`GET /items/{publicId}` 也回这个字段。补齐后直接再发一次即可，不用重建条目。');
  lines.push('');
  lines.push('### 7.4 其余写入接口');
  lines.push('');
  lines.push(
    ...table(
      ['动作', '请求'],
      [
        ['改元数据（`kind` 不可改）', '`PATCH ' + baseUrl + '/items/{publicId}`，body 同 7.1'],
        ['取某个 role 的第 N 张', '`GET ' + baseUrl + '/items/{publicId}/files/{role}?i=N-1`，不带 `?i=` 取主图'],
        ['追加某个 role 的又一张', '直接对同一 role 再传 ' + code('POST') + '，等于追加（第一张是主图）'],
        ['删某个文件', '`DELETE ' + baseUrl + '/items/{publicId}/files/{role}?i=N-1`（不带 `?i=` 删主图）'],
        ['删整个条目', '`DELETE ' + baseUrl + '/items/{publicId}`'],
        ['核对已传了什么', '`GET ' + baseUrl + '/items/{publicId}`，看返回的 `files` 列表']
      ]
    )
  );
  lines.push('');

  // ── 8 ────────────────────────────────────────────────────────
  lines.push('## 8. 短剧（`kind: "drama"`）怎么存');
  lines.push('');
  lines.push('**平台只存记录，不跑任务、不推进状态。** 生成过程在你这边的外部工具里完成，');
  lines.push('平台负责「存得住、搜得到、拿得走」。所以不要传进度、不要等回调、不要写任务 id 状态机。');
  lines.push('');
  lines.push('一部作品 = **一个 `drama` 条目**，各类素材用 role 分开：');
  lines.push('');
  lines.push(
    ...table(
      ['素材', 'role', '说明'],
      [
        ['剧本正文', '`script`', '与 `storyboard` 二选一即是必填；文本或 PDF'],
        ['分镜', '`storyboard`', '分镜图或分镜视频都放这里（同 role 可传多张，按上传顺序排列）'],
        [
          '角色设定 / 立绘 / 参考图',
          '`attachment`',
          '也可以把角色图单独建成 `image` 条目，在 `meta.characters[].ref` 里填它的 `publicId`'
        ],
        ['成片', '`video`', '每集一段时，建议每集单独建条目，再在 `meta.episodes` 里串起来'],
        ['配音 / 配乐', '`audio`', '—'],
        ['字幕', '`subtitle`', '文本或 srt'],
        ['封面', '`cover`', '列表卡片用']
      ]
    )
  );
  lines.push('');
  lines.push('`meta` 写清结构，别把分集信息藏进 summary：');
  lines.push('');
  lines.push(
    ...block('json', [
      '{',
      '  "episodes": [{ "no": 1, "title": "第一话 雨夜", "shots": 24, "durationMs": 95000 }],',
      '  "characters": [{ "name": "主角", "ref": "k3M9xT4bQ2nR" }],',
      '  "genParams": { "model": "...", "seed": 12345, "style": "anime" }',
      '}'
    ])
  );
  lines.push('');
  lines.push('粒度判断：如果每集都要被单独检索、单独复用（不同集不同画风），就**每集一个条目**，');
  lines.push('用 `tags` 打上同一个作品名；如果只是个整体交付物，就一个条目搞定。');
  lines.push('');

  // ── 9 ────────────────────────────────────────────────────────
  lines.push('## 9. 三视图与 3D 资源');
  lines.push('');
  lines.push(
    '六个视图各占一个 role，**互不替代**：' +
      ROLES.filter(role => role.startsWith('turnaround-'))
        .map(code)
        .join('、') +
      '。'
  );
  lines.push('三视图是六视图的子集：只拍了三个角度，就只传三个（通常 `front` / `left` / `back`），其余不要用假图凑。');
  lines.push('');
  lines.push('一个 3D 条目的典型组装：');
  lines.push('');
  lines.push(
    ...table(
      ['文件', 'role', '要点'],
      [
        ['主模型', '`model`', 'glb 优先；obj/fbx 也可；多文件资产打成一个 zip（zip 内带 glTF 魔数会被识别为模型）'],
        ['贴图', '`texture`', '同 role 可传多张（按上传顺序排列）；多文件贴图也可打成一个 zip'],
        ['六视图 / 三视图', '`turnaround-*`', '每个角度一个文件，纯色背景最佳'],
        ['效果图 / 渲染图', '`preview`', '与六视图区分开：这是「好看的那张」，六视图是「看结构的那张」'],
        ['列表封面', '`cover`', '可省，缺省时用 preview']
      ]
    )
  );
  lines.push('');
  lines.push('并在 `meta.turnaround` 里登记**哪些已提供**（布尔值，不要写成数组）：');
  lines.push('');
  lines.push(
    ...block('json', [
      '{ "turnaround": { "front": true, "back": true, "left": true, "right": false, "top": false, "bottom": false } }'
    ])
  );
  lines.push('');
  lines.push('只有一张侧面图时，用 `turnaround-left`（约定俗成的「侧面」），不要 left 和 right 各传一张一样的。');
  lines.push('');

  // ── 10 ───────────────────────────────────────────────────────
  lines.push('## 10. 常见错误对照表');
  lines.push('');
  lines.push('上传前把这张表扫一遍，能省掉大半天排错。');
  lines.push('');
  lines.push(...table(['❌ 错误做法', '为什么错', '✅ 正确做法'], COMMON_MISTAKES));
  lines.push('');
  lines.push('另外两条不好列进表里的：');
  lines.push('');
  lines.push(
    '- **别一个条目塞一堆素材**：一个条目 = 一份可独立使用的东西。混装之后 role 不够用 —— 同一个 role 虽然能传多张，但它们的语义会糊在一起，仍然该拆条目。'
  );
  lines.push('- **别分批建条目再合**：没有「合并条目」接口。拆分时想清楚再建，建错了就删掉重建。');
  lines.push('');

  // ── 11 ───────────────────────────────────────────────────────
  lines.push('## 11. 完整示例：一批素材从整理到入库');
  lines.push('');
  lines.push('假设手上这套素材是一个 SaaS 产品官网的定价页：`pricing.html`、`pricing-1440.png`、');
  lines.push('`palette.json`（配色）、`hero-4k.png`（首屏横幅图）。');
  lines.push('');
  lines.push('### 11.1 先读闭集');
  lines.push('');
  lines.push(...block('bash', ['curl -s "' + baseUrl + '/taxonomy" -H "Authorization: Bearer <令牌>"']));
  lines.push('');
  lines.push('### 11.2 拆成 3 个条目');
  lines.push('');
  lines.push(
    ...table(
      ['条目', 'kind', '文件 → role'],
      [
        ['定价页整页版式', '`layout`', '`pricing.html` → `source`；`pricing-1440.png` → `preview`'],
        ['产品配色方案', '`theme`', '`palette.json` → 内容写进 `meta.tokens`；色卡截图可选 `preview`'],
        ['首屏横幅图', '`image`', '`hero-4k.png` → `original`']
      ]
    )
  );
  lines.push('');
  lines.push('注意第二行：配色**不是**把 json 当 `data` 传，而是把色值落进 `meta.tokens`，文件本身可以不传。');
  lines.push('');
  lines.push('### 11.3 建 layout 条目');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -H "Content-Type: application/json" \\',
      "  -d '{",
      '    "kind": "layout",',
      '    "title": "SaaS 定价页：三档套餐 + 年付切换（Tailwind）",',
      '    "summary": "单页定价版式：顶部标题区 + 三列套餐卡（推荐档高亮描边）+ 年付/月付切换 + 底部 FAQ 折叠区，主色 #2563eb、卡片圆角 16px；适合 SaaS 官网 /pricing 页直接改文案上线；纯 HTML + Tailwind CDN，无构建步骤，768px 以下改单列。",',
      '    "tags": ["saas", "定价页", "官网", "深色"],',
      '    "meta": {',
      '      "tech": ["html", "tailwind"],',
      '      "vars": {',
      '        "productName": { "type": "string", "label": "产品名", "default": "Acme", "maxLength": 40 },',
      '        "accent": { "type": "color", "label": "主色", "default": "#2563eb" },',
      '        "plans": { "type": "array", "label": "套餐", "item": "object",',
      '                   "fields": { "name": "string", "price": "number", "features": "array" } }',
      '      }',
      '    },',
      '    "visibility": "private"',
      "  }'"
    ])
  );
  lines.push('');
  lines.push('返回：' + code('{ "publicId": "Zq7pLm2Vw8Yd", "kind": "layout", "fileCount": 0 }'));
  lines.push('');
  lines.push('### 11.4 给这个条目传两个文件（两个必需 role 各一个）');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items/Zq7pLm2Vw8Yd/files" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -F "role=source" -F "file=@./pricing.html"',
      '',
      'curl -s -X POST "' + baseUrl + '/items/Zq7pLm2Vw8Yd/files" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -F "role=preview" -F "file=@./pricing-1440.png"'
    ])
  );
  lines.push('');
  lines.push('### 11.5 建 theme 条目（只有色值，没有必需截图之外的文件）');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -H "Content-Type: application/json" \\',
      "  -d '{",
      '    "kind": "theme",',
      '    "title": "深色靛蓝方案：定价页同款配色",',
      '    "summary": "深色主题色板：底 #0b0f19、前景 #e5e7eb、主色 #2563eb、强调青 #22d3ee，中等对比度；适合后台与产品官网；不含渐变，正文对比度满足 4.5:1。",',
      '    "tags": ["深色", "靛蓝", "色板"],',
      '    "meta": { "mode": "dark", "tokens": { "bg": "#0b0f19", "fg": "#e5e7eb", "accent": "#2563eb", "border": "#1f2937", "radius": "16px" } }',
      "  }'"
    ])
  );
  lines.push('');
  lines.push('这个条目**先别发布**：`theme` 的必填 role 是 `preview`，没有色卡截图就先留在 `draft`；');
  lines.push('补一张色板截图当 `preview` 再发布，不要去传一张不相关的图凑数。');
  lines.push('');
  lines.push('### 11.6 建 image 条目并传原图');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -H "Content-Type: application/json" \\',
      '  -d \'{"kind":"image","title":"首屏横幅：抽象渐变光带 3840×1280",',
      '        "summary":"横向渐变色带抽象背景，左深右亮，主色靛蓝过渡到青绿；适合官网首屏横幅文字底图；无人像、无文字，3840×1280，可安全裁成 16:9 使用。",',
      '        "tags":["渐变","横幅","背景"],',
      '        "meta":{"width":3840,"height":1280,"ratio":"3:1"}}\'',
      '',
      'curl -s -X POST "' + baseUrl + '/items/aB4cD6eF9gHj/files" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -F "role=original" -F "file=@./hero-4k.png"'
    ])
  );
  lines.push('');
  lines.push(
    '第一条返回 ' +
      code('{ "publicId": "aB4cD6eF9gHj", "kind": "image", "fileCount": 0 }') +
      '，第二条就挂在这个 id 下。'
  );
  lines.push('');
  lines.push('### 11.7 发布 + 收尾自检');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items/Zq7pLm2Vw8Yd/publish" \\',
      '  -H "Authorization: Bearer <令牌>"'
    ])
  );
  lines.push('');
  lines.push('每个条目入库后按这张表自检：');
  lines.push('');
  lines.push(
    ...table(
      ['检查项', '怎么查'],
      [
        ['必填 role 齐了', '`GET ' + baseUrl + '/items/Zq7pLm2Vw8Yd`，看 `files` 里是否覆盖 5.2 节的必需项'],
        [
          '同一个 role 的多张按顺序排列',
          '同上，`files` 里同 role 的项按上传顺序出现（看 `index`），`index` 为 0 的就是主图'
        ],
        ['文件类型没被拒', '上传返回 200 且带 `mime`、`size`；被拒会返回 `MIME_NOT_ALLOWED`'],
        ['summary 有信息量', '遮住标题只看 summary，能否画出这个东西的轮廓？不能就重写'],
        ['tags 是短词', '每个标签不超过 6 字，且不是句子'],
        ['下游能找到它', '`GET ' + baseUrl + '/search?q=<关键词>` 能搜出来']
      ]
    )
  );
  lines.push('');
  lines.push('全部通过，这批素材就算入库完毕。');
  lines.push('');

  return lines.join('\n');
}

export { buildIngestGuide };

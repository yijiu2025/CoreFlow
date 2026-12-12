/**
 * 藏宝阁（vault）入库规范生成器
 *
 * 职责：为章节渲染器提供共享工具函数与闭集常量（从 ingest-guide.js 拆出）。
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
import { ROLES, REQUIRED_ROLE_GROUPS } from '../utils/kind.js';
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

export {
  FENCE,
  BT,
  code,
  cell,
  table,
  block,
  mimeLabel,
  mimeCell,
  requiredCell,
  ROLE_NOTE,
  KIND_DECISION,
  COMMON_MISTAKES,
  RECOMMENDED_EXTRA,
  recommendedExtra
};

/**
 * kind / role 闭集（前端侧唯一来源）
 *
 * 权威定义在后端 `src/app/vault/utils/kind.js`（架构 §3）：这里只补**展示所需**的
 * 中文名、分组、必需 role 与「按扩展名猜 role」的映射。两边的 id 必须逐字一致，
 * 改后端闭集 = 前端同步发版（架构 §3.1 明写「新增 kind 必须发版」）。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */

import type { VaultSlotUi, VaultTemplate } from '@/api/types';
export const KINDS = [
  'layout',
  'component',
  'theme',
  'image',
  'model3d',
  'drama',
  'prompt',
  'spec',
  'dataset'
] as const;

export type VaultKind = (typeof KINDS)[number];

/** 交给其他 AI 生成的一项内容（上传页按品类动态列出） */
export interface AiAssetSpec {
  /** 给用户看的中文标签 */
  label: string;
  /** 上传用的 role；'meta' = 写进「专属字段」JSON，不是文件 */
  role: string;
  /** 一句话说明（格式 / 怎么传） */
  hint: string;
}

/** 一个品类的人工说明（表单里给挑选者一句话提示） */
export interface KindMeta {
  id: VaultKind;
  name: string;
  /** 一句话：这是什么 */
  hint: string;
  /** 必需 role（任一满足即可时为数组内再分组，见 requiredAny） */
  required: string[];
  /** true = required 里任一存在即可；false = 全部必需 */
  requiredAny: boolean;
  /** 专属字段提示（只做展示，真值存在 meta JSON 里） */
  metaHint: string;
  /**
   * 给其他 AI 的生成提示词：告诉它这个品类要产出什么、分别用什么 role 上传、
   * meta 里写哪些字段。上传页按当前品类展示并可一键复制。
   */
  aiPrompt: string;
  /** 这个品类要 AI 生成的文件 / 字段清单（role='meta' 表示写进专属字段） */
  aiAssets: readonly AiAssetSpec[];
  /** 可一键填入「专属字段」的 meta 模板（合法 JSON，AI 生成后可直接覆盖） */
  metaTemplate: string;
}

export const KIND_META: Record<VaultKind, KindMeta> = {
  layout: {
    id: 'layout',
    name: '版式',
    hint: '落地页 / 后台页 / 详情页的完整版式；一套版式 = 一棵放置树',
    required: ['preview', 'source'],
    requiredAny: false,
    metaHint: 'tech[]、canvas、place（轨道树）、rel（相对关系）、assert（验收比例）',
    aiPrompt: `生成一套能被「版式」模板完整渲染的整页版式，输出 3 样东西，不要说明文字。

【交付物】
① 自包含 HTML 页面：单个 .html，CSS 写进 <style>、JS 写进 <script>，全部内联。禁 CDN / 框架 / import / 外链图片（用 CSS 渐变或 data URI）。按 1400×900 视口设计，html/body 宽高 100%、margin 0、overflow hidden，不滚动。以 role=source 上传。
② 整页效果图：1400×900 PNG，以 role=preview 上传（同 role 可多张，第一张为主图，封面流按上传顺序排）。
③ meta JSON：粘贴到「专属字段」，字段名必须与下面逐字一致，写错页面就不渲染。

【meta 字段契约】
- tech: string[]，技术栈或呈现方式
- canvas: { "ratio": "宽:高"(如 1400:900), "scaleMethod": "...", "breakpoint": "820px", "themes": string[] }
  · ratio 必须写成 宽:高（冒号），页面据此算 aspect-ratio 锁舞台比例；写 1400×900 这类会被判为无效、退化成 16:10
- grid: { "columns": "72fr 5fr 23fr", "rows": "auto 4fr 2.8fr", "note": "..." }
- place: 一棵轨道树，根节点形状 { "id", "label", "size", "dir", "gap", "align", "justify", "role", "tracks" }
  · id 用英文短名（topbar / main / rightCol），拼起来是名字路径 mid/right
  · size 只写 fr / % / px / auto；% 的分母是父轨道可用空间
  · dir 取 row / column；align / justify 取 start | center | end | stretch | between | around
  · 纯间隙轨道写 role:"gap" 且不挂内容，间距只写在 gap 上，不要再用 margin 另凑
- ratios: [{ "element", "w", "h", "ref", "note" }]，w / h 以父轨道为分母（如 72% / 100%）
- rel: [{ "type", "a", "b", "axis", "edge", "value", "by", "note" }]，type 取 equal | align | ratio | pin | overhang，描述流表达不了的关系
- collapse: [{ "at", "track", "change", "note" }]，change 取 stack | drawer | hide | wrap
- assert: [{ "id", "label", "box" }]，box 是 [x, y, w, h]，0–1 归一化，相对舞台左上角；id 必须与 place 的名字路径逐字一致
- useCase: 一句话说清什么场景该用、什么场景不该用
- specbar: [{ "label", "value" }]，4 张指标卡（比例 / 断点 / 列行 / 配色）；不写时从 canvas / grid 自动派生
- prompt: 可选，手改的复刻提示词；不写时由结构化字段自动生成

【硬约束】
- assert 的 id 必须在 place 里存在；ratios 的 element 尽量与 place 的 id 同名才会一起高亮
- ratios 的分母是父轨道，assert 的分母是舞台，同一块两处百分比不相等 —— 不要为「对齐」把其中一组改成另一组的数
- 全部文件用 POST /api/vault/v1/items/{publicId}/files?role=<role> 上传，字段名 file，同 role 可多传
- 卡片封面 role=cover 单独上传（正方形 ≥512×512），不要用 preview 顶替`,
    aiAssets: [
      { label: '整页效果图', role: 'preview', hint: '1400×900 一张看全，库页封面读它' },
      { label: '页面源码 HTML', role: 'source', hint: '自包含、CSS/JS 全内联、不引外部库；详情页可 iframe 直接跑' },
      { label: '卡片封面', role: 'cover', hint: '正方形 ≥512×512，库页入口卡片用它' },
      { label: '放置树 meta', role: 'meta', hint: 'tech / canvas / grid / place / ratios / rel / collapse / assert / specbar，写进下方「专属字段」' }
    ],
    metaTemplate: '{"tech":[],"canvas":{"ratio":"1400:900"},"grid":{},"place":[],"ratios":[],"rel":[],"collapse":[],"assert":[],"useCase":""}'
  },
  component: {
    id: 'component',
    name: '组件片段',
    hint: '卡片、表格、导航、动效块',
    required: ['preview', 'source'],
    requiredAny: false,
    metaHint: 'tech[]、vars、animatedCover、replicatePrompt、params（3D 参数）',
    aiPrompt: `生成可上传藏宝阁的「3D 封面流组件」，严格按下面 4 项交付，不要附带说明文字。

【1/4 组件源码 HTML · role=source】
- 单个 .html 文件，UTF-8 无 BOM，文件名英文小写短横线（如 cover-flow.html）。**直接把这个 .html 文件当文件上传**，不要打包、不要贴代码到正文。
- 完全自包含：CSS 写进 <style>、JS 写进 <script>，全部内联。禁止任何外部依赖 —— 不引 CDN（Tailwind / jQuery / 字体 / 图标库都不行）、不写 import / require、不用框架、图片用 CSS 渐变或 data URI，不要外链图片。
- 按 1400×900 视口设计：html/body 宽高 100%、margin 0、overflow hidden，页面放得下、不滚动。
- 3D 硬指标（照抄，别改数值）：
  · 舞台 perspective: 1200px；轨道 transform-style: preserve-3d
  · 卡片 clamp(210px, 28vw, 290px) 正方形，border-radius 18px
  · 激活卡 translateX(0) translateZ(150px) rotateY(0) scale(1.04)
  · 两侧卡 translateX(offset*115px + sign*65px) translateZ(-abs(offset)*35px) rotateY(-sign*52deg) scale(0.92)
  · 过渡 transform 0.55s cubic-bezier(0.22, 1, 0.36, 1)
  · 底部倒影 -webkit-box-reflect below 14px（渐变遮罩）
- 至少 5 张卡（库页循环预览固定取前 5 张），建议 5–9 张，每张视觉必须可区分。
- 数据数组每项含 title / subtitle / tag / gradient / pattern；pattern 取 circles|waves|grid|rings|prism，用内联 SVG 画。
- 自动循环播放（核心，必须有）：页面加载后每 2 秒自动切下一张，最后一张无缝回到第一张，无限循环；用户点非激活卡、左右按钮、键盘 ←→、滚轮、触摸横滑任一操作立即暂停自动播放，停手 3 秒后自动恢复。手动与自动必须共用同一套 transform 过渡，不能出现两套动画或跳帧。
- 交互齐全：点非激活卡居中、左右按钮、键盘 ←→、滚轮（220ms 防抖锁）、触摸横滑（>35px）、resize 重排。

【2/4 效果图 · role=preview】
- 一张 1400×900 PNG：中间激活卡 + 左右各一张的静态瞬间。库页卡片封面读它。

【3/4 封面帧 · role=cover（动效类必交）】
- 一张正方形 PNG，≥512×512，卡片特写。库页 5 卡循环预览拿它当封面帧。

【4/4 专属字段 meta JSON · 填进「专属字段」】
{
  "tech": ["CSS 3D Transform"],
  "vars": {},
  "animatedCover": true,
  "replicatePrompt": "让另一个 AI 复刻同款的完整提示词",
  "params": {
    "perspective": 1200, "rotateY": 52, "spacing": 115,
    "centerOffset": 65, "zDepth": 150,
    "cardSize": "clamp(210px, 28vw, 290px)",
    "transition": "0.55s cubic-bezier(0.22, 1, 0.36, 1)"
  }
}
- animatedCover 必须 true：库页才会把缩略图渲染成 5 卡循环预览，不用 GIF。
- params 的数值必须和 HTML 里的实际样式一致，否则预览与详情对不上。

【怎么上传到藏宝阁（照做即可，不用再改格式）】
1. 新建内容 → 品类选「组件片段」→ 路径选 前端开发 › 组件 › 动效 › 卡片滑动（或自建目录）。
2. 点文件类型快选「代码」→ 选上面生成的 .html 文件；role 自动填 source，不用手改。
3. 点「图片」快选 → 选 1400×900 效果图（role=preview）；点「封面」快选 → 选正方形封面帧（role=cover）。
4. 点「填入 meta 模板」，把上面第 4 项的 JSON 整段粘进「专属字段」（已有内容先清空）。
5. 点「开始上传」。详情页会 iframe 直接跑这份 HTML；库页会自动做 5 卡循环预览。`,
    aiAssets: [
      { label: '组件源码 HTML', role: 'source', hint: '单个 .html 直接传；CSS/JS 全内联，1400×900 视口，禁 CDN/框架/外链图；详情页 iframe 跑它' },
      { label: '组件效果图', role: 'preview', hint: '1400×900 PNG，中间激活卡+左右各一张；库页卡片封面读它' },
      { label: '封面帧（仅动效类）', role: 'cover', hint: '正方形 PNG ≥512×512，卡片特写；库页 5 卡循环预览的封面帧' },
      { label: '组件 meta', role: 'meta', hint: 'animatedCover:true + replicatePrompt + params{perspective,rotateY,spacing,centerOffset,zDepth,cardSize,transition}，写进下方「专属字段」' }
    ],
    metaTemplate: '{"tech":["CSS 3D Transform"],"vars":{},"animatedCover":true,"replicatePrompt":"","autoPlay":{"enabled":true,"interval":2000,"resumeDelay":3000},"params":{"perspective":1200,"rotateY":52,"spacing":115,"centerOffset":65,"zDepth":150,"cardSize":"clamp(210px, 28vw, 290px)","transition":"0.55s cubic-bezier(0.22, 1, 0.36, 1)"}}'
  },
  theme: {
    id: 'theme',
    name: '配色皮肤',
    hint: '色板、暗色方案、渐变集',
    required: ['preview'],
    requiredAny: false,
    metaHint: 'tokens（CSS 变量表）',
    aiPrompt: `生成一套「配色皮肤」，输出两样东西，不要说明文字：
① 一张色板效果图（role=preview），白底与深底各一张优先；
② 一段可直接粘贴到「专属字段」的 meta JSON，形如：
{"tokens":{"--mauth-primary":"#6366f1","--mauth-primary-2":"#8b5cf6","--mauth-surface":"#ffffff"}}
tokens 必须是 CSS 变量名到色值的平铺对象，white/black 两份同名变量都要给。`,
    aiAssets: [
      { label: '色板效果图', role: 'preview', hint: '白底、深底各一张优先；库页封面读它' },
      { label: 'tokens meta', role: 'meta', hint: 'CSS 变量名→色值的平铺对象，white/black 两份同名变量都要给' }
    ],
    metaTemplate: '{"tokens":{"--mauth-primary":"#6366f1","--mauth-primary-2":"#8b5cf6","--mauth-surface":"#ffffff"}}'
  },
  image: {
    id: 'image',
    name: '图片素材',
    hint: '生成图、参考图、纹理、背景',
    required: ['original'],
    requiredAny: false,
    metaHint: 'width、height、style[]',
    aiPrompt: `生成一张「图片素材」，输出两样东西，不要说明文字：
① 原图（role=original），png/jpg/webp 均可；
② 一段可直接粘贴到「专属字段」的 meta JSON，形如：
{"width":1400,"height":900,"style":["玻璃拟态","靛紫主色"]}
width/height 写实际像素，不要写 auto。`,
    aiAssets: [
      { label: '原图', role: 'original', hint: 'png / jpg / webp / gif；详情页大图读它' },
      { label: '图片 meta', role: 'meta', hint: 'width / height 写实际像素，style[] 写风格标签' }
    ],
    metaTemplate: '{"width":1400,"height":900,"style":[]}'
  },
  model3d: {
    id: 'model3d',
    name: '3D 资源',
    hint: 'glb/obj/fbx + 贴图 + 六视图',
    required: ['model'],
    requiredAny: false,
    metaHint: 'turnaround{}、polygons',
    aiPrompt: `生成一份「3D 资源」，输出这些东西，不要说明文字：
① 主模型 glb（role=model），贴图（role=texture）；
② 六视图各一张：turnaround-front / back / left / right / top / bottom；
③ 一段可直接粘贴到「专属字段」的 meta JSON，形如：
{"turnaround":{"front":"正视图","back":"后视图"},"polygons":12800}
polygons 写实际面数。`,
    aiAssets: [
      { label: '主模型', role: 'model', hint: 'glb 优先，详情/预览直接加载' },
      { label: '贴图', role: 'texture', hint: '颜色 / 法线 / 粗糙度贴图' },
      { label: '六视图', role: 'turnaround-front', hint: 'front/back/left/right/top/bottom 各一张，role 用对应值' },
      { label: '模型 meta', role: 'meta', hint: 'turnaround{} / polygons 写实际面数' }
    ],
    metaTemplate: '{"turnaround":{},"polygons":0}'
  },
  drama: {
    id: 'drama',
    name: '短剧任务',
    hint: '剧本、分镜、角色设定、生成参数',
    required: ['script', 'storyboard'],
    requiredAny: true,
    metaHint: 'episodes[]、characters[]、genParams',
    aiPrompt: `生成一份「短剧任务」，输出这些东西，不要说明文字：
① 剧本（role=script）或分镜图（role=storyboard），二选一即可；
② 一段可直接粘贴到「专属字段」的 meta JSON，形如：
{"episodes":[{"no":1,"title":"开端"}],"characters":[{"name":"主角","desc":"..."}],"genParams":{"model":"H3","ratio":"16:9"}}`,
    aiAssets: [
      { label: '剧本', role: 'script', hint: '与分镜二选一即可' },
      { label: '分镜图', role: 'storyboard', hint: '与剧本二选一即可' },
      { label: '短剧 meta', role: 'meta', hint: 'episodes[] / characters[] / genParams' }
    ],
    metaTemplate: '{"episodes":[],"characters":[],"genParams":{"model":"H3","ratio":"16:9"}}'
  },
  prompt: {
    id: 'prompt',
    name: '提示词模板',
    hint: '可复用的 prompt + 变量位（纯文本）',
    required: [],
    requiredAny: true,
    metaHint: 'vars、model',
    aiPrompt: `生成一个「提示词模板」，无必需文件，输出两样东西，不要说明文字：
① 提示词正文写进「一句话介绍」（或 doc 文件）；
② 一段可直接粘贴到「专属字段」的 meta JSON，形如：
{"vars":{"title":{"type":"string","label":"主标题"}},"model":"H3"}
vars 必须写清每个变量的类型与用途，调用方据此填值。`,
    aiAssets: [
      { label: '提示词正文', role: 'doc', hint: '直接填上面的「一句话介绍」也可以，无必需文件' },
      { label: '变量 meta', role: 'meta', hint: 'vars 写清每个变量类型与用途，model 写目标模型' }
    ],
    metaTemplate: '{"vars":{},"model":"H3"}'
  },
  spec: {
    id: 'spec',
    name: '规范文档',
    hint: '设计规范、代码规范、风格指南',
    required: ['doc'],
    requiredAny: false,
    metaHint: 'appliesTo[]',
    aiPrompt: `生成一份「规范文档」，输出两样东西，不要说明文字：
① 规范正文 md（role=doc）；
② 一段可直接粘贴到「专属字段」的 meta JSON，形如：
{"appliesTo":["vault","scaffold"]}
appliesTo 写这套规范适用的应用或模块 id。`,
    aiAssets: [
      { label: '规范正文', role: 'doc', hint: 'md 文档' },
      { label: '适用 meta', role: 'meta', hint: 'appliesTo[] 写适用的应用或模块 id' }
    ],
    metaTemplate: '{"appliesTo":[]}'
  },
  dataset: {
    id: 'dataset',
    name: '数据集',
    hint: '语料、标注、结构化样本',
    required: ['data'],
    requiredAny: false,
    metaHint: 'rows、schema',
    aiPrompt: `生成一份「数据集」，输出两样东西，不要说明文字：
① 结构化数据 json/csv（role=data）；
② 一段可直接粘贴到「专属字段」的 meta JSON，形如：
{"rows":120,"schema":{"id":"integer","text":"string","label":"string"}}
rows 写实际行数，schema 写字段名到类型的映射。`,
    aiAssets: [
      { label: '结构化数据', role: 'data', hint: 'json / csv' },
      { label: '结构 meta', role: 'meta', hint: 'rows 写实际行数，schema 写字段名→类型' }
    ],
    metaTemplate: '{"rows":0,"schema":{}}'
  }
};

/** 文件类型快选：友好类型 → 闭集 role（上传页「选代码 / 图片 / GIF…」） */
export const FILE_TYPES: ReadonlyArray<{ label: string; role: string; accept: string; hint: string }> = [
  { label: '封面', role: 'cover', accept: 'image/*,.html,.htm', hint: '入口卡片封面：图片/GIF 直接显示，HTML 跑动效封面；详情页展示图是另一块' },
  { label: '代码', role: 'source', accept: '.html,.htm,.vue,.js,.ts,.css,.jsx,.tsx,.zip', hint: '单个 .html 直接传，不用打包；详情页 iframe 跑它' },
  { label: '图片', role: 'preview', accept: 'image/*', hint: '效果图 / 截图 / 参考图' },
  { label: 'GIF', role: 'cover', accept: 'image/gif', hint: '动效封面，库页会循环播放' },
  { label: '模型', role: 'model', accept: '.glb,.gltf,.obj,.fbx,.stl', hint: '3D 主模型' },
  { label: '文档', role: 'doc', accept: '.md,.pdf,.doc,.docx,.txt', hint: '规范 / 说明正文' },
  { label: '数据', role: 'data', accept: '.json,.csv,.tsv,.yaml,.yml', hint: '结构化样本 / 语料' }
];

/** role 分组（详情页按此分组列文件，上传页按此挑 role） */
export const ROLE_GROUPS = [
  { id: 'visual', name: '视觉' },
  { id: 'code', name: '代码' },
  { id: 'model3d', name: '3D' },
  { id: 'drama', name: '短剧' },
  { id: 'doc', name: '文档' },
  { id: 'other', name: '其他' }
] as const;

export type RoleGroupId = (typeof ROLE_GROUPS)[number]['id'];

/** 积木展示控件：决定新建/编辑页用哪种上传控件与预览提示 */
export type RoleUi = 'image' | 'code' | 'video' | 'audio' | 'model3d' | 'document' | 'any' | 'markdown' | 'spec';

/**
 * 一块「积木」：role 是积木的名字，选中它就同时确定了文件格式与展示控件。
 * [!] accept 与后端 `utils/mime.js` 的 ROLE_MIME 同口径，改这里必须同步后端白名单。
 */
export interface RoleBlock {
  name: string;
  group: RoleGroupId;
  /** 文件选择 accept */
  accept: string;
  /** 展示 / 上传控件 */
  ui: RoleUi;
  /** 选积木时显示的说明 */
  hint: string;
}

/** Markdown 原文积木：不传文件，直接写文本（slot.type='markdown' 时用） */
export const MARKDOWN_BLOCK: RoleBlock = {
  name: 'Markdown 原文',
  group: 'doc',
  accept: '',
  ui: 'markdown',
  hint: '直接写 Markdown 文本，详情页按槽位顺序渲染'
};

/** role 积木表（22 个预设，`turnaround-*` 各算一块） */
export const ROLE_META: Record<string, RoleBlock> = {
  cover: { name: '封面', group: 'visual', accept: 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.html,.htm', ui: 'image', hint: '入口卡片封面：图片 / GIF / 自包含 HTML' },
  preview: { name: '效果图', group: 'visual', accept: 'image/png,image/jpeg,image/webp,image/gif', ui: 'image', hint: '详情页图集 / 封面流，同 role 可多传' },
  thumb: { name: '缩略图', group: 'visual', accept: 'image/png,image/jpeg,image/webp,image/gif', ui: 'image', hint: '小尺寸预览图' },
  source: { name: '源码', group: 'code', accept: '.html,.htm,.css,.js,.ts,.vue,.jsx,.tsx,.json,.zip', ui: 'code', hint: '可运行源码：详情页 iframe 跑或代码高亮' },
  bundle: { name: '构建产物', group: 'code', accept: '.zip,.json', ui: 'code', hint: '打包好的分发文件' },
  model: { name: '主模型', group: 'model3d', accept: '.glb,.gltf,.obj,.fbx,.zip', ui: 'model3d', hint: '3D 主模型，glb 优先' },
  texture: { name: '贴图', group: 'model3d', accept: 'image/png,image/jpeg,image/webp,image/gif', ui: 'image', hint: '模型贴图' },
  'turnaround-front': { name: '正视图', group: 'model3d', accept: 'image/png,image/jpeg,image/webp,image/gif', ui: 'image', hint: '六视图之一：正面' },
  'turnaround-back': { name: '后视图', group: 'model3d', accept: 'image/png,image/jpeg,image/webp,image/gif', ui: 'image', hint: '六视图之一：背面' },
  'turnaround-left': { name: '左视图', group: 'model3d', accept: 'image/png,image/jpeg,image/webp,image/gif', ui: 'image', hint: '六视图之一：左侧' },
  'turnaround-right': { name: '右视图', group: 'model3d', accept: 'image/png,image/jpeg,image/webp,image/gif', ui: 'image', hint: '六视图之一：右侧' },
  'turnaround-top': { name: '顶视图', group: 'model3d', accept: 'image/png,image/jpeg,image/webp,image/gif', ui: 'image', hint: '六视图之一：顶部' },
  'turnaround-bottom': { name: '底视图', group: 'model3d', accept: 'image/png,image/jpeg,image/webp,image/gif', ui: 'image', hint: '六视图之一：底部' },
  script: { name: '剧本', group: 'drama', accept: '.txt,.md,.pdf', ui: 'document', hint: '短剧剧本正文' },
  storyboard: { name: '分镜图', group: 'drama', accept: 'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm', ui: 'image', hint: '分镜画面或短片段' },
  video: { name: '成片', group: 'drama', accept: 'video/mp4,video/webm', ui: 'video', hint: 'mp4 / webm，单文件 ≤100MB' },
  audio: { name: '音轨', group: 'drama', accept: 'audio/mpeg,audio/wav,audio/*', ui: 'audio', hint: '配音 / 音乐' },
  subtitle: { name: '字幕', group: 'drama', accept: '.srt,.vtt,.txt', ui: 'document', hint: '字幕文件' },
  doc: { name: '规范正文', group: 'doc', accept: '.md,.pdf,.txt', ui: 'document', hint: '规范 / 说明文档' },
  data: { name: '结构化数据', group: 'doc', accept: '.json,.csv,.tsv,.zip', ui: 'document', hint: '语料 / 标注 / 数据集' },
  original: { name: '原始文件', group: 'other', accept: '*', ui: 'any', hint: '未加工的原始素材（PSD / RAW 等）' },
  attachment: { name: '附件', group: 'other', accept: '*', ui: 'any', hint: '放不进其他格子的任意文件' }
};

/** 自定义 role 兜底积木：按图片处理（「三视图」这类自定义归属标签） */
const CUSTOM_BLOCK: RoleBlock = {
  name: '自定义图片',
  group: 'visual',
  accept: 'image/png,image/jpeg,image/webp,image/gif',
  ui: 'image',
  hint: '自定义归属标签（如三视图），按图片上传与展示'
};

/** 取积木定义：预设按表，未知 role 走自定义图片积木 */
export function roleBlock(role: string): RoleBlock {
  return ROLE_META[role] ?? { ...CUSTOM_BLOCK, name: role || '自定义' };
}

/** 全部 role id（顺序即 `ROLE_META` 声明顺序） */
export const ROLES = Object.keys(ROLE_META);

/** 可下载 / 可预览的图片型 role（详情页大图优先级） */
export const PREVIEW_ROLES = ['preview', 'cover', 'thumb'] as const;

/** 判断任意字符串是不是合法 kind */
export function isVaultKind(value: unknown): value is VaultKind {
  return typeof value === 'string' && (KINDS as readonly string[]).includes(value);
}

/**
 * 上传图片的「属于啥」：预设 22 类 role 之外，也接受自定义标签（如「三视图」）。
 * role 会进 URL 与磁盘文件名，故只收中英文/数字/下划线/短横线，≤32 字，与后端同口径。
 */
export function isAcceptableRole(value: unknown): value is string {
  return typeof value === 'string' && /^[\u4e00-\u9fa5A-Za-z0-9_-]{1,32}$/.test(value);
}

/** role 的中文名（未知 role 原样返回，便于后端新增时前端不空白） */
export function roleLabel(role: string): string {
  return ROLE_META[role]?.name || role;
}

/**
 * 按扩展名猜 role（上传页的默认值，用户可改）
 *
 * 只做「明显归位」，拿不准一律 `attachment`：猜错比不猜更糟 —— 一个 role 至多一个
 * 文件（架构 §2.2 唯一索引），错标会顶掉同 role 的正确文件。
 *
 * @param filename 原始文件名
 * @param kind 目标品类（决定图片落 `original` 还是 `preview`）
 * @returns 猜测的 role
 */
export function guessRole(filename: string, kind: string): string {
  const ext = filename.includes('.') ? filename.slice(filename.lastIndexOf('.') + 1).toLowerCase() : '';
  if (kind === 'image' && ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'bmp'].includes(ext)) {
    return 'original';
  }
  if (['glb', 'gltf', 'obj', 'fbx', 'stl', 'blend'].includes(ext)) return 'model';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif'].includes(ext)) return 'preview';
  if (['mp4', 'webm', 'mov', 'mkv'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) return 'audio';
  if (['srt', 'vtt', 'ass'].includes(ext)) return 'subtitle';
  if (['md', 'pdf', 'doc', 'docx', 'txt', 'rtf'].includes(ext)) return 'doc';
  if (['json', 'csv', 'tsv', 'yaml', 'yml', 'xml'].includes(ext)) return 'data';
  if (['vue', 'html', 'htm', 'js', 'ts', 'jsx', 'tsx', 'css', 'scss', 'zip'].includes(ext)) return 'source';
  return 'attachment';
}

/**
 * 框架模板：上传页「上传类型」的唯一来源
 *
 * [!] 用户诉求：前端以框架为主，内容是填充。不同框架要填的内容不同，当前只有
 *    「版式」「组件」两套，以后慢慢加。所以把每套框架固定要哪些内容槽位写成
 *    配置 —— 加一套框架 = 加一项配置，不改版式结构、不改容器状态机。
 *
 * 槽位 role 与后端闭集一致；`meta` 是特殊槽位（写进「专属字段」JSON，不是文件）。
 * `accept` 用原生 input 的写法；`required` 决定是否卡住「开始上传」。
 *
 * [!] 封面槽位（`cover`）既收图片/GIF，也收自包含 HTML：
 *    前者库页卡片直接 `<img>`，后者靠 `meta.coverIsHtml` 用 iframe inline 跑动效封面。
 *    HTML 作为 `source` 上传 + `meta.animatedCover` 走的是**详情页展示图**，是另一块，
 *    换入口卡片封面时绝不碰它（用户明确纠正过）。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
export interface FrameworkSlot {
  /** 模板内唯一标识 */
  key: string;
  /** 显示名 */
  label: string;
  /** 上传 role；'meta' = 专属字段 */
  role: string;
  /** 原生 input 的 accept；meta 槽位为空串 */
  accept: string;
  /** 积木展示控件 */
  ui?: VaultSlotUi;
  /** 是否必填 */
  required: boolean;
  /** 一句话说明（格式 / 怎么传） */
  hint: string;
}

/** 一个框架模板（id 即落库的 kind） */
export interface FrameworkTemplate {
  id: VaultKind;
  name: string;
  hint: string;
  slots: readonly FrameworkSlot[];
}

/** 当前只做两套框架，新增类型只加这里的配置 */
export const FRAMEWORK_TEMPLATES: readonly FrameworkTemplate[] = [
  {
    id: 'layout',
    name: '版式',
    hint: '落地页 / 后台页 / 详情页的完整排版，一套版式 = 一棵放置树',
    slots: [
      {
        key: 'preview',
        label: '整页效果图',
        role: 'preview',
        ui: "image",
        accept: 'image/png,image/jpeg,image/webp',
        required: true,
        hint: '1400×900 一张看全；库页卡片封面读它'
      },
      {
        key: 'source',
        label: '页面源码 HTML',
        role: 'source',
        ui: "code",
        accept: '.html,.htm',
        required: true,
        hint: '自包含单文件，CSS 内联、不引外部库；详情页 iframe 直接跑'
      },
      {
        key: 'meta',
        label: '放置树 meta',
        role: 'meta',
        ui: "document",
        accept: '',
        required: false,
        hint: 'tech / canvas / place / rel / assert，填进下方「专属字段」'
      }
    ]
  },
  {
    id: 'component',
    name: '组件',
    hint: '卡片 / 表格 / 导航 / 动效块，可独立复用的代码片段',
    slots: [
      {
        key: 'source',
        label: '组件源码 HTML',
        role: 'source',
        ui: "code",
        accept: '.html,.htm',
        required: true,
        hint: '自包含单文件，CSS/JS 全内联，1400×900 视口，禁 CDN / 框架 / 外链图'
      },
      {
        key: 'preview',
        label: '组件效果图',
        role: 'preview',
        ui: "image",
        accept: 'image/png,image/jpeg,image/webp',
        required: true,
        hint: '1400×900 PNG，中间激活卡 + 左右各一张；库页卡片封面读 cover，不是这里'
      },
      {
        key: 'cover',
        label: '封面帧（动效类）',
        role: 'cover',
        ui: "image",
        accept: 'image/png,image/jpeg,image/webp,image/gif,.html,.htm',
        required: false,
        hint: '正方形 PNG/GIF ≥512×512；或自包含 HTML（库页卡片 iframe 跑动效封面）'
      },
      {
        key: 'meta',
        label: '组件 meta',
        role: 'meta',
        ui: "document",
        accept: '',
        required: false,
        hint: 'animatedCover / replicatePrompt / params，填进下方「专属字段」'
      }
    ]
  }
];

/** 按 id 取框架模板（找不到回退第一个，避免渲染空白） */
export function getFrameworkTemplate(id: string): FrameworkTemplate {
  return FRAMEWORK_TEMPLATES.find(template => template.id === id) ?? FRAMEWORK_TEMPLATES[0];
}

/**
 * 离线兜底模板清单（对齐后端 `src/app/vault/templates/*.template.json`）
 *
 * 正常运行时由 `/api/vault/v1/templates` 下发；接口异常或首帧未就绪时用它兜底，
 * 保证新建页与 AI 规范页永远可操作。
 */
export const DEFAULT_TEMPLATES: readonly VaultTemplate[] = [
  {
    code: 'layout',
    name: KIND_META.layout.name,
    description: KIND_META.layout.hint,
    enabled: true,
    sortOrder: 10,
    source: 'builtin',
    defaults: {
      tags: [],
      visibility: 'private',
      meta: JSON.parse(KIND_META.layout.metaTemplate) as Record<string, unknown>
    },
    slots: [
      ...FRAMEWORK_TEMPLATES[0].slots.map(slot =>
        slot.role === 'source'
          ? { ...slot, onPick: [{ whenExt: ['html', 'htm'], setMeta: { animatedCover: true } }] }
          : { ...slot }
      )
    ],
    metaFields: [
      { key: 'canvas', label: '画布比例', type: 'string', default: '1400:900', placeholder: '1400:900（宽:高，冒号分隔）' },
      { key: 'tech', label: '技术栈标签', type: 'array', default: ['Vue 3', 'CSS Grid'] },
      { key: 'useCase', label: '适用场景', type: 'string', placeholder: '后台列表页 / 落地页' }
    ],
    detailSections: ['liveHtml', 'gallery', 'spec', 'prompt', 'metaRows', 'files', 'metaJson'],
    aiPrompt: KIND_META.layout.aiPrompt
  },
  {
    code: 'component',
    name: KIND_META.component.name,
    description: KIND_META.component.hint,
    enabled: true,
    sortOrder: 20,
    source: 'builtin',
    defaults: {
      tags: [],
      visibility: 'private',
      meta: JSON.parse(KIND_META.component.metaTemplate) as Record<string, unknown>
    },
    slots: [
      ...FRAMEWORK_TEMPLATES[1].slots.map(slot => {
        if (slot.role === 'source') {
          return { ...slot, onPick: [{ whenExt: ['html', 'htm'], setMeta: { animatedCover: true } }] };
        }
        if (slot.role === 'cover') {
          return { ...slot, onPick: [{ whenExt: ['html', 'htm'], setMeta: { coverIsHtml: true } }] };
        }
        return { ...slot };
      })
    ],
    metaFields: [
      { key: 'tech', label: '技术栈标签', type: 'array', default: ['CSS 3D Transform'] },
      { key: 'animatedCover', label: '详情页动态运行源码', type: 'boolean', default: true },
      { key: 'replicatePrompt', label: 'AI 复刻提示词', type: 'string', placeholder: '描述如何复刻该组件' }
    ],
    detailSections: ['liveHtml', 'gallery', 'spec', 'prompt', 'metaRows', 'files', 'metaJson'],
    aiPrompt: KIND_META.component.aiPrompt
  },
  {
    code: 'card-slide',
    name: '卡片滑动组',
    description: '各种卡片滑动 / Cover Flow 方案：窗口封面 + 运行源码 + 多形态预览 + 复刻提示词',
    enabled: true,
    sortOrder: 30,
    source: 'builtin',
    defaults: {
      tags: ['卡片滑动', 'Cover Flow', '动效'],
      visibility: 'private',
      meta: {
        tech: ['CSS 3D Transform'],
        intro: '',
        previewLayout: 'coverflow',
        replicatePrompt: '',
        interactions: ['点击卡片居中', '← → 切换', '滚轮切换', '触摸横滑'],
        animatedCover: true,
        autoPlay: { enabled: true, interval: 2000, resumeDelay: 3000 },
        params: {
          perspective: 1200,
          rotateY: 52,
          spacing: 115,
          centerOffset: 65,
          zDepth: 150,
          cardSize: 'clamp(210px, 28vw, 290px)',
          transition: '0.55s cubic-bezier(0.22, 1, 0.36, 1)'
        },
        coverSpec: {
          size: '≥512×512',
          viewport: '1400×900',
          format: 'PNG / GIF / 自包含 HTML',
          selfContained: true
        }
      }
    },
    slots: [
      {
        key: 'cover',
        label: '窗口图标封面',
        role: 'cover',
        ui: "image",
        accept: 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.html,.htm,.css,.js',
        required: true,
        hint: '正方形 ≥512×512 PNG/GIF 或自包含 HTML（全内联、1400×900、禁 CDN/框架/外链图）',
        onPick: [{ whenExt: ['html', 'htm'], setMeta: { coverIsHtml: true } }]
      },
      {
        key: 'intro',
        label: '介绍（Markdown）',
        type: 'markdown',
        role: 'meta',
        ui: "markdown",
        accept: '',
        required: true,
        hint: '③ 介绍正文：Markdown 原文，详情页按模板顺序只读渲染，不占文件槽位'
      },
      {
        key: 'source',
        label: '卡片滑动运行源码',
        role: 'source',
        ui: "code",
        accept: '.html,.htm',
        required: true,
        hint: '单个自包含 .html，详情页 iframe 直接运行',
        onPick: [{ whenExt: ['html', 'htm'], setMeta: { animatedCover: true } }]
      },
      {
        key: 'preview',
        label: '预览效果图（可多张）',
        role: 'preview',
        ui: "image",
        accept: 'image/png,image/jpeg,image/webp,image/gif',
        required: false,
        hint: '同一 role 可多次上传，详情页按 3D 封面流展示'
      },
      {
        key: 'video',
        label: '预览视频',
        role: 'video',
        ui: "video",
        accept: 'video/mp4,video/webm',
        required: false,
        hint: 'mp4/webm，单文件 ≤100MB'
      },
      {
        key: 'attachment',
        label: '代码片段 / 其他资源',
        role: 'attachment',
        ui: "any",
        accept: '.html,.htm,.css,.js,.vue,.json,.md',
        required: false,
        hint: '代码片段等补充资源，一并收进文件清单'
      },
      {
        key: 'meta',
        label: '卡片滑动 meta',
        role: 'meta',
        ui: "document",
        accept: '',
        required: false,
        hint: 'intro / previewLayout / replicatePrompt / interactions / animatedCover / autoPlay / params / coverSpec'
      }
    ],
    metaFields: [
      { key: 'intro', label: '介绍正文', type: 'string', placeholder: '这段滑动方案的完整说明' },
      {
        key: 'previewLayout',
        label: '预览资源排版',
        type: 'enum',
        values: ['coverflow', 'split', 'stack', 'video-first'],
        default: 'coverflow',
        hint: '图片/HTML/视频共存时的排版，其他 AI 据此选择渲染容器'
      },
      { key: 'replicatePrompt', label: '给其他 AI 的复刻提示词', type: 'string', placeholder: '让另一个 AI 生成同款滑动动效' },
      { key: 'interactions', label: '交互方式', type: 'array', default: ['点击卡片居中', '← → 切换', '滚轮切换', '触摸横滑'] },
      { key: 'tech', label: '实现技术', type: 'array', default: ['CSS 3D Transform'] },
      { key: 'animatedCover', label: '详情页运行 HTML 预览', type: 'boolean', default: true },
      { key: 'autoPlay', label: '自动播放参数', type: 'object', default: { enabled: true, interval: 2000, resumeDelay: 3000 } },
      {
        key: 'params',
        label: '滑动几何参数',
        type: 'object',
        default: {
          perspective: 1200,
          rotateY: 52,
          spacing: 115,
          centerOffset: 65,
          zDepth: 150,
          cardSize: 'clamp(210px, 28vw, 290px)',
          transition: '0.55s cubic-bezier(0.22, 1, 0.36, 1)'
        }
      },
      {
        key: 'coverSpec',
        label: '封面生成约束',
        type: 'object',
        default: { size: '≥512×512', viewport: '1400×900', format: 'PNG / GIF / 自包含 HTML', selfContained: true }
      }
    ],
    detailSections: ['liveHtml', 'gallery', 'spec', 'prompt', 'metaRows', 'files', 'metaJson'],
    aiPrompt: `你是「卡片滑动组」资源的生成助手。别的 AI 要复刻这里收录的滑动动效时，会先 GET /api/vault/v1/templates/card-slide 读取本模板，再按下面 9 项交付，不要输出解释文字。
① 窗口图标封面（role=cover，必交）：正方形 ≥512×512 PNG/GIF 或自包含 HTML（CSS/JS 全内联、1400×900 视口、禁 CDN/框架/外链图）；HTML 时 meta.coverIsHtml=true。
② publicId：不要自己编，POST /api/vault/v1/items 成功后从返回体读。
③ 标题写 item.title；一句话介绍写 item.summary；完整介绍写 slotContents.intro（必填 Markdown 原文，写清视觉效果/交互方式/适用场景，详情页按槽位只读渲染），meta.intro 留作纯文本摘要。
④ 标签写 item.tags，按「滑动方式 / 视觉特征 / 适用场景」三类取。
⑤ 预览多资源：图片→role=preview（同 role 可多传，详情页走 3D 封面流）；HTML→role=source（animatedCover=true 时 iframe 跑）；视频→role=video；GIF→role=cover；代码片段→role=attachment；排版写 meta.previewLayout（coverflow|split|stack|video-first）。
⑥ 提示词写进 meta.replicatePrompt，让别的 AI 能据此复刻同款动效。
⑦ 全部文件用 POST /api/vault/v1/items/{publicId}/files?role=<role> 上传，字段名 file，同 role 可多传。
⑧ meta 原文至少含 tech / intro / previewLayout / replicatePrompt / interactions / animatedCover / autoPlay / params / coverSpec。
硬指标：单文件 .html 全内联；1400×900 不滚动；perspective 1200px、preserve-3d、≥5 张卡；自动循环 2 秒一张、交互立即暂停 3 秒恢复；点卡/←→/滚轮/触摸横滑齐全；params 数值与 HTML 实际样式一致。`
  }
];

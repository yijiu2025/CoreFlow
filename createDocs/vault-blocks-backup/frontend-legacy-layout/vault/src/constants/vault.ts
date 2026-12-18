/**
 * role 闭集展示数据与上传工具（前端侧）
 *
 * 权威闭集在后端：kind / role 由 src/app/vault/utils/kind.js 声明，经 /taxonomy 下发；
 * 前端只保留 role 的**展示映射**（积木表、accept、中文名、按扩展名猜 role）与纯工具函数。
 *
 * 🔴 品类（KINDS / KIND_META）与内容模板（FRAMEWORK_TEMPLATES / DEFAULT_TEMPLATES）
 *    已全部搬到服务端，前端一律经 taxonomy / templates store 读取，不再内置默认数据。
 *    改品类提示词、改模板配置 = 改后端，前端零发版。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */

/** 文件类型快选：友好类型 → 闭集 role（上传页「选代码 / 图片 / GIF…」） */
export const FILE_TYPES: ReadonlyArray<{ label: string; role: string; accept: string; hint: string }> = [
  {
    label: '封面',
    role: 'cover',
    accept: 'image/*,.html,.htm',
    hint: '入口卡片封面：图片/GIF 直接显示，HTML 跑动效封面；详情页展示图是另一块'
  },
  {
    label: '代码',
    role: 'source',
    accept: '.html,.htm,.vue,.js,.ts,.css,.jsx,.tsx,.zip',
    hint: '单个 .html 直接传，不用打包；详情页 iframe 跑它'
  },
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
  cover: {
    name: '封面',
    group: 'visual',
    accept: 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.html,.htm',
    ui: 'image',
    hint: '入口卡片封面：图片 / GIF / 自包含 HTML'
  },
  preview: {
    name: '效果图',
    group: 'visual',
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    ui: 'image',
    hint: '详情页图集 / 封面流，同 role 可多传'
  },
  thumb: {
    name: '缩略图',
    group: 'visual',
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    ui: 'image',
    hint: '小尺寸预览图'
  },
  source: {
    name: '源码',
    group: 'code',
    accept: '.html,.htm,.css,.js,.ts,.vue,.jsx,.tsx,.json,.zip',
    ui: 'code',
    hint: '可运行源码：详情页 iframe 跑或代码高亮'
  },
  bundle: { name: '构建产物', group: 'code', accept: '.zip,.json', ui: 'code', hint: '打包好的分发文件' },
  model: {
    name: '主模型',
    group: 'model3d',
    accept: '.glb,.gltf,.obj,.fbx,.zip',
    ui: 'model3d',
    hint: '3D 主模型，glb 优先'
  },
  texture: {
    name: '贴图',
    group: 'model3d',
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    ui: 'image',
    hint: '模型贴图'
  },
  'turnaround-front': {
    name: '正视图',
    group: 'model3d',
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    ui: 'image',
    hint: '六视图之一：正面'
  },
  'turnaround-back': {
    name: '后视图',
    group: 'model3d',
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    ui: 'image',
    hint: '六视图之一：背面'
  },
  'turnaround-left': {
    name: '左视图',
    group: 'model3d',
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    ui: 'image',
    hint: '六视图之一：左侧'
  },
  'turnaround-right': {
    name: '右视图',
    group: 'model3d',
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    ui: 'image',
    hint: '六视图之一：右侧'
  },
  'turnaround-top': {
    name: '顶视图',
    group: 'model3d',
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    ui: 'image',
    hint: '六视图之一：顶部'
  },
  'turnaround-bottom': {
    name: '底视图',
    group: 'model3d',
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    ui: 'image',
    hint: '六视图之一：底部'
  },
  script: { name: '剧本', group: 'drama', accept: '.txt,.md,.pdf', ui: 'document', hint: '短剧剧本正文' },
  storyboard: {
    name: '分镜图',
    group: 'drama',
    accept: 'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm',
    ui: 'image',
    hint: '分镜画面或短片段'
  },
  video: {
    name: '成片',
    group: 'drama',
    accept: 'video/mp4,video/webm',
    ui: 'video',
    hint: 'mp4 / webm，单文件 ≤100MB'
  },
  audio: { name: '音轨', group: 'drama', accept: 'audio/mpeg,audio/wav,audio/*', ui: 'audio', hint: '配音 / 音乐' },
  subtitle: { name: '字幕', group: 'drama', accept: '.srt,.vtt,.txt', ui: 'document', hint: '字幕文件' },
  doc: { name: '规范正文', group: 'doc', accept: '.md,.pdf,.txt', ui: 'document', hint: '规范 / 说明文档' },
  data: {
    name: '结构化数据',
    group: 'doc',
    accept: '.json,.csv,.tsv,.zip',
    ui: 'document',
    hint: '语料 / 标注 / 数据集'
  },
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

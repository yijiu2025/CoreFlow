/**
 * 藏宝阁「权威枚举」组装（`GET /api/vault/v1/taxonomy`）
 *
 * AI 冷启动的第一站：先读这里拿到 kind / role 两套**闭集**、每个 kind 的必需 role 分组、
 * meta 专属字段与 vars 参数契约，再决定怎么检索、怎么入库。
 *
 * 🔴 枚举**不在这里定义**，一律来自 `utils/kind.js` 与 `utils/mime.js`（唯一来源）；
 *    本文件只做三件枚举之外的事：中文标签、meta 字段说明、写入流程文案。
 *    任何在此复制一份 kind/role 数组的写法都会在下次加品类时静默漂移。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { KINDS, KIND_META, OPTIONAL_ROLES, REQUIRED_ROLES, REQUIRED_ROLE_GROUPS, ROLES } from '../utils/kind.js';
import { ROLE_MIME } from '../utils/mime.js';
import { MAX_FILE_SIZE } from './storage.service.js';
import { loadBuiltinTemplates } from './template.service.js';

/** vars 允许的字段类型（`requirements.md` §2.3） */
const VAR_TYPES = ['string', 'number', 'boolean', 'color', 'enum', 'array', 'object'];

/**
 * role → 展示分组与中文名
 *
 * 只是文案，不含任何校验语义：校验只看 `utils/mime.js` 的 ROLE_MIME。
 * 新增 role 时这里缺一条只会退回 key 本身（不会崩，也不会被判成非法）。
 * @type {Record<string, {label: string, group: string}>}
 */
const ROLE_META = {
  cover: { label: '封面', group: 'visual' },
  preview: { label: '效果图', group: 'visual' },
  thumb: { label: '缩略图', group: 'visual' },
  source: { label: '源码', group: 'code' },
  bundle: { label: '构建产物', group: 'code' },
  model: { label: '主模型', group: 'model3d' },
  texture: { label: '贴图', group: 'model3d' },
  'turnaround-front': { label: '正视图', group: 'model3d' },
  'turnaround-back': { label: '后视图', group: 'model3d' },
  'turnaround-left': { label: '左视图', group: 'model3d' },
  'turnaround-right': { label: '右视图', group: 'model3d' },
  'turnaround-top': { label: '俯视图', group: 'model3d' },
  'turnaround-bottom': { label: '仰视图', group: 'model3d' },
  script: { label: '剧本', group: 'drama' },
  storyboard: { label: '分镜', group: 'drama' },
  video: { label: '成片', group: 'drama' },
  audio: { label: '音轨', group: 'drama' },
  subtitle: { label: '字幕', group: 'drama' },
  doc: { label: '文档正文', group: 'doc' },
  data: { label: '数据文件', group: 'doc' },
  original: { label: '原始文件', group: 'raw' },
  attachment: { label: '附件', group: 'raw' }
};

/**
 * kind 专属 meta 字段说明（写进库的 `meta` 里该出现什么）
 *
 * 字段名与 `requirements.md` §2.1 的「专属字段」列一致；这里只描述、不校验 ——
 * meta 是开放的 JSON，AI 多写几个键不会失败，写错键只是检索不到。
 * @type {Record<string, Record<string, {type: string, description: string}>>}
 */
const META_SCHEMA = {
  layout: {
    tech: { type: 'array', description: '技术栈标签，如 ["vue3","tailwind"]' },
    vars: { type: 'object', description: '可替换参数声明，见 varsContract' }
  },
  component: {
    tech: { type: 'array', description: '技术栈标签' },
    vars: { type: 'object', description: '可替换参数声明，见 varsContract' }
  },
  theme: {
    tokens: { type: 'object', description: '配色令牌，如 { "--primary": "#2563eb", "--bg": "#0b0f19" }' }
  },
  image: {
    width: { type: 'number', description: '像素宽' },
    height: { type: 'number', description: '像素高' },
    style: { type: 'array', description: '风格标签，如 ["赛博朋克","暗色"]' }
  },
  model3d: {
    polygons: { type: 'number', description: '面数' },
    turnaround: { type: 'object', description: '六视图说明（哪几个 role 有图、拍摄角度）' }
  },
  drama: {
    episodes: { type: 'array', description: '[{ no, title, shots, durationMs }]' },
    characters: { type: 'array', description: '[{ name, ref }]，ref 指向另一个 image 条目的 publicId' },
    genParams: { type: 'object', description: '生成参数 { model, seed, style }' }
  },
  prompt: {
    vars: { type: 'object', description: '模板变量声明，见 varsContract' },
    model: { type: 'string', description: '适配的模型名' }
  },
  spec: {
    appliesTo: { type: 'array', description: '适用范围，如 ["前端","设计系统"]' }
  },
  dataset: {
    rows: { type: 'number', description: '样本行数' },
    schema: { type: 'object', description: '字段结构说明' }
  }
};

/**
 * 组装 role 条目（role 闭集 + 允许的 MIME 前缀 + 中文名）
 * @param {string} role role key
 * @returns {{key: string, label: string, group: string, allowedMime: string[]}} role 说明
 */
function buildRole(role) {
  const meta = ROLE_META[role] || { label: role, group: 'other' };
  return { key: role, label: meta.label, group: meta.group, allowedMime: ROLE_MIME[role] || [] };
}

/**
 * 组装 kind 条目
 * @param {string} kind kind key
 * @returns {object} kind 说明
 */
function buildKind(kind) {
  const meta = KIND_META[kind] || { label: kind, description: '' };
  return {
    key: kind,
    label: meta.label,
    description: meta.description,
    /** 必需 role **分组**：每组命中一个即算满足（drama 是 script|storyboard 二选一） */
    requiredRoleGroups: REQUIRED_ROLE_GROUPS[kind] || [],
    /** 必需候选全集（分组扁平化，便于 AI 直接遍历） */
    requiredRoles: REQUIRED_ROLES[kind] || [],
    optionalRoles: OPTIONAL_ROLES[kind] || [],
    metaSchema: META_SCHEMA[kind] || {}
  };
}

/**
 * 构建 `/taxonomy` 的完整返回体
 *
 * @returns {object} taxonomy 负载
 */
function buildTaxonomy() {
  return {
    version: 'v1',
    /** 分类三轴：kind 闭集 / collection 树 / tags 开放 */
    axes: {
      kind: '闭集，代码声明；决定必需 role 与前端渲染分支，不可运行期扩展',
      collection: '用户自建的三层树，按主题归类（一个条目只属于一个集合）',
      tags: '开放 string[]，模糊检索用；同义词请收敛成同一条'
    },
    kinds: KINDS.map(buildKind),
    roles: ROLES.map(buildRole),

    /** 参数契约：模板类资源（layout / component / theme / prompt）把变量声明写在 meta.vars */
    varsContract: {
      where: 'meta.vars',
      types: VAR_TYPES,
      shape: {
        title: { type: 'string', label: '主标题', default: '产品名', maxLength: 40 },
        accent: { type: 'color', label: '主色', default: '#2563eb' },
        density: { type: 'enum', label: '密度', values: ['compact', 'comfortable'], default: 'comfortable' },
        items: { type: 'array', label: '卡片列表', item: 'object', fields: { icon: 'string', title: 'string' } }
      },
      rules: [
        '每个键是一个可替换变量，值必须是对象且带 type',
        'type 只允许上面列出的 7 种；enum 必须给 values',
        'API 原样返回，不做语义解释 —— 前端只按 type 渲染表单'
      ]
    },

    /** 写入流程：两阶段（先元数据拿 publicId，再逐个传文件） */
    writeFlow: {
      steps: [
        'POST /api/vault/v1/items 提交 kind/title/summary/tags/meta，拿到 publicId',
        'POST /api/vault/v1/items/{publicId}/files 逐个上传文件，multipart 字段 role（必填）+ file',
        '（可选）POST /api/vault/v1/items/{publicId}/publish 置为 public（跨用户可读），不生成任何文件副本'
      ],
      notes: [
        'kind 与 role 都是闭集，拼错会当场 400 —— 先读本接口再写，不要凭记忆拼',
        '必需 role 只在 publish 时作为完整度提示返回，不会拦住单个文件上传（可断点续传）',
        '同一个 role 可以传多张，按上传顺序排列，第一张是主图；取第 N 张用 GET /files/{role}?i=N（0 基，不带 i 就是主图），同内容重复上传会去重',
        `单文件上限 ${MAX_FILE_SIZE} 字节（100MB），MIME 由服务端嗅探，客户端 Content-Type 会被忽略`,
        'summary 一句话说清「这是什么」，AI 检索与排序主要靠它；不要写空话',
        'visibility=private 只有 owner 能读；public 表示「跨用户可读」——任何登录用户都能读，但不开放匿名（系统级登录闸门）'
      ]
    },

    /** 内置声明式内容模板摘要（完整含自定义列表请读 GET /api/vault/v1/templates） */
    templatesEndpoint: '/api/vault/v1/templates',
    builtinTemplates: loadBuiltinTemplates().map(tpl => ({
      code: tpl.code,
      name: tpl.name,
      description: tpl.description,
      slots: tpl.slots
    })),

    limits: {
      maxFileSize: MAX_FILE_SIZE,
      collectionDepth: 3,
      publicIdLength: 12
    }
  };
}

const taxonomyService = { buildTaxonomy, VAR_TYPES, META_SCHEMA, ROLE_META, MAX_FILE_SIZE };

export { buildTaxonomy, VAR_TYPES, META_SCHEMA, ROLE_META, MAX_FILE_SIZE };
export default taxonomyService;

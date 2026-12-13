/**
 * 藏宝阁「权威枚举」组装（`GET /api/vault/v1/taxonomy`）
 *
 * §6 契约：kind / axes.kind / kinds 已删除（模板即类别，见 /templates）；
 * 本接口只下发 role 闭集 + vars 参数契约 + 写入流程 + limits。
 *
 * 🔴 role 闭集唯一来源是 `utils/mime.js`（与上传校验同一来源，不会漂移）；
 *    本文件只做中文标签分组文案，不复制枚举值。
 *
 * @author yijiu2025
 * @since 2026-12-13（去 kind）
 */
import { ROLES, ROLE_MIME } from '../utils/mime.js';
import { MAX_FILE_SIZE } from './storage.service.js';

/** vars 允许的字段类型（requirements.md §2.3） */
const VAR_TYPES = ['string', 'number', 'boolean', 'color', 'enum', 'array', 'object'];

/**
 * role → 展示分组与中文名（只是文案，不含校验语义）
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
 * 组装 role 条目（role 闭集 + 允许的 MIME 前缀 + 中文名）
 * @param {string} role role key
 * @returns {{key: string, label: string, group: string, allowedMime: string[]}} role 说明
 */
function buildRole(role) {
  const meta = ROLE_META[role] || { label: role, group: 'other' };
  return { key: role, label: meta.label, group: meta.group, allowedMime: ROLE_MIME[role] || [] };
}

/**
 * 构建 `/taxonomy` 的完整返回体
 *
 * @returns {object} taxonomy 负载
 */
function buildTaxonomy() {
  return {
    version: 'v2',
    /** 分类：collection 树 / tags 开放；类别走 /templates（模板即类别） */
    axes: {
      collection: '全局唯一的集合树，按主题归类（一个条目只属于一个集合）',
      tags: '开放 string[]，模糊检索用；同义词请收敛成同一条',
      category: '模板即类别：内容类别由绑定的 template 决定，见 GET /api/vault/v1/templates'
    },
    roles: ROLES.map(buildRole),

    /** 参数契约：模板类资源把变量声明写在模板 aiPrompt / 积木 field_schema */
    varsContract: {
      where: 'vault_blocks.field_schema + vault_templates.ai_prompt',
      types: VAR_TYPES,
      rules: [
        '类别不再是闭集：先读 /templates 选一个模板 code，按模板绑定的积木填 blocks',
        '每个积木的 other 字段必须匹配该积木的 field_schema（未知字段 400）',
        'API 原样返回 schema 声明，前端按 type 渲染表单'
      ]
    },

    /** 写入流程：模板 + blocks 一次提交（§6） */
    writeFlow: {
      steps: [
        'GET /api/vault/v1/templates 选一个模板，记下 code 与其绑定的积木（含 field_schema）',
        'POST /api/vault/v1/items 提交 templateCode + title + blocks:[{blockCode, other, files}]，服务端同事务校验落库',
        '（可选）POST /api/vault/v1/items/{publicId}/publish 置为 public（跨用户可读）',
        '文件可用独立的文件接口上传后，把引用放进对应积木的 files（url 由服务端生成）'
      ],
      notes: [
        '模板即类别：不再有 kind 闭集，改类别就是换模板',
        '积木 other 严格按 field_schema 校验：未知键 / 类型错 / 必填缺失当场 400',
        '积木校验失败整单回滚（items + block_values 同事务），不会出现"模板存了积木没存"',
        `单文件上限 ${MAX_FILE_SIZE} 字节（100MB），MIME 由服务端嗅探`,
        'visibility=public 表示跨用户可读（任何登录用户），但不开放匿名',
        '上一版的两阶段写入（先元数据拿 publicId 再逐个传文件）已废弃'
      ]
    },

    templatesEndpoint: '/api/vault/v1/templates',
    blocksEndpoint: '/api/vault/v1/blocks',

    limits: {
      maxFileSize: MAX_FILE_SIZE,
      collectionDepth: 4,
      publicIdLength: 12,
      maxBlockKeys: 200,
      maxStringLength: 8000,
      maxArrayItems: 200,
      maxNestingDepth: 3
    }
  };
}

const taxonomyService = { buildTaxonomy, VAR_TYPES, ROLE_META, MAX_FILE_SIZE };

export { buildTaxonomy, VAR_TYPES, ROLE_META, MAX_FILE_SIZE };
export default taxonomyService;

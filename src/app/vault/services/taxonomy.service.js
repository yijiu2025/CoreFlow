/**
 * 藏宝阁「权威枚举」组装（`GET /api/vault/v1/taxonomy`）
 *
 * §6 契约：kind / axes.kind / kinds 已删除（模板即类别，见 /templates）；
 * 本接口只下发 role 契约 + vars 参数契约 + 写入流程 + limits。
 *
 * 🔴 role 的**定义权在积木**（`vault_blocks.file_slots`）：本文件不再持有 role 闭集，
 *    而是从启用积木的 fileSlots 聚合出角色清单（role/label/mimes），
 *    与上传校验（file.service → resolveRoleRule）同源，杜绝枚举漂移。
 *    role 为空时（积木尚未开发）返回空数组，符合"role 由积木定义"的语义。
 *
 * @author yijiu2025
 * @since 2026-12-13（role 定义权迁移到积木 file_slots）
 */
import blockDao from '../dao/block.dao.js';
import { MAX_FILE_SIZE } from './storage.service.js';
import { STRING_HARD_MAX, MARKDOWN_HARD_MAX } from '../utils/field-schema.js';

/** vars 允许的字段类型（requirements.md §2.3） */
const VAR_TYPES = ['string', 'number', 'boolean', 'color', 'enum', 'array', 'object'];

/**
 * 从启用积木的 fileSlots 聚合 role 清单（DB 唯一真相源）
 *
 * 同一 role 可能出现在多个积木里：以第一次出现的 label / mimes 为准，
 * group 取积木的 groupId。按 role 字典序输出，保证结果稳定。
 *
 * @returns {Promise<Array<{key:string,label:string,group:string,allowedMime:string[]}>>} role 清单
 */
async function collectRoles() {
  const byRole = new Map();
  try {
    const rows = await blockDao.listAll();
    for (const row of rows) {
      if (row.enabled === false || row.deletedAt) continue;
      const slots = Array.isArray(row.fileSlots) ? row.fileSlots : [];
      for (const slot of slots) {
        const key = String(slot?.role || '').trim();
        if (!key || byRole.has(key)) continue;
        byRole.set(key, {
          key,
          label: String(slot.label || key)
            .trim()
            .slice(0, 40),
          group: String(row.groupId || 'other'),
          allowedMime: Array.isArray(slot.mimes) ? slot.mimes : []
        });
      }
    }
  } catch {
    // DB 未就绪时返回空角色清单，不阻塞 taxonomy 端点
  }
  return [...byRole.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * 构建 `/taxonomy` 的完整返回体
 *
 * @returns {Promise<object>} taxonomy 负载
 */
async function buildTaxonomy() {
  const roles = await collectRoles();
  return {
    version: 'v2',
    /** 分类：collection 树 / tags 开放；类别走 /templates（模板即类别） */
    axes: {
      collection: '全局唯一的集合树，按主题归类（一个条目只属于一个集合）',
      tags: '开放 string[]，模糊检索用；同义词请收敛成同一条',
      category: '模板即类别：内容类别由绑定的 template 决定，见 GET /api/vault/v1/templates'
    },
    /**
     * role 契约：由积木 file_slots 定义（不是固定闭集）。
     * allowedMime 为该 role 槽位声明的白名单，上传按此判定。
     */
    roleContract: {
      where: 'vault_blocks.file_slots（role + label + mimes），由积木定义并入库',
      note: 'role 不再有固定闭集：可用的 role 全部来自模板绑定积木的 file_slots；未声明的 role 会被上传接口拒绝'
    },
    roles,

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
        'GET /api/vault/v1/templates 选一个模板，记下 code 与其绑定的积木（含 field_schema / file_slots）',
        'GET /api/vault/v1/taxonomy 查看当前可用 role（由积木 file_slots 聚合）',
        'POST /api/vault/v1/items 提交 templateCode + title + blocks:[{blockCode, other, files}]，服务端同事务校验落库',
        '（可选）POST /api/vault/v1/items/{publicId}/publish 置为 public（跨用户可读）',
        '文件可用独立的文件接口上传后，把引用放进对应积木的 files（url 由服务端生成）'
      ],
      notes: [
        '模板即类别：不再有 kind 闭集，改类别就是换模板',
        '积木 other 严格按 field_schema 校验：未知键 / 类型错 / 必填缺失当场 400',
        '积木校验失败整单回滚（items + block_values 同事务），不会出现"模板存了积木没存"',
        'role 由积木定义：上传时 role 必须是该条目模板某积木 file_slots.role 中声明过的值',
        `单文件上限 ${MAX_FILE_SIZE} 字节（100MB），MIME 由服务端嗅探并按该 role 槽位 mimes 判定`,
        'visibility=public 表示跨用户可读（任何登录用户），但不开放匿名',
        '上一版的两阶段写入（先元数据拿 publicId 再逐个传文件）已废弃'
      ]
    },

    templatesEndpoint: '/api/vault/v1/templates',
    blocksEndpoint: '/api/vault/v1/blocks',

    limits: {
      maxFileSize: MAX_FILE_SIZE,
      // 集合层级不设业务上限（与 collection.service MAX_DEPTH 对齐：仅防成环安全上限）
      collectionDepth: 32,
      publicIdLength: 12,
      maxBlockKeys: 200,
      maxStringLength: STRING_HARD_MAX,
      maxMarkdownLength: MARKDOWN_HARD_MAX,
      maxArrayItems: 200,
      maxNestingDepth: 3
    }
  };
}

const taxonomyService = { buildTaxonomy, collectRoles, VAR_TYPES, MAX_FILE_SIZE };

export { buildTaxonomy, collectRoles, VAR_TYPES, MAX_FILE_SIZE };
export default taxonomyService;

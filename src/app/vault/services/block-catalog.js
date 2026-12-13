/**
 * 藏宝阁内置积木清单（DB 驱动 · 种子来源）
 *
 * 🔴 积木定义的唯一数据来源是 `vault_blocks` 表（启动时由 seed-sync 同步 blocks.seed.json）。
 *    本模块只读种子文件，作为两个用途的**只读目录**：
 *      1. block.service 在 DB 不可用时的降级视图；
 *      2. template.service 校验 blocks 白名单 / 槽位派生时的只读清单（同步纯函数，不能读 DB）。
 *
 *    不再扫描 `src/app/vault/blocks/` 目录 —— 该目录已被删除，UI/renderer 归前端注册表。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { loadSeed } from './seed-sync.js';

/** seed 定义 → 后端视图（数据契约字段 + 从契约派生的兼容字段，不含前端 UI 代码） */
function toBlockView(def) {
  if (!def) return null;
  const fieldSchema = Array.isArray(def.fieldSchema) ? def.fieldSchema : [];
  const fileSlots = Array.isArray(def.fileSlots) ? def.fileSlots : [];
  const groupId = String(def.groupId || 'other');

  /*
   * 兼容 slot-derive（旧槽位派生逻辑）所需的 editor 形态：
   *   · 布局积木（无字段、无文件槽，groupId=layout）→ editor.source='meta'，不派生数据槽位；
   *   · 文件类积木（有 fileSlots、无字段）→ 从 fileSlots 合成 field 条目，走正常文件槽派生；
   *   · 字段类积木 → editor.fields 直接取 fieldSchema。
   * 这样避免"纯展示积木被误派生出一条 ui=files 的槽位"而被 SLOT_UIS 闭集拒绝。
   */
  let editor;
  if (fieldSchema.length > 0) {
    editor = { fields: fieldSchema };
  } else if (fileSlots.length > 0) {
    editor = {
      fields: fileSlots.map(slot => ({
        key: String(slot.slot || 'files'),
        type: 'file',
        required: Boolean(slot.required),
        hint: String(slot.accept || '')
      }))
    };
  } else {
    editor = { source: 'meta', fields: [] };
  }

  return {
    code: String(def.code || ''),
    name: String(def.name || def.code || ''),
    description: String(def.description || ''),
    groupId,
    fieldSchema,
    fileSlots,
    sampleValues: def.sampleValues ?? null,
    specPrompt: String(def.specPrompt || ''),
    version: Number(def.version) || 1,
    protocol: Number(def.protocol) || 1,
    enabled: def.enabled !== false,
    sortOrder: Number(def.sortOrder) || 100,
    source: 'builtin',
    // 以下为兼容字段：由数据契约派生，供旧槽位派生逻辑使用；前端渲染以注册表为准
    accept: fileSlots
      .map(s => s?.accept)
      .filter(Boolean)
      .join(','),
    editor,
    display: {},
    ui: fieldSchema.some(f => f && (f.type === 'markdown' || f.type === 'textarea')) ? 'markdown' : 'image',
    renderer: 'files'
  };
}

/** 内置积木视图清单（只读，按 sortOrder 排序） */
function listBuiltinViews() {
  let defs;
  try {
    defs = loadSeed();
  } catch {
    defs = [];
  }
  return defs.map(toBlockView).sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
}

/** 内置积木编码集合（供模板 blocks 白名单） */
function listBuiltinCodes() {
  return listBuiltinViews()
    .map(b => b.code)
    .filter(Boolean);
}

export { toBlockView, listBuiltinViews, listBuiltinCodes };

const blockCatalog = { toBlockView, listBuiltinViews, listBuiltinCodes };
export default blockCatalog;

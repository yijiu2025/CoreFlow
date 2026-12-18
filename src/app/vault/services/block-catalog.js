/**
 * 藏宝阁内置积木清单（DB 驱动 · 种子来源）
 *
 * 🔴 积木定义的唯一数据来源是 `vault_blocks` 表（启动时由 seed-sync 同步 blocks.seed.json）。
 *    本模块只读种子文件，作为两个用途的**只读目录**：
 *      1. block.service 在 DB 不可用时的降级视图；
 *      2. template.service 校验 blocks 白名单时的只读清单（同步纯函数，不能读 DB）。
 *
 *    不再扫描 `src/app/vault/blocks/` 目录 —— 该目录已被删除，UI/renderer 归前端注册表。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { loadSeed } from './seed-sync.js';

/**
 * seed 定义 → 后端视图（只返回数据契约字段，不含任何前端 UI 字段）
 */
function toBlockView(def) {
  if (!def) return null;
  const fieldSchema = Array.isArray(def.fieldSchema) ? def.fieldSchema : [];
  const fileSlots = Array.isArray(def.fileSlots) ? def.fileSlots : [];
  const groupId = String(def.groupId || 'other');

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
    source: 'builtin'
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

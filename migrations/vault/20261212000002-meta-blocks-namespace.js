/**
 * 迁移：vault_items.meta 积木字段收进 meta.blocks 命名空间
 *
 * 背景：历史 meta 把所有积木字段平铺在同一层（tech / canvas / place / prompt …），
 * 模板换一套、积木增减一个，字段要么残留成孤儿、要么互相污染。
 * 本迁移把「积木绑定的 UI 字段」按 code 归入 `meta.blocks[code]`，
 * 非积木字段（templateCode / tokens / vars / docMd / kind 专属字段）原样保留顶层。
 *
 * 🔴 字段映射必须与前端 `vault/src/utils/meta-blocks.ts` 的 BLOCK_META_FIELDS 同步。
 *    前端用 readBlockMeta() 双读兜底 —— 老条目不迁移也能显示，本迁移只是把结构写回去。
 *
 * 幂等：已是新结构（顶层无积木字段）的条目跳过；up / down 可重复执行。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */

/** 积木 code → 它认领的顶层键（与 meta-blocks.ts BLOCK_META_FIELDS 同源） */
const BLOCK_FIELDS = {
  'layout-specbar': ['specbar'],
  'layout-structure': ['tech', 'canvas', 'grid', 'ratios', 'place', 'rel', 'collapse', 'assert', 'useCase'],
  'layout-prompt': ['prompt']
};

const ALL_BLOCK_KEYS = Object.values(BLOCK_FIELDS).flat();

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

/** MySQL JSON 列读出来可能是字符串（取决于驱动/配置） */
function parseMeta(raw) {
  if (raw == null) return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return asObject(raw);
}

async function allItems(queryInterface) {
  const [rows] = await queryInterface.sequelize.query('SELECT id, meta FROM vault_items WHERE meta IS NOT NULL');
  return Array.isArray(rows) ? rows : [];
}

async function saveMeta(queryInterface, id, meta) {
  await queryInterface.sequelize.query('UPDATE vault_items SET meta = ? WHERE id = ?', {
    replacements: [JSON.stringify(meta), id]
  });
}

export async function up({ queryInterface }) {
  let moved = 0;
  for (const row of await allItems(queryInterface)) {
    const meta = parseMeta(row.meta);
    if (!meta) continue;

    /** 顶层还有积木字段 => 老结构，需要迁移；没有则已是新结构，跳过 */
    if (!ALL_BLOCK_KEYS.some(key => key in meta)) continue;

    const blocks = { ...(asObject(meta.blocks) ?? {}) };
    for (const [code, fields] of Object.entries(BLOCK_FIELDS)) {
      const ns = { ...(asObject(blocks[code]) ?? {}) };
      let touched = false;
      for (const key of fields) {
        if (!(key in ns) && key in meta) {
          ns[key] = meta[key];
          delete meta[key];
          touched = true;
        }
      }
      if (touched) blocks[code] = ns;
    }
    meta.blocks = blocks;
    await saveMeta(queryInterface, row.id, meta);
    moved++;
  }
  console.log(`[vault meta.blocks] up 迁移 ${moved} 条`);
}

export async function down({ queryInterface }) {
  let reverted = 0;
  for (const row of await allItems(queryInterface)) {
    const meta = parseMeta(row.meta);
    const blocks = asObject(meta?.blocks);
    if (!blocks) continue;

    for (const [code, fields] of Object.entries(BLOCK_FIELDS)) {
      const ns = asObject(blocks[code]);
      if (!ns) continue;
      for (const key of fields) {
        // 顶层已有同名键时保留顶层值，不覆盖（避免回滚冲掉新写入的数据）
        if (!(key in meta) && key in ns) meta[key] = ns[key];
      }
      delete blocks[code];
    }
    if (!Object.keys(blocks).length) delete meta.blocks;
    else meta.blocks = blocks;
    await saveMeta(queryInterface, row.id, meta);
    reverted++;
  }
  console.log(`[vault meta.blocks] down 回滚 ${reverted} 条`);
}

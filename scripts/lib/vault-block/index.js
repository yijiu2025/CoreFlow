/**
 * 积木种子生成的纯函数逻辑
 *
 * 单一来源：`vault/src/blocks/<code>/manifest.json`（name/description/groupId +
 * dataContract）。`blocks.seed.json` 由 `npm run blocks:sync` 从这里派生，供后端启动期
 * 种子同步写入 `vault_blocks`。本模块不做 IO，便于单测与 --check 漂移检查。
 *
 * @author yijiu2025
 * @since 2026-12-15
 */

/** 积木编码规则（与后端 block.service CODE_PATTERN 一致） */
export const BLOCK_CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{1,63}$/;

/**
 * @param {unknown} code 积木编码
 * @returns {boolean} 是否合法
 */
export function isValidBlockCode(code) {
  return BLOCK_CODE_PATTERN.test(String(code || ''));
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/**
 * 由前端积木 manifest 生成种子文件内容
 *
 * 未在 manifest 声明的版本/排序等沿用已有种子值（避免重生成时抖动），
 * 数据契约字段（fieldSchema/fileSlots/specPrompt/sampleValues）以 manifest 为准。
 *
 * @param {{manifests: object[], existingSeed?: {blocks?: object[]}|null}} params 入参
 * @returns {{version: number, generatedBy: string, note: string, blocks: object[]}} 种子对象
 */
export function buildSeed({ manifests = [], existingSeed = null } = {}) {
  const existingByCode = new Map(
    asArray(existingSeed?.blocks).map(entry => [String(entry?.code || ''), asObject(entry)])
  );
  const blocks = [];
  const sorted = [...manifests].sort((a, b) => String(a?.code || '').localeCompare(String(b?.code || '')));
  for (const manifest of sorted) {
    const raw = asObject(manifest);
    const code = String(raw.code || '').trim();
    if (!isValidBlockCode(code)) continue;
    const prev = existingByCode.get(code) || {};
    const contract = asObject(raw.dataContract);
    blocks.push({
      code,
      name: String(raw.name || prev.name || code).slice(0, 80),
      description: String(raw.description ?? prev.description ?? '').slice(0, 500),
      groupId: String(raw.groupId || prev.groupId || 'other').slice(0, 32),
      fieldSchema: asArray(contract.fieldSchema !== undefined ? contract.fieldSchema : prev.fieldSchema),
      fileSlots: asArray(contract.fileSlots !== undefined ? contract.fileSlots : prev.fileSlots),
      specPrompt: String(contract.specPrompt !== undefined ? contract.specPrompt : prev.specPrompt || '').slice(0, 16000),
      sampleValues: contract.sampleValues !== undefined ? contract.sampleValues : prev.sampleValues ?? null,
      version: Number(raw.version ?? prev.version) || 1,
      protocol: Number(raw.protocol ?? prev.protocol) || 1,
      sortOrder: Number(raw.sortOrder ?? prev.sortOrder) || 100,
      enabled: raw.enabled !== false,
      source: 'builtin'
    });
  }
  return {
    version: 1,
    generatedBy: 'scripts/vault-block.mjs',
    note:
      '内置积木数据契约种子（由 vault/src/blocks/*/manifest.json 生成；不要手改，改 manifest 后跑 npm run blocks:sync）。' +
      '每个积木对应前端 vault/src/blocks/<code>/ 下的组件包；组件包可提供 index.vue（展示）与 edit.vue（新建页编辑）。',
    blocks
  };
}

/**
 * 种子对象 → 落盘文本（固定 2 空格缩进 + 末尾换行，保证可重复生成、可 diff）
 * @param {object} seed 种子对象
 * @returns {string} 文件文本
 */
export function serializeSeed(seed) {
  return `${JSON.stringify(seed, null, 2)}\n`;
}

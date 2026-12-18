/**
 * 藏宝阁 · 内置积木种子同步（§3 服务商运营库 / DB 驱动积木定义）
 *
 * 启动时把 `seed/blocks.seed.json` 的数据契约同步进 `vault_blocks`：
 *   · DB 无此 code                → 插入种子行（seed_hash=本次哈希）
 *   · seed_hash 一致（未被改过）  → 用种子覆盖更新（跟随版本升级）
 *   · seed_hash 不一致（管理员改过）→ 保留 DB 值，不覆盖、不改 hash
 *   · 种子已删、DB 仍有 builtin 行 → 软删（deleted_at）；被 template_blocks 引用则只标记
 *
 * 🔴 设计原则（§3.2）：纯函数 planSync 与宿主 IO 分离 —— 计划可单测，执行集中在 syncSeeds。
 * 🔴 同步失败不阻断启动：记 error 后降级为"积木列表为空"，可运维介入。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Op } from 'sequelize';
import { getModel } from '../../../framework/persistence/db/index.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.vault.seed');

/** 种子文件位置（相对本文件） */
const SEED_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../seed/blocks.seed.json');

/** 参与 hash 的字段（与管理员可编辑的数据契约字段一致；排除 enabled/sortOrder 等非契约展示项） */
const HASH_FIELDS = [
  'code',
  'name',
  'description',
  'groupId',
  'fieldSchema',
  'fileSlots',
  'specPrompt',
  'sampleValues',
  'version',
  'protocol'
];

/**
 * 稳定序列化：对象键排序，保证同内容不同书写顺序得到同一 hash
 * @param {unknown} value 任意 JSON 值
 * @returns {string} 稳定序列化串
 */
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

/**
 * 计算种子内容哈希
 * @param {object} entry 单条种子积木
 * @returns {string} sha256 十六进制
 */
function computeSeedHash(entry) {
  const picked = {};
  for (const key of HASH_FIELDS) {
    if (entry[key] !== undefined) picked[key] = entry[key];
  }
  return crypto.createHash('sha256').update(stableStringify(picked)).digest('hex');
}

function parseJsonValue(value, fallback) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i += 1) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return fallback;
    }
  }
  if (Array.isArray(fallback)) return Array.isArray(cur) ? cur : fallback;
  if (cur && typeof cur === 'object' && !Array.isArray(cur)) return cur;
  return fallback;
}

/**
 * DB 行 → 参与 hash 的契约片段（与种子条目同形）
 *
 * raw 查询下 JSON 列可能是字符串、列名可能是 camelCase / snake_case，这里统一归一。
 * @param {object} row vault_blocks 行
 * @returns {object} 契约字段
 */
function rowContract(row) {
  return {
    code: String(row?.code || ''),
    name: String(row?.name || ''),
    description: String(row?.description ?? ''),
    groupId: String(row?.groupId ?? row?.group_id ?? 'other'),
    fieldSchema: parseJsonValue(row?.fieldSchema ?? row?.field_schema, []),
    fileSlots: parseJsonValue(row?.fileSlots ?? row?.file_slots, []),
    specPrompt: String(row?.specPrompt ?? row?.spec_prompt ?? ''),
    sampleValues:
      (row?.sampleValues ?? row?.sample_values) == null
        ? null
        : parseJsonValue(row?.sampleValues ?? row?.sample_values, {}),
    version: Number(row?.version) || 1,
    protocol: Number(row?.protocol) || 1
  };
}

/**
 * 计算 DB 行当前内容的契约哈希（用来判断管理员是否改过）
 * @param {object} row vault_blocks 行
 * @returns {string} sha256 十六进制
 */
function computeRowHash(row) {
  return computeSeedHash(rowContract(row));
}

/**
 * 生成同步计划（纯函数，便于单测）
 *
 * 判据（修正 2026-12-15）：`seed_hash` 记录的是**上次同步落库的种子哈希**，
 * 因此「管理员改过」的判据是 **DB 当前内容哈希 ≠ seed_hash**，而不是
 * 「新种子哈希 ≠ seed_hash」（后者在种子升级时会把正常更新误判成管理员改过而永久跳过）。
 *   · DB 无此 code → insert
 *   · DB 内容哈希 === seed_hash（未被改过）→ 用新种子覆盖更新（种子升级可生效）
 *   · DB 内容哈希 ≠ seed_hash（管理员改过）→ 保留 DB 值
 *
 * @param {{seed: object[], existing: object[], referencedCodes?: Set<string>}} params
 *        seed=种子条目；existing=DB 现有 builtin 行；referencedCodes=被 template_blocks 引用的 code
 * @returns {{inserts: object[], updates: object[], skips: object[], softDeletes: object[]}} 计划
 */
function planSync({ seed = [], existing = [], referencedCodes = new Set() }) {
  const byCode = new Map(existing.map(row => [String(row.code), row]));
  const seedCodes = new Set(seed.map(e => String(e.code)));
  const now = new Date().toISOString();

  const inserts = [];
  const updates = [];
  const skips = [];
  const softDeletes = [];

  for (const entry of seed) {
    const code = String(entry.code);
    const hash = computeSeedHash(entry);
    const row = byCode.get(code);
    if (!row) {
      inserts.push({ ...entry, seedHash: hash });
      continue;
    }
    const rowHash = computeRowHash(row);
    if (row.seedHash && rowHash !== String(row.seedHash)) {
      // 管理员改过：保留 DB 值，不覆盖、不改 hash（§3.3）
      skips.push({ code, reason: 'modified_by_admin', dbHash: rowHash, seedHash: hash });
      continue;
    }
    // 未被改过：用种子覆盖更新（跟随版本升级）
    updates.push({ code, patch: { ...entry, seedHash: hash, deletedAt: null } });
  }

  // 种子里已删除、DB 仍有 builtin 行 → 软删
  for (const row of existing) {
    const code = String(row.code);
    if (seedCodes.has(code) || row.deletedAt) continue;
    softDeletes.push({
      code,
      patch: {
        deletedAt: new Date(now),
        enabled: false
      },
      referenced: referencedCodes.has(code)
    });
  }

  return { inserts, updates, skips, softDeletes };
}

/**
 * 读种子文件
 * @param {string} [file] 种子文件路径（测试可注入）
 * @returns {object[]} 种子条目
 */
function loadSeed(file = SEED_FILE) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(raw.blocks)) throw new Error('种子文件格式错误：缺少 blocks 数组');
  return raw.blocks;
}

/**
 * 执行同步（事务包裹）
 *
 * @param {{file?: string}} [options] file=种子文件（缺省用内置路径）
 * @returns {Promise<{inserted: number, updated: number, skipped: number, softDeleted: number}>} 统计
 */
async function syncSeeds({ file = SEED_FILE } = {}) {
  const seed = loadSeed(file);
  const VaultBlock = getModel('VaultBlock');

  // 现有 builtin 行（含软删的，避免对已软删行重复插入）
  const existing = await VaultBlock.findAll({ where: { source: 'builtin' }, raw: true });
  // 被模板引用的 code（引用了就只软删标记，不级联）
  let referencedCodes = new Set();
  try {
    const TemplateBlock = getModel('VaultTemplateBlock');
    if (TemplateBlock) {
      const ids = [...new Set(existing.map(r => Number(r.id)).filter(Boolean))];
      if (ids.length > 0) {
        const refs = await TemplateBlock.findAll({
          where: { blockId: { [Op.in]: ids } },
          attributes: ['blockId'],
          raw: true
        });
        const idToCode = new Map(existing.map(r => [Number(r.id), String(r.code)]));
        referencedCodes = new Set(refs.map(r => idToCode.get(Number(r.blockId))).filter(Boolean));
      }
    }
  } catch (err) {
    log.warn('读取 template_blocks 引用失败，软删按无引用处理', { error: err?.message });
  }

  const plan = planSync({ seed, existing, referencedCodes });
  const stats = { inserted: 0, updated: 0, skipped: plan.skips.length, softDeleted: 0 };

  const transaction = await VaultBlock.sequelize.transaction();
  try {
    for (const entry of plan.inserts) {
      await VaultBlock.create(
        {
          ...entry,
          source: 'builtin',
          enabled: entry.enabled !== false,
          createdBy: null,
          updatedBy: null
        },
        { transaction }
      );
      stats.inserted += 1;
    }
    for (const { code, patch } of plan.updates) {
      await VaultBlock.update(patch, { where: { code }, transaction });
      stats.updated += 1;
    }
    for (const { code, patch } of plan.softDeletes) {
      await VaultBlock.update(patch, { where: { code }, transaction });
      stats.softDeleted += 1;
    }
    await transaction.commit();
  } catch (err) {
    await transaction.rollback();
    throw err;
  }

  for (const skip of plan.skips) {
    log.info(`⏭️ [Vault] 积木 ${skip.code} 已被管理员修改，保留 DB 值（不覆盖）`);
  }
  return stats;
}

export { SEED_FILE, HASH_FIELDS, stableStringify, computeSeedHash, computeRowHash, planSync, loadSeed, syncSeeds };
export default syncSeeds;

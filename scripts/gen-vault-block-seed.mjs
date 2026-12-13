/**
 * 从内置积木目录（src/app/vault/blocks/<code>/）一次性提取**数据契约**，
 * 生成 src/app/vault/seed/blocks.seed.json。
 *
 * 🔴 这是「迁移工具」，不是运行时代码：blocks 目录删除后本脚本不再可用，
 *    但它会留在仓库里记录「种子最初从哪来」，便于审计与追溯。
 *
 * 字段映射（见 createDocs/vault-template-block-db-design.md §1.6 / §2 / §3）：
 *   · manifest.editor.fields（非 file） → field_schema
 *       - textarea / code → text
 *       - array 补 itemType=string
 *       - 其余 type 原样保留（string/number/boolean/enum/json/object）
 *   · manifest.editor.fields（file） + manifest.accept → file_slots
 *   · prompt.md 的「## 需要填充的内容」之前部分 → spec_prompt（纯语义）
 *   · sample_values 留空（不编造，AI / 用户按需填，写入时走同一校验）
 *   · ui / renderer / display / codeHtml / display.html **不进种子**（前端注册表代码）
 *
 * 用法：node scripts/gen-vault-block-seed.mjs
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLOCKS_DIR = path.join(ROOT, 'src', 'app', 'vault', 'blocks');
const OUT_FILE = path.join(ROOT, 'src', 'app', 'vault', 'seed', 'blocks.seed.json');

/** 旧 type → 新 type（闭集见设计 §2.1） */
const TYPE_MAP = new Map([
  ['textarea', 'text'],
  ['code', 'text']
]);

/** field_schema 允许保留的附加键（白名单，防 manifest 里的 UI 字段漏进种子） */
const FIELD_KEYS = new Set([
  'key',
  'type',
  'label',
  'hint',
  'required',
  'maxLength',
  'values',
  'itemType',
  'fields',
  'multiple',
  'searchable'
]);

function mapType(old) {
  return TYPE_MAP.get(old) || old;
}

/** editor.fields → field_schema（只留非 file 字段） */
function toFieldSchema(fields) {
  return (fields || [])
    .filter(f => f && f.type !== 'file')
    .map(f => {
      const out = {};
      for (const k of FIELD_KEYS) {
        if (Object.prototype.hasOwnProperty.call(f, k)) out[k] = f[k];
      }
      out.type = mapType(out.type);
      if (out.type === 'array' && !out.itemType) out.itemType = 'string';
      return out;
    });
}

/** editor.fields 的 file 字段 + accept → file_slots */
function toFileSlots(manifest, fields) {
  const fileFields = (fields || []).filter(f => f && f.type === 'file');
  if (fileFields.length > 0) {
    return fileFields.map(f => ({
      slot: String(f.key || 'files').slice(0, 32),
      accept: String(manifest.accept || '').slice(0, 500),
      multiple: f.multiple !== false,
      required: f.required === true
    }));
  }
  // 没有 file 字段但声明了 accept（如 code-snippet 的源码文件）→ 单个默认槽
  const accept = String(manifest.accept || '').trim();
  if (accept) {
    return [{ slot: 'files', accept: accept.slice(0, 500), multiple: true, required: false }];
  }
  return [];
}

/** prompt.md → spec_prompt：只取「## 需要填充的内容」之前的语义段 */
function toSpecPrompt(text) {
  const cut = text.indexOf('## 需要填充的内容');
  const semantic = (cut >= 0 ? text.slice(0, cut) : text).trim();
  // spec_prompt 禁内嵌字段清单/JSON 示例（设计 §2.5 红线），这里只保留开头语义段
  return semantic.slice(0, 2000);
}

function main() {
  if (!fs.existsSync(BLOCKS_DIR)) {
    console.error(`目录不存在：${BLOCKS_DIR}`);
    process.exit(1);
  }
  const entries = fs.readdirSync(BLOCKS_DIR, { withFileTypes: true })
    .filter(e => e.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));

  const blocks = [];
  for (const entry of entries) {
    const manifestPath = path.join(BLOCKS_DIR, entry.name, 'manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const code = String(manifest.code || entry.name).trim();
      const promptFile = path.join(BLOCKS_DIR, entry.name, 'prompt.md');
      const promptText = fs.existsSync(promptFile) ? fs.readFileSync(promptFile, 'utf8') : '';
      const fields = manifest.editor && Array.isArray(manifest.editor.fields) ? manifest.editor.fields : [];

      blocks.push({
        code,
        name: String(manifest.name || code).slice(0, 80),
        description: String(manifest.description || '').slice(0, 500),
        groupId: String(manifest.groupId || 'other').slice(0, 32),
        fieldSchema: toFieldSchema(fields),
        fileSlots: toFileSlots(manifest, fields),
        specPrompt: toSpecPrompt(promptText),
        sampleValues: null,
        version: Number(manifest.version) || 1,
        protocol: Number(manifest.protocol) || 1,
        sortOrder: Number(manifest.sortOrder) || 100,
        enabled: true,
        source: 'builtin'
      });
    } catch (err) {
      console.error(`跳过 ${entry.name}：${err.message}`);
    }
  }

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const seed = {
    version: 1,
    generatedBy: 'scripts/gen-vault-block-seed.mjs',
    generatedAt: new Date().toISOString().slice(0, 10),
    note: '内置积木数据契约种子；ui/renderer/display/codeHtml/display.html 不进种子（前端注册表代码）',
    blocks
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(seed, null, 2) + '\n', 'utf8');
  console.log(`已生成 ${OUT_FILE}`);
  console.log(`  积木数：${blocks.length}`);
  for (const b of blocks) {
    console.log(`  - ${b.code.padEnd(18)} fields=${b.fieldSchema.length} fileSlots=${b.fileSlots.length} specPrompt=${b.specPrompt.length}字`);
  }
}

main();

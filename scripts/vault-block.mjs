/**
 * 积木脚手架与种子同步 CLI
 *
 * 用法：
 *   node scripts/vault-block.mjs new <code> [--preset <name>]   新建积木组件包（可按预设带 fieldSchema/fileSlots 示例）并同步种子
 *   node scripts/vault-block.mjs new --list-presets             查看可用预设（blank / gallery / document / structured）
 *   node scripts/vault-block.mjs sync [--check]                 从 vault/src/blocks/<code>/manifest.json 生成 blocks.seed.json
 *
 * 新积木的完整安装链路：
 *   1. 本脚本在 vault/src/blocks/<code>/ 生成组件包并写入种子；
 *   2. 构建前端（npm run build:web，会自动同步种子）把 manifest 与 index.vue 自动注册进前端积木表；
 *   3. 后端启动时 seed-sync 把 blocks.seed.json 同步进 vault_blocks（自动安装）；
 *   4. 模板编辑页在「积木编排」里加入该积木，条目即可填写并展示。
 *
 * § manifest 只需要业务字段（code/name/description/groupId/version/protocol/sortOrder/enabled/dataContract）；
 *   index.vue 按目录自动发现；ui/renderer/editor/display/codeHtml 属旧沙箱兜底字段，Vue 组件积木不需要写。
 *
 * @author yijiu2025
 * @since 2026-12-15
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSeed, isValidBlockCode, serializeSeed } from './lib/vault-block/index.js';
import { getBlockPreset, listPresetNames } from './lib/vault-block/presets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLOCKS_DIR = path.join(ROOT, 'vault', 'src', 'blocks');
const SEED_FILE = path.join(ROOT, 'src', 'app', 'vault', 'seed', 'blocks.seed.json');

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** 读取所有积木子目录的 manifest.json（跳过索引文件与坏清单） */
function readManifests() {
  if (!fs.existsSync(BLOCKS_DIR)) return [];
  const out = [];
  for (const entry of fs.readdirSync(BLOCKS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = path.join(BLOCKS_DIR, entry.name, 'manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    const manifest = readJson(manifestPath);
    if (!manifest) {
      console.warn(`⚠️ 跳过 ${entry.name}：manifest.json 不是合法 JSON`);
      continue;
    }
    out.push(manifest);
  }
  return out;
}

function cmdSync({ check = false } = {}) {
  const manifests = readManifests();
  const existingText = fs.existsSync(SEED_FILE) ? fs.readFileSync(SEED_FILE, 'utf8') : '';
  const existingSeed = existingText ? readJson(SEED_FILE) : null;
  const nextSeed = buildSeed({ manifests, existingSeed });
  const nextText = serializeSeed(nextSeed);

  if (check) {
    if (nextText === existingText) {
      console.log(`✅ 种子与 manifest 一致（${nextSeed.blocks.length} 块积木）`);
      return 0;
    }
    console.error('❌ blocks.seed.json 与 manifest 不一致，请运行 npm run blocks:sync');
    return 1;
  }

  if (nextText !== existingText) {
    fs.mkdirSync(path.dirname(SEED_FILE), { recursive: true });
    fs.writeFileSync(SEED_FILE, nextText, 'utf8');
    console.log(`✅ 已同步种子：${path.relative(ROOT, SEED_FILE)}（${nextSeed.blocks.length} 块）`);
  } else {
    console.log(`✅ 种子已是最新（${nextSeed.blocks.length} 块）`);
  }
  for (const block of nextSeed.blocks) {
    console.log(
      `   - ${block.code.padEnd(18)} fields=${block.fieldSchema.length} fileSlots=${block.fileSlots.length} sort=${block.sortOrder}`
    );
  }
  return 0;
}

function scaffoldIndexVue(code, preset = { name: 'blank', label: '空白' }) {
  const codeLiteral = JSON.stringify(code);
  return `<script setup lang="ts">
/**
 * 新积木展示组件（脚手架 · 预设：${preset.name} ${preset.label}）
 *
 * 只读 props.ctx 里的条目数据，不请求接口、不判身份；
 * 样式统一使用主题令牌 --mauth-*，浅色/深色自适应。
 */
import { computed } from 'vue';
import type { ItemViewContext } from '@/theme/views/item';

const props = defineProps<{ ctx?: ItemViewContext }>();

const BLOCK_CODE = ${codeLiteral};
const block = computed(() => (props.ctx?.item.value?.blocks ?? []).find(item => item.code === BLOCK_CODE));
const title = computed(() => props.ctx?.item.value?.title || '未命名条目');
const summary = computed(() => props.ctx?.item.value?.summary || '');
const files = computed(() => block.value?.files ?? props.ctx?.item.value?.files ?? []);
const fields = computed(() => Object.entries((block.value?.other ?? {}) as Record<string, unknown>));

function formatValue(value: unknown): string {
  if (value == null) return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
</script>

<template>
  <section class="vb">
    <header class="vb__head">
      <h3 class="vb__title">{{ title }}</h3>
      <span class="vb__meta">{{ files.length }} 个文件 · {{ fields.length }} 个字段</span>
    </header>
    <p v-if="summary" class="vb__summary">{{ summary }}</p>
    <dl v-if="fields.length" class="vb__fields">
      <template v-for="[key, value] in fields" :key="key">
        <dt>{{ key }}</dt>
        <dd>{{ formatValue(value) }}</dd>
      </template>
    </dl>
    <p v-if="!fields.length && !files.length" class="vb__empty">暂无内容</p>
    <ul v-else-if="files.length" class="vb__list">
      <li v-for="file in files" :key="\`\${file.role}#\${file.index}\`" class="vb__item">
        {{ file.name }}
      </li>
    </ul>
  </section>
</template>

<style scoped>
.vb {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 18px 20px;
  color: var(--mauth-text);
  font-size: 13px;
  line-height: 1.5;
}
.vb__head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.vb__title { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: -0.01em; }
.vb__meta { font-size: 12px; color: var(--mauth-text-mid); white-space: nowrap; }
.vb__summary { margin: 0; color: var(--mauth-text-mid); }
.vb__fields { display: grid; grid-template-columns: minmax(90px, max-content) 1fr; gap: 6px 12px; margin: 0; padding: 10px 12px; border: 1px solid var(--mauth-border); border-radius: var(--mauth-radius-sm); }
.vb__fields dt { color: var(--mauth-text-mid); font-size: 12px; }
.vb__fields dd { margin: 0; word-break: break-word; }
.vb__empty { margin: 0; padding: 24px 12px; border: 1px dashed var(--mauth-border-strong); border-radius: var(--mauth-radius-sm); text-align: center; color: var(--mauth-text-mid); }
.vb__list { display: flex; flex-direction: column; gap: 6px; margin: 0; padding-left: 18px; }
</style>
`;
}

function scaffoldReadme(code, preset, dataContract) {
  return `# 积木 \`${code}\`

## 目录结构

\`\`\`
${code}/
  manifest.json   # 清单：名称/分组 + 数据契约（dataContract）
  index.vue       # Vue 展示组件（按目录自动发现，无需在 manifest 写路径）
  README.md       # 本文件
\`\`\`

## 当前预设：\`${preset.name}\`（${preset.label}）

生成的初始 \`dataContract\`：

\`\`\`json
${JSON.stringify(dataContract, null, 2)}
\`\`\`

按实际业务修改 \`dataContract\` 即可（字段 type 闭集与 fileSlots 约束见 \`vault/新积木开发指南.md\`）。

## 接入 / 安装步骤

1. 在 \`index.vue\` 中实现展示界面，只用 \`ctx\` 提供的数据与 \`--mauth-*\` 主题令牌。
2. 构建前端并重启后端：\`npm run build:web\` 会自动同步种子到 \`src/app/vault/seed/blocks.seed.json\`，启动时种子同步自动安装进 \`vault_blocks\`。
3. 打开「模板管理 → 模板 → 编辑」，在「积木编排」里加入 \`${code}\`，保存后新条目即可填写与展示。

## 说明

- 前端 \`vault/src/blocks/index.ts\` 会自动发现 \`src/blocks/*/manifest.json\` 与 \`index.vue\`，无需手工注册。
- 积木的增删改只改本目录与种子，不改数据库表结构；内置积木在「积木库」可停用/卸载/重新安装。
`;
}

function cmdNew(rawCode, options = {}) {
  if (options.listPresets) {
    console.log('可用预设（--preset <name>）：');
    for (const name of listPresetNames()) {
      const p = getBlockPreset(name);
      console.log(`  ${name.padEnd(12)} ${p.label} — ${p.description}`);
    }
    return 0;
  }
  const code = String(rawCode || '').trim();
  if (!isValidBlockCode(code)) {
    console.error('❌ 积木编码只能是小写字母/数字/短横线，且以字母或数字开头（2-64 位）');
    console.error(`   提示：--preset 可选 ${listPresetNames().join(' / ')}（--list-presets 查看说明）`);
    return 1;
  }
  const presetName = String(options.preset || 'blank').trim();
  const preset = getBlockPreset(presetName);
  if (!preset) {
    console.error(`❌ 未知预设 "${presetName}"，可选：${listPresetNames().join(' / ')}`);
    return 1;
  }
  const dir = path.join(BLOCKS_DIR, code);
  if (fs.existsSync(dir)) {
    console.error(`❌ 目录已存在：${path.relative(ROOT, dir)}`);
    return 1;
  }
  const name = String(options.name || code).trim().slice(0, 80);
  const description = String(options.description || preset.description || '自定义积木：展示条目中的相关内容').slice(0, 500);
  const groupId = String(options.group || preset.groupId || 'other').trim();
  const manifest = {
    code,
    name,
    description,
    groupId,
    version: 1,
    protocol: 1,
    sortOrder: preset.sortOrder || 100,
    enabled: true,
    dataContract: preset.dataContract
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(dir, 'index.vue'), scaffoldIndexVue(code, preset), 'utf8');
  fs.writeFileSync(path.join(dir, 'README.md'), scaffoldReadme(code, preset, preset.dataContract), 'utf8');

  console.log(`✅ 已创建积木组件包：${path.relative(ROOT, dir)}（预设 ${preset.name} · ${preset.label}）`);
  console.log(`   - manifest.json / index.vue / README.md（fields=${preset.dataContract.fieldSchema.length} fileSlots=${preset.dataContract.fileSlots.length}）`);
  const syncCode = cmdSync({ check: false });
  if (syncCode !== 0) return syncCode;
  console.log('');
  console.log('下一步：');
  console.log('  1) 按业务调整 manifest.json 的 dataContract 与 index.vue 展示组件');
  console.log('  2) 运行 npm run build:web（会自动同步种子）并重启后端完成安装');
  console.log(`  3) 到「模板管理 → 模板 → 编辑」把 ${code} 加入「积木编排」`);
  return 0;
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const options = { check: false };
  const positional = [];
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--check') options.check = true;
    else if (arg === '--list-presets') options.listPresets = true;
    else if (arg === '--preset') options.preset = rest[++i];
    else if (arg === '--name') options.name = rest[++i];
    else if (arg === '--description') options.description = rest[++i];
    else if (arg === '--group') options.group = rest[++i];
    else positional.push(arg);
  }
  return { cmd, positional, options };
}

function main() {
  const { cmd, positional, options } = parseArgs(process.argv.slice(2));
  if (cmd === 'sync') process.exitCode = cmdSync({ check: options.check });
  else if (cmd === 'new') process.exitCode = cmdNew(positional[0], options);
  else {
    console.error(
      '用法：node scripts/vault-block.mjs <sync [--check] | new <code> [--preset blank|gallery|document|structured] [--name 名称] [--group 分组] | new --list-presets>'
    );
    process.exitCode = 1;
  }
}

main();

/**
 * 藏宝阁（vault）应用包打包器
 *
 * ── 它做四件事 ──
 * 1. 按 `src/framework/security/app-import/zip.js` 的**同一套规则**收集文件
 *    （直接调 `classifyEntry()`，不另写一份白名单 —— 两份白名单必然漂移）；
 * 2. 生成 `manifest.json` 并写出 ZIP；
 * 3. 用服务端的 `readBundleEntries` + `checkManifest` + `checkFiles` **回读自检**。
 *    打包工具自己都不信自己产出的包，就没人在信了。
 * 4. 带 `--sign` 时：签名 → 把 sig.json **嵌进包根** → 再用服务端 `verifyBundle`
 *    复验一遍。只产边车 sig.json 的包导不进去（导入侧只认包内根目录那一份）。
 *
 * ── 为什么源码在 src/ 而不是独立目录 ──
 * 导入包的 `app/` `models/` `migrations/` 只收 `.js` / `.json`，`.md` 文档与 `.vue`
 * 源码进不了包；而且模型加载是纯扫描 `src/models/`（`db/models.js` 的 walk()），
 * 应用发现扫的是 `src/app/`。把源码放到 `bundles/` 会让 eslint / typecheck /
 * 应用发现 / 权限注册全部失灵。所以：**源码留在常规位置，zip 只是发布产物**。
 *
 * ── 用法 ──
 *   node scripts/vault-pack.mjs
 *   node scripts/vault-pack.mjs --web webapps/vault --out dist-bundles
 *   APP_SIGN_KEY_PASSPHRASE='...' node scripts/vault-pack.mjs --sign --key ~/app-signing-key.pem
 *
 * 签名口令**只从环境变量或 --passphrase-file 读**，不接受命令行明文（见 app-bundle-sign.mjs）。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createZip } from '../src/framework/security/app-import/zip-writer.js';
import {
  classifyEntry,
  readBundleEntries,
  DEFAULT_ZIP_LIMITS,
  normalizeExtraFiles
} from '../src/framework/security/app-import/zip.js';
import { checkManifest, checkFiles, verifyBundle } from '../src/framework/security/app-import/verify.js';
import { getVerifierConfig } from '../src/framework/security/app-import/key-store.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 包内目录 ← 仓库目录 的映射（与 app-import.service.js 的 buildGroups 互逆） */
const GROUPS = Object.freeze([
  { key: 'app', from: 'src/app/vault', to: 'app/vault' },
  { key: 'models', from: 'src/models/vault', to: 'models/vault' },
  { key: 'migrations', from: 'migrations/vault', to: 'migrations/vault' },
  { key: 'api', from: 'src/api/vault', to: 'api/vault' },
  { key: 'web', from: 'webapps/vault', to: 'web/vault' }
]);

/**
 * 不入包的路径判据
 *
 * `.md` / `.map` 不在通用 ZIP 白名单里，但**显式列出来**是为了让跳过是"决定"而不是
 * "碰巧被拒"：报告里会打印跳过清单，避免有人加了文档却发现它静默消失。
 *
 * 🔴 功能数据例外由**被签名的 manifest.extraFiles** 提供，打包器不硬编码任何 app 名。
 *    `rel` 是仓库内相对路径（如 `blocks/layout-structure/prompt.md`），而 extraFiles
 *    规则是包内路径（如 `app/vault/blocks/*`）；这里按"文件名 + 末两级目录"匹配，
 *    最终是否入包仍以服务端的 `classifyEntry(name, extraFiles)` 为权威。
 *
 * @param {string} rel 仓库内相对路径
 * @param {Array<{path: string[], names: string[]}>} extraFiles 已归一化的额外白名单规则
 * @returns {string} 跳过原因；空串表示不跳过
 */
function skipReason(rel, extraFiles = []) {
  const segments = rel.split('/');
  if (segments.includes('__tests__')) return '测试目录';
  if (segments.includes('node_modules')) return '依赖目录';
  /* 命中 manifest 声明的额外白名单文件名 → 功能数据，随包分发 */
  const extraNames = new Set(extraFiles.flatMap(rule => rule.names));
  if (extraNames.has(segments[segments.length - 1])) return '';
  if (rel.endsWith('.md')) return '文档（ZIP 白名单外）';
  if (rel.endsWith('.map')) return 'sourcemap（不随包分发）';
  if (segments.some(s => s === '.DS_Store' || s === 'Thumbs.db')) return '系统垃圾文件';
  return '';
}

/**
 * 递归列出目录下全部文件（相对路径，正斜杠）
 *
 * @param {string} dir 绝对目录
 * @param {string} [prefix] 相对前缀
 * @returns {string[]} 相对路径列表
 */
function walk(dir, prefix = '') {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${item.name}` : item.name;
    const full = path.join(dir, item.name);
    if (item.isDirectory()) out.push(...walk(full, rel));
    else if (item.isFile()) out.push(rel);
  }
  return out;
}

/**
 * 收集一个分组的条目
 *
 * @param {object} group 分组定义
 * @param {object[]} entries 输出条目
 * @param {object[]} skipped 跳过清单
 * @param {Array<{path: string[], names: string[]}>} extraFiles manifest 声明的额外白名单
 * @returns {void}
 */
function collectGroup(group, entries, skipped, extraFiles = []) {
  const root = path.join(REPO_ROOT, group.from);
  if (!fs.existsSync(root)) {
    skipped.push({ name: group.from, reason: '目录不存在' });
    return;
  }
  for (const rel of walk(root)) {
    const reason = skipReason(rel, extraFiles);
    if (reason) {
      skipped.push({ name: `${group.from}/${rel}`, reason });
      continue;
    }
    const name = `${group.to}/${rel}`;
    /*
     * 🔴 用服务端的 classifyEntry 校验，而不是自己写一套正则。
     *    两套白名单必然漂移，而漂移的表现是"打出来的包导不进去"。
     *    额外白名单同样来自被签名的 manifest —— 框架零 app 知识。
     */
    const classified = classifyEntry(name, extraFiles);
    if (classified.error) {
      skipped.push({ name: `${group.from}/${rel}`, reason: classified.error });
      continue;
    }
    entries.push({ name, data: fs.readFileSync(path.join(root, rel)) });
  }
}

/**
 * 解析命令行参数
 *
 * @param {string[]} argv 参数
 * @returns {object} 选项
 */
function parseArgs(argv) {
  const result = { web: 'webapps/vault', out: 'dist-bundles', sign: false, key: '', passphraseFile: '' };
  const flags = { '--web': 'web', '--out': 'out', '--key': 'key', '--passphrase-file': 'passphraseFile' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--sign') {
      result.sign = true;
      continue;
    }
    const eq = arg.indexOf('=');
    const bare = eq > 0 ? arg.slice(0, eq) : arg;
    if (flags[bare]) {
      const value = eq > 0 ? arg.slice(eq + 1) : argv[i + 1] || '';
      if (eq < 0) i += 1;
      result[flags[bare]] = value;
      continue;
    }
    throw new Error(`未知参数: ${arg}`);
  }
  if (result.sign && !result.key) throw new Error('--sign 必须同时给 --key <private.pem>');
  return result;
}

/**
 * 格式化字节数
 *
 * @param {number} bytes 字节
 * @returns {string} 人类可读
 */
function human(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/**
 * 把 sig.json 放进包根目录并重写 ZIP
 *
 * 🔴 边车文件不算数：导入侧是 `parseRootFile(entries, 'sig.json', …)`，读的是
 *    **包内根目录**的那一份。只产出 `vault-1.0.0.sig.json` 而 zip 里没有它，
 *    导入会直接卡在「INVALID_BUNDLE:缺少 sig.json」—— 签名等于白签。
 *
 * 🔴 反过来也安全：摘要算的是「排除 sig.json 自身」的内容摘要
 *    （`computeBundleHash`），所以先签、再把 sig 塞进 zip 既不会改变摘要，
 *    也不会出现"签了 zip、zip 又变了"的死循环。
 *
 * @param {string} zipPath 已写出的未签名 ZIP
 * @param {string} sigPath 边车 sig.json
 * @returns {Promise<number>} 重写后的 ZIP 字节数
 */
async function embedSignature(zipPath, sigPath) {
  const read = await readBundleEntries(fs.readFileSync(zipPath));
  if (read.errors.length > 0) throw new Error(`嵌入签名前回读失败: ${read.errors[0]}`);
  const entries = read.entries.filter(e => e.name !== 'sig.json').map(e => ({ name: e.name, data: e.buffer }));
  entries.push({ name: 'sig.json', data: fs.readFileSync(sigPath) });
  if (entries.length > DEFAULT_ZIP_LIMITS.maxFiles) {
    throw new Error(`加上 sig.json 后文件数 ${entries.length} 超过上限 ${DEFAULT_ZIP_LIMITS.maxFiles}`);
  }
  const buffer = createZip(entries);
  fs.writeFileSync(zipPath, buffer);
  return buffer.length;
}

/**
 * 主流程
 *
 * @param {string[]} argv 参数
 * @returns {Promise<void>}
 */
async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  /* manifest 的单一来源是 src/app/<id>/manifest.json；不要维护第二份 vault-bundle.json */
  const bundle = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'src/app/vault/manifest.json'), 'utf8')
  );

  /* 前端产物目录可覆盖：CI 里可能构建到别处再拷过来 */
  const groups = GROUPS.map(g => (g.key === 'web' ? { ...g, from: args.web } : g));
  /* 额外白名单来自被签名的 manifest —— 打包器不硬编码任何 app 的功能数据规则 */
  const extraFiles = normalizeExtraFiles(bundle.extraFiles);
  const entries = [];
  const skipped = [];
  for (const group of groups) collectGroup(group, entries, skipped, extraFiles);

  const webCount = entries.filter(e => e.name.startsWith('web/')).length;
  if (webCount === 0) {
    throw new Error(
      `前端产物为空（${args.web}）。先跑前端构建：cd vault && npx vite build --outDir ../webapps/vault --emptyOutDir`
    );
  }

  const manifest = {
    appId: bundle.appId,
    name: bundle.name,
    version: bundle.version,
    builtin: false,
    dependsOn: bundle.dependsOn || [],
    apiSystems: bundle.apiSystems || [],
    ...(bundle.web ? { web: bundle.web } : {}),
    /* 归一化后的功能数据白名单随包签名，导入侧据此放行 */
    ...(extraFiles.length ? { extraFiles } : {})
  };
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;

  /* 先校验 manifest 本身：checkManifest 是服务端同一个函数 */
  const manifestCheck = checkManifest(JSON.parse(manifestText));
  if (!manifestCheck.ok) throw new Error(`manifest 不合法: ${manifestCheck.errors.join('; ')}`);

  entries.push({ name: 'manifest.json', data: Buffer.from(manifestText, 'utf8') });

  const totalBytes = entries.reduce((sum, e) => sum + e.data.length, 0);
  const oversized = entries.filter(e => e.data.length > DEFAULT_ZIP_LIMITS.maxFileBytes);
  if (entries.length > DEFAULT_ZIP_LIMITS.maxFiles) {
    throw new Error(`文件数 ${entries.length} 超过上限 ${DEFAULT_ZIP_LIMITS.maxFiles}（zip.js DEFAULT_ZIP_LIMITS）`);
  }
  if (totalBytes > DEFAULT_ZIP_LIMITS.maxTotalBytes) {
    throw new Error(`解压后总体积 ${human(totalBytes)} 超过上限 ${human(DEFAULT_ZIP_LIMITS.maxTotalBytes)}`);
  }
  if (oversized.length > 0) {
    const list = oversized.map(e => `${e.name} (${human(e.data.length)})`).join(', ');
    throw new Error(`单文件超过 ${human(DEFAULT_ZIP_LIMITS.maxFileBytes)} 上限: ${list}`);
  }

  const zipBuffer = createZip(entries);

  /* 回读自检：用服务端解析器把刚写出的包再读一遍 */
  const read = await readBundleEntries(zipBuffer);
  if (read.errors.length > 0) throw new Error(`自检失败（结构）: ${read.errors[0]}`);
  const checked = checkManifest(JSON.parse(read.entries.find(e => e.name === 'manifest.json').buffer.toString('utf8')));
  if (!checked.ok) throw new Error(`自检失败（manifest）: ${checked.errors[0]}`);
  const fileCheck = checkFiles(checked.manifest, read.entries);
  if (fileCheck.errors.length > 0) throw new Error(`自检失败（归属）: ${fileCheck.errors[0]}`);

  const outDir = path.resolve(REPO_ROOT, args.out);
  fs.mkdirSync(outDir, { recursive: true });
  const zipPath = path.join(outDir, `${bundle.appId}-${bundle.version}.zip`);
  fs.writeFileSync(zipPath, zipBuffer);

  const report = {
    zip: zipPath,
    files: entries.length,
    uncompressed: human(totalBytes),
    compressed: human(zipBuffer.length),
    limits: `${entries.length}/${DEFAULT_ZIP_LIMITS.maxFiles} 文件 · ${human(totalBytes)}/${human(DEFAULT_ZIP_LIMITS.maxTotalBytes)}`,
    largest: [...entries]
      .sort((a, b) => b.data.length - a.data.length)
      .slice(0, 5)
      .map(e => `${e.name} ${human(e.data.length)}`),
    warnings: [...checked.warnings, ...fileCheck.warnings],
    skipped: skipped.length
  };

  process.stdout.write(`已打包 ${path.relative(REPO_ROOT, zipPath)}\n`);
  process.stdout.write(`  ${report.files} 个文件 · ${report.uncompressed} → ${report.compressed}\n`);
  process.stdout.write(`  容量占用 ${report.limits}\n`);
  for (const item of report.largest) process.stdout.write(`  最大: ${item}\n`);
  for (const warning of report.warnings) process.stdout.write(`  ⚠️  ${warning}\n`);
  if (skipped.length > 0) {
    process.stdout.write(`  跳过 ${skipped.length} 项:\n`);
    for (const item of skipped.slice(0, 20)) process.stdout.write(`    - ${item.name}（${item.reason}）\n`);
    if (skipped.length > 20) process.stdout.write(`    …另有 ${skipped.length - 20} 项\n`);
  }

  if (args.sign) {
    const sigPath = path.join(outDir, `${bundle.appId}-${bundle.version}.sig.json`);
    const signArgs = [
      path.join(REPO_ROOT, 'scripts/app-bundle-sign.mjs'),
      zipPath,
      '--key',
      path.resolve(args.key),
      '--out',
      sigPath
    ];
    if (args.passphraseFile) signArgs.push('--passphrase-file', path.resolve(args.passphraseFile));
    const result = spawnSync(process.execPath, signArgs, { cwd: REPO_ROOT, stdio: 'inherit' });
    if (result.status !== 0) throw new Error('签名失败');
    process.stdout.write(`已签名 ${path.relative(REPO_ROOT, sigPath)}\n`);

    /* 边车 → 包内。没这一步，导入侧读不到 sig.json，整个签名白做。 */
    const signedBytes = await embedSignature(zipPath, sigPath);
    const verified = await verifyBundle(fs.readFileSync(zipPath), { publicKeys: getVerifierConfig({ repoRoot: REPO_ROOT }) });
    if (!verified.ok) throw new Error(`签名后自检失败: ${verified.errors[0]}`);
    process.stdout.write(`  已把 sig.json 嵌入包根，重写后 ${human(signedBytes)}\n`);
    process.stdout.write(`  ✓ 验签通过 keyId=${verified.signature.keyId}（用服务端 verifyBundle 复验）\n`);
  } else {
    process.stdout.write('未签名：缺少 sig.json，导入会被「INVALID_BUNDLE」拒绝。加 --sign --key <private.pem>。\n');
  }
}

main().catch(err => {
  process.stderr.write(`打包失败: ${err.message}\n`);
  process.exitCode = 1;
});

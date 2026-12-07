/**
 * 应用包签名工具（发布方使用）
 *
 * 用法：
 *   node scripts/app-bundle-sign.mjs <zip> --key <private.pem> --out <sig.json> [--key-id <id>]
 *   APP_SIGN_KEY_PASSPHRASE='...' node scripts/app-bundle-sign.mjs <zip> --key ... --out ...
 *   node scripts/app-bundle-sign.mjs <zip> --key ... --out ... --passphrase-file ./.pass
 *
 * appId / version 从包内 manifest.json 读取，sha256 针对整个 zip 计算；
 * 产出的 sig.json 与 zip 一起交付，平台侧用对应公钥验签。
 *
 * ── 口令从哪来 ──
 * 平台下发的私钥是**口令加密**的 PEM（`BEGIN ENCRYPTED PRIVATE KEY`）。
 * 口令的三个来源，按优先级：
 *   1. `--passphrase-file <path>`（CI 里用挂载的 secret 文件，最可控）
 *   2. 环境变量 `APP_SIGN_KEY_PASSPHRASE`（CI secret 的标准用法，无人值守可用）
 *   3. 都没有 → 直接报错并说明缺什么
 *
 * 🔴 刻意**不提供** `--passphrase <明文>`：命令行参数会进 shell history、
 *    进 `ps` 输出、进 CI 的日志。把口令写进命令行的那一刻，它就比私钥更容易泄露。
 */
import fs from 'node:fs';
import path from 'node:path';
import { readBundleEntries, computeBundleHash } from '../src/framework/security/app-import/zip.js';
import { checkManifest } from '../src/framework/security/app-import/verify.js';
import {
  signBundle,
  publicKeyId,
  resolvePrivateKey,
  ENCRYPTED_PEM_MARKER
} from '../src/framework/security/app-import/signature.js';

/** 口令环境变量名（CI 里配这个 secret 即可） */
const PASSPHRASE_ENV = 'APP_SIGN_KEY_PASSPHRASE';

/** 帮助文本 */
const USAGE = [
  '用法: node scripts/app-bundle-sign.mjs <zip> --key <private.pem> --out <sig.json> [选项]',
  '',
  '选项:',
  '  --key <path>              私钥 PEM（平台生成时一次性下发的那把）',
  '  --out <path>              输出的 sig.json 路径',
  '  --key-id <id>             覆盖自动计算的密钥标识（一般不需要）',
  `  --passphrase-file <path>  从文件读私钥口令（优先级高于 ${PASSPHRASE_ENV}）`,
  '  --help                    显示本帮助',
  '',
  `私钥口令也可以放在环境变量 ${PASSPHRASE_ENV} 里（CI 的推荐做法）。`,
  '出于防泄露考虑，本工具不接受把口令直接写在命令行参数上。'
].join('\n');

/**
 * 解析命令行参数
 *
 * @param {string[]} argv 命令行参数
 * @returns {{zip:string, key:string, out:string, keyId:string|null, passphraseFile:string|null}} 选项
 */
function parseArgs(argv) {
  const result = { zip: '', key: '', out: '', keyId: null, passphraseFile: null };
  const flags = { '--key': 'key', '--out': 'out', '--key-id': 'keyId', '--passphrase-file': 'passphraseFile' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const eq = arg.indexOf('=');
    const bare = eq > 0 ? arg.slice(0, eq) : arg;

    if (flags[bare]) {
      const value = eq > 0 ? arg.slice(eq + 1) : argv[i + 1] || '';
      if (eq < 0) i += 1;
      result[flags[bare]] = value;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      process.stdout.write(`${USAGE}\n`);
      process.exit(0);
    }
    /*
     * 明确拒绝把口令写在命令行上，并给出替代写法。
     * 不做成"允许但警告"：只要允许，它就会成为最常见的那一种用法。
     */
    if (arg === '--passphrase' || arg.startsWith('--passphrase=')) {
      throw new Error(`出于安全考虑不接受命令行口令，请改用 --passphrase-file 或环境变量 ${PASSPHRASE_ENV}`);
    }
    if (arg.startsWith('--')) throw new Error(`未知参数: ${arg}（--help 看用法）`);
    if (!result.zip) result.zip = arg;
    else throw new Error(`多余的位置参数: ${arg}`);
  }
  if (!result.zip || !result.key || !result.out) {
    throw new Error('必须提供 <zip>、--key <private.pem> 与 --out <sig.json>');
  }
  return result;
}

/**
 * 取私钥口令
 *
 * 只剥掉**一个**行尾换行：口令本身可能含空格，不能 `.trim()` 掉全部空白，
 * 否则「文件里写对了、程序读到的是别的串」会变成一次极难查的签名失败。
 *
 * @param {string|null} passphraseFile --passphrase-file 的值
 * @returns {string} 口令；没有则空串
 */
function readPassphrase(passphraseFile) {
  if (passphraseFile) {
    const raw = fs.readFileSync(path.resolve(passphraseFile), 'utf8');
    return raw.replace(/\r?\n$/, '');
  }
  return process.env[PASSPHRASE_ENV] || '';
}

/**
 * CLI 入口
 *
 * @param {string[]} argv 命令行参数
 * @returns {Promise<void>}
 */
async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const zipPath = path.resolve(args.zip);
  const buffer = fs.readFileSync(zipPath);
  const read = await readBundleEntries(buffer);
  if (read.errors.length > 0) throw new Error(read.errors[0]);
  const manifestEntries = read.entries.filter(entry => entry.kind === 'root' && entry.name === 'manifest.json');
  if (manifestEntries.length !== 1) throw new Error('包内必须恰好有一个 manifest.json');
  const checked = checkManifest(JSON.parse(manifestEntries[0].buffer.toString('utf8')));
  if (!checked.ok) throw new Error(checked.errors[0]);

  const privatePem = fs.readFileSync(path.resolve(args.key), 'utf8');
  const passphrase = readPassphrase(args.passphraseFile);

  /*
   * 明文私钥要提示一句：它仍然能用（向后兼容平台早期下发的密钥），
   * 但用户很可能不知道自己手上这把是没有口令保护的 —— 这正是要让他去轮换的理由。
   */
  if (!privatePem.includes(ENCRYPTED_PEM_MARKER)) {
    process.stderr.write(
      `⚠️  这把私钥没有口令保护（明文 PEM）：文件被拷走就等于私钥泄露。建议去平台「应用签名密钥」页生成一把新的。\n`
    );
  }

  // 先解出私钥对象：加密 PEM 时必须先过口令，keyId 才能从它派生出来
  const privateKey = resolvePrivateKey(privatePem, passphrase);
  const keyId = args.keyId || publicKeyId(privateKey);
  const sha256 = computeBundleHash(read.entries);
  const sig = signBundle({
    appId: checked.manifest.appId,
    version: checked.manifest.version,
    sha256,
    privateKey,
    keyId
  });
  const out = path.resolve(args.out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(sig, null, 2)}\n`, 'utf8');
  process.stdout.write(
    `已签名 ${path.basename(zipPath)} → ${out} (keyId=${keyId}, appId=${sig.appId}, version=${sig.version})\n`
  );
}

main().catch(err => {
  process.stderr.write(`签名失败: ${err.message}\n`);
  process.exitCode = 1;
});

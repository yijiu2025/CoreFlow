/**
 * 应用包签名工具（发布方使用）
 *
 * 用法：node scripts/app-bundle-sign.mjs <zip> --key <private.pem> --out <sig.json> [--key-id <id>]
 *
 * appId / version 从包内 manifest.json 读取，sha256 针对整个 zip 计算；
 * 产出的 sig.json 与 zip 一起交付，平台侧用对应公钥验签。
 */
import fs from 'node:fs';
import path from 'node:path';
import { readBundleEntries, computeBundleHash } from '../src/framework/security/app-import/zip.js';
import { checkManifest } from '../src/framework/security/app-import/verify.js';
import { signBundle, publicKeyId } from '../src/framework/security/app-import/signature.js';

/**
 * 解析命令行参数
 *
 * @param {string[]} argv 命令行参数
 * @returns {{zip:string, key:string, out:string, keyId:string|null}} 选项
 */
function parseArgs(argv) {
  const result = { zip: '', key: '', out: '', keyId: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--key' || arg === '--out' || arg === '--key-id') {
      const field = arg.slice(2);
      result[field === 'key-id' ? 'keyId' : field] = argv[i + 1] || '';
      i += 1;
    } else if (arg.startsWith('--key=')) {
      result.key = arg.slice('--key='.length);
    } else if (arg.startsWith('--out=')) {
      result.out = arg.slice('--out='.length);
    } else if (arg.startsWith('--key-id=')) {
      result.keyId = arg.slice('--key-id='.length);
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write('用法: node scripts/app-bundle-sign.mjs <zip> --key <private.pem> --out <sig.json> [--key-id <id>]\n');
      process.exit(0);
    } else if (arg.startsWith('--')) {
      throw new Error(`未知参数: ${arg}`);
    } else if (!result.zip) {
      result.zip = arg;
    } else {
      throw new Error(`多余的位置参数: ${arg}`);
    }
  }
  if (!result.zip || !result.key || !result.out) {
    throw new Error('必须提供 <zip>、--key <private.pem> 与 --out <sig.json>');
  }
  return result;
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

  const privateKey = fs.readFileSync(path.resolve(args.key), 'utf8');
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
  process.stdout.write(`已签名 ${path.basename(zipPath)} → ${out} (keyId=${keyId}, appId=${sig.appId}, version=${sig.version})\n`);
}

main().catch(err => {
  process.stderr.write(`签名失败: ${err.message}\n`);
  process.exitCode = 1;
});

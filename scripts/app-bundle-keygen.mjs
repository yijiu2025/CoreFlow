/**
 * 应用包签名密钥对生成器
 *
 * 用法：node scripts/app-bundle-keygen.mjs --out <目录>
 *
 * 产出 public.pem（平台侧配置）+ private.pem（发布方离线保管，绝不入库）。
 * 同时打印 keyId 与可直接粘进 app-import-public-keys.json 的配置片段。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { publicKeyId } from '../src/framework/security/app-import/signature.js';

/**
 * 解析 --out <dir> / --out=<dir>
 *
 * @param {string[]} argv 命令行参数
 * @returns {{out:string}} 选项
 */
function parseArgs(argv) {
  let out = path.resolve('app-import-keys');
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out') {
      out = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--out=')) {
      out = arg.slice('--out='.length);
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write('用法: node scripts/app-bundle-keygen.mjs --out <目录>\n');
      process.exit(0);
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  if (!out) throw new Error('--out 需要一个目录');
  return { out: path.resolve(out) };
}

/**
 * CLI 入口
 *
 * @param {string[]} argv 命令行参数
 * @returns {void}
 */
function main(argv = process.argv.slice(2)) {
  const { out } = parseArgs(argv);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  fs.mkdirSync(out, { recursive: true });
  const publicPath = path.join(out, 'public.pem');
  const privatePath = path.join(out, 'private.pem');
  fs.writeFileSync(publicPath, `${publicKey}\n`, { encoding: 'utf8', mode: 0o644 });
  fs.writeFileSync(privatePath, `${privateKey}\n`, { encoding: 'utf8', mode: 0o600 });
  const keyId = publicKeyId(publicKey);
  process.stdout.write(
    [
      `keyId: ${keyId}`,
      `公钥: ${publicPath}`,
      `私钥: ${privatePath}（请离线保管，不要提交到仓库）`,
      '',
      '平台配置片段（写入 src/config/app-import-public-keys.json 或 data/app-import/public-keys.json）：',
      JSON.stringify({ keys: { [keyId]: publicKey.trim() }, activeKeyId: keyId }, null, 2),
      ''
    ].join('\n')
  );
}

main();

/**
 * 示例包打包脚本（零依赖，STORE 模式 zip）
 *
 * 用法（在仓库根执行）：
 *   node docs/development/app-bundle-example/build.mjs
 *     → 生成 dist/demoapp.zip（此时还没有 sig.json，用于签名）
 *   node scripts/app-bundle-sign.mjs docs/development/app-bundle-example/dist/demoapp.zip \
 *     --key <private.pem> --out docs/development/app-bundle-example/dist/sig.json --key-id <keyId>
 *   node docs/development/app-bundle-example/build.mjs
 *     → 再跑一次，dist/sig.json 存在时自动打进最终包
 *
 * 摘要排除 sig.json 自身，所以第二次打包不会让签名失效。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(root, 'dist');
const CODE_DIRS = ['app', 'api', 'models', 'migrations'];
const ZIP_NAME = 'demoapp.zip';

/**
 * 递归收集一个目录下的 .js / .json 文件
 *
 * @param {string} dir 目录绝对路径
 * @param {string} prefix zip 内前缀
 * @param {Array<{name:string,data:Buffer}>} out 收集器
 * @returns {void}
 */
function collect(dir, prefix, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) collect(abs, rel, out);
    else if (ent.isFile() && /\.(js|json)$/i.test(ent.name)) out.push({ name: rel, data: fs.readFileSync(abs) });
  }
}

/**
 * 拼一个 STORE 模式 zip
 *
 * @param {Array<{name:string,data:Buffer}>} entries 条目
 * @returns {Buffer} zip 字节
 */
function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  let centralSize = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = entry.data;
    const crc = zlib.crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    centralSize += central.length + name.length;
    offset += local.length + name.length + data.length;
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

const entries = [{ name: 'manifest.json', data: fs.readFileSync(path.join(root, 'manifest.json')) }];
for (const dir of CODE_DIRS) {
  const abs = path.join(root, dir);
  if (fs.existsSync(abs)) collect(abs, dir, entries);
}

const sigFile = path.join(distDir, 'sig.json');
const withSig = fs.existsSync(sigFile);
if (withSig) entries.push({ name: 'sig.json', data: fs.readFileSync(sigFile) });

fs.mkdirSync(distDir, { recursive: true });
const out = path.join(distDir, ZIP_NAME);
fs.writeFileSync(out, buildZip(entries));
process.stdout.write(`打包完成: ${out} (${entries.length} 文件${withSig ? '，含 sig.json' : '，待签名'})\n`);

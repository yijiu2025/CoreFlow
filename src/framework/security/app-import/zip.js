/**
 * 应用包 ZIP 读取（安全约束集中在这里）
 *
 * yauzl 只读 Central Directory + 条目流，不在磁盘展开——这样 zip-slip / 压缩炸弹
 * 在落盘之前就能被拒绝。name 一律取包内相对路径，绝不拼到宿主文件系统上。
 *
 * 约定：
 * - 顶层只允许 app/ api/ models/ migrations/ web/ 与根目录 manifest.json / sig.json；
 *   web/ 是前端 build 产物，解包后挂到 webapps/<appId>/，放宽静态资源扩展名；
 * - 拒绝 ..、绝对路径、盘符、反斜杠、控制字符与符号链接条目；
 * - app/api/models/migrations 只收 .js/.json；web/ 另收 html/css/图片/字体等静态资源；
 *   解压总大小、单文件大小、文件数都有硬上限。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import crypto from 'node:crypto';
import yauzl from 'yauzl';

/** 默认资源上限（防止压缩炸弹把进程内存打爆） */
const DEFAULT_ZIP_LIMITS = Object.freeze({
  maxFiles: 500,
  maxTotalBytes: 50 * 1024 * 1024,
  maxFileBytes: 10 * 1024 * 1024
});

const ALLOWED_TOP = new Set(['app', 'api', 'models', 'migrations', 'web']);
const ROOT_FILES = new Set(['manifest.json', 'sig.json']);
const ALLOWED_EXT = /\.(?:js|json)$/i;
/* web/ 是前端产物（完整的 vite build 输出），放宽到静态资源类型；
   其余目录仍只允许 .js/.json（安全面不扩大）。web/ 内容只作静态文件下发，
   永不在服务端执行，风险可控。 */
const WEB_ALLOWED_EXT = /\.(?:js|mjs|css|html|htm|json|svg|png|jpe?g|gif|webp|ico|woff2?|ttf|eot|map|txt)$/i;
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * 判断条目名是否不安全
 *
 * @param {string} name ZIP 条目名
 * @returns {boolean} 不安全时为 true
 */
function unsafeName(name) {
  if (typeof name !== 'string' || !name) return true;
  if ([...name].some(char => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f)) return true;
  if (name.includes('\\') || name.startsWith('/') || /^[A-Za-z]:/.test(name)) return true;
  const trimmed = name.endsWith('/') ? name.slice(0, -1) : name;
  const parts = trimmed.split('/');
  return parts.some(part => !part || part === '.' || part === '..');
}

/**
 * 是否为符号链接 / 设备文件（Unix mode 存在 externalFileAttributes 高 16 位）
 *
 * @param {object} entry yauzl entry
 * @returns {boolean} 是否非常规文件
 */
function isSpecialEntry(entry) {
  const mode = (Number(entry.externalFileAttributes) >>> 16) & 0o170000;
  return mode !== 0 && mode !== 0o100000 && mode !== 0o040000;
}

/**
 * 归类条目：返回逻辑分组与相对路径；不合法时返回 error
 *
 * @param {string} name ZIP 条目名
 * @returns {{kind: string, path: string, error?: string}} 归类结果
 */
function classifyEntry(name) {
  if (unsafeName(name)) return { kind: '', path: '', error: `拒绝不安全的条目名: ${name}` };
  if (ROOT_FILES.has(name)) return { kind: 'root', path: name };
  const parts = name.split('/');
  const top = parts[0];
  if (!ALLOWED_TOP.has(top)) return { kind: '', path: '', error: `顶层目录不在白名单: ${name}` };
  if (parts.length < 2) return { kind: '', path: '', error: `缺少应用/系统目录: ${name}` };
  const extOk = top === 'web' ? WEB_ALLOWED_EXT.test(name) : ALLOWED_EXT.test(name);
  if (!extOk) return { kind: '', path: '', error: `文件类型不在白名单: ${name}` };
  if (parts.some(part => !SAFE_SEGMENT.test(part))) {
    return { kind: '', path: '', error: `路径段含非法字符: ${name}` };
  }
  return { kind: top, path: name.slice(top.length + 1) };
}

/**
 * 从内存中的 ZIP 读取全部合规条目
 *
 * @param {Buffer} buffer ZIP 字节
 * @param {object} [options={}] 选项
 * @param {object} [options.limits] 资源上限（可注入以测试拒绝分支）
 * @returns {Promise<{entries: Array<{name:string, kind:string, path:string, buffer:Buffer}>, errors: string[], stats: object}>} 读取结果
 */
function readBundleEntries(buffer, options = {}) {
  const limits = { ...DEFAULT_ZIP_LIMITS, ...(options.limits || {}) };
  return new Promise((resolve, reject) => {
    let zip;
    try {
      yauzl.fromBuffer(
        buffer,
        { lazyEntries: true, validateEntrySizes: true, strictFileNames: true, decodeStrings: true },
        (err, value) => {
          if (err) {
            reject(new Error(`INVALID_BUNDLE:ZIP 无法解析: ${err.message}`));
            return;
          }
          zip = value;
          const entries = [];
          const errors = [];
          const stats = { scanned: 0, accepted: 0, rejected: 0, totalBytes: 0 };
          let settled = false;

          const fail = message => {
            if (errors.length < 100) errors.push(`INVALID_BUNDLE:${message}`);
          };

          zip.on('error', error => {
            if (settled) return;
            settled = true;
            const detail = String(error?.message || '');
            const prefix = detail.includes('invalid relative path') ? 'zip-slip 防护: ' : '';
            reject(new Error(`INVALID_BUNDLE:${prefix}读取 ZIP 失败: ${detail}`));
          });
          zip.on('end', () => {
            if (settled) return;
            settled = true;
            resolve({ entries, errors, stats, limits });
          });

          zip.on('entry', entry => {
            stats.scanned += 1;
            const classified = classifyEntry(entry.fileName);
            const special = isSpecialEntry(entry);
            const tooMany = stats.accepted >= limits.maxFiles;
            const oversized = Number(entry.uncompressedSize) > limits.maxFileBytes;
            if (classified.error || special || tooMany || oversized) {
              stats.rejected += 1;
              if (classified.error) fail(classified.error);
              else if (special) fail(`拒绝符号链接/特殊文件条目: ${entry.fileName}`);
              else if (tooMany) fail(`文件数超过上限 ${limits.maxFiles}: ${entry.fileName}`);
              else fail(`单文件超过上限 ${limits.maxFileBytes} 字节: ${entry.fileName}`);
              zip.readEntry();
              return;
            }
            if (entry.fileName.endsWith('/')) {
              zip.readEntry();
              return;
            }
            zip.openReadStream(entry, (streamErr, stream) => {
              if (streamErr) {
                stats.rejected += 1;
                fail(`读取条目失败 ${entry.fileName}: ${streamErr.message}`);
                zip.readEntry();
                return;
              }
              const chunks = [];
              let size = 0;
              let aborted = false;
              stream.on('data', chunk => {
                if (aborted) return;
                size += chunk.length;
                if (size > limits.maxFileBytes || stats.totalBytes + size > limits.maxTotalBytes) {
                  aborted = true;
                  stream.destroy();
                  stats.rejected += 1;
                  fail(`解压体积超过上限: ${entry.fileName}`);
                  zip.readEntry();
                  return;
                }
                chunks.push(chunk);
              });
              stream.on('error', error => {
                if (aborted) return;
                aborted = true;
                stats.rejected += 1;
                fail(`读取条目失败 ${entry.fileName}: ${error.message}`);
                zip.readEntry();
              });
              stream.on('end', () => {
                if (aborted) return;
                stats.totalBytes += size;
                stats.accepted += 1;
                entries.push({
                  name: entry.fileName,
                  kind: classified.kind,
                  path: classified.path,
                  buffer: Buffer.concat(chunks, size)
                });
                zip.readEntry();
              });
            });
          });

          zip.readEntry();
        }
      );
    } catch (err) {
      reject(new Error(`INVALID_BUNDLE:ZIP 无法读取: ${err.message}`));
    }
  });
}

/**
 * 包内容摘要（排除 sig.json 自身，避免签名自引用）
 *
 * 按条目名排序后依次写入 name + 长度 + 内容，与 ZIP 的压缩方式、时间戳无关。
 *
 * @param {Array<{name:string, buffer:Buffer}>} entries ZIP 条目
 * @returns {string} SHA-256 hex
 */
function computeBundleHash(entries) {
  const hash = crypto.createHash('sha256');
  const sorted = [...entries].filter(entry => entry.name !== 'sig.json').sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of sorted) {
    hash.update(entry.name, 'utf8');
    hash.update(Buffer.from(String(entry.buffer.length), 'ascii'));
    hash.update(entry.buffer);
  }
  return hash.digest('hex');
}

export { DEFAULT_ZIP_LIMITS, ALLOWED_TOP, ROOT_FILES, unsafeName, classifyEntry, readBundleEntries, computeBundleHash };

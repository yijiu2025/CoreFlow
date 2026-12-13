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
 * 🔴 框架不认识任何具体 app。"额外允许的文件"由**被签名的 manifest.json** 自描述
 *    （`extraFiles` 规则），框架只提供通用匹配能力：path 段匹配（`*` 通配一段）+
 *    names 白名单。规则随包走、被摘要覆盖、不可篡改；任何 app 都能声明自己的功能数据。
 *    这些文件服务端**从不执行**，只作静态资源 / 前端 sandbox 内联渲染。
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

/* extraFiles 规则的硬上限：防止签名包用超长规则表放大白名单、拖慢匹配 */
const MAX_EXTRA_RULES = 20;
const MAX_EXTRA_NAMES = 10;

/**
 * 归一化 manifest.extraFiles 规则（框架通用，零 app 知识）
 *
 * 输入形态（manifest.json 里手写）：
 *   [{ "path": "app/<id>/blocks/*", "names": ["prompt.md", "display.html"] }]
 * 归一化后：
 *   [{ path: ['app', '<id>', 'blocks', '*'], names: ['prompt.md', 'display.html'] }]
 *
 * 非法项直接丢弃（不扩大安全面）。`*` 只匹配一个合法路径段，不匹配 `..` / 分隔符。
 * 已归一化的数组再次传入是幂等的（path 已是数组时原样校验），便于各处复用。
 *
 * @param {unknown} raw manifest.extraFiles 原始值
 * @returns {Array<{path: string[], names: string[]}>} 合法规则
 */
function normalizeExtraFiles(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const rule of raw.slice(0, MAX_EXTRA_RULES)) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) continue;
    const pathValue = rule.path;
    const dirParts = Array.isArray(pathValue)
      ? pathValue
      : typeof pathValue === 'string'
        ? pathValue.replace(/^\/+|\/+$/g, '').split('/')
        : [];
    if (dirParts.length < 2 || dirParts.length > 6) continue;
    if (!dirParts.every(part => part === '*' || SAFE_SEGMENT.test(part))) continue;
    const names = Array.isArray(rule.names)
      ? rule.names.filter(name => typeof name === 'string' && SAFE_SEGMENT.test(name)).slice(0, MAX_EXTRA_NAMES)
      : [];
    if (names.length === 0) continue;
    out.push({ path: dirParts, names });
  }
  return out;
}

/**
 * 条目名是否命中 extraFiles 规则（路径段精确匹配，`*` 通配一段 + 文件名白名单）
 *
 * @param {string} name ZIP 条目名
 * @param {Array<{path: string[], names: string[]}>} rules 已归一化的规则
 * @returns {boolean} 命中为 true
 */
function matchesExtraAllow(name, rules) {
  if (!Array.isArray(rules) || rules.length === 0) return false;
  const parts = name.split('/');
  for (const rule of rules) {
    const dirs = rule.path;
    if (parts.length !== dirs.length + 1) continue;
    let ok = true;
    for (let i = 0; i < dirs.length; i += 1) {
      if (dirs[i] === '*') {
        if (!SAFE_SEGMENT.test(parts[i])) {
          ok = false;
          break;
        }
      } else if (dirs[i] !== parts[i]) {
        ok = false;
        break;
      }
    }
    if (ok && rule.names.includes(parts[parts.length - 1])) return true;
  }
  return false;
}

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
 * @param {Array<{path: string[], names: string[]}>} [extraFiles=[]] 已归一化的额外白名单规则
 * @returns {{kind: string, path: string, error?: string}} 归类结果
 */
function classifyEntry(name, extraFiles = []) {
  if (unsafeName(name)) return { kind: '', path: '', error: `拒绝不安全的条目名: ${name}` };
  if (ROOT_FILES.has(name)) return { kind: 'root', path: name };
  const parts = name.split('/');
  const top = parts[0];
  if (!ALLOWED_TOP.has(top)) return { kind: '', path: '', error: `顶层目录不在白名单: ${name}` };
  if (parts.length < 2) return { kind: '', path: '', error: `缺少应用/系统目录: ${name}` };
  const extOk =
    top === 'web' ? WEB_ALLOWED_EXT.test(name) : ALLOWED_EXT.test(name) || matchesExtraAllow(name, extraFiles);
  if (!extOk) return { kind: '', path: '', error: `文件类型不在白名单: ${name}` };
  if (parts.some(part => !SAFE_SEGMENT.test(part))) {
    return { kind: '', path: '', error: `路径段含非法字符: ${name}` };
  }
  return { kind: top, path: name.slice(top.length + 1) };
}

/**
 * 从内存中的 ZIP 读取全部合规条目
 *
 * 两阶段：先流式收集"结构安全"的条目（zip-slip / 特殊文件 / 体积上限即时拒绝），
 * 再从收集到的 manifest.json 解析 extraFiles 规则，最后统一分类过滤。
 * manifest 是根文件、无条件收集，因此不存在"规则还没读到就先拒绝功能数据"的时序问题。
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
          /** 结构安全的条目（尚未按 manifest 规则分类） */
          const collected = [];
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

          /* 阶段 2：拿到 manifest 规则后，统一分类、剔除不合规条目 */
          zip.on('end', () => {
            if (settled) return;
            let extraFiles = [];
            const manifestEntry = collected.find(item => item.name === 'manifest.json');
            if (manifestEntry) {
              try {
                const raw = JSON.parse(manifestEntry.buffer.toString('utf8'));
                extraFiles = normalizeExtraFiles(raw?.extraFiles);
              } catch {
                /* manifest 非法由 verify.js 的 checkManifest 报错；此处降级为无规则 */
              }
            }
            const entries = [];
            for (const item of collected) {
              if (item.kind === 'root') {
                entries.push(item);
                continue;
              }
              const classified = classifyEntry(item.name, extraFiles);
              if (classified.error) {
                stats.rejected += 1;
                stats.accepted -= 1;
                fail(classified.error);
                continue;
              }
              entries.push({ ...item, kind: classified.kind, path: classified.path });
            }
            settled = true;
            resolve({ entries, errors, stats, limits });
          });

          /* 阶段 1：只做结构安全检查，通过即收集（分类推迟到 end） */
          zip.on('entry', entry => {
            stats.scanned += 1;
            const special = isSpecialEntry(entry);
            const tooMany = stats.accepted >= limits.maxFiles;
            const oversized = Number(entry.uncompressedSize) > limits.maxFileBytes;
            if (unsafeName(entry.fileName) || special || tooMany || oversized) {
              stats.rejected += 1;
              if (unsafeName(entry.fileName)) fail(`拒绝不安全的条目名: ${entry.fileName}`);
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
                collected.push({
                  name: entry.fileName,
                  kind: ROOT_FILES.has(entry.fileName) ? 'root' : '',
                  path: '',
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

export {
  DEFAULT_ZIP_LIMITS,
  ALLOWED_TOP,
  ROOT_FILES,
  MAX_EXTRA_RULES,
  normalizeExtraFiles,
  matchesExtraAllow,
  unsafeName,
  classifyEntry,
  readBundleEntries,
  computeBundleHash
};

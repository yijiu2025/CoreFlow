/**
 * 藏宝阁（vault）文件类型：服务端魔数嗅探 + MIME 白名单判定
 *
 * 三条硬判据（architecture.md §4 / requirements.md §4.6）：
 *   1. **不信客户端 `Content-Type`**：落库的 mime 必须是本文件 `sniffMime()` 的结果；
 *   2. 白名单**按 role 分组**：`model` 只收 3D，`video` 只收 mp4/webm ——
 *      否则把 100MB 的 mp4 传成 role=`preview` 也能过；
 *   3. 嗅探失败不许「猜一个差不多的」：识别不出的二进制一律 `application/octet-stream`，
 *      由 `assertMimeForRole` 决定放不放行。
 *
 * 🔴 role 的**定义权在积木**（`vault_blocks.file_slots`：role + mimes 白名单，DB 唯一真相源）。
 *    本文件不再持有 role 闭集，只提供：嗅探（sniffMime）、白名单判定（assertMimeForRole）、
 *    落盘扩展名（extForMime）。调用方须把积木槽位的 mimes 传进来。
 *    kind 闭集（品类）已随"模板即类别"删除 —— 类别由 vault_templates 承载。
 *
 * @author yijiu2025
 * @since 2026-12-13（role 定义权迁移到积木 file_slots）
 */
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.utils-mime-js');

/**
 * 通配 MIME：槽位 mimes 白名单含此项时接受任意嗅探结果
 * @type {string}
 */
const ANY_MIME = '*';

/**
 * 嗅探结果 → 落盘扩展名
 *
 * 存储路径是 `<role>-<sha256 前 8 位>.<ext>`，扩展名只能由服务端嗅探结果推导。
 * @type {Record<string, string>}
 */
const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'application/pdf': '.pdf',
  'application/zip': '.zip',
  'application/json': '.json',
  'model/gltf-binary': '.glb',
  'text/html': '.html',
  'text/uri-list': '.url',
  'text/plain': '.txt',
  'application/octet-stream': '.bin'
};

/** 嗅探 text 子类时最多解析的字节数（避免为了认 JSON 把 100MB 全喂给 JSON.parse） */
const TEXT_SNIFF_LIMIT = 512;
/** JSON 识别上限：超了就只按 text/plain 记，不解析 */
const JSON_PARSE_LIMIT = 1024 * 1024;
/** 判定「看起来是文本」时采样的字节数 */
const TEXT_SAMPLE_SIZE = 512;
/**
 * 可判定为 text/html 的片段根标签
 *
 * 自包含 HTML 封面（`COVER_PRESETS` / `coverImageHtml`）常以 `<style>` / `<div>` / `<img>`
 * 开头，没有 `<!doctype html>`。不含 `<svg>`（已单独判 `image/svg+xml`）与一般 XML 标签，
 * 避免把 `<?xml` 之外的 RSS 之类误认成 HTML。
 */
const HTML_FRAGMENT_TAGS = new Set([
  'html',
  'head',
  'body',
  'style',
  'script',
  'div',
  'span',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'nav',
  'aside',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'a',
  'img',
  'canvas',
  'figure',
  'picture',
  'video',
  'audio',
  'table',
  'ul',
  'ol',
  'li',
  'pre',
  'code',
  'blockquote',
  'form',
  'button',
  'iframe',
  'meta',
  'link',
  'title'
]);

/**
 * 指定偏移处的一串字节是否等于期望值
 * @param {Buffer} buffer 内容
 * @param {number} offset 起始偏移
 * @param {number[]} bytes 期望字节序列
 * @returns {boolean}
 */
function matchBytes(buffer, offset, bytes) {
  if (buffer.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (buffer[offset + i] !== bytes[i]) return false;
  }
  return true;
}

/**
 * 指定偏移处的 ASCII 是否等于期望字符串
 * @param {Buffer} buffer 内容
 * @param {number} offset 起始偏移
 * @param {string} text 期望字符串（纯 ASCII）
 * @returns {boolean}
 */
function matchAscii(buffer, offset, text) {
  if (buffer.length < offset + text.length) return false;
  return buffer.toString('latin1', offset, offset + text.length) === text;
}

/**
 * 采样判断是否为文本（无 NUL、可打印占比达标）
 *
 * 阈值偏松：短剧剧本、字幕、csv 都可能混入中文与少量控制字符，
 * 宁可落到 text/plain 让人看懂，也不要一律塞进 binary 让 role 全部拒收。
 * @param {Buffer} buffer 内容
 * @returns {boolean}
 */
function looksLikeText(buffer) {
  const sample = buffer.subarray(0, Math.min(buffer.length, TEXT_SAMPLE_SIZE));
  if (sample.length === 0) return false;
  if (sample.includes(0x00)) return false;
  let printable = 0;
  for (const byte of sample) {
    if (byte === 0x09 || byte === 0x0a || byte === 0x0d) printable++;
    else if (byte >= 0x20 && byte !== 0x7f) printable++;
  }
  return printable / sample.length >= 0.9;
}

/**
 * 文本内容细分：svg / html / json / 纯文本
 * @param {Buffer} buffer 内容
 * @returns {string} MIME
 */
function sniffTextMime(buffer) {
  if (buffer.length > JSON_PARSE_LIMIT) return 'text/plain';
  const text = buffer.toString('utf8');
  let head = text.slice(0, TEXT_SNIFF_LIMIT).trimStart().toLowerCase();
  // AI 生成的 HTML 常以 `<!-- ... -->` 注释开头；不跳过去的话整个文件会被认成
  // text/plain，cover role 直接拒收，用户看到的就是「传 HTML 封面没反应」。
  while (head.startsWith('<!--')) {
    const end = head.indexOf('-->');
    if (end < 0) break;
    head = head.slice(end + 3).trimStart();
  }
  if (head.startsWith('<svg')) return 'image/svg+xml';
  if (head.startsWith('<?xml') && head.includes('<svg')) return 'image/svg+xml';
  /*
   * 图片 URL 封面：保存时 URL 必须原样保持 URL 语义（存 `text/uri-list`，落 `.url`），
   * 绝不能包成 HTML —— 包了之后回填会进「代码」页、卡片走 iframe，就是用户报的
   * 「图片 URL 保存后破图 + 再次打开到代码页」。只认整段就是一个 http(s) 地址。
   */
  const trimmed = text.trim();
  if (/^https?:\/\/[^\s"'<>]+$/i.test(trimmed)) return 'text/uri-list';
  if (head.startsWith('<!doctype html') || head.startsWith('<html')) return 'text/html';
  /*
   * 自包含 HTML 片段：封面预设 / `coverImageHtml()` 产出以 `<style>`、`<div>`、`<img>` 开头，
   * 没有 `<!doctype html` / `<html>`。只认 `<html>` 会让它们被判 text/plain 落盘 `.txt`，
   * 下载时按纯文本 inline 展示（用户看到的「封面乱码」= 整段 HTML 源码）。
   * 只对常见 HTML 片段根标签放行（避免把 `<rss>` 之类 XML 也认成 HTML）。
   */
  const htmlRootTag = head.match(/^<([a-z][a-z0-9-]*)(?=[\s/>])/)?.[1] || '';
  if (HTML_FRAGMENT_TAGS.has(htmlRootTag) && head.includes('>')) return 'text/html';
  if (head.startsWith('{') || head.startsWith('[')) {
    try {
      JSON.parse(text);
      return 'application/json';
    } catch (err) {
      log.warn('疑似 JSON 解析失败，按纯文本记录', { err });
      /* 看着像 JSON 但解析不了：按纯文本记，别把合法 data 文件拦在门外 */
      return 'text/plain';
    }
  }
  return 'text/plain';
}

/**
 * 服务端魔数嗅探
 *
 * 覆盖 architecture.md §4 要求的 png / jpeg / webp / gif / glb / mp4 / webm /
 * mp3 / wav / pdf / zip / 纯文本；其余一律 `application/octet-stream`。
 *
 * glb 的判定有两条路：二进制 glTF 自带 `glTF` 魔数；**zip 打包的 3D 资产**
 * （`PK\x03\x04` 头且包内含 `glTF` 魔数）同样按 `model/gltf-binary` 归档，
 * 避免「导出的 zip 模型」被当普通压缩包、在 model role 上判成错类。
 *
 * @param {Buffer|Uint8Array} buffer 文件内容（只需开头若干字节，整段也可）
 * @returns {string} MIME；空内容返回空串
 */
function sniffMime(buffer) {
  if (!buffer || buffer.length === 0) return '';
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);

  // 1. 图片（先判，避免 mp3 帧同步等宽松规则误命中）
  if (matchBytes(buf, 0, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (matchBytes(buf, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (matchAscii(buf, 0, 'GIF8')) return 'image/gif';
  if (matchAscii(buf, 0, 'RIFF') && matchAscii(buf, 8, 'WEBP')) return 'image/webp';

  // 2. 音频（RIFF/WAVE 与 webp 同族，必须靠 offset 8 区分）
  if (matchAscii(buf, 0, 'RIFF') && matchAscii(buf, 8, 'WAVE')) return 'audio/wav';

  // 3. 文档
  if (matchAscii(buf, 0, '%PDF')) return 'application/pdf';

  // 4. 3D：二进制 glTF
  if (matchAscii(buf, 0, 'glTF')) return 'model/gltf-binary';

  // 5. 视频：mp4 是 `....ftyp`，webm 是 EBML 头
  if (matchAscii(buf, 4, 'ftyp')) return 'video/mp4';
  if (matchBytes(buf, 0, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm';

  // 6. 音频：mp3 = ID3 标签头 或 MPEG 帧同步
  if (matchAscii(buf, 0, 'ID3')) return 'audio/mpeg';
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return 'audio/mpeg';

  // 7. 压缩包：zip 头内若含 glTF 魔数，按 3D 资产归类（见函数注释）
  if (matchBytes(buf, 0, [0x50, 0x4b, 0x03, 0x04])) {
    return buf.includes('glTF', 0, 'latin1') ? 'model/gltf-binary' : 'application/zip';
  }

  // 8. 文本族
  if (looksLikeText(buf)) return sniffTextMime(buf);

  return 'application/octet-stream';
}

/**
 * 归一 MIME：小写、去参数（`image/png; charset=binary` → `image/png`）
 * @param {unknown} mime 原始值
 * @returns {string}
 */
function normalizeMime(mime) {
  if (typeof mime !== 'string') return '';
  return mime.split(';')[0].trim().toLowerCase();
}

/**
 * 校验嗅探结果是否被某积木槽位的 mimes 白名单接受
 *
 * role 定义权在积木（file_slots.role + mimes），本函数只做 MIME 前缀匹配，
 * 不再持有任何 role 闭集。调用方负责先把 role → mimes 从积木解析出来。
 *
 * @param {string} role 文件角色（来自积木 file_slots.role，仅用于报错文案）
 * @param {string} mime `sniffMime()` 的结果（**不是**客户端 Content-Type）
 * @param {string[]} mimes 该 role 槽位声明的 MIME 前缀白名单；含 '*' 表示放行任意类型
 * @returns {{ok: boolean, error: string}} `error` 为人类可读原因，ok 时为空串
 */
function assertMimeForRole(role, mime, mimes = []) {
  const normalized = normalizeMime(mime);
  if (!normalized) return { ok: false, error: 'INVALID_MIME:文件内容为空或无法识别类型' };

  const allowed = Array.isArray(mimes) ? mimes : [];
  const ok = allowed.some(prefix => {
    const p = String(prefix || '')
      .trim()
      .toLowerCase();
    if (!p) return false;
    // 裸 `*`：放行任意类型；`image/*` 类型级通配：按主类型前缀匹配
    if (p === ANY_MIME) return true;
    if (p.endsWith('/*')) return normalized.startsWith(p.slice(0, -1));
    return normalized === p || normalized.startsWith(p);
  });
  if (!ok) return { ok: false, error: `MIME_NOT_ALLOWED:role ${String(role)} 不接受 ${normalized}` };
  return { ok: true, error: '' };
}

/**
 * 嗅探结果 → 落盘扩展名（未知类型回退 `.bin`）
 * @param {string} mime MIME
 * @returns {string} 带点的扩展名
 */
function extForMime(mime) {
  return EXT_BY_MIME[normalizeMime(mime)] || '.bin';
}

/**
 * 文件流响应的 Content-Type：文本类补 `charset=utf-8`
 *
 * 嗅探结果只给 `text/html` / `text/plain` 等裸 MIME；HTML 封面是自包含片段且可能不含
 * `<meta charset>`，浏览器会按本地默认编码（中文 Windows 常为 GBK）解码 UTF-8 字节，
 * 中文变成乱码。下载/内联文本统一补 charset，图片/视频等二进制保持原样。
 *
 * @param {unknown} mime 嗅探结果或已带参数的 MIME
 * @returns {string} 响应头 Content-Type 值
 */
function contentTypeOf(mime) {
  const normalized = normalizeMime(mime);
  if (!normalized) return 'application/octet-stream';
  if (normalized.startsWith('text/')) return `${normalized}; charset=utf-8`;
  return normalized;
}

export { ANY_MIME, EXT_BY_MIME, sniffMime, assertMimeForRole, extForMime, contentTypeOf };

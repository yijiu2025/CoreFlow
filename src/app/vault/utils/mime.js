/**
 * 藏宝阁（vault）文件类型：role → MIME 白名单 + 服务端魔数嗅探
 *
 * 三条硬判据（architecture.md §4 / requirements.md §4.6）：
 *   1. **不信客户端 `Content-Type`**：落库的 mime 必须是本文件 `sniffMime()` 的结果；
 *   2. 白名单**按 role 分组**：`model` 只收 3D，`video` 只收 mp4/webm ——
 *      否则把 100MB 的 mp4 传成 role=`preview` 也能过；
 *   3. 嗅探失败不许「猜一个差不多的」：识别不出的二进制一律 `application/octet-stream`，
 *      由 `assertMimeForRole` 决定放不放行（只有 `attachment` / `original` 收它）。
 *
 * 🔴 role 闭集在本文件定义（唯一来源）：上传链路、模板槽位、文件 API、taxonomy 都从这里 import。
 *    kind 闭集（品类）已随"模板即类别"删除 —— 类别由 vault_templates 承载。
 *
 * @author yijiu2025
 * @since 2026-12-13（吸收 role 闭集，kind.js 删除）
 */
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.utils-mime-js');

/**
 * file role 闭集（22 个）
 *
 * 一个 item 的同一 role 至多一个文件（vault_files 的 `unique(item_id, role)` 是硬约束）。
 * 不搞 `preview-1` / `preview-2` —— AI 取文件时永远不该问「取哪一张」。
 * @type {string[]}
 */
const ROLES = [
  'cover',
  'preview',
  'thumb',
  'source',
  'bundle',
  'model',
  'texture',
  'turnaround-front',
  'turnaround-back',
  'turnaround-left',
  'turnaround-right',
  'turnaround-top',
  'turnaround-bottom',
  'script',
  'storyboard',
  'video',
  'audio',
  'subtitle',
  'doc',
  'data',
  'original',
  'attachment'
];

/** 是否预设 role */
function isRole(value) {
  return typeof value === 'string' && ROLES.includes(value);
}

/**
 * 自定义角色：预设 22 类之外，允许上传时填「三视图」这类自定义归属标签。
 * role 会进 URL 路径与磁盘文件名，故只收中英文/数字/下划线/短横线，长度 ≤32。
 * @param {unknown} value 待判定值
 * @returns {boolean}
 */
function isCustomRole(value) {
  return typeof value === 'string' && /^[\u4e00-\u9fa5A-Za-z0-9_-]{1,32}$/.test(value);
}

/** 上传/槽位可接受的 role：预设闭集 + 自定义标签 */
function isAcceptableRole(value) {
  return isRole(value) || isCustomRole(value);
}

/** 通配：role 接受任意嗅探结果（仅 attachment 使用） */
const ANY_MIME = '*';

/**
 * MIME 前缀分组
 *
 * 匹配规则是「相等 或 startsWith」，故带斜杠的前缀项（`image/`）即为整族。
 * @type {Record<string, string[]>}
 */
const MIME_GROUPS = {
  image: ['image/'],
  video: ['video/'],
  audio: ['audio/'],
  text: ['text/'],
  pdf: ['application/pdf'],
  zip: ['application/zip', 'application/x-zip-compressed'],
  json: ['application/json'],
  /** 3D：二进制 glTF、glTF-JSON、obj（纯文本）、fbx（嗅探不出细类时是 octet-stream）、zip 打包资产 */
  model: ['model/', 'application/json', 'text/', 'application/octet-stream', 'application/zip'],
  binary: ['application/octet-stream']
};

/**
 * role → 允许的 MIME 前缀
 *
 * 依据 requirements.md §2.2 的分组 + §4.6 的「3D 优先 glb / 视频只收 mp4+webm」。
 * @type {Record<string, string[]>}
 */
const ROLE_MIME = {
  // 视觉：列表卡 / 详情大图 / 缩略图
  // cover 是「入口卡片封面」：图片 GIF 都收，也收自包含 HTML（卡片里 iframe 跑动效封面）。
  // 🔴 与 source 严格分工：source = 详情页展示图（换封面绝不碰它）。
  cover: [...MIME_GROUPS.image, 'text/html'],
  preview: MIME_GROUPS.image,
  thumb: MIME_GROUPS.image,
  // 代码
  source: [...MIME_GROUPS.text, ...MIME_GROUPS.json, ...MIME_GROUPS.zip, ...MIME_GROUPS.binary],
  bundle: [...MIME_GROUPS.zip, ...MIME_GROUPS.text, ...MIME_GROUPS.json],
  // 3D + 六视图（三视图是其子集）
  model: MIME_GROUPS.model,
  texture: MIME_GROUPS.image,
  'turnaround-front': MIME_GROUPS.image,
  'turnaround-back': MIME_GROUPS.image,
  'turnaround-left': MIME_GROUPS.image,
  'turnaround-right': MIME_GROUPS.image,
  'turnaround-top': MIME_GROUPS.image,
  'turnaround-bottom': MIME_GROUPS.image,
  // 短剧
  script: [...MIME_GROUPS.text, ...MIME_GROUPS.pdf],
  storyboard: [...MIME_GROUPS.image, ...MIME_GROUPS.video],
  video: MIME_GROUPS.video,
  audio: MIME_GROUPS.audio,
  subtitle: [...MIME_GROUPS.text, 'application/x-subrip'],
  // 文档与数据
  doc: [...MIME_GROUPS.text, ...MIME_GROUPS.pdf],
  data: [...MIME_GROUPS.text, ...MIME_GROUPS.json, ...MIME_GROUPS.zip],
  // 原始文件：PSD/TIFF/RAW 这类嗅探不出细类的，只能落到 application/*，故整族放行
  original: [...MIME_GROUPS.image, ...MIME_GROUPS.video, ...MIME_GROUPS.audio, 'application/'],
  // 附件：不设限（它存在的意义就是「放不进上述任何一格的」
  attachment: [ANY_MIME]
};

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
  if (head.startsWith('<!doctype html') || head.startsWith('<html')) return 'text/html';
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
 * 校验嗅探结果是否被该 role 接受
 *
 * @param {string} role 文件角色（闭集见本文件 ROLES）
 * @param {string} mime `sniffMime()` 的结果（**不是**客户端 Content-Type）
 * @returns {{ok: boolean, error: string}} `error` 为人类可读原因，ok 时为空串
 */
function assertMimeForRole(role, mime) {
  if (!isAcceptableRole(role)) return { ok: false, error: `INVALID_ROLE:未知文件角色 ${String(role)}` };
  const normalized = normalizeMime(mime);
  if (!normalized) return { ok: false, error: 'INVALID_MIME:文件内容为空或无法识别类型' };

  // 自定义角色（如「三视图」）按图片类放行：这是「图片归到哪一类」的标签，不是任意文件后门
  const allowed = isRole(role) ? ROLE_MIME[role] || [] : MIME_GROUPS.image;
  const ok = allowed.some(prefix => prefix === ANY_MIME || normalized === prefix || normalized.startsWith(prefix));
  if (!ok) return { ok: false, error: `MIME_NOT_ALLOWED:role ${role} 不接受 ${normalized}` };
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

export {
  ROLES,
  isRole,
  isCustomRole,
  isAcceptableRole,
  MIME_GROUPS,
  ROLE_MIME,
  EXT_BY_MIME,
  sniffMime,
  assertMimeForRole,
  extForMime
};

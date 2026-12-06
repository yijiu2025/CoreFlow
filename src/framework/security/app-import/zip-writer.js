/**
 * 最小 ZIP 写入器（无新增依赖）
 *
 * ── 为什么自己写 ──
 * 仓库里只有 `yauzl`（读），没有写 zip 的库。为了给「应用开发工具包」下发一个 zip，
 * 引入 `yazl`/`archiver` 会多一条运行时依赖 —— 而这条依赖只为一个下载接口服务，
 * 不值得。ZIP 的非压缩部分（本地头 / 中央目录 / EOCD）是固定字节布局，
 * 压缩体交给 `node:zlib` 的 `deflateRawSync`，加起来不到一百行。
 *
 * ── 必须满足的约束 ──
 * - 文件名用 UTF-8（通用标志位 bit 11 = 0x0800），中文目录名不会乱码；
 * - 走 deflate（method=8），不写 zip64 —— 工具包只有几十 KB；
 * - 产出必须能被**自家** `readBundleEntries()`（yauzl）读回。
 *   这条由 `zip-writer.test.js` 做回环校验：写不出来的包等于没这个功能。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import zlib from 'node:zlib';

/** 本地文件头签名 */
const SIG_LOCAL = 0x04034b50;

/** 中央目录项签名 */
const SIG_CENTRAL = 0x02014b50;

/** 中央目录结束记录签名 */
const SIG_EOCD = 0x06054b50;

/** 解压所需版本 2.0（deflate 与目录结构的最小公分母） */
const VERSION_NEEDED = 20;

/** 通用标志位：bit 11 = 文件名是 UTF-8 */
const FLAG_UTF8 = 0x0800;

/** 压缩方式：8 = deflate */
const METHOD_DEFLATE = 8;

/** CRC-32 查表（懒构建，只建一次） */
let crcTable = null;

/**
 * 构建 CRC-32 查表
 *
 * @returns {Uint32Array} 256 项查表
 */
function getCrcTable() {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  crcTable = table;
  return table;
}

/**
 * 计算 CRC-32
 *
 * @param {Buffer} buf 数据
 * @returns {number} 无符号 32 位校验和
 */
function crc32(buf) {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * 把 Date 转成 DOS 时间/日期对
 *
 * ZIP 的时间戳从 1980 年起算，早于它的会被夹到 1980-01-01 ——
 * 否则会写出一个负数年份，解压端直接报损坏。
 *
 * @param {Date} date 时间
 * @returns {{time:number, date:number}} DOS 时间与日期
 */
function dosDateTime(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  };
}

/**
 * 归一化一个条目
 *
 * @param {{name:string, data:Buffer|string, mode?:number, date?:Date}} entry 条目
 * @returns {object} 归一化结果
 */
function normalizeEntry(entry) {
  const name = String(entry?.name || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  if (!name) throw new Error('zip 条目必须提供 name');
  const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data ?? ''), 'utf8');
  const { time, date } = dosDateTime(entry.date);
  return {
    name,
    nameBuf: Buffer.from(name, 'utf8'),
    data,
    crc: crc32(data),
    /* 目录条目：只有 mode 里带 0o40000 才需要，本模块不产出空目录 */
    mode: entry.mode ?? 0o100644,
    time,
    date
  };
}

/**
 * 生成一个 ZIP 包
 *
 * @param {Array<{name:string, data:Buffer|string, mode?:number, date?:Date}>} entries 条目列表
 * @returns {Buffer} zip 字节
 */
function createZip(entries) {
  if (!Array.isArray(entries) || entries.length === 0) throw new Error('createZip 至少需要一个条目');

  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const raw of entries) {
    const entry = normalizeEntry(raw);
    const compressed = zlib.deflateRawSync(entry.data);

    const local = Buffer.alloc(30 + entry.nameBuf.length);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(VERSION_NEEDED, 4);
    local.writeUInt16LE(FLAG_UTF8, 6);
    local.writeUInt16LE(METHOD_DEFLATE, 8);
    local.writeUInt16LE(entry.time, 10);
    local.writeUInt16LE(entry.date, 12);
    local.writeUInt32LE(entry.crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(entry.nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra length
    entry.nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + entry.nameBuf.length);
    central.writeUInt32LE(SIG_CENTRAL, 0);
    central.writeUInt16LE((3 << 8) | VERSION_NEEDED, 4); // made by: unix
    central.writeUInt16LE(VERSION_NEEDED, 6);
    central.writeUInt16LE(FLAG_UTF8, 8);
    central.writeUInt16LE(METHOD_DEFLATE, 10);
    central.writeUInt16LE(entry.time, 12);
    central.writeUInt16LE(entry.date, 14);
    central.writeUInt32LE(entry.crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(entry.nameBuf.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk start
    central.writeUInt16LE(0, 36); // internal attrs
    // 外部属性高 16 位放 unix mode：解压后脚本能保留可执行位
    central.writeUInt32LE(((entry.mode & 0xffff) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    entry.nameBuf.copy(central, 46);

    locals.push(local, compressed);
    centrals.push(central);
    offset += local.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(0, 4); // 本磁盘号
  eocd.writeUInt16LE(0, 6); // 中央目录起始磁盘号
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...locals, centralBuf, eocd]);
}

export { SIG_LOCAL, SIG_CENTRAL, SIG_EOCD, crc32, createZip };

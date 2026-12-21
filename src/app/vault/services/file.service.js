/**
 * 藏宝阁文件服务：上传 / 追加 / 删除 / 读流
 *
 * 三条判据：
 *   1. **role 由积木定义、先校验后落盘**：role 必须出现在该条目模板绑定的积木
 *      `file_slots.role` 中（DB 唯一真相源），其 MIME 白名单也取自同一槽位；
 *      拼错或未声明的 role 在写盘前就 400，不留「文件名带错误 role」的孤儿文件；
 *   2. **同 role 追加**：一个 role 可以有多个文件，顺序就是行主键 `id` 升序
 *      （上传先后即展示顺序，第一张是主图），索引 `(item_id, role, id)` 只服务排序、
 *      不再有唯一约束 —— 所以「同 role 再传一次」是追加，不是覆盖；
 *      同 role 同内容（`sha256` 相同）按**去重**处理：直接返回已有那一行，
 *      不重复落盘、不重复建行；
 *   3. **MIME 只认嗅探结果**（在 `storage.service.save` 里做），客户端 Content-Type
 *      只进日志。
 *
 * 文件行视图统一由 `item.service.toFileView` 构造（单向依赖，见该文件头注释）；
 * 视图里的 `?i=` 用的是**该 role 当前列表里的位置**（从 0 起），不是行 id ——
 * 删掉中间一张后剩下的会前移，但顺序仍然正确。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import fs from 'node:fs';
import { createLogger } from '../../../framework/support/log/index.js';
import fileDao from '../dao/file.dao.js';
import itemDao from '../dao/item.dao.js';
import storageService from './storage.service.js';
import { loadDeletable, listFileViews, recalculateStats, toFileView, resolveRoleRule } from './item.service.js';
import { normalizeCoverType } from './cover-source.js';

const log = createLogger('app.vault.file');

/** 原文件名字段长度上限（模型列是 STRING(255)） */
const NAME_MAX = 255;

/**
 * media-block 的三种媒体角色 → 展示名（严格三选一：同一积木实例只能存在其中一种）
 * 需要同时展示截图与 HTML 时，截图走 gallery-block 的 gallery-image 角色。
 */
const MEDIA_ROLE_LABELS = {
  'media-image': '图片',
  'media-video': '视频',
  'media-html': 'HTML'
};

/**
 * 归一原文件名：只保留 basename 与可打印字符
 *
 * 名字不参与盘上路径（路径由 role + sha 生成），但要回填 `Content-Disposition`，
 * 所以仍需去掉换行与引号 —— 否则响应头可被注入。
 *
 * @param {unknown} filename 客户端文件名
 * @returns {string} 安全文件名
 */
function safeName(filename) {
  const base = String(filename || '')
    .split(/[\\/]/)
    .pop();
  // 逐字符过滤控制字符与引号（不用正则字符类，避免 no-control-regex 规则误报）
  const cleaned = [...base]
    .filter(ch => ch !== '"' && ch.charCodeAt(0) >= 0x20 && ch.charCodeAt(0) !== 0x7f)
    .join('')
    .trim();
  return cleaned.slice(0, NAME_MAX);
}

/**
 * 从文件头猜图片尺寸（best-effort：认不出就留 null，不影响上传）
 * @param {Buffer} buffer 文件内容
 * @param {string} mime 嗅探得到的 MIME
 * @returns {{width: number, height: number}|null} 尺寸
 */
function probeImageSize(buffer, mime) {
  try {
    if (mime === 'image/png' && buffer.length >= 24) {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }
    if (mime === 'image/gif' && buffer.length >= 10) {
      return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
    }
    if (mime === 'image/jpeg') {
      // 跳过 SOI 之后的各段，直到遇到 SOF0/1/2/…（帧头里带宽高）
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = buffer[offset + 1];
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
        }
        const length = buffer.readUInt16BE(offset + 2);
        if (length < 2) return null;
        offset += 2 + length;
      }
    }
  } catch (err) {
    log.warn('图片尺寸解析失败，返回 null', { err });
    /* 尺寸只是锦上添花：解析失败返回 null，不让上传失败 */
    return null;
  }
  return null;
}

/**
 * 上传（追加）一个文件
 *
 * 同 role 不再覆盖：每传一次就多一行，按 id 升序排列（第一张是主图）。
 * 同 role 同 `sha256` 视为重复上传 —— 直接返回已有那一行，不落盘也不建行。
 *
 * `role === 'cover'` 且带显式 `coverType`（image / url / html）时：落盘成功后把
 * 类型写进条目列 `cover_type` —— 封面类型在设置时确定，加载时按字段渲染，不再推断。
 *
 * @param {object} params 参数
 * @param {object} params.item 条目行（需含 id / ownerId / publicId / visibility）
 * @param {string} params.role 文件角色（闭集或自定义标签）
 * @param {Buffer} params.buffer 文件内容
 * @param {string} [params.filename] 原文件名（仅展示）
 * @param {string} [params.clientMime] 客户端声明的 MIME（仅日志）
 * @param {string} [params.coverType] 显式封面类型（仅 role=cover；image / url / html）
 * @returns {Promise<object>} 文件视图（含该 role 内的位置 `index`）
 * @throws {Error} `INVALID_ROLE:` / `MIME_NOT_ALLOWED:` / `FILE_TOO_LARGE:` / `INVALID_PARAM:`（媒体角色混用）
 */
async function upload({ item, role, buffer, filename, clientMime, coverType }) {
  const roleName = String(role || '').trim();
  // role 由积木定义：从条目模板绑定的积木槽位解析该 role 的 MIME 白名单；
  // role 未被任何积木声明时当场 INVALID_ROLE，连嗅探都不必做。
  const rule = await resolveRoleRule(item, roleName);

  // 严格三选一：media-block 的三个媒体角色互斥，已有其它媒体类型时拒绝混传
  if (Object.prototype.hasOwnProperty.call(MEDIA_ROLE_LABELS, roleName)) {
    const existingFiles = await fileDao.findByItemId(item.id);
    const conflict = existingFiles.find(row => MEDIA_ROLE_LABELS[row.role] && row.role !== roleName);
    if (conflict) {
      throw new Error(
        `INVALID_PARAM:媒体展示积木只能选择一种媒体类型（当前已有「${MEDIA_ROLE_LABELS[conflict.role]}」），` +
          `请先删除该类型文件，或改用图集积木 gallery-block 展示截图`
      );
    }
  }

  // 同 role 已有行：既用于去重判断，也用于算新行的位置（追加在末尾）
  const siblings = await fileDao.listByItemRole(item.id, roleName);
  const sha256 = storageService.sha256Of(buffer);
  const duplicateAt = siblings.findIndex(row => row.sha256 === sha256);
  if (duplicateAt >= 0) {
    log.info(`♻️ [Vault] 跳过重复上传 ${item.publicId}/${roleName}（内容相同，已存在第 ${duplicateAt} 张）`);
    return toFileView(siblings[duplicateAt], item.publicId, duplicateAt);
  }

  const saved = await storageService.save({
    ownerId: item.ownerId,
    publicId: item.publicId,
    role: roleName,
    buffer,
    mimes: rule.mimes,
    mime: clientMime
  });

  const size = probeImageSize(buffer, saved.mime);
  const row = await fileDao.create({
    itemId: item.id,
    role: roleName,
    name: safeName(filename),
    mime: saved.mime,
    size: saved.size,
    sha256: saved.sha256,
    storagePath: saved.storagePath,
    width: size ? size.width : null,
    height: size ? size.height : null
  });

  await recalculateStats(item.id);

  // 封面类型显式落库：设置时确定，加载按字段渲染（闭集外/未传不覆盖旧值）
  if (roleName === 'cover') {
    const normalized = normalizeCoverType(coverType);
    if (normalized) {
      await itemDao.updateById(item.id, { coverType: normalized });
      log.info(`🏷️ [Vault] cover_type=${normalized} → ${item.publicId}`);
    }
  }

  // 新行 id 一定大于同 role 的所有旧行，位置就是「排在末尾」
  const index = siblings.length;
  log.info(`📤 [Vault] 上传 ${item.publicId}/${roleName} ${saved.mime} ${saved.size}B（第 ${index + 1} 张）`);
  return toFileView(row, item.publicId, index);
}

/**
 * 删除某 role 的第 N 个文件
 *
 * 判据：`index` 是**该 role 当前列表里的位置**（从 0 起），不是行 id；
 * 越界一律 `NOT_FOUND:`。只删这一行，不按 role 全删。
 * 删除权限判据在 `itemService.loadDeletable`（§11 方案 C）：持 `vault:item:delete` 的创作者本人或管理员。
 *
 * @param {{viewerId: number, roles?: string[], permissions?: object, publicId: string, role: string, index?: number}} params 参数
 * @returns {Promise<{role: string, index: number, removed: boolean}>} 结果
 * @throws {Error} `NOT_FOUND:` / `FORBIDDEN:`
 */
async function removeFile({ viewerId, roles = [], permissions, publicId, role, index = 0 }) {
  const roleName = String(role || '').trim();
  const item = await loadDeletable({ viewerId, roles, permissions, publicId });

  const rows = await fileDao.listByItemRole(item.id, roleName);
  const at = Math.max(Number(index) || 0, 0);
  const row = rows[at];
  if (!row) throw new Error(`NOT_FOUND:该条目没有 ${roleName} 的第 ${at + 1} 个文件`);

  await fileDao.removeById(row.id);
  await storageService.remove(row.storagePath);
  await recalculateStats(item.id);

  log.info(`🗑️ [Vault] 删除文件 ${item.publicId}/${roleName}（第 ${at + 1} 张）`);
  return { role: roleName, index: at, removed: true };
}

/**
 * 取文件读流（下载路由用；权限判据在路由里先过）
 *
 * `index` 是该 role 当前列表里的位置（从 0 起），越界 `NOT_FOUND:`。
 *
 * @param {{item: object, role: string, index?: number}} params 参数
 * @returns {Promise<{file: object, abs: string, stream: import('node:fs').ReadStream}>} 文件与流
 * @throws {Error} `NOT_FOUND:`
 */
async function readStream({ item, role, index = 0 }) {
  const roleName = String(role || '').trim();
  const rows = await fileDao.listByItemRole(item.id, roleName);
  const at = Math.max(Number(index) || 0, 0);
  const row = rows[at];
  if (!row) throw new Error(`NOT_FOUND:该条目没有 ${roleName} 的第 ${at + 1} 个文件`);

  const abs = storageService.read(row.storagePath);
  if (!fs.existsSync(abs)) {
    log.warn(`⚠️ [Vault] DB 有行、盘上无文件: ${row.storagePath}`);
    throw new Error('NOT_FOUND:文件已丢失，请重新上传');
  }
  return { file: row, abs, stream: fs.createReadStream(abs) };
}

/**
 * 列出某条目的文件视图（同 role 内按 id 升序标注位置 `index`）
 * @param {object} item 条目行
 * @returns {Promise<object[]>} 文件视图
 */
async function listViews(item) {
  return listFileViews(item);
}

const fileService = { upload, removeFile, readStream, listViews, probeImageSize, safeName };

export { upload, removeFile, readStream, listViews, probeImageSize, safeName };
export default fileService;

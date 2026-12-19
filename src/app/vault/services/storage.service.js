/**
 * 藏宝阁文件存储（只存私有根）
 *
 * 路径规则（`docs/architecture.md` §4）：
 *
 *   storage/vault/u/<ownerId>/<publicId>/<role>-<sha256 前 8 位>.<ext>
 *
 * 🔴 **只落 `storage/`，不写公开根副本**（决策记录，2026-12-10 团队裁决）：
 *    ① `/vault/*` 已被 `web-apps.js` 的 SPA 挂载点整段占用，根静态 `/*` 优先级更低，
 *       公开根下的副本永远发不出来，写了也 404；
 *    ② 副本是第二份真相：删条目要清两处、覆盖文件要同步两处，纯粹的成本。
 *    `visibility='public'` 的语义是「**跨用户可读**」，不是「落一份公开文件」——
 *    下发统一走 `GET /api/vault/v1/items/:publicId/files/:role`（登录后读，归属判据在 service）。
 *
 * 三条安全判据：
 *   1. **不信客户端 Content-Type**：`mime` 由 `sniffMime(buffer)` 得出，
 *      再用 `assertMimeForRole(role, sniffed, mimes)` 按积木槽位白名单判定
 *      （mimes 由上层 file.service 从积木 file_slots 解析后传入，不在这里查 DB）；
 *   2. 扩展名只能由嗅探结果推导（`extForMime`），用户原名一律不进盘上路径 ——
 *      否则 `x.php` / `../../x` 就能穿透；
 *   3. 路径一律经 storage 门面（`resolveFile` / `appDir`）解析，不自己数 `../`。
 *
 * 🔴 `save()` 的 `mime` 形参是**客户端声明值，仅用于日志排查**，绝不参与判定与命名。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { appDir, ensureDir, resolveFile } from '../../../framework/persistence/storage/index.js';
import { createLogger } from '../../../framework/support/log/index.js';
import { assertMimeForRole, extForMime, sniffMime } from '../utils/mime.js';

const log = createLogger('app.vault.storage');

/** 存储门面里的 app 名（`storage/vault/…`） */
const APP = 'vault';

/** 单文件上限 100MB（`@fastify/multipart` 全局是 200MB，这里再收紧一次） */
const MAX_FILE_SIZE = 100 * 1024 * 1024;

/** publicId 形态：`randomBytes(9).toString('base64url')` = 12 位 */
const PUBLIC_ID_PATTERN = /^[A-Za-z0-9_-]{6,16}$/;

/** 集合封面目录段形态：`collection-<数字主键>`（集合没有 publicId，用主键派生目录名） */
const COLLECTION_SEGMENT_PATTERN = /^collection-[0-9]{1,20}$/;

/**
 * 内容 sha256（16 进制）
 * @param {Buffer} buffer 文件内容
 * @returns {string} 64 位小写十六进制
 */
function sha256Of(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * 校验归属目录段（ownerId 只能是数字）
 *
 * 归属写进路径是「下载路由不查表就能判归属」的前提，所以这一段**不能**收任意串：
 * 一旦允许字母与点，`u/..` 就把 rm -rf 指到上级目录。
 *
 * @param {unknown} ownerId 归属用户 id
 * @returns {string} 目录段
 */
function ownerSegment(ownerId) {
  const value = String(ownerId ?? '').trim();
  if (!/^[0-9]{1,20}$/.test(value)) throw new Error(`INVALID_PARAM:非法的 ownerId ${value}`);
  return value;
}

/**
 * 校验 publicId 目录段
 *
 * 条目传 publicId（12 位随机 id）；集合封面传 `collection-<主键>` —— 两种形态都放行，
 * 其余（含 `..`、路径分隔符）一律拒掉：归属写进路径是「下载路由不查表判归属」的前提。
 *
 * @param {unknown} publicId 对外标识（条目）或集合目录段（`collection-<id>`）
 * @returns {string} 目录段
 */
function publicSegment(publicId) {
  const value = String(publicId ?? '').trim();
  if (PUBLIC_ID_PATTERN.test(value)) return value;
  if (COLLECTION_SEGMENT_PATTERN.test(value)) return value;
  throw new Error(`INVALID_PARAM:非法的 publicId ${value}`);
}

/**
 * 私有存储 key（相对 `storage/vault/`）
 * @param {{ownerId: number|string, publicId: string, role: string, sha256: string, ext: string}} p 组成项
 * @returns {string} 形如 `u/1/abc123/x7k2p9/preview-1a2b3c4d.png` 的相对 key
 */
function privateKey({ ownerId, publicId, role, sha256, ext }) {
  return `u/${ownerSegment(ownerId)}/${publicSegment(publicId)}/${role}-${sha256.slice(0, 8)}${ext}`;
}

/**
 * 落盘一个文件（嗅探 → 白名单 → 写盘）
 *
 * @param {object} params 参数
 * @param {number|string} params.ownerId 归属用户 id
 * @param {string} params.publicId 条目对外标识
 * @param {string} params.role 文件角色（来自积木 file_slots.role，仅用于报错文案与磁盘命名）
 * @param {Buffer} params.buffer 文件内容
 * @param {string[]} [params.mimes] 该 role 槽位声明的 MIME 前缀白名单（来自积木 file_slots.mimes）
 * @param {string} [params.mime] 客户端声明的 MIME（**仅日志，不参与判定**）
 * @returns {Promise<{mime: string, size: number, sha256: string, storagePath: string, ext: string}>} 落盘结果
 * @throws {Error} `INVALID_PARAM:` / `MIME_NOT_ALLOWED:` / `FILE_TOO_LARGE:`
 */
async function save({ ownerId, publicId, role, buffer, mimes = [], mime }) {
  if (!buffer || !buffer.length) throw new Error('INVALID_PARAM:文件是空的');
  if (buffer.length > MAX_FILE_SIZE)
    throw new Error('FILE_TOO_LARGE:单文件不能超过 100MB，请压缩后再传（3D 模型优先 glb）');

  // 服务端嗅探：落库的 mime 与扩展名都只认这一条路径
  const sniffed = sniffMime(buffer);
  const verdict = assertMimeForRole(role, sniffed, mimes);
  if (!verdict.ok) throw new Error(verdict.error);

  const sha256 = sha256Of(buffer);
  const ext = extForMime(sniffed);
  const key = privateKey({ ownerId, publicId, role, sha256, ext });
  const abs = resolveFile(APP, key, { private: true });
  ensureDir(path.dirname(abs));

  // 内容寻址：同内容重复上传（断点续传、同图两种 role）不重复写盘
  if (!fs.existsSync(abs)) await fs.promises.writeFile(abs, buffer);
  log.dev(`📦 [Vault] 落盘 ${key} (${buffer.length}B, ${sniffed}, 客户端声明 ${mime || '未提供'})`);

  // DB 里存「相对仓库根」的路径，便于运维直接对着仓库根定位文件
  return { mime: sniffed, size: buffer.length, sha256, storagePath: `storage/${APP}/${key}`, ext };
}

/**
 * storage_path（相对仓库根）→ 绝对路径
 *
 * 只接受本应用前缀：DB 里的值若被人改成别的 app 的路径，这里必须拒掉而不是读出来。
 *
 * @param {string} storagePath 形如 `storage/vault/u/1/abc/x7k2p9/preview-1a2b3c4d.png`
 * @returns {string} 绝对路径
 * @throws {Error} `INVALID_PARAM:` 前缀不合法 / 路径越界
 */
function read(storagePath) {
  const prefix = `storage/${APP}/`;
  const value = String(storagePath || '');
  if (!value.startsWith(prefix)) throw new Error(`INVALID_PARAM:不是本应用的存储路径 ${value}`);
  return resolveFile(APP, value.slice(prefix.length), { private: true });
}

/**
 * 删除一个文件（不存在不算错）
 *
 * 删盘失败**不抛**：此时 DB 行已经删了，抛错只会让前端看到「删除失败」却重试不掉。
 *
 * @param {string} storagePath 相对仓库根的存储路径
 * @returns {Promise<void>}
 */
async function remove(storagePath) {
  if (!storagePath) return;
  let abs;
  try {
    abs = read(storagePath);
  } catch (err) {
    log.warn(`⚠️ [Vault] 跳过删除：${err.message}`);
    return;
  }
  try {
    await fs.promises.unlink(abs);
  } catch (err) {
    if (err?.code !== 'ENOENT') log.warn(`⚠️ [Vault] 删文件失败 ${abs}: ${err.message}`);
  }
}

/**
 * 删除一个条目/集合的整个私有目录（条目删除 / 集合删除 / 清盘）
 *
 * @param {number|string} ownerId 归属用户 id
 * @param {string} publicId 条目对外标识或集合目录段（`collection-<id>`）
 * @returns {Promise<void>}
 */
async function removeItemDir(ownerId, publicId) {
  let dir;
  try {
    dir = path.join(appDir(APP, { private: true }), 'u', ownerSegment(ownerId), publicSegment(publicId));
  } catch (err) {
    log.warn(`⚠️ [Vault] 跳过清理目录：${err.message}`);
    return;
  }
  try {
    await fs.promises.rm(dir, { recursive: true, force: true });
  } catch (err) {
    log.warn(`⚠️ [Vault] 清理目录失败 ${dir}: ${err.message}`);
  }
}

const storageService = {
  APP,
  MAX_FILE_SIZE,
  save,
  read,
  remove,
  removeItemDir,
  sha256Of
};

export { APP, MAX_FILE_SIZE, save, read, remove, removeItemDir, sha256Of };
export default storageService;

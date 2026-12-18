/**
 * 藏宝阁头像存储（vault 自有，与共享 /user 完全隔离）
 *
 * 为什么不用共享的 `/api/user/v1/avatar`：
 *   ① 那是**共享账号系统**的头像，写进 `user_user.avatar`，影响同一账号下的其它应用 ——
 *      vault 的头像应当只属于藏宝阁（模型 `VaultUserProfile.avatarOverride` 就是为此设计）；
 *   ② 它落在 `public/user/avatars/`，URL 是 `/user/avatars/*`，不是 vault 的名字空间。
 *
 * 为什么落**私有根** `storage/vault/u/<userId>/` 而不是 `public/vault/*`：
 *   `/vault/*` 已被 `web-apps.js` 的 SPA 挂载点整段占用，公开根下 vault 的文件发不出来；
 *   所以头像落私有根，由 `GET /api/vault/v1/avatar` 鉴权下发（见 api/vault/v1/avatar.js）。
 *
 * 安全边界（与 admin/services/avatar.service.js 同构）：
 *   - 只认 MIME 白名单 + 文件头魔数，不信任客户端声明的 Content-Type；
 *   - 文件名由服务端生成（sha256 前 12 位 + 白名单扩展名），绝不用原名；
 *   - 归属写进路径 `u/<userId>/`，userId 只接受数字；
 *   - 单文件 2MB 上限（头像是小图，不该当图床）。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { appDir, ensureDir, resolveFile } from '../../../framework/persistence/storage/index.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.vault.avatar');

/** 存储门面里的 app 名 */
const APP = 'vault';
/** 头像上限 2MB */
const MAX_SIZE = 2 * 1024 * 1024;
/** 允许的图片类型 → 固定扩展名（扩展名只从本表取） */
const EXT_BY_MIME = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
/** 常见图片魔数：声明 MIME 与真实文件头必须一致 */
const MAGIC = {
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/webp': [0x52, 0x49, 0x46, 0x46]
};

/**
 * 校验并保存头像
 *
 * @param {object} params 参数
 * @param {number} params.userId 用户内部 ID（数字主键）
 * @param {Buffer} params.buffer 文件内容
 * @param {string} params.mimetype 客户端声明的 MIME
 * @returns {Promise<{url: string, key: string}>} url 是给前端的接口 URL（鉴权下发），key 是盘上相对 key
 * @throws {Error} `INVALID_PARAM:...` 校验失败
 */
async function saveAvatar({ userId, buffer, mimetype }) {
  const numericId = Number(userId);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) {
    throw new Error('INVALID_PARAM:无效的用户标识');
  }
  const ext = EXT_BY_MIME[mimetype];
  if (!ext) throw new Error('INVALID_PARAM:只支持 JPG / PNG / WebP 图片');
  if (!buffer || buffer.length === 0) throw new Error('INVALID_PARAM:文件是空的');
  if (buffer.length > MAX_SIZE) throw new Error('INVALID_PARAM:头像不能超过 2MB');

  const magic = MAGIC[mimetype];
  if (!magic.every((byte, i) => buffer[i] === byte)) {
    throw new Error('INVALID_PARAM:文件内容与图片格式不符');
  }

  // 文件名由服务端生成：只保留 hash，杜绝路径穿越与可执行扩展名
  const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 12);
  const key = `u/${numericId}/avatar-${hash}${ext}`;
  const abs = resolveFile(APP, key, { private: true });
  ensureDir(path.dirname(abs));
  await fs.promises.writeFile(abs, buffer);

  await removeOldAvatars(numericId, path.basename(abs));
  // url 走自己的 API（私有文件不能直出）：前端 <img src> 带 cookie 请求 /api/vault/v1/avatar
  return { url: '/api/vault/v1/avatar', key };
}

/**
 * 清掉该用户旧的头像文件
 *
 * @param {number} userId 用户内部 ID
 * @param {string} keep 本次新写入的文件名
 * @returns {Promise<void>}
 */
async function removeOldAvatars(userId, keep) {
  const dir = path.join(appDir(APP, { private: true }), 'u', String(userId));
  try {
    const names = await fs.promises.readdir(dir);
    await Promise.all(
      names
        .filter(name => name.startsWith('avatar-') && name !== keep)
        .map(name => fs.promises.unlink(path.join(dir, name)).catch(() => {}))
    );
  } catch (err) {
    log.warn('清理旧头像失败（不影响本次上传）', { error: err?.message });
  }
}

/**
 * 读头像文件（供下发路由流式读取）
 *
 * @param {number} userId 用户内部 ID
 * @param {string} key 盘上相对 key（来自 avatarOverride）
 * @returns {{stream: fs.ReadStream, mime: string}|null} 文件不存在返回 null
 */
function readAvatar(userId, key) {
  const numericId = Number(userId);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) return null;
  // key 必须是本用户目录下的 avatar-*，杜绝越权读别人的头像
  if (typeof key !== 'string' || !new RegExp(`^u/${numericId}/avatar-[a-f0-9]{12}\\.(jpg|png|webp)$`).test(key)) {
    return null;
  }
  let abs;
  try {
    abs = resolveFile(APP, key, { private: true });
  } catch {
    return null;
  }
  if (!fs.existsSync(abs)) return null;
  const ext = path.extname(abs);
  const mime = ext === '.jpg' ? 'image/jpeg' : ext === '.png' ? 'image/png' : 'image/webp';
  return { stream: fs.createReadStream(abs), mime };
}

const avatarService = { saveAvatar, readAvatar, MAX_SIZE, APP };
export default avatarService;

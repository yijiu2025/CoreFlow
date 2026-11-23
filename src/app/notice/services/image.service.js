/**
 * 通知图片上传
 *
 * 发送通知时附带图片：文件落 `public/notice/images/u/<userId>/<sha>.<ext>`，
 * 由 @fastify/static 直出，返回稳定 URL。站内消息与邮件正文都引用这个 URL。
 *
 * 安全边界（与 admin 头像上传同一套，见 app/admin/services/avatar.service.js）：
 *   - 只认 MIME 白名单 + 文件头魔数，不信任客户端声明的 Content-Type；
 *   - 文件名由服务端按内容 hash 生成，绝不用用户原名（路径穿越 / .php 伪装）；
 *   - 单图 5MB 上限，防止把通知当图床；
 *   - 路径一律走 storage 门面（resolveFile/publicUrl），不自己数 ../。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ensureDir, resolveFile, publicUrl } from '../../../framework/persistence/storage/index.js';

const APP = 'notice';
/** 单张图片 5MB（图片比头像大，但仍不让通知变图床） */
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
/** 单次最多 6 张 */
const MAX_IMAGES = 6;
/** 允许的图片类型 → 固定扩展名 */
const EXT_BY_MIME = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
/** 文件头魔数：声明 MIME 与真实内容必须一致 */
const MAGIC = {
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/webp': [0x52, 0x49, 0x46, 0x46],
  'image/gif': [0x47, 0x49, 0x46, 0x38]
};

/**
 * 校验并保存一张通知图片
 *
 * @param {object} params 参数
 * @param {number} params.userId 上传者内部 ID
 * @param {Buffer} params.buffer 文件内容
 * @param {string} params.mimetype 客户端声明的 MIME
 * @returns {Promise<{url: string, size: number}>} 可访问 URL（形如 /notice/images/u/1/abc.jpg）
 * @throws {Error} `INVALID_PARAM:...` 校验失败
 */
async function saveImage({ userId, buffer, mimetype }) {
  const ext = EXT_BY_MIME[mimetype];
  if (!ext) throw new Error('INVALID_PARAM:只支持 JPG / PNG / WebP / GIF 图片');
  if (!buffer || buffer.length === 0) throw new Error('INVALID_PARAM:文件是空的');
  if (buffer.length > MAX_IMAGE_SIZE) throw new Error('INVALID_PARAM:单张图片不能超过 5MB');

  const magic = MAGIC[mimetype];
  if (!magic.every((byte, i) => buffer[i] === byte)) {
    throw new Error('INVALID_PARAM:文件内容与图片格式不符');
  }

  // 文件名纯由服务端生成：内容 hash + 白名单扩展名，不用用户原名
  const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
  const key = `images/u/${Number(userId)}/img-${hash}${ext}`;
  const abs = resolveFile(APP, key);
  ensureDir(path.dirname(abs));
  // 同内容重复上传直接复用，不重复写盘
  if (!fs.existsSync(abs)) await fs.promises.writeFile(abs, buffer);

  return { url: publicUrl(APP, key), size: buffer.length };
}

const imageService = { saveImage, MAX_IMAGE_SIZE, MAX_IMAGES, APP };

export { imageService, MAX_IMAGE_SIZE, MAX_IMAGES };
export default imageService;

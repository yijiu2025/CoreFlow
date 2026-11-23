/**
 * 通知图片上传
 *
 * POST /notice/v1/images  multipart 字段 `file`
 *
 * 上传得到的 URL 供「发送通知」的 images 参数使用（站内消息与邮件正文都引用）。
 * 走上传而不是填外链：外链会随对方站点失效 / 防盗链变成裂图。
 *
 * 校验（MIME + 魔数 + 服务端文件名）在 image.service，这里只做路由与身份。
 * 权限复用 notice:send —— 能发通知的人才能传图。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { NOTICE_PERMISSIONS } from '../../../app/notice/permission/index.js';
import imageService from '../../../app/notice/services/image.service.js';

async function registerImageRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeImage',
    alias: '通知图片',
    description: '上传通知正文里引用的图片',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'noticeUploadImage',
    alias: '上传通知图片',
    method: 'POST',
    url: '/images',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    handler: async (request, reply) => {
      const file = await request.file();
      if (!file) return reply.result.fail('没有收到文件');

      // 与其他自助接口同口径：直接用会话里的数字主键，服务凭证（无 uid）也能上传
      const userId = Number(request.state.user?.userId);
      if (!Number.isInteger(userId) || userId <= 0) return reply.result.fail('当前凭证没有用户身份');

      try {
        const buffer = await file.toBuffer();
        const result = await imageService.saveImage({ userId, buffer, mimetype: file.mimetype });
        return reply.result.success('已上传', result);
      } catch (err) {
        return reply.result.fail(err?.message?.replace(/^INVALID_PARAM:/, '') || '图片上传失败');
      }
    }
  });
}

export default registerImageRoutes;

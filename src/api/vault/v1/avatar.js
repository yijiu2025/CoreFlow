/**
 * 藏宝阁 · 应用内头像与展示资料
 *
 * POST /api/vault/v1/avatar        上传头像（写 VaultUserProfile.avatarOverride）
 * GET  /api/vault/v1/avatar        读当前头像（鉴权下发私有文件流）
 * PUT  /api/vault/v1/profile       更新应用内展示昵称（写 displayName）
 *
 * 🔴 全部落在 **vault 自己的名字空间**：文件存 `storage/vault/u/<userId>/`，
 *    路径写 `vault_user_profiles.avatar_override`。与共享 `/api/user/*` 完全隔离 ——
 *    共享账号的头像属于「人」，vault 的头像属于「这个人在藏宝阁的档案」。
 *
 * 🔴 头像文件落私有根（不是 public/vault）：`/vault/*` 已被 SPA 挂载点占用，
 *    公开根下发不出来；所以 <img src> 指向本 GET 接口，带 sid_vault cookie 鉴权读取。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import avatarService from '../../../app/vault/services/avatar.service.js';
import profileService from '../../../app/vault/services/profile.service.js';

/** 把 service 抛的 `INVALID_PARAM:xxx` 转成 400，不回显堆栈 */
function badRequest(reply, err, fallback) {
  const msg = String(err?.message || '');
  if (msg.startsWith('INVALID_PARAM:')) {
    return reply.code(400).send({ code: 400, message: msg.slice('INVALID_PARAM:'.length), data: null });
  }
  return reply.code(500).send({ code: 500, message: fallback, data: null });
}

/**
 * 读当前生效的头像 key
 * 优先 vault 自己的覆盖值，回落共享 User.avatar（兼容还没有覆盖值的老用户）
 */
async function resolveAvatar(user) {
  const userId = Number(user?.userId) || 0;
  let override = '';
  if (userId) {
    const profile = await profileService.getProfile(userId);
    override = profile?.avatarOverride || '';
  }
  if (override) return { key: override, own: true };
  return { key: user?.avatar || '', own: false };
}

async function registerAvatarRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultAvatar',
    alias: '藏宝阁头像与资料',
    description: '应用内头像上传/下发与展示昵称（vault_user_profiles，与共享账号隔离）',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  /** POST /avatar —— 上传头像并立即生效 */
  registerSecureRoute(fastify, {
    name: 'vaultUploadAvatar',
    alias: '上传头像',
    method: 'POST',
    url: '/avatar',
    requireLogin: true,
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    handler: async (request, reply) => {
      const userId = Number(request.state?.user?.userId) || 0;
      if (!userId) return reply.code(401).send({ code: 401, message: '未登录', data: null });
      try {
        const file = await request.file();
        if (!file) return reply.code(400).send({ code: 400, message: '请选择图片文件', data: null });

        const chunks = [];
        let total = 0;
        for await (const chunk of file.file) {
          total += chunk.length;
          if (total > avatarService.MAX_SIZE) {
            return reply.code(413).send({ code: 413, message: '头像不能超过 2MB', data: null });
          }
          chunks.push(chunk);
        }
        const buffer = Buffer.concat(chunks);
        const { url, key } = await avatarService.saveAvatar({
          userId,
          buffer,
          mimetype: file.mimetype
        });
        await profileService.patchProfile(userId, { avatarOverride: key });
        return reply.result.success('头像已更新', { avatar: url });
      } catch (err) {
        if (err?.code === 'FST_REQ_FILE_TOO_LARGE' || err?.code === 'FST_FILES_LIMIT') {
          return reply.code(413).send({ code: 413, message: '头像不能超过 2MB', data: null });
        }
        return badRequest(reply, err, '头像上传失败，请稍后重试');
      }
    }
  });

  /** GET /avatar —— 鉴权下发头像文件流 */
  registerSecureRoute(fastify, {
    name: 'vaultGetAvatar',
    alias: '获取头像',
    method: 'GET',
    url: '/avatar',
    requireLogin: true,
    handler: async (request, reply) => {
      const user = request.state?.user || {};
      try {
        const { key, own } = await resolveAvatar(user);
        if (!key) return reply.code(404).send({ code: 404, message: '尚未设置头像', data: null });

        if (!own) {
          // 共享账号头像：可能是 /user/avatars/... 相对路径或外链，直接 302 让浏览器取
          if (/^https?:\/\//i.test(key)) return reply.redirect(key);
          // 本地共享头像在 public/user 下，交给静态服务（同域相对路径）
          if (key.startsWith('/user/')) return reply.redirect(key);
          return reply.code(404).send({ code: 404, message: '头像地址无效', data: null });
        }

        const found = avatarService.readAvatar(Number(user.userId) || 0, key);
        if (!found) return reply.code(404).send({ code: 404, message: '头像文件不存在', data: null });
        reply.header('X-Content-Type-Options', 'nosniff');
        reply.header('Cache-Control', 'private, max-age=60');
        return reply.type(found.mime).send(found.stream);
      } catch (err) {
        return reply.code(500).send({ code: 500, message: '读取头像失败', data: null });
      }
    }
  });

  /** PUT /profile —— 更新应用内展示昵称 */
  registerSecureRoute(fastify, {
    name: 'vaultUpdateProfile',
    alias: '更新应用内资料',
    method: 'PUT',
    url: '/profile',
    requireLogin: true,
    schema: {
      body: {
        type: 'object',
        properties: { displayName: { type: 'string', maxLength: 80 } }
      }
    },
    handler: async (request, reply) => {
      const userId = Number(request.state?.user?.userId) || 0;
      if (!userId) return reply.code(401).send({ code: 401, message: '未登录', data: null });
      const raw = request.body?.displayName;
      const displayName = typeof raw === 'string' ? raw.trim() : '';
      if (!displayName) return reply.code(400).send({ code: 400, message: '昵称不能为空', data: null });
      try {
        const row = await profileService.patchProfile(userId, { displayName });
        return reply.result.success('已保存', {
          displayName: row.displayName || '',
          avatar: row.avatarOverride ? '/api/vault/v1/avatar' : ''
        });
      } catch (err) {
        return badRequest(reply, err, '保存失败');
      }
    }
  });
}

export default registerAvatarRoutes;

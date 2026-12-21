/**
 * 藏宝阁文件面
 *
 *   POST   /api/vault/v1/items/:publicId/files          multipart 上传（字段 role + file，同 role 追加）
 *   GET    /api/vault/v1/items/:publicId/files/:role    流式下发（`?i=` 取同 role 的第 N 张，0 = 主图）
 *   DELETE /api/vault/v1/items/:publicId/files/:role    删单个文件（`?i=` 指定第 N 张，0 = 主图）
 *
 * 一个 role 可以有多个文件：按上传先后排列，第一张是主图；地址不带 `?i=` 时一律取主图。
 *
 * 安全边界：
 *   · 上传**只认服务端嗅探**的 MIME（`storage.service.save`），客户端 Content-Type 进日志后就丢；
 *   · 盘上文件名由 role + sha256 前 8 位生成，用户原名只回填 `Content-Disposition`；
 *   · 下发一律 `X-Content-Type-Options: nosniff`，private 条目 `Cache-Control: private, no-store`。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import path from 'node:path';
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import itemService from '../../../app/vault/services/item.service.js';
import fileService from '../../../app/vault/services/file.service.js';
import { contentTypeOf } from '../../../app/vault/utils/mime.js';

/** publicId 路径参数 */
const PUBLIC_ID_SCHEMA = { type: 'string', minLength: 6, maxLength: 32, pattern: '^[A-Za-z0-9_-]+$' };
/** role 路径/查询参数：格式只保证 URL 安全；合法性（是否由积木声明）在 service 里判 */
const ROLE_SCHEMA = { type: 'string', minLength: 1, maxLength: 32, pattern: '^[\\u4e00-\\u9fa5A-Za-z0-9_-]+$' };
/** 同 role 内第几张（按当前列表位置，从 0 起；0 = 主图，缺省取主图） */
const FILE_INDEX_SCHEMA = { type: 'integer', minimum: 0, default: 0 };

/**
 * 可内联展示的类型（其余强制按附件下载，避免浏览器把上传内容当页面渲染）
 *
 * 🔴 排除 image/svg+xml：SVG 可携带脚本，直接导航到文件 URL 会在 API 源执行脚本；
 *    上传的 SVG 一律按附件下发（`<img>` 里仍可正常显示）。
 */
const INLINE_MIME = /^(image\/(png|jpeg|webp|gif|avif)|video\/|audio\/|application\/pdf$|text\/plain$)/;

/**
 * 内联 HTML 预览响应的 CSP：与前端 iframe 的 sandbox="allow-scripts" 对齐。
 * 即使受害者直接顶层打开 `?inline=1` 的 URL，也是不透明源 —— 脚本能跑动效，
 * 但拿不到本源的 cookie / DOM / 同源接口权限。
 */
const PREVIEW_HTML_CSP = 'sandbox allow-scripts';

/**
 * 从 multipart 请求里取 role
 *
 * 优先 `?role=`：字段顺序不受控时（file 先到、role 后到），`file.fields` 可能还空着；
 * 其次才是表单字段，且要求它排在 file 之前 —— 这两点写进 `/taxonomy` 的 writeFlow 说明。
 *
 * @param {import('fastify').FastifyRequest} request 请求
 * @param {object} file multipart 文件对象
 * @returns {string} role
 */
function resolveRole(request, file) {
  const fromQuery = String(request.query?.role || '').trim();
  if (fromQuery) return fromQuery;
  const field = file?.fields?.role;
  const value = Array.isArray(field) ? field[0]?.value : field?.value;
  return String(value || '').trim();
}

/**
 * 从 multipart 请求里取显式封面类型（仅 role=cover 有意义）
 *
 * 与 role 同款顺序策略：优先 `?coverType=`，其次表单字段。闭集校验在
 * `file.service.upload` 里做（`normalizeCoverType`），这里只透传。
 *
 * @param {import('fastify').FastifyRequest} request 请求
 * @param {object} file multipart 文件对象
 * @returns {string} coverType（image / url / html / ''）
 */
function resolveCoverType(request, file) {
  const fromQuery = String(request.query?.coverType || '').trim();
  if (fromQuery) return fromQuery;
  const field = file?.fields?.coverType;
  const value = Array.isArray(field) ? field[0]?.value : field?.value;
  return String(value || '').trim();
}

async function registerFileRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultFiles',
    alias: '藏宝阁文件',
    description: '按 role 上传（同 role 可多张）/ 删除 / 下发文件',
    prefix: '/v1',
    enabled: true,
    requireLogin: true,
    rateLimit: { max: 120, timeWindow: '1 minute' }
  });

  registerSecureRoute(fastify, {
    name: 'vaultUploadFile',
    alias: '上传文件',
    method: 'POST',
    url: '/items/:publicId/files',
    requireLogin: true,
    schema: {
      params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } },
      querystring: {
        type: 'object',
        properties: {
          role: ROLE_SCHEMA,
          /** 显式封面类型（仅 role=cover 用；image / url / html），闭集校验在 service */
          coverType: { type: 'string', enum: ['image', 'url', 'html'] }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const viewerId = itemService.requireUserId(request.state?.user);
        // 先判写权限再收文件体：别人的条目不该白白吃掉 100MB 带宽（创作者本人/管理员可写）
        const item = await itemService.loadOwned({
          viewerId,
          roles: request.state?.user?.roles || [],
          permissions: request.state?.user?.permissions || {},
          publicId: request.params.publicId
        });

        const file = await request.file();
        if (!file) return reply.result.fail('没有收到文件（multipart 字段名应为 file）');

        const role = resolveRole(request, file);
        const coverType = resolveCoverType(request, file);
        // role 合法性（是否由该条目模板的积木声明）与 MIME 白名单均在 file.service.upload 内解析，
        // 这里不做闭集校验 —— role 定义权在 DB 的积木 file_slots。

        const buffer = await file.toBuffer();
        const view = await fileService.upload({
          item,
          role,
          buffer,
          filename: file.filename,
          clientMime: file.mimetype,
          coverType
        });
        return reply.result.success('已上传', { file: view });
      } catch (err) {
        // multipart 自己的体积上限错误（全局 200MB）单独翻译：它不是业务校验，是请求被截断
        if (err?.code === 'FST_REQ_FILE_TOO_LARGE' || err?.code === 'FST_FILES_LIMIT') {
          return reply.result.fail('文件超过上传上限或一次传了多个文件', null, 413);
        }
        return itemService.mapServiceError(reply, err, '上传文件失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultDownloadFile',
    alias: '获取文件',
    method: 'GET',
    url: '/items/:publicId/files/:role',
    /*
     * 🔴 决策记录（2026-12-10 团队裁决）：**匿名读 public 文件，永远不做。**
     *
     * `architecture.md` §5 表格里写过「public 条目允许匿名」，但那是实现前的一厢情愿：
     * 守卫是**三级级联**（系统 → 模块 → API，见 `guard.js` 的 `createGuard`），
     * 系统级先跑。只要 `system.json` 的 `requireLogin: true`，这里写 false 也拿不到请求；
     * 想开匿名只能把系统级改成 false，再给全部 14 个端点逐个补 `requireLogin: true` ——
     * 漏一个就是裸奔。收益（让不持令牌的调用方读 public 条目）远小于这个风险。
     *
     * 所以 `visibility='public'` 的语义是「**跨用户可读**」，不是「无需认证」：
     * 任何登录用户都能读别人标了 public 的条目，未登录一律 401（含 public）。
     * 归属判据照旧在 service（`loadReadable`），路由这里不重复判。
     */
    requireLogin: true,
    schema: {
      params: {
        type: 'object',
        required: ['publicId', 'role'],
        properties: { publicId: PUBLIC_ID_SCHEMA, role: ROLE_SCHEMA }
      },
      querystring: {
        type: 'object',
        properties: {
          i: FILE_INDEX_SCHEMA,
          /**
           * 预览模式：仅对 text/html 生效，把 Content-Disposition 从 attachment
           * 切成 inline，让 iframe 能直接渲染（配合前端 sandbox 隔离）。
           * 不写这个参数时 HTML 仍是下载，避免变成任意 XSS 落点。
           */
          inline: { type: 'string', enum: ['1'] },
          /**
           * 封面内容版本戳：前端换封面后带一个时间戳，让 URL 变化以绕开
           * <img>/<iframe> 的 DOM src 复用（src 字符串不变时浏览器不会重发请求）。
           * 后端不解释它，只声明以免 AJV 严格模式把它当未知参数拒绝。
           */
          v: { type: 'string' }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const viewerId = Number(request.state?.user?.userId) || 0;
        // 可见性判据必须带会话角色：vip_only / admin_only 条目需要对应会员/管理员角色
        const roles = request.state?.user?.roles || [];
        const item = await itemService.loadReadable({ viewerId, roles, publicId: request.params.publicId });
        const { file, stream } = await fileService.readStream({
          item,
          role: request.params.role,
          index: request.query?.i ?? 0
        });

        const isPublic = item.visibility === 'public';
        const filename = file.name || path.basename(file.storagePath);
        /*
         * 🔴 text/html 默认仍是 attachment（不让上传的 HTML 变成任意 XSS 落点）。
         *    只有显式 `?inline=1` 的预览请求才切成 inline —— 前端 iframe 用
         *    `sandbox="allow-scripts"`（不给 allow-same-origin）加载，脚本能跑动效，
         *    但拿不到父页 cookie/DOM、也无法以当前用户身份调同源 API。
         */
        const previewInline = request.query?.inline === '1' && file.mime === 'text/html';
        const inline = previewInline || INLINE_MIME.test(file.mime);

        reply.header('X-Content-Type-Options', 'nosniff');
        if (previewInline) reply.header('Content-Security-Policy', PREVIEW_HTML_CSP);
        reply.header('Cache-Control', isPublic ? 'public, max-age=60' : 'private, no-store');
        reply.header(
          'Content-Disposition',
          `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(filename)}`
        );
        return reply.type(contentTypeOf(file.mime)).send(stream);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取文件失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultRemoveFile',
    alias: '删除文件',
    method: 'DELETE',
    url: '/items/:publicId/files/:role',
    requireLogin: true,
    schema: {
      params: {
        type: 'object',
        required: ['publicId', 'role'],
        properties: { publicId: PUBLIC_ID_SCHEMA, role: ROLE_SCHEMA }
      },
      querystring: { type: 'object', properties: { i: FILE_INDEX_SCHEMA } }
    },
    handler: async (request, reply) => {
      try {
        // 删权限判据在 service（`loadDeletable` → `canDelete`）：`vault:item:delete` + 归属（创建者本人/管理员）
        const result = await fileService.removeFile({
          viewerId: itemService.requireUserId(request.state?.user),
          roles: request.state?.user?.roles || [],
          permissions: request.state?.user?.permissions || {},
          publicId: request.params.publicId,
          role: request.params.role,
          index: request.query?.i ?? 0
        });
        return reply.result.success('已删除', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '删除文件失败');
      }
    }
  });
}

export default registerFileRoutes;

/**
 * 前端产物挂载钩子（同源路径前缀部署）
 *
 * ════════════════════════════════════════════════════════════════════
 * 它做什么
 * ════════════════════════════════════════════════════════════════════
 * 启动时遍历已登记的应用配置（`src/app/<app>/config.js`），对声明了
 * `web.enabled=true` 的应用，把 `webapps/<appId>/` 的产物挂到 `web.prefix`：
 *
 *   /admin/…  → webapps/admin/…    （管理前端）
 *   /auth/…   → webapps/oauth21/…  （登录页，prefix 来自配置，目录名仍是 appId）
 *
 * 一份产物可以挂任意前缀，靠两件事支撑：
 *   ① Vite `base: './'` —— 产物里是 `./assets/xxx` 相对路径；
 *   ② 本模块返回 HTML 时注入 `<base href="{prefix}/">` —— 相对路径固定基于挂载点，
 *      深链刷新（/admin/a/b）也不会把 ./assets 指到 /admin/a/assets。
 *
 * ════════════════════════════════════════════════════════════════════
 * 为什么不复用 @fastify/static
 * ════════════════════════════════════════════════════════════════════
 * @fastify/static 已经以 root=public/ prefix=/ 注册（上传文件直出），它占着
 * `GET /*` 通配。再注册一个 prefix=/admin 的实例会造成两个 wildcard 冲突。
 * 这里改用**单个参数通配路由** `/:prefix/*`：
 *   - 具体业务路由（如 /admin/v1/apps）优先级高于参数路由，不会被吃掉；
 *   - 参数路由优先级高于 /* ，能截住前端产物请求；
 *   - handler 里只服务"声明了 web 且 prefix 匹配"的应用，其余交回 404。
 *
 * 🔴 challenge.html 是独立入口（人机验证页），必须精确命中真实文件，
 *    不能被 SPA 回退吞成 index.html —— 见 serveFile 里的存在性判断顺序。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import fs from 'node:fs';
import path from 'node:path';

import { WEBAPPS_ROOT } from '../../config/paths.js';
import { listAppConfigs } from '../../config/app-registry.js';

/** 常见静态资源 MIME（够用即可；未知扩展名交回 octet-stream） */
const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8'
});

/**
 * 从应用配置里收集"启用前端挂载"的路由表
 *
 * @returns {Array<{appId:string, prefix:string, dir:string, spa:boolean, injectBase:boolean}>}
 */
function listWebMounts() {
  const mounts = [];
  for (const config of listAppConfigs()) {
    const web = config?.web;
    if (!web || web.enabled !== true) continue;
    const appId = String(config.app_id || '');
    const prefix = normalizePrefix(web.prefix);
    if (!appId || !prefix) continue;
    /* index.html 所在子目录：默认 = appId，可显式覆盖 */
    const dir = String(web.dir || appId);
    mounts.push({
      appId,
      prefix,
      dir,
      spa: web.spa !== false,
      injectBase: web.injectBase !== false
    });
  }
  /* 长前缀优先：/admin 和 /admin/x 同时存在时先匹配更具体的 */
  return mounts.sort((a, b) => b.prefix.length - a.prefix.length);
}

/** 前缀归一：去尾斜杠、保证以 / 开头；空串视为无效 */
function normalizePrefix(raw) {
  let p = String(raw || '').trim();
  if (!p) return '';
  if (!p.startsWith('/')) p = `/${p}`;
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p;
}

/**
 * 安全解析产物内的相对路径，拒绝越界（zip-slip / 目录穿越）
 *
 * @param {string} root 应用产物根目录（绝对路径）
 * @param {string} rel URL 里的相对路径
 * @returns {string|null} 绝对路径；越界时 null
 */
function safeResolve(root, rel) {
  const target = path.resolve(root, rel);
  const base = path.resolve(root) + path.sep;
  if (target !== path.resolve(root) && !target.startsWith(base)) return null;
  return target;
}

/**
 * 把 <base href="/prefix/"> 注入 HTML 的 <head> 之后
 *
 * 只在 HTML 上做；注入失败（无 <head>）时原样返回 —— 相对路径仍能工作，
 * 只是深链刷新可能错位，交由部署者检查产物完整性。
 *
 * @param {string} html index.html 内容
 * @param {string} prefix 挂载前缀
 * @returns {string}
 */
function injectBase(html, prefix) {
  const href = `${prefix}/`;
  const tag = `<base href="${href}">`;
  const headOpen = /<head[^>]*>/i;
  if (!headOpen.test(html)) return html;
  return html.replace(headOpen, match => `${match}${tag}`);
}

/**
 * 注册前端挂载路由
 *
 * 必须在 initLoader（app 配置已加载）之后调用。
 *
 * @param {import('fastify').FastifyInstance} app - Fastify 实例
 * @returns {void}
 */
function registerWebApps(app) {
  const mounts = listWebMounts();
  if (mounts.length === 0) return;

  /* 无尾斜杠 → 302 到带斜杠，保证 <base href> 与相对路径解析一致 */
  app.get('/:prefix', async (request, reply) => {
    const prefix = `/${request.params.prefix}`;
    const mount = mounts.find(m => m.prefix === prefix);
    if (!mount) return reply.callNotFound();
    const query = request.url.includes('?') ? request.url.slice(request.url.indexOf('?')) : '';
    return reply.redirect(`${prefix}/${query}`, 302);
  });

  app.get('/:prefix/*', async (request, reply) => {
    const prefix = `/${request.params.prefix}`;
    const mount = mounts.find(m => m.prefix === prefix);
    if (!mount) return reply.callNotFound();

    /* request.params['*'] 是产物内的相对路径（Fastify 通配参数） */
    const rel = String(request.params['*'] || '').replace(/^\/+/, '');
    const root = path.join(WEBAPPS_ROOT, mount.dir);
    const target = rel ? safeResolve(root, rel) : path.join(root, 'index.html');
    if (!target) return reply.code(403).send('Forbidden');

    /* 1. 真实文件存在 → 直接发（challenge.html / assets / favicon 等） */
    try {
      if (fs.existsSync(target) && fs.statSync(target).isFile()) {
        if (target.endsWith('.html')) {
          /* HTML 每次都读：需要注入 <base>；产物更新也不需要清缓存 */
          const html = fs.readFileSync(target, 'utf8');
          const body = mount.injectBase ? injectBase(html, prefix) : html;
          return reply.type('text/html; charset=utf-8').send(body);
        }
        const mime = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
        /* 带 hash 的资源长缓存；无 hash 的（favicon 等）短缓存 */
        const immutable = /-[A-Za-z0-9_]{8,}\.[a-z0-9]+$/i.test(path.basename(target));
        const cache = immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';
        return reply.type(mime).header('Cache-Control', cache).send(fs.createReadStream(target));
      }
    } catch {
      /* 读文件异常（权限等）→ 落到 404/SPA 回退，不把堆栈抛给用户 */
    }

    /* 2. 文件不存在：SPA 回退到 index.html（前端路由深链） */
    if (mount.spa) {
      const index = path.join(root, 'index.html');
      try {
        if (fs.existsSync(index)) {
          const html = fs.readFileSync(index, 'utf8');
          const body = mount.injectBase ? injectBase(html, prefix) : html;
          return reply.type('text/html; charset=utf-8').send(body);
        }
      } catch {
        /* 同上，落 404 */
      }
    }

    /* 3. 都不命中 → 404（交回全局 notFound / 错误处理器） */
    return reply.callNotFound();
  });
}

export { listWebMounts, registerWebApps };

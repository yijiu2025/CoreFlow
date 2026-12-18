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
 * 应用控制台（`web.console`）
 * ════════════════════════════════════════════════════════════════════
 * 应用可在 `config.js` 里额外声明
 * `web.console = { enabled, prefix, dir, mode, label, sections }`，平台据此把
 * **同一份产物的第二个挂载点**挂到 `console.prefix`，供"应用管理页"同源 iframe
 * 嵌入（mode=embed）或直接跳转（mode=redirect）。
 *
 * 🔴 控制台必须是**独立 prefix**，不能复用主挂载点：
 *    HTML 返回时注入的 `<base href>` 要指到 console 子目录，相对资源
 *    （`./assets/…`）才会解析到 `<consolePrefix>/assets/…`；若与主挂载点同前缀，
 *    相对路径会解析到主应用的根，两个前端就搅在一起了。因此 `console.prefix`
 *    缺失时**直接跳过**（不给 `/${appId}-console` 之类默认值，避免与已有挂载点
 *    静默撞车）—— 配错就是"没挂"，启动期一眼可见。
 *
 * 🔴 两个应用声明同一个 prefix 是**越权挂载面**（导入包写 `web.prefix: '/admin'`
 *    就能抢平台前端），`listWebMounts` 会告警并丢弃后来者，不静默抢占。
 *
 * ════════════════════════════════════════════════════════════════════
 * HTML 入口的会话闸门（`requireAuth`）
 * ════════════════════════════════════════════════════════════════════
 * 两个挂载点的 `requireAuth` **默认值刻意相反**：
 *   - 主挂载点（`web.prefix`）默认 false：`/admin` 这类主壳必须"壳先起来，
 *     SPA 自己调 API 拿到 401 再跳登录"，先拦成 403 会打断这条既有链路；
 *     `/auth` 是 oauth21 的登录页，拦了登录流程直接死锁。想收紧的应用可显式
 *     写 `web.requireAuth = true`。
 *   - 控制台挂载点（`web.console.prefix`）默认 true：它本身就是"必须先有会话
 *     才能看"的东西（平台同源 iframe 里的应用管理页），未登录时渲染出来也无
 *     意义。需要放开时显式写 `web.console.requireAuth = false`。
 *
 * 🔴 只拦 HTML，不拦静态资源：产物里只有代码没有数据，拦 `.js`/`.css`/图片
 *    会让 `<link>`/`<script>` 一起 403，页面一片空白反而更难排查；数据面由
 *    各 API 的 401 兜底。
 *
 * 🔴 判定会话**不能**用 `request.state.user`：它由 auth 插件的 onRequest 按
 *    `resolveRequestApp()` 的路径前缀选 cookie，`/crm-console/…` 这种非 `/api/`
 *    路径解析出的 appId 是 null → 只读裸 `sid`，而登录写的是 `sid_<appId>`，
 *    裸 sid 根本不存在 ⇒ 它恒为 null，用它判断会 100% 误杀。这里改为显式按
 *    挂载点的 appId 调 `getSession({ appId })`。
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
import { PUBLIC_ROOT } from '../../persistence/storage/index.js';
/* 会话判定走 auth 门面（本项目约定：跨模块 import 一律走门面，不直连 session/） */
import { checkAppAccess, getSession } from '../../security/auth/index.js';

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
 * 一个应用最多产出**两个**挂载点：
 *   ① 主挂载点（`web.prefix`）—— 应用自身前端；
 *   ② 控制台挂载点（`web.console.prefix`，需 `web.console.enabled === true`）——
 *      同一份产物（或其 console 子目录）的第二个入口，供平台同源 iframe 嵌入。
 *
 * 返回前按 prefix 去重：同前缀只保留排序后的第一个，其余告警丢弃（理由见下方注释）。
 *
 * @returns {Array<{appId:string, prefix:string, dir:string, spa:boolean, injectBase:boolean, requireAuth:boolean, console?:boolean}>}
 */
function listWebMounts() {
  const mounts = [];
  for (const config of listAppConfigs()) {
    const web = config?.web;
    /*
     * 主挂载点与控制台是**两个独立开关**。
     *
     * 早先这里是 `if (!web || web.enabled !== true) continue;` —— 一个应用只要没开
     * 用户端前端，控制台就一起挂不上。但「平台型应用」本来就可能只有后台没有前端
     * （firewall / notice / guard 都没有面向终端用户的页面），要求它们为了挂个控制台
     * 再声明一个空的 `web.prefix` 等于凭空造一个 404 的挂载点。
     *
     * 现在的判据：`web.enabled === true` 才挂主挂载点；`web.console.enabled === true`
     * 就挂控制台，两者互不依赖。
     */
    if (!web) continue;
    const appId = String(config.app_id || '');
    if (!appId) continue;

    /* index.html 所在子目录：默认 = appId，可显式覆盖 */
    const dir = String(web.dir || appId);
    const prefix = web.enabled === true ? normalizePrefix(web.prefix) : '';
    if (prefix) {
      mounts.push({
        appId,
        prefix,
        dir,
        spa: web.spa !== false,
        injectBase: web.injectBase !== false,
        /*
         * 主挂载点默认**不拦**（requireAuth=false）：
         *   - `/auth`（oauth21 登录页）拦了 = 登录流程死锁；
         *   - `/admin` 主壳的既有未登录处理是"壳先起来 → SPA 调 API 拿 401 → 跳登录"，
         *     这里提前 403 会把这条链路打断。
         * 确实需要"必须先有会话"的应用可显式写 `web.requireAuth = true`。
         */
        requireAuth: web.requireAuth === true
      });
    }

    /* 控制台：同一份产物的第二个挂载点（为什么必须独立 prefix 见文件头注释） */
    const consoleCfg = web.console;
    if (consoleCfg && consoleCfg.enabled === true) {
      const consolePrefix = normalizePrefix(consoleCfg.prefix);
      /* 前缀为空 ⇒ 没配好，不挂；与主挂载点相同 ⇒ 相对资源会解析错，同样跳过 */
      if (consolePrefix && consolePrefix !== prefix) {
        mounts.push({
          appId,
          prefix: consolePrefix,
          dir: String(consoleCfg.dir || `${dir}/console`),
          spa: true,
          injectBase: true,
          console: true,
          /*
           * 控制台默认**要拦**（requireAuth=true）：它是"必须先有会话才能看"的
           * 东西（平台同源 iframe 里的应用管理页），未登录渲染出来没有意义。
           * 与主挂载点默认值相反是刻意的：主壳需要先起来自己跳登录，控制台不需要。
           * 需要放开时显式写 `web.console.requireAuth = false`。
           */
          requireAuth: consoleCfg.requireAuth !== false
        });
      }
    }
  }
  /* 长前缀优先：/admin 和 /admin/x 同时存在时先匹配更具体的 */
  mounts.sort((a, b) => b.prefix.length - a.prefix.length);

  /*
   * 前缀去重（越权挂载面的封堵点）。
   *
   * `registerWebApps` 用 `mounts.find(m => m.prefix === prefix)` 取第一个命中，两个应用
   * 声明同一个 prefix 时后者会被**静默吃掉** —— 导入包只要写 `web.prefix: '/admin'`
   * 就能抢走平台前端。这里显式告警并丢弃后来者，保留排序后的第一个（最长前缀优先）。
   */
  const ownerByPrefix = new Map();
  const unique = [];
  for (const mount of mounts) {
    const owner = ownerByPrefix.get(mount.prefix);
    if (owner) {
      process.emitWarning(
        `[WebApps] 挂载前缀冲突，已忽略后者: prefix=${mount.prefix}, appId=${mount.appId}, 已被 appId=${owner} 占用`
      );
      continue;
    }
    ownerByPrefix.set(mount.prefix, mount.appId);
    unique.push(mount);
  }
  return unique;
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
 * public/ 下的真实文件兜底直出
 *
 * 🔴 `/:prefix/*` 参数通配的优先级**高于** @fastify/static 的 `/*`。所以挂在 public/
 *    下的文件（头像 `/admin/u/1/avatar-x.jpg`、用户上传 `/user/avatars/x.jpg`）会先
 *    被本路由截住。若挂载点同名（`/admin` 既是前端产物又是上传目录），产物里没有
 *    `u/1/...` 就会落进 SPA 回退把 index.html 当图片发出去 —— 浏览器解码失败显示裂图，
 *    界面表现为「更换头像无效」，但上传其实成功了、控制台也没有任何报错。
 *
 * 不注入 <base>、不过 gateHtml：与 @fastify/static 行为一致，纯静态直出。
 *
 * @param {object} reply Fastify 响应
 * @param {string} rel 相对 public/ 根的路径（如 `admin/u/1/avatar-x.jpg`）
 * @returns {object|null} 命中返回 reply，未命中返回 null（交给调用方继续）
 */
function tryServePublic(reply, rel) {
  const target = safeResolve(PUBLIC_ROOT, rel);
  if (!target) return null;
  try {
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return null;
    const mime = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
    return reply.type(mime).header('Cache-Control', 'public, max-age=3600').send(fs.createReadStream(target));
  } catch {
    /* 权限 / 读取异常 → 当作没命中，交给调用方走 SPA 回退，不把堆栈抛给用户 */
    return null;
  }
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
 * 未登录 / 无权限时返回的极简拦截页
 *
 * 为什么不是 JSON：这是浏览器直接导航（或被 iframe 嵌入）的 HTML 入口，
 * 返回 JSON 用户看到的是一坨花括号。
 * 为什么不带"去登录"链接：控制台可能被嵌在 iframe 里，链接会把 iframe 导去登录页，
 * 外层容器就失去控制；跳转由外层容器（AppConsole.vue）负责。
 *
 * `message` 用于区分「没登录」与「登录了但没这个应用的准入」：两件事对用户的
 * 处置完全不同（一个要重新登录，一个要找管理员要权限）。文案来自应用
 * `config.js` 的 `access.denyMessage`，缺省用框架兜底文案。
 *
 * @param {string} [message] 自定义提示（来自准入策略）
 * @returns {string} 拦截页 HTML
 */
function deniedHtml(message) {
  const text = typeof message === 'string' && message.trim() ? message.trim() : '未登录或会话已失效，请重新登录。';
  return [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>无法访问</title></head>',
    '<body style="margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center;',
    'font:14px/1.6 system-ui,sans-serif;color:#444;background:#fafafa">',
    `<p>${escapeHtml(text)}</p></body></html>`
  ].join('');
}

/**
 * HTML 文本转义（拦截页要拼进策略文案，不能直接插值）
 *
 * @param {string} text 原始文本
 * @returns {string} 转义后文本
 */
function escapeHtml(text) {
  return String(text).replace(
    /[&<>"']/g,
    ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
  );
}

/**
 * 「挂载点存在，但没有可发的文件」的兜底页
 *
 * 🔴 这里**不能**再 `reply.callNotFound()`。原来那么做，Fastify 会把请求交回平台
 *    的 notFound 处理器，最终发出**平台 SPA**（`/admin/index.html`）—— 于是
 *    控制台 iframe 里显示的是平台自己的 404 页，连"返回工作台"按钮都是平台的。
 *    用户看到的是一张正常的平台页面，只是内容是 404，完全无法判断"控制台没部署"。
 *    控制台的缺失必须由控制台这一层说清楚，或者干脆说不了就只说这一句。
 *
 * @param {{console?: boolean, prefix: string, dir: string}} mount 挂载点
 * @returns {string} 404 页 HTML
 */
function missingHtml(mount) {
  const title = mount.console ? '控制台未部署' : '页面不存在';
  const hint = mount.console
    ? `该应用声明了控制台挂载点 <code>${escapeHtml(mount.prefix)}</code>，但 <code>webapps/${escapeHtml(
        mount.dir
      )}/index.html</code> 不存在。请重新构建产物，或确认安装包带了控制台目录。`
    : `产物目录 <code>webapps/${escapeHtml(mount.dir)}</code> 里没有这个文件。`;
  return [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${title}</title></head>`,
    '<body style="margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center;',
    'font:14px/1.6 system-ui,sans-serif;color:#444;background:#fafafa;padding:24px">',
    `<div style="max-width:520px"><h1 style="margin:0 0 8px;font-size:18px">${title}</h1>`,
    `<p style="margin:0;color:#666">${hint}</p></div></body></html>`
  ].join('');
}

/**
 * HTML 入口的统一闸门：会话 + 准入
 *
 * 两个分支（命中真实文件 / SPA 回退）都要过这里，避免两份判定各写一遍而漂移。
 *
 * 🔴 只判会话是不够的。原来这里 `getSession()` 拿到会话就放行，隐含假设是
 *    「会话还在 = 还有权限」；但权限被收回（角色调整、准入策略变严）不会立刻
 *    吊销已发出的会话 —— 于是页壳会继续开到会话 TTL 到期，最长 30 分钟。
 *    补上 `checkAppAccess` 之后，判定变成「这个账号现在还能不能进这个应用」，
 *    与换签闸门（`grantAppSession` 里的同一次调用）口径完全一致。
 * 🔴 未声明 `access` 的应用在 `checkAppAccess` 里是**早退放行**（不走 Redis / DB），
 *    所以这一步对绝大多数挂载点是零成本；只有真的声明了策略的应用才付这次判定。
 * 🔴 判定失败按拒绝处理（`checkAppAccess` 内部已 fail-closed）：Redis 抖动时
 *    宁可让人重试，也不能把后台敞开。
 *
 * @param {object} request Fastify 请求
 * @param {object} reply Fastify 响应
 * @param {object} mount 挂载点
 * @returns {Promise<string|null>} 被拦时返回要发的 HTML，放行时返回 null
 */
async function gateHtml(request, reply, mount) {
  if (!mount.requireAuth) return null;
  const session = await getSession({ cookies: request.cookies || {}, reply, appId: mount.appId });
  if (!session) return deniedHtml();
  const verdict = await checkAppAccess(mount.appId, session.userId);
  if (!verdict.allowed) return deniedHtml(verdict.message);
  return null;
}

/**
 * 发出拦截页（统一头部：不缓存，避免 403 被 CDN / 浏览器记住）
 *
 * @param {object} reply Fastify 响应
 * @param {string} html 拦截页
 * @returns {object} reply
 */
function sendDenied(reply, html) {
  return reply.code(403).header('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(html);
}

/**
 * 注册前端挂载路由
 *
 * 必须在 initLoader（app 配置已加载）之后调用。
 *
 * @param {import('fastify').FastifyInstance} app - Fastify 实例
 * @param {Array} [mountsOverride] 仅测试用：显式传入挂载表，避免 mock 全局模块
 *        （jest.unstable_mockModule 按路径全局生效，替身缺导出会污染其它套件）
 * @returns {void}
 */
function registerWebApps(app, mountsOverride) {
  const mounts = mountsOverride || listWebMounts();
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
    if (!mount) {
      /*
       * 挂载点没匹配上 ≠ 请求一定无效：@fastify/static 的 `/*` 通配优先级低于
       * `/:prefix/*`，像 `/user/avatars/xxx.jpg` 这种 public/ 下的公开静态文件
       * 会被本路由截住。这里按 public/ 下的真实文件兜底，避免裂图。
       */
      const rel = `${request.params.prefix}/${String(request.params['*'] || '')}`;
      return tryServePublic(reply, rel) || reply.callNotFound();
    }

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
          /* 入口闸门（只拦 HTML 入口，静态资源不拦；理由见文件头注释） */
          const blocked = await gateHtml(request, reply, mount);
          if (blocked) return sendDenied(reply, blocked);
          /*
           * 🔴 这里**不要**补 `X-Frame-Options` / `Content-Security-Policy: frame-ancestors`。
           *
           * 反框架策略已由全局 helmet 统一设置（`security-options.js:79`：
           * `frameAncestors = hasOrigins ? ["'self'", ...origins] : ["'none'"]`，
           * 且 `frameguard:false` 正是为了避免两套策略打架）。
           * 按响应再写一个 `frame-ancestors 'self'` 会**覆盖**它、丢掉受信域白名单 ——
           * 而 `/auth` 这个挂载点本身就是被其它域 iframe 嵌入的 SSO 登录页，
           * 一改就打断现有跨域登录。控制台的同源嵌入在 `'self'` 之内，天然被放行。
           */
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

    /*
     * 1.5 产物里没有这个文件，但 public/ 下有 → 直出
     *
     * 🔴 必须在 SPA 回退**之前**。头像上传落在 `public/admin/u/<id>/…`，而 `/admin/*`
     *    正是 admin 前端挂载点 —— 产物里没有 `u/1/avatar-x.jpg`，直接回退 index.html
     *    就会被浏览器当图片解码失败。与「挂载点没匹配上」分支共用同一兜底函数，
     *    两条路判据不会漂移。只对带扩展名的路径兜底，避免误伤无扩展名的前端深链。
     */
    if (path.extname(rel)) {
      /* rel 是**产物内**相对路径（如 `u/1/a.jpg`），带前缀才是 public 下的真实路径
         （`public/admin/u/1/a.jpg`）—— 漏拼 prefix 会去 public/u/ 下找，永远落空。 */
      const served = tryServePublic(reply, `${request.params.prefix}/${rel}`);
      if (served) return served;
    }

    /* 2. 文件不存在：SPA 回退到 index.html（前端路由深链） */
    if (mount.spa) {
      const index = path.join(root, 'index.html');
      try {
        if (fs.existsSync(index)) {
          const html = fs.readFileSync(index, 'utf8');
          const body = mount.injectBase ? injectBase(html, prefix) : html;
          /* 闸门同 1. 分支：SPA 回退也是 HTML 入口，判定方式必须一致 */
          const blocked = await gateHtml(request, reply, mount);
          if (blocked) return sendDenied(reply, blocked);
          /* 同 1. 分支：反框架策略交给全局 helmet，不在此覆盖 */
          return reply.type('text/html; charset=utf-8').send(body);
        }
      } catch {
        /* 同上，落 404 */
      }
    }

    /*
     * 3. 挂载点匹配到了，但这个文件不存在、也没有 SPA 入口可回退
     *
     * 🔴 不能 `reply.callNotFound()`：那会落到平台自己的 notFound 处理器，最终发出
     *    平台 SPA —— 控制台 iframe 里就出现「平台 404 页」，连"返回工作台"按钮都是
     *    平台的。缺失必须由这一层说，理由见 `missingHtml`。
     */
    return reply
      .code(404)
      .header('Cache-Control', 'no-store')
      .type('text/html; charset=utf-8')
      .send(missingHtml(mount));
  });
}

export { listWebMounts, registerWebApps };

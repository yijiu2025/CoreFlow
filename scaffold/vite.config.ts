/**
 * Vite 配置 —— 主题插件 / 别名 / 端口 / 代理
 *
 * 端口从 `.env` 的 `VITE_PORT` 读取（默认 5175，本机 5173/5174/5176/5177 已被占用），
 * `strictPort` 保持开启：端口被占直接报错，避免联调时连错服务。
 *
 * @author yijiu2025
 * @since 2026-11-09
 */
import { defineConfig, loadEnv, type PluginOption } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath, URL } from 'node:url';
// 🔴 `skinsuite/vite` 直接写包名（与 oauth21 同构）：vite 配置由 Node 在加载阶段
//    按包 exports 解析到 dist/vite/index.js（编译产物），不走 resolve.alias。
//    不要写 `../packages/theme-core/...` 相对源码路径 —— 那是把 npm 包当本地目录引用。
import { themeAssets } from 'skinsuite/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const port = Number(env.VITE_PORT) || 5175;
  const apiTarget = env.VITE_API_TARGET || 'http://127.0.0.1:3000';
  /*
   * 逗号分隔的额外控制台前缀（`VITE_CONSOLE_PREFIXES=/a-console,/b-admin`）
   *
   * 约定前缀 `/<应用>-console` 由下面的正则兜住；这里是给不按约定命名的应用留的
   * 逃生口。值填**带前导斜杠**的完整挂载前缀，尾斜杠会被去掉（代理键自己补）。
   */
  const extraConsolePrefixes = String(env.VITE_CONSOLE_PREFIXES || '')
    .split(',')
    .map(item => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  /*
   * 逗号分隔的**应用主挂载点**前缀（`VITE_WEB_PREFIXES=/vault,/crm`）
   *
   * 为什么必须代理：应用详情页的「打开应用」下发的是**站内绝对路径**（`/vault/`），
   * 由前端用 `window.location.origin` 拼成完整地址。生产环境后台与应用产物由同一个
   * 后端同源发出，`/vault/` 天然可达；但 dev 下后台跑在 5175、产物在 3000，`/vault/`
   * 会落进 Vite 的 SPA fallback —— 以 **200** 把平台自己的 index.html 发回来，
   * 于是"打开应用"点开的是后台自己（路由匹配不到就渲染平台 404），
   * 表现为"入口地址不对"，而控制台里一条报错都没有。
   *
   * 与上面 `-console` 那两条正则同一个坑、同一类后果，所以用同一套写法：
   * 带尾斜杠（iframe/新窗口实际请求的形态）与不带尾斜杠（手工敲地址）两个键都要。
   * 新增带前端的应用时，在 `.env.development` 的 `VITE_WEB_PREFIXES` 里加一项即可。
   */
  const webPrefixes = String(env.VITE_WEB_PREFIXES || '')
    .split(',')
    .map(item => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return {
    /*
     * 🔴 base 用相对路径（'./'）：产物里的资源引用是 `./assets/xxx`，
     *    同一份 dist 才能挂到任意路径前缀（/admin/、/book/…）而不用重新 build。
     *    代价是深链刷新时相对路径会错位（/admin/a/b → ./assets 指到 /admin/a/assets），
     *    由后端在返回 index.html 时注入 `<base href="/{prefix}/">` 兜住 —— 见
     *    framework/ingress/http/web-apps.js。base 的注入开关在 app 配置的 web.injectBase。
     */
    base: './',
    // 主题域扫描：扫 src/theme（VITE_THEME_DIR，缺省 src/theme）→ 虚拟模块 virtual:theme。
    // 零参调用：目录由插件用 Vite 自己加载的 env 解析，无 mode 传递与 cwd 陷阱。
    // 类型桥接：packages/theme-core 自带一份 vite（版本与宿主不同），其 Plugin 类型
    // 与宿主 vite 的 PluginOption 不同源。运行期是同一套钩子协议，这里只做类型对齐。
    // TODO: 宿主 vite 升到 8 与 oauth21 对齐后，这个断言可以去掉。
    plugins: [themeAssets({ eagerPages: ['login', 'admin'] }) as unknown as PluginOption, vue()],
    resolve: {
      alias: {
        // 应用专有管理面板（与 src/ 平级，物理分离；必须排在 '@' 之前避免前缀抢占）
        '@app-panels': fileURLToPath(new URL('./app-panels', import.meta.url)),
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // 共享库源码直供（本仓约定：packages/* 在→源码，发布后走包）
        'stable-deviceid': fileURLToPath(new URL('../packages/shared-device/src/index.ts', import.meta.url)),
        // 人机挑战页共享库（纯源码，不经 npm 安装；见 packages/challenge-client/src/index.ts 注释）
        'challenge-client': fileURLToPath(new URL('../packages/challenge-client/src/index.ts', import.meta.url)),
        // 🔴 子路径必须排在裸包名之前：alias 是**前缀替换**，`skinsuite` 在前会把
        //    `skinsuite/vue` 改写成 `<…>/src/index.ts/vue`（实际踩过）。
        'skinsuite/vue': fileURLToPath(new URL('../packages/theme-core/src/vue/index.ts', import.meta.url)),
        'skinsuite/vite': fileURLToPath(new URL('../packages/theme-core/src/vite/index.ts', import.meta.url)),
        skinsuite: fileURLToPath(new URL('../packages/theme-core/src/index.ts', import.meta.url))
      }
    },
    server: {
      host: '0.0.0.0',
      port,
      strictPort: true,
      /*
       * 🔴 调试浏览器的 user-data-dir 会落在项目内（如 `.tmp/chrome-profile`、
       * `.chrome-debug-profile`）。Chrome 运行时会独占锁定 `Safe Browsing Cookies`
       * 等 SQLite 文件，Vite 的 fs.watch 递归监听到被锁文件会抛 EBUSY 直接崩溃。
       * 这些目录不是源码，明确排除，避免"开个调试浏览器就把 dev server 干挂"。
       * chokidar 用 glob 匹配，ignored 路径必须用通配前缀（双星号加斜杠）才能命中任意层级。
       */
      watch: {
        ignored: ['**/.tmp/**', '**/.chrome-debug-profile/**', '**/node_modules/**']
      },
      /*
       * 允许 `*.localhost` 作为访问域名。
       *
       * 为什么需要：cookie 只按 **host** 划分，端口不参与（RFC 6265）。多个应用都用
       * `localhost:517x` 时它们共享同一个 `sid` —— 登录 B 会覆盖 A，A 表现为掉线。
       * 本地联调请改用不同 hostname（`admin.localhost` / `posecraft.localhost`，
       * 两者都解析到 127.0.0.1），cookie 立刻按 host 隔离，与生产子域行为一致。
       */
      allowedHosts: ['.localhost'],
      proxy: {
        /*
         * 🔴 后端 API 一律 /api/*（规则见 fullstack-rules）：所有前端请求统一走这一条代理。
         *    不再按系统拆 /admin /auth /user /notice /verify —— 那些前缀现在归前端挂载
         *    路径（/admin/、/auth/），拆开代理会和前端路由打架。无 rewrite：后端路由
         *    本身已带 /api 前缀，去掉 rewrite 才能对上。
         */
        '/api': { target: apiTarget, changeOrigin: true },
        /*
         * 头像 URL `/admin/u/<id>/avatar-xxx.png` 是静态资源不是 API，仍在 /admin/u 下。
         * 🔴 漏代理不会 404 —— Vite SPA fallback 用 index.html 回 200，浏览器拿 HTML
         *    当图片解码失败 ⇒ 头像裂图，控制台还看不到报错。
         */
        '/admin/u': { target: apiTarget, changeOrigin: true },
        /*
         * 用户详情页展示的是全局账号头像（`user_user.avatar` → `/user/avatars/<file>`），
         * 与顶栏的后台专属头像（`/admin/u/...`）是两份数据。同样必须代理，否则详情页头像裂图。
         */
        '/user/avatars': { target: apiTarget, changeOrigin: true },
        /*
         * 🔴 应用控制台的挂载前缀必须代理 —— 与上一条同一个坑，但后果更难看。
         *
         * 控制台地址形如 `/<应用>-console/`（应用自己声明的 `web.console.prefix`），
         * 既不是 API 也不在 `/admin/` 下，所以漏代理就走 Vite 的 SPA fallback：
         * 以 **200** 把平台自己的 `index.html` 发回来。iframe 里于是跑起平台 SPA，
         * 路由匹配不到该前缀就渲染平台 404 版式 —— 而那张页上的「返回工作台」
         * 会把整个平台塞进控制台 iframe（套娃）。排查时尤其容易误判成
         * "后端挂载没配对"或"没权限"，因为看到的是一张长得完全正常的平台页面。
         * 生产环境由 `framework/ingress/http/web-apps.js` 直接发控制台产物，
         * 只有 dev 需要这条代理。
         *
         * 两个键都要：`/<应用>-console/`（iframe 用的是带尾斜杠的形式）与
         * `/<应用>-console`（手工敲地址，后端 302 补斜杠后才进代理）。
         */
        '^/[A-Za-z0-9_-]+-console/': { target: apiTarget, changeOrigin: true },
        '^/[A-Za-z0-9_-]+-console$': { target: apiTarget, changeOrigin: true },
        /* 应用主挂载点（`web.prefix`）：见上方 `webPrefixes` 的注释 */
        ...Object.fromEntries(
          webPrefixes.flatMap(prefix => [
            [`^${prefix}/`, { target: apiTarget, changeOrigin: true }],
            [`^${prefix}$`, { target: apiTarget, changeOrigin: true }]
          ])
        ),
        /* 不按约定命名的前缀（`VITE_CONSOLE_PREFIXES` 显式追加） */
        ...Object.fromEntries(
          extraConsolePrefixes.flatMap(prefix => [
            [`^${prefix}/`, { target: apiTarget, changeOrigin: true }],
            [`^${prefix}$`, { target: apiTarget, changeOrigin: true }]
          ])
        )
      }
    },
    build: {
      target: 'es2020',
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        // 双入口：主应用 + 独立人机挑战页。
        // 挑战页必须是独立产物：主应用启动即请求 session/me，而该请求此刻正被 428
        // 挡着，把它做成主应用的一个路由会"一进页面就自我打死"。
        input: {
          main: fileURLToPath(new URL('./index.html', import.meta.url)),
          challenge: fileURLToPath(new URL('./challenge.html', import.meta.url))
        },
        output: {
          /*
           * 把 70+ 个几百字节的 lucide 图标 chunk 打成一个共享包。
           *
           * 原先每个图标各自成块（`x-*.js` 324B、`trash-2-*.js` 532B…），切一次页
           * 常要额外拉 5~15 个 300~500B 的小文件。在公网高抖动链路上，每个文件的
           * TTFB 都是一次独立的 0.07~3s  lottery，文件数比字节数更影响体感。
           * 合并后图标只占 1 个请求（gzip 后 ~20KB，且带哈希永久缓存），
           * 后续切页全部命中缓存，不再产生图标相关请求。
           */
          manualChunks(id) {
            if (id.includes('node_modules/lucide-vue-next')) return 'icons';
            return undefined;
          }
        }
      }
    }
  };
});

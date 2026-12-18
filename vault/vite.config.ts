/**
 * Vite 配置 —— 主题插件 / 别名 / 端口 / 代理
 *
 * 与 `scaffold/vite.config.ts` 同构，只改三处：
 *   · 端口 5178（`strictPort`：被占直接报错，避免联调连错服务）
 *   · 主题包只有一套（`default`），页面按业务域拆
 *   · 代理多一条 `/auth`（401 跳转目标由后端 `webapps/oauth21` 挂载）
 *
 * 🔴 `skinsuite/vite` 在 vite.config 里**直接写包名**（与 oauth21 同构）：配置由 Node
 *    在加载阶段按包 exports 解析到 `dist/vite/index.js`（编译产物），不走 resolve.alias。
 *    不要写 `../packages/theme-core/...` 相对源码路径 —— 那是把 npm 包当本地目录引用，
 *    脱离本 monorepo（独立仓 / 开源用户 npm 装包即用）就找不到路径。详见
 *    oauth21/config/aliases.ts 文件头「双形态」说明。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { defineConfig, loadEnv, type PluginOption } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath, URL } from 'node:url';
import { themeAssets } from 'skinsuite/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const port = Number(env.VITE_PORT) || 5178;
  const apiTarget = env.VITE_API_TARGET || 'http://127.0.0.1:3000';

  return {
    /*
     * base 用相对路径：产物里的资源引用是 `./assets/xxx`，同一份 dist 可以挂到
     * 任意前缀（生产挂 `/vault/`）。深链刷新时后端会注入 `<base href="/vault/">`。
     */
    base: './',
    /*
     * 主题域扫描：`VITE_THEME_DIR`（缺省 `src/theme`）→ 虚拟模块 `virtual:theme`。
     *
     * `eagerPages` 收首屏两页：
     *   · `shell`  —— 应用外壳版式（顶栏 + 内容区），每次进应用必渲染，必须静态引入
     *                 保证首帧零请求（否则首帧 activeView 为 null，闪一下空白壳）；
     *   · `library` —— 配色作用域锚点（配色只声明在这页下），首屏即需 token。
     * 其余内容页各自已有懒加载路由 chunk，不再重复打进主包。
     */
    plugins: [themeAssets({ eagerPages: ['shell', 'library'] }) as unknown as PluginOption, vue()],
    resolve: {
      /*
       * 🔴 dedupe 必须有：`skinsuite` 走源码直供，它旁边可能带一份自己的 `vue`。
       *    两份 Vue 会让 Pinia 的 `UnwrapRef` 失效（RefSymbol 不同源），表现为
       *    `theme.mode` 在类型上仍是 Ref、运行期却是字符串 —— 同一个字段两套类型。
       */
      dedupe: ['vue', 'pinia', 'vue-router'],
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // 人机挑战页共享库（纯源码，不经 npm 安装）
        'challenge-client': fileURLToPath(new URL('../packages/challenge-client/src/index.ts', import.meta.url)),
        // 子路径必须排在裸包名之前：alias 是前缀替换，`skinsuite` 在前会把
        // `skinsuite/vue` 改写成 `<…>/src/index.ts/vue`（scaffold 实际踩过）
        'skinsuite/vue': fileURLToPath(new URL('../packages/theme-core/src/vue/index.ts', import.meta.url)),
        'skinsuite/vite': fileURLToPath(new URL('../packages/theme-core/src/vite/index.ts', import.meta.url)),
        skinsuite: fileURLToPath(new URL('../packages/theme-core/src/index.ts', import.meta.url)),
        // 日志库源码直供（只走浏览器入口，Node 入口不进包）
        'wb-logkit': fileURLToPath(new URL('../packages/log/src/index.js', import.meta.url))
      }
    },
    server: {
      host: '0.0.0.0',
      port,
      strictPort: true,
      watch: {
        ignored: ['**/.tmp/**', '**/.chrome-debug-profile/**', '**/node_modules/**']
      },
      /*
       * 允许 `*.localhost` 访问。vault 用自己独立的 `sid_vault`，与后台 `sid_admin`
       * 无关，不依赖"裸 localhost 跨端口共享 cookie"那一套；登录走 oauth21 iframe，
       * 同源部署时只要后端 `/auth` 可达即可。
       */
      allowedHosts: ['.localhost'],
      proxy: {
        /*
         * 后端 API 一律 `/api/*`。无 rewrite —— 后端路由本身带 `/api` 前缀。
         * `/api/vault` 是**共享系统**（不校验应用归属），因此这里不需要任何换签代理。
         */
        '/api': { target: apiTarget, changeOrigin: true },
        /*
         * `/auth/` 是登录页（后端把 `webapps/oauth21` 挂在这个前缀）。
         * 401 统一跳 `/auth/?redirect=…`，dev 下不代理这一条就会落进 Vite 的
         * SPA fallback：**200 返回藏宝阁自己的 index.html**，用户看到的是首页而不是
         * 登录页 —— 比 404 更难排查。
         */
        '/auth': { target: apiTarget, changeOrigin: true },
        /*
         * 头像等公开静态资源：/user/avatars/* 是平台账号头像（/api/user/v1/avatar 返回相对路径）。
         * 不代理这条会落进 Vite SPA fallback 返回 index.html，头像显示成破图。
         */
        '/user': { target: apiTarget, changeOrigin: true },
        /*
         * 可运行 HTML 预览的同源静态副本（`public/vault-live/`）：
         * 不代理会落进 SPA fallback，iframe 拿到的就是藏宝阁自己的 index.html。
         */
        '/vault-live': { target: apiTarget, changeOrigin: true }
      }
    },
    build: {
      target: 'es2020',
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        /*
         * 双入口：主应用 + 独立人机挑战页（challenge.html）。
         *
         * 挑战页必须是独立产物：主应用启动即请求 session/me，而该请求此刻正被 428
         * 挡着，把它做成主应用的一个路由会「一进页面就自我打死」。
         */
        input: {
          main: fileURLToPath(new URL('./index.html', import.meta.url)),
          challenge: fileURLToPath(new URL('./challenge.html', import.meta.url))
        },
        output: {
          /*
           * 手动分块：按依赖域切块，保证任何一块都远低于 10MB 限额，
           * 也避免路由页全堆进入口。
           */
          manualChunks: {
            vue: ['vue', 'vue-router', 'pinia'],
            vendor: ['axios', 'stable-deviceid']
          }
        }
      }
    }
  };
});

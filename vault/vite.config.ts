/**
 * Vite 配置 —— 主题插件 / 别名 / 端口 / 代理
 *
 * 与 `scaffold/vite.config.ts` 同构，只改三处：
 *   · 端口 5178（`strictPort`：被占直接报错，避免联调连错服务）
 *   · 主题包只有一套（`default`），页面按业务域拆
 *   · 代理多一条 `/auth`（401 跳转目标由后端 `webapps/oauth21` 挂载）
 *
 * 🔴 `skinsuite/vite` 必须走**相对源码路径**：vite 配置由 esbuild 单独打包，
 *    **不走** `resolve.alias`（alias 只作用于应用代码），而包的 exports 指向未构建产物。
 *    写包名会在 `vite` / `vite build` 启动阶段直接报 "Cannot find package 'skinsuite'"。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { defineConfig, loadEnv, type PluginOption } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath, URL } from 'node:url';
import { themeAssets } from '../packages/theme-core/src/vite/index.ts';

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
     * `eagerPages` 只留壳页 `library`：它是首屏（配色作用域锚点），静态引入保证首帧
     * 零请求；条目详情 / 新建 / 集合三页各自已有懒加载路由 chunk，不再重复打进主包。
     */
    plugins: [themeAssets({ eagerPages: ['library'] }) as unknown as PluginOption, vue()],
    resolve: {
      /*
       * 🔴 dedupe 必须有：`skinsuite` 走源码直供，它旁边可能带一份自己的 `vue`。
       *    两份 Vue 会让 Pinia 的 `UnwrapRef` 失效（RefSymbol 不同源），表现为
       *    `theme.mode` 在类型上仍是 Ref、运行期却是字符串 —— 同一个字段两套类型。
       */
      dedupe: ['vue', 'pinia', 'vue-router'],
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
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
       * 允许 `*.localhost` 访问。⚠️ 本地联调请用**裸 localhost**：
       * `sid_admin` cookie 只按 host 划分（端口不参与），先用 `localhost:5175`
       * 登录后台，再开 `localhost:5178` 才能直接带上同一份会话。
       * 改成 `vault.localhost` 会因 host 不同而拿不到 `localhost` 的 cookie。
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
        output: {
          /*
           * 手动分块：应用导入有「500 文件 / 解压后 50MB / 单文件 10MB」的硬限，
           * 单个 asset 超 10MB 会被打包器直接拒收。这里按依赖域切三块，
           * 保证任何一块都远低于 10MB，也避免路由页全堆进入口。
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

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
// 🔴 这里必须走**相对源码路径**，不能写 `skinsuite/vite`：
//    vite 配置在加载时由 esbuild 单独打包，**不走 resolve.alias**（alias 只作用于
//    应用代码），而 packages/theme-core 的 exports 指向未构建的 dist。
//    写包名会在 `vite` / `vite build` 启动阶段直接报 "Cannot find package 'skinsuite'"。
import { themeAssets } from '../packages/theme-core/src/vite/index.ts';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const port = Number(env.VITE_PORT) || 5175;
  const apiTarget = env.VITE_API_TARGET || 'http://127.0.0.1:3000';

  return {
    // 主题域扫描：扫 src/theme（VITE_THEME_DIR，缺省 src/theme）→ 虚拟模块 virtual:theme。
    // 零参调用：目录由插件用 Vite 自己加载的 env 解析，无 mode 传递与 cwd 陷阱。
    // 类型桥接：packages/theme-core 自带一份 vite（版本与宿主不同），其 Plugin 类型
    // 与宿主 vite 的 PluginOption 不同源。运行期是同一套钩子协议，这里只做类型对齐。
    // TODO: 宿主 vite 升到 8 与 oauth21 对齐后，这个断言可以去掉。
    plugins: [themeAssets({ eagerPages: ['login', 'admin'] }) as unknown as PluginOption, vue()],
    resolve: {
      alias: {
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
        // 后端同源代理：Cookie（sid/sid_r）随请求直达，不需要跨域配置
        '/admin': { target: apiTarget, changeOrigin: true },
        '/auth': { target: apiTarget, changeOrigin: true },
        '/user': { target: apiTarget, changeOrigin: true },
        // 通知中心（/notice/v1/*）：渠道配置、模板、事件订阅、个人偏好、发送记录。
        // 不代理的后果不是 404 —— Vite 的 SPA fallback 会回 index.html 200，
        // 前端拿到 HTML 当 JSON 解，表现为"接口没有 data"且控制台无网络报错。
        '/notice': { target: apiTarget, changeOrigin: true },
        /*
         * 基础验证（`/verify/v1/*`）：图形验证码 + 邮箱验证码。
         * 改密码流程要用它（先过图形码再发邮箱码），没代理的后果同上 ——
         * SPA fallback 把 index.html 当 JSON 返回，表现为"验证码图一片空白"。
         */
        '/verify': { target: apiTarget, changeOrigin: true },
        // 人机挑战接口（/api/firewall/v1/challenge/*）：挑战页是独立入口，
        // 必须能直接打到它；被防火墙挡住时唯一的自救通道就是这里。
        '/api/firewall': { target: apiTarget, changeOrigin: true },
        /*
         * 上传的头像 URL 是 `/admin/u/<id>/avatar-xxx.png`（桶 = 应用标识），
         * 已被上面 `/admin` 那条代理覆盖 —— 头像 URL 与 API 共用同一条代理。
         *
         * 🔴 历史教训：桶还叫 console 时这里单独代理过 `/console`；漏代理的后果不是
         *    404 —— Vite 的 SPA fallback 会用 index.html 回 200，浏览器拿 HTML 当
         *    图片解码失败 ⇒ 头像位置显示成裂图，控制台还看不到报错。
         */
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
        }
      }
    }
  };
});

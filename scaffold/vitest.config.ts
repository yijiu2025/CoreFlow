/**
 * Vitest 配置 —— 前端单测入口
 *
 * 别名与 vite.config.ts **同源手写一份**（不 mergeConfig）：vite.config 导出的是
 * `defineConfig(({mode}) => …)` 函数，mergeConfig 不能合并函数配置；而单测用不到
 * 主题插件与代理，只需要 `@` 与几个共享库源码别名。别名改动时两处同步。
 *
 * 加载 @vitejs/plugin-vue 以挂载组件（确认框 / 轻提示 / 指令），但不加载主题插件：
 * 它生成 `virtual:theme`，会把主题构建流程拖进单测。若被测组件 import `virtual:theme`，
 * 在测试文件里 mock 它。
 *
 * 环境用 jsdom：useListPage 等 composable 会碰 document/localStorage。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  // 挂载 .vue 组件（确认框 / 轻提示）必需；主题插件仍不加载，理由见上文。
  // vitest 2 内置 vite 5，与本仓 vite 8 的 plugin-vue 类型结构不兼容；运行时按 vite 5
  // 正常加载（37 tests 全绿），仅类型层面版本错位。升级 vitest 后本行会自曝为未使用。
  // @ts-expect-error
  plugins: [vue()],
  // Vite 依赖预构建缓存放项目内：本机沙箱下 os.tmpdir 偶发 EPERM（写临时文件被拦）
  cacheDir: 'node_modules/.vitest-cache',
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.{test,spec}.ts'],
    // 主题包版式不是单测目标；排除避免被收集
    exclude: ['node_modules/**', 'src/theme/themes/**'],
    restoreMocks: true,
    // 本机沙箱并发 worker 偶发 EPERM；串行稳定，测试量小不心疼
    fileParallelism: false
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'stable-deviceid': fileURLToPath(new URL('../packages/shared-device/src/index.ts', import.meta.url)),
      'challenge-client': fileURLToPath(new URL('../packages/challenge-client/src/index.ts', import.meta.url)),
      'skinsuite/vue': fileURLToPath(new URL('../packages/theme-core/src/vue/index.ts', import.meta.url)),
      'skinsuite/vite': fileURLToPath(new URL('../packages/theme-core/src/vite/index.ts', import.meta.url)),
      skinsuite: fileURLToPath(new URL('../packages/theme-core/src/index.ts', import.meta.url))
    }
  }
});

/**
 * 主题 store（宿主壳：Pinia 包装 + 设备词汇注入）
 *
 * 状态机本体在 `skinsuite/vue` 的 `createThemeState`：明暗三态、系统偏好监听、
 * 持久化（`mauth:mode` / `mauth:theme`）、URL 参数意图、token 注入。
 *
 * [!] `import 'virtual:theme'` 不能漏：它装注册表 + 清单 + 版式加载表。漏了的表现是
 *    「页面能渲染但完全没有配色」，dev 下只有一条 console.warn（最难归因的失败形态）。
 *
 * `defaultPage: 'library'`：壳页是配色作用域锚点（配色只声明在 `library` 页下），
 * 内容页用 `<ThemeView scope="inherit">` 沿用这套 token —— 见 ThemeView 的 scope 注释。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { defineStore } from 'pinia';
import { createThemeState } from 'skinsuite/vue';
// 设备词汇投影（只取 id/label/urlKey）—— 宿主单一来源在 `views/device/devices.ts`，
// 判定与容器装配由同文件的 device 实例负责；主题库只拿词汇，不认识判定与布线。
import { DEVICE_VOCAB } from '@/views/device/devices';
import 'virtual:theme';

export const useThemeStore = defineStore('theme', () =>
  createThemeState({ devices: DEVICE_VOCAB, defaultPage: 'library' })
);

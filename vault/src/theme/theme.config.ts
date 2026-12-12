/**
 * 主题域清单 —— 主题机制自己的配置
 *
 * 住在主题根目录（`VITE_THEME_DIR` = `src/theme`）下，与 `themes/`（主题包）、
 * `views/`（页面契约）平级。本文件只回答一件事：调试面板什么时候出现。
 *
 * 其余全部由机制推导：设备清单在 `src/views/device/devices.ts`（注入 store）、
 * 页面在 `views/*.ts`（defineThemePage 声明）、配色看目录结构（扫出来的）。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { defineThemeManifest } from 'skinsuite';

export default defineThemeManifest({
  /**
   * `url` 档：`?debug=theme` 才挂面板。不带参数时面板主体是独立 chunk，
   * 完全不下载 —— 藏宝阁是给"人和 AI 共用的一个库"，不为每个访客多付一块面板。
   */
  debug: { enabled: 'url', query: 'debug', value: 'theme' }
});

/**
 * 启动编排器
 *
 * 按序初始化：设备 ID 同步 → createApp → 全局错误处理 → pinia → router → 主题域
 * → 等待路由就绪 → 挂载。
 *
 * 🔴 设备 ID 必须在 `createApp` / 首次请求之前同步：axios 实例创建时就会读它注入
 *    `x-device-id`，晚一步会让首个请求缺头，风控侧记为「设备缺失」。
 *
 * @author yijiu2025
 * @since 2026-11-09
 */
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { initDeviceSync } from 'stable-deviceid';
import type { Plugin } from 'vue';
import { theme } from 'skinsuite/vue';
import App from './App.vue';
import router from './router';
import { warmRouteChunks } from './router/prefetch';
import { adoptUrlThemeIntents } from './composables/useThemePackage';
import { useBackgroundStore } from './stores/background';
import { useDensityStore } from './stores/density';
import { maskClose } from './utils/maskClose';
// i18n 实例：import 即完成语言探测与 <html lang> 同步（必须早于 createApp 首帧）
import { i18n } from './i18n';

// 0. 设备 ID 全局同步（跨标签页 storage 监听 + 变更回调注册）
initDeviceSync();

const app = createApp(App);
const pinia = createPinia();

/*
 * 1. 全局错误处理：控制台留痕，不白屏
 *
 * 🔴 必须打出**组件名 + 路由**：Vue 的 `info` 只说"发生在渲染函数里"，
 *    而真实故障信息（`Cannot read properties of undefined (reading 'startsWith')`）
 *    若没有组件名，等于让人在一百多个页面里猜 —— 上一次排这个错就卡在这里。
 */
app.config.errorHandler = (err, instance, info) => {
  const type = (instance as { type?: { name?: string; __name?: string } } | null)?.type;
  const name = type?.name || type?.__name || '(匿名组件)';
  const route = router.currentRoute.value;
  console.error(`[Admin] 未捕获异常 · 组件=${name} · 路由=${route.fullPath} · 阶段=${info}`, err);
};

// 2. 插件注册（顺序：pinia → i18n → router → theme）
app.use(pinia);
// i18n：组件 `useI18n()` 依赖它；放在 router 前，路由/守卫里的文案也能翻译
app.use(i18n);
app.use(router);
// 遮罩关闭指令：只在"按下与松开都在遮罩上"时关闭 —— 防止拖选文字误关弹窗
app.directive('mask-close', maskClose);
// 主题域：只传 router（版式意图从 query 读）；明暗 / 配色状态机在 skinsuite 内核
// ⚠️ 必须在 `app.use(pinia)` 之后：主题 store 实例化依赖 activePinia
// 类型桥接：库的插件声明带可选 options 泛型，与 Vue 的 Plugin 重载不完全同形
app.use(theme as unknown as Plugin, { router });

// 2.5 背景（壁纸）+ 密度：实例化即按本地偏好写到 `<html data-*>`，早于挂载才不闪
useBackgroundStore();
useDensityStore();

// 3. 主题偏好由 `createThemeState` 启动时自己读回（配色 / 版式各一份，版式按设备存）。
//    URL 上的 `?th=` / `?th_color=` 只作**本次预览**（库层覆盖），不写偏好 ——
//    否则登录页的一个链接会把全站版式一起改掉（见 `adoptUrlThemeIntents` 注释）。
adoptUrlThemeIntents();

// 4. 路由就绪后再挂载，避免首屏闪一个空壳
router
  .isReady()
  .then(() => {
    app.mount('#app');
    /*
     * 空闲预热常用页面 chunk：把切页时的网络往返提前到首屏之后，
     * 按优先级每次空闲 2 个，避免一次并发下载一大堆文件抢首屏带宽。
     * 只做成对导航菜单路径，登录页不会触发。
     */
    warmRouteChunks(router, [
      '/dashboard',
      '/system/user',
      '/monitor/login-log',
      '/monitor/oper-log',
      '/system/dept',
      '/system/role',
      '/system/app',
      '/monitor/firewall',
      '/settings/profile',
      '/settings/theme'
    ]);
  })
  .catch(err => {
    console.error('[Admin] 路由初始化失败，降级挂载:', err);
    app.mount('#app');
  });

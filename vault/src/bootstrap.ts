/**
 * 启动编排器
 *
 * 顺序：设备 ID 同步 → createApp → 全局错误处理 → pinia → router → 主题域
 * → 路由就绪 → 挂载。
 *
 * [!] 设备 ID 必须在首次请求之前同步：axios 实例创建时就会读它注入 `x-device-id`
 *    （`api/http.ts` 的 `setupDeviceSync`），晚一步首个请求就缺头。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { initDeviceSync } from 'stable-deviceid';
import type { Plugin } from 'vue';
import { theme } from 'skinsuite/vue';
import App from './App.vue';
import router from './router';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:bootstrap');

// 0. 设备身份全局同步（跨标签页 storage 监听 + 变更回调注册）
initDeviceSync();

const app = createApp(App);
const pinia = createPinia();

/*
 * 1. 全局错误处理：控制台留痕、不白屏
 *
 * 必须打出**组件名 + 路由**：Vue 的 `info` 只说"发生在渲染函数里"，没有组件名
 * 等于让人在一堆页面里猜。
 */
app.config.errorHandler = (err, instance, info) => {
  const type = (instance as { type?: { name?: string; __name?: string } } | null)?.type;
  const name = type?.name || type?.__name || '(匿名组件)';
  const route = router.currentRoute.value;
  log.error(`未捕获异常 · 组件=${name} · 路由=${route.fullPath} · 阶段=${info}`, err);
};

// 2. 插件注册（pinia → router → theme）
app.use(pinia);
app.use(router);
// 主题域：只传 router（版式意图从 query 读）；明暗 / 配色状态机在 skinsuite 内核
// [!] 必须在 `app.use(pinia)` 之后：主题 store 实例化依赖 activePinia
// 类型桥接：库的插件声明带可选 options 泛型，与 Vue 的 Plugin 重载不完全同形
app.use(theme as unknown as Plugin, { router });

// 3. 路由就绪后再挂载，避免首屏闪一个空壳
router
  .isReady()
  .then(() => app.mount('#app'))
  .catch(err => {
    log.error('路由初始化失败，降级挂载', err);
    app.mount('#app');
  });

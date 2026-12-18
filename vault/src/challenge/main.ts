/**
 * 人机挑战页入口（独立构建产物 `challenge.html`）
 *
 * 刻意极简：不加载 router / pinia / 主题状态机 / 全局布局 —— 挑战页必须在
 * 「业务请求全被挡住」的前提下独立可用（主应用启动即请求 session/me，会立刻撞 428）。
 * 共享逻辑（PoW 求解、issue/verify、状态机、卡片 UI）全部来自 `challenge-client`。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { createApp } from 'vue';
import ChallengePage from './ChallengePage.vue';

createApp(ChallengePage).mount('#challenge-app');

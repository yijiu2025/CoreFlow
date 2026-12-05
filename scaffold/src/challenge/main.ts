/**
 * 人机挑战页入口（独立构建产物 `challenge.html`）
 *
 * 刻意极简：不加载 router / pinia / 主题状态机 / 全局布局 —— 挑战页必须在
 * "业务请求全被挡住"的前提下独立可用（主应用启动即请求 session/me，会立刻撞 428）。
 * 唯一例外是 i18n：它是纯文案插件（不发请求 / 不碰状态机），装上才能让
 * ChallengePage 的 useI18n() 正常工作，并与全站共用一套中英文切换。
 *
 * 与 `admin/`、`firewall/` 两侧同一套共享逻辑（`challenge-client`）。
 *
 * @author yijiu2025
 * @since 2026-11-10
 */
import { createApp } from 'vue';
import { i18n } from '@/i18n';
import ChallengePage from './ChallengePage.vue';

// i18n 是纯前端文案插件：不挂 router / 不发业务请求 / 不读主题状态机，装它不破坏
// "挑战页独立可用"的底线。ChallengePage 用了 useI18n()，漏装会在 setup 阶段抛
// "Need to install with app.use" ⇒ 整个 app 挂不上 ⇒ 白屏。
createApp(ChallengePage).use(i18n).mount('#challenge-app');

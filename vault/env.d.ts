/// <reference types="vite/client" />

/** vue-tsc 识别 .vue 单文件组件 */
declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default component;
}

/** skinsuite 构建插件产出的虚拟模块（主题注册表 / 清单 / 版式加载表） */
declare module 'virtual:theme' {
  const mod: unknown;
  export default mod;
}

interface ImportMetaEnv {
  readonly VITE_PORT?: string;
  readonly VITE_API_TARGET?: string;
  /** 生产 API 根（默认空 = 同源；独立部署 / 跨域时填写，供独立挑战页等裸 fetch 使用） */
  readonly VITE_API_URL?: string;
  /**
   * SSO 服务地址（独立部署时才填；同源部署留空）
   *
   * 同源部署下 iframe 走当前 origin 的 `${VITE_SSO_PREFIX}/mini-login`，
   * 与后端 oauth21 的 `web.prefix` 一致。
   */
  readonly VITE_SSO_URL?: string;
  /** 登录页挂载前缀（缺省 `/auth`，须与 `src/app/oauth21/config.js` 的 `web.prefix` 一致） */
  readonly VITE_SSO_PREFIX?: string;
  /** 本应用在 oauth21 注册的 client_id（缺省 `vault`，与 `src/app/vault/config.js` 一致） */
  readonly VITE_SSO_APP_NAME?: string;
  /** 登录页版式包名（透传 `?th=`；不填则用 oauth21 自己的默认版式） */
  readonly VITE_SSO_THEME_VIEW?: string;
  /** 登录页配色 id（透传 `?th_color=`；不填则跟随宿主当前配色） */
  readonly VITE_SSO_THEME_COLOR?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

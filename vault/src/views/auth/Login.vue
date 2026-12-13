<script setup lang="ts">
/**
 * 登录页 · 业务容器
 *
 * 只做三件事，版式一概不碰：
 *   ① 进入页面若已有 `sid_vault`（boot 阶段探活成功）就直接回原页；
 *   ② 没有会话则停在登录页，把 oauth21 的 `/mini-login` 嵌进 iframe 走 SSO；
 *      vault 与后台 `sid_admin` 无关，不读它、不换签；
 *   ③ `LOGIN_SUCCESS` → 上抛临时凭证 → session store 收口（bind + 拉账号）
 *      → 回到 `?redirect=` 指的原页面（校验同源 + 落在本应用前缀内，防开放重定向）。
 *
 * [!] `device` 在挂载时**定格**（`ref(useRenderDevice().value)`），不跟随视口变化：
 *    device 一变就换版式组件 ⇒ iframe 被重建 ⇒ SSO 重新握手、用户输入全丢。
 *    这是 scaffold 登录页踩过的同一个坑，口径保持一致。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import { reactive, ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import { useSessionStore } from '@/stores/session';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { useSsoLogin } from '@/composables/useSsoLogin';
import { historyBase } from '@/utils/base';
import type { LoginViewContext } from '@/theme/views/login';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:views-auth-Login-vue');

const route = useRoute();
const router = useRouter();
const session = useSessionStore();

/** 版式设备：挂载时定格（见文件头第 3 条） */
const device = ref(useRenderDevice().value);

/**
 * 解析回跳地址
 *
 * `?redirect=` 里放的是**完整 URL**（`http.ts` 用 `window.location.href` 拼的），
 * 直接 `router.replace` 会把它当应用内路径，于是 `/vault/vault/item/x`。
 * 这里统一解析成绝对地址后整页跳转 —— 登录刚换了 cookie，整页加载能保证
 * 所有状态（包括 `sid_vault` 的可见性）都是新的。
 *
 * [!] 只接受「同源 + 落在本应用挂载前缀内」的地址：`?redirect=` 是用户可改的
 *    输入，不校验就是开放重定向（把人从登录页送到任意站点）。
 *
 * @returns 可整页跳转的地址；不合法返回 null
 */
function resolveRedirect(): string | null {
  const raw = typeof route.query.redirect === 'string' ? route.query.redirect : '';
  if (!raw) return null;
  try {
    const target = new URL(raw, window.location.origin);
    if (target.origin !== window.location.origin) return null;
    if (!target.pathname.startsWith(historyBase())) return null;
    // 回到登录页自己没有意义，还会把刚建好的 iframe 再重建一次
    if (target.pathname.endsWith('/login')) return null;
    return target.toString();
  } catch (err) {
    log.warn('redirect 参数解析失败，忽略', { err });
    return null;
  }
}

/**
 * 登录完成后的收口：能回原页就整页回去，否则回库浏览
 *
 * @returns 无
 */
async function finish(): Promise<void> {
  const target = resolveRedirect();
  if (target) {
    window.location.replace(target);
    return;
  }
  await router.replace('/');
}

const { iframeRef, loading, errorMessage, busy, denied, loginUrl, reload, onIframeLoad } = useSsoLogin(async token => {
  await session.establishSession(token);
  await finish();
});

/**
 * 上下文：**getter 形态**，不是快照
 *
 * 版式读到的永远是当前值（`loading` 由 true 变 false 时能重绘）。写成
 * `{ loading: loading.value }` 会把初值钉死，表现为骨架永远在。
 */
const ctx = reactive<LoginViewContext>({
  get loading() {
    return loading.value;
  },
  get busy() {
    return busy.value;
  },
  get errorMessage() {
    return errorMessage.value;
  },
  get denied() {
    return denied.value;
  },
  get loginUrl() {
    return loginUrl.value;
  },
  isDev: import.meta.env.DEV,
  bindIframe(el: unknown) {
    iframeRef.value = (el as HTMLIFrameElement | null) ?? null;
  },
  onIframeLoad,
  reload
});

onMounted(async () => {
  /*
   * 探活已由 bootstrap 的 session.boot() 完成，这里不再发第二条 /me。
   * 已有会话（isReady）说明用户是主动来登录页的（比如手动输地址），直接回原页；
   * 否则安静停在登录页等 iframe SSO —— 与 sid_admin 无关，也不做任何换签。
   */
  if (session.isReady) await finish();
});
</script>

<template>
  <ThemeView page="login" :device="device" :ctx="ctx" scope="inherit" />
</template>

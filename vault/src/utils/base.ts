/**
 * 挂载前缀（history base）—— **单一来源**
 *
 * 两份消费方必须同源，各算一遍就会漂移：
 *   · `router/index.ts` 的 `createWebHistory(base)` —— 决定能不能匹配到路由；
 *   · `api/http.ts` 的 401 跳转目标 —— 决定「登录页在哪」。
 * 漂移的后果不是报错而是静默错位：路由在 `/vault/` 下、跳转却指向 `/login`，
 * 用户被送到别的应用（或一个 404），而控制台一片安静。
 *
 * 取值顺序：
 *   1. 后端注入的 `<base href="/vault/">`（生产挂子路径时唯一可靠来源）；
 *   2. 构建期 `BASE_URL`：`base: './'` 时是 `'./'`，在根路径部署的语义就是 `/`。
 *
 * [!] 不能直接读 `document.baseURI`：没有 `<base>` 标签时它会退化成**当前文档 URL**，
 *    于是深链 `/item/itm_x` 得到 base `/item/`、路由被解析成 `/` —— 详情页会静默
 *    渲染成库浏览（dev 下必然发生，因为 Vite 的 index.html 没有 base 标签）。
 *
 * 相对 href 一律按站点根解析（`new URL(href, origin + '/')`），不做文档 URL 相对：
 * 文档 URL 在深链下自带路径段，解析结果会漂移。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */

/**
 * 推导挂载前缀
 *
 * @returns 形如 `/` 或 `/vault/` 的路径前缀（必以 `/` 结尾）
 */
export function historyBase(): string {
  const href = document.querySelector('base[href]')?.getAttribute('href')?.trim();
  const raw = href || import.meta.env.BASE_URL || '/';
  if (raw === '.' || raw === './') return '/';
  const path = new URL(raw, `${window.location.origin}/`).pathname;
  return path.endsWith('/') ? path : `${path}/`;
}

/**
 * 应用内路径 → 可整页导航的绝对路径
 *
 * 整页导航（`window.location.replace`）不走路由，因此**必须自己拼前缀**：
 * 产物 base 是 `'./'`，深链在 `/vault/item/x` 时写相对地址会拼成
 * `/vault/item/login`（404）。
 *
 * @param path 应用内路径（可带 query，可带或不带前导 `/`）
 * @returns 带挂载前缀的绝对路径
 */
export function appUrl(path: string): string {
  return `${historyBase()}${String(path).replace(/^\/+/, '')}`;
}

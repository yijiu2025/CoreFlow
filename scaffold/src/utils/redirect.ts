/**
 * 站内重定向目标白名单校验（防开放重定向）
 *
 * 与 oauth21 的 `utils/redirect.ts` 同构：只放行站内相对路径，
 * 拒绝协议相对 URL（`//evil.com`）、反斜线归一化绕过（`/\evil.com`）与
 * 任何含 scheme 的绝对 URL（`http:` / `javascript:` …）。
 *
 * 管理前端的登录页在「已登录自动回跳」时要用到它：`?redirect=` 来自 URL，
 * 属于外部输入，不能直接交给 router。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */

/** 校验通过返回原路径，不通过返回 null（调用方自行决定兜底目标） */
export function sanitizeLocalRedirect(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  if (!raw.startsWith('/')) return null;
  if (raw.startsWith('//') || raw.startsWith('/\\')) return null;
  if (raw.includes('://')) return null;
  return raw;
}

/**
 * 已登录用户访问登录页时的回跳目标
 *
 * 两件事必须一起做：`?redirect=` 过白名单（外部输入不可信），
 * 且排除自指（`/login` 或 `/login?…` 会跳回自己 → 守卫反复执行 → 无限循环）。
 *
 * @param rawRedirect 登录页的 `?redirect=` 原值
 * @returns 安全的站内目标；无合法目标时回落工作台
 */
export function resolveAuthedLoginTarget(rawRedirect: unknown): string {
  const raw = sanitizeLocalRedirect(rawRedirect);
  const self = raw === '/login' || raw?.startsWith('/login?');
  return !self && raw ? raw : '/dashboard';
}

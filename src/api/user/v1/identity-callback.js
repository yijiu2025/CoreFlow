/**
 * 第三方账号绑定回调（**公开路由**，独立分组）
 *
 * GET /user/v1/identities/:provider/callback — 第三方平台把浏览器 302 到这里
 *
 * ════════════════════════════════════════════════════════════════════
 * 为什么单独一个文件 / 单独一个分组
 * ════════════════════════════════════════════════════════════════════
 * 守卫的 `requireLogin` 是**三级各自独立判定**的：系统 → 分组 → 接口，
 * 任何一级要求登录都会拦下请求。同一个分组里写 `requireLogin: true`，
 * 组内某条路由声明 `requireLogin: false` **不会**把它放开 —— 这是"只收紧不放松"的
 * 预期语义，也正因为如此，公开端点不能和登录端点混在一个分组里。
 *
 * 回调**必须**公开：它是浏览器 302 过来的，没有 Authorization 头、也带不上 cookie
 * （第三方到本服务的跳转是顶级导航，cookie 会带上，但依赖它等于把绑定绑在
 * 某个具体部署的 cookie 作用域上，换个域名就废）。身份由 state 承载 ——
 * 发起授权时把 userId 写进服务端 state，这是本链路唯一的身份来源。
 *
 * 🔴 绝不能在回调里读任何请求参数当 userId。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import identityOAuthService from '../../../app/user/services/identity-oauth.service.js';
import { IdentityServiceError } from '../../../app/user/services/identity.service.js';
import { identityConfig } from '../../../app/user/config/identity.js';

/**
 * HTML 转义
 *
 * 结果页里会拼 provider 显示名（来自配置）与错误文案，虽然都不可控于外部输入，
 * 但"从配置里读出来的字符串"没有理由假设它一定干净。
 *
 * @param {string} text 原文
 * @returns {string} 转义后
 */
function escapeHtml(text) {
  return String(text ?? '').replace(
    /[&<>"']/g,
    ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
  );
}

/**
 * 绑定结果页（自包含，不引任何外部资源）
 *
 * 用在「弹窗里完成授权」的流程：页面显示结果后自动 `window.close()`，
 * 前端靠轮询 `popup.closed` 得知结束，然后刷新绑定列表。
 * 若浏览器不允许脚本关闭（不是 popup 打开的情况），提示用户手动关闭。
 *
 * 配色不引 `--mauth-*`：这是服务端直出的静态页，拿不到控制台的样式表；
 * 用 `prefers-color-scheme` 跟随系统，避免暗色模式下白屏刺眼。
 *
 * @param {object} params 参数
 * @param {boolean} params.ok 是否成功
 * @param {string} params.title 标题
 * @param {string} params.detail 说明
 * @returns {string} HTML
 */
function resultPage({ ok, title, detail }) {
  const accent = ok ? '#0f7b3f' : '#b42318';
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    padding: 24px;
    font: 14px/1.6 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
    background: #f6f7f9; color: #1f2329;
  }
  .card {
    width: 100%; max-width: 360px; padding: 28px 24px; border-radius: 12px;
    background: #fff; border: 1px solid #e5e7eb; text-align: center;
  }
  .dot { width: 40px; height: 40px; margin: 0 auto 14px; border-radius: 50%; display: flex;
         align-items: center; justify-content: center; font-size: 20px; color: #fff; background: ${accent}; }
  h1 { margin: 0 0 8px; font-size: 16px; font-weight: 600; }
  p { margin: 0; color: #646a73; font-size: 13px; }
  @media (prefers-color-scheme: dark) {
    body { background: #16181d; color: #e7e9ec; }
    .card { background: #1f2229; border-color: #2c3038; }
    p { color: #9aa0a8; }
  }
</style>
</head>
<body>
  <div class="card">
    <div class="dot">${ok ? '✓' : '!'}</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(detail)}</p>
    <p style="margin-top:10px">本窗口会自动关闭，若没有关闭请手动关闭后返回。</p>
  </div>
  <script>setTimeout(function () { window.close(); }, 900);</script>
</body>
</html>`;
}

async function registerIdentityCallbackRoutes(fastify) {
  registerGroupMetadata({
    name: 'userIdentityCallback',
    alias: '第三方账号回调',
    description: '第三方平台授权后的浏览器回跳（公开端点，身份由 state 承载）',
    prefix: '/v1',
    enabled: true,
    requireLogin: false
  });

  /**
   * GET /user/v1/identities/:provider/callback
   *
   * 失败也返回 200 + HTML（不回 4xx）：这是给浏览器看的页面，状态码对用户没有意义，
   * 而且第三方平台可能把 4xx 当作"回调异常"重试。真正的判别在页面文案里。
   */
  registerSecureRoute(fastify, {
    name: 'identityBindCallback',
    alias: '第三方账号绑定回调',
    method: 'GET',
    url: '/identities/:provider/callback',
    requireLogin: false,
    config: {
      rateLimit: { max: 60, timeWindow: '1 minute' }
    },
    handler: async (request, reply) => {
      const provider = String(request.params?.provider || '');
      const query = request.query || {};
      const returnUrl = String(identityConfig().returnUrl || '');

      /**
       * 统一出口：配了 returnUrl 就 302 回前端并带标记，否则渲染自闭合页面
       *
       * @param {object} params 参数
       * @param {boolean} params.ok 是否成功
       * @param {string} params.code 结果码（成功为 bound）
       * @param {string} params.message 面向用户的说明
       * @returns {object} Fastify 响应
       */
      const finish = ({ ok, code, message }) => {
        if (returnUrl) {
          const target = new URL(returnUrl);
          target.searchParams.set('identity', ok ? 'bound' : 'error');
          target.searchParams.set('provider', provider);
          if (!ok) target.searchParams.set('code', code);
          return reply.redirect(target.toString(), 302);
        }
        return reply
          .code(200)
          .type('text/html; charset=utf-8')
          .send(resultPage({ ok, title: ok ? '绑定成功' : '绑定未完成', detail: message }));
      };

      try {
        const result = await identityOAuthService.complete({
          provider,
          code: typeof query.code === 'string' ? query.code : '',
          state: typeof query.state === 'string' ? query.state : '',
          error: typeof query.error === 'string' ? query.error : ''
        });

        return finish({
          ok: true,
          code: 'bound',
          message: result.alreadyBound
            ? `这个${result.label}账号此前就已经绑在当前账号上，无需重复操作。`
            : `已完成${result.label}账号绑定。`
        });
      } catch (err) {
        if (err instanceof IdentityServiceError) {
          return finish({ ok: false, code: String(err.statusCode), message: err.message });
        }
        // 内部错误不能把堆栈吐给浏览器（这一步是公开路由，谁都能访问）
        request.log?.error?.(`[IdentityOAuth] 回调处理异常：${err?.message || err}`);
        return finish({ ok: false, code: '500', message: '绑定过程中出现异常，请回到控制台重试。' });
      }
    }
  });
}

export default registerIdentityCallbackRoutes;

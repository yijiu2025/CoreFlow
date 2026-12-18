/**
 * 自动化场景的「人机验证」自动通过（本地联调 / e2e 探针专用）
 *
 * 流程与管理后台挑战页 `scaffold/src/challenge/ChallengePage.vue` +
 * `packages/challenge-client` 完全一致：出题 →（pow）本地求解 → 提交校验。
 * 签发若撞上会话风险（403 + `__risk__`），按 challenge-client 的
 * `settleSessionRisk()` 用后端下发的一次性 token 先解套，再重新出题。
 *
 * 🔴 为什么 issue / verify 必须在**浏览器页面里**发，而不是 Node 侧 fetch：
 *    服务端把题目绑在 `ip + UA + Accept-Language + Accept-Encoding + deviceId` 上
 *    （`framework/ingress/firewall/util/fingerprint.js`）。Node fetch 的请求头与浏览器
 *    不同 ⇒ 拿不到题或校验 `Challenge Mismatch`；而 `fw_verified` 是 HttpOnly Cookie，
 *    只有浏览器自己收到 Set-Cookie 才会落进当前会话上下文。
 *    所以这里只把 PoW 求解放在 Node 侧（纯计算，与上下文无关），网络往返交给 `page`。
 *
 * 用法（playwright）：
 *   import { passChallenge, installAutoChallenge } from './scripts/lib/challenge/auto-pass.mjs';
 *   const page = await context.newPage();
 *   await page.goto('http://localhost:5178/templates');
 *   await passChallenge(page);           // 主动过一次，之后正常访问不会再撞 428
 *   const stop = installAutoChallenge(page);  // 兜底：运行中遇到 428 / __risk__ 自动处理
 *   // ... 测试逻辑 ...
 *   stop();
 *
 * 只支持 `pow` provider。第三方（turnstile / hcaptcha / google）要真实组件交互，
 * 这里不伪造 —— 返回明确错误，避免"看起来过了其实没过"的假绿。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { makePowSolver } from '../../../src/framework/security/verify/pow/index.js';

/** 出题端点（相对当前页面 origin，走前端 dev 代理即可） */
export const ISSUE_PATH = '/api/firewall/v1/challenge/issue';
/** 校验端点 */
export const VERIFY_PATH = '/api/firewall/v1/challenge/verify';
/** 会话风险解套端点（后端未下发时用这个默认值，与 challenge-client 一致） */
export const DEFAULT_RISK_VERIFY_PATH = '/api/auth/v1/verify-challenge';

/**
 * 在页面上下文里发一次请求
 *
 * 只返回状态与 JSON，不抛网络异常 —— 自动过验证是"尽力而为"，
 * 不该因为一次超时把整个探针打断；失败原因交给调用方决定。
 *
 * @param {object} page playwright Page（只需实现 evaluate）
 * @param {string} url 请求地址
 * @param {{method?:string, headers?:object, body?:string}} [init] 请求参数
 * @returns {Promise<{status:number, data:any, error?:string}>}
 */
async function requestInPage(page, url, init = {}) {
  return page.evaluate(
    async ({ url: target, method, headers, body }) => {
      try {
        const res = await fetch(target, { method, headers, body, credentials: 'include' });
        let data = null;
        try {
          data = await res.json();
        } catch {
          /* 非 JSON（网关错误页）保留 null，由状态码说明失败 */
        }
        return { status: res.status, data };
      } catch (err) {
        return { status: 0, data: null, error: String(err?.message || err) };
      }
    },
    {
      url,
      method: init.method || 'GET',
      headers: init.headers || {},
      body: init.body ?? null
    }
  );
}

/**
 * 解会话风险（403 + `__risk__`）
 *
 * 与 manage 后台 challenge-client 的 `settleSessionRisk` 同构：端点与头名都取
 * 后端下发值，不硬编码；只带一次性 token，不模拟滑块拖动。
 *
 * @param {object} page playwright Page
 * @param {{verifyToken?:string, verifyUrl?:string, verifyHeader?:string, appId?:string}} risk 风险载荷
 * @returns {Promise<boolean>} 是否验证通过
 */
export async function settleSessionRisk(page, risk) {
  if (!risk?.verifyToken) return false;
  const headers = {
    'Content-Type': 'application/json',
    [risk.verifyHeader || 'x-verify-token']: risk.verifyToken
  };
  const res = await requestInPage(page, risk.verifyUrl || DEFAULT_RISK_VERIFY_PATH, {
    method: 'POST',
    headers,
    // 回传风险载荷所属会话的 appId：`/api/auth` 是共享系统，不带时后端按候选表
    // 可能命中别的应用会话（token 会话绑定校验不通过，解套失败）
    body: JSON.stringify(risk.appId ? { app: risk.appId } : {})
  });
  return res.status >= 200 && res.status < 300;
}

/**
 * 求解 PoW（与服务端 `makePowSolver` / `verifyPow` 同源，答案必为十进制串）
 *
 * @param {{challengeId:string, salt:string, difficulty:number, maxAttempts?:number}} issued 题目
 * @returns {string|null} 答案；超出尝试上限返回 null
 */
export function solveChallengePow({ challengeId, salt, difficulty, maxAttempts }) {
  if (!challengeId || !salt) return null;
  const depth = Math.max(1, Math.floor(Number(difficulty) || 1));
  const matches = makePowSolver(`${challengeId}:${salt}:`, depth);
  const limit = Number(maxAttempts) > 0 ? Math.floor(Number(maxAttempts)) : Math.ceil(8 * 16 ** depth);
  for (let answer = 0; answer < limit; answer++) {
    if (matches(answer)) return String(answer);
  }
  return null;
}

/**
 * 主动过一次防火墙挑战
 *
 * @param {object} page playwright Page（须已打开与 API 同源的页面）
 * @param {{retries?:number, retryDelayMs?:number, issueUrl?:string, verifyUrl?:string,
 *   log?:Function}} [options] 参数
 * @returns {Promise<{passed:boolean, skipped?:boolean, reason?:string, attempts:number,
 *   provider?:string, passTtlSec?:number, scope?:string}>} 结果
 */
export async function passChallenge(page, options = {}) {
  const retries = Math.max(1, options.retries ?? 3);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 400);
  const log = typeof options.log === 'function' ? options.log : () => {};
  const issueUrl = options.issueUrl || ISSUE_PATH;
  const verifyUrl = options.verifyUrl || VERIFY_PATH;
  const jsonHeaders = { 'Content-Type': 'application/json' };
  let lastReason = 'Challenge failed';
  let attempts = 0;

  for (let round = 1; round <= retries; round++) {
    attempts = round;
    let issued = await requestInPage(page, issueUrl, { method: 'POST', headers: jsonHeaders, body: '{}' });

    // 403 + __risk__：签发请求自己带 sid，会命中设备风险钩子。先解套再重签发。
    if (issued.status === 403 && issued.data?.__risk__?.verifyToken) {
      const settled = await settleSessionRisk(page, issued.data.__risk__);
      log(`[auto-challenge] 会话风险验证 ${settled ? '通过' : '失败'}，重新出题`);
      if (!settled) {
        lastReason = 'Session risk verification failed';
        continue;
      }
      issued = await requestInPage(page, issueUrl, {
        method: 'POST',
        headers: jsonHeaders,
        body: '{}'
      });
    }

    // 管理后端的做法：服务端认为当前没有被要求验证，不当失败，直接放行。
    if (issued.status === 403 && issued.data?.reason === 'Not Challenged') {
      return { passed: true, skipped: true, reason: 'Not Challenged', attempts };
    }

    if (issued.status !== 200 || issued.data?.ok !== true) {
      lastReason = issued.data?.reason || issued.error || `Issue failed (${issued.status})`;
      log(`[auto-challenge] 第 ${round}/${retries} 次出题失败：${lastReason}`);
      if (round < retries) await delay(retryDelayMs);
      continue;
    }

    const provider = issued.data.provider || 'pow';
    if (provider !== 'pow') {
      return {
        passed: false,
        reason: `Unsupported challenge provider: ${provider}`,
        attempts,
        provider
      };
    }

    const { challengeId, salt, difficulty, maxAttempts } = issued.data;
    const startedAt = Date.now();
    const answer = solveChallengePow({ challengeId, salt, difficulty, maxAttempts });
    if (!answer) {
      lastReason = 'Challenge Unsolvable';
      log(`[auto-challenge] 第 ${round}/${retries} 次求解失败：${lastReason}`);
      if (round < retries) await delay(retryDelayMs);
      continue;
    }

    const verified = await requestInPage(page, verifyUrl, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ challengeId, answer, solveMs: Date.now() - startedAt })
    });

    if (verified.status === 200 && verified.data?.ok === true) {
      return {
        passed: true,
        attempts,
        provider,
        passTtlSec: verified.data.passTtlSec,
        scope: verified.data.scope
      };
    }

    lastReason = verified.data?.reason || verified.error || `Verify failed (${verified.status})`;
    log(`[auto-challenge] 第 ${round}/${retries} 次校验失败：${lastReason}`);
    if (round < retries) await delay(retryDelayMs);
  }

  return { passed: false, reason: lastReason, attempts };
}

/**
 * 兜底监听：运行中撞到 428 / 403 `__risk__` 时自动处理
 *
 * 注意是"事后补救"：触发的那一次请求已经失败，调用方仍需重试它。
 * 所以探针最好在访问目标页前先主动调一次 `passChallenge()`。
 *
 * @param {object} page playwright Page
 * @param {{log?:Function, retries?:number, retryDelayMs?:number}} [options] 参数
 * @returns {() => void} 取消监听
 */
export function installAutoChallenge(page, options = {}) {
  let inflight = null;
  const handled = { challenges: 0, risks: 0 };
  const log = typeof options.log === 'function' ? options.log : () => {};

  const onResponse = response => {
    if (inflight) return;
    const status = response.status();
    const url = response.request().url();
    // 只碰 API 响应；文档 / 静态资源不读 body，也无需过验证。
    if (!/\/api\//.test(url)) return;
    const isChallenge = status === 428 || Boolean(response.headers()?.['x-firewall-challenge']);
    if (!isChallenge && status !== 403 && status !== 200) return;

    inflight = (async () => {
      let data = null;
      try {
        data = await response.json();
      } catch {
        /* 428 的文档响应可能是 HTML，无所谓 */
      }
      const risk = data && typeof data === 'object' ? data.__risk__ : null;
      if (risk?.verifyToken) {
        const settled = await settleSessionRisk(page, risk);
        if (settled) handled.risks++;
        log(`[auto-challenge] 运行中会话风险 ${settled ? '已解' : '未解'}`);
      }
      if (isChallenge) {
        const result = await passChallenge(page, options);
        if (result.passed) {
          handled.challenges++;
          log(`[auto-challenge] 运行中 428 已过（${result.attempts} 次）`);
        } else {
          log(`[auto-challenge] 运行中 428 未过：${result.reason}`);
        }
      }
    })()
      .catch(err => log(`[auto-challenge] 处理失败：${err?.message || err}`))
      .finally(() => {
        inflight = null;
      });
  };

  page.on('response', onResponse);
  return () => page.off('response', onResponse);
}

/** 简单延时 */
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

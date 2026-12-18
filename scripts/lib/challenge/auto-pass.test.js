/**
 * 自动过验证工具的回归测试
 *
 * 用「假 page」把浏览器端的 fetch 在 Node 里执行 —— 验证的是状态机（出题 / 解风险 /
 * 求解 / 校验 / 跳过 / 拒绝伪过），求解正确性另与服务端 verifyPow 对拍。
 *
 * @since 2026-12-12
 */
import { jest } from '@jest/globals';
import { ISSUE_PATH, VERIFY_PATH, passChallenge, settleSessionRisk, solveChallengePow } from './auto-pass.mjs';
import { verifyPow } from '../../../src/framework/security/verify/pow/index.js';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** playwright Page 的最小替身：evaluate 直接执行传进去的浏览器端函数 */
function fakePage() {
  return { evaluate: async (fn, arg) => fn(arg) };
}

/** 构造 fetch 响应替身 */
function json(status, data) {
  return { status, json: async () => data };
}

/** 一份正常题目 */
function powIssue(overrides = {}) {
  return {
    ok: true,
    provider: 'pow',
    challengeId: 'a'.repeat(32),
    salt: 'b'.repeat(16),
    difficulty: 1,
    maxAttempts: 200,
    ...overrides
  };
}

describe('自动过人机验证', () => {
  test('出题 → 求解 → 校验，答案能被服务端判题函数接受', async () => {
    let verifyBody = null;
    let issuedSalt = null;
    globalThis.fetch = jest.fn(async (url, init) => {
      if (url === ISSUE_PATH) {
        const issue = powIssue();
        issuedSalt = issue.salt;
        return json(200, issue);
      }
      if (url === VERIFY_PATH) {
        verifyBody = JSON.parse(init.body);
        return json(200, { ok: true, passTtlSec: 120, scope: 'anonymous' });
      }
      throw new Error(`意外请求：${url}`);
    });

    const result = await passChallenge(fakePage(), { retries: 1 });

    expect(result).toMatchObject({ passed: true, attempts: 1, provider: 'pow', passTtlSec: 120 });
    // 盐留在服务端载荷里，校验请求按协议不该携带它
    expect(verifyBody).not.toHaveProperty('salt');
    expect(verifyBody.challengeId).toBe('a'.repeat(32));
    expect(verifyPow(verifyBody.challengeId, issuedSalt, verifyBody.answer, 1)).toBe(true);
  });

  test('签发撞上 403 + __risk__：先带一次性 token 解套，再重新出题', async () => {
    let issueCount = 0;
    const riskTokens = [];
    globalThis.fetch = jest.fn(async (url, init) => {
      if (url === ISSUE_PATH) {
        issueCount++;
        if (issueCount === 1) {
          return json(403, {
            ok: false,
            __risk__: {
              verifyToken: 'one-shot-token',
              verifyUrl: '/api/auth/v1/verify-challenge',
              verifyHeader: 'x-verify-token',
              appId: 'vault'
            }
          });
        }
        return json(200, powIssue());
      }
      if (url === '/api/auth/v1/verify-challenge') {
        riskTokens.push({ token: init.headers['x-verify-token'], body: init.body });
        return json(200, { ok: true });
      }
      if (url === VERIFY_PATH) return json(200, { ok: true });
      throw new Error(`意外请求：${url}`);
    });

    const result = await passChallenge(fakePage(), { retries: 2 });

    expect(riskTokens).toEqual([{ token: 'one-shot-token', body: JSON.stringify({ app: 'vault' }) }]);
    expect(issueCount).toBe(2);
    expect(result.passed).toBe(true);
  });

  test('Not Challenged 当作已放行，不提交答案', async () => {
    globalThis.fetch = jest.fn(async url => {
      if (url === ISSUE_PATH) return json(403, { ok: false, reason: 'Not Challenged' });
      throw new Error(`不该请求：${url}`);
    });

    const result = await passChallenge(fakePage(), { retries: 3 });

    expect(result).toMatchObject({ passed: true, skipped: true, reason: 'Not Challenged' });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  test('第三方 provider 不做假通过', async () => {
    globalThis.fetch = jest.fn(async url => {
      if (url === ISSUE_PATH) return json(200, powIssue({ provider: 'turnstile', siteKey: 'public' }));
      throw new Error(`不该请求：${url}`);
    });

    const result = await passChallenge(fakePage(), { retries: 3 });

    expect(result.passed).toBe(false);
    expect(result.reason).toMatch(/Unsupported challenge provider/);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  test('风险载荷缺 token 时直接拒绝，不发请求', async () => {
    globalThis.fetch = jest.fn(() => {
      throw new Error('不该发请求');
    });

    await expect(settleSessionRisk(fakePage(), { reasons: ['fingerprint_changed'] })).resolves.toBe(false);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  test('求解器与服务端判题在多个难度上一致', () => {
    for (const difficulty of [1, 2, 3]) {
      const challengeId = 'c'.repeat(32);
      const salt = 'd'.repeat(16);
      const answer = solveChallengePow({ challengeId, salt, difficulty, maxAttempts: 16 ** difficulty * 8 });
      expect(answer).not.toBeNull();
      expect(verifyPow(challengeId, salt, answer, difficulty)).toBe(true);
    }
  });
});

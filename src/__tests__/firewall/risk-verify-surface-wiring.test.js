/**
 * 风险验证解套端点（`/api/auth/v1/verify-challenge`）的**可达性**契约
 *
 * 与 `challenge-surface-wiring.test.js` 分开：那边钉的是「签发/校验 PoW 载荷的接口」，
 * 这边钉的是「完成会话风险验证、更新设备基准的端点」。两者都需要无条件可达，
 * 但语义与守卫集合不同，混在一个文件里会让反查的允许文件集合失焦。
 *
 * 真实死锁（2026-12-04）：已登录用户被挑战 → issue 命中 `fingerprint_changed` 回 403
 * + `__risk__` → 客户端带 verifyToken 调 `/api/auth/v1/verify-challenge` 解套 → 该端点被
 * 防火墙挑战态第一阶段回 428 → `fw_verified` 永远写不上 → issue 继续 403，
 * 挑战页"显示了但过不去"。本文件保证这个端点在任何状态下都可达。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import path from 'node:path';
import { describe, test, expect } from '@jest/globals';
import { ROOT, rel, ALL_API_ROUTES as ALL_ROUTES } from '../helpers/route-declarations.js';

const { isRiskVerifyApiUrl, isUnconditionallyReachable, shouldSkipDeepCheck } =
  await import('../../framework/ingress/firewall/engine/pipeline.js');
const { default: registerVerifyChallengeRoutes } = await import('../../api/auth/v1/verify-challenge.js');

/** 风险验证端点源码（反查时按这个路径比对） */
const VERIFY_SRC = rel(path.join(ROOT, 'src/api/auth/v1/verify-challenge.js'));

/** 声明解析器（与 challenge-surface-wiring 同款，但读另一个标志位） */
const isSurface = r => r.firewall.riskVerifySurface === true;

let capturedRoutes = null;
function captureVerifyRoutes() {
  if (capturedRoutes) return capturedRoutes;
  const routes = [];
  const fakeFastify = {
    post(url, opts) {
      routes.push({ url, opts });
    }
  };
  registerVerifyChallengeRoutes(fakeFastify);
  capturedRoutes = routes;
  return capturedRoutes;
}

describe('接线：注册链路真的把声明送进了路由 config', () => {
  test('verify-challenge 带 riskVerifySurface，且与 rateLimit / riskExempt 共存', () => {
    const routes = captureVerifyRoutes();
    expect(routes).toHaveLength(1);

    const { opts } = routes[0];
    expect(opts.config.firewall.riskVerifySurface).toBe(true);
    expect(opts.config.firewall.skipScanTrap).toBe(true);
    expect(opts.config.rateLimit).toMatchObject({ max: 10 });
    // 会话风险的豁免是另一条腿（guard 层），防火墙这条不能把它顶掉
    expect(opts.config.riskExempt).toBe(true);
  });

  test('注册的 URL 带 group prefix（不是源码里的裸 /verify-challenge）', () => {
    expect(captureVerifyRoutes()[0].url).toBe('/v1/verify-challenge');
  });
});

describe('正查：解套端点必须声明', () => {
  test('扫描范围有效（防止空扫描假通过）', () => {
    expect(ALL_ROUTES.length).toBeGreaterThan(100);
    expect(ALL_ROUTES.some(r => r.url === '/verify-challenge')).toBe(true);
  });

  test('verify-challenge.js 里的每一条路由都声明了', () => {
    const inFile = ALL_ROUTES.filter(r => r.file === VERIFY_SRC);
    expect(inFile.length).toBeGreaterThanOrEqual(1);
    expect(inFile.filter(r => !isSurface(r)).map(r => `${r.file} → ${r.url}`)).toEqual([]);
  });
});

describe('反查：没有孤儿声明', () => {
  test('全仓只有风险验证端点开了这一位（多一条就是有意识的改动）', () => {
    const flagged = ALL_ROUTES.filter(isSurface);
    expect(flagged.map(r => `${r.file} → ${r.url}`)).toEqual([`${VERIFY_SRC} → /verify-challenge`]);
  });
});

describe('行为：判据只认声明，URL 长得像不算', () => {
  const flag = name => ({ url: '/whatever', routeOptions: { config: { firewall: { [name]: true } } } });

  test('带声明 → 是风险验证端点', () => {
    expect(isRiskVerifyApiUrl(flag('riskVerifySurface'))).toBe(true);
  });

  test('只有 URL、没有声明 → 不是（防退回"按路径猜"）', () => {
    expect(isRiskVerifyApiUrl({ url: '/api/auth/v1/verify-challenge' })).toBe(false);
    expect(isRiskVerifyApiUrl({ routeOptions: { config: {} } })).toBe(false);
    expect(isRiskVerifyApiUrl({ routeOptions: undefined })).toBe(false);
    // 挑战接口的声明不能顶替风险验证的声明
    expect(isRiskVerifyApiUrl(flag('challengeSurface'))).toBe(false);
  });

  test('两个消费点都认：无条件可达 + 深度检测跳过', () => {
    const declared = flag('riskVerifySurface');
    expect(isUnconditionallyReachable(declared)).toBe(true);
    expect(shouldSkipDeepCheck(declared)).toBe(true);
  });
});

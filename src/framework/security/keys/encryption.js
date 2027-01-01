/**
 * RSA 加密/解密与时间戳验证工具
 *
 * 提供前端加密公钥获取、后端解密和防重放时间戳验证能力。
 * 使用 RSA-OAEP (SHA-256) 算法，前端用公钥加密密码等敏感数据，后端用私钥解密。
 *
 * kid 回传链路：getEncryptionPublicKey 返回当前密钥的 kid → 前端缓存并随请求回传 →
 * decrypt(encrypted, kid) 用该 kid 查私钥解密。
 *
 * @author yijiu2025
 * @since 2026-07-13
 */
import crypto from 'node:crypto';
import { getPrivateKey, getPublicKey } from './index.js';

const ENCRYPT_ALGO = 'RSA-OAEP';
const HASH = 'sha256';

/**
 * 获取用于前端加密的公钥（PEM + JWK 格式）+ 当前密钥 kid
 * @returns {Promise<{pem: string, jwk: object, kid: string, algorithm: string}>} 公钥信息
 */
async function getEncryptionPublicKey() {
  const { pem, kid } = await getPublicKey();
  const jwk = crypto.createPublicKey(pem).export({ format: 'jwk' });

  return {
    pem,
    jwk,
    kid,
    algorithm: ENCRYPT_ALGO
  };
}

/**
 * 后端解密前端加密的数据
 * @param {string} encryptedBase64 - Base64 编码的密文
 * @param {string} [kid] - 密钥 ID（前端回传），不传则用当前密钥
 * @returns {Promise<string>} 明文
 */
async function decrypt(encryptedBase64, kid) {
  const privateKey = await getPrivateKey(kid);
  const encrypted = Buffer.from(encryptedBase64, 'base64');
  const decrypted = crypto.privateDecrypt(
    {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: HASH
    },
    encrypted
  );
  return decrypted.toString('utf8');
}

/**
 * 验证时间戳形态与（可选）允许窗口。
 *
 * 客户端时钟不再作为登录硬门槛：本地部署中 CMOS 未同步、虚拟机挂起恢复、电池耗尽
 * 都可能让系统时间偏差数小时，而防重放已由 nonce 的 Redis 原子 checkAndMark 承担
 * （TTL 60s，128-bit 随机），不依赖客户端绝对时钟。
 * 设 OAUTH21_STRICT_TIMESTAMP=1 可恢复严格 ±maxAgeMs 窗口（灰度/兼容回退）。
 *
 * @param {number} timestamp - 客户端提交的时间戳（毫秒）
 * @param {number} maxAgeMs  - 严格模式下最大允许时间差（毫秒）
 * @param {{ allowClockSkew?: boolean }} [options] - 是否容忍客户端时钟偏差
 * @returns {boolean}
 */
function validateTimestamp(timestamp, maxAgeMs = 30_000, options = {}) {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return false;
  if (options.allowClockSkew) return true;
  return Math.abs(Date.now() - timestamp) <= maxAgeMs;
}

/** 观测客户端时钟偏差（毫秒），仅用于日志/指标，不参与准入判定。 */
function clockSkewMs(timestamp) {
  return typeof timestamp === 'number' && Number.isFinite(timestamp) ? Date.now() - timestamp : 0;
}

export { getEncryptionPublicKey, decrypt, validateTimestamp, clockSkewMs };

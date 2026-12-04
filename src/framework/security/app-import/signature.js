/**
 * 应用包签名（Ed25519 / 平台公钥验签）
 *
 * 签名材料固定为 `{appId, version, sha256}` 的规范化 JSON，顺序写死，
 * 不依赖对象插入顺序；签名覆盖身份字段与包内容摘要（排除 sig.json 自身，
 * 见 zip.js/computeBundleHash），所以"改 manifest 里的版本号复用旧签名"会立刻失配。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import crypto from 'node:crypto';

/** 固定算法名（写进 sig.json 供发布方核对） */
const SIGN_ALGORITHM = 'Ed25519';

/**
 * 构造签名材料
 *
 * @param {{appId:string, version:number|string, sha256:string}} payload 签名要素
 * @returns {Buffer} 待签名字节
 */
function signingMaterial({ appId, version, sha256 }) {
  return Buffer.from(JSON.stringify({ appId: String(appId), version, sha256: String(sha256).toLowerCase() }), 'utf8');
}

/**
 * 生成签名文件对象（供 CLI 写 sig.json）
 *
 * @param {object} params 参数
 * @param {string} params.appId 应用标识
 * @param {number|string} params.version 业务版本
 * @param {string} params.sha256 ZIP 的 SHA-256
 * @param {string|import('node:crypto').KeyObject} params.privateKey 私钥 PEM / KeyObject
 * @param {string} params.keyId 密钥标识
 * @returns {object} sig.json 内容
 */
function signBundle({ appId, version, sha256, privateKey, keyId }) {
  const key =
    typeof privateKey === 'string' || Buffer.isBuffer(privateKey) ? crypto.createPrivateKey(privateKey) : privateKey;
  const signature = crypto.sign(null, signingMaterial({ appId, version, sha256 }), key).toString('base64');
  return {
    appId: String(appId),
    version,
    sha256: String(sha256).toLowerCase(),
    signature,
    keyId: String(keyId || 'default'),
    algorithm: SIGN_ALGORITHM,
    signedAt: new Date().toISOString()
  };
}

/**
 * 验签：字段一致性 + 摘要比对 + Ed25519 非对称验签
 *
 * @param {object} sig sig.json 内容
 * @param {object} params 参数
 * @param {string} params.sha256 当前 ZIP 的 SHA-256
 * @param {Record<string,string>} params.publicKeys keyId → PEM
 * @param {object} [params.manifest] 已校验的 manifest（可选，用于比对 appId/version）
 * @returns {{valid:boolean, keyId:string|null, reason:string}} 验签结果
 */
function verifyBundleSignature(sig, { sha256, publicKeys, manifest } = {}) {
  const result = { valid: false, keyId: sig?.keyId ? String(sig.keyId) : null, reason: '' };
  if (!sig || typeof sig !== 'object' || Array.isArray(sig)) {
    return { ...result, reason: '缺少合法的 sig.json' };
  }
  if (sig.algorithm && sig.algorithm !== SIGN_ALGORITHM) {
    return { ...result, reason: `不支持的签名算法: ${sig.algorithm}` };
  }
  if (String(sig.sha256 || '').toLowerCase() !== String(sha256 || '').toLowerCase()) {
    return { ...result, reason: 'ZIP 摘要与签名文件不匹配' };
  }
  if (manifest) {
    if (String(sig.appId || '') !== String(manifest.appId || '')) {
      return { ...result, reason: '签名的 appId 与 manifest 不一致' };
    }
    if (String(sig.version) !== String(manifest.version)) {
      return { ...result, reason: '签名的 version 与 manifest 不一致' };
    }
  }
  const pem = publicKeys && result.keyId ? publicKeys[result.keyId] : null;
  if (!pem || typeof pem !== 'string') {
    return { ...result, reason: `没有配置 keyId=${result.keyId} 的公钥` };
  }
  if (typeof sig.signature !== 'string' || !sig.signature.trim()) {
    return { ...result, reason: '签名字段缺失' };
  }
  try {
    const key = crypto.createPublicKey(pem);
    const ok = crypto.verify(
      null,
      signingMaterial({
        appId: sig.appId,
        version: sig.version,
        sha256: sig.sha256
      }),
      key,
      Buffer.from(sig.signature, 'base64')
    );
    return ok ? { ...result, valid: true } : { ...result, reason: 'Ed25519 验签失败' };
  } catch (err) {
    return { ...result, reason: `验签异常: ${err.message}` };
  }
}

/**
 * 计算 keyId（公钥 DER 的 SHA-256 前 16 位），keygen CLI 与发布方共用
 *
 * @param {string|import('node:crypto').KeyObject} publicKey 公钥
 * @returns {string} keyId
 */
function publicKeyId(publicKey) {
  const key =
    typeof publicKey === 'string' || Buffer.isBuffer(publicKey) ? crypto.createPublicKey(publicKey) : publicKey;
  return crypto
    .createHash('sha256')
    .update(key.export({ type: 'spki', format: 'der' }))
    .digest('hex')
    .slice(0, 16);
}

export { SIGN_ALGORITHM, signingMaterial, signBundle, verifyBundleSignature, publicKeyId };

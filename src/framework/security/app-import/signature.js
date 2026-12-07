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

/** 口令保护后的 PEM 头（与明文的 `BEGIN PRIVATE KEY` 明确区分） */
const ENCRYPTED_PEM_MARKER = '-----BEGIN ENCRYPTED PRIVATE KEY-----';

/**
 * 把 PEM 文本解成私钥对象
 *
 * 🔴 这个函数存在的唯一理由是**翻译错误信息**。加密 PEM 但没给口令时，
 *    Node 原生抛的是 `error:07880109:common libcrypto routines::interrupted or cancelled`
 *    —— 那是 OpenSSL 想在 TTY 上交互式索要口令、失败后的回声。
 *    看到这句话的人不会联想到「口令没传」，只会以为密钥文件坏了。
 *
 * @param {string|Buffer|import('node:crypto').KeyObject} privateKey 私钥
 * @param {string} [passphrase] 口令
 * @returns {import('node:crypto').KeyObject}
 */
function resolvePrivateKey(privateKey, passphrase = '') {
  if (typeof privateKey !== 'string' && !Buffer.isBuffer(privateKey)) return privateKey;
  const text = Buffer.isBuffer(privateKey) ? privateKey.toString('utf8') : privateKey;
  const encrypted = text.includes(ENCRYPTED_PEM_MARKER);
  if (encrypted && !passphrase) {
    throw new Error(
      '这把私钥有口令保护：请用 APP_SIGN_KEY_PASSPHRASE 环境变量或 --passphrase-file 提供口令'
    );
  }
  try {
    /*
     * 明文私钥也接受口令参数：CLI 是「有环境变量就传」的写法，而老的明文私钥还在流通。
     * 明文时口令没有用处，忽略即可 —— 反过来报错会让一个全局环境变量
     * 把所有人挡在老密钥的签名之外。
     */
    return encrypted ? crypto.createPrivateKey({ key: text, passphrase }) : crypto.createPrivateKey(text);
  } catch (err) {
    if (err?.code === 'ERR_OSSL_BAD_DECRYPT' || /bad decrypt/i.test(String(err?.message || ''))) {
      throw new Error('私钥口令不正确 —— 这个 PEM 是用另一句口令加密的');
    }
    throw err;
  }
}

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
 * @param {string} [params.passphrase] 私钥口令（私钥是加密 PEM 时必填）
 * @returns {object} sig.json 内容
 */
function signBundle({ appId, version, sha256, privateKey, keyId, passphrase = '' }) {
  const key = resolvePrivateKey(privateKey, passphrase);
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
 * 🔴 也接受**私钥**：口令保护的私钥无法直接导出 SPKI（`export({type:'spki'})` 会抛
 *    `ERR_INVALID_ARG_VALUE`），但 `createPublicKey(私钥)` 能派生，且派生的 DER
 *    与平台从公钥算出的字节完全一致。发布方手上只有私钥，必须能自己算出 keyId，
 *    否则 `sig.json` 里的 keyId 对不上，验签会报「没有配置 keyId=… 的公钥」。
 *
 * @param {string|Buffer|import('node:crypto').KeyObject} publicKey 公钥或私钥
 * @returns {string} keyId
 */
function publicKeyId(publicKey) {
  let key;
  if (typeof publicKey === 'string' || Buffer.isBuffer(publicKey)) key = crypto.createPublicKey(publicKey);
  else key = publicKey.type === 'private' ? crypto.createPublicKey(publicKey) : publicKey;
  return crypto
    .createHash('sha256')
    .update(key.export({ type: 'spki', format: 'der' }))
    .digest('hex')
    .slice(0, 16);
}

export {
  SIGN_ALGORITHM,
  ENCRYPTED_PEM_MARKER,
  resolvePrivateKey,
  signingMaterial,
  signBundle,
  verifyBundleSignature,
  publicKeyId
};

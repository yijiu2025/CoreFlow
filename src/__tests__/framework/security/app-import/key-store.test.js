/**
 * 应用包验签密钥库：状态机 + 「私钥只出现一次」契约
 *
 * ── 为什么这些断言值得写 ──
 * 这不是「能生成密钥」的冒烟测试。这个文件守的是三条**违反就会出事**的不变量：
 *
 * 1. `keys.json`（唯一事实来源）里**永远不能**出现私钥 —— 它是明文文件，
 *    一旦写进去，平台就变成了「私钥托管」，整个非对称签名方案失去意义。
 *    断言方式是对落盘原文做字符串搜索，而不是检查返回值：
 *    返回值干净不代表文件干净。
 * 2. 撤销（revoked）必须从**验签表**里消失 —— 这是它和退休（retired）唯一
 *    的实质区别；只看 status 字段会漏掉验签表那一步。
 * 3. 轮换后旧密钥仍在验签表里 —— 删了等于让所有已发布的旧包失效。
 *
 * 每一条都用「真落盘 + 真读回 + 真验签」验证，不用替身（替身会掩盖文件路径拼错）。
 *
 * 🔴 验签表是**现算**的（`getVerifierConfig()` 每次读 keys.json），没有派生文件。
 *    所以这里从不手写公钥常量，验签一律走 `getVerifierConfig()`，
 *    否则测的就是「我抄的 PEM 对不对」而不是「库到验签表这条路对不对」。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  KEYS_FILE,
  createKeyPair,
  loadStore,
  getKeyStatus,
  getVerifierConfig,
  listKeys,
  confirmDelivery,
  retireKey,
  revokeKey
} from '../../../../framework/security/app-import/key-store.js';
import { signBundle, verifyBundleSignature } from '../../../../framework/security/app-import/signature.js';

/** 每个用例独立的临时仓库根：密钥库路径由它派生，绝不碰真的 data/ */
let repoRoot = '';

/** 操作者快照（形状必须与 `actorOf(request)` 一致） */
const ACTOR = { userId: 1, username: 'tester', email: 'tester@example.com' };

/**
 * 私钥口令
 *
 * 🔴 生成时**必填**：私钥一律口令加密后才离场（见 `key-store.js` 的 `assertPassphrase`）。
 *    所以本文件里每一次 `createKeyPair` 都要带上它，每一次拿私钥签名也都要带上它 ——
 *    漏一处就会在 `ERR_OSSL_BAD_DECRYPT` 或 `INVALID_PARAM` 上失败。
 */
const PASSPHRASE = 'tester-passphrase-2026';

/** 固定的包摘要（内容本身无关紧要，只要前后一致） */
const SHA = 'a'.repeat(64);

/**
 * 读密钥库文件原文
 *
 * @param {string} name 文件名
 * @returns {string} 文件内容（不存在返回空串）
 */
function readRaw(name) {
  const file = path.join(repoRoot, 'data', 'app-import', name);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

/**
 * 当前验签表（走真实入口，不是读某个文件）
 *
 * @returns {{keys:Record<string,string>, activeKeyId:string|null}}
 */
function verifierConfig() {
  return getVerifierConfig({ repoRoot });
}

/**
 * 用「当前验签表」验一个包签名
 *
 * 走的是真实链路：`getVerifierConfig()` 产出的 `{keys}` 直接喂给
 * `verifyBundleSignature()`，中间不经过任何手写常量。
 *
 * @param {object} params 参数
 * @param {string} params.privateKeyPem 私钥 PEM
 * @param {string} params.keyId 密钥标识
 * @returns {{valid:boolean, reason:string}} 验签结果
 */
function verifyWith({ privateKeyPem, keyId }) {
  const sig = signBundle({
    appId: 'demo',
    version: 1,
    sha256: SHA,
    privateKey: privateKeyPem,
    keyId,
    passphrase: PASSPHRASE
  });
  const config = verifierConfig();
  return verifyBundleSignature(sig, { sha256: SHA, publicKeys: config.keys, manifest: { appId: 'demo', version: 1 } });
}

beforeEach(() => {
  repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'app-key-store-'));
});

afterEach(() => {
  fs.rmSync(repoRoot, { recursive: true, force: true });
});

describe('密钥库：空库与前置检查', () => {
  test('空库报 no-key，且 ready 为 false', () => {
    const status = getKeyStatus({ repoRoot });
    expect(status.ready).toBe(false);
    expect(status.reason).toBe('no-key');
    expect(status.total).toBe(0);
    expect(status.activeKeyId).toBeNull();
  });

  test('空库不产生任何文件（只读接口不得有写副作用）', () => {
    getKeyStatus({ repoRoot });
    expect(fs.existsSync(path.join(repoRoot, 'data', 'app-import'))).toBe(false);
  });

  test('🔴 空库的验签表就是空的（默认状态不许有兜底公钥）', () => {
    // 这条守的是「默认空白」：任何形式的兜底（内置 demo 公钥、读写别的配置文件）
    // 都会让一个全新部署"看起来能验签"，而它信任的究竟是谁没人说得清
    expect(verifierConfig()).toEqual({ keys: {}, activeKeyId: null });
  });
});

describe('密钥库：生成', () => {
  test('生成后 ready=true，并给出「私钥未确认」警告', () => {
    const { key } = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const status = getKeyStatus({ repoRoot });

    expect(status.ready).toBe(true);
    expect(status.reason).toBeNull();
    expect(status.activeKeyId).toBe(key.keyId);
    expect(status.privateKeyConfirmed).toBe(false);
    // 警告不等于拦截：服务端验签不受「有没有点确认」影响
    expect(status.warnings).toEqual(['private-key-unconfirmed']);
  });

  test('🔴 事实来源文件里绝不出现私钥', () => {
    const { key, privateKeyPem } = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const raw = readRaw(KEYS_FILE);

    expect(raw).not.toContain('PRIVATE KEY');
    // 取私钥正文的一段做搜索：万一将来有人换个字段名存私钥，这条仍能抓住
    const body = privateKeyPem.split('\n').filter(line => line && !line.startsWith('-----'))[0];
    expect(body).toBeTruthy();
    expect(raw).not.toContain(body);
    expect(key.publicKeyPem).toContain('PUBLIC KEY');
    // 目录里也只有这一个文件：多出来的文件都可能成为"第二份真相"
    expect(fs.readdirSync(path.join(repoRoot, 'data', 'app-import'))).toEqual([KEYS_FILE]);
  });

  test('私钥真的能签、验签表真的能验（端到端）', () => {
    const { key, privateKeyPem } = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });

    const ok = verifyWith({ privateKeyPem, keyId: key.keyId });
    expect(ok.valid).toBe(true);
    expect(ok.reason).toBe('');

    // 换成另一把私钥必须验不过：确认上面那次不是「永远 true」
    const other = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const bad = verifyWith({ privateKeyPem: other.privateKeyPem, keyId: key.keyId });
    expect(bad.valid).toBe(false);
  });

  test('验签表直接从库现算（activeKeyId 一致，无中间文件）', () => {
    const { key } = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const store = loadStore({ repoRoot });
    const config = verifierConfig();

    expect(config.activeKeyId).toBe(key.keyId);
    expect(store.activeKeyId).toBe(key.keyId);
    expect(Object.keys(config.keys)).toEqual([key.keyId]);
    expect(config.keys[key.keyId]).toBe(key.publicKeyPem);
  });

  test('原子写不留 .tmp 残留', () => {
    createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const dir = path.join(repoRoot, 'data', 'app-import');
    const leftovers = fs.readdirSync(dir).filter(name => name.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
  });
});

describe('密钥库：轮换', () => {
  test('旧密钥转 retired 且仍在验签表，active 唯一', () => {
    const first = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const second = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });

    expect(second.retiredKeyId).toBe(first.key.keyId);

    const store = loadStore({ repoRoot });
    const byStatus = store.keys.reduce((acc, item) => {
      acc[item.status] = (acc[item.status] || 0) + 1;
      return acc;
    }, {});
    expect(byStatus).toEqual({ retired: 1, active: 1 });

    const config = verifierConfig();
    // 两把都在验签表里 —— 轮换不能让已发布的旧包失效
    expect(Object.keys(config.keys).sort()).toEqual([first.key.keyId, second.key.keyId].sort());
    expect(config.activeKeyId).toBe(second.key.keyId);
    expect(config.activeKeyId).not.toBe(first.key.keyId);
  });

  test('轮换后旧私钥签的包仍能验过（旧包不被轮换打挂）', () => {
    const first = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });

    const ok = verifyWith({ privateKeyPem: first.privateKeyPem, keyId: first.key.keyId });
    expect(ok.valid).toBe(true);
  });
});

describe('密钥库：交付确认', () => {
  test('确认后写 confirmedAt，警告消失', () => {
    const { key } = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const result = confirmDelivery(key.keyId, { repoRoot });

    expect(result.keyId).toBe(key.keyId);
    expect(typeof result.confirmedAt).toBe('string');
    expect(getKeyStatus({ repoRoot }).warnings).not.toContain('private-key-unconfirmed');
    expect(getKeyStatus({ repoRoot }).privateKeyConfirmed).toBe(true);
  });

  test('确认不存在的密钥报 NOT_FOUND', () => {
    expect(() => confirmDelivery('nope', { repoRoot })).toThrow(/^NOT_FOUND:/);
  });
});

describe('密钥库：退休与撤销', () => {
  test('退休后仍在验签表（旧包可验）', () => {
    const { key, privateKeyPem } = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    retireKey(key.keyId, { repoRoot });

    expect(verifierConfig().keys[key.keyId]).toBeTruthy();
    expect(verifyWith({ privateKeyPem, keyId: key.keyId }).valid).toBe(true);
  });

  test('🔴 撤销后从验签表消失，旧包立刻验不过', () => {
    const { key, privateKeyPem } = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const live = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    revokeKey(key.keyId, { repoRoot });

    const config = verifierConfig();
    expect(config.keys[key.keyId]).toBeUndefined();
    expect(Object.keys(config.keys)).toEqual([live.key.keyId]);

    const bad = verifyWith({ privateKeyPem, keyId: key.keyId });
    expect(bad.valid).toBe(false);
    expect(bad.reason).toContain('没有配置');
  });

  test('重复撤销报 CONFLICT（不静默成功）', () => {
    const { key } = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    revokeKey(key.keyId, { repoRoot });
    expect(() => revokeKey(key.keyId, { repoRoot })).toThrow(/^CONFLICT:/);
  });

  test('撤销当前 active 后库退化为 no-active，且不会偷偷提拔 retired', () => {
    const first = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const second = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    revokeKey(second.key.keyId, { repoRoot });

    const status = getKeyStatus({ repoRoot });
    expect(status.ready).toBe(false);
    expect(status.reason).toBe('no-active');
    // 旧密钥仍在库里（还要验旧包），但**不能**被自动提拔成 active ——
    // 那会让一把"已轮换掉"的密钥悄悄重新生效，是比停机更坏的结果
    expect(status.total).toBe(2);
    expect(loadStore({ repoRoot }).keys.find(item => item.keyId === first.key.keyId).status).toBe('retired');
    const config = verifierConfig();
    expect(config.activeKeyId).toBeNull();
    // 但旧密钥的公钥还在验签表里：撤销的是新那把，旧包不受影响
    expect(config.keys[first.key.keyId]).toBeTruthy();
  });
});

describe('密钥库：出参', () => {
  test('listKeys 不含私钥字段', () => {
    createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const list = listKeys({ repoRoot });

    expect(list.keys).toHaveLength(1);
    const record = list.keys[0];
    expect(Object.keys(record)).not.toContain('privateKeyPem');
    // 把整个返回对象序列化后搜一遍：任何层级的私钥泄漏都能抓住
    expect(JSON.stringify(list)).not.toContain('PRIVATE KEY');
  });

  test('listKeys 按创建时间倒序（新密钥在最前）', () => {
    const first = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const second = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const list = listKeys({ repoRoot });

    expect(list.keys[0].keyId).toBe(second.key.keyId);
    expect(list.keys[1].keyId).toBe(first.key.keyId);
    expect(list.status.activeKeyId).toBe(second.key.keyId);
  });
});

describe('密钥库：脏数据容错', () => {
  test('activeKeyId 指向不存在的密钥时降级为 no-active，不抛错', () => {
    const { key } = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const file = path.join(repoRoot, 'data', 'app-import', KEYS_FILE);
    const store = JSON.parse(fs.readFileSync(file, 'utf8'));
    store.activeKeyId = 'ghost';
    fs.writeFileSync(file, JSON.stringify(store), 'utf8');

    const status = getKeyStatus({ repoRoot });
    expect(status.ready).toBe(false);
    expect(status.reason).toBe('no-active');
    // 记录了的那把钥匙不能被丢掉（它可能还要验旧包）
    expect(status.total).toBe(1);
    expect(loadStore({ repoRoot }).keys[0].keyId).toBe(key.keyId);
  });

  test('非法 JSON 报 INVALID_PARAM（不吞成「空库」）', () => {
    const dir = path.join(repoRoot, 'data', 'app-import');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, KEYS_FILE), '{ broken', 'utf8');

    expect(() => getKeyStatus({ repoRoot })).toThrow(/^INVALID_PARAM:/);
  });

  test('🔴 不再回落到手工公钥配置（放一份也不认）', () => {
    /*
     * 这条守的是「默认空白」不被偷偷加回来。
     * 曾经有两条回落路径：`data/app-import/public-keys.json` 与
     * `src/config/app-import-public-keys.json`。它们让"后台看得见、却永远轮换不了"
     * 的密钥长期存在。现在两份都不读了 —— 放了文件也必须被忽略。
     */
    const { privateKeyPem } = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const pem = loadStore({ repoRoot }).keys[0].publicKeyPem;
    const dir = path.join(repoRoot, 'data', 'app-import');
    fs.writeFileSync(path.join(dir, 'public-keys.json'), JSON.stringify({ keys: { legacy: pem } }), 'utf8');
    fs.mkdirSync(path.join(repoRoot, 'src', 'config'), { recursive: true });
    fs.writeFileSync(
      path.join(repoRoot, 'src', 'config', 'app-import-public-keys.json'),
      JSON.stringify({ keys: { builtin: pem }, activeKeyId: 'builtin' }),
      'utf8'
    );

    const config = verifierConfig();
    expect(Object.keys(config.keys)).not.toContain('legacy');
    expect(Object.keys(config.keys)).not.toContain('builtin');
    // 真的那把不受影响
    expect(verifyWith({ privateKeyPem, keyId: loadStore({ repoRoot }).keys[0].keyId }).valid).toBe(true);
  });

  test('旧文件里残留的 managed 字段被丢弃，不影响判定', () => {
    const { key } = createKeyPair({ actor: ACTOR, passphrase: PASSPHRASE }, { repoRoot });
    const file = path.join(repoRoot, 'data', 'app-import', KEYS_FILE);
    const store = JSON.parse(fs.readFileSync(file, 'utf8'));
    store.keys[0].managed = false;
    fs.writeFileSync(file, JSON.stringify(store), 'utf8');

    const record = listKeys({ repoRoot }).keys[0];
    expect(record.keyId).toBe(key.keyId);
    expect(record).not.toHaveProperty('managed');
    // 撤销不再因为它是"手工配置"而被拒
    expect(() => revokeKey(key.keyId, { repoRoot })).not.toThrow();
  });
});

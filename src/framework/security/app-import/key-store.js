/**
 * 应用包验签密钥库（生命周期状态的唯一事实来源）
 *
 * ════════════════════════════════════════════════════════════════════
 * 一句话模型
 * ════════════════════════════════════════════════════════════════════
 * 平台生成密钥对，公钥自动生效，**私钥只在这一刻交给操作者一次**，此后服务端再也拿不出来。
 *
 * 这条不是"实现细节"，而是整个模块的输出契约：本文件里没有任何函数返回私钥，
 * `createKeyPair()` 的返回值是唯一例外，且它不落盘、不缓存、不进日志。
 * 所以「私钥只能下载一次」不是靠次数限制实现的 —— 是物理上只有那一瞬间存在。
 *
 * ════════════════════════════════════════════════════════════════════
 * 一个文件，一份真相
 * ════════════════════════════════════════════════════════════════════
 * `data/app-import/keys.json` ← **唯一**事实来源（含状态、创建人、交付记录）
 *
 * 🔴 密钥只从这里来，没有第二条入口：
 *    - 不再读 `src/config/app-import-public-keys.json`（已删除）；
 *    - 不再维护派生的 `public-keys.json`（已删除）。
 *
 *    为什么砍掉「手工配置公钥」这条路：那种密钥平台没有私钥、不知道它何时该退休，
 *    也就**永远无法轮换**（撤销它只会让线上旧包突然失效，而私钥还在外面流传）。
 *    留着它就是留一个「后台看得见、却管不了」的条目，以及两处会漂移的真相。
 *    代价是初始化多一步「超管点一次生成」—— 这一步正是要留下审计和全员通知的那一步。
 *
 * 🔴 写入必须原子（写 `.tmp` → `rename`）。并发生成时，非原子写会让验签读到半个 JSON，
 *    表现为"随机验签失败"，且重启后又好了 —— 最难查的那类故障。
 *
 * ════════════════════════════════════════════════════════════════════
 * 状态机
 * ════════════════════════════════════════════════════════════════════
 *   active   在验签表里   当前生效，新包必须用它签
 *   retired  在验签表里   已轮换，**仍可验旧包**（生成新密钥时旧的自动转入）
 *   revoked  不在验签表   撤销，旧包立刻验不过
 *
 * 🔴 同一时刻有且只有一把 active。轮换时旧的是 retired 不是删除 ——
 *    删了等于让所有已发布的旧包失效，那是事故而不是"清理"。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../../config/paths.js';
import { publicKeyId } from './signature.js';

/** 密钥库目录（运行期数据，可备份、不进 git） */
const KEY_DIR = path.join(DATA_ROOT, 'app-import');

/** 唯一事实来源（同时也是验签公钥的唯一来源） */
const KEYS_FILE = 'keys.json';

/** 库格式版本：将来加字段时按它迁移 */
const STORE_VERSION = 1;

/** 允许的状态值 */
const KEY_STATUSES = Object.freeze(['active', 'retired', 'revoked']);

/** 签名算法（与 signature.js 的 SIGN_ALGORITHM 对齐，这里单独写死避免多一层依赖） */
const KEY_ALGORITHM = 'Ed25519';

/**
 * 私钥 PEM 的口令加密算法
 *
 * 🔴 只能用 CBC 型（PKCS#5 v2.0 的 PBES2 封装），OpenSSL 的 PEM 加密不接受 GCM ——
 *    这是 PEM 这个容器格式的限制，不是这里可选的。`aes-256-cbc` 是 OpenSSL 的默认档。
 */
const PRIVATE_KEY_CIPHER = 'aes-256-cbc';

/**
 * 口令长度下限
 *
 * 12 位是「人能长期记住的口令短语」的下限，不是密码学下限 ——
 * Ed25519 私钥本身是 32 字节随机数，穷举它不现实；口令要防的是另一件事：
 * 私钥文件被拷走后**直接可用**。所以口令得长到不能用字典在离线爆破里试穿。
 */
const PRIVATE_KEY_MIN_PASSPHRASE = 12;

/** 口令长度上限（与 API schema 的 maxLength 同值，避免两处数字漂移） */
const PRIVATE_KEY_MAX_PASSPHRASE = 128;

/**
 * 轮换提醒阈值（天）
 *
 * 🔴 提示而不强制。强制有效期会让「周五半夜密钥过期」变成一次生产事故，
 *    而密钥有没有真的泄露，跟它用了多少天没有因果关系。
 *    180 天提示该排期轮换了，365 天标成陈旧（页面上换一种颜色）。
 */
const KEY_ROTATION_WARN_DAYS = 180;
const KEY_ROTATION_STALE_DAYS = 365;

/**
 * 构造一个领域错误
 *
 * 用 `CODE:中文说明` 的形状（与 `REGISTER_FAILED:`、`INVALID_BUNDLE:` 同约定），
 * 由 API 层的 `fail()` 按 CODE 映射 HTTP 状态。CODE 只用**通用**那几个
 * （NOT_FOUND / FORBIDDEN / CONFLICT / INVALID_PARAM），本文件不该知道
 * 「应用管理」这套业务的状态码表 —— 那是 api 层的事。
 *
 * @param {string} code 通用错误码
 * @param {string} message 中文原因（直接给用户看）
 * @param {object} [meta] 附加信息（keyId 等），会挂到 error 上供调用方判分支
 * @returns {Error}
 */
function keyError(code, message, meta = {}) {
  const err = new Error(`${code}:${message}`);
  Object.assign(err, meta);
  return err;
}

/**
 * 密钥库目录绝对路径
 *
 * @param {string} [repoRoot] 仓库根（测试可注入）
 * @returns {string}
 */
function keyDir(repoRoot) {
  return repoRoot ? path.join(repoRoot, 'data', 'app-import') : KEY_DIR;
}

/**
 * 某个库文件的绝对路径
 *
 * @param {string} name 文件名
 * @param {string} [repoRoot]
 * @returns {string}
 */
function keyFile(name, repoRoot) {
  return path.join(keyDir(repoRoot), name);
}

/**
 * 原子写 JSON：先写 `.tmp` 再 rename
 *
 * 🔴 不用 `writeFileSync` 直接覆盖：它先截断再写，中间有一段时间文件是空的或半个 JSON。
 *    验签链路每次请求都读这个文件，并发时必然撞上。
 *
 * @param {string} file 绝对路径
 * @param {object} data 可序列化对象
 * @returns {void}
 */
function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o644 });
  fs.renameSync(tmp, file);
}

/**
 * 读一个 JSON 文件；不存在返回 null
 *
 * @param {string} file 绝对路径
 * @returns {object|null}
 */
function readJsonIfExists(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw keyError('INVALID_PARAM', `密钥库不是合法 JSON (${path.basename(file)})：${err.message}`);
  }
}

/**
 * 一把密钥的已使用天数
 *
 * 🔴 用 `Math.floor` 而不是四舍五入：`ageDays` 唯一的用途是「够不够 180 天」，
 *    四舍五入会让第 179.5 天就显示成 180 天，提前触发一次不该出现的轮换提醒。
 *
 * 🔴 解析不出来时返回 `null` 而不是 `0`：`0` 会被读成「刚生成」，那是**最不该**
 *    触发提醒的结论，用错方向等于把陈旧密钥粉饰成新的。
 *
 * @param {string|null} iso 创建时间（ISO 字符串）
 * @param {number} [now] 当前时间戳（测试注入）
 * @returns {number|null} 天数；createdAt 缺失或非法时为 null
 */
function ageDaysOf(iso, now = Date.now()) {
  if (!iso) return null;
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return null;
  const days = Math.floor((now - at) / 86400000);
  return days >= 0 ? days : null;
}

/**
 * 天龄档位
 *
 * 判定收在这里而不是前端：阈值只有一个来源，前端只做「档位 → 颜色」的映射。
 * 否则 180 这个数字会前后端各写一遍，改一处必漏一处。
 *
 * @param {number|null} days 天数
 * @returns {'ok'|'warn'|'stale'|null} 未知时给 null（而不是 ok，避免"读不到 = 正常"）
 */
function ageLevelOf(days) {
  if (days === null || days === undefined) return null;
  if (days >= KEY_ROTATION_STALE_DAYS) return 'stale';
  if (days >= KEY_ROTATION_WARN_DAYS) return 'warn';
  return 'ok';
}

/**
 * 校验私钥口令并原样返回
 *
 * 🔴 只拦「全同一个字符」这一种明显弱口令，**不做复杂度强制**。
 *    强制大小写+数字+符号只会把人逼出 `Passw0rd!2026` 这类口令，
 *    而它比一句 4 个词的短语弱得多。长度是这条链上唯一有效且不反人性的约束。
 *
 * @param {string} passphrase 口令
 * @returns {string} 校验通过的口令
 */
function assertPassphrase(passphrase) {
  const value = typeof passphrase === 'string' ? passphrase : '';
  if (value.length < PRIVATE_KEY_MIN_PASSPHRASE) {
    throw keyError('INVALID_PARAM', `私钥口令至少 ${PRIVATE_KEY_MIN_PASSPHRASE} 个字符`, { field: 'passphrase' });
  }
  if (value.length > PRIVATE_KEY_MAX_PASSPHRASE) {
    throw keyError('INVALID_PARAM', `私钥口令最多 ${PRIVATE_KEY_MAX_PASSPHRASE} 个字符`, { field: 'passphrase' });
  }
  if (/^(.)\1+$/u.test(value)) {
    throw keyError('INVALID_PARAM', '私钥口令不能是同一个字符重复', { field: 'passphrase' });
  }
  return value;
}

/**
 * 公钥指纹（人类核对用）
 *
 * 取 SPKI DER 的 SHA-256，Base64 去掉 `=` 填充，按 4 字符分组 ——
 * 与 OpenSSH 的 `SHA256:…` 视觉一致，方便口头核对。
 *
 * @param {string} pem 公钥 PEM
 * @returns {string} 形如 `SHA256:1f3a 9c2e …`
 */
function fingerprintOf(pem) {
  const der = crypto.createPublicKey(pem).export({ type: 'spki', format: 'der' });
  const b64 = crypto.createHash('sha256').update(der).digest('base64').replace(/=+$/, '');
  return `SHA256:${b64.replace(/(.{4})/g, '$1 ').trim()}`;
}

/**
 * 归一化一条密钥记录
 *
 * 目的不是"清洗脏数据"，而是让**历史文件**也能被安全升级：早期版本可能缺
 * `deliveredAt` 之类的字段，缺字段时补默认值而不是让上层到处判空。
 *
 * 也不再认 `managed`：手工配置公钥这条路已经删除，库里每一条都是平台自己生成的。
 * 旧文件里残留的 `managed` 字段会被静默丢弃（它是布尔，丢了不影响任何判断）。
 *
 * @param {object} raw 原始记录
 * @param {string|null} activeKeyId 当前激活 keyId
 * @returns {object|null} 非法记录返回 null（调用方过滤掉）
 */
function normalizeKey(raw, activeKeyId) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const keyId = typeof raw.keyId === 'string' ? raw.keyId.trim() : '';
  const pem = typeof raw.publicKeyPem === 'string' ? raw.publicKeyPem.trim() : '';
  if (!keyId || !pem) return null;

  // 状态与 activeKeyId 冲突时以 activeKeyId 为准：库里的 activeKeyId 是选中的那把，
  // 单条记录的 status 只是它的冗余副本，两份不一致时不能猜"哪个是用户想要的"。
  const declared = KEY_STATUSES.includes(raw.status) ? raw.status : 'retired';
  const status =
    keyId === activeKeyId && declared !== 'revoked' ? 'active' : declared === 'active' ? 'retired' : declared;

  return {
    keyId,
    algorithm: typeof raw.algorithm === 'string' && raw.algorithm ? raw.algorithm : KEY_ALGORITHM,
    publicKeyPem: pem,
    fingerprint: typeof raw.fingerprint === 'string' && raw.fingerprint ? raw.fingerprint : fingerprintOf(pem),
    status,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : null,
    createdBy: raw.createdBy && typeof raw.createdBy === 'object' ? raw.createdBy : null,
    deliveredAt: typeof raw.deliveredAt === 'string' ? raw.deliveredAt : null,
    confirmedAt: typeof raw.confirmedAt === 'string' ? raw.confirmedAt : null,
    retiredAt: typeof raw.retiredAt === 'string' ? raw.retiredAt : null,
    revokedAt: typeof raw.revokedAt === 'string' ? raw.revokedAt : null,
    note: typeof raw.note === 'string' ? raw.note : ''
  };
}

/**
 * 读取密钥库
 *
 * 只有两种情况：
 * 1. `keys.json` 存在 → 用它（正常路径）；
 * 2. 不存在 → **空库**（默认状态，什么都不配，等超管去生成）。
 *
 * 🔴 没有「回落到手工配置的公钥」这一档，也不再尝试别的文件。
 *    空库就是空库：`ready:false` + `reason:'no-key'`，前端据此禁用上传并给「去生成」。
 *
 * @param {object} [options] 选项
 * @param {string} [options.repoRoot] 仓库根（测试注入）
 * @returns {{version:number, activeKeyId:string|null, keys:object[], source:string}}
 */
function loadStore(options = {}) {
  const repoRoot = options.repoRoot;
  const raw = readJsonIfExists(keyFile(KEYS_FILE, repoRoot));
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.keys)) {
    return { version: STORE_VERSION, activeKeyId: null, keys: [], source: 'empty' };
  }
  const activeKeyId = typeof raw.activeKeyId === 'string' && raw.activeKeyId ? raw.activeKeyId : null;
  const keys = raw.keys.map(item => normalizeKey(item, activeKeyId)).filter(Boolean);
  // activeKeyId 指向一把不存在的钥匙（手工改坏 / 被误删）→ 视为没有 active，
  // 让前置检查报 no-active，而不是让验签层拿着 null 去查表
  const hasActive = keys.some(item => item.keyId === activeKeyId && item.status === 'active');
  return {
    version: Number(raw.version) || STORE_VERSION,
    activeKeyId: hasActive ? activeKeyId : null,
    keys: hasActive ? keys : keys.map(item => (item.status === 'active' ? { ...item, status: 'retired' } : item)),
    source: 'data'
  };
}

/**
 * 派生给验签链路的公钥表
 *
 * 🔴 `revoked` 必须排除，这是它与 `retired` 唯一的实质区别。
 *
 * @param {{activeKeyId:string|null, keys:object[]}} store 密钥库
 * @returns {{keys:Record<string,string>, activeKeyId:string|null}}
 */
function toVerifierConfig(store) {
  const keys = {};
  for (const item of store.keys || []) {
    if (item.status === 'revoked') continue;
    keys[item.keyId] = item.publicKeyPem;
  }
  return { keys, activeKeyId: store.activeKeyId || null };
}

/**
 * 验签用的公钥表（`verifyBundle()` 的默认入参）
 *
 * 这是验签链路唯一的取键入口：它不知道密钥生命周期，只拿到「keyId → PEM」，
 * 而这张表每次请求都从 `keys.json` 现算 —— 生成 / 退休 / 撤销立刻生效，
 * 不需要重启，也不存在「派生文件和事实来源不同步」这种状态。
 *
 * @param {object} [options] 选项（透传 repoRoot）
 * @returns {{keys:Record<string,string>, activeKeyId:string|null}} 公钥表
 */
function getVerifierConfig(options = {}) {
  return toVerifierConfig(loadStore(options));
}

/**
 * 保存密钥库
 *
 * @param {{activeKeyId:string|null, keys:object[]}} store 密钥库
 * @param {object} [options] 选项
 * @param {string} [options.repoRoot] 仓库根（测试注入）
 * @returns {{activeKeyId:string|null, keys:object[], source:string}} 归一化后的库
 */
function saveStore(store, options = {}) {
  const repoRoot = options.repoRoot;
  const payload = {
    version: STORE_VERSION,
    activeKeyId: store.activeKeyId || null,
    keys: (store.keys || []).map(item => normalizeKey(item, store.activeKeyId || null)).filter(Boolean)
  };
  writeJsonAtomic(keyFile(KEYS_FILE, repoRoot), payload);
  return { ...payload, source: 'data' };
}

/**
 * 生成一对 Ed25519 密钥并把**加密后的**私钥返回给调用方一次
 *
 * 🔴 返回值里的 `privateKeyPem` 是本模块**唯一**会产出私钥的地方。
 *    调用方拿到后必须立刻放进响应体，不得缓存、不得写日志、不得再存一份到别处。
 *
 * 🔴 私钥一律用操作者提供的口令加密后再返回（`-----BEGIN ENCRYPTED PRIVATE KEY-----`）。
 *    没有「不加密」这个分支，也不提供开关 —— 让调用方自己决定加不加密，
 *    等于给依赖方留一个「图省事就不加密」的默认值，而这个默认值一旦被选中
 *    就是「一个文件 = 任意代码执行权」。
 *
 * @param {object} params 参数
 * @param {{userId:number|null, username:string, email:string}} params.actor 操作者
 * @param {string} [params.note] 备注（写进密钥记录）
 * @param {string} params.passphrase 加密私钥的口令（12-128 字符；服务端不保存）
 * @param {object} [options] 透传 { repoRoot }
 * @returns {{key:object, privateKeyPem:string, store:object, retiredKeyId:string|null}}
 */
function createKeyPair({ actor, note = '', passphrase } = {}, options = {}) {
  const store = loadStore(options);
  const secret = assertPassphrase(passphrase);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: {
      type: 'pkcs8',
      format: 'pem',
      cipher: PRIVATE_KEY_CIPHER,
      passphrase: secret
    }
  });

  const keyId = publicKeyId(publicKey);
  const now = new Date().toISOString();
  const previousActiveId = store.activeKeyId || null;

  // 旧 active 转 retired：保留在验签表里，已发布的旧包继续可用
  const keys = (store.keys || []).map(item =>
    item.keyId === previousActiveId && item.status === 'active' ? { ...item, status: 'retired', retiredAt: now } : item
  );

  const key = normalizeKey(
    {
      keyId,
      algorithm: KEY_ALGORITHM,
      publicKeyPem: publicKey.trim(),
      fingerprint: fingerprintOf(publicKey),
      status: 'active',
      createdAt: now,
      createdBy: actor || null,
      deliveredAt: now,
      confirmedAt: null,
      note
    },
    keyId
  );

  const saved = saveStore({ activeKeyId: keyId, keys: [...keys, key] }, options);
  return { key, privateKeyPem: privateKey.trim(), store: saved, retiredKeyId: previousActiveId };
}

/**
 * 在库里按 keyId 找一条记录
 *
 * @param {object[]} keys 密钥列表
 * @param {string} keyId
 * @returns {object|null}
 */
function findKey(keys, keyId) {
  return (keys || []).find(item => item.keyId === String(keyId || '')) || null;
}

/**
 * 标记「操作者已确认保存私钥」
 *
 * 只写 `confirmedAt`，**不返回、也不可能返回私钥**。
 * 语义要说清楚：这是操作者的**声明**，不是服务端验证过的事情。
 *
 * @param {string} keyId 密钥标识
 * @param {object} [options]
 * @returns {object} 更新后的密钥记录
 */
function confirmDelivery(keyId, options = {}) {
  const store = loadStore(options);
  const target = findKey(store.keys, keyId);
  if (!target) throw keyError('NOT_FOUND', '密钥不存在', { keyId });
  if (target.confirmedAt) return target;

  const updated = { ...target, confirmedAt: new Date().toISOString() };
  saveStore({ ...store, keys: store.keys.map(item => (item.keyId === updated.keyId ? updated : item)) }, options);
  return updated;
}

/**
 * 退休一把密钥（仍可验旧包）
 *
 * 若退休的是当前 active，库会进入「没有 active」状态 ——
 * 这是合法状态（前置检查报 `no-active`），不是错误：撤销当前密钥之后就该导不进新包。
 *
 * @param {string} keyId 密钥标识
 * @param {object} [options]
 * @returns {object} 更新后的密钥记录
 */
function retireKey(keyId, options = {}) {
  const store = loadStore(options);
  const target = findKey(store.keys, keyId);
  if (!target) throw keyError('NOT_FOUND', '密钥不存在', { keyId });
  if (target.status === 'revoked') throw keyError('CONFLICT', '密钥已撤销，无需重复操作', { keyId });
  if (target.status === 'retired') return target;

  const now = new Date().toISOString();
  const updated = { ...target, status: 'retired', retiredAt: now };
  const nextActive = store.activeKeyId === target.keyId ? null : store.activeKeyId;
  saveStore(
    { activeKeyId: nextActive, keys: store.keys.map(item => (item.keyId === target.keyId ? updated : item)) },
    options
  );
  return updated;
}

/**
 * 撤销一把密钥（旧包立刻验不过）
 *
 * @param {string} keyId 密钥标识
 * @param {object} [options]
 * @returns {object} 更新后的密钥记录
 */
function revokeKey(keyId, options = {}) {
  const store = loadStore(options);
  const target = findKey(store.keys, keyId);
  if (!target) throw keyError('NOT_FOUND', '密钥不存在', { keyId });
  /*
   * 🔴 重复撤销**报错**而不是静默返回，与 `retireKey` 保持一致。
   *    原因不是洁癖：撤销会在服务层触发「审计 + 给全部超管发安全邮件」。
   *    若这里静默成功，用户双击一次就会让所有超管收到两封「私钥疑似泄露」的告警 —
   *    这类告警的代价是让人开始忽略告警。报 409 让重复操作停在入口。
   */
  if (target.status === 'revoked') throw keyError('CONFLICT', '密钥已撤销，无需重复操作', { keyId });

  const now = new Date().toISOString();
  const updated = { ...target, status: 'revoked', revokedAt: now };
  const nextActive = store.activeKeyId === target.keyId ? null : store.activeKeyId;
  saveStore(
    { activeKeyId: nextActive, keys: store.keys.map(item => (item.keyId === target.keyId ? updated : item)) },
    options
  );
  return updated;
}

/**
 * 导入前置检查
 *
 * 这是「超管点导入应用时先检查有没有配好公钥私钥」的唯一判据来源。
 * 前端不做二次推断：`ready` 与 `reason` 都由这里算好下发。
 *
 * @param {object} [options]
 * @returns {object} 状态对象
 */
function getKeyStatus(options = {}) {
  const store = loadStore(options);
  const active = findKey(store.keys, store.activeKeyId);

  const base = {
    ready: false,
    reason: null,
    activeKeyId: null,
    fingerprint: null,
    createdAt: null,
    ageDays: null,
    privateKeyConfirmed: false,
    total: store.keys.length,
    warnings: []
  };

  if (store.keys.length === 0) return { ...base, reason: 'no-key' };
  if (!active) return { ...base, reason: 'no-active' };

  const ageDays = ageDaysOf(active.createdAt);
  const ageLevel = ageLevelOf(ageDays);

  const warnings = [];
  /*
   * 未确认 = 私钥可能没保存好。注意**不降低 ready**：
   * 服务端验签不受影响，受影响的是"新包还能不能签出来"，
   * 而这件事只有操作者自己知道。所以给警告，不给拦截 ——
   * 拦下来会让"私钥还在别人机器上、只是忘了点确认"的正常情况导不进包。
   */
  if (!active.confirmedAt) warnings.push('private-key-unconfirmed');

  /*
   * 天龄提醒同样只提示不拦截，理由同上：验签与密钥用了多久无关。
   * 这两条排在被确认之后 —— 天龄是"该排期了"，未确认是"可能已经签不出包"。
   */
  if (ageLevel === 'stale') warnings.push('key-age-stale');
  else if (ageLevel === 'warn') warnings.push('key-age-warn');

  return {
    ...base,
    ready: true,
    reason: null,
    activeKeyId: active.keyId,
    fingerprint: active.fingerprint,
    createdAt: active.createdAt,
    ageDays,
    privateKeyConfirmed: Boolean(active.confirmedAt),
    total: store.keys.length,
    warnings
  };
}

/**
 * 给管理页用的完整列表
 *
 * 🔴 绝不返回私钥：这里逐个字段挑出来，而不是把内部记录直接透出去 ——
 *    将来给记录加字段时，不会因为"顺手 spread"把私钥漏到接口上。
 *
 * `ageDays` / `ageLevel` 由这里算好下发：阈值只有 `KEY_ROTATION_*` 一个来源，
 * 前端不允许自己解析 `createdAt` 算天数（那会让「180 天」在两处各写一遍）。
 *
 * @param {object} [options]
 * @returns {{activeKeyId:string|null, keys:object[], status:object}}
 */
function listKeys(options = {}) {
  const store = loadStore(options);
  const now = Date.now();
  const keys = [...store.keys]
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .map(item => {
      const ageDays = ageDaysOf(item.createdAt, now);
      return {
        keyId: item.keyId,
        algorithm: item.algorithm,
        publicKeyPem: item.publicKeyPem,
        fingerprint: item.fingerprint,
        status: item.status,
        createdAt: item.createdAt,
        createdBy: item.createdBy,
        deliveredAt: item.deliveredAt,
        confirmedAt: item.confirmedAt,
        retiredAt: item.retiredAt,
        revokedAt: item.revokedAt,
        note: item.note,
        ageDays,
        ageLevel: ageLevelOf(ageDays)
      };
    });
  return { activeKeyId: store.activeKeyId, keys, status: getKeyStatus(options) };
}

export {
  KEY_DIR,
  KEYS_FILE,
  STORE_VERSION,
  KEY_STATUSES,
  KEY_ALGORITHM,
  PRIVATE_KEY_CIPHER,
  PRIVATE_KEY_MIN_PASSPHRASE,
  PRIVATE_KEY_MAX_PASSPHRASE,
  KEY_ROTATION_WARN_DAYS,
  KEY_ROTATION_STALE_DAYS,
  keyError,
  keyDir,
  keyFile,
  ageDaysOf,
  ageLevelOf,
  assertPassphrase,
  fingerprintOf,
  normalizeKey,
  loadStore,
  saveStore,
  toVerifierConfig,
  getVerifierConfig,
  createKeyPair,
  findKey,
  confirmDelivery,
  retireKey,
  revokeKey,
  getKeyStatus,
  listKeys
};

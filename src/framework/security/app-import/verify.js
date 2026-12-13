/**
 * 应用包校验（纯函数，无落盘副作用）
 *
 * 关卡顺序：ZIP 结构 → manifest 合法性 → 目录/文件归属一致性 → 摘要比对 → Ed25519 验签。
 * 任一关卡失败都进 errors，调用方据此拒绝；warnings 只提示、不阻断。
 *
 * 返回值里的 `entries` 含 Buffer，**只允许服务端内部使用**，响应前必须剥掉。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { readBundleEntries, computeBundleHash, DEFAULT_ZIP_LIMITS, normalizeExtraFiles } from './zip.js';
import { verifyBundleSignature } from './signature.js';
import { getVerifierConfig } from './key-store.js';
import { parseAppVersion, compareAppVersions } from '../../config/app-manifest.js';

const APP_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const SYSTEM_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * 平台保留系统名（大小写不敏感）
 *
 * 导入包一律不得占用：`buildGroups` 把 `api/<System>/` 直接解到 `src/api/<System>`，
 * 而 Windows 文件系统大小写不敏感 —— 包声明 `apiSystems:["Auth"]` 就能把平台真实的
 * `src/api/auth` 整个换掉。这不是文件白名单能挡的，必须在校验阶段按名字拒绝。
 */
const RESERVED_SYSTEMS = Object.freeze([
  'admin',
  'auth',
  'files',
  'firewall',
  'notice',
  'oauth21',
  'system',
  'user',
  'verify'
]);

/**
 * 归一化公钥入参：接受完整配置对象或 keyId → PEM 映射
 *
 * 🔴 没有入参时从**密钥库**现算（`getVerifierConfig()`），不读任何配置文件：
 *    公钥只有一个来源（`data/app-import/keys.json`），生成/退休/撤销立刻生效。
 *    手工配置公钥那条路已经删除 —— 那种密钥平台无法轮换，留着只会让人以为能管。
 *
 * @param {object|undefined} publicKeys 入参
 * @param {string} [repoRoot] 仓库根
 * @returns {{keys: Record<string,string>, activeKeyId: string|null, source: string}} 配置
 */
function resolvePublicKeys(publicKeys, repoRoot) {
  if (!publicKeys) return { ...getVerifierConfig({ repoRoot }), source: 'keystore' };
  if (typeof publicKeys.keys === 'object' && publicKeys.keys !== null) {
    return {
      keys: publicKeys.keys,
      activeKeyId: publicKeys.activeKeyId ?? null,
      source: publicKeys.source || 'injected'
    };
  }
  return { keys: publicKeys, activeKeyId: null, source: 'injected' };
}

/**
 * 校验 manifest 内容
 *
 * @param {*} raw 解析出来的 JSON
 * @returns {{ok:boolean, errors:string[], warnings:string[], manifest:object|null}} 校验结果
 */
function checkManifest(raw) {
  const errors = [];
  const warnings = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['INVALID_BUNDLE:manifest.json 必须是对象'], warnings, manifest: null };
  }
  if (!APP_ID_RE.test(String(raw.appId || ''))) {
    errors.push('INVALID_BUNDLE:manifest.appId 不合法');
  }
  const version = parseAppVersion(raw.version);
  if (!version.valid) errors.push('INVALID_BUNDLE:manifest.version 必须是正整数或语义化版本串');
  /* 导入包必须是非内置应用：否则一个签名包就能覆盖平台内置代码 */
  if (raw.builtin !== false) errors.push('INVALID_BUNDLE:manifest.builtin 必须为 false');
  if (!Array.isArray(raw.dependsOn)) errors.push('INVALID_BUNDLE:manifest.dependsOn 必须是数组');
  if (!Array.isArray(raw.apiSystems)) errors.push('INVALID_BUNDLE:manifest.apiSystems 必须是数组');
  const appId = String(raw.appId || '');
  const dependsOn = Array.isArray(raw.dependsOn) ? raw.dependsOn.map(String) : [];
  if (dependsOn.some(id => !APP_ID_RE.test(id))) errors.push('INVALID_BUNDLE:dependsOn 含非法应用标识');
  if (dependsOn.includes(appId) && appId) errors.push('INVALID_BUNDLE:应用不能依赖自身');
  const apiSystems = Array.isArray(raw.apiSystems) ? raw.apiSystems.map(String) : [];
  if (apiSystems.some(name => !SYSTEM_RE.test(name))) errors.push('INVALID_BUNDLE:apiSystems 含非法系统标识');
  /* 平台保留系统名：`Auth` 在 Windows 上等同 `auth`，不挡就能替换平台登录接口 */
  const reserved = apiSystems.filter(name => RESERVED_SYSTEMS.includes(String(name).toLowerCase()));
  if (reserved.length > 0) {
    errors.push(`INVALID_BUNDLE:apiSystems 含平台保留系统名: ${reserved.join(', ')}`);
  }
  if (apiSystems.length === 0) warnings.push('该包没有声明任何 apiSystems');
  if (typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 64) {
    errors.push('INVALID_BUNDLE:manifest.name 必须是 1~64 字符的字符串');
  }
  /*
   * web 段（可选）：声明包内前端产物的挂载方式，安装后写入 src/app/<id>/manifest.json
   * 供发现层与运维查看。真正的运行时挂载开关在 config.js 的 web（启动钩子读注册表）；
   * 这里只做格式校验并透传，让 manifest 自描述"这个应用带前端、挂在哪"。
   */
  let web = null;
  if (raw.web !== undefined && raw.web !== null) {
    if (typeof raw.web !== 'object' || Array.isArray(raw.web)) {
      errors.push('INVALID_BUNDLE:manifest.web 必须是对象');
    } else {
      const prefix = String(raw.web.prefix || '').trim();
      if (prefix && !prefix.startsWith('/')) errors.push('INVALID_BUNDLE:manifest.web.prefix 必须以 / 开头');
      web = {
        enabled: raw.web.enabled === true,
        prefix: prefix || `/${appId}`,
        spa: raw.web.spa !== false,
        injectBase: raw.web.injectBase !== false
      };
    }
  }
  /*
   * extraFiles（可选）：app 自描述的额外文件白名单规则（如积木的 prompt.md / display.html）。
   * 框架不认识任何具体 app，规则由被签名的 manifest 自带，防止框架层反向依赖某个 app。
   * 这里只做合法性归一化：非法规则被丢弃并告警，不会扩大安全面；归一化结果随
   * manifest 透传给落盘/自检，确保"校验时用的规则"与"打包时用的规则"是同一份。
   */
  let extraFiles = [];
  if (raw.extraFiles !== undefined && raw.extraFiles !== null) {
    if (!Array.isArray(raw.extraFiles)) {
      errors.push('INVALID_BUNDLE:manifest.extraFiles 必须是数组');
    } else {
      const normalized = normalizeExtraFiles(raw.extraFiles);
      if (normalized.length !== raw.extraFiles.length) {
        warnings.push('manifest.extraFiles 含非法规则，已忽略被丢弃的项');
      }
      extraFiles = normalized;
    }
  }
  const manifest = {
    appId,
    name: typeof raw.name === 'string' ? raw.name.trim() : appId,
    builtin: false,
    version: version.value,
    dependsOn,
    apiSystems,
    ...(web ? { web } : {}),
    ...(extraFiles.length ? { extraFiles } : {})
  };
  return { ok: errors.length === 0, errors, warnings, manifest };
}

/**
 * 解析根文件（manifest.json / sig.json）
 *
 * @param {Array} entries 读取到的条目
 * @param {string} name 文件名
 * @param {string[]} errors 错误收集器
 * @returns {object|null} 解析结果
 */
function parseRootFile(entries, name, errors) {
  const found = entries.filter(entry => entry.kind === 'root' && entry.name === name);
  if (found.length === 0) {
    errors.push(`INVALID_BUNDLE:缺少 ${name}`);
    return null;
  }
  if (found.length > 1) {
    errors.push(`INVALID_BUNDLE:${name} 重复`);
    return null;
  }
  try {
    return JSON.parse(found[0].buffer.toString('utf8'));
  } catch {
    errors.push(`INVALID_BUNDLE:${name} 不是合法 JSON`);
    return null;
  }
}

/**
 * 校验包内文件归属与 manifest 声明一致
 *
 * @param {object} manifest manifest
 * @param {Array} entries ZIP 条目
 * @returns {{errors:string[], warnings:string[], files:object}} 结果
 */
function checkFiles(manifest, entries) {
  const errors = [];
  const warnings = [];
  const files = { app: [], api: [], models: [], migrations: [], web: [] };
  const systems = new Set(manifest.apiSystems);
  const appId = String(manifest.appId);
  for (const entry of entries) {
    if (entry.kind === 'root') continue;
    const segments = entry.path.split('/');
    const grouped =
      entry.kind === 'app' || entry.kind === 'models' || entry.kind === 'migrations' || entry.kind === 'web';
    if (grouped && segments[0] !== appId) {
      errors.push(`INVALID_BUNDLE:${entry.kind} 目录 ${segments[0]} 与 appId ${appId} 不一致`);
      continue;
    }
    if (entry.kind === 'api' && !systems.has(segments[0])) {
      errors.push(`INVALID_BUNDLE:api 系统 ${segments[0]} 未在 manifest.apiSystems 中声明`);
      continue;
    }
    /* app/models/migrations/web 的相对路径剥掉 appId；api 保留 system/ 前缀以便分组 */
    const relative = entry.kind === 'api' ? entry.path : segments.slice(1).join('/');
    files[entry.kind].push(relative);
  }
  /*
   * 包内 api/<System>/system.json 是"自述"：loader（registry/08-api.js）直接信任它的
   * name / prefix / app_id。不校验就等于让包自己决定**会话归属**和**命名空间**：
   * 写 app_id:'admin' 会让 SESSION_APP_MISMATCH 校验对它失效；写 prefix:'/api/admin'
   * 则把路由挂进 admin 命名空间（只有 method+url 完全相同时才会被路由去重拦住，
   * url 不同就静默共存，且用它自己那份更松的 guard 配置）。
   * 因此这里把自述钉死在包自己的身份上：app_id 必须等于包 appId，
   * prefix 的命名空间段必须等于目录名 <System>。
   */
  for (const entry of entries) {
    if (entry.kind !== 'api' || !entry.path.endsWith('/system.json')) continue;
    const system = entry.path.split('/')[0];
    let parsed;
    try {
      parsed = JSON.parse(entry.buffer.toString('utf8'));
    } catch {
      errors.push(`INVALID_BUNDLE:api/${system}/system.json 不是合法 JSON`);
      continue;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      errors.push(`INVALID_BUNDLE:api/${system}/system.json 必须是对象`);
      continue;
    }
    if (parsed.app_id !== undefined && String(parsed.app_id) !== appId) {
      errors.push(
        `INVALID_BUNDLE:api/${system}/system.json 的 app_id (${parsed.app_id}) 与包的应用标识 ${appId} 不一致`
      );
    }
    const prefix = typeof parsed.prefix === 'string' ? parsed.prefix.trim() : '';
    if (prefix) {
      const namespace = prefix.split('/')[2] || '';
      if (!prefix.startsWith('/api/')) {
        errors.push(`INVALID_BUNDLE:api/${system}/system.json 的 prefix (${prefix}) 必须以 /api/ 开头`);
      } else {
        /*
         * 命名空间段必须**以目录名开头**，而不是逐字相等。
         *
         * 为什么要留余量：应用可能需要版本化前缀（`/api/crm-v2`）或二级命名
         * （`/api/crm.admin`），逐字相等会把这类合法写法一并拒掉。
         *
         * 为什么留余量仍然安全：这一条要挡的是「目录名 crm、prefix 却写 /api/admin」
         * 这种把路由挂进别人命名空间的写法。只要要求「以 crm 开头且紧跟分隔符」，
         * `admin` 就永远过不了（`admin` 不以 `crm` 开头），而 `crm-v2` 能过。
         * 空命名空间（`/api/`、`/api`）落进 `!ownNamespace` 一并拒绝。
         */
        const lowerNs = namespace.toLowerCase();
        const lowerSystem = String(system).toLowerCase();
        const ownNamespace =
          lowerNs === lowerSystem ||
          lowerNs.startsWith(`${lowerSystem}-`) ||
          lowerNs.startsWith(`${lowerSystem}.`) ||
          lowerNs.startsWith(`${lowerSystem}_`);
        if (!ownNamespace) {
          errors.push(`INVALID_BUNDLE:api/${system}/system.json 的 prefix (${prefix}) 不属于该系统`);
        }
      }
    }
  }
  if (!files.app.some(file => file === 'config.js')) warnings.push('包内没有 app/<appId>/config.js');
  if (!files.migrations.length) warnings.push('包内没有 migrations/<appId>/ 迁移文件');
  return { errors, warnings, files };
}

/**
 * 校验一个 ZIP 包（不落盘、不写 DB）
 *
 * @param {Buffer} buffer ZIP 字节
 * @param {object} [options={}] 选项
 * @param {object} [options.publicKeys] keyId → PEM 或完整配置对象
 * @param {object} [options.limits] 资源上限注入
 * @param {string} [options.repoRoot] 仓库根（测试注入）
 * @returns {Promise<object>} 结构化校验报告
 */
async function verifyBundle(buffer, options = {}) {
  const errors = [];
  const warnings = [];
  const emptyFiles = { app: [], api: [], models: [], migrations: [], web: [] };
  const report = {
    ok: false,
    errors,
    warnings,
    manifest: null,
    files: emptyFiles,
    signature: { valid: false, keyId: null, reason: '未完成验签' },
    sha256: '',
    entries: []
  };
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    errors.push('INVALID_BUNDLE:没有收到有效的 ZIP 内容');
    return report;
  }
  /* 摘要只覆盖包内容、排除 sig.json 自身；ZIP 二进制布局不参与签名 */
  let read;
  try {
    read = await readBundleEntries(buffer, { limits: options.limits });
  } catch (err) {
    errors.push(String(err.message || 'INVALID_BUNDLE:ZIP 读取失败'));
    return report;
  }
  errors.push(...read.errors);
  report.entries = read.entries;
  report.sha256 = computeBundleHash(read.entries);

  const manifestRaw = parseRootFile(read.entries, 'manifest.json', errors);
  const sig = parseRootFile(read.entries, 'sig.json', errors);
  const checked = manifestRaw ? checkManifest(manifestRaw) : { ok: false, errors: [], warnings: [], manifest: null };
  errors.push(...checked.errors);
  warnings.push(...checked.warnings);
  if (!checked.ok || !checked.manifest) return report;
  report.manifest = checked.manifest;

  const fileCheck = checkFiles(checked.manifest, read.entries);
  errors.push(...fileCheck.errors);
  warnings.push(...fileCheck.warnings);
  report.files = fileCheck.files;

  const keyConfig = resolvePublicKeys(options.publicKeys, options.repoRoot);
  if (Object.keys(keyConfig.keys).length === 0) {
    /* 提示要指向动作：默认状态就是「一把密钥都没有」，用户需要知道去哪儿补 */
    errors.push('NO_PUBLIC_KEY:平台还没有可用的验签密钥，请先在「应用签名密钥」里生成');
    report.signature = { valid: false, keyId: null, reason: '没有可用公钥' };
  } else {
    report.signature = verifyBundleSignature(sig, {
      sha256: report.sha256,
      publicKeys: keyConfig.keys,
      manifest: checked.manifest
    });
    if (!report.signature.valid) {
      const code = String(report.signature.reason).includes('公钥') ? 'NO_PUBLIC_KEY' : 'SIGNATURE_INVALID';
      errors.push(`${code}:${report.signature.reason}`);
    }
  }
  report.ok = errors.length === 0;
  return report;
}

/**
 * 生成可安全返回给前端的报告（剥掉 Buffer 与内部状态）
 *
 * @param {object} report verifyBundle 的返回值
 * @returns {object} 序列化安全的报告
 */
function publicReport(report) {
  return {
    ok: report.ok,
    errors: [...report.errors],
    warnings: [...report.warnings],
    manifest: report.manifest,
    files: Object.fromEntries(Object.entries(report.files).map(([key, value]) => [key, [...value]])),
    signature: { ...report.signature },
    sha256: report.sha256
  };
}

/**
 * 按报告首个错误推导领域错误码
 *
 * @param {object} report 校验报告
 * @returns {{code:string, statusCode:number}} 错误码与 HTTP 状态
 */
function reportError(report) {
  const first = String(report.errors?.[0] || 'INVALID_BUNDLE:校验失败');
  const code = first.split(':')[0];
  const map = { SIGNATURE_INVALID: 403, NO_PUBLIC_KEY: 503, INVALID_BUNDLE: 400 };
  return { code: map[code] ? code : 'INVALID_BUNDLE', statusCode: map[code] || 400 };
}

export {
  APP_ID_RE,
  SYSTEM_RE,
  RESERVED_SYSTEMS,
  DEFAULT_ZIP_LIMITS,
  resolvePublicKeys,
  checkManifest,
  checkFiles,
  verifyBundle,
  publicReport,
  reportError,
  compareAppVersions
};

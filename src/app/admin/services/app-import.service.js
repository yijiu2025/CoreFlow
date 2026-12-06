/**
 * 压缩包导入应用编排（校验 → 落盘 → 迁移 → 状态 → 审计，失败全链回滚）
 *
 * 四类源码目录由本服务直接写进 `src/`：
 *   src/app/<appId>/   src/api/<system>/   src/models/<appId>/   migrations/<appId>/
 * loader 只在启动时扫描目录，因此导入后一律标记 pendingRestart，绝不热加载代码。
 *
 * 升级按 manifest.version 判定（必须严格大于当前版本）；覆盖前把旧目录移到临时备份，
 * 任一步失败都先 down 迁移、再恢复备份，保证"要么全成、要么原样"。
 * 卸载导入应用时删三类源码目录，**保留** migrations 与 SequelizeStorage 记录。
 *
 * 测试注入：options.roots / options.stateProvider / options.publicKeys / options.sequelize /
 * options.storage / options.umzugFactory，全部落盘都走注入根，不碰真实 src/。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO_ROOT, WEBAPPS_ROOT } from '../../../framework/config/paths.js';
import { getAppState, updateAppState, requestRestart } from '../../../framework/config/app-lifecycle.js';
import {
  readAppManifest,
  listAppManifests,
  clearManifestCache,
  compareAppVersions
} from '../../../framework/config/app-manifest.js';
import { listAppConfigs } from '../../../framework/config/app-registry.js';
import { verifyBundle, publicReport, reportError } from '../../../framework/security/app-import/verify.js';
import { runAppMigrations } from '../../../framework/persistence/db/run-app-migrations.js';
import { logAuditEvent } from '../../../framework/security/auth/index.js';

const APP_EVENTS = {
  IMPORTED: 'APP_IMPORTED',
  UPGRADED: 'APP_UPGRADED',
  UNINSTALLED: 'APP_IMPORT_UNINSTALLED',
  FAILED: 'APP_IMPORT_FAILED'
};

const DEFAULT_STATE_PROVIDER = Object.freeze({ getAppState, updateAppState, requestRestart });

/** 前端按此枚举映射文案；不直出后端 message */
const IMPORT_REASONS = Object.freeze([
  'SIGNATURE_INVALID',
  'VERSION_NOT_NEWER',
  'DEPENDENCY_MISSING',
  'INVALID_BUNDLE',
  'BUNDLE_TOO_LARGE',
  'APP_ID_CONFLICT',
  'IMPORT_FAILED',
  'VERSION_CONFLICT',
  'FORBIDDEN'
]);

/**
 * 把领域错误码翻译成稳定的机器可读分类
 *
 * @param {string} code 错误码
 * @param {string} [message=''] 错误说明（用于区分结构错误与体积超限）
 * @returns {string} IMPORT_REASONS 之一
 */
function reasonOf(code, message = '') {
  const text = String(message);
  if (code === 'NO_PUBLIC_KEY' || code === 'SIGNATURE_INVALID') return 'SIGNATURE_INVALID';
  if (code === 'VERSION_NOT_NEWER') return 'VERSION_NOT_NEWER';
  if (code === 'DEPENDENCY_MISSING') return 'DEPENDENCY_MISSING';
  /* 卸载通道的依赖占用：复用 DEPENDENCY_MISSING 文案，前端不用扩枚举 */
  if (code === 'DEPENDENCY_IN_USE') return 'DEPENDENCY_MISSING';
  if (code === 'ALREADY_INSTALLED' || code === 'BUILTIN_PROTECTED') return 'APP_ID_CONFLICT';
  if (code === 'INVALID_BUNDLE' && /上限|体积|文件数/.test(text)) return 'BUNDLE_TOO_LARGE';
  if (code === 'INVALID_BUNDLE') return 'INVALID_BUNDLE';
  if (code === 'MIGRATION_FAILED' || code === 'IMPORT_FAILED') return 'IMPORT_FAILED';
  if (code === 'INVALID_PARAM' && /确认的应用标识/.test(text)) return 'APP_ID_CONFLICT';
  return IMPORT_REASONS.includes(code) ? code : 'IMPORT_FAILED';
}

/**
 * 领域错误（带稳定错误码与 reason，交给 respond.js 的 STATUS_MAP 翻译）
 *
 * @param {string} code 错误码
 * @param {string} message 说明
 * @param {number} [statusCode=400] HTTP 状态
 * @param {object} [details] 附加信息
 * @returns {Error} 异常
 */
function domainError(code, message, statusCode = 400, details = null) {
  const err = new Error(`${code}:${message}`);
  err.code = code;
  err.statusCode = statusCode;
  err.details = { reason: details?.reason || reasonOf(code, message), ...(details || {}) };
  return err;
}

/** 四个可播报的执行子步骤 */
const IMPORT_STEPS = Object.freeze(['verify', 'write', 'migrate', 'finish']);

/**
 * reason 下的机器可读子码：前端按它分流"包被拒 / 内置应用 / 手打确认出错"三类文案
 */
const IMPORT_DETAILS = Object.freeze({
  BUILTIN: 'DETAIL_BUILTIN',
  CONFIRM_MISMATCH: 'DETAIL_CONFIRM_MISMATCH',
  ALREADY_INSTALLED: 'DETAIL_ALREADY_INSTALLED'
});

/**
 * 初始化步骤状态（pending）
 *
 * @returns {object} 步骤状态表
 */
function newSteps() {
  return Object.fromEntries(IMPORT_STEPS.map(name => [name, { status: 'pending' }]));
}

/**
 * 解析目录根（全部绝对路径）
 *
 * @param {object} [options={}] 注入选项
 * @returns {object} roots
 */
function resolveRoots(options = {}) {
  const injected = options.roots || {};
  const repoRoot = options.repoRoot || injected.repoRoot || REPO_ROOT;
  const srcRoot = options.srcRoot || injected.srcRoot || path.join(repoRoot, 'src');
  return {
    repoRoot,
    srcRoot,
    appsRoot: options.appsRoot || injected.appsRoot || path.join(srcRoot, 'app'),
    apiRoot: options.apiRoot || injected.apiRoot || path.join(srcRoot, 'api'),
    modelsRoot: options.modelsRoot || injected.modelsRoot || path.join(srcRoot, 'models'),
    migrationsRoot: options.migrationsRoot || injected.migrationsRoot || path.join(repoRoot, 'migrations'),
    /* 前端产物根（web/ 解包目标）：默认取权威 WEBAPPS_ROOT，测试可注入 */
    webappsRoot: options.webappsRoot || injected.webappsRoot || WEBAPPS_ROOT
  };
}

/**
 * 审计写入（失败不影响业务结果，与既有生命周期服务同口径）
 *
 * @param {object} request Fastify 请求
 * @param {string} type 事件码
 * @param {object} payload 事件详情
 * @returns {Promise<void>}
 */
async function auditApp(request, type, payload = {}) {
  try {
    await logAuditEvent({
      type,
      userId: Number(request?.state?.user?.userId) || null,
      ip: request?.ip || null,
      userAgent: request?.headers?.['user-agent'] || '',
      appId: payload.appId || 'admin',
      details: { ...payload.details }
    });
  } catch (err) {
    process.emitWarning(`[AppImportAudit] 写入失败 type=${type}: ${err?.message}`);
  }
}

/**
 * 升级决策与依赖检查（只读，无副作用）
 *
 * @param {object} manifest 校验后的 manifest
 * @param {object} roots 目录根
 * @param {object} stateProvider 状态层适配器
 * @returns {object} 决策结果
 */
function decideImport(manifest, roots, stateProvider) {
  const appId = String(manifest.appId);
  const diskManifest = readAppManifest(appId, roots.appsRoot);
  const state = stateProvider.getAppState(appId);
  if (diskManifest?.builtin === true || state.builtin === true) {
    throw domainError('BUILTIN_PROTECTED', '导入包不能覆盖平台内置应用', 403, {
      detail: IMPORT_DETAILS.BUILTIN
    });
  }
  const currentVersion = state.appVersion ?? diskManifest?.version ?? 0;
  if (compareAppVersions(manifest.version, currentVersion) <= 0) {
    throw domainError('VERSION_NOT_NEWER', `导入版本 ${manifest.version} 不高于当前版本 ${currentVersion}`, 409, {
      currentVersion,
      targetVersion: manifest.version,
      ...(diskManifest || state.appVersion != null ? { detail: IMPORT_DETAILS.ALREADY_INSTALLED } : {})
    });
  }
  const missingDependencies = [];
  for (const dep of manifest.dependsOn || []) {
    const depManifest = readAppManifest(dep, roots.appsRoot);
    const depState = stateProvider.getAppState(dep);
    if (!depManifest || depState.status !== 'enabled') missingDependencies.push(dep);
  }
  if (missingDependencies.length > 0) {
    throw domainError('DEPENDENCY_MISSING', `依赖应用未安装或未启用: ${missingDependencies.join(', ')}`, 409, {
      missingDependencies
    });
  }
  /* 前端挂载前缀冲突：manifest.web.prefix 与已注册应用重复时给出警告级阻断。
     运行期 web-apps.js 还有一层去重兜底（重复前缀告警并丢弃后者），这里是提前告知。 */
  const webPrefix = String(manifest?.web?.prefix || '');
  if (webPrefix) {
    const taken = listAppConfigs()
      .filter(config => String(config.app_id) !== appId)
      .flatMap(config => {
        const web = config?.web || {};
        return [String(web.prefix || ''), String(web.console?.prefix || '')];
      })
      .filter(Boolean);
    if (taken.includes(webPrefix)) {
      throw domainError('INVALID_BUNDLE', `前端挂载前缀 ${webPrefix} 已被其它应用占用`, 409, { prefix: webPrefix });
    }
  }
  return {
    kind: diskManifest || state.appVersion != null ? 'upgrade' : 'install',
    currentVersion,
    targetVersion: manifest.version,
    state,
    missingDependencies
  };
}

/**
 * 只校验、不落盘；返回报告与升级决策
 *
 * @param {Buffer} buffer ZIP 字节
 * @param {object} [actor] 操作者
 * @param {object} [options={}] 注入选项
 * @returns {Promise<object>} 报告 + decision
 */
async function validateImport(buffer, actor, options = {}) {
  const roots = resolveRoots(options);
  const stateProvider = options.stateProvider || DEFAULT_STATE_PROVIDER;
  const report = await verifyBundle(buffer, {
    publicKeys: options.publicKeys,
    limits: options.limits,
    repoRoot: roots.repoRoot
  });
  if (!report.ok) {
    const mapped = reportError(report);
    throw domainError(mapped.code, report.errors[0], mapped.statusCode, { report: publicReport(report) });
  }
  if (options.expectedSha256 && String(options.expectedSha256).toLowerCase() !== report.sha256) {
    throw domainError('INVALID_BUNDLE', '包内容与提供的 expectedSha256 不一致', 409);
  }
  const decision = decideImport(report.manifest, roots, stateProvider);
  return { ...publicReport(report), decision };
}

/**
 * 按包内路径把条目分组，准备 staging
 *
 * @param {object} report verifyBundle 报告
 * @param {object} roots 目录根
 * @returns {Array<{key:string, target:string, files:Array<{rel:string, name:string}>}>} 落盘分组
 */
function buildGroups(report, roots) {
  const appId = String(report.manifest.appId);
  const byName = new Map(report.entries.map(entry => [entry.name, entry.buffer]));
  const fullName = (prefix, rel) => `${prefix}/${rel}`;
  const groups = [
    {
      key: 'app',
      target: path.join(roots.appsRoot, appId),
      files: [
        ...report.files.app.map(rel => ({ rel, name: fullName(`app/${appId}`, rel) })),
        /* 包根的 manifest.json 落为 src/app/<id>/manifest.json，供发现层扫描 */
        { rel: 'manifest.json', name: 'manifest.json' }
      ]
    },
    {
      key: 'models',
      target: path.join(roots.modelsRoot, appId),
      files: report.files.models.map(rel => ({ rel, name: fullName(`models/${appId}`, rel) }))
    },
    {
      key: 'migrations',
      target: path.join(roots.migrationsRoot, appId),
      files: report.files.migrations.map(rel => ({ rel, name: fullName(`migrations/${appId}`, rel) }))
    }
  ];

  /* 前端产物组：只有包里真的带 web/<appId>/ 文件才解包，避免空组覆盖已有前端 */
  if (report.files.web.length > 0) {
    groups.push({
      /*
       * 前端产物：web/<appId>/… → webapps/<appId>/…
       * 只做解包，不在服务端 build（产物由构建时生成、随包分发）。
       * 启动钩子读 config.js 的 web 段决定挂到哪个前缀；web.enabled=false 则不挂载。
       */
      key: 'web',
      target: path.join(roots.webappsRoot, appId),
      files: report.files.web.map(rel => ({ rel, name: fullName(`web/${appId}`, rel) }))
    });
  }
  const systems = [...new Set(report.files.api.map(name => name.split('/')[0]))].sort();
  for (const system of systems) {
    groups.push({
      key: `api__${system}`,
      target: path.join(roots.apiRoot, system),
      files: report.files.api
        .filter(name => name.startsWith(`${system}/`))
        .map(full => {
          const rel = full.slice(system.length + 1);
          return { rel, name: fullName(`api/${system}`, rel) };
        })
    });
  }
  for (const group of groups) {
    for (const file of group.files) {
      if (!byName.has(file.name)) throw domainError('INVALID_BUNDLE', `条目丢失: ${file.name}`);
      file.buffer = byName.get(file.name);
    }
  }
  return groups;
}

/**
 * 准备 staging 目录（写到临时根，不动真实目录）
 *
 * @param {string} stageRoot staging 根
 * @param {Array} groups 落盘分组
 * @returns {void}
 */
function stageGroups(stageRoot, groups) {
  for (const group of groups) {
    const dir = path.join(stageRoot, group.key);
    fs.mkdirSync(dir, { recursive: true });
    for (const file of group.files) {
      const dest = path.join(dir, file.rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, file.buffer);
    }
  }
}

/**
 * 撤销落盘：删新目录、恢复备份
 *
 * @param {Array} backups 备份记录
 * @param {Array} applied 已落盘目标
 * @returns {string[]} 回滚异常
 */
function restoreDirs(backups, applied) {
  const errors = [];
  for (const target of [...applied].reverse()) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch (err) {
      errors.push(`删除新目录失败 ${target}: ${err.message}`);
    }
  }
  for (const { target, backup } of [...backups].reverse()) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
      fs.renameSync(backup, target);
    } catch (err) {
      errors.push(`恢复备份失败 ${target}: ${err.message}`);
    }
  }
  return errors;
}

/**
 * 校验通过后落盘 + 迁移 + 更新状态；失败全链回滚
 *
 * @param {object} params 参数
 * @param {Buffer} params.buffer ZIP 字节
 * @param {string} [params.expectedSha256] validate 返回的摘要（二次复核防调包）
 * @param {number} [params.expectedVersion] 生命周期 CAS 版本
 * @param {string} params.confirmAppId 手打确认的应用标识
 * @param {object} [params.actor] 操作者
 * @param {object} [params.request] Fastify 请求（审计）
 * @param {string} [params.reason] 原因
 * @param {object} [options={}] 兼容位（实际注入项都在 params.options）
 * @returns {Promise<object>} 导入结果
 */
async function applyImport({
  buffer,
  expectedSha256,
  expectedVersion,
  confirmAppId,
  actor,
  request,
  reason = '',
  options = {}
}) {
  const roots = resolveRoots(options);
  const stateProvider = options.stateProvider || DEFAULT_STATE_PROVIDER;
  let report = null;
  let decision = null;
  let workRoot = null;
  let migrationResult = null;
  const backups = [];
  const applied = [];
  let stateUpdated = false;
  const steps = newSteps();
  let currentStep = 'verify';
  try {
    report = await verifyBundle(buffer, {
      publicKeys: options.publicKeys,
      limits: options.limits,
      repoRoot: roots.repoRoot
    });
    if (!report.ok) {
      const mapped = reportError(report);
      throw domainError(mapped.code, report.errors[0], mapped.statusCode, { report: publicReport(report) });
    }
    if (expectedSha256 && String(expectedSha256).toLowerCase() !== report.sha256) {
      throw domainError('INVALID_BUNDLE', '包内容与校验时不一致，请重新上传', 409);
    }
    steps.verify = { status: 'ok', sha256: report.sha256 };
    currentStep = 'write';
    if (String(confirmAppId || '') !== report.manifest.appId) {
      throw domainError('INVALID_PARAM', '确认的应用标识不匹配', 400, {
        reason: 'APP_ID_CONFLICT',
        detail: IMPORT_DETAILS.CONFIRM_MISMATCH
      });
    }
    decision = decideImport(report.manifest, roots, stateProvider);
    if (
      expectedVersion !== undefined &&
      expectedVersion !== null &&
      Number(expectedVersion) !== decision.state.version
    ) {
      throw domainError('VERSION_CONFLICT', '应用状态已被其他人修改，请刷新后重试', 409);
    }

    workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'app-import-'));
    const stageRoot = path.join(workRoot, 'stage');
    const backupRoot = path.join(workRoot, 'backup');
    fs.mkdirSync(stageRoot, { recursive: true });
    fs.mkdirSync(backupRoot, { recursive: true });
    const groups = buildGroups(report, roots);
    stageGroups(stageRoot, groups);

    for (const group of groups) {
      if (!fs.existsSync(group.target)) continue;
      const backup = path.join(backupRoot, group.key);
      fs.renameSync(group.target, backup);
      backups.push({ target: group.target, backup });
    }
    for (const group of groups) {
      fs.mkdirSync(path.dirname(group.target), { recursive: true });
      fs.renameSync(path.join(stageRoot, group.key), group.target);
      applied.push(group.target);
    }
    steps.write = { status: 'ok', directories: applied.length };
    currentStep = 'migrate';

    const op = decision.kind === 'upgrade' ? 'upgrade' : 'import';
    migrationResult = await runAppMigrations(report.manifest.appId, {
      migrationsDir: path.join(roots.migrationsRoot, report.manifest.appId),
      sequelize: options.sequelize,
      storage: options.storage,
      umzugFactory: options.umzugFactory
    });

    steps.migrate = { status: 'ok', migrated: migrationResult.migrated.length };
    currentStep = 'finish';

    const state = await stateProvider.updateAppState(
      report.manifest.appId,
      {
        status: 'enabled',
        /* desired=enabled、effective=disabled ⇒ pendingRestart=true，listApps 计数自动 +1 */
        effectiveStatus: 'disabled',
        builtin: false,
        appVersion: report.manifest.version,
        installedAt: new Date().toISOString()
      },
      {
        expectedVersion,
        operation: op,
        reason,
        updatedBy: actor?.userId ?? null
      }
    );
    stateUpdated = true;
    await stateProvider.requestRestart({
      reason: `${op}:${report.manifest.appId}`,
      apps: [report.manifest.appId],
      actor
    });
    clearManifestCache();

    await auditApp(request, op === 'upgrade' ? APP_EVENTS.UPGRADED : APP_EVENTS.IMPORTED, {
      appId: report.manifest.appId,
      details: {
        from: decision.currentVersion,
        to: decision.targetVersion,
        migrated: migrationResult.migrated,
        reason,
        sha256: report.sha256
      }
    });
    steps.finish = { status: 'ok' };
    return {
      app: {
        appId: report.manifest.appId,
        name: report.manifest.name,
        version: report.manifest.version,
        appVersion: report.manifest.version,
        status: 'enabled'
      },
      migrated: migrationResult.migrated,
      pendingRestart: true,
      state,
      steps,
      rollback: { mode: 'none', errors: [] },
      report: publicReport(report)
    };
  } catch (err) {
    const rollbackErrors = restoreDirs(backups, applied);
    const failedIndex = IMPORT_STEPS.indexOf(currentStep);
    steps[currentStep] = { status: 'fail', error: String(err.message || err) };
    for (const name of IMPORT_STEPS.slice(failedIndex + 1)) steps[name] = { status: 'skipped' };
    const hadSideEffects = backups.length > 0 || applied.length > 0 || migrationResult !== null;
    const rollback = {
      mode: !hadSideEffects ? 'none' : rollbackErrors.length > 0 ? 'partial' : 'full',
      errors: rollbackErrors,
      migrationsRolledBack: migrationResult?.rolledBack || []
    };
    if (stateUpdated) {
      try {
        await stateProvider.updateAppState(
          report.manifest.appId,
          { status: decision?.state?.status || 'uninstalled', appVersion: decision?.currentVersion ?? null },
          { operation: 'import-rollback', reason: `回滚: ${err.message}`, updatedBy: actor?.userId ?? null }
        );
      } catch (rollErr) {
        rollbackErrors.push(`状态回滚失败: ${rollErr.message}`);
      }
    }
    const appId = report?.manifest?.appId || String(confirmAppId || 'admin');
    await auditApp(request, APP_EVENTS.FAILED, {
      appId,
      details: {
        reason,
        error: String(err.message || err),
        migrated: migrationResult?.migrated || [],
        rolledBack: migrationResult?.rolledBack || [],
        rollbackErrors,
        steps,
        rollback
      }
    });
    if (err.code === 'VERSION_CONFLICT' || err.code === 'FORBIDDEN' || err.code === 'BUILTIN_PROTECTED') {
      err.details = { ...(err.details || {}), reason: reasonOf(err.code, err.message), steps, rollback };
      throw err;
    }
    const wrapped = new Error(err.message || '导入失败');
    wrapped.code = err.code || 'IMPORT_FAILED';
    wrapped.statusCode = err.statusCode || 500;
    wrapped.details = {
      ...(err.details || {}),
      reason: reasonOf(err.code || 'IMPORT_FAILED', err.message),
      steps,
      rollback
    };
    throw wrapped;
  } finally {
    if (workRoot) {
      try {
        fs.rmSync(workRoot, { recursive: true, force: true });
      } catch {
        /* 临时目录清理失败不影响导入结果 */
      }
    }
  }
}

/**
 * 卸载导入应用：删三类源码目录，保留 migrations 与存储记录
 *
 * @param {object} params 参数
 * @param {string} params.appId 应用标识
 * @param {string} params.confirmAppId 手打确认
 * @param {object} [params.actor] 操作者
 * @param {object} [params.request] 请求
 * @param {string} [params.reason] 原因
 * @param {number} [params.expectedVersion] CAS 版本
 * @param {object} [params.options={}] 注入选项
 * @returns {Promise<object>} 卸载结果
 */
async function uninstallImportedApp({
  appId,
  confirmAppId,
  actor,
  request,
  reason = '',
  expectedVersion,
  options = {}
}) {
  const roots = resolveRoots(options);
  const stateProvider = options.stateProvider || DEFAULT_STATE_PROVIDER;
  const id = String(appId || '');
  if (String(confirmAppId || '') !== id) {
    throw domainError('INVALID_PARAM', '确认的应用标识不匹配', 400, {
      reason: 'APP_ID_CONFLICT',
      detail: IMPORT_DETAILS.CONFIRM_MISMATCH
    });
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) throw domainError('INVALID_PARAM', '非法应用标识');
  const manifest = readAppManifest(id, roots.appsRoot);
  const state = stateProvider.getAppState(id);
  if (!manifest && state.appVersion == null) throw domainError('APP_NOT_FOUND', `应用 ${id} 不存在`, 404);
  if (manifest?.builtin === true || state.builtin === true) {
    throw domainError('BUILTIN_PROTECTED', '平台内置应用禁止通过导入通道卸载', 403, {
      detail: IMPORT_DETAILS.BUILTIN
    });
  }
  if (state.status === 'uninstalled') throw domainError('ALREADY_UNINSTALLED', '应用已卸载', 409);

  /* 依赖检查：被别的**已启用**应用 dependsOn 时禁止卸载 —— 否则重启后依赖方起不来，
     而重启是异步的，用户当场看不到失败（与 app-lifecycle.service.js:138-143 同口径）。 */
  const dependents = listAppManifests({ appsRoot: roots.appsRoot })
    .filter(other => other.appId !== id && (other.dependsOn || []).includes(id))
    .filter(other => stateProvider.getAppState(other.appId).status === 'enabled')
    .map(other => other.appId);
  if (dependents.length > 0) {
    throw domainError('DEPENDENCY_IN_USE', `以下应用依赖 ${id}，请先停用: ${dependents.join(', ')}`, 409, {
      dependents
    });
  }

  const sources = [
    path.join(roots.appsRoot, id),
    path.join(roots.modelsRoot, id),
    ...(manifest?.apiSystems || []).map(system => path.join(roots.apiRoot, system)),
    /* 前端产物随包解到 webapps/<id>，卸载一并清理；内置应用禁止走此通道，不会误删 */
    path.join(roots.webappsRoot, id)
  ];
  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'app-import-uninstall-'));
  const backups = [];
  try {
    for (const [index, target] of sources.entries()) {
      if (!fs.existsSync(target)) continue;
      const backup = path.join(workRoot, String(index));
      fs.renameSync(target, backup);
      backups.push({ target, backup });
    }
    const nextState = await stateProvider.updateAppState(
      id,
      { status: 'uninstalled' },
      { expectedVersion, operation: 'import-uninstall', reason, updatedBy: actor?.userId ?? null }
    );
    clearManifestCache();
    await stateProvider.requestRestart({ reason: `import-uninstall:${id}`, apps: [id], actor });
    await auditApp(request, APP_EVENTS.UNINSTALLED, {
      appId: id,
      details: { removed: sources, migrationsKept: path.join(roots.migrationsRoot, id), reason }
    });
    return {
      appId: id,
      removed: sources,
      migrationsKept: path.join(roots.migrationsRoot, id),
      state: nextState,
      pendingRestart: true
    };
  } catch (err) {
    const rollbackErrors = restoreDirs(backups, []);
    await auditApp(request, APP_EVENTS.FAILED, {
      appId: id,
      details: { reason, error: String(err.message || err), rollbackErrors }
    });
    if (err.code) throw err;
    throw domainError('IMPORT_FAILED', err.message || '卸载失败', 500, { rollbackErrors });
  } finally {
    try {
      fs.rmSync(workRoot, { recursive: true, force: true });
    } catch {
      /* 忽略临时目录清理失败 */
    }
  }
}

export {
  APP_EVENTS,
  IMPORT_REASONS,
  IMPORT_DETAILS,
  DEFAULT_STATE_PROVIDER,
  domainError,
  reasonOf,
  resolveRoots,
  decideImport,
  validateImport,
  buildGroups,
  applyImport,
  uninstallImportedApp
};

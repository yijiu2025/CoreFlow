/**
 * 应用生命周期编排（守卫 / 依赖 / 状态写入 / 审计）
 *
 * 这里是**唯一**允许改应用状态的业务入口：路由不直接调状态层，避免绕过守卫与审计。
 * 写状态本身只改文件并标 pendingRestart；接口与插件在下次冷启动时按状态跳过加载。
 *
 * 错误码约定（经 `withFail` 翻译成稳定 HTTP 状态）：
 * FORBIDDEN / BUILTIN_PROTECTED / APP_NOT_FOUND / APP_IN_USE / VERSION_CONFLICT /
 * ALREADY_* / APP_DISABLED / INVALID_PARAM。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { getAppState, listAppStates, updateAppState, requestRestart } from '../../../framework/config/app-lifecycle.js';
import { listAppManifests } from '../../../framework/config/app-manifest.js';
import { logAuditEvent } from '../../../framework/security/auth/index.js';
import { listAppConfigs } from '../../../framework/config/app-registry.js';
import { ADMIN_APP_ID, canManageApp, canManageLifecycle, getAppDetail } from './app-overview.service.js';

const log = {
  warn: message => process.emitWarning(`[AppLifecycleService] ${message}`),
  dev: () => undefined
};

/** 审计事件码 */
const APP_EVENTS = {
  ENABLE: 'APP_ENABLED',
  DISABLE: 'APP_DISABLED',
  INSTALL: 'APP_INSTALLED',
  UNINSTALL: 'APP_UNINSTALLED',
  UPDATE: 'APP_UPDATED',
  RESTART: 'APP_RESTART_REQUESTED'
};

/**
 * 领域错误（带稳定错误码）
 *
 * @param {string} code 错误码
 * @param {string} message 说明
 * @param {number} [statusCode=400] HTTP 状态
 * @returns {Error} 异常
 */
function domainError(code, message, statusCode = 400) {
  const err = new Error(`${code}:${message}`);
  err.code = code;
  err.statusCode = statusCode;
  return err;
}

/**
 * 操作者权限校验
 *
 * actor 为空只发生在内部调用/测试，按"不受限"处理（与既有服务层一致）。
 *
 * @param {object} actor 操作者
 * @param {string} appId 应用标识
 * @param {boolean} [lifecycle=false] 是否要求生命周期码
 * @returns {void}
 */
function assertActor(actor, appId, lifecycle = false) {
  if (!actor) return;
  if (!canManageApp(actor, appId)) {
    throw domainError('FORBIDDEN', `没有应用 ${appId} 的管理权限`, 403);
  }
  if (lifecycle && !canManageLifecycle(actor)) {
    throw domainError('FORBIDDEN', '没有应用生命周期管理权限', 403);
  }
}

/**
 * 全局生命周期权限校验（重启入口不针对单个应用）
 *
 * @param {object} actor 操作者
 * @returns {void}
 */
function assertLifecycleActor(actor) {
  if (actor && !canManageLifecycle(actor)) {
    throw domainError('FORBIDDEN', '没有应用生命周期管理权限', 403);
  }
}

/**
 * 写审计（失败不回滚业务变更，与用户管理审计同一口径）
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
    log.warn(`[AppLifecycleAudit] 写入失败 type=${type} app=${payload.appId}: ${err?.message}`);
  }
}

/**
 * 当前处于 enabled 的应用数量（配置 + manifest 去重）
 *
 * @returns {number} 启用中的应用数
 */
function countEnabledApps() {
  const ids = new Set([
    ...listAppConfigs().map(config => String(config.app_id)),
    ...listAppManifests().map(manifest => manifest.appId)
  ]);
  return [...ids].filter(id => getAppState(id).status === 'enabled').length;
}

/**
 * 停用/卸载前的守卫
 *
 * 内置应用、后台自身、最后一个启用应用、仍有启用依赖方 —— 全部拒绝。
 *
 * @param {string} appId 应用标识
 * @param {object} detail 应用详情（含 builtin）
 * @param {string} targetStatus 目标状态
 * @returns {void}
 */
function assertCanDeactivate(appId, detail, targetStatus) {
  if (detail.builtin || getAppState(appId).builtin) {
    throw domainError('BUILTIN_PROTECTED', '平台内置应用禁止停用或卸载', 403);
  }
  if (appId === ADMIN_APP_ID) {
    throw domainError('FORBIDDEN', '管理后台自身禁止停用或卸载', 403);
  }
  if (countEnabledApps() <= 1) {
    throw domainError('APP_IN_USE', '必须保留至少一个启用中的应用', 409);
  }
  const dependents = listAppManifests().filter(
    manifest => manifest.dependsOn.includes(appId) && getAppState(manifest.appId).status === 'enabled'
  );
  if (dependents.length > 0) {
    throw domainError('APP_IN_USE', `仍有启用中的应用依赖它：${dependents.map(item => item.appId).join(', ')}`, 409);
  }
}

/**
 * 取详情，不存在则 404
 *
 * @param {string} appId 应用标识
 * @param {object} actor 操作者
 * @returns {Promise<object>} 详情
 */
async function requireApp(appId, actor) {
  const detail = await getAppDetail(appId, actor);
  if (!detail) throw domainError('APP_NOT_FOUND', `应用 ${appId} 不存在`, 404);
  return detail;
}

/**
 * 统一构造返回结果
 *
 * @param {string} appId 应用标识
 * @param {object} actor 操作者
 * @param {object} state 新状态
 * @returns {Promise<object>} 响应数据
 */
async function resultOf(appId, actor, state) {
  return { app: await requireApp(appId, actor), state, pendingRestart: state.pendingRestart };
}

/**
 * 启用 / 停用（共用一个处理函数）
 *
 * 从 uninstalled 直接 enable 视为重新安装：补齐 installedAt 并写安装审计。
 *
 * @param {object} params 参数
 * @param {string} params.appId 应用标识
 * @param {'enabled'|'disabled'} params.status 目标状态
 * @param {object} [params.actor] 操作者
 * @param {object} [params.request] 请求（审计取 ip/ua）
 * @param {string} [params.reason] 原因
 * @param {number} [params.expectedVersion] CAS 版本
 * @returns {Promise<object>} 结果
 */
async function setAppStatus({ appId, status, actor, request, reason = '', expectedVersion }) {
  assertActor(actor, appId, true);
  if (status !== 'enabled' && status !== 'disabled') {
    throw domainError('INVALID_PARAM', 'status 只能是 enabled 或 disabled');
  }
  const detail = await requireApp(appId, actor);
  if (detail.status === 'uninstalled' && status === 'enabled') {
    return installApp({ appId, actor, request, reason, expectedVersion });
  }
  if (detail.status === status) {
    throw domainError(status === 'enabled' ? 'ALREADY_ENABLED' : 'ALREADY_DISABLED', '应用已处于目标状态', 409);
  }
  if (status === 'disabled') assertCanDeactivate(appId, detail, status);

  const state = await updateAppState(
    appId,
    { status },
    {
      expectedVersion,
      operation: status === 'enabled' ? 'enable' : 'disable',
      reason,
      updatedBy: actor?.userId ?? null
    }
  );
  await auditApp(request, status === 'enabled' ? APP_EVENTS.ENABLE : APP_EVENTS.DISABLE, {
    appId,
    details: { from: detail.status, to: status, version: state.version, reason }
  });
  return resultOf(appId, actor, state);
}

/**
 * 安装（把 uninstalled 改回 enabled）
 *
 * @param {object} params 参数
 * @param {string} params.appId 应用标识
 * @param {object} [params.actor] 操作者
 * @param {object} [params.request] 请求
 * @param {string} [params.reason] 原因
 * @param {number} [params.expectedVersion] CAS 版本
 * @returns {Promise<object>} 结果
 */
async function installApp({ appId, actor, request, reason = '', expectedVersion }) {
  assertActor(actor, appId, true);
  const detail = await requireApp(appId, actor);
  if (detail.status !== 'uninstalled') {
    throw domainError('ALREADY_INSTALLED', '应用已安装', 409);
  }
  const state = await updateAppState(
    appId,
    { status: 'enabled', installedAt: new Date().toISOString() },
    { expectedVersion, operation: 'install', reason, updatedBy: actor?.userId ?? null }
  );
  await auditApp(request, APP_EVENTS.INSTALL, {
    appId,
    details: { from: 'uninstalled', to: 'enabled', version: state.version, reason }
  });
  return resultOf(appId, actor, state);
}

/**
 * 卸载（只从运行时移除，源码与迁移都不动）
 *
 * `confirmAppId` 必须由前端输入、服务端收口校验，防误点。
 *
 * @param {object} params 参数
 * @param {string} params.appId 应用标识
 * @param {string} params.confirmAppId 用户确认输入
 * @param {object} [params.actor] 操作者
 * @param {object} [params.request] 请求
 * @param {string} [params.reason] 原因
 * @param {number} [params.expectedVersion] CAS 版本
 * @returns {Promise<object>} 结果
 */
async function uninstallApp({ appId, confirmAppId, actor, request, reason = '', expectedVersion }) {
  assertActor(actor, appId, true);
  if (String(confirmAppId || '') !== String(appId || '')) {
    throw domainError('INVALID_PARAM', '确认的应用标识不匹配');
  }
  const detail = await requireApp(appId, actor);
  if (detail.status === 'uninstalled') {
    throw domainError('ALREADY_UNINSTALLED', '应用已卸载', 409);
  }
  assertCanDeactivate(appId, detail, 'uninstalled');
  const state = await updateAppState(
    appId,
    { status: 'uninstalled' },
    { expectedVersion, operation: 'uninstall', reason, updatedBy: actor?.userId ?? null }
  );
  await auditApp(request, APP_EVENTS.UNINSTALL, {
    appId,
    details: { from: detail.status, to: 'uninstalled', version: state.version, reason }
  });
  return resultOf(appId, actor, state);
}

/**
 * 改展示字段（只允许 name / description）
 *
 * access / default_role / appId 由 JSON Schema 拦在路由层；这里再做一次运行时收口，
 * 防止内部调用方绕过 schema。
 *
 * @param {object} params 参数
 * @param {string} params.appId 应用标识
 * @param {object} params.patch 字段补丁
 * @param {object} [params.actor] 操作者
 * @param {object} [params.request] 请求
 * @param {string} [params.reason] 原因
 * @param {number} [params.expectedVersion] CAS 版本
 * @returns {Promise<object>} 结果
 */
async function updateAppOverrides({ appId, patch, actor, request, reason = '', expectedVersion }) {
  assertActor(actor, appId, false);
  const detail = await requireApp(appId, actor);
  if (detail.status === 'uninstalled') {
    throw domainError('APP_DISABLED', '应用已卸载，请先安装', 403);
  }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw domainError('INVALID_PARAM', '缺少 patch');
  }
  const keys = Object.keys(patch);
  if (keys.length === 0 || keys.some(key => key !== 'name' && key !== 'description')) {
    throw domainError('INVALID_PARAM', '只允许修改 name / description');
  }
  const overrides = {};
  if ('name' in patch) {
    if (typeof patch.name !== 'string' || !patch.name.trim() || patch.name.length > 64) {
      throw domainError('INVALID_PARAM', 'name 必须是 1~64 字符的字符串');
    }
    overrides.name = patch.name.trim();
  }
  if ('description' in patch) {
    if (typeof patch.description !== 'string' || patch.description.length > 255) {
      throw domainError('INVALID_PARAM', 'description 必须是不超过 255 字符的字符串');
    }
    overrides.description = patch.description;
  }
  const state = await updateAppState(
    appId,
    { overrides },
    { expectedVersion, operation: 'edit', reason, updatedBy: actor?.userId ?? null }
  );
  await auditApp(request, APP_EVENTS.UPDATE, {
    appId,
    details: { from: detail.overrides, to: state.overrides, version: state.version, reason, fields: keys }
  });
  return resultOf(appId, actor, state);
}

/**
 * 请求冷重启：只落标记，绝不在 HTTP handler 里自杀进程
 *
 * 部署侧可注册钩子自动重启（默认关闭）；未接钩子时由人工/外部 supervisor 消费标记。
 *
 * @param {object} params 参数
 * @param {object} [params.actor] 操作者
 * @param {object} [params.request] 请求
 * @param {string} [params.reason] 原因
 * @returns {Promise<object>} 请求结果
 */
async function requestAppRestart({ actor, request, reason = '' } = {}) {
  assertLifecycleActor(actor);
  const pending = listAppStates()
    .filter(state => state.pendingRestart)
    .map(state => state.appId);
  const result = await requestRestart({ reason, apps: pending, actor });
  await auditApp(request, APP_EVENTS.RESTART, {
    appId: 'admin',
    details: { pendingApps: pending, reason, marker: result.marker }
  });
  return { ...result, pendingRestartCount: pending.length };
}

export {
  APP_EVENTS,
  domainError,
  assertActor,
  assertCanDeactivate,
  countEnabledApps,
  setAppStatus,
  installApp,
  uninstallApp,
  updateAppOverrides,
  requestAppRestart
};

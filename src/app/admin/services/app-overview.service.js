/**
 * 应用总览（应用管理页的数据装配）
 *
 * 本服务把三份事实拼成一张表：
 *   ① `config.js` 声明（启动期注册表）—— 权限命名空间 / 准入 / 角色规模；
 *   ② `manifest.json`（磁盘发现）—— 磁盘上存在哪些应用、是否内置、依赖谁；
 *   ③ 生命周期状态（`data/app-lifecycle/<app>/state.json`）—— 启停 / 卸载 / 待重启。
 *
 * 没有 manifest 的旧应用（单测中的假应用、尚未补清单的新应用）走原有回退逻辑，
 * 状态一律视为 enabled —— 新机制不能让它们从清单里消失。
 *
 * v1 的覆盖层只允许 name / description：access / default_role 是准入策略，必须代码评审。
 *
 * @author yijiu2025
 * @since 2026-11-21
 */
import fs from 'node:fs';
import path from 'node:path';
import { ADMIN_PERMISSIONS } from '../permission/index.js';
import {
  getEffectiveAppConfig,
  listAppConfigs,
  resolvePermissionAppId
} from '../../../framework/config/app-registry.js';
import { WEBAPPS_ROOT } from '../../../framework/config/paths.js';
import { listAppManifests } from '../../../framework/config/app-manifest.js';
import { getAppState, listAppStates } from '../../../framework/config/app-lifecycle.js';
import { actionMetaRegistry } from '../../../framework/security/pbac/index.js';
import appOverviewDao from '../dao/app-overview.dao.js';
import { coversPermissionCode, isCodeDenied, isUnrestrictedGranter } from '../services/access-scope.service.js';

/** 禁止停用的后台自身（停了就再也打不开应用管理页） */
const ADMIN_APP_ID = 'admin';

/**
 * 每个权限命名空间下的权限码数量
 *
 * @returns {Map<string, number>} `domain → 权限码数`
 */
function permissionCodeCounts() {
  const map = new Map();
  for (const meta of actionMetaRegistry) {
    const actions = Array.isArray(meta.actions) ? meta.actions : [];
    if (!meta.domain) continue;
    map.set(meta.domain, (map.get(meta.domain) || 0) + actions.length);
  }
  return map;
}

/**
 * 访问策略的对外形状
 *
 * @param {object|undefined} access 应用配置里的 `access`
 * @returns {{anyPermission: string[], anyRole: string[], selfService: boolean, denyMessage: string}|null} 策略
 */
function normalizeAccess(access) {
  if (!access || typeof access !== 'object') return null;
  const anyPermission = Array.isArray(access.anyPermission) ? access.anyPermission : [];
  const anyRole = Array.isArray(access.anyRole) ? access.anyRole : [];
  const denyMessage = typeof access.denyMessage === 'string' ? access.denyMessage : '';
  if (anyPermission.length === 0 && anyRole.length === 0) return null;
  const selfService = access.selfService === true;
  return { anyPermission, anyRole, selfService, denyMessage };
}

/**
 * 找出「只作为权限命名空间存在」的应用配置
 *
 * 判据：某个 app_id 被**别的**应用当作 `permission_app_id` 引用，且自己也有配置
 * ⇒ 它是命名空间，不单独成行（它的数据已经算在引用它的那行里了）。
 *
 * @param {object[]} configs 全部应用配置
 * @returns {Set<string>} 只作为命名空间的应用标识
 */
function namespaceOnlyAppIds(configs) {
  const ids = new Set(configs.map(config => String(config.app_id)));
  const referenced = new Set();
  for (const config of configs) {
    const namespace = resolvePermissionAppId(String(config.app_id));
    if (namespace && namespace !== String(config.app_id)) referenced.add(namespace);
  }
  return new Set([...referenced].filter(id => ids.has(id)));
}

/**
 * 某应用的「管理码」
 *
 * @param {string} appId 应用标识
 * @returns {string} 权限码
 */
function appManageCode(appId) {
  return `admin:app:${appId}:manage`;
}

/**
 * 操作者能否管理某个应用
 *
 * @param {object} actor 操作者（`request.state.user`）
 * @param {string} appId 应用标识
 * @returns {boolean} 是否可管理
 */
function canManageApp(actor, appId) {
  if (!actor) return true;
  const code = appManageCode(appId);
  if (coversPermissionCode(actor.permissions, code)) return true;
  if (isCodeDenied(actor.permissions, code)) return false;
  return isUnrestrictedGranter(actor);
}

/**
 * 操作者能否执行应用生命周期变更
 *
 * 与 canManageApp 分权：能编辑展示字段，不代表能停用整个应用。
 * 显式 deny 优先，超管 / `admin:*` 不受限。
 *
 * @param {object} actor 操作者
 * @returns {boolean} 是否可变更生命周期
 */
function canManageLifecycle(actor) {
  if (!actor) return true;
  const code = ADMIN_PERMISSIONS.APP.LIFECYCLE;
  if (isCodeDenied(actor.permissions, code)) return false;
  return coversPermissionCode(actor.permissions, code) || isUnrestrictedGranter(actor);
}

/**
 * 服务端算出的可执行动作
 *
 * 前端一律渲染按钮并按本对象置灰（不隐藏），避免"同一个应用在不同账号下界面结构不同"。
 *
 * @param {string} appId 应用标识
 * @param {object} actor 操作者
 * @param {object} state 生命周期状态
 * @param {boolean} builtin 是否内置
 * @returns {{enable: boolean, disable: boolean, install: boolean, uninstall: boolean, edit: boolean}} 动作
 */
function buildActions(appId, actor, state, builtin) {
  const managed = canManageApp(actor, appId);
  const lifecycle = managed && canManageLifecycle(actor);
  const status = state?.status || 'enabled';
  const protectedApp = builtin === true || appId === ADMIN_APP_ID;
  return {
    enable: lifecycle && status !== 'enabled',
    disable: lifecycle && status === 'enabled' && !protectedApp,
    install: lifecycle && status === 'uninstalled',
    uninstall: lifecycle && status !== 'uninstalled' && !protectedApp,
    edit: managed && status !== 'uninstalled'
  };
}

/**
 * 控制台入口（服务端算，前端只负责显示/置灰）
 *
 * reachable 是唯一的放行判据：它同时要求「应用真的带控制台产物」与
 * 「当前操作者有该应用的管理码」。前端不得自行用 available 判断能否进入 ——
 * 前端只能决定按钮灰不灰，不能决定能不能发券。
 *
 * @param {string} appId 应用标识
 * @param {object|undefined} web 应用配置的 `web` 段
 * @param {object} state 生命周期状态
 * @param {object} actor 操作者
 * @returns {{available:boolean, mode:string, label:string, prefix:string, url:string, sections:object[], reachable:boolean}} 控制台入口
 */
function buildConsoleEntry(appId, web, state, actor) {
  const cfg = web && typeof web.console === 'object' && web.console ? web.console : null;
  /*
   * 三道「真的能用吗」缺一不可：
   *   ① 应用声明了 console.enabled；
   *   ② 应用没被卸载；
   *   ③ webapps/ 下**真的存在**入口文件。
   *
   * ③ 是必须的：`web.console.enabled=true` 只说明「包声称带控制台」，
   * 产物可能没随包解出来（老版本包 / 解包失败 / 目录名写错）。少了这一条，
   * 前端会渲染一个按钮，点进去是 404 —— 用户无从判断是没权限还是没部署。
   */
  const dir = String(cfg?.dir || `${web?.dir || appId}/console`);
  const declared = Boolean(cfg && cfg.enabled === true && state?.status !== 'uninstalled');
  const entryFile = path.join(WEBAPPS_ROOT, dir, 'index.html');
  const available = declared && fs.existsSync(entryFile);
  const prefix = available && typeof cfg.prefix === 'string' ? cfg.prefix.trim() : '';
  const sections =
    available && Array.isArray(cfg.sections)
      ? cfg.sections
          .filter(item => item && typeof item.id === 'string' && item.id)
          .map(item => ({
            id: String(item.id),
            label: typeof item.label === 'string' ? item.label : String(item.id),
            path: typeof item.path === 'string' && item.path.startsWith('/') ? item.path : `/${item.id}`
          }))
      : [];
  return {
    available,
    /* declared 但产物缺失：前端可据此给出「已声明未部署」的运维提示，而不是静默消失 */
    declared,
    mode: available ? (cfg.mode === 'redirect' ? 'redirect' : 'embed') : 'none',
    label: available && typeof cfg.label === 'string' && cfg.label.trim() ? cfg.label.trim() : '',
    prefix,
    /* 尾斜杠不可省：iframe src 是 /prefix/ 时 <base href> 与相对资源才对齐 */
    url: available && prefix ? `${prefix.replace(/\/+$/, '')}/` : '',
    sections,
    reachable: available && Boolean(prefix) && canManageApp(actor, appId)
  };
}

/**
 * 装配单行的生命周期字段
 *
 * @param {object} params 参数
 * @param {object|null} params.config 启动期配置
 * @param {object|null} params.manifest 磁盘清单
 * @param {object} params.state 生命周期状态
 * @param {Map} params.roleCounts 角色数
 * @param {Map} params.menuCounts 菜单数
 * @param {Map} params.codeCounts 权限码数
 * @param {Set} params.clientIds OAuth 客户端 id
 * @param {object} params.actor 操作者
 * @returns {object} 应用总览行
 */
function assembleApp({ config, manifest, state, roleCounts, menuCounts, codeCounts, clientIds, actor }) {
  const appId = String(config?.app_id || manifest?.appId || state.appId);
  /* 覆盖只作用于展示字段；准入/角色仍由原始配置决定 */
  const effective = config ? getEffectiveAppConfig(appId) : null;
  const namespace = config ? String(resolvePermissionAppId(appId)) : appId;
  const builtin = manifest?.builtin ?? (config?.builtin === true || state.builtin === true);
  return {
    appId,
    name: effective?.name || manifest?.name || appId,
    description: effective?.description ?? manifest?.description ?? config?.description ?? '',
    builtin,
    permissionAppId: namespace,
    defaultRole: effective?.default_role || '',
    access: normalizeAccess(effective?.access),
    hosts: Array.isArray(effective?.hosts) ? effective.hosts : [],
    counts: {
      roles: roleCounts.get(namespace) || 0,
      menus: menuCounts.get(namespace) || 0,
      permissionCodes: codeCounts.get(namespace) || 0,
      oauthClients: clientIds.has(appId) ? 1 : 0
    },
    /** 生命周期（状态层是事实源，config/manifest 只提供展示信息） */
    status: state.status,
    desiredStatus: state.desiredStatus,
    effectiveStatus: state.effectiveStatus,
    pendingRestart: state.pendingRestart === true,
    installedAt: state.installedAt,
    updatedAt: state.updatedAt,
    updatedBy: state.updatedBy,
    lastOperation: state.lastOperation,
    /** 生命周期状态机的 CAS 版本（≠ 业务版本，勿用于展示） */
    version: state.version,
    /** 业务版本：状态层优先，缺省回落磁盘 manifest 声明 */
    appVersion: state.appVersion ?? manifest?.version ?? null,
    overrides: state.overrides,
    hasManifest: Boolean(manifest),
    apiSystems: manifest?.apiSystems || [],
    /* 控制台入口：优先用叠加覆盖后的 config（含 web 段），无 config 时退化为「无控制台」 */
    console: buildConsoleEntry(appId, effective?.web || config?.web, state, actor),
    dependsOn: manifest?.dependsOn || [],
    actions: buildActions(appId, actor, state, builtin)
  };
}

/**
 * 取统计数据与全部已知应用（配置 + 清单）
 *
 * @param {object} [actor] 操作者
 * @returns {Promise<{apps: object[], configs: object[], manifests: object[]}>} 数据集合
 */
async function collect(actor) {
  const [roleCounts, menuCounts, clientIds] = await Promise.all([
    appOverviewDao.roleCounts(),
    appOverviewDao.menuCounts(),
    appOverviewDao.oauthClientIds()
  ]);
  const codeCounts = permissionCodeCounts();
  const configs = listAppConfigs();
  const manifests = listAppManifests();
  const hidden = namespaceOnlyAppIds(configs);
  const manifestByApp = new Map(manifests.map(manifest => [manifest.appId, manifest]));
  const configIds = new Set(configs.map(config => String(config.app_id)));
  const states = new Map(
    listAppStates([...configIds, ...manifests.map(manifest => manifest.appId)]).map(state => [state.appId, state])
  );
  const shared = { roleCounts, menuCounts, codeCounts, clientIds, actor };

  const apps = configs
    .filter(config => !hidden.has(String(config.app_id)))
    .map(config => {
      const appId = String(config.app_id);
      const state = states.get(appId) || getAppState(appId);
      return {
        ...assembleApp({ config, manifest: manifestByApp.get(appId) || null, state, ...shared }),
        installed: state.status !== 'uninstalled'
      };
    });

  for (const manifest of manifests) {
    const appId = manifest.appId;
    if (configIds.has(appId) || hidden.has(appId)) continue;
    const state = states.get(appId) || getAppState(appId);
    apps.push({
      ...assembleApp({ config: null, manifest, state, ...shared }),
      installed: state.status !== 'uninstalled'
    });
  }

  return { apps, configs, manifests };
}

/**
 * 列出全部**已安装**应用及其授权数据规模
 *
 * @param {object} [actor] 操作者（`request.state.user`；缺省视为不受限）
 * @returns {Promise<object[]>} 应用清单（按 appId 升序）
 */
async function listAppsOverview(actor) {
  const { apps } = await collect(actor);
  return apps
    .filter(app => app.installed !== false && canManageApp(actor, app.appId))
    .sort((a, b) => a.appId.localeCompare(b.appId));
}

/**
 * 磁盘上有 manifest 但尚未注册（或被卸载）的应用
 *
 * @param {object} [actor] 操作者
 * @returns {Promise<object[]>} 可安装候选
 */
async function listAppCandidates(actor) {
  const [roleCounts, menuCounts, clientIds] = await Promise.all([
    appOverviewDao.roleCounts(),
    appOverviewDao.menuCounts(),
    appOverviewDao.oauthClientIds()
  ]);
  const codeCounts = permissionCodeCounts();
  const registered = new Set(listAppConfigs().map(config => String(config.app_id)));
  const manifests = listAppManifests();
  const states = new Map(listAppStates(manifests.map(manifest => manifest.appId)).map(state => [state.appId, state]));

  return manifests
    .filter(manifest => !registered.has(manifest.appId) || states.get(manifest.appId)?.status === 'uninstalled')
    .map(manifest => {
      const state = states.get(manifest.appId) || getAppState(manifest.appId);
      return {
        ...assembleApp({
          config: null,
          manifest,
          state,
          roleCounts,
          menuCounts,
          codeCounts,
          clientIds,
          actor
        }),
        installed: false
      };
    })
    .filter(app => canManageApp(actor, app.appId))
    .sort((a, b) => a.appId.localeCompare(b.appId));
}

/**
 * 取单个应用详情（含卸载状态，供详情页"重新启用/安装"按钮使用）
 *
 * @param {string} appId 应用标识
 * @param {object} [actor] 操作者
 * @returns {Promise<object|null>} 不存在时 null（路由据此回 404）
 */
async function getAppDetail(appId, actor) {
  const id = String(appId || '');
  const { apps } = await collect(actor);
  return apps.find(app => app.appId === id && canManageApp(actor, app.appId)) || null;
}

export {
  ADMIN_APP_ID,
  buildActions,
  buildConsoleEntry,
  canManageLifecycle,
  listAppsOverview,
  listAppCandidates,
  getAppDetail,
  normalizeAccess,
  permissionCodeCounts,
  namespaceOnlyAppIds,
  appManageCode,
  canManageApp
};

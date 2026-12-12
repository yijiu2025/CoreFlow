/**
 * 应用管理接口
 *
 * GET    /admin/v1/apps                      —— 应用清单 + 授权数据规模 + 接口开关统计
 * GET    /admin/v1/apps/candidates           —— 磁盘有 manifest 但尚未安装的应用
 * GET    /admin/v1/apps/:appId                —— 单个应用详情（含生命周期状态）
 * PUT    /admin/v1/apps/:appId/status         —— 启用 / 停用（冷重启后生效）
 * POST   /admin/v1/apps/:appId/install        —— 安装（只改运行时状态，不动源码）
 * POST   /admin/v1/apps/:appId/uninstall      —— 卸载（必须输入 confirmAppId）
 * PATCH  /admin/v1/apps/:appId                —— 改 name / description 覆盖
 * POST   /admin/v1/apps/restart               —— 落重启请求标记（不自动重启进程）
 * GET    /admin/v1/apps/:appId/console       —— 该应用的控制台入口（available / mode / url / sections / actions）
 * POST   /admin/v1/apps/:appId/console/session —— 进入控制台（换签开 sid_<appId> 会话，供同源 iframe 用）
 * GET    /admin/v1/apps/:appId/apis          —— 该应用的接口树（系统 / 模块 / 接口）
 * POST   /admin/v1/apps/:appId/apis/toggle   —— 切换某个节点的启用状态
 * PATCH  /admin/v1/apps/:appId/apis          —— 改节点字段（描述 / 白名单 / 是否要求登录）
 * POST   /admin/v1/apps/:appId/apis/stepup/challenge —— 申请二次认证（发邮箱验证码）
 * POST   /admin/v1/apps/:appId/apis/stepup/verify    —— 核验并换取票据
 * GET    /admin/v1/apps/switch-policy        —— 二次验证策略（是否要求票据）
 * PUT    /admin/v1/apps/switch-policy        —— 调整策略（**仅超管**）
 *
 * === 应用本身为什么只读 ===
 * 应用是**代码声明**的：一个应用 = `src/app/<app>/config.js`（app_id / 准入策略 / 默认角色）
 * + `src/api/<system>/system.json`（路由前缀与所属应用）。增删改都意味着加目录、改代码、
 * 重启，不是表单能表达的操作；而 `default_role` / `access` 一旦被随手改，后果是
 * "后台对所有人敞开"或"谁都进不来"——那必须走代码评审。
 *
 * === 接口开关为什么可写 ===
 * 它写的是 `guard_configs`（运行期配置，本来就有热改与审计），不是代码声明。
 * 但写入**不直接调 `setGuardConfig`**：必须经 `app/guard/services/config.service.js`，
 * 那里才有二次验证票据消费与放宽签名 —— 否则"关掉能开回来"就断了。
 *
 * 🔴 按应用授权：页面入口 `admin:app:read`；每个应用一个管理码
 *    `admin:app:<appId>:manage`。清单、接口树、开关三处都按它收口。
 *
 * 🔴 接口树的"归属"有两级：`app_id`（会话归属，私有 API 才写）与 `owner_app_id`
 *    （管理归属，共享 API 也写）。只写后者时，系统能在本页开关，但不参与
 *    `SESSION_APP_MISMATCH` 校验 —— 登录/授权类接口必须这样处理。
 *
 * @author yijiu2025
 * @since 2026-11-21
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { syncGuardConfigFromDb } from '../../guard-config.js';
import { ADMIN_PERMISSIONS } from '../../../app/admin/permission/index.js';
import {
  listAppsOverview,
  listAppCandidates,
  getAppDetail,
  canManageApp
} from '../../../app/admin/services/app-overview.service.js';
import {
  setAppStatus,
  installApp,
  uninstallApp,
  updateAppOverrides,
  requestAppRestart
} from '../../../app/admin/services/app-lifecycle.service.js';
import { listAppStates, isRestartRequested } from '../../../framework/config/app-lifecycle.js';
/* 前端挂载表（前缀唯一真相）：换签端点用它判「这个应用有没有前端页面」 */
import { listWebMounts } from '../../../framework/ingress/http/web-apps.js';
import {
  listAppSystems,
  toggleAppNode,
  updateAppNode,
  countAppApis,
  togglePatchOf
} from '../../../app/guard/services/app-api.service.js';
import * as stepupService from '../../../app/guard/services/stepup.service.js';
import { getApiSwitchPolicy, setApiSwitchPolicy } from '../../../app/guard/services/app-switch-policy.service.js';
import { isSuperAdmin } from '../../../app/guard/services/authority.js';
import { withFail } from '../../../app/admin/utils/respond.js';
import { validateImport, applyImport, uninstallImportedApp } from '../../../app/admin/services/app-import.service.js';
import {
  getImportKeyStatus,
  listKeys as listImportKeys,
  generate as generateImportKey,
  confirm as confirmImportKey,
  retire as retireImportKey,
  revoke as revokeImportKey
} from '../../../app/admin/services/app-key.service.js';
import { buildDevKit } from '../../../app/admin/services/app-devkit.service.js';
import { grantAppSession } from '../../../framework/security/auth/index.js';

/**
 * 断言操作者能管理该应用
 *
 * 路由级的 `requirePermission` 是静态的，而这里要按 appId 动态判定，
 * 所以放在 handler 里（与 roles / users 的 `assertCanManageUser` 同一模式）。
 *
 * @param {object} user `request.state.user`
 * @param {string} appId 应用标识
 * @throws {Error} 无权时抛出 403
 */
function assertCanManageApp(user, appId) {
  if (!canManageApp(user, appId)) {
    throw new Error(`FORBIDDEN:没有应用 ${appId} 的管理权限`);
  }
}

/**
 * 应用导入只允许超级管理员（即使持有 APP.LIFECYCLE 码也不行）
 *
 * @param {object} user `request.state.user`
 * @returns {void}
 */
function assertImportSuperAdmin(user) {
  if (!isSuperAdmin(user)) throw new Error('FORBIDDEN:应用导入仅允许超级管理员操作');
}

/**
 * 读取 multipart 上传：一个 zip 文件 + 若干文本字段
 *
 * @param {object} request Fastify 请求
 * @returns {Promise<{buffer: Buffer, fields: Record<string,string>}>} 上传内容
 */
async function readImportUpload(request) {
  if (typeof request.parts !== 'function') throw new Error('INVALID_PARAM:请使用 multipart/form-data 上传');
  let buffer = null;
  const fields = {};
  for await (const part of request.parts()) {
    if (part.type === 'file') {
      if (buffer) throw new Error('INVALID_PARAM:只能上传一个文件');
      if (part.fieldname !== 'file') throw new Error('INVALID_PARAM:文件字段名必须是 file');
      buffer = await part.toBuffer();
    } else {
      fields[part.fieldname] = String(part.value ?? '');
    }
  }
  if (!buffer || buffer.length === 0) throw new Error('INVALID_PARAM:没有收到 zip 文件');
  return { buffer, fields };
}

/**
 * 导入操作的二次验证票据载荷
 *
 * 既有 stepup 的 hashPatch 只挑 enabled/requireLogin/allowIps/allowRoles 四个字段，
 * 所以把摘要/应用标识/版本编码进这四项，票据才能与本次具体的包绑定
 * （否则任意 zip 都能复用同一张票）。
 *
 * @param {{sha256?: string, appId?: string, version?: number|string, action?: string}} info 操作要素
 * @returns {object} stepup patch
 */
function importStepupPatch({ sha256 = '', appId = '', version = '', action = 'import' } = {}) {
  return {
    enabled: action !== 'uninstall',
    requireLogin: true,
    allowIps: [String(sha256).toLowerCase()],
    allowRoles: [String(appId), String(version || action)]
  };
}

/**
 * 密钥操作的二次验证票据载荷
 *
 * 与 `importStepupPatch` 同一个理由：既有 stepup 的 hashPatch 只挑
 * `enabled / requireLogin / allowIps / allowRoles` 四个字段，其余会被丢掉。
 * 所以把「动作」与「目标 keyId」编码进这两个数组，票据才会与**这一次具体操作**绑定 ——
 * 否则一张批准「生成」的票可以拿去「撤销」，或批准撤销 A 的票拿去撤销 B。
 *
 * @param {{action?: string, keyId?: string}} info 操作要素
 * @returns {object} stepup patch
 */
function keyStepupPatch({ action = 'generate', keyId = '' } = {}) {
  return {
    enabled: action !== 'revoke',
    requireLogin: true,
    allowIps: [String(keyId || '-')],
    allowRoles: [String(action)]
  };
}

/** 接口树节点的可写字段（其余字段由守卫配置自己维护） */
const nodePatchSchema = {
  type: 'object',
  properties: {
    description: { type: 'string', maxLength: 255 },
    requireLogin: { type: 'boolean' },
    allowIps: { type: 'array', items: { type: 'string', maxLength: 64 }, maxItems: 50 },
    allowRoles: { type: 'array', items: { type: 'string', maxLength: 64 }, maxItems: 50 }
  },
  additionalProperties: false
};

async function registerAppRoutes(fastify) {
  registerGroupMetadata({
    name: 'adminApp',
    alias: '应用管理',
    description: '应用清单、授权数据规模与接口开关',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'adminAppSwitchPolicy',
    alias: '接口开关二次验证策略',
    method: 'GET',
    url: '/apps/switch-policy',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    /* 保护性接口：关掉它，应用管理与接口开关本身就打不开了 */
    critical: true,
    handler: withFail(async (request, reply) => {
      const policy = getApiSwitchPolicy();
      /* `canEdit` 决定前端要不要渲染那个开关：只有超管能改，普通应用管理员只读 */
      return reply.result.success('获取成功', { ...policy, canEdit: isSuperAdmin(request.state.user) });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppSwitchPolicyUpdate',
    alias: '调整接口开关二次验证策略',
    method: 'PUT',
    url: '/apps/switch-policy',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    /* 保护性接口：关掉它，应用管理与接口开关本身就打不开了 */
    critical: true,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: {
      body: {
        type: 'object',
        required: ['requireStepUp'],
        properties: { requireStepUp: { type: 'boolean' } },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      const res = await setApiSwitchPolicy({
        requireStepUp: request.body.requireStepUp,
        actor: request.state.user,
        request
      });
      if (!res.ok) {
        return reply
          .code(res.statusCode || 400)
          .send({ code: res.statusCode || 400, message: res.message, data: null });
      }
      return reply.result.success('策略已更新', res.policy);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppList',
    alias: '应用列表',
    method: 'GET',
    url: '/apps',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    /* 保护性接口：关掉它，应用管理与接口开关本身就打不开了 */
    critical: true,
    handler: withFail(async (request, reply) => {
      /*
       * 把操作者传进服务层：只返回**他有管理码**的应用（`admin:app:<appId>:manage`）。
       * 过滤放在数据源这一侧，前端拿到的就是"你能管的那些"，不需要再判一次。
       */
      const apps = await listAppsOverview(request.state.user);
      /*
       * 列表页也要显示"接口 N 个 / N 个已关闭"，同样先与 DB 对账一次（理由见 `GET /apis`）。
       * 这里是整页数据的入口，对一次账让下面的统计与抽屉里的树同源。
       */
      await syncGuardConfigFromDb();
      /* 接口开关统计在这里合并：服务层在 admin 域，接口树在 guard 域，两者不在同层 */
      const withApis = apps.map(app => ({ ...app, apis: countAppApis(app.appId) }));
      /* 冷重启提示：清单页据此显示 banner；不触发任何进程重启 */
      const pendingRestartCount = listAppStates().filter(state => state.pendingRestart).length;
      return reply.result.success('获取成功', {
        apps: withApis,
        total: withApis.length,
        pendingRestartCount,
        restartRequested: isRestartRequested()
      });
    })
  });

  /** 生命周期写入的公共参数：CAS 版本号 + 原因 */
  const lifecycleBody = (extra = {}) => ({
    type: 'object',
    required: [...(extra.required || [])],
    properties: {
      ...(extra.properties || {}),
      reason: { type: 'string', maxLength: 200 },
      expectedVersion: { type: 'integer', minimum: 0 }
    },
    additionalProperties: false
  });

  const appIdParams = {
    type: 'object',
    required: ['appId'],
    properties: { appId: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9][A-Za-z0-9_-]*$' } },
    additionalProperties: false
  };

  registerSecureRoute(fastify, {
    name: 'adminAppCandidates',
    alias: '可安装应用列表',
    method: 'GET',
    url: '/apps/candidates',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    critical: true,
    handler: withFail(async (request, reply) => {
      const apps = await listAppCandidates(request.state.user);
      return reply.result.success('获取成功', { apps, total: apps.length });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppRestartRequest',
    alias: '请求应用配置冷重启',
    method: 'POST',
    url: '/apps/restart',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    /* 只落标记；真正的重启由人工或部署侧 supervisor 完成 */
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: {
      body: { type: 'object', properties: { reason: { type: 'string', maxLength: 200 } }, additionalProperties: false }
    },
    handler: withFail(async (request, reply) => {
      const res = await requestAppRestart({
        actor: request.state.user,
        request,
        reason: request.body?.reason || ''
      });
      return reply.result.success('已记录重启请求', res);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppDetail',
    alias: '应用详情',
    method: 'GET',
    url: '/apps/:appId',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    critical: true,
    schema: { params: appIdParams },
    handler: withFail(async (request, reply) => {
      const appId = String(request.params.appId || '');
      assertCanManageApp(request.state.user, appId);
      const app = await getAppDetail(appId, request.state.user);
      if (!app) return reply.code(404).send({ code: 404, message: '应用不存在', data: null });
      /*
       * 🔴 接口统计必须在这里合并，且与列表页（`adminAppList`）同源。
       *
       * `getAppDetail` 属于 admin 域，接口树与统计在 guard 域（`countAppApis`），
       * 服务层不能跨域 import —— 所以统计由接口层补，列表页已经是这个写法。
       * 详情页漏这一步的后果（真实反馈）：列表行写「138 条」，点进详情却是
       * 「0 条 · 关闭 0」，看起来像这个应用的接口被清空了。
       *
       * 先对一次账再数：`syncGuardConfigFromDb()` 只做版本号比对，无变更不深合并，
       * 开销远小于"看到 30s 前的内存态做决策"（口径与 `GET /apps/:appId/apis` 一致）。
       */
      await syncGuardConfigFromDb();
      return reply.result.success('获取成功', { ...app, apis: countAppApis(appId) });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppConsole',
    alias: '应用控制台入口',
    method: 'GET',
    url: '/apps/:appId/console',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    schema: { params: appIdParams },
    handler: withFail(async (request, reply) => {
      const detail = await getAppDetail(request.params.appId, request.state.user);
      if (!detail) return reply.code(404).send({ code: 404, message: '应用不存在', data: null });
      return reply.result.success('获取成功', {
        appId: detail.appId,
        name: detail.name,
        console: detail.console
      });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppConsoleSession',
    alias: '进入应用控制台（换签）',
    method: 'POST',
    url: '/apps/:appId/console/session',
    requireLogin: true,
    /*
     * 权限不用 requirePermission 声明：放行判据是「能管这个应用」（admin:app:<appId>:manage，
     * 含 admin:app:* 通配与显式 deny 优先），它由 canManageApp 在 handler 里判，
     * 因为 requirePermission 只支持静态码。
     */
    config: { rateLimit: { max: 20, timeWindow: '1 minute', groupId: 'app-console-session' } },
    schema: { params: appIdParams },
    handler: withFail(async (request, reply) => {
      const appId = request.params.appId;
      const detail = await getAppDetail(appId, request.state.user);
      if (!detail) return reply.code(404).send({ code: 404, message: '应用不存在', data: null });
      if (!detail.console?.reachable) {
        return reply.code(403).send({
          code: 403,
          message: '没有该应用控制台的访问权限',
          data: { reason: 'CONSOLE_DENIED', appId }
        });
      }
      const granted = await grantAppSession({
        appId,
        actor: request.state.user,
        request,
        reply
      });
      if (!granted.ok) {
        return reply.code(granted.statusCode).send(granted.body);
      }
      return reply.result.success('已进入控制台', {
        appId,
        mode: detail.console.mode,
        url: detail.console.url
      });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppWebSession',
    alias: '进入应用前端（换签）',
    method: 'POST',
    url: '/apps/:appId/web/session',
    requireLogin: true,
    /*
     * 🔴 这里**不能**声明 requirePermission，也**不能**用 `getAppDetail` 判存在：
     *    调用者是应用自己的前端（普通登录用户），不是管理员。用管理码收口的话
     *    非管理员进自己的应用会被判 404，整个应用打不开。
     *
     *    判据换成「这个应用有没有对外的前端挂载点」：没有挂载点就没有页面，
     *    也就不该有人替它换签（否则任何登录用户都能给自己发一张 API-only 应用的
     *    `sid_<app>`，虽然后面 `checkAppAccess` 还会再判一次准入，但没必要开这个口）。
     *
     * 🔴 为什么需要这条端点（而不是让应用直接读 `sid_admin`）：
     *    `session.cookieScopedByApp` 已开 ⇒ cookie 名是 `sid_<appId>`，
     *    **同源也不共享会话**。应用要想有自己的 cookie，只能换签 —— 这就是
     *    `grantAppSession` 的用途，与「进入控制台」那条端点同一个实现，
     *    区别只是准入判据从「能管这个应用」放宽到「这个应用有前端页面」。
     *    换签不扩权：`createSession` 会按目标 appId 重新加载角色与权限。
     */
    config: { rateLimit: { max: 30, timeWindow: '1 minute', groupId: 'app-web-session' } },
    schema: { params: appIdParams },
    handler: withFail(async (request, reply) => {
      const appId = String(request.params.appId || '');
      const mount = listWebMounts().find(item => item.console !== true && item.appId === appId) || null;
      if (!mount) {
        return reply.code(404).send({
          code: 404,
          message: '该应用没有前端入口',
          data: { reason: 'NO_WEB_ENTRY', appId }
        });
      }
      const granted = await grantAppSession({
        appId,
        actor: request.state.user,
        request,
        reply
      });
      if (!granted.ok) {
        return reply.code(granted.statusCode).send(granted.body);
      }
      return reply.result.success('已获得应用会话', {
        appId,
        prefix: mount.prefix,
        url: `${mount.prefix}/`
      });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppStatusUpdate',
    alias: '启用或停用应用',
    method: 'PUT',
    url: '/apps/:appId/status',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: {
      params: appIdParams,
      body: lifecycleBody({
        required: ['status'],
        properties: { status: { type: 'string', enum: ['enabled', 'disabled'] } }
      })
    },
    handler: withFail(async (request, reply) => {
      const appId = String(request.params.appId || '');
      assertCanManageApp(request.state.user, appId);
      const res = await setAppStatus({
        appId,
        status: request.body.status,
        reason: request.body.reason,
        expectedVersion: request.body.expectedVersion,
        actor: request.state.user,
        request
      });
      return reply.result.success('状态已更新，重启后生效', res);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppInstall',
    alias: '安装应用',
    method: 'POST',
    url: '/apps/:appId/install',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: { params: appIdParams, body: lifecycleBody() },
    handler: withFail(async (request, reply) => {
      const appId = String(request.params.appId || '');
      assertCanManageApp(request.state.user, appId);
      const res = await installApp({
        appId,
        reason: request.body?.reason,
        expectedVersion: request.body?.expectedVersion,
        actor: request.state.user,
        request
      });
      return reply.result.success('已安装，重启后生效', res);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppUninstall',
    alias: '卸载应用',
    method: 'POST',
    url: '/apps/:appId/uninstall',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: {
      params: appIdParams,
      body: lifecycleBody({
        required: ['confirmAppId'],
        properties: { confirmAppId: { type: 'string', minLength: 1, maxLength: 64 } }
      })
    },
    handler: withFail(async (request, reply) => {
      const appId = String(request.params.appId || '');
      assertCanManageApp(request.state.user, appId);
      const res = await uninstallApp({
        appId,
        confirmAppId: request.body.confirmAppId,
        reason: request.body.reason,
        expectedVersion: request.body.expectedVersion,
        actor: request.state.user,
        request
      });
      return reply.result.success('已卸载，重启后生效', res);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppUpdate',
    alias: '编辑应用展示信息',
    method: 'PATCH',
    url: '/apps/:appId',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.MANAGE,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: {
      params: appIdParams,
      body: lifecycleBody({
        required: ['patch'],
        properties: {
          patch: {
            type: 'object',
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 64 },
              description: { type: 'string', maxLength: 255 }
            },
            additionalProperties: false
          }
        }
      })
    },
    handler: withFail(async (request, reply) => {
      const appId = String(request.params.appId || '');
      assertCanManageApp(request.state.user, appId);
      const res = await updateAppOverrides({
        appId,
        patch: request.body.patch,
        reason: request.body.reason,
        expectedVersion: request.body.expectedVersion,
        actor: request.state.user,
        request
      });
      return reply.result.success('已保存', res);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppApis',
    alias: '应用接口树',
    method: 'GET',
    url: '/apps/:appId/apis',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    /* 保护性接口：关掉它，应用管理与接口开关本身就打不开了 */
    critical: true,
    handler: withFail(async (request, reply) => {
      const appId = String(request.params.appId || '');
      assertCanManageApp(request.state.user, appId);

      /*
       * 🔴 读之前**先跟 DB 对一次账**。
       *
       * 守卫配置的运行期真相在内存（请求期判定要零 IO），DB 是持久层；多实例之间靠
       * `startGuardConfigSync` 每 30s 轮询对齐。于是"在 A 实例改、在 B 实例看"最多有
       * 30s 的窗口 —— 对一张运维开关表，看到旧状态再去点一下，等于用错误的当前值做决策
       * （后端按"取反"执行，结果正好相反）。
       *
       * `syncGuardConfigFromDb()` 只做版本号比对（一行一查、无变更不做深合并），
       * 开销远小于"每秒轮询"，所以放在**打开页面的那一刻**做一次是对的。
       */
      await syncGuardConfigFromDb();

      const systems = listAppSystems(appId);
      return reply.result.success('获取成功', { appId, systems, total: systems.length });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppApiToggle',
    alias: '切换接口开关',
    method: 'POST',
    url: '/apps/:appId/apis/toggle',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    /* 保护性接口：关掉它，应用管理与接口开关本身就打不开了 */
    critical: true,
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    schema: {
      body: {
        type: 'object',
        required: ['systemKey'],
        properties: {
          systemKey: { type: 'string', minLength: 1, maxLength: 64 },
          groupKey: { type: 'string', maxLength: 64 },
          apiKey: { type: 'string', maxLength: 128 },
          /** 二次验证票据：关闭与重开都要求（防止误关/越权放宽） */
          stepupToken: { type: 'string', maxLength: 512 }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      const appId = String(request.params.appId || '');
      assertCanManageApp(request.state.user, appId);

      const res = await toggleAppNode({
        appId,
        systemKey: request.body.systemKey,
        groupKey: request.body.groupKey || null,
        apiKey: request.body.apiKey || null,
        request,
        /* 票据优先取 header（与旧面板一致），body 兼容旧前端 */
        stepupToken: request.headers['x-stepup-token'] || request.body.stepupToken || null
      });

      if (!res.ok) {
        /* `stepup_required` 要原样告诉前端"去走二次验证"，不能糊成 403 */
        if (res.code === 'stepup_required' || res.statusCode === 428) {
          return reply.code(409).send({
            code: 409,
            message: res.message || '该操作需要二次验证',
            data: { reason: 'stepup_required', changes: res.changes || [] }
          });
        }
        return reply.code(res.statusCode || 400).send({
          code: res.statusCode || 400,
          message: res.message || '切换失败',
          data: null
        });
      }

      return reply.result.success('已切换', { enabled: res.enabled });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppApiUpdate',
    alias: '编辑接口配置',
    method: 'PATCH',
    url: '/apps/:appId/apis',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    /* 保护性接口：关掉它，应用管理与接口开关本身就打不开了 */
    critical: true,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: {
      body: {
        type: 'object',
        required: ['systemKey', 'patch'],
        properties: {
          systemKey: { type: 'string', minLength: 1, maxLength: 64 },
          groupKey: { type: 'string', maxLength: 64 },
          apiKey: { type: 'string', maxLength: 128 },
          stepupToken: { type: 'string', maxLength: 512 },
          patch: nodePatchSchema
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      const appId = String(request.params.appId || '');
      assertCanManageApp(request.state.user, appId);

      const res = await updateAppNode({
        appId,
        systemKey: request.body.systemKey,
        groupKey: request.body.groupKey || null,
        apiKey: request.body.apiKey || null,
        patch: request.body.patch,
        request,
        stepupToken: request.headers['x-stepup-token'] || request.body.stepupToken || null
      });

      if (!res.ok) {
        if (res.code === 'stepup_required' || res.statusCode === 428) {
          return reply.code(409).send({
            code: 409,
            message: res.message || '该操作需要二次验证',
            data: { reason: 'stepup_required', changes: res.changes || [] }
          });
        }
        return reply.code(res.statusCode || 400).send({
          code: res.statusCode || 400,
          message: res.message || '保存失败',
          data: null
        });
      }

      return reply.result.success('已保存', { node: res.node });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppApiStepUpChallenge',
    alias: '接口开关二次认证',
    method: 'POST',
    url: '/apps/:appId/apis/stepup/challenge',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    /* 保护性接口：关掉它，应用管理与接口开关本身就打不开了 */
    critical: true,
    // 发码有外部副作用，单独限频
    config: { rateLimit: { max: 10, timeWindow: '1 minute', groupId: 'adminAppStepupChallenge' } },
    schema: {
      body: {
        type: 'object',
        required: ['systemKey', 'action'],
        properties: {
          systemKey: { type: 'string', minLength: 1, maxLength: 64 },
          groupKey: { type: 'string', maxLength: 64 },
          apiKey: { type: 'string', maxLength: 128 },
          /** `toggle` = 由服务端按当前状态算 patch；`patch` = 用 body.patch 原样 */
          action: { type: 'string', enum: ['toggle', 'patch'] },
          patch: nodePatchSchema,
          reason: { type: 'string', maxLength: 200 },
          method: { type: 'string', enum: ['email', 'password'] }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      const appId = String(request.params.appId || '');
      assertCanManageApp(request.state.user, appId);

      const body = request.body;
      let patch = body.patch;
      if (body.action === 'toggle') {
        /* 🔴 patch 必须由服务端按当前状态算：票据绑定 patchHash，前端算的会过期失配 */
        const computed = togglePatchOf({
          appId,
          systemKey: body.systemKey,
          groupKey: body.groupKey || null,
          apiKey: body.apiKey || null
        });
        if (!computed.ok) {
          return reply.code(computed.statusCode || 400).send({
            code: computed.statusCode || 400,
            message: computed.message,
            data: null
          });
        }
        patch = computed.patch;
      }
      if (!patch || typeof patch !== 'object') {
        return reply.code(400).send({ code: 400, message: '缺少变更内容', data: null });
      }

      const res = await stepupService.createChallenge({
        system: body.systemKey,
        group: body.groupKey || null,
        apiKey: body.apiKey || null,
        patch,
        reason: body.reason,
        method: body.method,
        request
      });
      if (!res.ok) {
        return reply
          .code(res.statusCode || 400)
          .send({ code: res.statusCode || 400, message: res.message, data: null });
      }
      return reply.result.success('认证已发起', {
        challengeId: res.challengeId,
        method: res.method,
        maskedTarget: res.maskedTarget,
        expiresIn: res.expiresIn,
        /** 服务端算出的 patch，前端原样带回来即可（便于排查"为什么失配"） */
        patch
      });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppApiStepUpVerify',
    alias: '核验接口开关二次认证',
    method: 'POST',
    url: '/apps/:appId/apis/stepup/verify',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    /* 保护性接口：关掉它，应用管理与接口开关本身就打不开了 */
    critical: true,
    config: { rateLimit: { max: 20, timeWindow: '1 minute', groupId: 'adminAppStepupVerify' } },
    schema: {
      body: {
        type: 'object',
        required: ['challengeId'],
        properties: {
          challengeId: { type: 'string', minLength: 1, maxLength: 128 },
          code: { type: 'string', maxLength: 32 },
          password: { type: 'string', maxLength: 128 }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      const appId = String(request.params.appId || '');
      assertCanManageApp(request.state.user, appId);

      const res = await stepupService.verifyChallenge({
        challengeId: request.body.challengeId,
        code: request.body.code,
        password: request.body.password,
        request
      });
      if (!res.ok) {
        return reply
          .code(res.statusCode || 400)
          .send({ code: res.statusCode || 400, message: res.message, data: null });
      }
      return reply.result.success('认证通过', { ticket: res.ticket, expiresIn: res.expiresIn, method: res.method });
    })
  });

  /*
   * ══════════════════════════════════════════════════════════════════
   * 验签密钥（生成 / 交付确认 / 轮换 / 撤销）
   * ══════════════════════════════════════════════════════════════════
   * 模型：平台生成密钥对，公钥自动生效，**私钥只在生成响应里出现一次**，
   * 此后服务端也拿不出来 —— 所以「只能下载一次」不是限流，是物理上只有那一瞬。
   * 设计依据：`docs/standards/app-import-key-lifecycle.md`
   *
   * 🔴 这里**不再提供**「把当前公钥展示给导入者」的接口（原 `/apps/import/public-key`）：
   *    导入者不需要看见密钥，他只需要知道「就绪 / 未就绪」。公钥全文只给密钥管理页。
   */

  registerSecureRoute(fastify, {
    name: 'adminAppImportKeyStatus',
    alias: '导入前检查验签密钥',
    method: 'GET',
    url: '/apps/import/keys/status',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    handler: withFail(async (request, reply) => {
      return reply.result.success('获取成功', getImportKeyStatus());
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppImportKeyList',
    alias: '验签密钥列表',
    method: 'GET',
    url: '/apps/import/keys',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    critical: true,
    handler: withFail(async (request, reply) => {
      return reply.result.success('获取成功', listImportKeys());
    })
  });

  /*
   * 二次认证：与导入包共用既有 stepup 机制（challenge → verify → consume）。
   * 三种高危动作（生成 / 退休 / 撤销）共用一个发码入口，用 `action` 分流，
   * 票据通过 `keyStepupPatch` 与「动作 + 目标 keyId」绑定。
   */
  registerSecureRoute(fastify, {
    name: 'adminAppImportKeyStepupChallenge',
    alias: '密钥操作二次认证',
    method: 'POST',
    url: '/apps/import/keys/stepup/challenge',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    critical: true,
    config: { rateLimit: { max: 10, timeWindow: '1 minute', groupId: 'adminAppImportKeyStepup' } },
    schema: {
      body: {
        type: 'object',
        required: ['action', 'reason', 'method'],
        properties: {
          action: { type: 'string', enum: ['generate', 'retire', 'revoke'] },
          keyId: { type: 'string', maxLength: 64 },
          reason: { type: 'string', minLength: 4, maxLength: 200 },
          method: { type: 'string', enum: ['email', 'password'] }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      assertImportSuperAdmin(request.state.user);
      const body = request.body;
      /*
       * 只有「生成」可以不带 keyId —— 其它两种动作必须指明目标。
       * 少了这道判断，retire/revoke 会拿到 `-` 作为目标，票据校验通过后
       * 才发现没有对象可操作，报错位置离真因很远。
       */
      if (body.action !== 'generate' && !body.keyId) throw new Error('INVALID_PARAM:请指定要操作的密钥');

      const res = await stepupService.createChallenge({
        system: 'admin',
        group: 'apps',
        apiKey: 'import-key',
        patch: keyStepupPatch({ action: body.action, keyId: body.keyId }),
        reason: body.reason,
        method: body.method,
        request
      });
      if (!res.ok) {
        return reply
          .code(res.statusCode || 400)
          .send({ code: res.statusCode || 400, message: res.message, data: null });
      }
      return reply.result.success('认证已发起', {
        challengeId: res.challengeId,
        method: res.method,
        maskedTarget: res.maskedTarget,
        expiresIn: res.expiresIn
      });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppImportKeyStepupVerify',
    alias: '核验密钥操作二次认证',
    method: 'POST',
    url: '/apps/import/keys/stepup/verify',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    critical: true,
    config: { rateLimit: { max: 20, timeWindow: '1 minute', groupId: 'adminAppImportKeyStepup' } },
    schema: {
      body: {
        type: 'object',
        required: ['challengeId'],
        properties: {
          challengeId: { type: 'string', minLength: 1, maxLength: 128 },
          code: { type: 'string', maxLength: 32 },
          password: { type: 'string', maxLength: 128 }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      assertImportSuperAdmin(request.state.user);
      const res = await stepupService.verifyChallenge({
        challengeId: request.body.challengeId,
        code: request.body.code,
        password: request.body.password,
        request
      });
      if (!res.ok) {
        return reply
          .code(res.statusCode || 400)
          .send({ code: res.statusCode || 400, message: res.message, data: null });
      }
      return reply.result.success('认证通过', { ticket: res.ticket, expiresIn: res.expiresIn, method: res.method });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppImportKeyGenerate',
    alias: '生成应用验签密钥',
    method: 'POST',
    url: '/apps/import/keys/generate',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    critical: true,
    config: { rateLimit: { max: 5, timeWindow: '1 minute', groupId: 'adminAppImportKeyStepup' } },
    schema: {
      body: {
        type: 'object',
        required: ['ticket', 'reason', 'passphrase'],
        properties: {
          ticket: { type: 'string', minLength: 16, maxLength: 256 },
          reason: { type: 'string', minLength: 4, maxLength: 200 },
          note: { type: 'string', maxLength: 200 },
          /*
           * 🔴 私钥口令是**必填**，没有「不加密」这个分支。
           *    长度 12 与服务层 `key-store.js` 的 PRIVATE_KEY_MIN_PASSPHRASE 同值 ——
           *    这里只是让明显不合法的请求早点死在 schema，判据仍在服务层（单一来源）。
           *    口令不出现在任何响应里，也不会被审计/日志记录。
           */
          passphrase: { type: 'string', minLength: 12, maxLength: 128 }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      assertImportSuperAdmin(request.state.user);
      const consumed = await stepupService.consumeTicket({
        token: request.body.ticket,
        system: 'admin',
        group: 'apps',
        apiKey: 'import-key',
        patch: keyStepupPatch({ action: 'generate' }),
        request
      });
      if (!consumed.ok) {
        return reply
          .code(consumed.statusCode || 428)
          .send({ code: consumed.statusCode || 428, message: consumed.message, data: null });
      }

      const result = await generateImportKey({
        request,
        reason: request.body.reason,
        note: request.body.note || '',
        passphrase: request.body.passphrase
      });
      return reply.result.success('密钥已生成，请立即保存私钥', result);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppImportKeyAck',
    alias: '确认已保存私钥',
    method: 'POST',
    url: '/apps/import/keys/:keyId/ack',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    schema: {
      params: { type: 'object', required: ['keyId'], properties: { keyId: { type: 'string', maxLength: 64 } } }
    },
    handler: withFail(async (request, reply) => {
      const result = await confirmImportKey({ keyId: request.params.keyId, request });
      return reply.result.success('已记录', result);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppImportKeyRetire',
    alias: '退休应用验签密钥',
    method: 'POST',
    url: '/apps/import/keys/:keyId/retire',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    critical: true,
    schema: {
      params: { type: 'object', required: ['keyId'], properties: { keyId: { type: 'string', maxLength: 64 } } },
      body: {
        type: 'object',
        required: ['ticket', 'reason'],
        properties: {
          ticket: { type: 'string', minLength: 16, maxLength: 256 },
          reason: { type: 'string', minLength: 4, maxLength: 200 }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      assertImportSuperAdmin(request.state.user);
      const keyId = request.params.keyId;
      const consumed = await stepupService.consumeTicket({
        token: request.body.ticket,
        system: 'admin',
        group: 'apps',
        apiKey: 'import-key',
        patch: keyStepupPatch({ action: 'retire', keyId }),
        request
      });
      if (!consumed.ok) {
        return reply
          .code(consumed.statusCode || 428)
          .send({ code: consumed.statusCode || 428, message: consumed.message, data: null });
      }
      const result = await retireImportKey({ keyId, reason: request.body.reason, request });
      return reply.result.success('密钥已退休，旧包仍可验签', result);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppImportKeyRevoke',
    alias: '撤销应用验签密钥',
    method: 'POST',
    url: '/apps/import/keys/:keyId/revoke',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    critical: true,
    schema: {
      params: { type: 'object', required: ['keyId'], properties: { keyId: { type: 'string', maxLength: 64 } } },
      body: {
        type: 'object',
        required: ['ticket', 'reason'],
        properties: {
          ticket: { type: 'string', minLength: 16, maxLength: 256 },
          reason: { type: 'string', minLength: 4, maxLength: 200 }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      assertImportSuperAdmin(request.state.user);
      const keyId = request.params.keyId;
      const consumed = await stepupService.consumeTicket({
        token: request.body.ticket,
        system: 'admin',
        group: 'apps',
        apiKey: 'import-key',
        patch: keyStepupPatch({ action: 'revoke', keyId }),
        request
      });
      if (!consumed.ok) {
        return reply
          .code(consumed.statusCode || 428)
          .send({ code: consumed.statusCode || 428, message: consumed.message, data: null });
      }
      const result = await revokeImportKey({ keyId, reason: request.body.reason, request });
      return reply.result.success('密钥已撤销，用该密钥签名的包将无法再导入', result);
    })
  });

  /*
   * 应用开发工具包：打包教程 + 开发要求 + 与服务端同源的签名脚本 + 最小示例应用。
   * 走二进制直出（`reply.send(buffer)`），不套 `{code,message,data}` 信封 ——
   * 信封是给 JSON 用的，套在 zip 上会让浏览器收到一个损坏的压缩包。
   */
  registerSecureRoute(fastify, {
    name: 'adminAppImportDevKit',
    alias: '下载应用开发工具包',
    method: 'GET',
    url: '/apps/import/dev-kit',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.READ,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    handler: withFail(async (request, reply) => {
      const kit = buildDevKit();
      reply.header('Content-Type', 'application/zip');
      // 文件名固定英文 + 日期：中文文件名在某些代理链上会被二次编码成乱码
      reply.header('Content-Disposition', `attachment; filename="${kit.filename}"`);
      reply.header('Content-Length', String(kit.buffer.length));
      return reply.send(kit.buffer);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppImportValidate',
    alias: '校验应用安装包',
    method: 'POST',
    url: '/apps/import/validate',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    critical: true,
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    handler: withFail(async (request, reply) => {
      assertImportSuperAdmin(request.state.user);
      const { buffer, fields } = await readImportUpload(request);
      const result = await validateImport(buffer, request.state.user, {
        expectedSha256: fields.expectedSha256
      });
      return reply.result.success('校验完成', result);
    })
  });

  /*
   * 导入的高危二次验证复用既有 stepup 票据机制（challenge → verify → consume）：
   * 前端拿 validate 返回的 sha256/appId/version 申请票据，apply 时随表单回传。
   * 票据由服务端按**复核后的包内容**重算 patchHash，调包必定失配。
   */
  registerSecureRoute(fastify, {
    name: 'adminAppImportStepupChallenge',
    alias: '导入应用二次认证',
    method: 'POST',
    url: '/apps/import/stepup/challenge',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    critical: true,
    config: { rateLimit: { max: 10, timeWindow: '1 minute', groupId: 'adminAppImportStepup' } },
    schema: {
      body: {
        type: 'object',
        required: ['sha256', 'appId', 'reason', 'method'],
        properties: {
          sha256: { type: 'string', minLength: 64, maxLength: 64, pattern: '^[a-fA-F0-9]{64}$' },
          appId: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9][A-Za-z0-9_-]*$' },
          version: { type: 'string', maxLength: 64 },
          action: { type: 'string', enum: ['import', 'uninstall'] },
          reason: { type: 'string', minLength: 4, maxLength: 200 },
          method: { type: 'string', enum: ['email', 'password'] }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      assertImportSuperAdmin(request.state.user);
      const body = request.body;
      const patch = importStepupPatch({
        sha256: body.sha256,
        appId: body.appId,
        version: body.version,
        action: body.action || 'import'
      });
      const res = await stepupService.createChallenge({
        system: 'admin',
        group: 'apps',
        apiKey: 'import',
        patch,
        reason: body.reason,
        method: body.method,
        request
      });
      if (!res.ok) {
        return reply
          .code(res.statusCode || 400)
          .send({ code: res.statusCode || 400, message: res.message, data: null });
      }
      return reply.result.success('认证已发起', {
        challengeId: res.challengeId,
        method: res.method,
        maskedTarget: res.maskedTarget,
        expiresIn: res.expiresIn
      });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppImportStepupVerify',
    alias: '核验导入应用二次认证',
    method: 'POST',
    url: '/apps/import/stepup/verify',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    critical: true,
    config: { rateLimit: { max: 20, timeWindow: '1 minute', groupId: 'adminAppImportStepup' } },
    schema: {
      body: {
        type: 'object',
        required: ['challengeId'],
        properties: {
          challengeId: { type: 'string', minLength: 1, maxLength: 128 },
          code: { type: 'string', maxLength: 32 },
          password: { type: 'string', maxLength: 128 }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      assertImportSuperAdmin(request.state.user);
      const res = await stepupService.verifyChallenge({
        challengeId: request.body.challengeId,
        code: request.body.code,
        password: request.body.password,
        request
      });
      if (!res.ok) {
        return reply
          .code(res.statusCode || 400)
          .send({ code: res.statusCode || 400, message: res.message, data: null });
      }
      return reply.result.success('认证通过', { ticket: res.ticket, expiresIn: res.expiresIn, method: res.method });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppImportApply',
    alias: '导入或升级应用',
    method: 'POST',
    url: '/apps/import/apply',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    critical: true,
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    handler: withFail(async (request, reply) => {
      assertImportSuperAdmin(request.state.user);
      const { buffer, fields } = await readImportUpload(request);
      /* 先只读校验一次：票据要绑定复核后的包摘要，调包即失配 */
      const checked = await validateImport(buffer, request.state.user, {
        expectedSha256: fields.expectedSha256
      });
      const ticket = request.headers['x-stepup-token'] || fields.stepupToken || '';
      const ticketCheck = await stepupService.consumeTicket({
        token: ticket,
        system: 'admin',
        group: 'apps',
        apiKey: 'import',
        patch: importStepupPatch({
          sha256: checked.sha256,
          appId: checked.manifest.appId,
          version: checked.manifest.version
        }),
        request
      });
      if (!ticketCheck.ok) {
        throw new Error(`STEPUP_REQUIRED:${ticketCheck.message}`);
      }
      const result = await applyImport({
        buffer,
        expectedSha256: fields.expectedSha256 || checked.sha256,
        expectedVersion:
          fields.expectedVersion === undefined || fields.expectedVersion === ''
            ? undefined
            : Number(fields.expectedVersion),
        confirmAppId: fields.confirmAppId,
        reason: fields.reason || '',
        actor: request.state.user,
        request
      });
      return reply.result.success('导入完成，重启后生效', result);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminAppImportUninstall',
    alias: '卸载导入应用（删源码，保留迁移记录）',
    method: 'POST',
    url: '/apps/import/uninstall',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.APP.LIFECYCLE,
    critical: true,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: {
      body: {
        type: 'object',
        required: ['appId', 'confirmAppId', 'sha256', 'reason'],
        properties: {
          appId: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9][A-Za-z0-9_-]*$' },
          confirmAppId: { type: 'string', minLength: 1, maxLength: 64 },
          sha256: { type: 'string', minLength: 64, maxLength: 64, pattern: '^[a-fA-F0-9]{64}$' },
          reason: { type: 'string', minLength: 4, maxLength: 200 },
          expectedVersion: { type: 'integer', minimum: 0 }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      assertImportSuperAdmin(request.state.user);
      const body = request.body;
      const ticket = request.headers['x-stepup-token'] || '';
      const ticketCheck = await stepupService.consumeTicket({
        token: ticket,
        system: 'admin',
        group: 'apps',
        apiKey: 'import',
        patch: importStepupPatch({ sha256: body.sha256, appId: body.appId, action: 'uninstall' }),
        request
      });
      if (!ticketCheck.ok) throw new Error(`STEPUP_REQUIRED:${ticketCheck.message}`);
      const result = await uninstallImportedApp({
        appId: body.appId,
        confirmAppId: body.confirmAppId,
        expectedVersion: body.expectedVersion,
        reason: body.reason,
        actor: request.state.user,
        request
      });
      return reply.result.success('已卸载，重启后生效', result);
    })
  });
}

export default registerAppRoutes;

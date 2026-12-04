/**
 * 应用扫描加载器（合并原 09-pbac + 10-seed-clients + 11-apps）
 *
 * 扫描 src/app/ 下的每个应用文件夹，统一执行：
 * 1. 读取应用配置（config.js）
 * 2. 加载 permission/index.js 权限常量
 * 3. 加载 permission/roles.js 角色定义
 * 4. 同步 PBAC 角色到数据库
 * 5. 注册 OAuth 客户端（config.oauth_client）
 * 6. 调用 init 函数注册应用插件
 *
 * 冷重启门控：状态为 disabled / uninstalled 的应用整体跳过（不读 config.js、
 * 不注册权限/角色/OAuth/init/rootPlugins）。disabled 应用仍登记一份来自 manifest 的
 * 最小配置，供请求期按 appId 识别；uninstalled 应用完全不登记，成为"可安装候选"。
 * 被跳过的角色定义不会进 roleRegistry，默认角色审计也就不会对它们误报。
 *
 * @author yijiu2025
 * @since 2026-08-17
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { getModel } from '../../../persistence/db/index.js';
import { C } from '../../../../utils/index.js';
import { roleRegistry, auditDefaultRoles } from '../../../security/pbac/index.js';
import { registerAppConfig, listAppConfigs } from '../../../config/app-registry.js';
import { getAppState, initializeAppLifecycleOnBoot } from '../../../config/app-lifecycle.js';
import { readAppManifest } from '../../../config/app-manifest.js';
import { createLogger } from '../../../support/log/index.js';

const log = createLogger('framework.loader.registry.10-apps');

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * @param {import('fastify').FastifyInstance} app Fastify 实例
 * @param {{appsDir?: string, getAppState?: Function, skipBootInit?: boolean}} [options={}] 可注入项（测试用）
 * @returns {Promise<void>}
 */
const appsLoader = async (app, options = {}) => {
  const appsDir = options.appsDir || path.resolve(__dirname, '../../../../app');
  const readState = options.getAppState || getAppState;
  if (!options.skipBootInit) initializeAppLifecycleOnBoot();

  if (!fs.existsSync(appsDir)) {
    log.dev(`ℹ️ [Apps] ${C.cyan}src/app/ 目录不存在，跳过应用加载${C.reset}`);
    return;
  }

  const entries = fs.readdirSync(appsDir, { withFileTypes: true });
  const appDirs = entries.filter(e => e.isDirectory());
  let loadedCount = 0;

  // ============== 阶段 1：扫描应用，加载配置/权限/角色/OAuth 客户端 ==============

  for (const dir of appDirs) {
    const appPath = path.join(appsDir, dir.name);
    const manifest = readAppManifest(dir.name, appsDir);
    let state;
    try {
      state = readState(dir.name);
    } catch {
      state = { status: 'enabled' };
    }
    const status = state?.status || 'enabled';

    /* 卸载：源码保留在磁盘上，但运行时完全不认识它 */
    if (status === 'uninstalled') {
      log.always(`ℹ️ [Apps] ${C.yellow}${manifest?.name || dir.name} 已卸载，跳过加载${C.reset}`);
      continue;
    }

    /* 停用：只登记最小配置（请求期识别用），不加载任何应用代码 */
    if (status === 'disabled') {
      registerAppConfig({
        app_id: manifest?.appId || dir.name,
        name: manifest?.name || dir.name,
        builtin: manifest?.builtin === true,
        __appLifecycleDisabled: true
      });
      log.always(`ℹ️ [Apps] ${C.yellow}${manifest?.name || dir.name} 已停用，等待重启后生效${C.reset}`);
      continue;
    }

    // 1. 加载应用配置（config.js）
    let appConfig = null;
    const configPath = path.join(appPath, 'config.js');
    if (fs.existsSync(configPath)) {
      try {
        const fileUrl = pathToFileURL(configPath).href;
        const mod = await import(fileUrl);
        appConfig = mod.default || mod;
        // 登记到运行时注册表：请求期（登录闸门 / 权限命名空间映射）按 app_id 反查
        registerAppConfig(appConfig);
        log.dev(`📦 [Apps] ${C.cyan}加载应用: ${appConfig.name || dir.name}${C.reset}`);
      } catch (err) {
        log.error(`❌ [Apps] ${C.red}加载配置失败 [${dir.name}]${C.reset}`, err);
        throw err;
      }
    }

    // 2. 加载权限定义（permission/index.js）
    const permIndexPath = path.join(appPath, 'permission', 'index.js');
    if (fs.existsSync(permIndexPath)) {
      try {
        const fileUrl = pathToFileURL(permIndexPath).href;
        await import(fileUrl);
        log.dev(`📦 [Apps] ${C.cyan}权限定义已加载: ${dir.name}${C.reset}`);
      } catch (err) {
        log.error(`❌ [Apps] ${C.red}加载权限失败 [${dir.name}]${C.reset}`, err);
        throw err;
      }
    }

    // 3. 加载角色定义（permission/roles.js）
    const permRolesPath = path.join(appPath, 'permission', 'roles.js');
    if (fs.existsSync(permRolesPath)) {
      try {
        const fileUrl = pathToFileURL(permRolesPath).href;
        await import(fileUrl);
        log.dev(`📦 [Apps] ${C.cyan}角色定义已加载: ${dir.name}${C.reset}`);
      } catch (err) {
        log.error(`❌ [Apps] ${C.red}加载角色失败 [${dir.name}]${C.reset}`, err);
        throw err;
      }
    }

    // 4. 注册 OAuth 客户端（config.oauth_client）
    if (appConfig?.oauth_client) {
      const OauthClient = getModel('OauthClient');
      if (OauthClient) {
        try {
          const client = appConfig.oauth_client;
          const exist = await OauthClient.findByPk(client.client_id);

          if (!exist) {
            await OauthClient.create(client);
            log.dev(`🌱 [Seed] ${C.cyan}OAuth 初始化客户端: ${client.client_id}${C.reset}`);
          } else {
            await exist.update({
              client_name: client.client_name,
              redirect_uris: client.redirect_uris,
              grant_types: client.grant_types,
              response_types: client.response_types,
              scope: client.scope,
              scope_metadata: client.scope_metadata || null,
              token_endpoint_auth_method: client.token_endpoint_auth_method,
              application_type: client.application_type,
              skip_consent: client.skip_consent ?? false
            });
            log.dev(`🌱 [Seed] ${C.cyan}OAuth 同步更新客户端: ${client.client_id}${C.reset}`);
          }
        } catch (err) {
          log.error(`❌ [Seed] ${C.red}OAuth 客户端注册失败 [${dir.name}]${C.reset}`, err);
        }
      }
    }

    // 5. 调用 init 函数注册应用插件（如 config.js 中定义了 init）
    //
    // ⚠️ init 运行在**独立封装作用域**里：它内部 addHook 的钩子只对同一作用域内
    //    之后注册的路由生效，而业务路由由 08-api 提前注册在根作用域 —— 因此
    //    "在 init 里 addHook" 对真实 API 是**不生效**的（静默失效）。
    //    需要覆盖全应用路由的插件必须走 rootPlugins（下面 5.1），在根作用域注册。
    if (appConfig?.init && typeof appConfig.init === 'function') {
      await app.register(appConfig.init);
    }

    // 5.1 需要注册在**根作用域**的插件（如全局 preHandler 钩子）
    if (Array.isArray(appConfig?.rootPlugins)) {
      for (const plugin of appConfig.rootPlugins) {
        await app.register(plugin);
      }
    }

    // 6. 打印应用加载完成
    const appName = appConfig?.name || dir.name;
    const hasPerm = fs.existsSync(permIndexPath);
    const hasRoles = fs.existsSync(permRolesPath);
    const hasOAuth = !!appConfig?.oauth_client;
    const hasInit = !!appConfig?.init;
    const parts = [];
    if (hasPerm) parts.push('权限');
    if (hasRoles) parts.push('角色');
    if (hasOAuth) parts.push('OAuth');
    if (hasInit) parts.push('插件');
    const detail = parts.length > 0 ? ` (${parts.join(' + ')})` : '';
    log.dev(`✅ [Apps] ${C.green}${appName} 加载完成${detail}${C.reset}`);

    loadedCount++;
  }

  // ============== 阶段 2：同步 PBAC 角色到数据库 ==============

  const Role = getModel('Role');
  if (Role && roleRegistry.length > 0) {
    try {
      let successCount = 0;
      for (const roleDef of roleRegistry) {
        /*
         * `is_default` 是**内存标记**（`iam_role` 没有这一列），只给
         * `resolveDefaultRole` 当 config 未声明时的次选。不能原样塞给 Sequelize：
         * 未知字段今天会被忽略，但哪天模型加了同名列就会把它当业务数据写进去。
         */
        const { is_default: _isDefault, ...rolePayload } = roleDef;
        const [role, created] = await Role.findOrCreate({
          where: { code: roleDef.code, app_id: roleDef.app_id },
          defaults: rolePayload
        });

        if (!created) {
          role.policy = roleDef.policy;
          await role.save();
        }
        successCount++;
      }
      log.always(`✅ [PBAC] ${C.green}集中注册器已将内存中的 ${successCount} 个角色同步至数据库${C.reset}`);
    } catch (error) {
      log.error(`❌ [PBAC] ${C.red}集中同步数据库失败${C.reset}`, error);
      throw error; // PBAC 角色同步失败会导致鉴权配置漂移，必须 fail-fast
    }
  } else {
    log.dev(`ℹ️ [PBAC] ${C.cyan}暂无通过 defineRoles 注册的基础角色${C.reset}`);
  }

  /*
   * ============== 阶段 2.5：默认角色总账校验 ==============
   *
   * 只针对**已加载**的应用：被停用的应用不 import roles.js，roleRegistry 不含它们，
   * 默认角色审计自然不会替它们报错。
   */
  const defaultRoleIssues = auditDefaultRoles({
    configs: listAppConfigs(),
    roleDefs: roleRegistry
  });
  for (const issue of defaultRoleIssues) {
    if (issue.level === 'error') {
      log.error(`❌ [PBAC] ${C.red}默认角色配置有问题（${issue.appId}）${C.reset}：${issue.message}`);
    } else {
      log.warn(`⚠️ [PBAC] ${C.yellow}默认角色建议补充（${issue.appId}）${C.reset}：${issue.message}`);
    }
  }
  if (defaultRoleIssues.length === 0 && roleRegistry.length > 0) {
    log.always(`✅ [PBAC] ${C.green}所有应用都已声明默认角色${C.reset}`);
  }

  log.always(`✅ [Apps] ${C.green}所有应用加载完毕 (${loadedCount} 个)${C.reset}`);
};

export default appsLoader;

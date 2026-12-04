/**
 * Loader：API 路由自动加载（扫描 src/api/）
 *
 * 冷重启门控：路由系统归属于被禁用/卸载的应用时，只注册 system 元数据并标
 * `enabled: false`（清单里能看到"接口开关状态"），**不注册任何路由**、也不登记
 * 路径→应用绑定 —— 这样既不会出现"接口还在但应用显示已停用"的分裂，也不会
 * 因为路由文件没加载而留下"DB 中存在已删除系统"的告警。
 *
 * @author yijiu2025
 * @since 2026-08-17
 */
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

import {
  registerSystemMetadata,
  setRegistrationContext,
  getRegistrationContext,
  restoreRegistrationContext
} from '../../../../api/guard.js';
import { C } from '../../../../utils/index.js';
import { registerApiBinding } from '../../../config/app-registry.js';
import { getAppState, initializeAppLifecycleOnBoot } from '../../../config/app-lifecycle.js';
import { resolveSystemOwner } from '../../../config/app-manifest.js';
import { createLogger } from '../../../support/log/index.js';

const log = createLogger('framework.loader.registry.08-api');

/**
 * 应用是否处于可加载状态
 *
 * 缺省（没有状态文件）按 enabled 处理 —— 现有应用不能因为新机制而消失。
 *
 * @param {string|null} appId 应用标识
 * @param {Function} reader 状态读取器（测试可注入）
 * @returns {boolean} 是否加载路由
 */
function isAppActive(appId, reader) {
  if (!appId) return true;
  try {
    return reader(appId)?.status === 'enabled';
  } catch {
    return true;
  }
}

/**
 * @param {import('fastify').FastifyInstance} app Fastify 实例
 * @param {{apiRoot?: string, getAppState?: Function, skipBootInit?: boolean}} [options={}] 可注入项（测试用）
 * @returns {Promise<void>}
 */
const apiLoader = async (app, options = {}) => {
  const apiRoot = options.apiRoot || path.resolve(__dirname, '../../../../api');
  const readState = options.getAppState || getAppState;
  if (!options.skipBootInit) initializeAppLifecycleOnBoot();

  log.dev(`📦 [Loader] ${C.cyan}启动 API 递归加载引擎...${C.reset}`);

  async function scanDir(currentPath, isSystemRoot = false) {
    try {
      const items = await fs.readdir(currentPath, { withFileTypes: true });

      if (isSystemRoot) {
        const folderName = path.basename(currentPath);
        const hasSystemJson = items.find(i => i.name === 'system.json');

        let systemKey = folderName;
        let config = {};

        if (hasSystemJson) {
          const systemConfigPath = path.join(currentPath, 'system.json');
          const content = await fs.readFile(systemConfigPath, 'utf-8');
          config = JSON.parse(content);

          if (config.name) systemKey = config.name;

          config.prefix = config.prefix || '';
          const ownerAppId = resolveSystemOwner(systemKey, config);
          const active = isAppActive(ownerAppId, readState);

          registerSystemMetadata(systemKey, active ? config : { ...config, enabled: false });
          /*
           * 路由系统 → 登录应用（可选声明）。
           *
           * `system.json` 写 `app_id` 就表示"这个路径前缀属于哪个应用"，例如
           * `src/api/admin/system.json` 声明 `app_id: 'admin'`（管理后台）。
           * 登记后，认证层能判出"这个请求属于哪个应用"，据此决定读哪个 sid、
           * 以及会话归属是否匹配 —— 共享系统（Auth / verify / notice）不写 app_id，
           * 就永远不参与归属校验。
           *
           * 🔴 应用被停用时**不登记绑定**：路由都不存在了，留着绑定只会让
           *    跨应用会话校验拿一个永远访问不到的 appId 做判断。
           */
          if (active && config.app_id) registerApiBinding(config.prefix, config.app_id);

          setRegistrationContext(systemKey);

          if (hasSystemJson) {
            log.dev(
              `🛡️ [Guard] ${C.cyan}自动注册系统: ${systemKey} [${config.alias || '未命名'}] -> ${config.prefix || '/'}${active ? '' : ' (应用已停用，仅元数据)'}${C.reset}`
            );
          }

          /* 仅仅保留元数据：不扫描路由文件、不加载任何 index.js */
          if (!active) return;
        }
      }

      for (const item of items) {
        const fullPath = path.join(currentPath, item.name);

        if (item.isDirectory()) {
          // 如果子目录有 index.js，只加载 index.js（由它组合子模块）
          // 否则递归扫描
          const subFiles = await fs.readdir(fullPath).catch(() => []);
          const hasIndexFile = subFiles.includes('index.js');

          if (hasIndexFile) {
            await loadRouteFile(path.join(fullPath, 'index.js'));
          } else {
            await scanDir(fullPath, false);
          }
        } else if (item.name.endsWith('.js')) {
          await loadRouteFile(fullPath);
        }
      }
    } catch (err) {
      // 读取目录失败不再是可降级项：路由没加载完会造成"部分 404"的隐性故障，必须 fail-fast
      log.error(`❌ [Loader] ${C.red}读取目录失败: ${currentPath}${C.reset}`, err);
      throw err;
    }
  }

  async function loadRouteFile(filePath) {
    const fileUrl = pathToFileURL(filePath).href;
    const { default: routerPlugin } = await import(fileUrl);

    if (typeof routerPlugin !== 'function') return;

    // 保存当前上下文：防止插件内部调用 registerGroupMetadata 修改 currentPrefix 后泄漏到下一个文件
    const ctxBefore = getRegistrationContext();

    try {
      // 路由注册失败直接抛出，由 engine.js 统一收集；禁止静默吞错导致后续模块"背锅"
      await app.register(routerPlugin);
    } finally {
      // 无论成功/失败，恢复上下文到加载该文件前的状态（根治状态泄漏）
      restoreRegistrationContext(ctxBefore);
    }

    const relativePath = path.relative(apiRoot, filePath);
    log.dev(`✅ [API] ${C.green}已注册: /${relativePath.replace(/\\/g, '/')}${C.reset}`);
  }

  const systemFolders = await fs.readdir(apiRoot, { withFileTypes: true });
  for (const folder of systemFolders) {
    if (folder.isDirectory()) {
      await scanDir(path.join(apiRoot, folder.name), true);
    }
  }
};

export default apiLoader;

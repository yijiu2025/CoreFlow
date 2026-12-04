/**
 * Loader 冷重启门控测试（真实 loader + 可控 fixture）
 *
 * 与 loader-engine.test.js 同思路：不 mock 动态 import，而是把 api/apps 根目录指到夹具，
 * 用注入的状态读取器声明 notice 为 disabled / gone 为 uninstalled，直接观察：
 *   · 禁用应用的 system 只留元数据（enabled:false），路由文件不被 import；
 *   · 禁用应用的 config.js / 权限 / 角色 / init 不被加载，只登记最小配置；
 *   · 卸载应用完全不登记；启用应用走原加载路径。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { describe, it, expect, jest } from '@jest/globals';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

jest.unstable_mockModule('../../../framework/persistence/db/index.js', () => ({ default: {}, getModel: () => null }));

const { default: apiLoader } = await import('../../../framework/lifecycle/loader/registry/08-api.js');
const { default: appsLoader } = await import('../../../framework/lifecycle/loader/registry/10-apps.js');
const { getGuardConfig } = await import('../../../api/guard-config.js');
const { getAppConfig } = await import('../../../framework/config/app-registry.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = name => path.resolve(__dirname, '../../__fixtures__', 'app-lifecycle', name);
const fakeApp = { register: jest.fn(async () => undefined) };

describe('08-api 门控', () => {
  it('disabled 应用的 system 只注册元数据，路由文件不被加载', async () => {
    delete globalThis.__apiRouteLoadedNotice;
    delete globalThis.__apiRouteLoadedOther;
    fakeApp.register.mockClear();

    await apiLoader(fakeApp, {
      apiRoot: fixture('api'),
      skipBootInit: true,
      getAppState: appId => ({ status: appId === 'notice' ? 'disabled' : 'enabled' })
    });

    expect(globalThis.__apiRouteLoadedNotice).toBeUndefined();
    expect(globalThis.__apiRouteLoadedOther).toBe(true);
    expect(getGuardConfig('Notice').enabled).toBe(false);
    expect(getGuardConfig('Other').enabled).toBe(true);
  });
});

describe('10-apps 门控', () => {
  it('disabled 应用跳过 config.js，仅登记 manifest 最小配置', async () => {
    delete globalThis.__appConfigLoadedNotice;
    delete globalThis.__appConfigLoadedOther;
    fakeApp.register.mockClear();

    await appsLoader(fakeApp, {
      appsDir: fixture('app'),
      skipBootInit: true,
      getAppState: appId => ({ status: appId === 'notice' ? 'disabled' : 'enabled' })
    });

    expect(globalThis.__appConfigLoadedNotice).toBeUndefined();
    expect(globalThis.__appConfigLoadedOther).toBe(true);
    expect(getAppConfig('notice')).toMatchObject({ app_id: 'notice', __appLifecycleDisabled: true });
  });

  it('uninstalled 应用连最小配置都不登记，源码保持不动', async () => {
    delete globalThis.__appConfigLoadedGone;
    fakeApp.register.mockClear();

    await appsLoader(fakeApp, {
      appsDir: fixture('app-uninstalled'),
      skipBootInit: true,
      getAppState: () => ({ status: 'uninstalled' })
    });

    expect(globalThis.__appConfigLoadedGone).toBeUndefined();
    expect(getAppConfig('gone')).toBeNull();
  });
});

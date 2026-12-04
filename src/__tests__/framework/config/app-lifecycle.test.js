/**
 * 应用生命周期状态层测试
 *
 * 覆盖四个容易写错的性质：
 *   ① 文件缺失 ⇒ 默认 enabled（旧应用不能凭空消失）；
 *   ② 状态按 app 分文件夹，写盘是 tmp + rename（不留半截 JSON）；
 *   ③ CAS 版本不匹配抛可识别的 VERSION_CONFLICT；
 *   ④ 重启后 effectiveStatus 对齐 status、pendingRestart 清零。
 *
 * DATA_ROOT 指向工作区内的临时目录，不碰真实 data/。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { describe, it, expect, afterAll, jest } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';

const DATA_ROOT = path.join(process.cwd(), 'data', `.tmp-app-lifecycle-test-${process.pid}`);

jest.unstable_mockModule('../../../framework/config/paths.js', () => ({
  REPO_ROOT: process.cwd(),
  DATA_ROOT,
  dataFile: name => path.join(DATA_ROOT, name),
  ensureDataDir: () => {
    fs.mkdirSync(DATA_ROOT, { recursive: true });
    return DATA_ROOT;
  }
}));

const lifecycle = await import('../../../framework/config/app-lifecycle.js');

afterAll(() => {
  fs.rmSync(DATA_ROOT, { recursive: true, force: true });
});

describe('状态文件与默认回退', () => {
  it('缺文件时视为 enabled，且不创建文件', () => {
    const state = lifecycle.getAppState('legacy-app');
    expect(state.status).toBe('enabled');
    expect(state.pendingRestart).toBe(false);
    expect(fs.existsSync(lifecycle.stateFileOf('legacy-app'))).toBe(false);
  });

  it('状态按 app 子文件夹落盘，原子写后不留临时文件', async () => {
    const state = await lifecycle.updateAppState('demo', { status: 'disabled' }, { operation: 'disable' });
    const file = lifecycle.stateFileOf('demo');
    expect(file).toBe(path.join(DATA_ROOT, 'app-lifecycle', 'demo', 'state.json'));
    expect(state.status).toBe('disabled');
    expect(state.pendingRestart).toBe(true);
    expect(state.version).toBe(1);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ status: 'disabled', version: 1 });
    expect(fs.existsSync(`${file}.tmp.${process.pid}`)).toBe(false);
  });

  it('非法 appId 被拒绝，不能越出状态根目录', () => {
    expect(() => lifecycle.stateFileOf('../escape')).toThrow();
  });
});

describe('CAS 与覆盖层', () => {
  it('expectedVersion 不匹配抛 VERSION_CONFLICT，匹配则成功', async () => {
    await expect(lifecycle.updateAppState('demo', { status: 'enabled' }, { expectedVersion: 0 })).rejects.toMatchObject(
      { code: 'VERSION_CONFLICT', statusCode: 409 }
    );

    const ok = await lifecycle.updateAppState(
      'demo',
      { status: 'enabled' },
      { expectedVersion: 1, operation: 'enable' }
    );
    expect(ok.version).toBe(2);
    expect(ok.status).toBe('enabled');
  });

  it('overrides 只合并不覆盖未给的字段', async () => {
    await lifecycle.updateAppState('demo', { overrides: { name: '新名字' } }, { expectedVersion: 2 });
    const merged = lifecycle.mergeOverrides('demo', { name: '原名', description: '说明', access: { anyRole: ['r'] } });
    expect(merged.name).toBe('新名字');
    expect(merged.description).toBe('说明');
    expect(merged.access).toEqual({ anyRole: ['r'] });
  });

  it('listAppStates 同时包含磁盘已有状态和显式传入的默认态', () => {
    const states = lifecycle.listAppStates(['only-in-memory']);
    expect(states.map(state => state.appId)).toContain('demo');
    expect(states.map(state => state.appId)).toContain('only-in-memory');
  });
});

describe('重启快照', () => {
  it('启动后 effectiveStatus = status，pendingRestart 清零', async () => {
    /* 先造一个待重启的 disabled 状态 */
    await lifecycle.updateAppState('reboot', { status: 'disabled' }, { operation: 'disable' });
    expect(lifecycle.getAppState('reboot').pendingRestart).toBe(true);
    expect(lifecycle.isRestartRequested()).toBe(true);

    const result = lifecycle.initializeAppLifecycleOnBoot();
    expect(result.synced).toContain('reboot');
    expect(result.clearedRestartMarker).toBe(true);

    const state = lifecycle.getAppState('reboot');
    expect(state.effectiveStatus).toBe('disabled');
    expect(state.status).toBe('disabled');
    expect(state.pendingRestart).toBe(false);
    expect(lifecycle.isRestartRequested()).toBe(false);

    /* 幂等：第二次不再重复同步 */
    expect(lifecycle.initializeAppLifecycleOnBoot().synced).toEqual([]);
  });
});

describe('业务版本 appVersion', () => {
  it('updateAppState 写入 appVersion 后落盘，并能被 getAppState 读回', async () => {
    expect(lifecycle.defaultState('x').appVersion).toBeNull();
    const updated = await lifecycle.updateAppState('app-version-app', { appVersion: 2 }, { operation: 'import' });
    expect(updated.appVersion).toBe(2);

    const file = lifecycle.stateFileOf('app-version-app');
    const raw = fs.readFileSync(file, 'utf8');
    expect(raw).toContain('"appVersion": 2');
    expect(lifecycle.getAppState('app-version-app').appVersion).toBe(2);

    /* 重置模块缓存后重新 import，强制走磁盘读取 + normalizeState，避免缓存造成假绿 */
    jest.resetModules();
    const fresh = await import('../../../framework/config/app-lifecycle.js');
    expect(fresh.getAppState('app-version-app').appVersion).toBe(2);

    const semver = await fresh.updateAppState(
      'app-version-app',
      { appVersion: '1.2.3-beta.1' },
      { operation: 'upgrade' }
    );
    expect(semver.appVersion).toBe('1.2.3-beta.1');
    expect(fresh.normalizeState('x', { appVersion: 'garbage' }).appVersion).toBeNull();
    expect(fresh.normalizeState('x', { appVersion: null }).appVersion).toBeNull();
  });
});

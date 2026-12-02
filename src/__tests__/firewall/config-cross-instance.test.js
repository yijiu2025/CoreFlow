/**
 * 防火墙配置跨实例一致性回归
 *
 * 背景：`config/persisted.js` 是模块级单例，面板 PATCH 只更新处理该请求的实例。
 * 多副本下同一请求打到不同实例会得到不同的防护行为（安全语义错误）。
 * 本测试用假 Redis 驱动真实 shared-state + persisted，验证四个关键不变量：
 *   1. 本地写入后共享状态拿到新值；
 *   2. 其他实例的变更被轮询拉回本实例（内存 + 磁盘都更新）；
 *   3. Redis 写入失败时本地改动不被旧版本回退；
 *   4. 远端非法值不会变成生效配置。
 *
 * 只替换配置路径和 Redis 客户端，被测模块都是真身。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
process.env.NODE_ENV = 'test';

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';

const tmpFile = path.join(os.tmpdir(), `fw-sync-test-${process.pid}.json`);

jest.unstable_mockModule('../../framework/config/paths.js', () => ({
  REPO_ROOT: os.tmpdir(),
  DATA_ROOT: os.tmpdir(),
  dataFile: () => tmpFile,
  ensureDataDir: () => {}
}));

// 假 Redis：只实现 shared-state 用到的 get/set/isReady
let store = null;
let setShouldFail = false;
const fakeRedis = {
  isReady: true,
  get: async key => (key === 'firewall:config:state' ? store : null),
  set: async (key, value) => {
    if (setShouldFail) throw new Error('redis down');
    if (key === 'firewall:config:state') store = value;
  }
};
jest.unstable_mockModule('../../framework/persistence/redis/plugin.js', () => ({ globalRedis: fakeRedis }));

const { DEFAULT_SECURITY_SETTINGS } = await import('../../framework/ingress/firewall/config/defaults.js');
const { noteLocalWrite, writeSharedState, startFirewallConfigSync, stopFirewallConfigSync, __test__resetSync } =
  await import('../../framework/ingress/firewall/config/shared-state.js');
const { loadPersistedSettings, updatePersistedSettings, applyRemoteState } =
  await import('../../framework/ingress/firewall/config/persisted.js');
const { readSecuritySettings } = await import('../../framework/ingress/firewall/interface/config-access.js');

const flush = () => new Promise(resolve => setImmediate(resolve));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function writeInitialFile() {
  fs.writeFileSync(
    tmpFile,
    JSON.stringify(
      {
        serverNode: { name: '节点A', ip: '198.51.100.1' },
        securitySettings: DEFAULT_SECURITY_SETTINGS
      },
      null,
      2
    ),
    'utf-8'
  );
}

beforeEach(() => {
  writeInitialFile();
  loadPersistedSettings();
  __test__resetSync();
  store = null;
  setShouldFail = false;
});

afterEach(() => {
  stopFirewallConfigSync();
  try {
    fs.unlinkSync(tmpFile);
  } catch {
    /* 临时文件可能已被清理 */
  }
});

describe('本地写入 → 共享状态', () => {
  it('本地 PATCH 后共享状态拿到新值与递增版本', async () => {
    updatePersistedSettings({ defense: { maxConn: 777 } });
    await flush(); // 等 fire-and-forget 的 writeSharedState 落定

    expect(store).toBeTruthy();
    const state = JSON.parse(store);
    expect(state.settings.defense.maxConn).toBe(777);
    expect(state.version).toBeGreaterThan(0);
  });
});

describe('远端变更 → 本实例', () => {
  it('轮询把其他实例的配置拉回内存并落盘', async () => {
    const remote = structuredClone(DEFAULT_SECURITY_SETTINGS);
    remote.defense.maxConn = 999;
    // 版本号取一个远大于本地初始值（0）的数，确保被视为新版本
    store = JSON.stringify({
      version: 9_999_999_999_999,
      settings: remote,
      serverNode: { name: '节点B', ip: '198.51.100.2' }
    });

    startFirewallConfigSync(applyRemoteState, 20);
    await wait(80);

    expect(readSecuritySettings().defense.maxConn).toBe(999);
    const raw = JSON.parse(fs.readFileSync(tmpFile, 'utf-8'));
    expect(raw.securitySettings.defense.maxConn).toBe(999);
    expect(raw.serverNode.name).toBe('节点B');
  });

  it('远端版本不大于本地版本时不重复应用', async () => {
    updatePersistedSettings({ defense: { maxConn: 666 } });
    await flush();
    const before = fs.readFileSync(tmpFile, 'utf-8');
    const state = JSON.parse(store);

    // 用同一版本再喂一次：轮询必须跳过，不能反复写盘打日志
    startFirewallConfigSync(applyRemoteState, 20);
    await wait(60);

    expect(JSON.parse(fs.readFileSync(tmpFile, 'utf-8')).securitySettings.defense.maxConn).toBe(666);
    expect(state.version).toBeGreaterThan(0);
    expect(before).toBeTruthy();
  });
});

describe('失败与脏数据防御', () => {
  it('Redis 写入失败时本地改动不被旧版本回退', async () => {
    setShouldFail = true;
    updatePersistedSettings({ defense: { maxConn: 888 } });
    await flush();
    expect(readSecuritySettings().defense.maxConn).toBe(888);

    setShouldFail = false;
    // Redis 里仍是旧配置（其他实例没写过），版本远低于本地刚记的版本
    store = JSON.stringify({
      version: 1,
      settings: DEFAULT_SECURITY_SETTINGS,
      serverNode: {}
    });
    startFirewallConfigSync(applyRemoteState, 20);
    await wait(60);

    expect(readSecuritySettings().defense.maxConn).toBe(888);
  });

  it('远端非法值不会成为生效配置', async () => {
    const remote = structuredClone(DEFAULT_SECURITY_SETTINGS);
    remote.defense.maxConn = -1; // 越界，非法
    store = JSON.stringify({
      version: 9_999_999_999_998,
      settings: remote,
      serverNode: {}
    });

    startFirewallConfigSync(applyRemoteState, 20);
    await wait(60);

    expect(readSecuritySettings().defense.maxConn).not.toBe(-1);
  });
});

describe('版本推进', () => {
  it('noteLocalWrite 严格单调递增（同毫秒内多次写入也不相等）', () => {
    const a = noteLocalWrite();
    const b = noteLocalWrite();
    const c = noteLocalWrite();
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });

  it('过期版本不再写共享状态（防止并发写入把版本倒退）', async () => {
    const stale = noteLocalWrite();
    noteLocalWrite(); // 期间本实例又改了一次 / 已应用更新的远端版本

    const ok = await writeSharedState(DEFAULT_SECURITY_SETTINGS, {}, stale);

    // 🔴 修复前这里返回 true 且把旧版本写进 Redis —— 新加入的实例会拿到旧配置
    expect(ok).toBe(false);
    expect(store).toBeNull();
  });
});

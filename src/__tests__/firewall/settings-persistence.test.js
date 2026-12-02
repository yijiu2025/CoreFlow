/**
 * 防火墙策略持久化写入回归
 *
 * 钉住四件事：
 *   1. 写入后内存读取器立刻拿到新值（改动无需重启即生效）；
 *   2. 整文件读改写 —— serverNode 等无关顶层键不能丢；
 *   3. 非法值 / 损坏文件拒绝写入，不制造「看着成功、重启回退」的坏配置；
 *   4. 忘套 defense 的错位键被归位而不是写错层。
 *
 * 用临时文件隔离，绝不碰仓库 data/firewall_config.json。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
process.env.NODE_ENV = 'test';

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { describe, it, expect, beforeEach, afterAll, jest } from '@jest/globals';

const tmpFile = path.join(os.tmpdir(), `fw-settings-test-${process.pid}.json`);

jest.unstable_mockModule('../../framework/config/paths.js', () => ({
  REPO_ROOT: os.tmpdir(),
  DATA_ROOT: os.tmpdir(),
  dataFile: () => tmpFile,
  ensureDataDir: () => {}
}));

const { DEFAULT_SECURITY_SETTINGS } = await import('../../framework/ingress/firewall/config/defaults.js');
const { FIREWALL_FILE, loadPersistedSettings, updatePersistedSettings } =
  await import('../../framework/ingress/firewall/config/persisted.js');
const { readSecuritySettings } = await import('../../framework/ingress/firewall/interface/config-access.js');

const serverNode = { name: '测试节点', country: '中国', ip: '127.0.0.1' };

beforeEach(() => {
  fs.writeFileSync(
    tmpFile,
    JSON.stringify({ serverNode, securitySettings: DEFAULT_SECURITY_SETTINGS }, null, 2),
    'utf-8'
  );
  loadPersistedSettings();
});

afterAll(() => {
  try {
    fs.unlinkSync(tmpFile);
  } catch {
    /* 临时文件可能已被清理 */
  }
});

describe('updatePersistedSettings', () => {
  it('写入后内存读取器立刻拿到新值，无需重启', () => {
    const result = updatePersistedSettings({ defense: { maxConn: 321 } });

    expect(result.value.defense.maxConn).toBe(321);
    // 读取器持有的是返回 settings 变量的闭包，替换引用后所有读取点立即可见
    expect(readSecuritySettings().defense.maxConn).toBe(321);
  });

  it('整文件读改写：serverNode 等无关顶层键保留', () => {
    updatePersistedSettings({ defense: { bruteLimit: 9 } });

    const raw = JSON.parse(fs.readFileSync(FIREWALL_FILE, 'utf-8'));
    expect(raw.serverNode).toEqual(serverNode);
    expect(raw.securitySettings.defense.bruteLimit).toBe(9);
    // 落盘的是完整配置，不是只有被改的键
    expect(raw.securitySettings.defense.enableFirewall).toBe(true);
  });

  it('忘套 defense 的错位键被归位（不写错层）', () => {
    const result = updatePersistedSettings({ maxConn: 250 });

    expect(result.misplaced).toEqual(['maxConn']);
    expect(readSecuritySettings().defense.maxConn).toBe(250);
    const raw = JSON.parse(fs.readFileSync(FIREWALL_FILE, 'utf-8'));
    expect(raw.securitySettings.maxConn).toBeUndefined();
  });

  it('非法值拒绝写入并抛错，磁盘配置保持不变', () => {
    const before = fs.readFileSync(FIREWALL_FILE, 'utf-8');

    expect(() => updatePersistedSettings({ defense: { maxConn: -1, challengeDifficulty: 99 } })).toThrow(/配置不合法/);
    expect(fs.readFileSync(FIREWALL_FILE, 'utf-8')).toBe(before);
  });

  it('磁盘文件损坏时拒绝覆盖（避免抹掉运维手改的其他顶层键）', () => {
    fs.writeFileSync(tmpFile, '{ not json', 'utf-8');

    expect(() => updatePersistedSettings({ defense: { maxConn: 1 } })).toThrow(/已中止写入/);
    // 内存单例也没被改
    expect(readSecuritySettings().defense.maxConn).not.toBe(1);
  });
});

describe('写入原子性（热更新竞态）', () => {
  it('先写带 pid 的临时文件再 rename，避免中途退出留下半截 JSON', () => {
    const writeSpy = jest.spyOn(fs, 'writeFileSync');
    const renameSpy = jest.spyOn(fs, 'renameSync');
    try {
      updatePersistedSettings({ defense: { maxConn: 456 } });

      const targets = writeSpy.mock.calls.map(c => String(c[0]));
      // 🔴 修复前直接 writeFileSync(FIREWALL_FILE)：既没有临时文件也没有 rename
      expect(targets.some(p => p.includes(`${FIREWALL_FILE}.tmp.`))).toBe(true);
      expect(renameSpy).toHaveBeenCalledWith(expect.stringContaining(`${FIREWALL_FILE}.tmp.`), FIREWALL_FILE);
      expect(JSON.parse(fs.readFileSync(FIREWALL_FILE, 'utf-8')).securitySettings.defense.maxConn).toBe(456);
    } finally {
      writeSpy.mockRestore();
      renameSpy.mockRestore();
    }
  });
});

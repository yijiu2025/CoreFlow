/**
 * 藏宝阁权限字典契约：前端常量 ↔ 后端注册表
 *
 * 同一组权限码在两个文件各写了一遍：
 *   · 后端 `src/app/vault/permission/index.js` createPermissionRegistry（活的，注册进字典）
 *   · 前端 `vault/src/utils/permission.ts` VAULT_PERMISSION（编译期常量，按钮显隐用）
 *
 * 靠人肉同步会在"加码/改岔一个字符"时静默漂移：前端判断永不命中、按钮点了没反应，
 * 且没有编译错误也没有日志。本测试静态抽取两边字符串并断言集合相等，把漂移变成红灯。
 *
 * 为何静态提取而非运行时 import 前端 .ts：Jest ESM 环境不编译 TS；静态比对正是
 * 这类"字面量必须逐字一致"契约的正确工具（同 perm-cache-contract.test.js 思路）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from '@jest/globals';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

const backend = fs.readFileSync(path.join(ROOT, 'src/app/vault/permission/index.js'), 'utf8');
const frontend = fs.readFileSync(path.join(ROOT, 'vault/src/utils/permission.ts'), 'utf8');

/** 从后端注册表里抽出所有 `code: 'vault:xxx'` */
function backendCodes() {
  const codes = [...backend.matchAll(/code:\s*['"](vault:[a-z:]+)['"]/g)].map(m => m[1]);
  return new Set(codes);
}

/** 从前端 VAULT_PERMISSION 里抽出所有 `'vault:xxx'` 值 */
function frontendCodes() {
  const codes = [...frontend.matchAll(/['"](vault:[a-z:]+)['"]/g)].map(m => m[1]);
  return new Set(codes);
}

describe('藏宝阁权限字典前后端一致', () => {
  it('后端注册表非空（防止正则失配导致的假绿）', () => {
    expect(backendCodes().size).toBeGreaterThan(0);
  });

  it('前端常量集合 === 后端注册表集合', () => {
    const be = backendCodes();
    const fe = frontendCodes();
    expect([...fe].sort()).toEqual([...be].sort());
  });

  it('前端声明的每一码都在后端注册（防手滑多加）', () => {
    const be = backendCodes();
    for (const code of frontendCodes()) {
      expect(be.has(code)).toBe(true);
    }
  });
});

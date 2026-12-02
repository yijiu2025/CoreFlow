/**
 * 防火墙管理 API：遥测大盘相关契约
 *
 * 被测对象真实加载 `api/admin/v1/firewall.js`（与既有 console-firewall-view.test.js 同源），
 * 不手写常量自测。重点验证新增的导出能力不会引入 CSV 公式注入，且权限口径未漂移。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect } from '@jest/globals';
import registerConsoleFirewallRoutes, { csvCell, toCsv, toRecordTime } from '../../api/admin/v1/firewall.js';
import { ADMIN_PERMISSIONS } from '../../app/admin/permission/index.js';

import { readFileSync } from 'node:fs';

const SOURCE = readFileSync(new URL('../../api/admin/v1/firewall.js', import.meta.url), 'utf8');
/** 按 registerSecureRoute 切块，块内含路由 name，便于断言单条路由的权限口径 */
const blocks = SOURCE.split('registerSecureRoute(fastify, {').slice(1);
const blockOf = name => blocks.find(block => block.includes(`name: '${name}'`)) || '';

describe('防火墙遥测 API 契约', () => {
  test('CSV 单元格中和公式注入（= / + / - / @ 开头）', () => {
    expect(csvCell('=1+1')).toBe(`"'=1+1"`);
    expect(csvCell('+SUM(A1)')).toBe(`"'+SUM(A1)"`);
    expect(csvCell('-cmd')).toBe(`"'-cmd"`);
    expect(csvCell('@file')).toBe(`"'@file"`);
  });

  test('CSV 引号正确转义，普通值不加前缀', () => {
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell('normal')).toBe('"normal"');
    expect(csvCell(null)).toBe('""');
  });

  test('toCsv 输出表头与数据行（CRLF）', () => {
    expect(toCsv(['列A', '列B'], [['-x', 'y']])).toBe('"列A","列B"\r\n"\'-x","y"');
  });

  test('遥测时间字段归一：优先 time（ISO），兼容历史 createdAt/timestamp', () => {
    // 后端热路径上报用的是 time（ISO 字符串）；旧列只认 createdAt/timestamp 会让导出时间列恒为空。
    expect(toRecordTime({ time: '2026-12-02T10:00:00.000Z' })).toBe('2026-12-02T10:00:00.000Z');
    expect(toRecordTime({ createdAt: '2026-12-01T09:00:00.000Z' })).toBe('2026-12-01T09:00:00.000Z');
    expect(toRecordTime({ timestamp: 1764666000000 })).toBe(new Date(1764666000000).toISOString());
    // time 优先于历史字段
    expect(toRecordTime({ time: '2026-12-02T10:00:00.000Z', createdAt: '2020-01-01T00:00:00.000Z' })).toBe(
      '2026-12-02T10:00:00.000Z'
    );
    expect(toRecordTime({})).toBe('');
    expect(toRecordTime(null)).toBe('');
  });

  test('遥测接口沿用既有三档权限，不引入旧项目 fw:* 体系', () => {
    expect(typeof registerConsoleFirewallRoutes).toBe('function');
    expect(ADMIN_PERMISSIONS.FIREWALL.READ).toBe('admin:firewall:read');
    expect(ADMIN_PERMISSIONS.FIREWALL.WRITE).toBe('admin:firewall:write');
    expect(ADMIN_PERMISSIONS.FIREWALL.ALL).toBe('admin:firewall:*');
    expect(ADMIN_PERMISSIONS.FIREWALL.WALL).toBe('admin:firewall:wall');
  });

  test('大屏依赖的四个只读接口 READ / WALL 双放行，写接口仍只认 WRITE', () => {
    for (const name of [
      'adminFirewallSummary',
      'adminFirewallRecords',
      'adminFirewallChallenge',
      'adminFirewallNode'
    ]) {
      const block = blockOf(name);
      expect(block).not.toBe('');
      expect(block).toContain('requirePermission');
      expect(block).toContain('{ any: [ADMIN_PERMISSIONS.FIREWALL.READ, ADMIN_PERMISSIONS.FIREWALL.WALL] }');
    }
    // 节点写入是高危操作，不能被只读的大屏码放行
    const writeBlock = blockOf('adminFirewallNodeUpdate');
    expect(writeBlock).toContain('ADMIN_PERMISSIONS.FIREWALL.WRITE');
    expect(writeBlock).not.toContain('FIREWALL.WALL');
  });
});

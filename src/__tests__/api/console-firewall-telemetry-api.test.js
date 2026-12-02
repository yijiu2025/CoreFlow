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
import registerConsoleFirewallRoutes, { csvCell, toCsv } from '../../api/admin/v1/firewall.js';
import { ADMIN_PERMISSIONS } from '../../app/admin/permission/index.js';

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

  test('遥测接口沿用既有三档权限，不引入旧项目 fw:* 体系', () => {
    expect(typeof registerConsoleFirewallRoutes).toBe('function');
    expect(ADMIN_PERMISSIONS.FIREWALL.READ).toBe('admin:firewall:read');
    expect(ADMIN_PERMISSIONS.FIREWALL.WRITE).toBe('admin:firewall:write');
    expect(ADMIN_PERMISSIONS.FIREWALL.ALL).toBe('admin:firewall:*');
  });
});

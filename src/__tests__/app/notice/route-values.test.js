/**
 * 路由渠道 / 语言归一：多选形态与存量单值必须都能被读懂
 *
 * 🔴 这条是最容易"配置存在却不投递"的地方：DB 里一旦写成 JSON 数组串，
 *    任何仍在用 `row.channel === 'email'` 的旧判断都会静默失败。这里钉住归一函数
 *    的三种输入形态，以及展开成单渠道行的行为。
 *
 * @author yijiu2025
 * @since 2026-11-29
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect } from '@jest/globals';
import { toList, toStored, expandByChannel } from '../../../app/notice/utils/route-values.js';

describe('toList：读时兼容数组 / JSON 串 / 单值', () => {
  it('数组去重并去空', () => {
    expect(toList(['email', 'inapp', 'email', '', null])).toEqual(['email', 'inapp']);
  });

  it('JSON 数组串解成数组', () => {
    expect(toList('["inapp","email"]')).toEqual(['inapp', 'email']);
  });

  it('存量单值与空值', () => {
    expect(toList('email')).toEqual(['email']);
    expect(toList('')).toEqual([]);
    expect(toList(null)).toEqual([]);
    expect(toList(undefined)).toEqual([]);
  });

  it('非法 JSON 按单值处理，不抛错', () => {
    expect(toList('["broken"')).toEqual(['["broken"']);
  });
});

describe('toStored：写时统一成 JSON 数组串', () => {
  it('单值也包成数组，保证唯一键形态一致', () => {
    expect(toStored('email')).toBe('["email"]');
    expect(toStored(['email', 'inapp'])).toBe('["email","inapp"]');
  });
});

describe('expandByChannel：按渠道展开供既有单渠道判定复用', () => {
  it('一条多选路由展开成多行，其余字段原样保留', () => {
    const rows = [
      { id: 1, eventCode: 'user.created', channel: '["email","inapp"]', language: '["zh-CN"]', enabled: true }
    ];
    expect(expandByChannel(rows)).toEqual([
      { id: 1, eventCode: 'user.created', channel: 'email', language: '["zh-CN"]', enabled: true },
      { id: 1, eventCode: 'user.created', channel: 'inapp', language: '["zh-CN"]', enabled: true }
    ]);
  });

  it('单值行也能展开，兼容存量数据', () => {
    expect(expandByChannel([{ id: 2, channel: 'email' }])).toEqual([{ id: 2, channel: 'email' }]);
  });
});

/**
 * 封面显示位置与缩放 `cover-position` 纯函数单测
 *
 * 存储格式：`"X% Y%"`（缩放默认 100% 省略第三段）或 `"X% Y% Z%"`。
 * 覆盖：合法值归一（取整/去空白/补百分号）、缩放校验（100–400）、
 * 越界与非法输入丢弃、空值回落默认居中。
 *
 * @author yijiu2025
 * @since 2026-12-19
 */
import { describe, expect, it } from '@jest/globals';
import {
  COVER_POSITION_DEFAULT,
  COVER_POSITION_MAX,
  normalizeCoverPosition,
  resolveCoverPosition
} from '../../app/vault/utils/cover-position.js';

describe('normalizeCoverPosition', () => {
  it('合法 "X% Y%" 原样保留（取整）', () => {
    expect(normalizeCoverPosition('50% 50%')).toBe('50% 50%');
    expect(normalizeCoverPosition('0% 100%')).toBe('0% 100%');
    expect(normalizeCoverPosition(' 33.6%  66.2% ')).toBe('34% 66%');
  });

  it('缺省百分号按百分比处理', () => {
    expect(normalizeCoverPosition('25 75')).toBe('25% 75%');
  });

  it('带缩放 "X% Y% Z%" 保留第三段；100% 缩放省略第三段', () => {
    expect(normalizeCoverPosition('80% 20% 150%')).toBe('80% 20% 150%');
    expect(normalizeCoverPosition(' 80% 20% 140.6% ')).toBe('80% 20% 141%');
    expect(normalizeCoverPosition('25 75 200')).toBe('25% 75% 200%');
    expect(normalizeCoverPosition('50% 50% 100%')).toBe('50% 50%');
    expect(normalizeCoverPosition('100% 100% 400%')).toBe('100% 100% 400%');
  });

  it('越界、负数、单分量、非字符串一律丢弃为空串', () => {
    expect(normalizeCoverPosition('101% 50%')).toBe('');
    expect(normalizeCoverPosition('-1% 50%')).toBe('');
    expect(normalizeCoverPosition('50%')).toBe('');
    expect(normalizeCoverPosition('center')).toBe('');
    expect(normalizeCoverPosition(null)).toBe('');
    expect(normalizeCoverPosition({})).toBe('');
    expect(normalizeCoverPosition('')).toBe('');
  });

  it('缩放越界（< 100% 或 > 400%）丢弃为空串', () => {
    expect(normalizeCoverPosition('50% 50% 99%')).toBe('');
    expect(normalizeCoverPosition('50% 50% 401%')).toBe('');
    expect(normalizeCoverPosition('50% 50% -10%')).toBe('');
  });

  it('超长输入被裁剪后不匹配则丢弃', () => {
    expect(normalizeCoverPosition('1'.repeat(COVER_POSITION_MAX * 3))).toBe('');
  });
});

describe('resolveCoverPosition', () => {
  it('空/非法回落默认居中', () => {
    expect(resolveCoverPosition('')).toBe(COVER_POSITION_DEFAULT);
    expect(resolveCoverPosition(undefined)).toBe(COVER_POSITION_DEFAULT);
    expect(resolveCoverPosition('bad')).toBe(COVER_POSITION_DEFAULT);
  });

  it('合法值归一后返回', () => {
    expect(resolveCoverPosition('10% 20%')).toBe('10% 20%');
    expect(resolveCoverPosition('10% 20% 180%')).toBe('10% 20% 180%');
  });
});

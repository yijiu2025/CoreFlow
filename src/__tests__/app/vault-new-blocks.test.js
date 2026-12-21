/**
 * 新增内置积木种子契约测试
 *
 * 守住 11 个新积木（代码片段 / 规格表 / 设计令牌 / 步骤 / 链接 / FAQ / 变更日志 /
 * 方案对比 / 动效参数 / 代码对比 / 验收清单）在种子中完整存在，且 sampleValues 能通过
 * 后端 field-schema 校验（字段名 / 列类型 / 长度 / 必填 / 对象数组列校验）。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@jest/globals';
import { validateOther } from '../../app/vault/utils/field-schema.js';

const NEW_BLOCK_CODES = [
  'code-block',
  'props-table',
  'design-tokens',
  'steps-block',
  'links-block',
  'faq-block',
  'changelog-block',
  'compare-block',
  'motion-block',
  'diff-block',
  'checklist-block',
  'workflow-block',
  'crew-block',
  'storyboard-block',
  'scorecard-block',
  'principles-block'
];

function loadSeedBlocks() {
  const file = path.resolve(process.cwd(), 'src/app/vault/seed/blocks.seed.json');
  return JSON.parse(fs.readFileSync(file, 'utf8')).blocks;
}

describe('新增内置积木种子契约', () => {
  it('11 个新积木均存在、启用且有字段契约', () => {
    const blocks = loadSeedBlocks();
    for (const code of NEW_BLOCK_CODES) {
      const block = blocks.find(item => item.code === code);
      expect(block).toBeTruthy();
      expect(block.enabled).not.toBe(false);
      expect(Array.isArray(block.fieldSchema)).toBe(true);
      expect(block.fieldSchema.length).toBeGreaterThan(0);
    }
    // 排序值不冲突（内置积木库按 sortOrder 展示）
    const sortOrders = blocks.map(item => Number(item.sortOrder) || 0);
    expect(new Set(sortOrders).size).toBe(sortOrders.length);
  });

  it('新积木 sampleValues 通过 validateOther 校验', () => {
    const blocks = loadSeedBlocks();
    for (const code of NEW_BLOCK_CODES) {
      const block = blocks.find(item => item.code === code);
      const schema = block.fieldSchema;
      const sample = block.sampleValues && typeof block.sampleValues === 'object' ? block.sampleValues : {};
      const other = {};
      for (const field of schema) {
        if (field && field.key && sample[field.key] !== undefined) other[field.key] = sample[field.key];
      }
      expect(Object.keys(other).length).toBeGreaterThan(0);
      expect(() => validateOther(other, schema, { isCreate: true })).not.toThrow();
    }
  });
});

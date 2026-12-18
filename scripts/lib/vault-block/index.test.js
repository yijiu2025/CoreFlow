/**
 * 积木种子生成纯函数测试
 */
import { describe, expect, it } from '@jest/globals';
import { buildSeed, isValidBlockCode, serializeSeed } from './index.js';

describe('vault-block seed builder', () => {
  it('校验积木编码规则', () => {
    expect(isValidBlockCode('file-block')).toBe(true);
    expect(isValidBlockCode('a')).toBe(false);
    expect(isValidBlockCode('Bad Code')).toBe(false);
  });

  it('manifest 为单一来源生成种子，并保留已有版本/排序', () => {
    const seed = buildSeed({
      manifests: [
        {
          code: 'my-block',
          name: '我的积木',
          description: '说明',
          groupId: 'doc',
          version: 3,
          sortOrder: 20,
          dataContract: {
            fieldSchema: [{ key: 'note', type: 'string', label: '说明' }],
            fileSlots: [{ slot: 'files', role: 'attachment', mimes: ['*'] }],
            specPrompt: '语义',
            sampleValues: { note: '示例' }
          }
        }
      ],
      existingSeed: { blocks: [{ code: 'my-block', version: 3, sortOrder: 20, enabled: true }] }
    });
    expect(seed.blocks).toEqual([
      {
        code: 'my-block',
        name: '我的积木',
        description: '说明',
        groupId: 'doc',
        fieldSchema: [{ key: 'note', type: 'string', label: '说明' }],
        fileSlots: [{ slot: 'files', role: 'attachment', mimes: ['*'] }],
        specPrompt: '语义',
        sampleValues: { note: '示例' },
        version: 3,
        protocol: 1,
        sortOrder: 20,
        enabled: true,
        source: 'builtin'
      }
    ]);
    expect(serializeSeed(seed).endsWith('\n')).toBe(true);
  });
});

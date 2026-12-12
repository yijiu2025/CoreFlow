/**
 * 藏宝阁「规格图」积木契约测试
 *
 * 覆盖：
 *   1. 真实扫描 *.block.json，layout-structure 声明存在且字段/渲染器正确；
 *   2. spec 已进入积木 ui / renderer 闭集（声明式规格图是一等渲染类型）；
 *   3. 模板校验接受 spec 槽位（block=layout-structure + display.renderer=spec），
 *      并拒绝未知 ui（防止「配了不生效」的静默失效）。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

import blockDao from '../../app/vault/dao/block.dao.js';
import blockService, { BLOCK_RENDERERS, BLOCK_UIS } from '../../app/vault/services/block.service.js';
import templateService from '../../app/vault/services/template.service.js';

describe('Vault 规格图积木（layout-structure）', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('内置清单里有 layout-structure，声明式渲染且带结构化字段 schema', () => {
    jest.spyOn(blockDao, 'listAll').mockResolvedValue([]);
    const blocks = blockService.getBuiltinBlocks();
    const spec = blocks.find(item => item.code === 'layout-structure');

    expect(spec).toBeTruthy();
    expect(spec).toMatchObject({
      code: 'layout-structure',
      ui: 'spec',
      renderer: 'spec',
      codeHtml: '',
      display: { renderer: 'spec', source: 'meta' }
    });
    const keys = (spec?.editor?.fields ?? []).map(f => f.key);
    expect(keys).toEqual(
      expect.arrayContaining(['canvas', 'grid', 'ratios', 'place', 'rel', 'collapse', 'assert', 'useCase'])
    );
  });

  it('spec 已进入积木 ui / renderer 闭集', () => {
    expect(BLOCK_UIS).toContain('spec');
    expect(BLOCK_RENDERERS).toContain('spec');
  });

  it('模板槽位可用 spec 积木，非法 ui 会被拦截', () => {
    const spec = templateService.validateTemplateSpec({
      code: 'spec-case',
      name: '规格图用例',
      slots: [
        {
          key: 'spec',
          label: '规格图',
          role: 'meta',
          ui: 'spec',
          block: 'layout-structure',
          required: false,
          display: { renderer: 'spec', source: 'meta' }
        }
      ]
    });
    expect(spec.slots[0]).toMatchObject({ ui: 'spec', block: 'layout-structure' });
    expect(spec.slots[0].display).toMatchObject({ renderer: 'spec' });

    expect(() =>
      templateService.validateTemplateSpec({
        code: 'bad-ui',
        name: '非法控件',
        slots: [{ key: 'x', label: 'X', role: 'preview', ui: 'no-such-ui' }]
      })
    ).toThrow('INVALID_PARAM:槽位 x 的 ui');
  });
});

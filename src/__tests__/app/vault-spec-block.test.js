/**
 * 藏宝阁「规格图」积木契约测试（DB 驱动 · 种子来源）
 *
 * 覆盖：
 *   1. 内置积木种子里有 layout-structure，声明式字段 schema 正确；
 *   2. spec 已进入前端注册表控件 / 渲染器闭集常量；
 *   3. 模板校验接受 spec 积木，并拒绝未知 ui（防止「配了不生效」的静默失效）。
 *
 * 🔴 2026-12-13：积木定义改为 DB 驱动，UI/renderer/codeHtml 不再落库/进种子，
 *    本测试从「扫描 manifest 的 UI 字段」改为「验证数据契约字段」。
 *
 * @author yijiu2025
 * @since 2026-12-11（重构 2026-12-13）
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

import blockDao from '../../app/vault/dao/block.dao.js';
import blockService, { BLOCK_RENDERERS, BLOCK_UIS } from '../../app/vault/services/block.service.js';
import templateService from '../../app/vault/services/template.service.js';

describe('Vault 规格图积木（layout-structure）', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('内置种子里有 layout-structure，带结构化字段契约（fieldSchema）', () => {
    jest.spyOn(blockDao, 'listAll').mockResolvedValue([]);
    const blocks = blockService.getBuiltinBlocks();
    const spec = blocks.find(item => item.code === 'layout-structure');

    expect(spec).toBeTruthy();
    expect(spec).toMatchObject({
      code: 'layout-structure',
      source: 'builtin'
    });
    // 数据契约是唯一真相源：fieldSchema 覆盖结构图的关键字段
    const keys = (spec?.fieldSchema ?? []).map(f => f.key);
    expect(keys).toEqual(
      expect.arrayContaining(['canvas', 'grid', 'ratios', 'place', 'rel', 'collapse', 'assert', 'useCase'])
    );
    // UI/renderer/codeHtml 不再进种子/DB，归前端注册表
    expect(spec).not.toHaveProperty('codeHtml');
  });

  it('spec 已进入前端注册表控件 / 渲染器闭集常量', () => {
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

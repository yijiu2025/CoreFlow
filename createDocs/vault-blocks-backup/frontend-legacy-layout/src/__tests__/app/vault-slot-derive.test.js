/**
 * 模板槽位派生：meta 编辑器字段不得被当成上传槽位
 *
 * 回归点：layout-specbar 的 `editor.fields[].type=json` 曾被派生成
 * ui="specbar" 的文件槽，撞上 SLOT_UIS 白名单 ⇒ 任何带版式积木的模板
 * 一保存就 400，用户在界面上只看到「保存模板失败」。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { describe, expect, it } from '@jest/globals';
import { deriveSlotsFromBlock, deriveTemplateSlots } from '../../app/vault/services/slot-derive.js';

describe('Vault 模板槽位派生', () => {
  it('json / array / string 字段不产生槽位，textarea 仍产出 markdown 槽', () => {
    const slots = deriveSlotsFromBlock({
      code: 'layout-structure',
      ui: 'spec',
      accept: '',
      editor: {
        source: 'meta',
        fields: [
          { key: 'canvas', type: 'json', label: '画布' },
          { key: 'tech', type: 'array', label: '技术栈' },
          { key: 'useCase', type: 'string', label: '场景' },
          { key: 'prompt', type: 'textarea', label: '复刻提示词' }
        ]
      },
      display: { renderer: 'spec' }
    });

    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({ key: 'prompt', type: 'markdown', role: 'meta', ui: 'markdown' });
  });

  it('规格速览积木不派生成非法 ui=specbar 的文件槽', () => {
    expect(
      deriveSlotsFromBlock({
        code: 'layout-specbar',
        ui: 'specbar',
        accept: '',
        editor: { source: 'meta', fields: [{ key: 'specbar', type: 'json', label: '指标 JSON' }] },
        display: { renderer: 'specbar' }
      })
    ).toEqual([]);
  });

  it('编排派生时保留 cover，且只输出合法槽位类型', () => {
    const cover = { key: 'cover', label: '封面', type: 'file', role: 'cover', ui: 'image' };
    const slots = deriveTemplateSlots(
      [
        { code: 'layout-overview', enabled: true, order: 1 },
        { code: 'layout-specbar', enabled: true, order: 2 },
        { code: 'layout-structure', enabled: true, order: 3 },
        { code: 'layout-prompt', enabled: true, order: 4 }
      ],
      [
        { code: 'layout-overview', ui: 'overview', editor: { source: 'item', fields: [] } },
        {
          code: 'layout-specbar',
          ui: 'specbar',
          editor: { source: 'meta', fields: [{ key: 'specbar', type: 'json' }] }
        },
        {
          code: 'layout-structure',
          ui: 'spec',
          editor: { source: 'meta', fields: [{ key: 'canvas', type: 'json' }] }
        },
        {
          code: 'layout-prompt',
          ui: 'prompt',
          editor: { source: 'meta', fields: [{ key: 'prompt', type: 'textarea' }] }
        }
      ],
      [cover]
    );

    expect(slots.map(slot => slot.key)).toEqual(['cover', 'prompt']);
    for (const slot of slots) expect(['file', 'markdown']).toContain(slot.type);
  });
});

/**
 * 积木脚手架预设单测
 *
 * 预设只生成初始 dataContract 示例（fieldSchema / fileSlots），不参与种子哈希；
 * 这里锁定预设名与示例契约的关键字段，防止改动意外破坏脚手架输出。
 */
import { describe, expect, it } from '@jest/globals';
import { getBlockPreset, listPresetNames } from './presets.js';

describe('vault-block presets', () => {
  it('列出全部预设并返回深拷贝', () => {
    expect(listPresetNames()).toEqual(['blank', 'gallery', 'document', 'structured']);
    const a = getBlockPreset('gallery');
    const b = getBlockPreset('gallery');
    expect(a).not.toBeNull();
    expect(a.dataContract).not.toBe(b.dataContract);
    a.dataContract.fieldSchema.push({ key: 'x', type: 'string' });
    expect(b.dataContract.fieldSchema).toHaveLength(2);
  });

  it('gallery 预设带图片槽位与字段示例', () => {
    const p = getBlockPreset('gallery');
    expect(p.dataContract.fileSlots).toEqual([
      expect.objectContaining({ slot: 'images', role: 'preview', multiple: true, required: true, mimes: ['image/'] })
    ]);
    expect(p.dataContract.fieldSchema.map(f => f.key)).toEqual(['caption', 'columns']);
    expect(p.groupId).toBe('visual');
  });

  it('document / structured 预设分别覆盖附件与纯字段场景', () => {
    const doc = getBlockPreset('document');
    expect(doc.dataContract.fileSlots[0]).toMatchObject({ role: 'attachment', mimes: ['application/pdf', 'text/', 'image/'] });
    expect(doc.dataContract.fieldSchema.some(f => f.type === 'markdown')).toBe(true);

    const structured = getBlockPreset('structured');
    expect(structured.dataContract.fileSlots).toEqual([]);
    expect(structured.dataContract.fieldSchema.some(f => f.required && f.searchable)).toBe(true);
  });

  it('未知预设返回 null（由 CLI 报错而不是静默降级）', () => {
    expect(getBlockPreset('nope')).toBeNull();
    expect(getBlockPreset('')).not.toBeNull();
  });
});

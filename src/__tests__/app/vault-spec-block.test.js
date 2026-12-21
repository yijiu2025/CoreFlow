/**
 * 藏宝阁积木（DB 驱动 + 种子来源）契约测试
 *
 * 重点守住：
 *   1. 种子里的 file-block 契约字段正确（含新建页上传用的文件槽位），并校验内置积木清单；
 *   2. 模板校验接受 file-block、拒绝未安装/未知积木编码（防止静默失效）；
 *   3. 内置积木卸载（软删）后可通过 installBuiltin 重新安装恢复。
 *
 * @author yijiu2025
 * @since 2026-12-11（重构 2026-12-15）
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

import blockDao from '../../app/vault/dao/block.dao.js';
import blockService from '../../app/vault/services/block.service.js';
import templateService from '../../app/vault/services/template.service.js';

describe('Vault 积木（file-block 种子 + 模板校验 + 安装恢复）', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('内置种子里有 file-block（空字段契约 + attachment 文件槽位），并含 content-head / layout-structure / markdown-block', () => {
    jest.spyOn(blockDao, 'listAll').mockResolvedValue([]);
    const blocks = blockService.getBuiltinBlocks();
    const fileBlock = blocks.find(item => item.code === 'file-block');

    expect(fileBlock).toMatchObject({
      code: 'file-block',
      name: '文件积木',
      source: 'builtin',
      fieldSchema: []
    });
    // specPrompt 是 AI 消费链（/items/:id/ai-prompt）的积木说明来源，非空
    expect(String(fileBlock.specPrompt || '')).toContain('文件积木承载条目的全部附件');
    expect(fileBlock.fileSlots).toEqual([
      {
        slot: 'files',
        role: 'attachment',
        label: '文件',
        mimes: ['*'],
        accept: '*/*',
        multiple: true,
        required: false,
        allowCustomRoles: true
      }
    ]);
    expect(fileBlock).not.toHaveProperty('codeHtml');
    expect(blocks.some(item => item.code === 'layout-structure')).toBe(true);
    const mdBlock = blocks.find(item => item.code === 'markdown-block');
    expect(mdBlock).toMatchObject({
      code: 'markdown-block',
      groupId: 'doc',
      source: 'builtin'
    });
    expect(mdBlock.fileSlots).toEqual([
      expect.objectContaining({
        slot: 'docs',
        role: 'markdown-doc',
        label: 'Markdown 文档',
        multiple: true
      })
    ]);
    expect(mdBlock.fieldSchema).toEqual([
      expect.objectContaining({
        key: 'documents',
        type: 'array',
        itemType: 'object',
        required: true,
        maxItems: 20
      }),
      expect.objectContaining({ key: 'toc', type: 'boolean' })
    ]);

    const contentHead = blocks.find(item => item.code === 'content-head');
    expect(contentHead).toMatchObject({
      code: 'content-head',
      name: '内容头',
      groupId: 'content',
      sortOrder: 10,
      source: 'builtin',
      fieldSchema: [],
      fileSlots: []
    });
    expect(contentHead.sampleValues).toMatchObject({
      item: {
        title: '示例条目名称',
        publicId: 'DEMO000001',
        tags: ['示例标签', '视觉设计', '角色设定']
      }
    });

    const promptBlock = blocks.find(item => item.code === 'prompt-block');
    expect(promptBlock).toMatchObject({
      code: 'prompt-block',
      name: '提示词积木',
      groupId: 'content',
      source: 'builtin',
      fileSlots: []
    });
    expect(promptBlock.fieldSchema).toEqual([
      expect.objectContaining({ key: 'items', type: 'array', itemType: 'object', maxItems: 20 })
    ]);
  });

  it('模板校验接受 file-block、拒绝未安装的积木编码', () => {
    const spec = templateService.validateTemplateSpec({
      code: 'file-case',
      category: '文件',
      name: '文件积木用例',
      blocks: [{ blockCode: 'file-block', sortOrder: 1, enabled: true, config: {} }]
    });
    expect(spec.blocks).toEqual([{ blockCode: 'file-block', sortOrder: 1, enabled: true, config: {} }]);

    expect(() =>
      templateService.validateTemplateSpec({
        code: 'bad-block',
        category: '非法',
        name: '非法积木',
        blocks: [{ blockCode: 'not-installed-block', sortOrder: 1 }]
      })
    ).toThrow('INVALID_PARAM:blocks[0].blockCode "not-installed-block" 非法');
  });

  it('卸载后的内置积木可通过 installBuiltin 恢复（清 deleted_at + 重新启用）', async () => {
    const deletedRow = {
      id: 1,
      code: 'file-block',
      name: '文件积木',
      source: 'builtin',
      enabled: false,
      deletedAt: new Date('2026-12-15T00:00:00Z')
    };
    jest.spyOn(blockDao, 'findByCode').mockResolvedValue(deletedRow);
    const updateSpy = jest.spyOn(blockDao, 'updateByCode').mockImplementation(async (code, patch) => ({
      ...deletedRow,
      ...patch,
      code
    }));

    const view = await blockService.installBuiltin({
      actorId: 7,
      roles: ['vault_admin'],
      code: 'file-block'
    });

    expect(updateSpy).toHaveBeenCalledWith('file-block', {
      deletedAt: null,
      deletedBy: null,
      enabled: true,
      updatedBy: 7
    });
    expect(view).toMatchObject({ code: 'file-block', installed: true, enabled: true });
  });

  it('listBlocks：默认隐藏已卸载内置积木，includeDisabled 时带回并标记 installed=false', async () => {
    const rows = [
      { id: 1, code: 'file-block', source: 'builtin', enabled: false, deletedAt: new Date(), sortOrder: 50 },
      { id: 2, code: 'gone-custom', source: 'custom', enabled: false, deletedAt: new Date(), sortOrder: 60 }
    ];
    jest.spyOn(blockDao, 'listAll').mockResolvedValue(rows);

    expect(await blockService.listBlocks()).toEqual([]);
    const all = await blockService.listBlocks({ includeDisabled: true });
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ code: 'file-block', installed: false, enabled: false });
  });
});

describe('创作者积木权限（vault:item:write + createdBy 归属）', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const creatorCtx = { actorId: 30, roles: [], permissions: { allows: ['vault:item:write'], denies: [] } };

  it('创作者可新建自定义积木，createdBy 记本人', async () => {
    jest.spyOn(blockDao, 'findByCode').mockResolvedValue(null);
    const createSpy = jest.spyOn(blockDao, 'create').mockImplementation(async payload => ({ id: 5, ...payload }));

    const view = await blockService.createBlock({
      ...creatorCtx,
      input: { code: 'creator-block', name: '创作者积木', groupId: 'custom' }
    });

    expect(view).toMatchObject({ code: 'creator-block', source: 'custom', enabled: true });
    expect(createSpy.mock.calls[0][0]).toMatchObject({ createdBy: 30, updatedBy: 30 });
  });

  it('createBlock 保留 fieldSchema 的 maxLength / maxItems / placeholder / fields 列类型', async () => {
    jest.spyOn(blockDao, 'findByCode').mockResolvedValue(null);
    const createSpy = jest.spyOn(blockDao, 'create').mockImplementation(async payload => ({ id: 9, ...payload }));
    await blockService.createBlock({
      ...creatorCtx,
      input: {
        code: 'docs-block',
        name: '文档积木',
        groupId: 'custom',
        fieldSchema: [
          {
            key: 'documents',
            type: 'array',
            itemType: 'object',
            maxItems: 20,
            placeholder: '上传 .md',
            fields: [
              { key: 'title', type: 'string', maxLength: 120 },
              { key: 'content', type: 'markdown', multiline: true, maxLength: 20000, searchable: true }
            ]
          }
        ]
      }
    });
    const saved = createSpy.mock.calls[0][0].fieldSchema[0];
    expect(saved).toMatchObject({ key: 'documents', maxItems: 20, placeholder: '上传 .md' });
    expect(saved.fields).toEqual([
      { key: 'title', type: 'string', maxLength: 120 },
      { key: 'content', type: 'markdown', multiline: true, maxLength: 20000, searchable: true }
    ]);
  });

  it('创作者可改/删自己创建的积木', async () => {
    const own = {
      id: 6,
      code: 'own-block',
      name: '自己的积木',
      source: 'custom',
      groupId: 'custom',
      createdBy: 30,
      enabled: true,
      deletedAt: null
    };
    jest.spyOn(blockDao, 'findByCode').mockResolvedValue(own);
    jest.spyOn(blockDao, 'updateByCode').mockImplementation(async (code, patch) => ({ ...own, ...patch, code }));

    await blockService.updateBlock({ ...creatorCtx, code: 'own-block', input: { name: '改名' } });
    expect(blockDao.updateByCode).toHaveBeenCalledWith(
      'own-block',
      expect.objectContaining({ name: '改名', updatedBy: 30 })
    );

    const deleted = await blockService.deleteBlock({ ...creatorCtx, code: 'own-block' });
    expect(deleted).toEqual({ action: 'deleted', code: 'own-block' });
  });

  it('创作者改/删内置积木（createdBy 为空）→ FORBIDDEN', async () => {
    const builtin = {
      id: 1,
      code: 'file-block',
      name: '文件积木',
      source: 'builtin',
      createdBy: null,
      enabled: true,
      deletedAt: null
    };
    jest.spyOn(blockDao, 'findByCode').mockResolvedValue(builtin);
    const updateSpy = jest.spyOn(blockDao, 'updateByCode').mockResolvedValue(builtin);

    await expect(blockService.updateBlock({ ...creatorCtx, code: 'file-block', input: { name: 'x' } })).rejects.toThrow(
      '只能管理自己创建的积木'
    );
    await expect(blockService.deleteBlock({ ...creatorCtx, code: 'file-block' })).rejects.toThrow(
      '只能管理自己创建的积木'
    );
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('创作者改他人积木 → FORBIDDEN', async () => {
    const others = {
      id: 8,
      code: 'other-block',
      name: '他人积木',
      source: 'custom',
      createdBy: 999,
      enabled: true,
      deletedAt: null
    };
    jest.spyOn(blockDao, 'findByCode').mockResolvedValue(others);

    await expect(
      blockService.updateBlock({ ...creatorCtx, code: 'other-block', input: { name: 'x' } })
    ).rejects.toThrow('FORBIDDEN:');
  });
});

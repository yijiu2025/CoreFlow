/**
 * 集合封面 coverHtml 全链路单元测试
 *
 * 真实加载 `collection.service.js`，只 mock 两个 DAO（路径钉到具体文件）：
 *   · create / update 把 coverHtml 写进 DAO patch —— 证明不被 normalizeCover 的 URL 校验吞掉；
 *   · tree() 节点带 cover / coverHtml —— 库页集合格子能否显示封面全看这里；
 *   · 超长截断到 COVER_HTML_MAX —— MEDIUMTEXT 列虽大，树响应不能让单节点撑爆。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { describe, expect, it, jest } from '@jest/globals';

/** DAO mock 必须先声明，再 mockModule，最后动态 import 被测 service（ESM 静态提升） */
const collectionDaoMock = {
  create: jest.fn(),
  findById: jest.fn(),
  listByOwner: jest.fn(),
  listChildren: jest.fn(),
  updateById: jest.fn(),
  countChildren: jest.fn(),
  removeById: jest.fn()
};
const itemDaoMock = {
  countGroupByCollection: jest.fn(),
  count: jest.fn()
};

jest.unstable_mockModule('../../app/vault/dao/collection.dao.js', () => ({ default: collectionDaoMock }));
jest.unstable_mockModule('../../app/vault/dao/item.dao.js', () => ({ default: itemDaoMock }));

const service = await import('../../app/vault/services/collection.service.js');

describe('集合封面 coverHtml', () => {
  it('create 把 HTML 片段原样写入 DAO（不被 URL 校验丢弃）', async () => {
    const html = '<style>body{margin:0;background:#6366f1}</style><h1>封面</h1>';
    collectionDaoMock.create.mockImplementation(async payload => ({ id: 7, ...payload }));
    collectionDaoMock.listChildren.mockResolvedValue([]);

    const row = await service.create({
      ownerId: 1,
      roles: ['vault_admin'],
      input: { name: '动效', coverHtml: html, cover: 'https://x.test/a.png' }
    });

    expect(collectionDaoMock.create).toHaveBeenCalledWith(
      expect.objectContaining({ coverHtml: html, cover: 'https://x.test/a.png' })
    );
    expect(row.coverHtml).toBe(html);
  });

  it('update 只改封面 HTML 时写进 patch，且不碰 cover', async () => {
    collectionDaoMock.findById.mockResolvedValue({
      id: 9,
      ownerId: 1,
      parentId: null,
      name: '集合',
      cover: 'https://x.test/keep.png',
      coverHtml: '',
      depth: 0,
      sortOrder: 0
    });
    collectionDaoMock.updateById.mockResolvedValue(true);

    await service.update({ ownerId: 1, roles: ['vault_admin'], id: 9, input: { coverHtml: '<b>new</b>' } });

    expect(collectionDaoMock.updateById).toHaveBeenCalledWith(9, { coverHtml: '<b>new</b>' });
  });

  it('tree() 节点携带 cover / coverHtml（库页集合格子的唯一数据来源）', async () => {
    collectionDaoMock.listByOwner.mockResolvedValue([
      {
        id: 1,
        ownerId: 1,
        parentId: null,
        name: '顶层',
        description: '',
        cover: 'https://x.test/a.png',
        coverHtml: '<canvas></canvas>',
        depth: 0,
        sortOrder: 0
      }
    ]);
    itemDaoMock.countGroupByCollection.mockResolvedValue([]);

    const tree = await service.tree({ ownerId: 1 });

    expect(tree).toHaveLength(1);
    expect(tree[0].cover).toBe('https://x.test/a.png');
    expect(tree[0].coverHtml).toBe('<canvas></canvas>');
  });

  it('coverHtml 超长截断到 COVER_HTML_MAX', async () => {
    collectionDaoMock.create.mockImplementation(async payload => ({ id: 8, ...payload }));
    collectionDaoMock.listChildren.mockResolvedValue([]);

    // 长度跟着常量走：曾写死 120000，常量从 100000 提到 400000 后测试就失去意义（假绿）。
    const tooLong = 'x'.repeat(service.COVER_HTML_MAX + 20_000);
    await service.create({ ownerId: 1, roles: ['vault_admin'], input: { name: '长封面', coverHtml: tooLong } });

    const payload = collectionDaoMock.create.mock.calls.at(-1)[0];
    expect(payload.coverHtml).toHaveLength(service.COVER_HTML_MAX);
  });

  it('非法 cover URL 仍被丢弃（老行为不回归）', async () => {
    collectionDaoMock.create.mockImplementation(async payload => ({ id: 10, ...payload }));
    collectionDaoMock.listChildren.mockResolvedValue([]);

    await service.create({ ownerId: 1, roles: ['vault_admin'], input: { name: '安全', cover: 'javascript:alert(1)' } });

    expect(collectionDaoMock.create.mock.calls.at(-1)[0].cover).toBe('');
  });
});

describe('集合文档 docMd', () => {
  it('create 把 Markdown 原样写入 DAO（不 trim：保留行首缩进与结尾换行）', async () => {
    const md = '# 标题\n\n- 甲\n- 乙\n```\n  缩进代码块\n```\n';
    collectionDaoMock.create.mockImplementation(async payload => ({ id: 11, ...payload }));
    collectionDaoMock.listChildren.mockResolvedValue([]);

    const row = await service.create({ ownerId: 1, roles: ['vault_admin'], input: { name: '文档集合', docMd: md } });

    expect(collectionDaoMock.create).toHaveBeenCalledWith(expect.objectContaining({ docMd: md }));
    expect(row.docMd).toBe(md);
  });

  it('update 只改 docMd 时写进 patch，且不碰封面字段', async () => {
    collectionDaoMock.findById.mockResolvedValue({
      id: 12,
      ownerId: 1,
      parentId: null,
      name: '集合',
      cover: 'https://x.test/keep.png',
      coverHtml: '<b>keep</b>',
      docMd: '',
      depth: 0,
      sortOrder: 0
    });
    collectionDaoMock.updateById.mockResolvedValue(true);

    await service.update({ ownerId: 1, roles: ['vault_admin'], id: 12, input: { docMd: '# 新文档' } });

    expect(collectionDaoMock.updateById).toHaveBeenCalledWith(12, { docMd: '# 新文档' });
  });

  it('tree() 节点携带 docMd（查看弹窗内嵌渲染的唯一数据来源）', async () => {
    collectionDaoMock.listByOwner.mockResolvedValue([
      {
        id: 2,
        ownerId: 1,
        parentId: null,
        name: '顶层',
        description: '',
        cover: '',
        coverHtml: '',
        docMd: '## 说明正文',
        depth: 0,
        sortOrder: 0
      }
    ]);
    itemDaoMock.countGroupByCollection.mockResolvedValue([]);

    const tree = await service.tree({ ownerId: 1 });

    expect(tree).toHaveLength(1);
    expect(tree[0].docMd).toBe('## 说明正文');
  });

  it('docMd 超长截断到 DOC_MD_MAX', async () => {
    collectionDaoMock.create.mockImplementation(async payload => ({ id: 13, ...payload }));
    collectionDaoMock.listChildren.mockResolvedValue([]);

    const tooLong = '文'.repeat(service.DOC_MD_MAX + 20_000);
    await service.create({ ownerId: 1, roles: ['vault_admin'], input: { name: '长文档', docMd: tooLong } });

    const payload = collectionDaoMock.create.mock.calls.at(-1)[0];
    expect(payload.docMd).toHaveLength(service.DOC_MD_MAX);
  });
});

/**
 * 集合封面 cover 全链路单元测试（cover-only 契约，无 coverHtml 兼容）
 *
 * 真实加载 `collection.service.js`，只 mock 两个 DAO（路径钉到具体文件）：
 *   · create / update 把 URL 或 HTML 片段原样写进 cover —— 证明不被 URL 校验吞掉；
 *   · tree() 节点只带 cover —— 库页集合格子能否显示封面全看这里；
 *   · 超长截断到 COVER_MAX —— MEDIUMTEXT 列虽大，树响应不能让单节点撑爆。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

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
const storageService = await import('../../app/vault/services/storage.service.js');

describe('集合封面 cover', () => {
  it('create 把 HTML 片段原样写入 cover（不被 URL 校验丢弃）', async () => {
    const html = '<style>body{margin:0;background:#6366f1}</style><h1>封面</h1>';
    collectionDaoMock.create.mockImplementation(async payload => ({ id: 7, ...payload }));
    collectionDaoMock.listChildren.mockResolvedValue([]);

    const row = await service.create({ ownerId: 1, roles: ['vault_admin'], input: { name: '动效', cover: html } });

    expect(collectionDaoMock.create).toHaveBeenCalledWith(expect.objectContaining({ cover: html }));
    expect(row.cover).toBe(html);
    expect(row).not.toHaveProperty('coverHtml');
  });

  it('update 改 cover 时写进 patch，且只提交 cover 一个字段', async () => {
    collectionDaoMock.findById.mockResolvedValue({
      id: 9,
      ownerId: 1,
      parentId: null,
      name: '集合',
      cover: 'https://x.test/keep.png',
      depth: 0,
      sortOrder: 0
    });
    collectionDaoMock.updateById.mockResolvedValue(true);

    await service.update({ ownerId: 1, roles: ['vault_admin'], id: 9, input: { cover: '<b>new</b>' } });

    expect(collectionDaoMock.updateById).toHaveBeenCalledWith(9, { cover: '<b>new</b>' });
  });

  it('tree() 节点只携带 cover（库页集合格子的唯一数据来源）', async () => {
    collectionDaoMock.listByOwner.mockResolvedValue([
      {
        id: 1,
        ownerId: 1,
        parentId: null,
        name: '顶层',
        description: '',
        cover: '<canvas></canvas>',
        depth: 0,
        sortOrder: 0
      }
    ]);
    itemDaoMock.countGroupByCollection.mockResolvedValue([]);

    const tree = await service.tree({ ownerId: 1 });

    expect(tree).toHaveLength(1);
    expect(tree[0].cover).toBe('<canvas></canvas>');
    expect(tree[0]).not.toHaveProperty('coverHtml');
  });

  it('cover 超长截断到 COVER_MAX', async () => {
    collectionDaoMock.create.mockImplementation(async payload => ({ id: 8, ...payload }));
    collectionDaoMock.listChildren.mockResolvedValue([]);

    // 长度跟着常量走：曾写死 120000，常量从 100000 提到 400000 后测试就失去意义（假绿）。
    // 用 HTML 片段（以 < 开头）才走长度截断分支；普通文本会被 normalizeCover 判为非法直接丢弃。
    const tooLong = '<' + 'x'.repeat(service.COVER_MAX + 20_000);
    await service.create({ ownerId: 1, roles: ['vault_admin'], input: { name: '长封面', cover: tooLong } });

    const payload = collectionDaoMock.create.mock.calls.at(-1)[0];
    expect(payload.cover).toHaveLength(service.COVER_MAX);
  });

  it('非法 cover URL 仍被丢弃（老行为不回归）', async () => {
    collectionDaoMock.create.mockImplementation(async payload => ({ id: 10, ...payload }));
    collectionDaoMock.listChildren.mockResolvedValue([]);

    await service.create({ ownerId: 1, roles: ['vault_admin'], input: { name: '安全', cover: 'javascript:alert(1)' } });

    expect(collectionDaoMock.create.mock.calls.at(-1)[0].cover).toBe('');
  });
});

describe('集合封面显示位置 coverPosition', () => {
  it('create 归一化 coverPosition 写入 DAO；缺省为空串', async () => {
    collectionDaoMock.create.mockImplementation(async payload => ({ id: 20, ...payload }));
    collectionDaoMock.listChildren.mockResolvedValue([]);

    await service.create({
      ownerId: 1,
      roles: ['vault_admin'],
      input: { name: '定位', cover: 'https://x.test/a.png', coverPosition: ' 30.4%  70% ' }
    });

    expect(collectionDaoMock.create).toHaveBeenCalledWith(expect.objectContaining({ coverPosition: '30% 70%' }));
  });

  it('update 只改 coverPosition 时写进 patch，不碰 cover', async () => {
    collectionDaoMock.findById.mockResolvedValue({
      id: 21,
      ownerId: 1,
      parentId: null,
      name: '集合',
      cover: 'https://x.test/keep.png',
      coverPosition: '',
      depth: 0,
      sortOrder: 0
    });
    collectionDaoMock.updateById.mockResolvedValue(true);

    await service.update({ ownerId: 1, roles: ['vault_admin'], id: 21, input: { coverPosition: '0% 100%' } });

    expect(collectionDaoMock.updateById).toHaveBeenCalledWith(21, { coverPosition: '0% 100%' });
  });

  it('update 传非法位置归一为空串（回落默认居中）', async () => {
    collectionDaoMock.findById.mockResolvedValue({
      id: 22,
      ownerId: 1,
      parentId: null,
      name: '集合',
      cover: 'https://x.test/keep.png',
      coverPosition: '10% 20%',
      depth: 0,
      sortOrder: 0
    });
    collectionDaoMock.updateById.mockResolvedValue(true);

    await service.update({ ownerId: 1, roles: ['vault_admin'], id: 22, input: { coverPosition: 'left top' } });

    expect(collectionDaoMock.updateById).toHaveBeenCalledWith(22, { coverPosition: '' });
  });

  it('tree() 节点下发 coverPosition，空值回落 "50% 50%"', async () => {
    collectionDaoMock.listByOwner.mockResolvedValue([
      {
        id: 3,
        ownerId: 1,
        parentId: null,
        name: '顶层',
        description: '',
        cover: 'https://x.test/a.png',
        coverPosition: '20% 80%',
        docMd: '',
        depth: 0,
        sortOrder: 0
      },
      {
        id: 4,
        ownerId: 1,
        parentId: null,
        name: '未配置',
        description: '',
        cover: 'https://x.test/b.png',
        coverPosition: '',
        docMd: '',
        depth: 0,
        sortOrder: 1
      }
    ]);
    itemDaoMock.countGroupByCollection.mockResolvedValue([]);

    const tree = await service.tree({ ownerId: 1 });
    const byName = Object.fromEntries(tree.map(node => [node.name, node]));

    expect(byName['顶层'].coverPosition).toBe('20% 80%');
    expect(byName['未配置'].coverPosition).toBe('50% 50%');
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

describe('封面修改权限（仅作者与管理员）', () => {
  const rowOf = (id, createdBy) => ({
    id,
    ownerId: 1,
    parentId: null,
    name: '集合',
    cover: 'https://x.test/old.png',
    coverPosition: '',
    depth: 0,
    sortOrder: 0,
    createdBy
  });

  it('持集合写码的非作者创作者改封面 → 拒绝（封面不归树写码管）', async () => {
    collectionDaoMock.findById.mockResolvedValue(rowOf(30, 777));
    collectionDaoMock.updateById.mockResolvedValue(true);
    collectionDaoMock.updateById.mockClear();

    await expect(
      service.update({
        ownerId: 42,
        roles: [],
        permissions: { allows: ['vault:collection:write'] },
        id: 30,
        input: { cover: 'https://x.test/new.png' }
      })
    ).rejects.toThrow('FORBIDDEN:封面只有作者和管理员可以修改');
    expect(collectionDaoMock.updateById).not.toHaveBeenCalled();
  });

  it('作者本人改封面 → 放行', async () => {
    collectionDaoMock.findById.mockResolvedValue(rowOf(31, 42));
    collectionDaoMock.updateById.mockResolvedValue(true);

    await service.update({
      ownerId: 42,
      roles: [],
      permissions: { allows: ['vault:item:write'] },
      id: 31,
      input: { cover: 'https://x.test/new.png' }
    });

    expect(collectionDaoMock.updateById).toHaveBeenCalledWith(
      31,
      expect.objectContaining({ cover: 'https://x.test/new.png' })
    );
  });

  it('管理员改封面 → 放行（即使不是作者）', async () => {
    collectionDaoMock.findById.mockResolvedValue(rowOf(32, 999));
    collectionDaoMock.updateById.mockResolvedValue(true);

    await service.update({ ownerId: 42, roles: ['vault_admin'], id: 32, input: { cover: 'https://x.test/new.png' } });

    expect(collectionDaoMock.updateById).toHaveBeenCalled();
  });

  it('无归属（createdBy 为空）的集合封面：非管理员一律拒改', async () => {
    collectionDaoMock.findById.mockResolvedValue(rowOf(33, 0));

    await expect(
      service.update({
        ownerId: 42,
        roles: [],
        permissions: { allows: ['vault:collection:write'] },
        id: 33,
        input: { cover: 'https://x.test/new.png' }
      })
    ).rejects.toThrow('FORBIDDEN:封面只有作者和管理员可以修改');
  });

  it('只改名字（不碰封面字段）不受封面判权限制', async () => {
    collectionDaoMock.findById.mockResolvedValue(rowOf(34, 777));
    collectionDaoMock.listChildren.mockResolvedValue([]);
    collectionDaoMock.updateById.mockResolvedValue(true);

    await service.update({
      ownerId: 42,
      roles: [],
      permissions: { allows: ['vault:collection:write'] },
      id: 34,
      input: { name: '新名字' }
    });

    expect(collectionDaoMock.updateById).toHaveBeenCalledWith(34, expect.objectContaining({ name: '新名字' }));
  });
});

describe('创作者集合树写权限（vault:item:write + created_by 归属）', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const creatorPerms = { allows: ['vault:item:write'], denies: [] };
  const rowOf = (id, createdBy) => ({
    id,
    ownerId: 1,
    parentId: null,
    name: '集合',
    cover: 'https://x.test/old.png',
    coverPosition: '',
    depth: 0,
    sortOrder: 0,
    createdBy
  });

  it('创作者可新建集合，created_by 记为操作人', async () => {
    collectionDaoMock.create.mockImplementation(async payload => ({ id: 41, ...payload }));
    collectionDaoMock.listChildren.mockResolvedValue([]);

    const row = await service.create({
      ownerId: 42,
      roles: [],
      permissions: creatorPerms,
      input: { name: '创作者集合' }
    });

    expect(row.name).toBe('创作者集合');
    expect(collectionDaoMock.create.mock.calls.at(-1)[0]).toMatchObject({ createdBy: 42 });
  });

  it('创作者可改自己创建的集合', async () => {
    collectionDaoMock.findById.mockResolvedValue(rowOf(43, 42));
    collectionDaoMock.updateById.mockResolvedValue(true);

    await service.update({
      ownerId: 42,
      roles: [],
      permissions: creatorPerms,
      id: 43,
      input: { name: '改自己的' }
    });

    expect(collectionDaoMock.updateById).toHaveBeenCalledWith(43, expect.objectContaining({ name: '改自己的' }));
  });

  it('创作者改他人集合 → FORBIDDEN', async () => {
    collectionDaoMock.findById.mockResolvedValue(rowOf(44, 777));
    collectionDaoMock.updateById.mockClear();

    await expect(
      service.update({
        ownerId: 42,
        roles: [],
        permissions: creatorPerms,
        id: 44,
        input: { name: 'x' }
      })
    ).rejects.toThrow('只能修改自己创建的集合');
    expect(collectionDaoMock.updateById).not.toHaveBeenCalled();
  });

  it('创作者改无归属（created_by 为空）集合 → FORBIDDEN', async () => {
    collectionDaoMock.findById.mockResolvedValue(rowOf(45, 0));

    await expect(
      service.update({
        ownerId: 42,
        roles: [],
        permissions: creatorPerms,
        id: 45,
        input: { name: 'x' }
      })
    ).rejects.toThrow('只能修改自己创建的集合');
  });

  it('创作者可删自己创建的集合', async () => {
    collectionDaoMock.findById.mockResolvedValue(rowOf(46, 42));
    collectionDaoMock.countChildren.mockResolvedValue(0);
    itemDaoMock.count.mockResolvedValue(0);
    collectionDaoMock.removeById.mockResolvedValue(true);
    jest.spyOn(storageService.default, 'removeItemDir').mockResolvedValue(undefined);

    const result = await service.remove({ ownerId: 42, roles: [], permissions: creatorPerms, id: 46 });

    expect(result).toEqual({ id: 46, removed: true });
    expect(collectionDaoMock.removeById).toHaveBeenCalledWith(46);
  });

  it('创作者删他人集合 → FORBIDDEN', async () => {
    collectionDaoMock.findById.mockResolvedValue(rowOf(47, 777));
    collectionDaoMock.removeById.mockClear();

    await expect(service.remove({ ownerId: 42, roles: [], permissions: creatorPerms, id: 47 })).rejects.toThrow(
      '只能删除自己创建的集合'
    );
    expect(collectionDaoMock.removeById).not.toHaveBeenCalled();
  });
});

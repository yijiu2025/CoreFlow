/**
 * 藏宝阁内容模板服务与接口契约测试（2026-12-13 新 DB 契约）
 *
 * 新契约：
 *   · 模板 = 类别（code / category / name / description / tags / version / visibility / aiPrompt / enabled / sortOrder）
 *   · 绑定积木通过 vault_template_blocks 声明：blocks: [{blockCode, sortOrder, enabled, config}]
 *   · 模板表只存配置：字段契约/文件槽归积木（vault_blocks），UI 归前端组件目录
 *   · 模板视图回填绑定积木的 fieldSchema / fileSlots / specPrompt（来自 vault_blocks + 种子）
 *
 * 覆盖：
 *   1. 纯 DB 驱动：无内置模板，DB 无数据时 listTemplates 为空；
 *   2. validateTemplateSpec：category/name 必填、code 格式、blocks 归一（排序 / 去重 / 白名单）、忽略旧字段；
 *   3. 模板视图回填积木契约 + 写模板绑定时传 templateId / blockId；
 *   4. listTemplates 过滤停用 / 关键词 + includeDisabled + 版本指纹增量；
 *   5. vault_admin 权限门禁、导入冲突与覆写、部分更新、删除软删模板积木位；
 *   6. Fastify 路由：401 / 列表 canManage / 403 / GET /:code 返回完整模板。
 *
 * @author yijiu2025
 * @since 2026-12-11（重构 2026-12-13）
 */
import { afterEach, beforeAll, afterAll, describe, expect, it, jest } from '@jest/globals';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';

import globalsLoader from '../../framework/lifecycle/loader/registry/00-globals.js';
import templateDao from '../../app/vault/dao/template.dao.js';
import templateBlockDao from '../../app/vault/dao/template-block.dao.js';
import blockDao from '../../app/vault/dao/block.dao.js';
import catalogSnapshot from '../../app/vault/services/catalog-snapshot.service.js';
import templateService from '../../app/vault/services/template.service.js';
import registerTemplateRoutes from '../../api/vault/v1/templates.js';

/**
 * 装一套内存版 DAO mock（模板行 + 绑定积木位 + 积木定义）
 * @param {{blocks?: object[]}} [options={}] 额外积木定义
 */
function installMocks(options = {}) {
  const state = {
    templates: new Map(),
    templateBlocks: new Map(), // templateId -> rows[]
    nextTemplateId: 1,
    nextTemplateBlockId: 1
  };

  jest.spyOn(blockDao, 'listAll').mockResolvedValue(options.blocks ?? []);
  jest.spyOn(catalogSnapshot, 'invalidate').mockResolvedValue(undefined);

  jest.spyOn(templateDao, 'listAll').mockImplementation(async () => [...state.templates.values()]);
  jest.spyOn(templateDao, 'findByCode').mockImplementation(async code => state.templates.get(code) ?? null);
  jest.spyOn(templateDao, 'create').mockImplementation(async payload => {
    const row = { id: state.nextTemplateId++, ...payload };
    state.templates.set(row.code, row);
    return row;
  });
  jest.spyOn(templateDao, 'updateByCode').mockImplementation(async (code, patch) => {
    const next = { ...(state.templates.get(code) || {}), ...patch, code };
    state.templates.set(code, next);
    return next;
  });
  jest.spyOn(templateDao, 'deleteByCode').mockImplementation(async code => {
    const existed = state.templates.has(code);
    state.templates.delete(code);
    return existed;
  });

  jest.spyOn(templateBlockDao, 'listByTemplate').mockImplementation(async (templateId, opts = {}) => {
    const rows = [...(state.templateBlocks.get(Number(templateId)) || [])]
      .filter(row => !row.deletedAt)
      .filter(row => opts.includeDisabled || row.enabled !== false)
      .sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
    return rows;
  });
  jest.spyOn(templateBlockDao, 'create').mockImplementation(async payload => {
    const row = { id: state.nextTemplateBlockId++, ...payload };
    const list = state.templateBlocks.get(Number(payload.templateId)) || [];
    state.templateBlocks.set(Number(payload.templateId), [...list, row]);
    return row;
  });
  jest.spyOn(templateBlockDao, 'updateById').mockImplementation(async (id, patch) => {
    let hit = false;
    for (const [templateId, list] of state.templateBlocks) {
      const next = list.map(row => {
        if (Number(row.id) !== Number(id)) return row;
        hit = true;
        return { ...row, ...patch };
      });
      state.templateBlocks.set(templateId, next);
    }
    return hit;
  });
  jest.spyOn(templateBlockDao, 'softDeleteById').mockImplementation(async id => {
    let hit = false;
    for (const [templateId, list] of state.templateBlocks) {
      const next = list.map(row => {
        if (Number(row.id) !== Number(id)) return row;
        hit = true;
        return { ...row, deletedAt: new Date(), enabled: false };
      });
      state.templateBlocks.set(templateId, next);
    }
    return hit;
  });
  jest.spyOn(templateBlockDao, 'countValuesByTemplateBlock').mockResolvedValue(0);

  return state;
}

/** 自定义积木定义样例行（模拟 DB 里已安装的积木） */
const CUSTOM_BLOCK_ROW = {
  id: 9,
  code: 'custom-meta',
  name: '自定义元数据积木',
  description: '测试用积木',
  groupId: 'custom',
  fieldSchema: [
    { key: 'tone', label: '语气', type: 'string', required: false },
    { key: 'readme', label: '说明', type: 'markdown', required: false }
  ],
  fileSlots: [{ slot: 'attachments', accept: '.pdf', multiple: false, required: false }],
  specPrompt: '按 tone 生成内容',
  sampleValues: { tone: '正式' },
  version: 1,
  protocol: 1,
  enabled: true,
  sortOrder: 10
};

describe('Vault 内容模板（新 DB 契约）', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('纯 DB 驱动：无内置模板文件，DB 无数据时 listTemplates 为空', async () => {
    installMocks();
    await expect(templateService.listTemplates()).resolves.toEqual([]);
  });

  it('validateTemplateSpec：合法输入归一 blocks（别名、排序、默认值），忽略旧字段', () => {
    installMocks();
    const spec = templateService.validateTemplateSpec({
      code: 'demo-tpl',
      category: '演示类别',
      name: '演示模板',
      description: '描述',
      kind: 'layout',
      slots: [{ key: 'cover', label: '封面', role: 'cover' }],
      metaFields: [{ key: 'x', type: 'string' }],
      blocks: [{ code: 'file-block', order: 3, config: { foo: 1 } }]
    });
    expect(spec).toEqual({
      code: 'demo-tpl',
      category: '演示类别',
      name: '演示模板',
      description: '描述',
      tags: [],
      version: '1.0',
      visibility: 'public',
      aiPrompt: '',
      enabled: true,
      sortOrder: 100,
      blocks: [{ blockCode: 'file-block', sortOrder: 3, enabled: true, config: { foo: 1 } }]
    });
    expect(spec).not.toHaveProperty('kind');
    expect(spec).not.toHaveProperty('slots');
    expect(spec).not.toHaveProperty('metaFields');

    // 模板可见性与条目同口径三档：合法值保留，历史值/未知值保守收敛到 admin_only
    expect(
      templateService.validateTemplateSpec({ code: 'v-vip', category: 'c', name: 'n', visibility: 'vip_only' })
        .visibility
    ).toBe('vip_only');
    expect(
      templateService.validateTemplateSpec({ code: 'v-admin', category: 'c', name: 'n', visibility: 'admin_only' })
        .visibility
    ).toBe('admin_only');
    expect(
      templateService.validateTemplateSpec({ code: 'v-private', category: 'c', name: 'n', visibility: 'private' })
        .visibility
    ).toBe('admin_only');
    expect(
      templateService.validateTemplateSpec({ code: 'v-unlisted', category: 'c', name: 'n', visibility: 'unlisted' })
        .visibility
    ).toBe('admin_only');

    // blocks 缺省 → null（不改绑定）；空数组 → []
    expect(templateService.validateTemplateSpec({ code: 'no-blocks', category: 'c', name: 'n' }).blocks).toBeNull();
    expect(
      templateService.validateTemplateSpec({ code: 'empty-blocks', category: 'c', name: 'n', blocks: [] }).blocks
    ).toEqual([]);

    // code 格式 / category 必填 / name 必填
    expect(() => templateService.validateTemplateSpec({ code: 'Bad Code', category: 'c', name: 'n' })).toThrow(
      'INVALID_PARAM:code'
    );
    expect(() => templateService.validateTemplateSpec({ code: 'no-cat', name: 'n' })).toThrow('INVALID_PARAM:category');
    expect(() => templateService.validateTemplateSpec({ code: 'no-name', category: 'c' })).toThrow(
      'INVALID_PARAM:模板名称'
    );

    // 未知积木（未安装 / 不存在的 blockCode）
    expect(() =>
      templateService.validateTemplateSpec({
        code: 'bad-block',
        category: 'c',
        name: 'n',
        blocks: [{ blockCode: 'not-installed-block' }]
      })
    ).toThrow(/INVALID_PARAM:blocks\[0\]\.blockCode "not-installed-block"/);

    // 非数组 / 重复 / 超量
    expect(() =>
      templateService.validateTemplateSpec({ code: 'bad-type', category: 'c', name: 'n', blocks: { a: 1 } })
    ).toThrow('INVALID_PARAM:blocks 必须是数组');
    expect(() =>
      templateService.validateTemplateSpec({
        code: 'dup-block',
        category: 'c',
        name: 'n',
        blocks: [{ blockCode: 'file-block' }, { blockCode: 'file-block' }]
      })
    ).toThrow('INVALID_PARAM:blocks 存在重复积木 file-block');
  });

  it('创建模板：写入模板行 + 绑定积木位，视图回填积木 fieldSchema/fileSlots/specPrompt', async () => {
    const state = installMocks({ blocks: [CUSTOM_BLOCK_ROW] });
    const created = await templateService.createTemplate({
      actorId: 1,
      roles: ['vault_admin'],
      input: {
        code: 'custom-tpl',
        category: '自定义类别',
        name: '自定义模板',
        blocks: [{ blockCode: 'custom-meta', sortOrder: 2, config: { tone: '安静' } }]
      }
    });

    expect(created).toMatchObject({
      code: 'custom-tpl',
      category: '自定义类别',
      name: '自定义模板',
      enabled: true
    });
    expect(created.blocks).toHaveLength(1);
    expect(created.blocks[0]).toMatchObject({
      blockCode: 'custom-meta',
      name: '自定义元数据积木',
      sortOrder: 2,
      enabled: true,
      config: { tone: '安静' },
      fieldSchema: CUSTOM_BLOCK_ROW.fieldSchema,
      fileSlots: CUSTOM_BLOCK_ROW.fileSlots,
      specPrompt: '按 tone 生成内容'
    });
    expect(state.templates.size).toBe(1);
    expect(state.templateBlocks.get(1)).toHaveLength(1);
    expect(state.templateBlocks.get(1)[0]).toMatchObject({
      templateId: 1,
      blockId: 9,
      sortOrder: 2,
      enabled: true,
      config: { tone: '安静' }
    });
  });

  it('listTemplates：过滤停用 / 关键词 + includeDisabled + 版本指纹增量', async () => {
    const state = installMocks();
    state.templates.set('alpha', {
      id: 1,
      code: 'alpha',
      category: 'c1',
      name: 'Alpha 模板',
      enabled: true,
      sortOrder: 20,
      visibility: 'public'
    });
    state.templates.set('beta', {
      id: 2,
      code: 'beta',
      category: 'c2',
      name: 'Beta 模板',
      enabled: false,
      sortOrder: 10,
      visibility: 'vip_only'
    });
    state.templates.set('gamma', {
      id: 3,
      code: 'gamma',
      category: 'c1',
      name: 'Gamma 模板',
      enabled: true,
      sortOrder: 10,
      visibility: 'admin_only'
    });

    const enabled = await templateService.listTemplates();
    expect(enabled.map(t => t.code)).toEqual(['gamma', 'alpha']);

    const all = await templateService.listTemplates({ includeDisabled: true });
    expect(all.map(t => t.code)).toEqual(['beta', 'gamma', 'alpha']);

    const keyword = await templateService.listTemplates({ keyword: 'alpha' });
    expect(keyword.map(t => t.code)).toEqual(['alpha']);

    const first = await templateService.listTemplatesWithRevision();
    expect(first.unchanged).toBe(false);
    const second = await templateService.listTemplatesWithRevision({ rev: first.rev });
    expect(second.unchanged).toBe(true);
    expect(second.rev).toBe(first.rev);

    // 改模板后指纹变化
    state.templates.set('alpha', { ...state.templates.get('alpha'), name: 'Alpha 模板改名' });
    const third = await templateService.listTemplatesWithRevision({ rev: first.rev });
    expect(third.unchanged).toBe(false);
    expect(third.rev).not.toBe(first.rev);
  });

  it('写操作要求 vault_admin；导入冲突 / 覆写；部分更新；删除软删绑定积木位', async () => {
    const state = installMocks({ blocks: [CUSTOM_BLOCK_ROW] });
    const input = { code: 'landing', category: '落地页', name: '落地页模板' };

    await expect(templateService.createTemplate({ actorId: 10, roles: ['vault_member'], input })).rejects.toThrow(
      'FORBIDDEN:'
    );

    const created = await templateService.importTemplateSpec({
      actorId: 1,
      roles: ['vault_admin'],
      input
    });
    expect(created.action).toBe('created');

    await expect(
      templateService.importTemplateSpec({
        actorId: 1,
        roles: ['vault_admin'],
        input,
        allowOverwrite: false
      })
    ).rejects.toThrow('CONFLICT:');

    const overwritten = await templateService.importTemplateSpec({
      actorId: 1,
      roles: ['vault_admin'],
      input: { ...input, name: '落地页模板 v2' },
      allowOverwrite: true
    });
    expect(overwritten.action).toBe('updated');
    expect(overwritten.template.name).toBe('落地页模板 v2');

    // 部分更新：只改 enabled，其余字段保持不变
    state.templateBlocks.set(1, [{ id: 1, templateId: 1, blockId: 9, sortOrder: 1, enabled: true, config: {} }]);
    const disabled = await templateService.updateTemplate({
      actorId: 1,
      roles: ['vault_admin'],
      code: 'landing',
      input: { enabled: false }
    });
    expect(disabled.enabled).toBe(false);
    expect(disabled.name).toBe('落地页模板 v2');
    expect(disabled.category).toBe('落地页');

    const deleted = await templateService.deleteTemplate({ actorId: 1, roles: ['vault_admin'], code: 'landing' });
    expect(deleted).toEqual({ action: 'deleted', code: 'landing' });
    expect(state.templates.has('landing')).toBe(false);
    expect(state.templateBlocks.get(1)[0].deletedAt).toBeTruthy();

    await expect(templateService.getTemplate('landing')).rejects.toThrow('NOT_FOUND:');
  });

  describe('创作者模板权限（vault:item:write + createdBy 归属）', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    const creatorPerms = { allows: ['vault:item:write'], denies: [] };

    it('创作者可新建模板（createdBy 记本人），可改/删自己的模板', async () => {
      const state = installMocks({ blocks: [CUSTOM_BLOCK_ROW] });

      const created = await templateService.createTemplate({
        actorId: 20,
        roles: [],
        permissions: creatorPerms,
        input: { code: 'creator-tpl', category: '创作者', name: '创作者模板' }
      });
      expect(created).toMatchObject({ code: 'creator-tpl' });
      expect(state.templates.get('creator-tpl')).toMatchObject({ createdBy: 20, updatedBy: 20 });

      const updated = await templateService.updateTemplate({
        actorId: 20,
        roles: [],
        permissions: creatorPerms,
        code: 'creator-tpl',
        input: { name: '创作者模板 v2' }
      });
      expect(updated.name).toBe('创作者模板 v2');

      const deleted = await templateService.deleteTemplate({
        actorId: 20,
        roles: [],
        permissions: creatorPerms,
        code: 'creator-tpl'
      });
      expect(deleted).toEqual({ action: 'deleted', code: 'creator-tpl' });
      expect(state.templates.has('creator-tpl')).toBe(false);
    });

    it('创作者改/删他人模板 → FORBIDDEN', async () => {
      const state = installMocks();
      state.templates.set('admin-tpl', {
        id: 1,
        code: 'admin-tpl',
        category: 'c',
        name: '管理员模板',
        createdBy: 999,
        deletedAt: null
      });

      await expect(
        templateService.updateTemplate({
          actorId: 20,
          roles: [],
          permissions: creatorPerms,
          code: 'admin-tpl',
          input: { name: 'x' }
        })
      ).rejects.toThrow('FORBIDDEN:');

      await expect(
        templateService.deleteTemplate({ actorId: 20, roles: [], permissions: creatorPerms, code: 'admin-tpl' })
      ).rejects.toThrow('FORBIDDEN:');
    });

    it('创作者改/删无归属（createdBy 为空）模板 → FORBIDDEN', async () => {
      const state = installMocks();
      state.templates.set('legacy-tpl', {
        id: 2,
        code: 'legacy-tpl',
        category: 'c',
        name: '历史模板',
        createdBy: null,
        deletedAt: null
      });

      await expect(
        templateService.updateTemplate({
          actorId: 20,
          roles: [],
          permissions: creatorPerms,
          code: 'legacy-tpl',
          input: { name: 'x' }
        })
      ).rejects.toThrow('FORBIDDEN:');

      await expect(
        templateService.deleteTemplate({ actorId: 20, roles: [], permissions: creatorPerms, code: 'legacy-tpl' })
      ).rejects.toThrow('FORBIDDEN:');
    });
  });

  describe('Fastify 路由契约 /api/vault/v1/templates', () => {
    let app;
    let currentUser = null;

    beforeAll(async () => {
      app = Fastify({ logger: false });
      await app.register(cookie);
      await app.register(globalsLoader);
      app.addHook('onRequest', async request => {
        request.state = { user: currentUser };
      });
      await app.register(registerTemplateRoutes, { prefix: '/api/vault' });
      await app.ready();
    });

    afterAll(async () => {
      await app?.close();
    });

    it('未登录 401；普通会员可读列表且 canManage=false；写接口 403', async () => {
      installMocks();
      currentUser = null;
      const unauth = await app.inject({ method: 'GET', url: '/api/vault/v1/templates' });
      expect(unauth.statusCode).toBe(401);

      currentUser = { userId: 2, sub: 'u-2', roles: ['vault_member'] };
      const listRes = await app.inject({ method: 'GET', url: '/api/vault/v1/templates' });
      expect(listRes.statusCode).toBe(200);
      const body = listRes.json();
      expect(body.data.canManage).toBe(false);
      expect(body.data.templates).toEqual([]);
      expect(typeof body.data.rev).toBe('string');

      const deny = await app.inject({
        method: 'POST',
        url: '/api/vault/v1/templates',
        payload: { code: 'deny-test', category: '测试', name: '测试' }
      });
      expect(deny.statusCode).toBe(403);
    });

    it('vault_admin：列表 canManage=true，GET /:code 返回完整模板（含绑定积木契约）', async () => {
      installMocks({ blocks: [CUSTOM_BLOCK_ROW] });
      currentUser = {
        userId: 1,
        sub: 'u-1',
        roles: ['vault_admin'],
        permissions: { allows: ['vault:template:write'], denies: [] }
      };

      const createRes = await app.inject({
        method: 'POST',
        url: '/api/vault/v1/templates',
        payload: {
          code: 'route-tpl',
          category: '路由类别',
          name: '路由模板',
          blocks: [{ blockCode: 'custom-meta', sortOrder: 1 }]
        }
      });
      expect(createRes.statusCode).toBe(200);
      expect(createRes.json().data.template.code).toBe('route-tpl');

      const listRes = await app.inject({ method: 'GET', url: '/api/vault/v1/templates' });
      expect(listRes.json().data.canManage).toBe(true);
      expect(listRes.json().data.templates.map(t => t.code)).toEqual(['route-tpl']);

      const oneRes = await app.inject({ method: 'GET', url: '/api/vault/v1/templates/route-tpl' });
      expect(oneRes.statusCode).toBe(200);
      const tpl = oneRes.json().data.template;
      expect(tpl.name).toBe('路由模板');
      expect(tpl.blocks.map(b => b.blockCode)).toEqual(['custom-meta']);
      expect(tpl.blocks[0].fieldSchema.map(f => f.key)).toEqual(['tone', 'readme']);
      expect(tpl.blocks[0].fileSlots[0].slot).toBe('attachments');
    });

    it('创作者（item:write）路由新建 200 且 canManage=true；改无归属模板 service 403', async () => {
      const state = installMocks({ blocks: [CUSTOM_BLOCK_ROW] });
      currentUser = { userId: 20, sub: 'u-20', roles: [], permissions: { allows: ['vault:item:write'], denies: [] } };

      const createRes = await app.inject({
        method: 'POST',
        url: '/api/vault/v1/templates',
        payload: { code: 'creator-route', category: '创作者', name: '创作者路由模板' }
      });
      expect(createRes.statusCode).toBe(200);
      expect(createRes.json().data.template.code).toBe('creator-route');
      expect(state.templates.get('creator-route')).toMatchObject({ createdBy: 20 });

      const listRes = await app.inject({ method: 'GET', url: '/api/vault/v1/templates' });
      expect(listRes.json().data.canManage).toBe(true);

      // 无归属历史模板：路由放行（持 item:write），service 按 createdBy 归属拒绝 → 403
      state.templates.set('legacy', {
        id: 5,
        code: 'legacy',
        category: 'c',
        name: '历史模板',
        createdBy: null,
        deletedAt: null
      });
      const patchRes = await app.inject({
        method: 'PATCH',
        url: '/api/vault/v1/templates/legacy',
        payload: { name: 'x' }
      });
      expect(patchRes.statusCode).toBe(403);

      // 删自己的模板 → 200
      const deleteRes = await app.inject({ method: 'DELETE', url: '/api/vault/v1/templates/creator-route' });
      expect(deleteRes.statusCode).toBe(200);
    });
  });
});

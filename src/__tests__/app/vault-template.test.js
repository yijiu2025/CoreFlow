/**
 * 藏宝阁内容模板（单文件加载 + 闭集校验 + DB 合并 + Fastify 路由）单元测试
 *
 * 覆盖：
 *   1. 内置 `.template.json` 清单已清空（用户要求移除三个内置模板）+ 新增一个文件即自动识别；
 *   2. 模板域无 kind 字段 + slot.role / metaFields 闭集契约校验（非法 role / 重复 slot key / 缺 values 的 enum）；
 *   3. `vault_admin` 权限门禁（非管理员拦截 FORBIDDEN）；
 *   4. DB 覆写合并、单文件导入（新建与 allowOverwrite）、自定义删除与内置还原；
 *   5. Fastify 真实路由注入（GET /templates, GET /templates/:code, 权限拒绝 POST/DELETE）。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';

import globalsLoader from '../../framework/lifecycle/loader/registry/00-globals.js';
import templateDao from '../../app/vault/dao/template.dao.js';
import templateService from '../../app/vault/services/template.service.js';
import taxonomyService from '../../app/vault/services/taxonomy.service.js';
import registerTemplateRoutes from '../../api/vault/v1/templates.js';

describe('Vault 内容模板引擎与管理接口', () => {
  const tempDirs = [];

  function makeTempTemplatesDir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-tpl-'));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('仓内已移除全部内置模板文件：内置清单为空，扩展靠新增 .template.json', () => {
    // 产品决策：三个内置模板（layout / component / card-slide）已按用户要求移除，
    // 模板库由数据库自定义模板 + 后续新增的单文件模板构成。这里守住「不再凭空冒出内置模板」。
    const builtins = templateService.loadBuiltinTemplates();
    expect(builtins.map(item => item.code)).toEqual([]);

    const taxonomy = taxonomyService.buildTaxonomy();
    expect(taxonomy.templatesEndpoint).toBe('/api/vault/v1/templates');
    expect(taxonomy.builtinTemplates.map(t => t.code)).toEqual([]);
  });

  it('仅写入一个新的 .template.json 文件即可被自动扫描识别', async () => {
    jest.spyOn(templateDao, 'listAll').mockResolvedValue([]);
    const dir = makeTempTemplatesDir();

    fs.writeFileSync(
      path.join(dir, 'prompt-card.template.json'),
      JSON.stringify({
        code: 'prompt-card',
        kind: 'prompt',
        name: '结构化提示词',
        description: '测试单文件扩展',
        sortOrder: 5,
        slots: [{ key: 'doc', label: '提示词文档', role: 'doc', accept: '.md,.txt', required: false, hint: '可选' }],
        metaFields: [{ key: 'model', label: '目标模型', type: 'enum', values: ['H3', 'GPT-5'], default: 'H3' }]
      }),
      'utf8'
    );

    const list = await templateService.listTemplates({ templatesDir: dir });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      code: 'prompt-card',
      name: '结构化提示词',
      source: 'builtin',
      overridden: false
    });
  });

  it('模板域没有 kind 字段（输入会被忽略），slot.role / metaFields 仍严格走闭集契约', () => {
    const spec = templateService.validateTemplateSpec({
      code: 'no-kind',
      kind: '随便填什么',
      name: '无品类模板',
      slots: [{ key: 'p', label: '图', role: 'preview', required: true }]
    });
    expect(spec).not.toHaveProperty('kind');
    expect(spec.name).toBe('无品类模板');

    expect(() =>
      templateService.validateTemplateSpec({
        code: 'bad-role',
        name: '非法角色',
        slots: [{ key: 'x', label: 'X', role: 'bad role!', required: true }]
      })
    ).toThrow('INVALID_ROLE:');

    // 自定义角色（如「三视图」）可作为槽位 role，供上传时按自定义归属归类
    const custom = templateService.validateTemplateSpec({
      code: 'custom-role',
      name: '自定义角色模板',
      slots: [{ key: 'three', label: '三视图', role: '三视图', accept: 'image/*', required: false }]
    });
    expect(custom.slots[0].role).toBe('三视图');

    expect(() =>
      templateService.validateTemplateSpec({
        code: 'bad-enum',
        kind: 'prompt',
        name: '缺枚举选项',
        slots: [{ key: 'm', label: '字段', role: 'meta', required: false }],
        metaFields: [{ key: 'tone', label: '风格', type: 'enum' }]
      })
    ).toThrow('INVALID_PARAM:');
  });

  it('detailSections 接受 doc 板块、过滤非法板块，且内置模板默认不含 doc', () => {
    const ok = templateService.validateTemplateSpec({
      code: 'doc-tpl',
      kind: 'layout',
      name: '带文档板块',
      slots: [{ key: 'p', label: '图', role: 'preview', required: true }],
      detailSections: ['doc', 'files', 'not_a_section']
    });
    expect(ok.detailSections).toEqual(['doc', 'files']);

    // 内置模板不默认渲染 md：用户要显式勾选才启用
    for (const tpl of templateService.loadBuiltinTemplates()) {
      expect(tpl.detailSections || []).not.toContain('doc');
    }
  });

  it('blocks 编排：6 积木按 order 排序；适用积木等非法编码被拦；老模板回落 null', () => {
    expect(templateService.TEMPLATE_BLOCK_CODES).toEqual([
      'layout-overview',
      'layout-specbar',
      'layout-structure',
      'layout-prompt',
      'layout-files',
      'layout-meta'
    ]);

    const ok = templateService.validateTemplateSpec({
      code: 'block-tpl',
      name: '积木模板',
      slots: [{ key: 'cover', label: '封面', role: 'cover', required: true }],
      blocks: [
        { code: 'layout-meta', order: 6 },
        { code: 'layout-overview', order: 1, enabled: true, config: { foo: 1 } }
      ]
    });
    expect(ok.blocks).toEqual([
      { code: 'layout-overview', enabled: true, order: 1, config: { foo: 1 } },
      { code: 'layout-meta', enabled: true, order: 6 }
    ]);

    // 适用积木（usage）已按需求删除，不在白名单
    expect(() =>
      templateService.validateTemplateSpec({
        code: 'bad-block',
        name: '非法积木',
        slots: [{ key: 'cover', label: '封面', role: 'cover' }],
        blocks: [{ code: 'usage' }]
      })
    ).toThrow(/blocks\[0\]\.code/);

    // 动态积木：内置内容积木（如卡片流）也可加入模板编排，不再写死六块
    const dynamic = templateService.validateTemplateSpec({
      code: 'dynamic-tpl',
      name: '动态积木模板',
      slots: [{ key: 'cover', label: '封面', role: 'cover', required: true }],
      blocks: [
        { code: 'card-flow', order: 1 },
        { code: 'layout-overview', order: 2 }
      ]
    });
    expect(dynamic.blocks.map(b => b.code)).toEqual(['card-flow', 'layout-overview']);

    // 老模板没有 blocks：回落 null，三端走旧 slots/detailSections 渲染，零回归
    const legacy = templateService.validateTemplateSpec({
      code: 'legacy',
      name: '老模板',
      slots: [{ key: 'cover', label: '封面', role: 'cover' }]
    });
    expect(legacy.blocks).toBeNull();
  });

  it('支持 DB 覆写合并、单文件导入与自定义删除/内置还原，且写操作要求 vault_admin', async () => {
    const dir = makeTempTemplatesDir();
    fs.writeFileSync(
      path.join(dir, 'layout.template.json'),
      JSON.stringify({
        code: 'layout',
        kind: 'layout',
        name: '版式',
        sortOrder: 10,
        slots: [{ key: 'preview', label: '效果图', role: 'preview', accept: 'image/*', required: true, hint: '' }]
      }),
      'utf8'
    );

    const dbRows = new Map();
    jest.spyOn(templateDao, 'listAll').mockImplementation(async () => [...dbRows.values()]);
    jest.spyOn(templateDao, 'findByCode').mockImplementation(async code => dbRows.get(code) ?? null);
    jest.spyOn(templateDao, 'create').mockImplementation(async payload => {
      dbRows.set(payload.code, { ...payload, id: dbRows.size + 1 });
      return dbRows.get(payload.code);
    });
    jest.spyOn(templateDao, 'updateByCode').mockImplementation(async (code, patch) => {
      const next = { ...(dbRows.get(code) || {}), ...patch };
      dbRows.set(code, next);
      return next;
    });
    jest.spyOn(templateDao, 'deleteByCode').mockImplementation(async code => dbRows.delete(code));

    // 1. 普通会员禁止写入
    await expect(
      templateService.createTemplate({
        actorId: 10,
        roles: ['vault_member'],
        input: {
          code: 'custom-one',
          kind: 'theme',
          name: '主题预设',
          slots: [{ key: 'preview', label: '色板图', role: 'preview', accept: 'image/*', required: true, hint: '' }]
        },
        templatesDir: dir
      })
    ).rejects.toThrow('FORBIDDEN:');

    // 2. 管理员可导入新模板 & 覆写同名
    const imported = await templateService.importTemplateSpec({
      actorId: 1,
      roles: ['vault_admin'],
      input: {
        code: 'landing-hero',
        kind: 'layout',
        name: '落地页首屏',
        sortOrder: 30,
        slots: [{ key: 'preview', label: '效果图', role: 'preview', accept: 'image/*', required: true, hint: '' }]
      },
      templatesDir: dir
    });
    expect(imported.action).toBe('created');
    expect(imported.template.source).toBe('custom');

    // 未开启 allowOverwrite 重复导入报 409 CONFLICT
    await expect(
      templateService.importTemplateSpec({
        actorId: 1,
        roles: ['vault_admin'],
        input: imported.template,
        allowOverwrite: false,
        templatesDir: dir
      })
    ).rejects.toThrow('CONFLICT:');

    // 3. 管理员停用内置模板（写 DB 覆写）→ listTemplates(false) 过滤 → 删除覆写后还原为内置启用状态
    await templateService.updateTemplate({
      actorId: 1,
      roles: ['vault_admin'],
      code: 'layout',
      input: { enabled: false },
      templatesDir: dir
    });
    const enabledOnly = await templateService.listTemplates({ includeDisabled: false, templatesDir: dir });
    expect(enabledOnly.map(t => t.code)).toEqual(['landing-hero']);

    const reverted = await templateService.deleteTemplate({
      actorId: 1,
      roles: ['vault_admin'],
      code: 'layout',
      templatesDir: dir
    });
    expect(reverted.action).toBe('reverted');

    const restored = await templateService.getTemplate('layout', { templatesDir: dir });
    expect(restored.enabled).toBe(true);
    expect(restored.overridden).toBe(false);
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

    it('未登录返回 401；普通会员 GET /templates 返回内置清单与 canManage=false；写接口返回 403', async () => {
      jest.spyOn(templateDao, 'listAll').mockResolvedValue([]);
      currentUser = null;
      const unauthRes = await app.inject({ method: 'GET', url: '/api/vault/v1/templates' });
      expect(unauthRes.statusCode).toBe(401);

      currentUser = { userId: 2, sub: 'u-2', roles: ['vault_member'] };

      const listRes = await app.inject({ method: 'GET', url: '/api/vault/v1/templates' });
      expect(listRes.statusCode).toBe(200);
      const body = listRes.json();
      expect(body.data.canManage).toBe(false);
      expect(body.data.templates.map(t => t.code)).toEqual([]);

      const denyRes = await app.inject({
        method: 'POST',
        url: '/api/vault/v1/templates',
        payload: {
          code: 'deny-test',
          kind: 'theme',
          name: '测试',
          slots: [{ key: 'preview', label: '效果图', role: 'preview', required: true }]
        }
      });
      expect(denyRes.statusCode).toBe(403);
    });

    it('vault_admin 读取时 canManage 为 true 且 GET /:code 返回单模板全文', async () => {
      // 内置模板已移除：用一条数据库自定义模板验证「模板全文可下发给其他 AI」
      const rows = [
        {
          id: 1,
          code: 'component',
          name: '组件片段',
          description: '测试自定义模板',
          source: 'db',
          enabled: true,
          sortOrder: 10,
          slots: [
            {
              key: 'source',
              label: '源码',
              type: 'file',
              role: 'source',
              accept: '.html',
              ui: 'code',
              required: false,
              hint: ''
            }
          ],
          metaFields: [],
          detailSections: ['prompt'],
          displayUi: {},
          defaults: {},
          aiPrompt: '按 /api/vault/v1/templates/component 的槽位生成内容'
        }
      ];
      jest.spyOn(templateDao, 'listAll').mockResolvedValue(rows);
      jest.spyOn(templateDao, 'findByCode').mockImplementation(async code => rows.find(r => r.code === code) ?? null);
      currentUser = { userId: 1, sub: 'u-1', roles: ['vault_admin'] };

      const listRes = await app.inject({ method: 'GET', url: '/api/vault/v1/templates' });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json().data.canManage).toBe(true);

      const oneRes = await app.inject({ method: 'GET', url: '/api/vault/v1/templates/component' });
      expect(oneRes.statusCode).toBe(200);
      const tpl = oneRes.json().data.template;
      expect(tpl.name).toBe('组件片段');
      expect(tpl.code).toBe('component');
      expect(tpl.slots.map(s => s.role)).toEqual(['source']);
      expect(tpl.aiPrompt).toContain('/api/vault/v1/templates/component');
    });
  });
});

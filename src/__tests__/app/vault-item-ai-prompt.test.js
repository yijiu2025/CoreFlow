/**
 * 资源消费提示词（ai-prompt）服务与路由测试
 *
 * 覆盖：
 *   1. buildAiPrompt 拼装：publicId / API 形态 / 模板名 / 各积木 specPrompt 注入正文；
 *   2. specPrompt 缺省回落 fieldSchema/fileSlots 摘要；
 *   3. 条目不可读（NOT_FOUND / 会员档不足）正确拒绝；
 *   4. Fastify 路由契约：401 / 200 负载形状 / 404。
 *
 * @author yijiu2025
 * @since 2026-12-19
 */
import { afterEach, beforeAll, afterAll, describe, expect, it, jest } from '@jest/globals';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';

import globalsLoader from '../../framework/lifecycle/loader/registry/00-globals.js';
import itemDao from '../../app/vault/dao/item.dao.js';
import fileDao from '../../app/vault/dao/file.dao.js';
import blockValueDao from '../../app/vault/dao/block-value.dao.js';
import templateBlockDao from '../../app/vault/dao/template-block.dao.js';
import templateDao from '../../app/vault/dao/template.dao.js';
import blockDao from '../../app/vault/dao/block.dao.js';
import collectionDao from '../../app/vault/dao/collection.dao.js';
import itemService from '../../app/vault/services/item.service.js';
import registerItemRoutes from '../../api/vault/v1/items.js';

/** 条目行样例（visibility=public，任何登录用户可读） */
const ITEM_ROW = {
  id: 11,
  publicId: 'ab12cd34ef56',
  templateId: 3,
  title: '深色落地页复刻',
  summary: '三栏卡片落地页，Vue3 + Tailwind',
  tags: ['官网', '深色'],
  collectionId: null,
  visibility: 'public',
  creatorId: 1,
  coverType: '',
  coverPosition: '',
  fileCount: 1,
  totalBytes: 100,
  accessCount: 0,
  deletedAt: null,
  createdAt: new Date(),
  updatedAt: new Date()
};

/** 模板行样例 */
const TEMPLATE_ROW = { id: 3, code: 'web-clone', name: '网页复刻', aiPrompt: '', enabled: true, deletedAt: null };

/** 绑定积木位样例（blockId=9 → file-block） */
const TEMPLATE_BLOCK_ROW = {
  id: 5,
  templateId: 3,
  blockId: 9,
  sortOrder: 1,
  enabled: true,
  deletedAt: null,
  config: null
};

/** file-block 积木定义样例（含 specPrompt） */
const FILE_BLOCK_ROW = {
  id: 9,
  code: 'file-block',
  name: '文件积木',
  fieldSchema: [],
  fileSlots: [{ slot: 'files', role: '', mimes: ['*'], allowCustomRoles: true }],
  specPrompt: '文件积木承载条目的全部附件。',
  enabled: true,
  deletedAt: null
};

/** 安装 DAO mock（内存行；itemDao.findByPublicId 默认返回可读条目） */
function installMocks() {
  jest
    .spyOn(itemDao, 'findByPublicId')
    .mockImplementation(async pid => (pid === ITEM_ROW.publicId ? { ...ITEM_ROW } : null));
  jest.spyOn(itemDao, 'incrementAccessCount').mockResolvedValue(undefined);
  jest.spyOn(fileDao, 'findByItemId').mockResolvedValue([]);
  jest.spyOn(blockValueDao, 'listByItem').mockResolvedValue([]);
  jest.spyOn(templateBlockDao, 'listByTemplate').mockResolvedValue([{ ...TEMPLATE_BLOCK_ROW }]);
  jest.spyOn(templateDao, 'findById').mockResolvedValue({ ...TEMPLATE_ROW });
  jest.spyOn(templateDao, 'findByCode').mockResolvedValue({ ...TEMPLATE_ROW });
  jest.spyOn(blockDao, 'listAll').mockResolvedValue([{ ...FILE_BLOCK_ROW }]);
  jest.spyOn(collectionDao, 'findById').mockResolvedValue(null);
}

describe('资源消费提示词（ai-prompt）', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('buildAiPrompt 拼装 publicId、API 形态、模板名与积木 specPrompt', async () => {
    installMocks();
    const result = await itemService.buildAiPrompt({
      baseUrl: 'https://x.test/api/vault/v1',
      viewerId: 2,
      roles: ['vault_member'],
      publicId: ITEM_ROW.publicId
    });
    expect(result.publicId).toBe(ITEM_ROW.publicId);
    expect(result.prompt).toContain(`当前资源 ID 为：${ITEM_ROW.publicId}`);
    expect(result.prompt).toContain('GET https://x.test/api/vault/v1/items/ab12cd34ef56');
    expect(result.prompt).toContain('/files/{role}?i=<序号>');
    expect(result.prompt).toContain('Authorization: Bearer');
    expect(result.prompt).toContain('本资源所属模板「网页复刻」的积木说明');
    expect(result.prompt).toContain('【文件积木】(file-block)');
    expect(result.prompt).toContain('文件积木承载条目的全部附件');
  });

  it('specPrompt 为空的积木回落到字段/槽位摘要', async () => {
    installMocks();
    jest.spyOn(blockDao, 'listAll').mockResolvedValue([
      {
        ...FILE_BLOCK_ROW,
        specPrompt: '',
        fieldSchema: [{ key: 'tone', label: '语气', type: 'string', required: true }]
      }
    ]);
    const result = await itemService.buildAiPrompt({
      baseUrl: 'http://h.test/api/vault/v1',
      viewerId: 2,
      roles: ['vault_member'],
      publicId: ITEM_ROW.publicId
    });
    expect(result.prompt).toContain('字段 tone（语气，string，必填）');
    expect(result.prompt).toContain('允许自定义 role');
  });

  it('条目不存在（含软删，DAO 过滤 deletedAt）抛 NOT_FOUND', async () => {
    installMocks();
    await expect(
      itemService.buildAiPrompt({
        baseUrl: 'http://h.test',
        viewerId: 2,
        roles: ['vault_member'],
        publicId: 'zz99zz99zz99'
      })
    ).rejects.toThrow('NOT_FOUND:');

    jest.spyOn(itemDao, 'findByPublicId').mockResolvedValue(null);
    await expect(
      itemService.buildAiPrompt({
        baseUrl: 'http://h.test',
        viewerId: 2,
        roles: ['vault_member'],
        publicId: ITEM_ROW.publicId
      })
    ).rejects.toThrow('NOT_FOUND:');
  });

  describe('Fastify 路由契约 /api/vault/v1/items/:publicId/ai-prompt', () => {
    let app;
    let currentUser = null;

    beforeAll(async () => {
      app = Fastify({ logger: false });
      await app.register(cookie);
      await app.register(globalsLoader);
      app.addHook('onRequest', async request => {
        request.state = { user: currentUser };
      });
      await app.register(registerItemRoutes, { prefix: '/api/vault' });
      await app.ready();
    });

    afterAll(async () => {
      await app?.close();
    });

    it('未登录 401；登录后返回 { publicId, prompt }；不存在的条目 404', async () => {
      installMocks();
      currentUser = null;
      const unauth = await app.inject({ method: 'GET', url: `/api/vault/v1/items/${ITEM_ROW.publicId}/ai-prompt` });
      expect(unauth.statusCode).toBe(401);

      currentUser = { userId: 2, sub: 'u-2', roles: ['vault_member'], permissions: { allows: [], denies: [] } };
      const ok = await app.inject({ method: 'GET', url: `/api/vault/v1/items/${ITEM_ROW.publicId}/ai-prompt` });
      expect(ok.statusCode).toBe(200);
      const body = ok.json();
      expect(body.data.publicId).toBe(ITEM_ROW.publicId);
      expect(body.data.prompt).toContain('当前资源 ID 为：ab12cd34ef56');
      // baseUrl 按请求 host 解析（light-my-request 注入的 host 带 :80 端口）
      expect(body.data.prompt).toContain(`GET http://localhost:80/api/vault/v1/items/${ITEM_ROW.publicId}`);

      const missing = await app.inject({ method: 'GET', url: '/api/vault/v1/items/zz99zz99zz99/ai-prompt' });
      expect(missing.statusCode).toBe(404);
    });
  });
});

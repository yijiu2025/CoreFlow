/**
 * vault 文件下发路由：内联响应头与可见性角色传递
 *
 * 对应安全审查：
 *   · 高-1：HTML inline 预览必须带 CSP sandbox allow-scripts；SVG 一律 attachment；
 *   · 中-2：loadReadable 必须收到会话 roles（vip_only / admin_only 才能按会员档放行）。
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, jest } from '@jest/globals';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { Readable } from 'node:stream';
import globalsLoader from '../../framework/lifecycle/loader/registry/00-globals.js';
import itemService from '../../app/vault/services/item.service.js';
import fileService from '../../app/vault/services/file.service.js';
import registerFileRoutes from '../../api/vault/v1/files.js';

const PUBLIC_ID = 'ab12cd34ef56';
const ITEM = { id: 1, publicId: PUBLIC_ID, visibility: 'public', ownerId: 1 };

describe('vault 文件下发：CSP / Content-Disposition / roles', () => {
  let app;
  let currentUser = { sub: 'u-2', userId: 2, roles: ['vault_admin'] };

  beforeAll(async () => {
    app = Fastify({ logger: false });
    await app.register(cookie);
    await app.register(globalsLoader);
    app.addHook('onRequest', async request => {
      request.state = { user: currentUser };
    });
    await app.register(registerFileRoutes, { prefix: '/api/vault' });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** 安装条目读权限与读流 mock，返回 loadReadable 的 spy */
  function mockFile(mime) {
    const loadSpy = jest.spyOn(itemService, 'loadReadable').mockResolvedValue(ITEM);
    jest.spyOn(fileService, 'readStream').mockResolvedValue({
      file: { name: 'sample.bin', mime, role: 'media-html', storagePath: 'sample.bin' },
      abs: 'sample.bin',
      stream: Readable.from(['x'])
    });
    return loadSpy;
  }

  it('HTML ?inline=1 → inline + CSP sandbox allow-scripts，并把 roles 传给 loadReadable', async () => {
    const loadSpy = mockFile('text/html');
    const res = await app.inject({
      method: 'GET',
      url: `/api/vault/v1/items/${PUBLIC_ID}/files/media-html?inline=1`
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^inline;/);
    expect(res.headers['content-security-policy']).toBe('sandbox allow-scripts');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(loadSpy).toHaveBeenCalledWith({
      viewerId: 2,
      roles: ['vault_admin'],
      publicId: PUBLIC_ID
    });
  });

  it('HTML 不带 inline → attachment 且无 CSP', async () => {
    mockFile('text/html');
    const res = await app.inject({
      method: 'GET',
      url: `/api/vault/v1/items/${PUBLIC_ID}/files/media-html`
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
    expect(res.headers['content-security-policy']).toBeUndefined();
  });

  it('SVG 一律 attachment（即使 image/* 也不内联）', async () => {
    mockFile('image/svg+xml');
    const res = await app.inject({
      method: 'GET',
      url: `/api/vault/v1/items/${PUBLIC_ID}/files/media-image`
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
    expect(res.headers['content-security-policy']).toBeUndefined();
  });

  it('PNG 仍可内联展示', async () => {
    mockFile('image/png');
    const res = await app.inject({
      method: 'GET',
      url: `/api/vault/v1/items/${PUBLIC_ID}/files/media-image`
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^inline;/);
    expect(res.headers['content-security-policy']).toBeUndefined();
  });
});

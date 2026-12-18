/**
 * 前端挂载点路由：public/ 静态文件兜底
 *
 * 回归背景（真实 bug）：头像上传成功、URL 写进 profile，但界面一直显示首字母，
 * 表现为「更换头像无效」。根因：`/:prefix/*` 参数通配优先级高于 @fastify/static，
 * `/admin/u/1/avatar-x.jpg` 被 admin 挂载点截住，产物里没有该文件就 SPA 回退吐出
 * index.html —— 浏览器把 HTML 当图片解析，裂图后回落到首字母。
 *
 * 🔴 必须用真实 Fastify + app.inject() 驱动：bug 出在路由分发优先级，单测函数
 *    自身永远是绿的。挂载表用 registerWebApps 的第二参数显式传入，**不 mock**
 *    app-registry / auth —— jest 的 unstable_mockModule 按模块路径全局生效，
 *    替身缺一个具名导出就会让同轮里其它套件 import 时当场 SyntaxError。
 */
import fs from 'node:fs';
import path from 'node:path';

const { registerWebApps } = await import('../../../../framework/ingress/http/web-apps.js');
const { PUBLIC_ROOT } = await import('../../../../framework/persistence/storage/index.js');

/** 钉死一个 /admin 主挂载点（requireAuth=false，不碰会话模块） */
const mounts = [{ appId: 'admin', prefix: '/admin', dir: 'admin', spa: true, injectBase: true, requireAuth: false }];

/** 用真实存在的头像文件，不造临时文件，避免清理时序问题 */
const REAL_AVATAR = 'admin/u/1/avatar-91789dd1fb73.jpg';
const hasRealAvatar = fs.existsSync(path.join(PUBLIC_ROOT, REAL_AVATAR));

describe('web-apps public 静态兜底', () => {
  let app;
  beforeAll(async () => {
    const Fastify = (await import('fastify')).default;
    app = Fastify();
    registerWebApps(app, mounts);
    await app.ready();
  });
  afterAll(async () => {
    if (app) await app.close();
  });

  test('挂载点存在但产物里没有的 public 文件 → 图片直出，不回退 SPA', async () => {
    if (!hasRealAvatar) {
      /* 没有真实头像时造一个临时文件 */
      const dir = path.join(PUBLIC_ROOT, 'admin', 'u', '__webapps_test__');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'avatar-test.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));
    }
    const url = hasRealAvatar ? `/${REAL_AVATAR}` : '/admin/u/__webapps_test__/avatar-test.jpg';
    const res = await app.inject({ method: 'GET', url });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/image\/jpeg/);
    /* 没被 SPA 吞掉的关键判据：响应体是 JPEG 魔数，不是 <!doctype html> */
    expect(res.rawPayload[0]).toBe(0xff);
    expect(res.rawPayload[1]).toBe(0xd8);
  });

  test('无扩展名的前端深链不被 public 兜底误伤（仍回退 SPA）', async () => {
    const res = await app.inject({ method: 'GET', url: '/admin/settings/profile' });
    expect(res.headers['content-type']).toMatch(/text\/html/);
  });

  test('public 下也没有的带扩展名路径 → 不误伤，仍走 SPA', async () => {
    const res = await app.inject({ method: 'GET', url: '/admin/u/__webapps_test__/not-there.jpg' });
    expect(res.headers['content-type']).toMatch(/text\/html/);
  });
});

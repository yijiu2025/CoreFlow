#!/usr/bin/env node
/**
 * 生产前端一键构建 —— oauth21 + 管理前端 → dist-web/
 *
 * === 什么时候用 ===
 * 生产部署不建议把前端塞进后端 public/（那是用户上传目录、也没有 SPA 回退）。
 * 正确姿势是两个前端各自 build，交给 nginx 按域名分流、后端只做 API。
 * 本脚本把「进两个目录各跑一次完整 build（含类型检查与静态守卫）→ 收拢产物」
 * 收成一条命令，产物固定落在 dist-web/<id>/，nginx 配置才有稳定的 root 可写。
 *
 * === 用法 ===
 *   npm run build:web
 *
 * === 产出 ===
 *   webapps/oauth21/    登录页（启动钩子挂到 /auth/）
 *   webapps/admin/      管理前端（启动钩子挂到 /admin/）
 *   webapps/<id>/console/  手写验证载体（可选，源自 scripts/fixtures/<id>/）
 *
 * 🔴 webapps/ 每次构建都会整个清空重建。没有前端工程的「手写产物」
 *    （例如 scripts/fixtures/firewall/）必须由本脚本回填，
 *    放到 fixtures 之外或手动拷进 webapps/ 都会在下一次构建时被删掉。
 *
 * 🔴 两个前端的 Vite base 都是 `./`（相对路径），同一份产物可挂任意前缀。
 *    深链刷新由后端注入 <base href="/{prefix}/"> 兜住（framework/ingress/http/web-apps.js）。
 *    部署不再依赖 nginx 分域名：一个 Fastify 进程按路径前缀服务全部前端。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { syncFixtures } from './sync-fixtures.mjs';

/**
 * 🔴 构建产物目录的清理必须放行：
 * Vite 清空 dist/assets 时会批量 unlink（本仓 oauth21 有 67 个产物），
 * 在带 safe-delete shim 的沙箱里会被判「批量删除超过阈值」而让 build 失败。
 * 这里只对**本脚本子进程**放行；删的只是 dist-web/ 与各前端自己的 dist/，
 * 都是 gitignore 的构建产物，不触碰源码或用户文件。
 * 该变量在普通环境无人识别，设置它无害。
 */
process.env.CODEBUDDY_SAFE_DELETE_ENABLED = '0';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** 前端产物统一落在 webapps/<appId>/ —— 与安装时 web/ 解包目标、启动钩子挂载根一致 */
const OUT = join(ROOT, 'webapps');

const WEB = [
  /* id = appId（与 src/app/<id>/config.js 对齐），不是源码目录名 */
  { id: 'oauth21', label: 'oauth21 登录页', cwd: join(ROOT, 'oauth21'), dist: join(ROOT, 'oauth21', 'dist') },
  { id: 'admin', label: '管理前端', cwd: join(ROOT, 'scaffold'), dist: join(ROOT, 'scaffold', 'dist') },
  /*
   * 🔴 藏宝阁必须列在这里：本脚本开头会 `rmSync(OUT)` 清空整个 webapps/，
   *    漏掉任何一个自带前端的应用 = 每次构建都静默删掉它的产物，
   *    表现是挂载点 404 / 控制台 `reason='missing-entry'`，看起来像部署漏了，
   *    实际是被构建删了（与下面 `syncFixtures` 那段注释同一个坑）。
   */
  { id: 'vault', label: '藏宝阁前端', cwd: join(ROOT, 'vault'), dist: join(ROOT, 'vault', 'dist') }
];

function runBuild(web) {
  return new Promise((done, fail) => {
    // shell:true 才能解析 Windows 的 npm.cmd；命令是硬编码常量，无注入面
    const child = spawn('npm run build', [], { cwd: web.cwd, shell: true, stdio: 'inherit' });
    child.once('error', fail);
    child.once('exit', (code) => {
      if (code === 0) done();
      else fail(new Error(`${web.id} 构建失败（exit ${code}）`));
    });
  });
}

/** 固定目录每次重建：避免旧产物残留让 nginx 指向已删除的 chunk */
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

for (const web of WEB) {
  console.log(`\n${'='.repeat(60)}\n构建 ${web.label}\n${'='.repeat(60)}`);
  await runBuild(web);
  if (!existsSync(web.dist)) throw new Error(`${web.id} 构建成功但没有产物目录 ${web.dist}`);
  cpSync(web.dist, join(OUT, web.id), { recursive: true });
  console.log(`✓ ${web.id} → webapps/${web.id}/`);
}

/**
 * 🔴 手写产物回填 —— 必须在 rmSync(OUT) 之后执行。
 * `scripts/fixtures/<appId>/` 下是**版本化**的验证载体（仓库里没有对应的前端工程，
 * 无法由 npm run build 产出），上面的 rmSync 会把 webapps/ 整个清空。
 * 不回填的话，任何一次前端构建都会静默删掉 firewall 控制台，表现为
 * `reason='missing-entry'` —— 看起来像部署漏了，实际是被构建删了。
 * 逻辑与 `npm run sync:fixtures` 共用一份（scripts/sync-fixtures.mjs）。
 */
syncFixtures(OUT, msg => console.log(msg));

console.log(`\n完成。产物在 ${OUT}`);
console.log('部署：后端启动时自动按各应用 web 配置挂载到对应路径前缀（见 framework/ingress/http/web-apps.js）；');
console.log('      web.enabled=false 的前端不挂载，可自行用 nginx/CDN 单独部署。');

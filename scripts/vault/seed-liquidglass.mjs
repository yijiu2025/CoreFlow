/**
 * 更新 vault 条目 -Z0RqWpLgFLu：LiquidGlass-Vue 详细介绍（幂等）
 * 用法：node --env-file=.env scripts/vault/seed-liquidglass.mjs
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAllModels } from '../../src/framework/persistence/db/models.js';
import { getModel } from '../../src/framework/persistence/db/index.js';
import { logStdout } from '../../src/framework/support/log/index.js';
import itemService from '../../src/app/vault/services/item.service.js';
import fileService from '../../src/app/vault/services/file.service.js';
import itemDao from '../../src/app/vault/dao/item.dao.js';
import fileDao from '../../src/app/vault/dao/file.dao.js';
import { SUMMARY, TAGS, DOCS, PROMPTS, LINKS } from './liquidglass-data.mjs';
import { buildLiquidGlassPage } from './liquidglass-page.mjs';

const PUBLIC_ID = '-Z0RqWpLgFLu';
const ASSET_DIR = fileURLToPath(new URL('./assets/', import.meta.url));

async function resolveActor() {
  const Role = getModel('Role');
  const UserRole = getModel('UserRole');
  const role = await Role.findOne({ where: { code: 'superadmin', app_id: 'GLOBAL' }, raw: true });
  if (role) {
    const hit = await UserRole.findOne({ where: { role_id: role.id, delete_version: 0 }, order: [['user_id', 'ASC']], raw: true });
    if (hit?.user_id) return Number(hit.user_id);
  }
  const User = getModel('User');
  const user = await User.findOne({ order: [['id', 'ASC']], raw: true, attributes: ['id'] });
  if (!user) throw new Error('没有可用用户，无法确定创建者');
  return Number(user.id);
}

async function updateItem(actorId) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  const blocks = [
    { blockCode: 'content-head', other: {} },
    { blockCode: 'media-block', other: {} },
    { blockCode: 'gallery-block', other: {} },
    { blockCode: 'file-block', other: {} },
    { blockCode: 'prompt-block', other: { items: PROMPTS } },
    { blockCode: 'markdown-block', other: { documents: DOCS, toc: true } },
    { blockCode: 'links-block', other: { links: LINKS } }
  ];
  await itemService.updateItem({
    ...ctx,
    publicId: PUBLIC_ID,
    input: { summary: SUMMARY, tags: TAGS, blocks }
  });
  logStdout('♻️  条目已更新：' + PUBLIC_ID);
}

async function ensureMediaHtml(actorId) {
  const row = await itemDao.findByPublicId(PUBLIC_ID);
  if (!row) throw new Error('条目不存在：' + PUBLIC_ID);
  const buffer = Buffer.from(buildLiquidGlassPage(), 'utf8');
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'media-html');
  if (existing.length === 1 && existing[0].sha256 === sha) {
    logStdout('♻️  media-html 已是最新');
    return;
  }
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({ viewerId: actorId, roles: ['superadmin'], permissions: {}, publicId: PUBLIC_ID, role: 'media-html', index: 0 });
    remaining -= 1;
  }
  await fileService.upload({ item: row, role: 'media-html', buffer, filename: 'LiquidGlass-Vue-详细介绍.html', clientMime: 'text/html' });
  logStdout(`✅ media-html 已更新（${buffer.length}B）`);
}

async function ensureSiteShot(actorId) {
  const row = await itemDao.findByPublicId(PUBLIC_ID);
  const buffer = fs.readFileSync(path.join(ASSET_DIR, 'liquidglass-site.jpg'));
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'gallery-image');
  if (existing.some(f => f.sha256 === sha)) {
    logStdout('♻️  官网截图已在图集中');
    return;
  }
  await fileService.upload({ item: row, role: 'gallery-image', buffer, filename: 'liquidglass-site.jpg', clientMime: 'image/jpeg' });
  logStdout('✅ 官网截图已追加到图集');
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  await updateItem(actorId);
  await ensureMediaHtml(actorId);
  await ensureSiteShot(actorId);
  logStdout('\n🎉 LiquidGlass-Vue 详细介绍更新完成');
  process.exit(0);
}

main().catch(err => { console.error('❌ LiquidGlass-Vue 种子失败：', err); process.exit(1); });

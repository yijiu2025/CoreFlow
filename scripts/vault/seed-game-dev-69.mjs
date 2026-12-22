/**
 * 游戏开发条目：拆解 69 个爆款小游戏，3 个让人上瘾的界面细节（幂等）
 * 用法：node --env-file=.env scripts/vault/seed-game-dev-69.mjs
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
import { TITLE, SUMMARY, TAGS, DOCS, PROMPTS, LINKS } from './game-dev-69-data.mjs';
import { build69TipsPage } from './game-dev-69-page.mjs';

const ASSET_DIR = fileURLToPath(new URL('./assets/game-dev-69/', import.meta.url));
const COLLECTION_ID = 28;
const TEMPLATE_CODE = 'video-note';
const GALLERY = [
  'gallery-01-69games.jpg',
  'gallery-02-thumb-zone.jpg',
  'gallery-03-150ms.jpg',
  'gallery-04-thumbnail.jpg'
];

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

async function ensureItem(actorId) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  const Item = getModel('VaultItem');
  const blocks = [
    { blockCode: 'content-head', other: {} },
    { blockCode: 'media-block', other: {} },
    { blockCode: 'gallery-block', other: {} },
    { blockCode: 'file-block', other: {} },
    { blockCode: 'prompt-block', other: { items: PROMPTS } },
    { blockCode: 'markdown-block', other: { documents: DOCS, toc: true } },
    { blockCode: 'links-block', other: { links: LINKS } }
  ];
  const input = {
    summary: SUMMARY,
    tags: TAGS,
    collectionId: COLLECTION_ID,
    visibility: 'admin_only',
    blocks
  };
  const existing = await Item.findOne({ where: { title: TITLE, deletedAt: null }, raw: true });
  if (existing) {
    const result = await itemService.updateItem({ ...ctx, publicId: existing.publicId, input });
    logStdout(`♻️  条目已更新：${existing.publicId}`);
    return result.item;
  }
  const result = await itemService.createItem({ ...ctx, input: { ...input, templateCode: TEMPLATE_CODE, title: TITLE } });
  logStdout(`✅ 条目已创建：${result.item.publicId}`);
  return result.item;
}

async function ensureCover(actorId, publicId) {
  const row = await itemDao.findByPublicId(publicId);
  const buffer = fs.readFileSync(path.join(ASSET_DIR, 'cover.jpg'));
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'cover');
  if (existing.some(f => f.sha256 === sha)) return;
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({ viewerId: actorId, roles: ['superadmin'], permissions: {}, publicId, role: 'cover', index: 0 });
    remaining -= 1;
  }
  await fileService.upload({ item: row, role: 'cover', buffer, filename: 'cover-game-dev-69.jpg', clientMime: 'image/jpeg', coverType: 'image' });
  logStdout('✅ cover 已上传');
}

async function ensureGallery(actorId, publicId) {
  const row = await itemDao.findByPublicId(publicId);
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'gallery-image');
  const incoming = GALLERY.map(file => {
    const buffer = fs.readFileSync(path.join(ASSET_DIR, file));
    return { file, buffer, sha: crypto.createHash('sha256').update(buffer).digest('hex') };
  });
  const same = existing.length === incoming.length && incoming.every((x, i) => existing[i] && existing[i].sha256 === x.sha);
  if (same) return;
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({ viewerId: actorId, roles: ['superadmin'], permissions: {}, publicId, role: 'gallery-image', index: 0 });
    remaining -= 1;
  }
  for (const x of incoming) {
    await fileService.upload({ item: row, role: 'gallery-image', buffer: x.buffer, filename: `game-dev-69-${x.file}`, clientMime: 'image/jpeg' });
  }
  logStdout('✅ gallery-image 已上传');
}

async function ensureMediaHtml(actorId, publicId) {
  const row = await itemDao.findByPublicId(publicId);
  const content = build69TipsPage();
  const buffer = Buffer.from(content, 'utf8');
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'media-html');
  if (existing.length === 1 && existing[0].sha256 === sha) return;
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({ viewerId: actorId, roles: ['superadmin'], permissions: {}, publicId, role: 'media-html', index: 0 });
    remaining -= 1;
  }
  await fileService.upload({ item: row, role: 'media-html', buffer, filename: '拆解69个爆款小游戏-详细笔记.html', clientMime: 'text/html' });
  logStdout(`✅ media-html 已上传（${buffer.length}B）`);
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  const item = await ensureItem(actorId);
  await ensureCover(actorId, item.publicId);
  await ensureGallery(actorId, item.publicId);
  await ensureMediaHtml(actorId, item.publicId);
  logStdout(`\n🎉 69 个小游戏条目完成：${item.publicId}`);
  process.exit(0);
}

main().catch(err => { console.error('❌ 69 个小游戏种子失败：', err); process.exit(1); });

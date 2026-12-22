/**
 * 游戏开发视频 / 图文详细汇总写入脚本（幂等）
 *
 * 做的事：
 *   1. 把「游戏开发」集合里 6 条已有条目补充为逐帧核对后的详细笔记 + 提示词 + 链接；
 *   2. 新建（或更新）一条汇总条目「AI 游戏开发全景：7 条视频详细汇总」；
 *   3. 上传汇总条目的封面与 4 张关键帧图集；
 *   4. 更新「游戏开发」集合简介与 7 条来源链接清单。
 *
 * 用法：node --env-file=.env scripts/vault/seed-game-dev-summary.mjs
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAllModels } from '../../src/framework/persistence/db/models.js';
import { getModel } from '../../src/framework/persistence/db/index.js';
import { logStdout } from '../../src/framework/support/log/index.js';
import collectionService from '../../src/app/vault/services/collection.service.js';
import itemService from '../../src/app/vault/services/item.service.js';
import fileService from '../../src/app/vault/services/file.service.js';
import itemDao from '../../src/app/vault/dao/item.dao.js';
import fileDao from '../../src/app/vault/dao/file.dao.js';
import {
  ENTRY_UPDATES,
  SUMMARY_TITLE,
  SUMMARY_META,
  SUMMARY_DOCS,
  SUMMARY_PROMPTS,
  SUMMARY_LINKS,
  COLLECTION_DOC
} from './game-dev-summary-data.mjs';
import { buildSkillsMarkdown, buildTutorialsMarkdown } from './game-dev-catalog.mjs';
import { buildGameDevPage, GAME_DEV_HTML_PUBLIC_IDS } from './game-dev-pages.mjs';

const ASSET_DIR = fileURLToPath(new URL('./assets/game-dev-summary/', import.meta.url));
const COLLECTION_ID = 28;
const TEMPLATE_CODE = 'video-note';
const GALLERY_FILES = [
  { file: 'gallery-01-formula.jpg', name: '三层上瘾公式 · 建议程序员截图收藏' },
  { file: 'gallery-02-skills.jpg', name: 'awesome-gamedev-agent-skills · 六类常见难题' },
  { file: 'gallery-03-pixelfx.jpg', name: 'pixelfx · 代码化像素特效' },
  { file: 'gallery-04-gamref.jpg', name: 'GamRef Skills · 1000+ 商业游戏 UI 骨架' }
];

async function resolveActor() {
  const Role = getModel('Role');
  const UserRole = getModel('UserRole');
  const role = await Role.findOne({ where: { code: 'superadmin', app_id: 'GLOBAL' }, raw: true });
  if (role) {
    const hit = await UserRole.findOne({
      where: { role_id: role.id, delete_version: 0 },
      order: [['user_id', 'ASC']],
      raw: true
    });
    if (hit?.user_id) return Number(hit.user_id);
  }
  const User = getModel('User');
  const user = await User.findOne({ order: [['id', 'ASC']], raw: true, attributes: ['id'] });
  if (!user) throw new Error('没有可用用户，无法确定创建者');
  return Number(user.id);
}

async function enrichExisting(actorId) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  for (const [publicId, patch] of Object.entries(ENTRY_UPDATES)) {
    const full = await itemService.getByPublicId({ viewerId: actorId, roles: ['superadmin'], permissions: {}, publicId });
    const item = full.item;
    const blocks = (item.blocks || []).map(b => {
      if (b.code === 'markdown-block') {
        return { blockCode: b.code, other: { ...b.other, documents: patch.docs, toc: true } };
      }
      if (b.code === 'prompt-block') {
        return { blockCode: b.code, other: { ...b.other, items: patch.prompts } };
      }
      if (b.code === 'links-block') {
        return { blockCode: b.code, other: { ...b.other, links: patch.links } };
      }
      // gallery-block v3 为纯图片积木（无字段），旧的 title/items 已废弃，必须清掉否则校验拒绝
      if (b.code === 'gallery-block') {
        return { blockCode: b.code, other: {} };
      }
      return { blockCode: b.code, other: b.other || {} };
    });
    await itemService.updateItem({ ...ctx, publicId, input: { summary: patch.summary, blocks } });
    logStdout(`♻️  已补充详细内容：${publicId} ${item.title}`);
  }
}

function buildSummaryBlocks() {
  const docs = [
    SUMMARY_DOCS[0],
    { title: 'Skills 总览：把 3 份清单放在一起', content: buildSkillsMarkdown() },
    { title: '教程分组：按阶段把 7 条视频串起来', content: buildTutorialsMarkdown() },
    SUMMARY_DOCS[1]
  ];
  return [
    { blockCode: 'content-head', other: {} },
    { blockCode: 'media-block', other: {} },
    { blockCode: 'gallery-block', other: {} },
    { blockCode: 'file-block', other: {} },
    { blockCode: 'prompt-block', other: { items: SUMMARY_PROMPTS } },
    { blockCode: 'markdown-block', other: { documents: docs, toc: true } },
    { blockCode: 'links-block', other: { links: SUMMARY_LINKS } }
  ];
}

async function ensureSummaryItem(actorId) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  const Item = getModel('VaultItem');
  const existing =
    (await Item.findOne({ where: { publicId: '5yDZPMQXJzuA', deletedAt: null }, raw: true })) ||
    (await Item.findOne({ where: { title: SUMMARY_TITLE, deletedAt: null }, raw: true }));
  const blocks = buildSummaryBlocks();
  const input = {
    summary: SUMMARY_META.summary,
    tags: SUMMARY_META.tags,
    collectionId: COLLECTION_ID,
    visibility: 'admin_only',
    blocks
  };
  if (existing) {
    const result = await itemService.updateItem({ ...ctx, publicId: existing.publicId, input: { ...input, title: SUMMARY_TITLE } });
    logStdout(`♻️  汇总条目已更新：${existing.publicId} ${SUMMARY_TITLE}`);
    return result.item;
  }
  const result = await itemService.createItem({
    ...ctx,
    input: { ...input, templateCode: TEMPLATE_CODE, title: SUMMARY_TITLE }
  });
  logStdout(`✅ 汇总条目已创建：${result.item.publicId} ${SUMMARY_TITLE}`);
  return result.item;
}

async function ensureCover(actorId, publicId) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const buffer = fs.readFileSync(path.join(ASSET_DIR, 'cover.jpg'));
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'cover');
  if (existing.some(f => f.sha256 === sha)) {
    logStdout('♻️  cover 已是最新');
    return;
  }
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({
      viewerId: actorId,
      roles: ['superadmin'],
      permissions: {},
      publicId,
      role: 'cover',
      index: 0
    });
    remaining -= 1;
  }
  const view = await fileService.upload({
    item: row,
    role: 'cover',
    buffer,
    filename: 'cover-game-dev-summary.jpg',
    clientMime: 'image/jpeg',
    coverType: 'image'
  });
  logStdout(`✅ cover 已上传：index=${view.index} name=${view.name}`);
}

async function ensureGallery(actorId, publicId) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'gallery-image');
  const incoming = GALLERY_FILES.map(item => {
    const buffer = fs.readFileSync(path.join(ASSET_DIR, item.file));
    return { ...item, buffer, sha: crypto.createHash('sha256').update(buffer).digest('hex') };
  });
  const same =
    existing.length === incoming.length && incoming.every((item, i) => existing[i] && existing[i].sha256 === item.sha);
  if (same) {
    logStdout('♻️  gallery-image 图集已是最新');
    return;
  }
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({
      viewerId: actorId,
      roles: ['superadmin'],
      permissions: {},
      publicId,
      role: 'gallery-image',
      index: 0
    });
    remaining -= 1;
  }
  for (const item of incoming) {
    const view = await fileService.upload({
      item: row,
      role: 'gallery-image',
      buffer: item.buffer,
      filename: `game-dev-${item.file}`,
      clientMime: 'image/jpeg'
    });
    logStdout(`✅ 图集已上传：${item.name} → ${view.name}（index=${view.index}）`);
  }
}

const MEDIA_HTML_NAMES = {
  mWBuUu8E1Ntn: 'AI做游戏-77+Skill-详细笔记.html',
  L2_6rEmI3EUF: '爆款小游戏三层上瘾机关-详细笔记.html',
  U98N34D0Avg0: 'pixelfx像素特效-详细笔记.html',
  SCrqgvKVWM74: '独立游戏10个Skill-详细笔记.html',
  'GffJ1wnI-lMD': 'GamRefMCP游戏UI-详细笔记.html',
  Z0XipXLiSmZA: 'AI游戏开发4个插件-详细笔记.html',
  '5yDZPMQXJzuA': 'AI游戏开发全景-汇总.html'
};

async function ensureMediaHtml(actorId, publicId) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const content = buildGameDevPage(publicId);
  const buffer = Buffer.from(content, 'utf8');
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'media-html');
  if (existing.length === 1 && existing[0].sha256 === sha) {
    logStdout(`♻️  media-html 已是最新：${publicId}`);
    return;
  }
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({
      viewerId: actorId,
      roles: ['superadmin'],
      permissions: {},
      publicId,
      role: 'media-html',
      index: 0
    });
    remaining -= 1;
  }
  const view = await fileService.upload({
    item: row,
    role: 'media-html',
    buffer,
    filename: MEDIA_HTML_NAMES[publicId] || `${publicId}-详细笔记.html`,
    clientMime: 'text/html'
  });
  logStdout(`✅ media-html 已更新：${publicId} ${view.name}（${buffer.length}B）`);
}

async function updateCollection(actorId) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  await collectionService.update({
    ...ctx,
    id: COLLECTION_ID,
    input: {
      description: '游戏开发总导航 + 7 条视频/图文：AI 游戏 Skill 清单、三层上瘾机制、pixelfx 像素特效、GamRef MCP 与 AI 开发插件；Skills 已补 GitHub 地址',
      docMd: COLLECTION_DOC
    }
  });
  logStdout(`♻️  集合已更新：游戏开发（id=${COLLECTION_ID}）`);
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  logStdout(`👤 使用创建者 user.id=${actorId}`);
  await enrichExisting(actorId);
  await updateCollection(actorId);
  const item = await ensureSummaryItem(actorId);
  await ensureCover(actorId, item.publicId);
  await ensureGallery(actorId, item.publicId);
  for (const publicId of GAME_DEV_HTML_PUBLIC_IDS) {
    await ensureMediaHtml(actorId, publicId);
  }
  logStdout(`\n🎉 游戏开发 8 条视频详细汇总完成：${item.publicId}`);
  process.exit(0);
}

main().catch(err => {
  console.error('❌ 游戏开发汇总脚本失败：', err);
  process.exit(1);
});

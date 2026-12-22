/**
 * 底部导航自定义扩展：弹性标签（Elastic Tab）种子（幂等）
 * 用法：node --env-file=.env scripts/vault/seed-elastic-tab.mjs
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
import { buildScreenshotCover } from './cover-builder.mjs';
import { ELASTIC_TAB } from './elastic-tab-data.mjs';
import { buildElasticTabDemo } from './elastic-tab-demo.mjs';

const ASSET_DIR = fileURLToPath(new URL('./assets/nav-effects/', import.meta.url));
const COLLECTION_ID = 25;
const TEMPLATE_CODE = 'nav-effect';
const TEMPLATE_BLOCKS = ['content-head', 'media-block', 'gallery-block', 'file-block', 'motion-block', 'compare-block', 'prompt-block', 'checklist-block', 'links-block'];
const COVER_HTML = buildScreenshotCover({
  imagePath: new URL('./assets/nav-effects/elastic-tab-demo.jpg', import.meta.url),
  imagePosition: 'center',
  kicker: 'BOTTOM NAVIGATION · CUSTOM 07 / 07',
  titleHtml: '弹性标签<br><em>Elastic Tab</em>',
  subtitle: ELASTIC_TAB.summary.slice(0, 82),
  tags: [
    { label: '动效', value: ELASTIC_TAB.motion.duration },
    { label: '触发', value: '点击 / 拖动' },
    { label: '模式', value: '07 / 07' }
  ],
  accent: ELASTIC_TAB.accent,
  shade: 'rgba(7,10,18,.95)',
  footerLeft: 'CUSTOM EXTENSION · ELASTIC TAB',
  footerRight: '自研扩展 · 2026-12-22'
});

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

function buildBlockMap(e) {
  return {
    'content-head': {},
    'media-block': {},
    'gallery-block': {},
    'file-block': {},
    'motion-block': e.motion,
    'compare-block': {
      columns: [
        { title: '常见写法', note: '效果平平' },
        { title: '正确写法', note: '自研扩展要点' }
      ],
      rows: e.compareRows,
      summary: `一句话：别只说「${e.wrongQuote}」，把「${e.slug}」的弹簧参数、拉伸回弹、拖动预览与无障碍降级写清楚。`
    },
    'prompt-block': {
      items: [
        { title: '参考提示词（复制即用）', prompt: e.prompt, hint: '复制给 Cursor / Codex / Claude 即可用' },
        { title: '增强版提示词（含无障碍与降级）', prompt: e.enhancedPrompt, hint: '补上 aria、键盘、连点处理与 prefers-reduced-motion' }
      ]
    },
    'checklist-block': e.checklist,
    'links-block': { links: e.links }
  };
}

async function ensureItem(actorId) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  const Item = getModel('VaultItem');
  const blockMap = buildBlockMap(ELASTIC_TAB);
  const blocks = TEMPLATE_BLOCKS.map(blockCode => ({ blockCode, other: blockMap[blockCode] || {} }));
  const input = {
    summary: ELASTIC_TAB.summary,
    tags: ['底部导航', '导航动效', 'Elastic Tab', 'UI 设计', '动效设计', '自研扩展'],
    collectionId: COLLECTION_ID,
    visibility: 'admin_only',
    blocks
  };
  const existing = await Item.findOne({ where: { title: ELASTIC_TAB.title, deletedAt: null }, raw: true });
  if (existing) {
    const result = await itemService.updateItem({ ...ctx, publicId: existing.publicId, input });
    logStdout(`♻️  条目已更新：${existing.publicId}`);
    return result.item;
  }
  const result = await itemService.createItem({ ...ctx, input: { ...input, templateCode: TEMPLATE_CODE, title: ELASTIC_TAB.title } });
  logStdout(`✅ 条目已创建：${result.item.publicId}`);
  return result.item;
}

async function ensureFile(actorId, publicId, { role, content, filename, coverType, mime = 'text/html' }) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const buffer = Buffer.from(content, 'utf8');
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === role);
  if (existing.some(f => f.sha256 === sha)) {
    logStdout(`♻️  ${role} 已是最新`);
    return;
  }
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({ viewerId: actorId, roles: ['superadmin'], permissions: {}, publicId, role, index: 0 });
    remaining -= 1;
  }
  const view = await fileService.upload({ item: row, role, buffer, filename, clientMime: mime, coverType });
  logStdout(`✅ ${role} 已上传：${view.name}`);
}

async function ensureGallery(actorId, publicId) {
  const row = await itemDao.findByPublicId(publicId);
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'gallery-image');
  const incoming = ELASTIC_TAB.screenshots.map(shot => {
    const buffer = fs.readFileSync(path.join(ASSET_DIR, shot.file));
    return { shot, buffer, sha: crypto.createHash('sha256').update(buffer).digest('hex') };
  });
  const same = existing.length === incoming.length && incoming.every((x, i) => existing[i] && existing[i].sha256 === x.sha);
  if (same) return;
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({ viewerId: actorId, roles: ['superadmin'], permissions: {}, publicId, role: 'gallery-image', index: 0 });
    remaining -= 1;
  }
  for (const x of incoming) {
    await fileService.upload({ item: row, role: 'gallery-image', buffer: x.buffer, filename: x.shot.uploadName, clientMime: 'image/jpeg' });
  }
  logStdout('✅ gallery-image 已上传');
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  const item = await ensureItem(actorId);
  await ensureGallery(actorId, item.publicId);
  await ensureFile(actorId, item.publicId, {
    role: 'media-html',
    content: buildElasticTabDemo(),
    filename: '弹性标签-交互演示.html'
  });
  await ensureFile(actorId, item.publicId, {
    role: 'cover',
    content: COVER_HTML,
    filename: 'cover-nav-elastic-tab.html',
    coverType: 'html'
  });
  logStdout(`\n🎉 弹性标签条目完成：${item.publicId}`);
  process.exit(0);
}

main().catch(err => { console.error('❌ 弹性标签种子失败：', err); process.exit(1); });

/**
 * 底部导航动效导航条目种子（幂等）
 *
 * 在「底部导航动效」集合（id=25）新增/更新一条导航条目：
 *   - 导航（6 种模式卡片 + 直达 6 个条目）
 *   - 选型指南 / 参数对比 / 全部提示词 / 来源与重写说明
 * 同时更新集合 docMd 的导航链接。
 *
 * 用法：node --env-file=.env scripts/vault/seed-nav-overview.mjs
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import { loadAllModels } from '../../src/framework/persistence/db/models.js';
import { getModel } from '../../src/framework/persistence/db/index.js';
import { logStdout } from '../../src/framework/support/log/index.js';
import collectionService from '../../src/app/vault/services/collection.service.js';
import itemService from '../../src/app/vault/services/item.service.js';
import fileService from '../../src/app/vault/services/file.service.js';
import itemDao from '../../src/app/vault/dao/item.dao.js';
import fileDao from '../../src/app/vault/dao/file.dao.js';
import { buildScreenshotCover } from './cover-builder.mjs';
import {
  NAV_OVERVIEW_TITLE,
  NAV_COLLECTION_DOC,
  NAV_MARKDOWN_DOCS,
  NAV_PROMPTS,
  NAV_LINKS
} from './nav-overview-data.mjs';
import { buildNavOverviewPage } from './nav-overview-page.mjs';

const COLLECTION_ID = 25;
const TEMPLATE_CODE = 'video-note';
const COVER_HTML = buildScreenshotCover({
  imagePath: new URL('./assets/nav-effects/ball-drop-demo.jpg', import.meta.url),
  imagePosition: 'center',
  kicker: 'BOTTOM NAVIGATION · GUIDE 00 / 06',
  titleHtml: '底部导航动效<br><em>导航与选型</em>',
  subtitle: '6 种底部导航模式：弹球落槽 / 伸缩展签 / 双线合框 / 机械翻牌 / 滑动放大 / 再点回顶',
  tags: [
    { label: '模式', value: '6 种' },
    { label: '导航', value: '选型 + 参数 + 提示词' },
    { label: '系列', value: '00 / 06' }
  ],
  accent: '#ff9f43',
  shade: 'rgba(7,10,18,.95)',
  footerLeft: '6 BOTTOM NAV EFFECTS · GUIDE',
  footerRight: '@林逸AIGC · 2026-12-13'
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

function buildBlocks() {
  return [
    { blockCode: 'content-head', other: {} },
    { blockCode: 'media-block', other: {} },
    { blockCode: 'gallery-block', other: {} },
    { blockCode: 'file-block', other: {} },
    { blockCode: 'prompt-block', other: { items: NAV_PROMPTS } },
    { blockCode: 'markdown-block', other: { documents: NAV_MARKDOWN_DOCS, toc: true } },
    { blockCode: 'links-block', other: { links: NAV_LINKS } }
  ];
}

async function ensureItem(actorId) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  const Item = getModel('VaultItem');
  const input = {
    summary:
      '底部导航 6 种动效的总导航：弹球落槽 / 伸缩展签 / 双线合框 / 机械翻牌 / 滑动放大 / 再点回顶。含 6 个条目直达、选型指南、参数对比、全部提示词与重写修复说明。',
    tags: ['底部导航', '导航动效', 'Tab Bar', '导航', '动效设计'],
    collectionId: COLLECTION_ID,
    visibility: 'admin_only',
    blocks: buildBlocks()
  };
  const existing =
    (await Item.findOne({ where: { publicId: 'OnRfLYTo6q5y', deletedAt: null }, raw: true })) ||
    (await Item.findOne({ where: { title: NAV_OVERVIEW_TITLE, deletedAt: null }, raw: true }));
  if (existing) {
    const result = await itemService.updateItem({ ...ctx, publicId: existing.publicId, input: { ...input, title: NAV_OVERVIEW_TITLE } });
    logStdout(`♻️  导航条目已更新：${existing.publicId}`);
    return result.item;
  }
  const result = await itemService.createItem({
    ...ctx,
    input: { ...input, templateCode: TEMPLATE_CODE, title: NAV_OVERVIEW_TITLE }
  });
  logStdout(`✅ 导航条目已创建：${result.item.publicId}`);
  return result.item;
}

async function ensureHtmlFile(actorId, publicId, { role, content, filename, coverType }) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const buffer = Buffer.from(content, 'utf8');
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === role);
  if (existing.length === 1 && existing[0].sha256 === sha) {
    logStdout(`♻️  ${role} 已是最新`);
    return;
  }
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({
      viewerId: actorId,
      roles: ['superadmin'],
      permissions: {},
      publicId,
      role,
      index: 0
    });
    remaining -= 1;
  }
  const view = await fileService.upload({
    item: row,
    role,
    buffer,
    filename,
    clientMime: 'text/html',
    coverType
  });
  logStdout(`✅ ${role} 已上传：${view.name}`);
}

async function updateCollection(actorId, publicId) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  await collectionService.update({
    ...ctx,
    id: COLLECTION_ID,
    input: {
      description: '底部导航（Tab Bar）有手感动效：6 种模式 + 总导航，独立演示与提示词',
      docMd: NAV_COLLECTION_DOC.replace('__NAV_OVERVIEW_ID__', publicId)
    }
  });
  logStdout(`♻️  集合已更新：底部导航动效（id=${COLLECTION_ID}）`);
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  logStdout(`👤 使用创建者 user.id=${actorId}`);
  const item = await ensureItem(actorId);
  await ensureHtmlFile(actorId, item.publicId, {
    role: 'media-html',
    content: buildNavOverviewPage(),
    filename: '底部导航动效导航-6种模式.html'
  });
  await ensureHtmlFile(actorId, item.publicId, {
    role: 'cover',
    content: COVER_HTML,
    filename: 'cover-nav-overview.html',
    coverType: 'html'
  });
  await updateCollection(actorId, item.publicId);
  logStdout(`\n🎉 底部导航导航条目完成：${item.publicId}`);
  process.exit(0);
}

main().catch(err => {
  console.error('❌ 底部导航导航脚本失败：', err);
  process.exit(1);
});

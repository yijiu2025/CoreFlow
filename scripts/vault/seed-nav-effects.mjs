/**
 * 一次性内容种子：6 种底部导航动效（拆成 6 个独立条目，放进同一个集合）
 *
 * 来源视频：抖音 @林逸AIGC《6种底部导航动效，附AI提示词》（2026-12-13）
 *   https://www.douyin.com/jingxuan?modal_id=7718749525297281531
 *
 * 结构决策：拆开放在同一个目录（集合）里 —— 6 种动效各自独立成条目，统一放
 * 集合「前端开发 / 组件 / 底部导航动效」，各自有独立封面、交互演示、参数、常见写法对比与提示词。
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `nav-effect`「底部导航动效」（8 个积木）；
 *   2. 集合「底部导航动效」；
 *   3. 6 个条目（弹球落槽 / 伸缩展签 / 双线合框 / 机械翻牌 / 滑动放大 / 再点回顶）；
 *   4. 每个条目 2 张关键帧截图（演示 + 提示词）+ 自包含 HTML 交互演示 + 截图满版封面。
 *
 * 用法：node --env-file=.env scripts/vault/seed-nav-effects.mjs
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import { loadAllModels } from '../../src/framework/persistence/db/models.js';
import { getModel } from '../../src/framework/persistence/db/index.js';
import { logStdout } from '../../src/framework/support/log/index.js';
import templateService from '../../src/app/vault/services/template.service.js';
import collectionService from '../../src/app/vault/services/collection.service.js';
import itemService from '../../src/app/vault/services/item.service.js';
import fileService from '../../src/app/vault/services/file.service.js';
import itemDao from '../../src/app/vault/dao/item.dao.js';
import fileDao from '../../src/app/vault/dao/file.dao.js';
import { EFFECTS, EFFECT_KEYS } from './nav-effects-data.mjs';
import { getShots, buildCover, buildNavDemo } from './nav-demo.mjs';

const TEMPLATE_CODE = 'nav-effect';
const TEMPLATE_BLOCKS = [
  'content-head',
  'media-block',
  'gallery-block',
  'file-block',
  'motion-block',
  'compare-block',
  'prompt-block',
  'checklist-block',
  'links-block'
];

const TEMPLATE_AI_PROMPT = `用于生成「底部导航动效 / 导航微交互」类条目。要求：
1) 一个条目只讲一种底部导航动效：先写清 4 项导航的结构、点击/拖动的触发方式、动效分段与结束状态；
2) motion-block 写时长、延迟、缓动、触发、变化属性、reducedMotion 与注意点；
3) compare-block 对比常见写法与正确写法（动效关键 / 手感 / 边界情况）；
4) prompt-block 同时给视频原版提示词与补上无障碍、连点处理、reduced-motion 的增强版提示词；
5) checklist-block 写验收项，links-block 标来源与参考文档。`;

const COLLECTION_DOC = `# 底部导航动效

收集底部导航（Tab Bar）的有手感动效：弹球落槽、伸缩展签、双线合框、机械翻牌、滑动放大、再点回顶。一种动效一个条目（独立封面、独立交互演示、独立提示词），统一放在本目录下。

## 当前条目

- **弹球落槽（Ball Drop）**：圆球带图标沿抛物线跃向目标，落地凹槽下沉、压扁回弹。
- **伸缩展签（Expanding Tab）**：选中项展开彩色底 + 文字，旧项收窄多少新项展开多少。
- **双线合框（Split Frame）**：旧方框断开，上下两条线滑向目标，等齐后合拢成新框。
- **机械翻牌（Flip Tab）**：上下对半翻牌，绕水平中缝翻转，最薄时换面。
- **滑动放大（Swipe Zoom）**：长按左右拖动预览，最近项放大，松手才切页，拖出取消。
- **再点回顶（Back to Top）**：滚动超过一屏当前项变向上箭头，再点回顶，进度环随实际回滚画满。

## 为什么拆开放同一个目录

- 6 种动效的交互方式、边界情况与参数都不同，拆成独立条目后可按名字搜索、单独复用；
- 同一主题集中在一个集合里，方便对比选型；
- 与「按钮动效」「弹窗与浮层」集合的结构保持一致。

## 怎么用

1. 找到对应条目，看「常见写法 vs 正确写法」；
2. 复制视频原版提示词给 Cursor / Codex / Claude；
3. 用交互演示对照抛物线 / 宽度转移 / 双线合拢 / 翻面 / 拖动取消 / 回顶进度；
4. 上线前按验收清单检查无障碍与 reduced-motion。`;

/* ── 落库 ─────────────────────────────────────────────────────────────── */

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

async function ensureTemplate(actorId) {
  const ctx = { actorId, roles: ['superadmin'], permissions: {} };
  const existing = await templateService.getTemplate(TEMPLATE_CODE).catch(() => null);
  const blocks = TEMPLATE_BLOCKS.map((blockCode, index) => ({
    blockCode,
    sortOrder: (index + 1) * 10,
    enabled: true,
    config: {}
  }));
  const input = {
    code: TEMPLATE_CODE,
    category: '交互动效',
    name: '底部导航动效',
    description:
      '底部导航微交互模板：动效参数（时长 / 缓动 / 触发 / 变化属性 / 降级）、常见写法对比、视频原版与增强提示词、验收清单与参考链接。',
    tags: ['底部导航', '导航动效', 'Tab Bar', '交互设计', '动效设计'],
    version: '1.0',
    visibility: 'public',
    aiPrompt: TEMPLATE_AI_PROMPT,
    enabled: true,
    sortOrder: 57,
    blocks
  };
  if (existing) {
    const updated = await templateService.updateTemplate({ ...ctx, code: TEMPLATE_CODE, input });
    logStdout(`♻️  模板已更新：${TEMPLATE_CODE}（${updated.blocks.length} 块积木）`);
    return updated;
  }
  const created = await templateService.createTemplate({ ...ctx, input });
  logStdout(`✅ 模板已创建：${TEMPLATE_CODE}（${created.blocks.length} 块积木）`);
  return created;
}

async function ensureCollection(actorId) {
  const Collection = getModel('VaultCollection');
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  let parent = await Collection.findOne({ where: { name: '组件' }, raw: true });
  if (!parent) {
    let front = await Collection.findOne({ where: { parentId: null, name: '前端开发' }, raw: true });
    if (!front) {
      const created = await collectionService.create({
        ...ctx,
        input: { name: '前端开发', description: '前端开发相关合集', sortOrder: 20 }
      });
      front = { id: created.id };
    }
    const created = await collectionService.create({
      ...ctx,
      input: { name: '组件', parentId: Number(front.id), description: 'UI 组件与交互模式', sortOrder: 0 }
    });
    parent = { id: created.id };
    logStdout(`✅ 已创建父集合：组件（id=${created.id}）`);
  }
  let child = await Collection.findOne({ where: { parentId: Number(parent.id), name: '底部导航动效' }, raw: true });
  if (!child) {
    const created = await collectionService.create({
      ...ctx,
      input: {
        name: '底部导航动效',
        parentId: Number(parent.id),
        description: '底部导航（Tab Bar）有手感动效：一种动效一个条目，独立演示与提示词',
        docMd: COLLECTION_DOC,
        sortOrder: 4
      }
    });
    child = { id: created.id };
    logStdout(`✅ 已创建子集合：底部导航动效（id=${created.id}）`);
  } else {
    await collectionService.update({
      ...ctx,
      id: child.id,
      input: {
        description: '底部导航（Tab Bar）有手感动效：一种动效一个条目，独立演示与提示词',
        docMd: COLLECTION_DOC
      }
    });
    logStdout(`♻️  子集合已更新：底部导航动效（id=${child.id}）`);
  }
  return { parentId: Number(parent.id), collectionId: Number(child.id) };
}

function buildBlockMap(e) {
  return {
    'content-head': {},
    'media-block': {},
    'file-block': {},
    'motion-block': e.motion,
    'compare-block': {
      columns: [
        { title: '常见写法', note: '效果平平' },
        { title: '正确写法', note: '按视频要点整理' }
      ],
      rows: e.compareRows,
      summary: `一句话：别只说「${e.wrongQuote}」，把「${e.slug}」的触发方式、分段节奏、边界情况与降级写清楚。`
    },
    'prompt-block': {
      items: [
        {
          title: '视频原版提示词（复制即用）',
          prompt: e.prompt,
          hint: '按视频画面原文录入，可直接复制给 Cursor / Codex / Claude'
        },
        {
          title: '增强版提示词（含无障碍与降级）',
          prompt: e.enhancedPrompt,
          hint: '补上 aria、连点处理、键盘与 prefers-reduced-motion'
        }
      ]
    },
    'checklist-block': e.checklist,
    'links-block': { links: e.links }
  };
}

async function ensureItem(actorId, collectionId, e) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  const Item = getModel('VaultItem');
  const blockMap = buildBlockMap(e);
  const blocks = TEMPLATE_BLOCKS.map(blockCode => ({ blockCode, other: blockMap[blockCode] || {} }));
  const input = {
    summary: e.summary,
    tags: ['底部导航', '导航动效', e.en, 'UI 设计', '动效设计'],
    collectionId,
    visibility: 'admin_only',
    blocks
  };
  const existing = await Item.findOne({ where: { title: e.title, deletedAt: null }, raw: true });
  if (existing) {
    const result = await itemService.updateItem({ ...ctx, publicId: existing.publicId, input });
    logStdout(`♻️  条目已更新：${existing.publicId} ${e.title}`);
    return result.item;
  }
  const result = await itemService.createItem({
    ...ctx,
    input: { ...input, templateCode: TEMPLATE_CODE, title: e.title }
  });
  logStdout(`✅ 条目已创建：${result.item.publicId} ${e.title}`);
  return result.item;
}

async function ensureFile(actorId, publicId, { role, content, filename, coverType }) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const buffer = Buffer.from(content, 'utf8');
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === role);
  if (existing.some(f => f.sha256 === sha)) {
    logStdout(`♻️  ${role} 已是最新（index 0）`);
    return;
  }
  if (role === 'cover' || role === 'media-html') {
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
  }
  const view = await fileService.upload({
    item: row,
    role,
    buffer,
    filename,
    clientMime: 'text/html',
    coverType
  });
  logStdout(`✅ ${role} 已上传：index=${view.index} mime=${view.mime} name=${view.name}`);
}

async function ensureImages(actorId, publicId, shots) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'gallery-image');
  const incoming = shots.map(shot => ({
    shot,
    buffer: shot.buffer,
    sha: crypto.createHash('sha256').update(shot.buffer).digest('hex')
  }));
  const same =
    existing.length === incoming.length && incoming.every((item, i) => existing[i] && existing[i].sha256 === item.sha);
  if (same) {
    logStdout('♻️  gallery-image 截图已是最新');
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
      filename: item.shot.uploadName,
      clientMime: 'image/jpeg'
    });
    logStdout(`✅ 截图已上传：${item.shot.name} → ${view.name}（index=${view.index}）`);
  }
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  logStdout(`👤 使用创建者 user.id=${actorId}`);
  await ensureTemplate(actorId);
  const { collectionId } = await ensureCollection(actorId);
  for (const key of EFFECT_KEYS) {
    const e = EFFECTS[key];
    const item = await ensureItem(actorId, collectionId, e);
    await ensureImages(actorId, item.publicId, getShots(key));
    await ensureFile(actorId, item.publicId, {
      role: 'media-html',
      content: buildNavDemo(key),
      filename: `${e.slug}-交互演示.html`
    });
    await ensureFile(actorId, item.publicId, {
      role: 'cover',
      content: buildCover(key),
      filename: `cover-nav-${key}.html`,
      coverType: 'html'
    });
    logStdout(`   → publicId=${item.publicId} reviewStatus=${item.reviewStatus || 'pending'}`);
  }
  logStdout('\n🎉 6 种底部导航动效条目处理完成');
  process.exit(0);
}

main().catch(err => {
  console.error('❌ 种子脚本失败：', err);
  process.exit(1);
});

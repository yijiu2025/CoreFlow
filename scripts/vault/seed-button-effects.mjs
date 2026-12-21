/**
 * 一次性内容种子：4 个有手感的按钮动效（拆成 4 个独立条目，放进同一个集合）
 *
 * 来源视频：抖音 @林逸AIGC《别再只说"做个好看的按钮"了，这4个提示词让按钮有手感》（2026-10-07）
 *   https://www.douyin.com/jingxuan?modal_id=7693886128084660051
 *
 * 结构决策：拆开放在同一个目录（集合）里 —— 4 个效果各自独立成条目，统一放
 * 集合「前端开发 / 组件 / 动效 / 按钮动效」，各自有独立封面、交互演示、参数、常见写法对比与完整提示词。
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `button-effect`「按钮微交互」（8 个积木）；
 *   2. 集合「按钮动效」；
 *   3. 4 个条目（点赞爆粒子 / 提交按钮三连变 / 果冻开关 / 长按确认），visibility=admin_only（进入审核）；
 *   4. 每个条目 2 张关键帧截图 + 自包含 HTML 交互演示 + 截图满版封面。
 *
 * 用法：node --env-file=.env scripts/vault/seed-button-effects.mjs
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
import { EFFECTS, getShots, buildCover, buildButtonDemo } from './button-effects-demo.mjs';

const TEMPLATE_CODE = 'button-effect';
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
const EFFECT_KEYS = ['like-burst', 'submit-morph', 'jelly-toggle', 'hold-to-confirm'];

const TEMPLATE_AI_PROMPT = `用于生成「按钮微交互 / 微动效」类条目。要求：
1) 一个条目只讲一个按钮效果：先用一句话写清「哪个按钮、什么触发、分几段、每段时长与缓动、成功/结束状态」；
2) motion-block 写参数（duration / delay / easing / trigger / transform / reducedMotion / note），compare-block 对比常见写法与正确写法；
3) prompt-block 同时给视频原版提示词与补上无障碍 / reduced-motion / 防重复点击的增强版提示词；
4) checklist-block 写验收项，links-block 标来源与参考文档；不要编造未在视频或规范中出现的参数。`;

const COLLECTION_DOC = `# 按钮动效

收集按钮与微交互的有手感动效。一个效果一个条目（独立封面、独立交互演示、独立提示词），统一放在本目录下，方便按名字搜索和复用。

## 当前条目

- **点赞爆粒子（Like Burst）**：爱心 0.8→1.2→1 回弹 + 灰变红 + 8 粒子飞散 + 点赞数滚动 +1。
- **提交按钮三连变（Submit Morph）**：宽按钮收缩成圆形加载 → 变绿画对勾 → 1s 后恢复。
- **果冻开关（Jelly Toggle）**：圆点滑动途中拉长成胶囊形，到达终点回弹恢复圆形，底色灰→绿。
- **长按确认（Hold to Confirm）**：按住 1.5s 进度环走满才删除，中途松手退回，完成后轻震变对勾。

## 为什么拆开放同一个目录

- 4 个效果是独立的按钮组件 / 交互资产，拆开后每个都有独立标题、封面、演示与提示词，搜索和复用更直接；
- 它们都来自同一套「按钮手感」主题，放在同一个集合里便于一起浏览与对比；
- 与已有「动画效果」集合中单个效果一个条目的结构保持一致。

## 怎么用

1. 找到对应效果条目，看「常见写法 vs 正确写法」；
2. 复制提示词给 Cursor / Codex / Claude；
3. 用交互演示对照时长、缓动、状态切换与 reduced-motion 降级；
4. 上线前过一遍验收清单。`;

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
    name: '按钮微交互',
    description:
      '按钮微交互 / 动效模板：动效参数（时长、缓动、触发、变化属性、降级）、常见写法对比、原版与增强版提示词、验收清单与来源链接。',
    tags: ['按钮动效', '微交互', '动效设计', 'UI 设计'],
    version: '1.0',
    visibility: 'public',
    aiPrompt: TEMPLATE_AI_PROMPT,
    enabled: true,
    sortOrder: 55,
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
  let parent = await Collection.findOne({ where: { name: '动效' }, raw: true });
  if (!parent) {
    const created = await collectionService.create({
      ...ctx,
      input: { name: '动效', description: '交互动效与动效设计合集', sortOrder: 3 }
    });
    parent = { id: created.id };
    logStdout(`✅ 已创建父集合：动效（id=${created.id}）`);
  }
  let child = await Collection.findOne({ where: { parentId: Number(parent.id), name: '按钮动效' }, raw: true });
  if (!child) {
    const created = await collectionService.create({
      ...ctx,
      input: {
        name: '按钮动效',
        parentId: Number(parent.id),
        description: '按钮与微交互的有手感动效：一个效果一个条目，独立演示与提示词',
        docMd: COLLECTION_DOC,
        sortOrder: 7
      }
    });
    child = { id: created.id };
    logStdout(`✅ 已创建子集合：按钮动效（id=${created.id}）`);
  } else {
    await collectionService.update({
      ...ctx,
      id: child.id,
      input: {
        description: '按钮与微交互的有手感动效：一个效果一个条目，独立演示与提示词',
        docMd: COLLECTION_DOC
      }
    });
    logStdout(`♻️  子集合已更新：按钮动效（id=${child.id}）`);
  }
  return { parentId: Number(parent.id), collectionId: Number(child.id) };
}

function buildBlockMap(effect) {
  return {
    'content-head': {},
    'media-block': {},
    'file-block': {},
    'motion-block': effect.motion,
    'compare-block': {
      columns: [
        { title: '常见写法', note: '效果平平' },
        { title: '正确写法', note: '按提示词复制' }
      ],
      rows: effect.compareRows,
      summary: `一句话：别只说「${effect.wrongQuote}」，把「${effect.slug}」的名字、分段、时长、缓动和完成状态一起说清楚。`
    },
    'prompt-block': {
      items: [
        {
          title: '视频原版提示词（复制即用）',
          prompt: effect.prompt,
          hint: '复制给 Cursor / Codex / Claude 即可用'
        },
        {
          title: '增强版提示词（含无障碍与降级）',
          prompt: effect.enhancedPrompt,
          hint: '补上 aria、防重复点击与 prefers-reduced-motion'
        }
      ]
    },
    'checklist-block': effect.checklist,
    'links-block': { links: effect.links }
  };
}

async function ensureItem(actorId, collectionId, effect) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  const Item = getModel('VaultItem');
  const blockMap = buildBlockMap(effect);
  const blocks = TEMPLATE_BLOCKS.map(blockCode => ({ blockCode, other: blockMap[blockCode] || {} }));
  const input = {
    summary: effect.summary,
    tags: ['按钮动效', '微交互', effect.en, 'UI 设计', '动效设计'],
    collectionId,
    visibility: 'admin_only',
    blocks
  };
  const existing = await Item.findOne({ where: { title: effect.title, deletedAt: null }, raw: true });
  if (existing) {
    const result = await itemService.updateItem({ ...ctx, publicId: existing.publicId, input });
    logStdout(`♻️  条目已更新：${existing.publicId} ${effect.title}`);
    return result.item;
  }
  const result = await itemService.createItem({
    ...ctx,
    input: { ...input, templateCode: TEMPLATE_CODE, title: effect.title }
  });
  logStdout(`✅ 条目已创建：${result.item.publicId} ${effect.title}`);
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
    const effect = EFFECTS[key];
    const item = await ensureItem(actorId, collectionId, effect);
    await ensureImages(actorId, item.publicId, getShots(key));
    await ensureFile(actorId, item.publicId, {
      role: 'media-html',
      content: buildButtonDemo(key),
      filename: `${effect.slug}-交互演示.html`
    });
    await ensureFile(actorId, item.publicId, {
      role: 'cover',
      content: buildCover(key),
      filename: `cover-button-${key}.html`,
      coverType: 'html'
    });
    logStdout(`   → publicId=${item.publicId} reviewStatus=${item.reviewStatus || 'pending'}`);
  }
  logStdout('\n🎉 4 个按钮动效条目处理完成');
  process.exit(0);
}

main().catch(err => {
  console.error('❌ 种子脚本失败：', err);
  process.exit(1);
});

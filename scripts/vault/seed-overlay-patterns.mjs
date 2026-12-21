/**
 * 一次性内容种子：8 种弹窗 / 浮层交互（拆成 8 个独立条目，放进同一个集合）
 *
 * 来源视频：抖音 @阿甘探AI《VibeCoding一语成谶，让AI弹个窗》（2026-10-24）
 *   https://www.douyin.com/jingxuan?modal_id=7700200413844229427
 *
 * 结构决策：拆开放在同一个目录（集合）里 —— 8 种浮层模式各自独立成条目，统一放
 * 集合「前端开发 / 组件 / 弹窗与浮层」，各自有独立封面、交互演示、参数、常见写法对比与提示词。
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `overlay-pattern`「弹窗与浮层」（8 个积木）；
 *   2. 集合「弹窗与浮层」；
 *   3. 8 个条目（轻提示 / 悬停卡片 / 抽屉面板 / 气泡确认框 / 气泡提示 / 警告框 / 模态窗口 / 漫游式引导）；
 *   4. 每个条目 1 张视频关键帧截图 + 自包含 HTML 交互演示 + 截图满版封面。
 *
 * 用法：node --env-file=.env scripts/vault/seed-overlay-patterns.mjs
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
import { PATTERNS, PATTERN_KEYS } from './overlay-patterns-data.mjs';
import { getShots, buildCover, buildOverlayDemo } from './overlay-demo.mjs';

const TEMPLATE_CODE = 'overlay-pattern';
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

const TEMPLATE_AI_PROMPT = `用于生成「弹窗 / 浮层交互」类条目。要求：
1) 一个条目只讲一种浮层模式：先说清「它是什么、什么时候用、什么时候不该用、怎么关闭」；
2) motion-block 写触发方式、进入/退出时长、缓动、变化属性、reducedMotion 与注意点；
3) compare-block 对比常见写法与正确写法（适用场景 / 关闭方式 / AI 常见输出）；
4) prompt-block 给参考提示词与补上 aria、焦点管理、Esc/点击外部关闭与 reduced-motion 的增强版提示词；
5) checklist-block 写验收项，links-block 标来源与无障碍参考文档。`;

const COLLECTION_DOC = `# 弹窗与浮层

收集弹窗与浮层交互模式：轻提示、悬停卡片、抽屉面板、气泡确认框、气泡提示、警告框、模态窗口、漫游式引导。一种模式一个条目（独立封面、独立交互演示、独立提示词），统一放在本目录下。

## 当前条目

- **轻提示（Toast）**：顶部居中，2 秒自动消失，不打断操作。
- **悬停卡片（Hover Card）**：移入用户名下方浮出资料卡，移出延迟关闭。
- **抽屉面板（Drawer）**：从屏幕边缘滑出，保留原页面上下文。
- **气泡确认框（Popconfirm）**：紧贴按钮的二次确认，防误操作。
- **气泡提示（Tooltip）**：解释陌生图标或表单字段的一句话说明。
- **警告框（Alert Dialog）**：高风险 / 不可逆操作前的强制确认。
- **模态窗口（Modal）**：阻止当前页面交互，适合登录、注册、新建任务等短表单。
- **漫游式引导（Onboarding Tour）**：新用户分步高亮关键功能。

## 为什么拆开放同一个目录

- 8 种模式用途、关闭方式、焦点管理都不同，拆成独立条目后可按场景搜索、单独复用；
- 同一视频主题集中在一个集合里，方便对比「该用哪个弹层」；
- 与「按钮动效」集合的结构保持一致。

## 怎么用

1. 按场景选对模式：轻量反馈 → Toast；用户信息 → Hover Card；详情编辑 → Drawer；中等风险确认 → Popconfirm；高风险不可逆 → Alert Dialog；表单 → Modal；新手 → Tour；
2. 复制提示词给 AI，再用交互演示对照关闭方式、焦点与 reduced-motion；
3. 上线前按验收清单逐项检查。`;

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
    name: '弹窗与浮层',
    description:
      '弹窗 / 浮层交互模板：交互规格（触发 / 时长 / 缓动 / 降级）、常见写法对比、参考与增强提示词、验收清单与无障碍链接。',
    tags: ['弹窗', '浮层', '交互设计', 'Toast', 'Modal'],
    version: '1.0',
    visibility: 'public',
    aiPrompt: TEMPLATE_AI_PROMPT,
    enabled: true,
    sortOrder: 56,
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
  let child = await Collection.findOne({ where: { parentId: Number(parent.id), name: '弹窗与浮层' }, raw: true });
  if (!child) {
    const created = await collectionService.create({
      ...ctx,
      input: {
        name: '弹窗与浮层',
        parentId: Number(parent.id),
        description: '弹窗与浮层交互模式：一种模式一个条目，独立演示与提示词',
        docMd: COLLECTION_DOC,
        sortOrder: 2
      }
    });
    child = { id: created.id };
    logStdout(`✅ 已创建子集合：弹窗与浮层（id=${created.id}）`);
  } else {
    await collectionService.update({
      ...ctx,
      id: child.id,
      input: {
        description: '弹窗与浮层交互模式：一种模式一个条目，独立演示与提示词',
        docMd: COLLECTION_DOC
      }
    });
    logStdout(`♻️  子集合已更新：弹窗与浮层（id=${child.id}）`);
  }
  return { parentId: Number(parent.id), collectionId: Number(child.id) };
}

function buildBlockMap(p) {
  return {
    'content-head': {},
    'media-block': {},
    'file-block': {},
    'motion-block': p.motion,
    'compare-block': {
      columns: [
        { title: '常见写法', note: '效果平平' },
        { title: '正确写法', note: '按视频要点整理' }
      ],
      rows: p.compareRows,
      summary: `一句话：别只说「${p.wrongQuote}」，把「${p.slug}」的触发方式、位置、关闭方式与无障碍要求一起说清楚。`
    },
    'prompt-block': {
      items: [
        {
          title: '参考提示词（按视频要点整理）',
          prompt: p.prompt,
          hint: '复制给 Cursor / Codex / Claude 即可用'
        },
        {
          title: '增强版提示词（含无障碍与焦点管理）',
          prompt: p.enhancedPrompt,
          hint: '补上 aria、焦点陷阱、ESC / 点击外部关闭与 reduced-motion'
        }
      ]
    },
    'checklist-block': p.checklist,
    'links-block': { links: p.links }
  };
}

async function ensureItem(actorId, collectionId, p) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  const Item = getModel('VaultItem');
  const blockMap = buildBlockMap(p);
  const blocks = TEMPLATE_BLOCKS.map(blockCode => ({ blockCode, other: blockMap[blockCode] || {} }));
  const input = {
    summary: p.summary,
    tags: ['弹窗交互', '浮层', p.en, 'UI 设计', '交互设计'],
    collectionId,
    visibility: 'admin_only',
    blocks
  };
  const existing = await Item.findOne({ where: { title: p.title, deletedAt: null }, raw: true });
  if (existing) {
    const result = await itemService.updateItem({ ...ctx, publicId: existing.publicId, input });
    logStdout(`♻️  条目已更新：${existing.publicId} ${p.title}`);
    return result.item;
  }
  const result = await itemService.createItem({
    ...ctx,
    input: { ...input, templateCode: TEMPLATE_CODE, title: p.title }
  });
  logStdout(`✅ 条目已创建：${result.item.publicId} ${p.title}`);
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
  for (const key of PATTERN_KEYS) {
    const p = PATTERNS[key];
    const item = await ensureItem(actorId, collectionId, p);
    await ensureImages(actorId, item.publicId, getShots(key));
    await ensureFile(actorId, item.publicId, {
      role: 'media-html',
      content: buildOverlayDemo(key),
      filename: `${p.slug}-交互演示.html`
    });
    await ensureFile(actorId, item.publicId, {
      role: 'cover',
      content: buildCover(key),
      filename: `cover-overlay-${key}.html`,
      coverType: 'html'
    });
    logStdout(`   → publicId=${item.publicId} reviewStatus=${item.reviewStatus || 'pending'}`);
  }
  logStdout('\n🎉 8 种弹窗 / 浮层交互条目处理完成');
  process.exit(0);
}

main().catch(err => {
  console.error('❌ 种子脚本失败：', err);
  process.exit(1);
});

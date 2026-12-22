/**
 * 一次性内容种子：9 种通知 & 反馈 UI 组件（拆成 9 个独立条目，放进同一个集合）
 *
 * 来源视频：抖音 @Clip设计夹《Vibe Coding 专用术语：通知 & 反馈组件》（2026-12-01）
 *   https://www.douyin.com/jingxuan?modal_id=7714202506591805851
 *
 * 结构决策：沿用弹窗与浮层集合的做法 —— 9 种组件各自独立成条目，统一放
 * 集合「前端开发 / 组件 / 通知与反馈」，每个条目包含 2 张视频关键帧截图、
 * 自包含 HTML 交互演示、动效参数、写法对比、参考/增强提示词、验收清单与链接。
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `feedback-component`「通知反馈组件」（9 个积木）；
 *   2. 集合「通知与反馈」（挂在「前端开发 / 组件」下）；
 *   3. 9 个条目：Toast / Snackbar / Notice Bar / Modal Dialog / Bottom Sheet /
 *      Inline Error / Tooltip / Coach Mark / Badge；
 *   4. 每个条目 2 张截图 + 自包含 HTML 演示 + 截图满版封面；
 *   5. 清理此前快速整理批次的同视频条目（publicId: 5iqB30EKiyzF）。
 *
 * 用法：node --env-file=.env scripts/vault/seed-feedback-components.mjs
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
import { COMPONENTS, COMPONENT_KEYS, SOURCE_URL } from './feedback-components-data.mjs';
import { getShots, buildCover, buildFeedbackDemo } from './feedback-demo.mjs';

const TEMPLATE_CODE = 'feedback-component';
const LEGACY_PUBLIC_ID = '5iqB30EKiyzF';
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

const TEMPLATE_AI_PROMPT = `用于生成「通知 / 反馈 UI 组件」类条目。要求：
1) 一个条目只讲一种组件：先说清「它是什么、什么时候用、什么时候不该用、怎么关闭」；
2) motion-block 写触发方式、进入/停留/退出时长、缓动、变化属性、reducedMotion 与注意点；
3) compare-block 对比常见写法与正确写法（提示词 / AI 常见输出 / 适用场景 / 关闭方式）；
4) prompt-block 给参考提示词与补上 aria、焦点管理、Esc / 点击外部关闭与 reduced-motion 的增强版提示词；
5) checklist-block 写可勾选验收项，links-block 标来源视频与无障碍参考文档。`;

const COLLECTION_DOC = `# 通知与反馈

收集 9 种通知 & 反馈 UI 组件：Toast、Snackbar、Notice Bar、Modal Dialog、Bottom Sheet、Inline Error、Tooltip、Coach Mark、Badge。一种组件一个条目（独立封面、2 张关键帧截图、独立交互演示、独立提示词），统一放在本目录下。

## 当前条目

1. **吐司提示（Toast）**：屏幕底部浮出，2 秒自动消失，不打断操作。
2. **底部提示条（Snackbar）**：底部浮出并可带「撤销」操作，适合可恢复操作。
3. **通告栏（Notice Bar）**：导航栏下方 / 内容流顶部的常驻提示条，可查看详情或关闭。
4. **模态对话框（Modal Dialog）**：带遮罩、阻断当前页面，适合必须确认的决策。
5. **底部操作面板（Bottom Sheet）**：从屏幕底部滑出，顶部带拖动条，点外部关闭。
6. **行内错误提示（Inline Error）**：输入框红色描边 + 下方红字，不弹窗不加遮罩。
7. **文字提示（Tooltip）**：悬停 300ms 浮出小气泡，移开消失，移动端点击触发。
8. **新手引导（Coach Mark）**：半透明遮罩覆盖全页，挖空高亮目标并配气泡说明。
9. **徽标（Badge）**：图标右上角红色数字，超过 99 显示「99+」，为 0 隐藏。

## 怎么选

- 只告知结果、无需操作 → **Toast**
- 操作可撤销 → **Snackbar**
- 常驻通知 / 公告 → **Notice Bar**
- 需要用户确认或阻断 → **Modal Dialog**
- 移动端多选操作 → **Bottom Sheet**
- 表单校验 → **Inline Error**
- 解释图标 / 字段 → **Tooltip**
- 首次使用教学 → **Coach Mark**
- 未读计数 → **Badge**

## 来源

视频：${SOURCE_URL}（@Clip设计夹 · 2026-12-01 · 00:51）
`;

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
    name: '通知反馈组件',
    description:
      '通知 / 反馈 UI 组件模板：交互规格、常见写法对比、参考与增强提示词、验收清单与无障碍链接。',
    tags: ['通知反馈', '反馈组件', 'UI 设计', '交互设计', 'Toast', 'Modal'],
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
  let child = await Collection.findOne({ where: { parentId: Number(parent.id), name: '通知与反馈' }, raw: true });
  if (!child) {
    const created = await collectionService.create({
      ...ctx,
      input: {
        name: '通知与反馈',
        parentId: Number(parent.id),
        description: '通知与反馈 UI 组件：9 种组件，一种一个条目，独立演示与提示词',
        docMd: COLLECTION_DOC,
        sortOrder: 3
      }
    });
    child = { id: created.id };
    logStdout(`✅ 已创建子集合：通知与反馈（id=${created.id}）`);
  } else {
    await collectionService.update({
      ...ctx,
      id: child.id,
      input: {
        description: '通知与反馈 UI 组件：9 种组件，一种一个条目，独立演示与提示词',
        docMd: COLLECTION_DOC
      }
    });
    logStdout(`♻️  子集合已更新：通知与反馈（id=${child.id}）`);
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
          hint: '补上 aria、焦点管理、键盘关闭与 reduced-motion'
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
    tags: ['通知反馈', '反馈组件', p.en, 'UI 设计', '交互设计'],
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

async function cleanupLegacyItem(actorId) {
  const Item = getModel('VaultItem');
  const legacy = await Item.findOne({ where: { publicId: LEGACY_PUBLIC_ID }, raw: true });
  if (!legacy) {
    logStdout('ℹ️  旧快速批次条目不存在，跳过清理');
    return;
  }
  if (legacy.deletedAt) {
    logStdout('ℹ️  旧快速批次条目已删除，跳过清理');
    return;
  }
  await itemService.remove({
    ownerId: actorId,
    roles: ['superadmin'],
    permissions: {},
    publicId: LEGACY_PUBLIC_ID
  });
  logStdout(`🗑️  已清理旧快速批次条目：${LEGACY_PUBLIC_ID}`);
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  logStdout(`👤 使用创建者 user.id=${actorId}`);
  await ensureTemplate(actorId);
  const { collectionId } = await ensureCollection(actorId);
  for (const key of COMPONENT_KEYS) {
    const c = COMPONENTS[key];
    const item = await ensureItem(actorId, collectionId, c);
    await ensureImages(actorId, item.publicId, getShots(key));
    await ensureFile(actorId, item.publicId, {
      role: 'media-html',
      content: buildFeedbackDemo(key),
      filename: `${c.slug}-交互演示.html`
    });
    await ensureFile(actorId, item.publicId, {
      role: 'cover',
      content: buildCover(key),
      filename: `cover-feedback-${key}.html`,
      coverType: 'html'
    });
    logStdout(`   → publicId=${item.publicId} reviewStatus=${item.reviewStatus || 'pending'}`);
  }
  await cleanupLegacyItem(actorId);
  logStdout('\n🎉 9 种通知 / 反馈 UI 组件条目处理完成');
  process.exit(0);
}

main().catch(err => {
  console.error('❌ 种子脚本失败：', err);
  process.exit(1);
});

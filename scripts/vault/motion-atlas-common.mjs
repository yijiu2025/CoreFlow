/**
 * 动效图鉴系列条目（motion-glossary 模板）的共用落库工具
 *
 * 负责幂等写入：
 *   1. 模板 `motion-glossary`「网页动效图鉴」（12 个积木，含 motion-glossary 动效词典）；
 *   2. 集合「前端开发 / 组件 / 动效 / 动效图鉴」；
 *   3. 条目（admin_only / pending，进入审核）；
 *   4. 真实截图（gallery-image）+ 自包含 HTML 交互速览页（media-html）+ HTML 封面（role=cover）。
 *
 * 用法：由 seed-motion-*.mjs 调用 seedMotionEntry()。
 *
 * @author yijiu2025
 * @since 2026-12-21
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

const TEMPLATE_CODE = 'motion-glossary';
const TEMPLATE_BLOCKS = [
  'content-head',
  'media-block',
  'gallery-block',
  'file-block',
  'motion-glossary',
  'workflow-block',
  'principles-block',
  'steps-block',
  'prompt-block',
  'checklist-block',
  'faq-block',
  'markdown-block',
  'links-block'
];

const TEMPLATE_AI_PROMPT = `用于生成「网页动效图鉴 / AI 动效词典」类条目。要求：
1) 先用 motion-glossary 积木列出动效名字：group（分组）/ name（中文名）/ en（英文术语）/ desc（画面描述）/ say（可直接对 AI 说的提示词）/ params（典型参数）/ keywords（关键词）；名字与英文术语以视频画面和原始资料为准，不编造；
2) workflow-block 写「说出名字 → 给场景与状态 → 定参数与节奏 → 验收与降级」流程，principles-block 写动效设计原则；
3) steps-block 写复刻步骤，prompt-block 提供可直接复制的提示词，checklist-block 提供验收项，faq-block 回答常见疑问；
4) markdown-block 存完整笔记与速查表，links-block 标注来源与参考文档；
5) 语言用大白话，每条都回答「叫什么、长什么样、怎么跟 AI 说」。`;

const COLLECTION_DOC = `# 动效图鉴

收集网页动效名称与交互术语：把首屏、滚动、鼠标交互、加载状态里的效果叫法讲清楚，附中英文对照、典型参数、可直接复制的 AI 提示词与可交互演示。

## 当前条目

- **加载那 3 秒：扫光骨架屏 / 平滑进度条 / 模糊到清晰**：北煜《动廊集合》第 1 集。
- **首屏与滚动 21 个网页动效名字**：泊舟的AI思考《零基础AI编程必修课》第 9 集。
- **鼠标交互 26 个网页动效名字**：泊舟的AI思考《零基础AI编程必修课》第 10 集。

## 怎么用

1. 在「动效词典」里按分组或搜索找到效果，点「复制说法」直接发给 AI；
2. 到「交互速览」里看真实效果和参数，再按提示词调整；
3. 验收时对照清单检查节奏、层级、无障碍降级（prefers-reduced-motion）与性能。`;

/* ── 通用落库 ─────────────────────────────────────────────────────────── */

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
    name: '网页动效图鉴',
    description:
      '网页动效名称 / 交互术语图鉴模板：动效词典（分组 / 搜索 / 复制说法）、工作流、设计原则、步骤、提示词、验收清单、FAQ、完整笔记与来源链接。',
    tags: ['网页动效', '动效术语', 'AI 编程', '交互设计', '动效图鉴'],
    version: '1.0',
    visibility: 'public',
    aiPrompt: TEMPLATE_AI_PROMPT,
    enabled: true,
    sortOrder: 60,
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
  let child = await Collection.findOne({
    where: { parentId: Number(parent.id), name: '动效图鉴' },
    raw: true
  });
  if (!child) {
    const created = await collectionService.create({
      ...ctx,
      input: {
        name: '动效图鉴',
        parentId: Number(parent.id),
        description: '网页动效名称与交互术语图鉴：中英文对照、典型参数、AI 提示词与可交互演示',
        docMd: COLLECTION_DOC,
        sortOrder: 6
      }
    });
    child = { id: created.id };
    logStdout(`✅ 已创建子集合：动效图鉴（id=${created.id}）`);
  } else {
    await collectionService.update({
      ...ctx,
      id: child.id,
      input: {
        description: '网页动效名称与交互术语图鉴：中英文对照、典型参数、AI 提示词与可交互演示',
        docMd: COLLECTION_DOC
      }
    });
    logStdout(`♻️  子集合已更新：动效图鉴（id=${child.id}）`);
  }
  return { parentId: Number(parent.id), collectionId: Number(child.id) };
}

function buildBlocks(blockMap) {
  return TEMPLATE_BLOCKS.map(blockCode => ({ blockCode, other: blockMap[blockCode] || {} }));
}

async function ensureItem(actorId, collectionId, { title, summary, tags, blockMap }) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  const Item = getModel('VaultItem');
  const blocks = buildBlocks(blockMap);
  const existing = await Item.findOne({ where: { title, deletedAt: null }, raw: true });
  if (existing) {
    const result = await itemService.updateItem({
      ...ctx,
      publicId: existing.publicId,
      input: {
        summary,
        tags,
        collectionId,
        visibility: 'admin_only',
        blocks
      }
    });
    logStdout(`♻️  条目已更新：${existing.publicId}`);
    return result.item;
  }
  const result = await itemService.createItem({
    ...ctx,
    input: {
      templateCode: TEMPLATE_CODE,
      title,
      summary,
      tags,
      collectionId,
      visibility: 'admin_only',
      blocks
    }
  });
  logStdout(`✅ 条目已创建：${result.item.publicId}`);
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
  // cover / media-html 用替换语义：内容变化先删旧行，避免旧文件残留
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

/**
 * 确保媒体截图为最新集合（gallery-image）：sha 集合一致则跳过；否则清空旧图后按顺序上传
 * @param {number} actorId 操作者
 * @param {string} publicId 条目对外标识
 * @param {Array<{file:string, uploadName:string, name:string, buffer?:Buffer}>} shots 截图列表
 * @returns {Promise<void>}
 */
async function ensureImages(actorId, publicId, shots) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'gallery-image');
  const incoming = shots.map(shot => {
    const buffer = shot.buffer;
    return { shot, buffer, sha: crypto.createHash('sha256').update(buffer).digest('hex') };
  });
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

/**
 * 落库一条动效图鉴条目（模板 / 集合 / 条目 / 截图 / 预览 / 封面）
 * @param {object} entry 条目配置
 * @param {string} entry.title 条目标题
 * @param {string} entry.summary 摘要
 * @param {string[]} entry.tags 标签
 * @param {Record<string, object>} entry.blockMap 各积木 other 数据
 * @param {Array<{file:string, uploadName:string, name:string, buffer:Buffer}>} entry.shots 截图列表
 * @param {string} entry.demoHtml 交互预览 HTML
 * @param {string} entry.demoFilename 预览文件名
 * @param {string} entry.coverHtml 封面 HTML
 * @param {string} entry.coverFilename 封面文件名
 * @returns {Promise<object>} 条目视图
 */
async function seedMotionEntry(entry) {
  await loadAllModels();
  const actorId = await resolveActor();
  logStdout(`👤 使用创建者 user.id=${actorId}`);
  await ensureTemplate(actorId);
  const { collectionId } = await ensureCollection(actorId);
  const item = await ensureItem(actorId, collectionId, entry);
  await ensureImages(actorId, item.publicId, entry.shots);
  await ensureFile(actorId, item.publicId, {
    role: 'media-html',
    content: entry.demoHtml,
    filename: entry.demoFilename
  });
  await ensureFile(actorId, item.publicId, {
    role: 'cover',
    content: entry.coverHtml,
    filename: entry.coverFilename,
    coverType: 'html'
  });
  logStdout(`\n🎉 完成：${entry.title}`);
  logStdout(
    `   publicId=${item.publicId}  visibility=${item.visibility || 'admin_only'}  reviewStatus=${item.reviewStatus || 'pending'}`
  );
  return item;
}

export { TEMPLATE_CODE, TEMPLATE_BLOCKS, ensureTemplate, ensureCollection, buildBlocks, seedMotionEntry };

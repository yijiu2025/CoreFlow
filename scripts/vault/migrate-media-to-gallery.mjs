/**
 * 一次性迁移：media-block 严格三选一 + 截图拆到 gallery-block
 *
 * 背景：2026-12-21 的 9 个模板（26 个条目）同时上传了 media-image（截图）与
 * media-html（交互演示），违反 media-block「图片 / 视频 / HTML 三选一」约定。
 *
 * 本脚本幂等：
 *   1. 执行 seed-sync，把新的 gallery-block（role=gallery-image）同步进 vault_blocks；
 *   2. 给受影响的 9 个模板在 media-block 之后绑定 gallery-block；
 *   3. 把同时含 media-image 与 media-html / media-video 的条目里的 media-image
 *      文件行改成 gallery-image（只改 role，磁盘文件与 storage_path 不动）。
 *
 * 用法：node --env-file=.env scripts/vault/migrate-media-to-gallery.mjs
 */
import 'dotenv/config';
import { loadAllModels } from '../../src/framework/persistence/db/models.js';
import { getModel } from '../../src/framework/persistence/db/index.js';
import { logStdout } from '../../src/framework/support/log/index.js';
import syncSeeds from '../../src/app/vault/services/seed-sync.js';
import templateService from '../../src/app/vault/services/template.service.js';

const TEMPLATE_CODES = [
  'ui-library-guide',
  'modern-web-guide',
  'motion-glossary',
  'github-favorite',
  'skill-catalog',
  'button-effect',
  'overlay-pattern',
  'nav-effect',
  'ai-project-plan'
];

const MIXED_OTHER_ROLES = new Set(['media-video', 'media-html']);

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
  if (!user) throw new Error('没有可用用户，无法确定操作者');
  return Number(user.id);
}

async function ensureGalleryBlockBound(actorId) {
  const ctx = { actorId, roles: ['superadmin'], permissions: {} };
  let changed = 0;
  for (const code of TEMPLATE_CODES) {
    const current = await templateService.getTemplate(code).catch(() => null);
    if (!current) {
      logStdout(`⚠️  模板不存在，跳过：${code}`);
      continue;
    }
    const blocks = (current.blocks ?? []).map(b => ({
      blockCode: b.blockCode,
      sortOrder: Number(b.sortOrder) || 0,
      enabled: b.enabled !== false,
      config: b.config && typeof b.config === 'object' ? b.config : {}
    }));
    if (!blocks.some(b => b.blockCode === 'gallery-block')) {
      const mediaIndex = blocks.findIndex(b => b.blockCode === 'media-block');
      const at = mediaIndex >= 0 ? mediaIndex + 1 : blocks.length;
      blocks.splice(at, 0, { blockCode: 'gallery-block', sortOrder: 0, enabled: true, config: {} });
    }
    blocks.forEach((b, i) => {
      b.sortOrder = (i + 1) * 10;
    });
    await templateService.updateTemplate({ ...ctx, code, input: { blocks } });
    changed += 1;
    logStdout(`♻️  模板已绑定 gallery-block：${code}（${blocks.length} 块）`);
  }
  return changed;
}

async function migrateFiles() {
  const VaultFile = getModel('VaultFile');
  const rows = await VaultFile.findAll({ raw: true });
  const byItem = new Map();
  for (const row of rows) {
    const id = Number(row.itemId);
    const list = byItem.get(id) ?? [];
    list.push(row);
    byItem.set(id, list);
  }
  let migratedItems = 0;
  let migratedFiles = 0;
  for (const [itemId, list] of byItem) {
    const imageRows = list.filter(r => r.role === 'media-image');
    if (!imageRows.length) continue;
    const hasOtherMedia = list.some(r => MIXED_OTHER_ROLES.has(r.role));
    if (!hasOtherMedia) continue;
    await VaultFile.update(
      { role: 'gallery-image' },
      { where: { id: imageRows.map(r => Number(r.id)) } }
    );
    migratedItems += 1;
    migratedFiles += imageRows.length;
    logStdout(`🖼️  条目 ${itemId}：${imageRows.length} 张截图 media-image → gallery-image`);
  }
  return { migratedItems, migratedFiles };
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  logStdout(`👤 使用操作者 user.id=${actorId}`);
  const sync = await syncSeeds();
  logStdout(`🌱 积木种子同步：inserted=${sync.inserted} updated=${sync.updated} skipped=${sync.skipped}`);
  const templates = await ensureGalleryBlockBound(actorId);
  const { migratedItems, migratedFiles } = await migrateFiles();
  logStdout(`\n🎉 迁移完成：模板 ${templates} 个，条目 ${migratedItems} 个，文件 ${migratedFiles} 张`);
  process.exit(0);
}

main().catch(err => {
  console.error('❌ 迁移失败：', err);
  process.exit(1);
});

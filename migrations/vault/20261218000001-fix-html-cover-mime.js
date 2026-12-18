/**
 * 补偿迁移：修复自包含 HTML 封面被误判为 text/plain 的历史记录
 *
 * 缺陷（2026-12-18 修复于 `src/app/vault/utils/mime.js`）：`sniffTextMime()` 曾经只把
 * `<!doctype html>` / `<html` 开头的文本判为 `text/html`；而封面预设（`COVER_PRESETS`）与
 * `coverImageHtml()` 产出的自包含 HTML 以 `<style>` / `<div>` / `<img>` 开头，于是落库成
 * `mime='text/plain'`、盘上 `.txt`，下载按纯文本 inline 显示整段 HTML 源码（用户看到「封面乱码」）。
 *
 * 修复内容（幂等）：
 *   1. 扫描 `vault_files` 中 `mime='text/plain'` 且 `storage_path` 为 `.txt`（或 `name` 形如 html）的行；
 *   2. 读盘用新 `sniffMime()` 重新嗅探，只有确实是 `text/html` 才处理，其余不动；
 *   3. 把盘上文件从 `.txt` 改名为 `.html`（目标已存在则直接复用，内容寻址同 sha256），
 *      并把 `mime` 与 `storage_path` 同步改成新值。
 *
 * down：把 mime 改回 `text/plain`、盘上回 `.txt`（不推荐回滚，保留以对称）。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import fs from 'node:fs';
import path from 'node:path';
import { createLogger, logStdout } from '../../src/framework/support/log/index.js';
import { sniffMime } from '../../src/app/vault/utils/mime.js';
import { resolveFile } from '../../src/framework/persistence/storage/index.js';

const log = createLogger('migrations.vault.20261218000001-fix-html-cover-mime');

const APP = 'vault';

/**
 * 把 DB 里相对仓库根的 storage_path 转成绝对路径（只认本应用前缀）
 * @param {string} storagePath 形如 `storage/vault/u/...`
 * @returns {string} 绝对路径
 */
function absOf(storagePath) {
  const prefix = `storage/${APP}/`;
  const value = String(storagePath || '');
  if (!value.startsWith(prefix)) throw new Error(`INVALID_PARAM:不是本应用的存储路径 ${value}`);
  return resolveFile(APP, value.slice(prefix.length), { private: true });
}

/**
 * 把旧扩展名换成 `.html`（盘上改名，目标已存在则复用）
 * @param {string} oldAbs 旧绝对路径
 * @param {string} newAbs 新绝对路径
 * @returns {'renamed'|'reused'} 结果
 */
function moveToHtml(oldAbs, newAbs) {
  if (fs.existsSync(newAbs)) return 'reused';
  fs.renameSync(oldAbs, newAbs);
  return 'renamed';
}

export async function up({ queryInterface }) {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT id, role, name, mime, storage_path FROM vault_files WHERE mime = 'text/plain'`
  );
  if (!rows || rows.length === 0) {
    logStdout('  ℹ️  无 text/plain 文件行，无需修复');
    return;
  }

  let fixed = 0;
  for (const row of rows) {
    let oldAbs;
    try {
      oldAbs = absOf(row.storage_path);
    } catch (err) {
      log.warn(`  ⚠️  跳过 id=${row.id}: ${err.message}`);
      continue;
    }
    if (!fs.existsSync(oldAbs)) {
      log.warn(`  ⚠️  跳过 id=${row.id}: 盘上文件不存在 ${row.storage_path}`);
      continue;
    }
    const buffer = fs.readFileSync(oldAbs);
    if (sniffMime(buffer) !== 'text/html') continue;

    const newPath = String(row.storage_path).replace(/\.txt$/i, '.html');
    if (newPath === row.storage_path) continue;
    const newAbs = absOf(newPath);
    const moved = moveToHtml(oldAbs, newAbs);

    await queryInterface.sequelize.query(
      `UPDATE vault_files SET mime = 'text/html', storage_path = :newPath WHERE id = :id`,
      { replacements: { newPath, id: row.id } }
    );
    fixed++;
    logStdout(`  ✅ id=${row.id} role=${row.role} 修复为 text/html（${moved} ${path.basename(newAbs)}）`);
  }
  logStdout(`  ✅ 共修复 ${fixed}/${rows.length} 条 text/plain 记录`);
}

export async function down({ queryInterface }) {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT id, mime, storage_path FROM vault_files WHERE mime = 'text/html' AND storage_path LIKE '%.html'`
  );
  for (const row of rows || []) {
    let abs;
    try {
      abs = absOf(row.storage_path);
    } catch {
      continue;
    }
    const oldPath = String(row.storage_path).replace(/\.html$/i, '.txt');
    const oldAbs = absOf(oldPath);
    if (fs.existsSync(abs) && !fs.existsSync(oldAbs)) {
      try {
        fs.renameSync(abs, oldAbs);
      } catch (err) {
        log.warn(`  ⚠️  回滚改名失败 id=${row.id}: ${err.message}`);
        continue;
      }
    }
    await queryInterface.sequelize.query(
      `UPDATE vault_files SET mime = 'text/plain', storage_path = :oldPath WHERE id = :id`,
      { replacements: { oldPath, id: row.id } }
    );
  }
}

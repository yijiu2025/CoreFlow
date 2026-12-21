/**
 * 迁移：vault_items / vault_collections 增加 cover_type 列
 *
 * 封面类型在「设置的那一刻」就是确定的（用户在弹窗里选的是上传图片 / 图片 URL /
 * HTML 代码），落库时随封面一起显式保存；加载时按这个字段直接渲染，不再由
 * 文件 mime / 扩展名 / 内容包装体去推断。闭集：
 *
 *   ''      = 未设置（无封面，渲染默认占位）
 *   image   = 图片文件（vault_files 里 role=cover 的真二进制 image/*）
 *   url     = 图片外链（vault_files 里 role=cover 的 .url 文本，内容是 http(s) 地址）
 *   html    = 自包含 HTML（vault_files 里 role=cover 的 .html 文本，iframe 渲染）
 *
 * 历史数据回填（幂等）：按 vault_files role=cover 第 0 张的实际类型推断一次，
 *   · image/*            → image
 *   · text/uri-list/.url → url
 *   · text/html/.html    → html；其中「旧 coverImageHtml 包装体」（整段
 *     `<style>…</style><img src="url">`）按 url 记（它本质是图片外链）；
 *   · 其它（含 text/plain 坏数据）→ 不回填，留在 ''（渲染兜底逻辑继续按文件推断，
 *     待用户重设封面后自然纠正）。
 *
 * 幂等：先查列是否存在；回填只覆盖 cover_type='' 的行。up / down 可重复执行。
 *
 * @author yijiu2025
 * @since 2026-12-19
 */

import fs from 'node:fs';
import { createLogger, logStdout } from '../../src/framework/support/log/index.js';
import { resolveFile } from '../../src/framework/persistence/storage/index.js';
import { unwrapCoverImageHtml } from '../../src/app/vault/services/cover-source.js';

const log = createLogger('migrations.vault.20261219180000-cover-type');

const APP = 'vault';

/** 旧 coverImageHtml 固定包装体（与 cover-source.js 同源正则，双保险） */
const COVER_HTML_WRAPPER =
  /^<style>html,body\{margin:0;height:100%;overflow:hidden;background:#0b1020\}img\{width:100%;height:100%;object-fit:cover;display:block\}<\/style><img src="([^"]+)" alt="">$/;

const TABLES = [
  {
    table: 'vault_items',
    comment: '封面类型（image=图片文件 / url=图片外链 / html=自包含 HTML；空=未设置）'
  },
  {
    table: 'vault_collections',
    comment: '封面类型（image=图片文件 / url=图片外链 / html=自包含 HTML；空=未设置）'
  }
];

/**
 * 把 DB 里相对仓库根的 storage_path 转成绝对路径
 * @param {string} storagePath 形如 `storage/vault/u/...`
 * @returns {string|null} 绝对路径；非本应用前缀返回 null
 */
function absOf(storagePath) {
  const prefix = `storage/${APP}/`;
  const value = String(storagePath || '');
  if (!value.startsWith(prefix)) return null;
  return resolveFile(APP, value.slice(prefix.length), { private: true });
}

/**
 * 按 cover 文件行推断类型（与回填规则一一对应）
 * @param {object} file vault_files 行（mime/name/storage_path）
 * @returns {string} image / url / html / ''（无法判定）
 */
function inferType(file) {
  const mime = String(file.mime || '');
  const name = String(file.name || '');
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'text/uri-list' || /\.url$/i.test(name)) return 'url';
  if (mime === 'text/html' || /\.html?$/i.test(name)) {
    // 旧包装体本质是图片外链：读盘还原出 URL 才记 url，还原失败按 html
    try {
      const abs = absOf(file.storage_path);
      if (abs && fs.existsSync(abs)) {
        const text = fs.readFileSync(abs, 'utf8');
        const m = text.match(COVER_HTML_WRAPPER);
        if (m) return 'url';
      }
    } catch (err) {
      log.warn(`  ⚠️ 读取 cover 文件失败 id=${file.id}: ${err.message}`);
    }
    return 'html';
  }
  return '';
}

/**
 * 给一张表回填 cover_type（只填 '' 的行）
 * @param {object} ctx { queryInterface }
 * @param {string} table 表名
 * @returns {Promise<void>}
 */
async function backfill({ queryInterface }, table) {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT t.id, t.cover_type, f.id AS file_id, f.mime, f.name, f.storage_path
       FROM ${table} t
       JOIN vault_files f ON f.id = (
         SELECT f2.id FROM vault_files f2
          WHERE f2.item_id = t.id AND f2.role = 'cover'
          ORDER BY f2.id ASC LIMIT 1)
      WHERE (t.cover_type IS NULL OR t.cover_type = '')`
  );
  let filled = 0;
  for (const row of rows || []) {
    const type = inferType(row);
    if (!type) {
      logStdout(`  ⚠️ ${table} id=${row.id} cover 文件类型无法识别（mime=${row.mime} name=${row.name}），留空`);
      continue;
    }
    await queryInterface.sequelize.query(`UPDATE ${table} SET cover_type = :type WHERE id = :id`, {
      replacements: { type, id: row.id }
    });
    filled++;
  }
  logStdout(`  ✅ ${table} 回填 cover_type ${filled}/${rows.length} 行`);
}

export async function up({ queryInterface }) {
  for (const { table, comment } of TABLES) {
    const desc = await queryInterface.describeTable(table);
    if (!desc.cover_type) {
      await queryInterface.addColumn(table, 'cover_type', {
        type: 'VARCHAR(16)',
        allowNull: false,
        defaultValue: '',
        comment
      });
    }
    await backfill({ queryInterface }, table);
  }
}

export async function down({ queryInterface }) {
  for (const { table } of TABLES) {
    const desc = await queryInterface.describeTable(table);
    if (desc.cover_type) {
      await queryInterface.removeColumn(table, 'cover_type');
    }
  }
}

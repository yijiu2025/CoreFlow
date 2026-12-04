/**
 * 单个应用的迁移执行器（不引入 migrate.js 的顶层自执行）
 *
 * 🔴 `db/migrate.js` 在模块顶层 `main()` + `sequelize.close()`，绝不能 import 复用；
 *    这里自建 Umzug 实例，作用域只限 `migrations/<appId>/`。
 * name 沿用 basename（DB 历史记录是纯 basename，不带目录前缀）。
 *
 * 失败时按"本次新执行的条目"逐批 down 回滚，并把回滚结果放进错误 details，
 * 由上层编排服务据此决定是否撤销落盘。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Umzug, SequelizeStorage } from 'umzug';

/** 静默 logger：HTTP 请求里不往日志器灌迁移细节，错误由上层审计 */
const SILENT_LOGGER = { debug() {}, info() {}, warn() {}, error() {} };

/**
 * 递归扫描某应用的迁移文件（name 取 basename）
 *
 * @param {string} migrationsDir 应用迁移目录绝对路径
 * @returns {Array<{name:string, path:string, url:string}>} 迁移项
 */
function scanAppMigrations(migrationsDir) {
  let entries;
  try {
    entries = fs.readdirSync(migrationsDir, { withFileTypes: true });
  } catch (err) {
    if (err?.code === 'ENOENT') return [];
    throw err;
  }
  const items = [];
  for (const entry of entries) {
    const full = path.join(migrationsDir, entry.name);
    if (entry.isDirectory()) items.push(...scanAppMigrations(full));
    else if (entry.isFile() && entry.name.endsWith('.js')) {
      items.push({ name: entry.name.replace(/\.js$/, ''), path: full, url: pathToFileURL(full).href });
    }
  }
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * 构造 Umzug 实例
 *
 * @param {object} params 参数
 * @param {Array} params.items 迁移项
 * @param {object} params.db Sequelize 实例
 * @param {object} params.storage Umzug storage（默认 SequelizeStorage）
 * @returns {Umzug} Umzug 实例
 */
function createUmzug({ items, db, storage }) {
  return new Umzug({
    migrations: items.map(item => ({
      name: item.name,
      path: item.url,
      up: async ({ context }) => {
        const mod = await import(item.url);
        return mod.up({ queryInterface: context, Sequelize: db.constructor });
      },
      down: async ({ context }) => {
        const mod = await import(item.url);
        if (typeof mod.down !== 'function') return undefined;
        return mod.down({ queryInterface: context, Sequelize: db.constructor });
      }
    })),
    storage: storage || new SequelizeStorage({ sequelize: db }),
    context: db.getQueryInterface(),
    logger: SILENT_LOGGER
  });
}

/**
 * 执行某应用的待运行迁移，失败时回滚本次执行项
 *
 * @param {string} appId 应用标识
 * @param {object} [options={}] 选项
 * @param {string} [options.migrationsDir] 迁移目录（默认 <repo>/migrations/<appId>）
 * @param {object} [options.sequelize] Sequelize 实例（测试可注入；默认动态加载）
 * @param {object} [options.storage] Umzug storage（测试可注入 memoryStorage）
 * @param {Function} [options.umzugFactory] 自定义 Umzug 构造（测试可注入）
 * @returns {Promise<{migrated: string[], rolledBack: string[], rollbackErrors: string[]}>} 执行结果
 */
async function runAppMigrations(appId, options = {}) {
  const id = String(appId || '');
  if (!id || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) {
    throw Object.assign(new Error('MIGRATION_FAILED:非法应用标识'), { code: 'MIGRATION_FAILED', statusCode: 500 });
  }
  const db = options.sequelize || (await import('./index.js')).sequelize;
  const migrationsDir = options.migrationsDir || path.resolve(process.cwd(), 'migrations', id);
  const items = scanAppMigrations(migrationsDir);
  const umzug = options.umzugFactory
    ? options.umzugFactory({ items, db })
    : createUmzug({ items, db, storage: options.storage });
  const before = new Set((await umzug.executed()).map(item => item.name));
  const result = { migrated: [], rolledBack: [], rollbackErrors: [] };

  try {
    const applied = await umzug.up();
    result.migrated = applied.map(item => item.name);
    return result;
  } catch (err) {
    let after = [];
    try {
      after = await umzug.executed();
    } catch (readErr) {
      result.rollbackErrors.push(`读取已执行迁移失败: ${readErr.message}`);
    }
    const newly = after
      .filter(item => !before.has(item.name))
      .map(item => item.name)
      .reverse();
    if (newly.length > 0) {
      try {
        const reverted = await umzug.down({ step: newly.length });
        result.rolledBack = reverted.map(item => item.name);
      } catch (downErr) {
        result.rollbackErrors.push(`迁移回滚失败: ${downErr.message}`);
        try {
          const remaining = new Set((await umzug.executed()).map(item => item.name));
          result.rolledBack = newly.filter(name => !remaining.has(name));
        } catch {
          /* 连 executed 都读不到时只能把不确定状态交给调用方审计 */
        }
      }
    }
    const wrapped = new Error(`MIGRATION_FAILED:${err.message}`);
    wrapped.code = 'MIGRATION_FAILED';
    wrapped.statusCode = 500;
    wrapped.details = result;
    throw wrapped;
  }
}

export { SILENT_LOGGER, scanAppMigrations, createUmzug, runAppMigrations };

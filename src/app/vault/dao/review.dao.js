/**
 * 藏宝阁审核辅助 DAO（用户 / 模板 / 集合的批量展示信息）
 *
 * 审核列表需要把 creatorId / templateId / collectionId 映射成可读名字；
 * 查询收在 DAO 层（业务层不直接 getModel），且只读、只取展示所需列。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import { getModel } from '../../../framework/persistence/db/index.js';

/**
 * 批量查用户展示信息
 * @param {number[]} ids 用户 id 列表
 * @returns {Promise<Map<number, {id:number, username:string, email:string}>>} id → 用户
 */
async function findUsersByIds(ids = []) {
  const clean = [...new Set((ids || []).map(Number).filter(id => Number.isInteger(id) && id > 0))];
  const map = new Map();
  if (!clean.length) return map;
  try {
    const rows = await getModel('User').findAll({
      where: { id: clean },
      attributes: ['id', 'username', 'email'],
      raw: true
    });
    for (const row of rows || []) {
      map.set(Number(row.id), {
        id: Number(row.id),
        username: row.username || '',
        email: row.email || ''
      });
    }
  } catch {
    // 展示信息缺失不阻断审核列表
  }
  return map;
}

/**
 * 批量查模板展示信息
 * @param {number[]} ids 模板 id 列表
 * @returns {Promise<Map<number, {id:number, code:string, name:string, category:string}>>} id → 模板
 */
async function findTemplatesByIds(ids = []) {
  const clean = [...new Set((ids || []).map(Number).filter(id => Number.isInteger(id) && id > 0))];
  const map = new Map();
  if (!clean.length) return map;
  try {
    const rows = await getModel('VaultTemplate').findAll({
      where: { id: clean },
      attributes: ['id', 'code', 'name', 'category'],
      raw: true
    });
    for (const row of rows || []) {
      map.set(Number(row.id), {
        id: Number(row.id),
        code: row.code || '',
        name: row.name || row.code || '',
        category: row.category || ''
      });
    }
  } catch {
    // 忽略
  }
  return map;
}

/**
 * 批量查集合展示信息
 * @param {number[]} ids 集合 id 列表
 * @returns {Promise<Map<number, {id:number, name:string, parentId:number|null}>>} id → 集合
 */
async function findCollectionsByIds(ids = []) {
  const clean = [...new Set((ids || []).map(Number).filter(id => Number.isInteger(id) && id > 0))];
  const map = new Map();
  if (!clean.length) return map;
  try {
    const rows = await getModel('VaultCollection').findAll({
      where: { id: clean },
      attributes: ['id', 'name', 'parentId'],
      raw: true
    });
    for (const row of rows || []) {
      map.set(Number(row.id), {
        id: Number(row.id),
        name: row.name || '',
        parentId: row.parentId === null || row.parentId === undefined ? null : Number(row.parentId)
      });
    }
  } catch {
    // 忽略
  }
  return map;
}

const reviewDao = { findUsersByIds, findTemplatesByIds, findCollectionsByIds };

export { findUsersByIds, findTemplatesByIds, findCollectionsByIds };
export default reviewDao;

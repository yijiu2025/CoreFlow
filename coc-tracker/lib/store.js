/**
 * 状态持久化
 * 单文件 JSON 存储，写入采用临时文件 + rename，避免写一半断电损坏。
 */
import fs from 'node:fs';
import path from 'node:path';

/**
 * 创建空状态
 *
 * @returns {object}
 */
function createEmptyState() {
  return {
    snapshot: null,
    notified: {},
    completions: [],
    daily: { evening: '', summary: '' },
    history: [],
    lastError: null
  };
}

/**
 * 规范化状态结构，兼容旧文件或损坏字段
 *
 * @param {unknown} value 已解析对象
 * @returns {object}
 */
function normalizeState(value) {
  const base = createEmptyState();
  if (!value || typeof value !== 'object') return base;
  const source = value;
  return {
    snapshot: source.snapshot && typeof source.snapshot === 'object' ? source.snapshot : null,
    notified:
      source.notified && typeof source.notified === 'object' && !Array.isArray(source.notified) ? source.notified : {},
    completions: Array.isArray(source.completions) ? source.completions : [],
    daily: {
      evening: source.daily?.evening || '',
      summary: source.daily?.summary || ''
    },
    history: Array.isArray(source.history) ? source.history : [],
    lastError: source.lastError || null
  };
}

/**
 * 读取状态文件
 *
 * @param {string} filePath 状态文件路径
 * @returns {object}
 */
function loadState(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return normalizeState(JSON.parse(raw));
  } catch (err) {
    if (err && err.code === 'ENOENT') return createEmptyState();
    console.warn(`[coc-tracker] 状态文件读取失败，将使用空状态: ${err.message}`);
    return createEmptyState();
  }
}

/**
 * 保存状态文件（原子写入）
 *
 * @param {string} filePath 状态文件路径
 * @param {object} state 状态对象
 */
function saveState(filePath, state) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export { createEmptyState, normalizeState, loadState, saveState };

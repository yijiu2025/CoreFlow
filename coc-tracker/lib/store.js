/**
 * 状态持久化
 * 单文件 JSON 存储，写入采用临时文件 + rename，避免写一半断电损坏。
 */
import fs from 'node:fs';
import path from 'node:path';

const STATE_FILE_NAME = 'state.json';

/**
 * 解析状态文件路径并校验边界（只允许 dataDir 下的固定文件名）
 *
 * @param {string} dataDir 数据目录
 * @returns {string}
 */
function resolveStateFile(dataDir) {
  if (typeof dataDir !== 'string' || !dataDir.trim()) {
    throw new Error('数据目录无效');
  }
  const baseDir = path.resolve(dataDir);
  const filePath = path.resolve(baseDir, STATE_FILE_NAME);
  if (path.dirname(filePath) !== baseDir || path.basename(filePath) !== STATE_FILE_NAME) {
    throw new Error('状态文件路径非法');
  }
  return filePath;
}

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
    daily: { evening: '', summary: '', bedtime: '' },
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
      summary: source.daily?.summary || '',
      bedtime: source.daily?.bedtime || ''
    },
    history: Array.isArray(source.history) ? source.history : [],
    lastError: source.lastError || null
  };
}

/**
 * 读取状态文件
 *
 * @param {string} dataDir 数据目录
 * @returns {object}
 */
function loadState(dataDir) {
  const filePath = resolveStateFile(dataDir);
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
 * @param {string} dataDir 数据目录
 * @param {object} state 状态对象
 */
function saveState(dataDir, state) {
  const filePath = resolveStateFile(dataDir);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export { createEmptyState, normalizeState, loadState, saveState };

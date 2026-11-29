/**
 * 事件定义服务：数据库定义 ↔ 同步注册表
 *
 * 背景：`getEvent()` 在投递层、偏好层、日志映射里被同步调用，不能改成异步查库。
 * 所以这里把库里的事件定义"编译"进 constants 的 Map：进程启动 / 每次管理页读取时
 * 调 `ensureLoaded()` 全量重建，管理员保存单条时即时 register/unregister。
 *
 * 软删除语义：删除内置事件只在库里记 `enabled=false`，注册表保留种子定义，避免
 * 业务代码触发时突然"未知事件"；前端清单按 `disabledCodes` 过滤，所以管理员看不到它。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import {
  NOTICE_EVENTS,
  NOTICE_CHANNEL_IDS,
  getChannel,
  listAllEvents,
  registerEventDefinition,
  unregisterEventDefinition,
  clearDynamicEventDefinitions
} from '../constants.js';

/**
 * 🔴 DAO 必须**惰性**加载：本服务被 delivery / send-governance / preference 的静态
 * 加载图引用，而这些模块的老测试把 framework 的日志门面换成窄桩（只给 default）。
 * 顶层 import DAO 会连带加载 db/index.js → createLogger 不在窄桩里 → 整条加载图炸。
 * 动态 import + try/catch 让"没有 DB / 桩不完整"退化为内置种子，老测试行为不变。
 *
 * @returns {Promise<object>} event-def DAO
 */
async function getDao() {
  const module = await import('../dao/event-def.dao.js');
  return module.default;
}

/** 被管理员"删除"（停用）的事件码：仅影响清单展示，不影响业务触发 */
const disabledCodes = new Set();

let loaded = false;
let loadingPromise = null;

/** 内置事件码 */
const BUILTIN_CODES = new Set(NOTICE_EVENTS.map(event => event.code));

/**
 * 把模型行转成注册表/接口共用的事件定义
 *
 * @param {object} row 模型实例或 plain 对象
 * @returns {object} 事件定义
 */
function rowToDefinition(row) {
  const plain = row && typeof row.get === 'function' ? row.get({ plain: true }) : row;
  return {
    code: String(plain.code || ''),
    label: String(plain.label || ''),
    description: String(plain.description || ''),
    trigger: String(plain.trigger || 'auto'),
    category: String(plain.category || '其他'),
    tier: String(plain.tier || 'normal'),
    defaultChannels: Array.isArray(plain.defaultChannels) ? plain.defaultChannels.map(String) : [],
    userConfigurable: plain.userConfigurable !== false,
    personalChannelsAllowed: plain.personalChannelsAllowed === true,
    variables: Array.isArray(plain.variables) ? plain.variables : [],
    enabled: plain.enabled !== false,
    sortOrder: Number(plain.sortOrder || 0),
    dynamic: true
  };
}

/**
 * 全量重建注册表（幂等，可重复调用）
 *
 * 无 DB / 表未迁移时静默退化为内置种子：这是"通知中心是可选模块"的前提。
 *
 * @param {object} [options] force=true 时跳过内存短路重新读库
 * @returns {Promise<void>}
 */
async function ensureLoaded({ force = false } = {}) {
  if (loaded && !force) return;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    try {
      const dao = await getDao();
      const rows = await dao.listAll();
      clearDynamicEventDefinitions();
      disabledCodes.clear();
      for (const row of rows) {
        const def = rowToDefinition(row);
        if (def.enabled) {
          registerEventDefinition(def);
        } else {
          disabledCodes.add(def.code);
          // 内置事件被停用：注册表回落到种子，业务触发仍能工作（只是前端不展示）
          if (BUILTIN_CODES.has(def.code)) {
            const seed = NOTICE_EVENTS.find(event => event.code === def.code);
            registerEventDefinition({ ...seed, dynamic: false });
          }
        }
      }
      loaded = true;
    } catch {
      // 未迁移 / 测试桩没这个模型：保持 constants 里的内置种子
      loaded = true;
    } finally {
      loadingPromise = null;
    }
  })();

  return loadingPromise;
}

/** 前端清单可见的事件（内置 + 数据库新增，排除被管理员删掉的） */
function listVisibleEvents() {
  return listAllEvents().filter(event => !disabledCodes.has(event.code));
}

/** 管理页用的全部定义（含停用），用于展示"已删除、可恢复"的内置事件 */
async function listAllDefinitions() {
  await ensureLoaded();
  try {
    const dao = await getDao();
    const rows = await dao.listAll();
    return rows.map(rowToDefinition);
  } catch {
    return [];
  }
}

/** 某个事件是否被管理员从清单里删除 */
function isDisabled(code) {
  return disabledCodes.has(String(code || ''));
}

/**
 * 校验事件定义
 *
 * 抛错信息面向管理员：写清楚"哪个字段、允许什么"，而不是 `invalid input`。
 *
 * @param {object} payload 请求体
 * @param {string} [originalCode] 编辑时的原 code（改码时用于级联；内置事件改码由前端二次确认，后端不硬拦）
 * @returns {object} 归一化后的字段
 */
function validateDefinition(payload, originalCode = '') {
  if (!payload || typeof payload !== 'object') throw new Error('请求体不能为空');
  const code = String(payload.code || originalCode || '').trim();
  if (!/^[a-z][a-z0-9_.-]{1,63}$/.test(code)) {
    throw new Error('事件码格式不合法：小写字母开头，只能含小写字母、数字、点、下划线和短横线，长度 2-64');
  }
  const label = String(payload.label || '').trim();
  if (!label) throw new Error('事件名称不能为空');

  const category = String(payload.category || '其他').trim() || '其他';
  if (category.length > 64) throw new Error('事件分类不能超过 64 字');

  const trigger = String(payload.trigger || 'auto');
  if (!['auto', 'manual'].includes(trigger)) throw new Error('触发方式只能是 auto 或 manual');

  const tier = String(payload.tier || 'normal');
  if (!['normal', 'critical', 'popup'].includes(tier)) throw new Error('送达等级不合法');

  const rawChannels = Array.isArray(payload.defaultChannels) ? payload.defaultChannels : [];
  const defaultChannels = [...new Set(rawChannels.map(String))];
  const unknownChannels = defaultChannels.filter(id => !NOTICE_CHANNEL_IDS.includes(id));
  if (unknownChannels.length) throw new Error(`未知渠道: ${unknownChannels.join('、')}`);

  const rawVariables = Array.isArray(payload.variables) ? payload.variables : [];
  const seen = new Set();
  const variables = [];
  for (const item of rawVariables) {
    if (!item || typeof item !== 'object') continue;
    const key = String(item.key || '').trim();
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) {
      throw new Error(`变量名「${key}」不合法：字母开头，只能含字母、数字、下划线`);
    }
    if (seen.has(key)) throw new Error(`变量名重复: ${key}`);
    seen.add(key);
    variables.push({
      key,
      label: String(item.label || key).slice(0, 64),
      description: String(item.description || '').slice(0, 200),
      defaultValue: String(item.defaultValue ?? '').slice(0, 200),
      example: String(item.example || '').slice(0, 200),
      required: Boolean(item.required)
    });
  }

  return {
    code,
    label: label.slice(0, 128),
    description: String(payload.description || '').slice(0, 1000),
    trigger,
    category,
    tier,
    defaultChannels,
    userConfigurable: payload.userConfigurable !== false,
    personalChannelsAllowed: payload.personalChannelsAllowed === true,
    variables,
    enabled: payload.enabled !== false,
    sortOrder: Number.isFinite(Number(payload.sortOrder)) ? Number(payload.sortOrder) : 0
  };
}

/**
 * 新建或编辑事件定义（code 存在即覆盖，内置事件也可覆盖措辞/变量/事件码）
 *
 * 任意事件编辑时都允许改码：DAO 会级联路由与个人偏好，内置事件改码由前端二次确认。
 * 🔴 内置码绑着业务代码里的 emit('user.created') / emit('user.app_authorized')，
 *    改码后业务钩子不再命中，需要同步改业务代码里的事件码。
 *
 * @param {object} payload 已校验字段
 * @param {string} [originalCode] 编辑路径里的原 code
 * @returns {Promise<object>} 生效后的事件定义
 */
async function saveDefinition(payload, originalCode = '') {
  const fields = validateDefinition(payload, originalCode);
  const original = originalCode ? String(originalCode) : '';
  if (original && fields.code !== original) {
    // 改码一律级联：路由表与个人偏好跟着走，历史投递日志的码不动（审计事实）。
    // 🔴 内置码绑着业务代码里的 emit('user.created') / emit('user.app_authorized')：
    //    前端在改内置事件码时已做二次确认，后端不再硬拦，但改后业务钩子将收不到事件。
    const dao = await getDao();
    await dao.renameCode(original, fields.code);
  }
  const dao = await getDao();
  const row = await dao.upsert({
    code: fields.code,
    label: fields.label,
    description: fields.description,
    trigger: fields.trigger,
    category: fields.category,
    tier: fields.tier,
    defaultChannels: fields.defaultChannels,
    userConfigurable: fields.userConfigurable,
    personalChannelsAllowed: fields.personalChannelsAllowed,
    variables: fields.variables,
    enabled: fields.enabled,
    sortOrder: fields.sortOrder
  });
  await ensureLoaded({ force: true });
  return rowToDefinition(row || fields);
}

/**
 * 删除事件（软删：停用 + 从清单移除）
 *
 * @param {string} code 事件码
 * @returns {Promise<{removed:boolean, restoredBuiltin:boolean}>}
 */
async function removeDefinition(code) {
  const key = String(code || '');
  const dao = await getDao();
  let row = await dao.findByCode(key);
  if (!row && BUILTIN_CODES.has(key)) {
    // 内置事件默认不在库里：删它只是"从清单隐藏"，所以要先落一条停用记录，
    // 不能像自定义事件那样要求必须先编辑过。种子定义仍留在注册表供业务触发。
    const seed = NOTICE_EVENTS.find(event => event.code === key);
    if (seed) {
      row = await dao.upsert({
        code: key,
        label: seed.label,
        description: seed.description || '',
        trigger: seed.trigger || 'auto',
        category: seed.category || '其他',
        tier: seed.tier || 'normal',
        defaultChannels: Array.isArray(seed.defaultChannels) ? seed.defaultChannels : [],
        userConfigurable: seed.userConfigurable !== false,
        personalChannelsAllowed: seed.personalChannelsAllowed === true,
        variables: Array.isArray(seed.variables) ? seed.variables : [],
        enabled: false,
        sortOrder: Number(seed.sortOrder || 0)
      });
    }
  }
  if (!row) throw new Error(`事件不存在: ${key}`);
  await dao.disable(key);
  await ensureLoaded({ force: true });
  unregisterEventDefinition(key);
  disabledCodes.add(key);
  return { removed: true, restoredBuiltin: BUILTIN_CODES.has(key) };
}

/** 恢复一个被删除的事件 */
async function restoreDefinition(code) {
  const key = String(code || '');
  const dao = await getDao();
  const changed = await dao.enable(key);
  if (!changed) throw new Error(`事件不存在: ${key}`);
  await ensureLoaded({ force: true });
  return true;
}

/**
 * 供测试用的重置（清掉内存加载标记，不碰库）
 */
function resetRegistryForTest() {
  clearDynamicEventDefinitions();
  disabledCodes.clear();
  loaded = false;
  loadingPromise = null;
}

export {
  ensureLoaded,
  listVisibleEvents,
  listAllDefinitions,
  isDisabled,
  validateDefinition,
  saveDefinition,
  removeDefinition,
  restoreDefinition,
  rowToDefinition,
  resetRegistryForTest
};

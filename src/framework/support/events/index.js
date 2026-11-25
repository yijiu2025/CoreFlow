/**
 * 通用事件总线（framework/support）
 *
 * 进程内发布/订阅，按**事件编码**挂钩子：业务侧只 `emit(code, payload)`，
 * 关心该事件的域（通知、审计……）自行 `on(code, handler)`。两边互不 import，
 * 消除 `src/app/<A>` 不得 import `src/app/<B>` 约束下的跨应用触发桥。
 *
 * 与 `framework/security/auth/audit/events.js` 的区别：那个是 auth 域专用、
 * fire-and-forget；本模块是跨域通用机制，`emit` 返回 Promise 可等待全部订阅者，
 * 便于测试与"投递完成再继续"的场景（业务侧仍可 `void emit(...)` 不等待）。
 *
 * 设计约束：
 * - 零业务依赖（只 import 日志），import 本文件无副作用；
 * - 单个订阅者抛错只记 warn，不影响其它订阅者、绝不向发布方传播
 *   —— 通知失败不得改变注册/授权主流程结果；
 * - 仅进程内存活，不持久化、不跨实例（与 auth 事件总线一致）。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */
import { createLogger } from '../log/index.js';

const log = createLogger('framework.events');

/** 事件编码 → Set<handler> */
const listeners = new Map();

/**
 * 订阅事件
 * @param {string} code 事件编码（如 'user.created'）
 * @param {(payload: object) => void|Promise<void>} handler 处理函数
 * @returns {() => void} 取消订阅函数（重复调用安全）
 */
function on(code, handler) {
  if (!code || typeof handler !== 'function') {
    throw new Error('events.on: code 与 handler 均为必填');
  }
  if (!listeners.has(code)) listeners.set(code, new Set());
  listeners.get(code).add(handler);
  return () => off(code, handler);
}

/**
 * 取消订阅
 * @param {string} code 事件编码
 * @param {Function} handler 订阅时传入的处理函数
 */
function off(code, handler) {
  const set = listeners.get(code);
  if (!set) return;
  set.delete(handler);
  if (set.size === 0) listeners.delete(code);
}

/**
 * 广播事件；等待全部订阅者完成，但订阅者异常一律吞掉
 *
 * @param {string} code 事件编码
 * @param {object} [payload] 事件数据
 * @returns {Promise<Array<{status: 'fulfilled'|'rejected', value?: any, reason?: Error}>>}
 */
async function emit(code, payload = {}) {
  const set = listeners.get(code);
  if (!set || set.size === 0) return [];

  const results = await Promise.allSettled([...set].map(handler => Promise.resolve().then(() => handler(payload))));
  for (const result of results) {
    if (result.status === 'rejected') {
      log.warn('[Events] 订阅者抛错: code=%s, err=%s', code, result.reason?.message);
    }
  }
  return results;
}

/** 某事件的订阅者数量（测试/诊断用） */
function listenerCount(code) {
  return listeners.get(code)?.size ?? 0;
}

/** 清空某事件（不传则清空全部）——仅测试用 */
function clear(code) {
  if (code) listeners.delete(code);
  else listeners.clear();
}

export { on, off, emit, listenerCount, clear };

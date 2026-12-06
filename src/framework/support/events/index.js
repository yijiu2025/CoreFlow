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
 * 🔴 除了按编码精确订阅（`on`），还提供**通配订阅**（`onAny`）。
 *    这是「新建事件码不用改通知域代码」的前提：通知域只挂一个通配订阅，
 *    凡在后台配了可自动投递路由的事件码，一律自动投递（见 notice/event-bus.service.js）。
 *    通配订阅者排在精确订阅者之后执行，且第二个入参收到事件编码本身
 *    —— 精确订阅者的签名保持 `(payload) => void` 不变，不破坏既有业务代码。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */
import { createLogger } from '../log/index.js';

const log = createLogger('framework.events');

/** 事件编码 → Set<handler> */
const listeners = new Map();

/** 通配订阅者：收到任意事件编码，签名为 `(payload, code) => void|Promise<void>` */
const anyListeners = new Set();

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
 * 通配订阅：任意事件编码都会调用本 handler
 *
 * 🔴 用途是「一次接线，以后新增事件码零改动」——通知域靠它接住管理员
 *    在后台新建的任意事件（如 `aaa.bbb`），不必为每个新码再写一个 `on`。
 *
 * 与 `on` 的区别只有两点：
 * - handler 第二个入参是事件编码（精确订阅只给 payload）；
 * - 没有单码取消语义，取消就是调用返回的函数。
 *
 * 顺序：所有精确订阅者跑完后才跑通配订阅者。万一某个码既有精确订阅又有通配订阅，
 * 通配方必须自己按编码判重（通知域用 PRECISE_EVENT_CODES 做这件事）。
 *
 * @param {(payload: object, code: string) => void|Promise<void>} handler 处理函数
 * @returns {() => void} 取消订阅函数（重复调用安全）
 */
function onAny(handler) {
  if (typeof handler !== 'function') {
    throw new Error('events.onAny: handler 为必填');
  }
  anyListeners.add(handler);
  return () => anyListeners.delete(handler);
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
  const exact = set ? [...set] : [];
  const any = [...anyListeners];
  if (exact.length === 0 && any.length === 0) return [];

  const results = await Promise.allSettled([
    ...exact.map(handler => Promise.resolve().then(() => handler(payload))),
    ...any.map(handler => Promise.resolve().then(() => handler(payload, code)))
  ]);
  for (const result of results) {
    if (result.status === 'rejected') {
      log.warn('[Events] 订阅者抛错: code=%s, err=%s', code, result.reason?.message);
    }
  }
  return results;
}

/** 某事件的订阅者数量（测试/诊断用；不含通配订阅者） */
function listenerCount(code) {
  return listeners.get(code)?.size ?? 0;
}

/** 通配订阅者数量（测试/诊断用） */
function anyListenerCount() {
  return anyListeners.size;
}

/** 清空某事件（不传则清空全部，含通配订阅）——仅测试用 */
function clear(code) {
  if (code) listeners.delete(code);
  else {
    listeners.clear();
    anyListeners.clear();
  }
}

export { on, onAny, off, emit, listenerCount, anyListenerCount, clear };

/**
 * 通用事件总线回归
 *
 * 钉住四件事：
 * 1. 按编码精确投递，互不串台；
 * 2. 一个订阅者抛错不影响其它订阅者，也不向发布方传播（通知失败不得阻断主流程）；
 * 3. emit 可等待全部订阅者完成（测试/需要确认投递结果时用）；
 * 4. 取消订阅后不再收到事件。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';

const { on, off, emit, listenerCount, clear } = await import('../../../framework/support/events/index.js');

beforeEach(() => clear());
afterEach(() => clear());

describe('events', () => {
  it('无订阅者时 emit 返回空数组，不抛错', async () => {
    await expect(emit('user.created', { userId: 1 })).resolves.toEqual([]);
  });

  it('按编码投递给全部订阅者，且不串台', async () => {
    const a = jest.fn(async () => {});
    const b = jest.fn(async () => {});
    const other = jest.fn(async () => {});
    on('user.created', a);
    on('user.created', b);
    on('user.app_authorized', other);

    const payload = { userId: 7 };
    const results = await emit('user.created', payload);

    expect(results).toHaveLength(2);
    expect(results.every(r => r.status === 'fulfilled')).toBe(true);
    expect(a).toHaveBeenCalledWith(payload);
    expect(b).toHaveBeenCalledWith(payload);
    expect(other).not.toHaveBeenCalled();
  });

  it('单个订阅者抛错只记为 rejected，其它订阅者照常执行', async () => {
    const bad = jest.fn(async () => {
      throw new Error('SMTP 挂了');
    });
    const good = jest.fn(async () => {});
    on('user.created', bad);
    on('user.created', good);

    const results = await emit('user.created', {});
    expect(results.map(r => r.status)).toEqual(['rejected', 'fulfilled']);
    expect(good).toHaveBeenCalled();
    await expect(emit('user.created', {})).resolves.toBeDefined();
  });

  it('off 取消订阅，重复取消安全', async () => {
    const handler = jest.fn(async () => {});
    const unsubscribe = on('user.created', handler);
    expect(listenerCount('user.created')).toBe(1);
    unsubscribe();
    unsubscribe();
    expect(listenerCount('user.created')).toBe(0);
    await emit('user.created', {});
    expect(handler).not.toHaveBeenCalled();
  });

  it('无效参数直接拒绝注册', () => {
    expect(() => on('', () => {})).toThrow();
    expect(() => on('code', null)).toThrow();
  });
});

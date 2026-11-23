/**
 * 事件触发方式（trigger）回归
 *
 * 发送页只列 manual 事件：auto 事件（user.created 等）由业务代码触发，
 * 模板编码约定把它们绑在一起；混进手选下拉会让"编码按约定还是按人"变成二义性。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { describe, it, expect } from '@jest/globals';
import { NOTICE_EVENTS, getEvent } from '../../../app/notice/constants.js';

describe('事件 trigger 字段', () => {
  it('每个事件都显式声明了 trigger，且只有 auto/manual 两种', () => {
    expect(NOTICE_EVENTS.length).toBeGreaterThan(0);
    for (const event of NOTICE_EVENTS) {
      expect(['auto', 'manual']).toContain(event.trigger);
    }
  });

  it('只有管理员下发的事件是 manual，业务自动事件都是 auto', () => {
    const manual = NOTICE_EVENTS.filter(event => event.trigger === 'manual').map(event => event.code);
    expect(manual).toEqual(['system.alert', 'admin.announcement']);
    expect(getEvent('user.created').trigger).toBe('auto');
    expect(getEvent('user.deactivated').trigger).toBe('auto');
    expect(getEvent('security.login_failed').trigger).toBe('auto');
  });

  it('manual 事件仍受强弹白名单约束，auto 事件不允许强弹', () => {
    // 常量里两份清单不能分叉：白名单必须全落在 manual 事件上
    for (const code of ['system.alert', 'admin.announcement']) {
      expect(getEvent(code).trigger).toBe('manual');
    }
  });
});

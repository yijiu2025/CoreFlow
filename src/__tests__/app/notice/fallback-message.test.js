/**
 * 兜底正文回归守卫
 *
 * 背景：管理员公告未配通知模板时走 `fallbackMessage`，旧版把
 * `resolveVariablesForUser` 补齐后的整个 renderPayload 序列化进 `<pre>`，
 * 导致用户看到一大坨 JSON（含邮箱 / uid / appIds），公告正文反而被淹没
 * （2027-01-02「积分到账通知」事故）。
 *
 * 契约：
 *   1. 有显式业务正文（content / body / message 等）时只展示正文；
 *   2. 标题优先用显式 title；
 *   3. 没有业务正文时，自动补齐的用户字段绝不出现在兜底 JSON 中。
 */
import { describe, expect, it } from '@jest/globals';
import { fallbackMessage } from '../../../app/notice/services/delivery.service.js';

const event = { label: '管理员公告', description: '管理员手动下发的通知，可设为全屏提醒' };

describe('通知兜底正文：不暴露用户变量 JSON', () => {
  it('显式 content 优先作为正文，标题取显式 title', () => {
    const explicit = {
      title: '积分到账通知',
      content: '已向您的账号一次性赠送 1 积分。',
      level: 'success',
      tier: 'popup',
      announcementId: 'ann_1'
    };
    const rendered = fallbackMessage(event, { ...explicit, username: 'admin', email: 'a@b.com', uid: 'u-1' }, explicit);
    expect(rendered.subject).toBe('积分到账通知');
    expect(rendered.body).toContain('已向您的账号一次性赠送 1 积分。');
    expect(rendered.body).not.toContain('<pre');
    expect(rendered.body).not.toContain('a@b.com');
    expect(rendered.body).not.toContain('ann_1');
  });

  it('没有业务正文时也不泄露自动补齐的用户字段', () => {
    const explicit = { reason: '设备异常' };
    const rendered = fallbackMessage(
      event,
      { ...explicit, username: 'admin', email: 'a@b.com', uid: 'u-1', appIds: ['GLOBAL'] },
      explicit
    );
    expect(rendered.subject).toBe('[管理员公告]');
    expect(rendered.body).toContain('设备异常');
    expect(rendered.body).not.toContain('a@b.com');
    expect(rendered.body).not.toContain('u-1');
    expect(rendered.body).not.toContain('appIds');
  });
});

/**
 * 个人渠道绑定服务：白名单 / URL 校验 / 加密存储 / 掩码回显
 *
 * DAO 换成内存桩，直接断言写入的 target 是密文、读出的 targetMasked 只含尾号，
 * 且越权渠道与私网地址会被拒绝。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
process.env.APP_SECRET = 'notice-test-app-secret-0123456789-abcdefghijklmnop';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = { rows: [], removed: [] };

jest.unstable_mockModule('../../../framework/support/log/index.js', () => ({
  default: { info() {}, warn() {}, error() {} }
}));

jest.unstable_mockModule('../../../app/notice/dao/user-channel.dao.js', () => ({
  default: {
    listByUser: async userId => state.rows.filter(row => row.userId === userId),
    listByUserIds: async ids => state.rows.filter(row => ids.includes(row.userId)),
    findByUserAndChannel: async (userId, channel) =>
      state.rows.find(row => row.userId === userId && row.channel === channel) || null,
    upsertBinding: async payload => {
      let row = state.rows.find(item => item.userId === payload.userId && item.channel === payload.channel);
      if (row) Object.assign(row, payload);
      else {
        row = { id: state.rows.length + 1, ...payload };
        state.rows.push(row);
      }
      return row;
    },
    setEnabled: async (userId, channel, enabled) => {
      const row = state.rows.find(item => item.userId === userId && item.channel === channel);
      if (!row) return null;
      row.enabled = Boolean(enabled);
      return row;
    },
    removeByUserAndChannel: async (userId, channel) => {
      const before = state.rows.length;
      state.rows = state.rows.filter(row => !(row.userId === userId && row.channel === channel));
      state.removed.push({ userId, channel });
      return before - state.rows.length;
    }
  }
}));

const service = await import('../../../app/notice/services/user-channel.service.js');
const { decryptSecret } = await import('../../../framework/security/crypto/symmetric.js');

const URL = 'https://open.feishu.cn/open-apis/bot/v2/hook/abc';

beforeEach(() => {
  state.rows = [];
  state.removed = [];
  delete process.env.NOTICE_WEBHOOK_ALLOW_PRIVATE;
});

describe('保存绑定', () => {
  it('只接受 constants.js 标记 personalBinding 的渠道', async () => {
    await expect(service.saveBinding(1, { channel: 'email', label: '邮件', target: URL })).rejects.toThrow(
      '不支持个人绑定'
    );
  });

  it('target 必须是合法公网 http(s)；私网地址默认拒绝', async () => {
    await expect(
      service.saveBinding(1, { channel: 'feishu', label: '机器人', target: 'javascript:alert(1)' })
    ).rejects.toThrow('http(s)');
    await expect(
      service.saveBinding(1, { channel: 'feishu', label: '机器人', target: 'http://127.0.0.1:8080/hook' })
    ).rejects.toThrow('http(s)');
    process.env.NOTICE_WEBHOOK_ALLOW_PRIVATE = '1';
    await expect(
      service.saveBinding(1, { channel: 'feishu', label: '机器人', target: 'http://127.0.0.1:8080/hook' })
    ).resolves.toMatchObject({ channel: 'feishu' });
  });

  it('写入的是密文，回显只有掩码，configured 恒为 true', async () => {
    const row = await service.saveBinding(1, { channel: 'feishu', label: '我的机器人', target: URL });
    expect(state.rows).toHaveLength(1);
    expect(state.rows[0].target).not.toBe(URL);
    expect(state.rows[0].target).toMatch(/^v2:/);
    expect(decryptSecret(state.rows[0].target)).toBe(URL);
    expect(row).toMatchObject({ channel: 'feishu', label: '我的机器人', enabled: true, configured: true });
    expect(row.targetMasked).toBe('****' + URL.slice(-4));
    expect(row).not.toHaveProperty('target');
  });

  it('同一用户同一渠道重复保存走更新，不产生第二条绑定', async () => {
    await service.saveBinding(1, { channel: 'webhook', label: '旧名字', target: URL });
    await service.saveBinding(1, { channel: 'webhook', label: '新名字', target: URL });
    expect(state.rows).toHaveLength(1);
    expect(state.rows[0].label).toBe('新名字');
  });
});

describe('读取与删除', () => {
  it('listBindings 只返回掩码且按 userId 过滤', async () => {
    await service.saveBinding(1, { channel: 'feishu', label: 'A', target: URL });
    await service.saveBinding(2, { channel: 'feishu', label: 'B', target: URL });
    const { rows } = await service.listBindings(1);
    expect(rows).toHaveLength(1);
    expect(rows[0].label).toBe('A');
    expect(rows[0].targetMasked).not.toContain('open.feishu.cn');
  });

  it('deleteBinding 带 userId 条件删除自己的绑定', async () => {
    await service.saveBinding(1, { channel: 'feishu', label: 'A', target: URL });
    expect(await service.deleteBinding(2, 'feishu')).toBe(0);
    expect(await service.deleteBinding(1, 'feishu')).toBe(1);
    expect(state.rows).toHaveLength(0);
    expect(state.removed).toEqual([
      { userId: 2, channel: 'feishu' },
      { userId: 1, channel: 'feishu' }
    ]);
  });

  it('setEnabled 只改自己的绑定，未绑定时明确报错', async () => {
    await service.saveBinding(1, { channel: 'feishu', label: 'A', target: URL });
    expect(await service.setEnabled(1, 'feishu', false)).toMatchObject({ enabled: false });
    expect(state.rows[0].enabled).toBe(false);
    await expect(service.setEnabled(2, 'feishu', true)).rejects.toThrow('尚未绑定');
    await expect(service.setEnabled(1, 'email', true)).rejects.toThrow('不支持个人绑定');
  });
});

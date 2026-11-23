/**
 * DAO 层多语言回落：先查目标语言，没命中再查 zh-CN
 *
 * 这条顺序只能在这里测 —— service 层看到的是"DAO 给了模板"还是"没给"，
 * 看不到 DAO 内部查了几次、按什么顺序查。顺序写反的症状是英文用户拿到中文模板，
 * 而且不报错。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = { calls: [] };

jest.unstable_mockModule('../../../framework/persistence/db/index.js', () => ({
  getModel: name => {
    if (name !== 'notice.NoticeTemplate') return {};
    return {
      findOne: async ({ where }) => {
        state.calls.push({ language: where.language, status: where.status });
        if (where.language === 'zh-CN') {
          return {
            get: () => ({
              id: 1,
              code: 'user.created',
              channel: 'email',
              language: 'zh-CN',
              body: '你好',
              format: 'text',
              variableDefs: []
            })
          };
        }
        return null;
      }
    };
  }
}));

const dao = (await import('../../../app/notice/dao/notice-center.dao.js')).default;

beforeEach(() => {
  state.calls = [];
});

describe('模板语言回落', () => {
  it('目标语言未命中时按 zh-CN 再查一次，且只认已发布模板', async () => {
    const found = await dao.findEnabledTemplate('user.created', 'email', 'en-US');
    expect(state.calls).toEqual([
      { language: 'en-US', status: 'published' },
      { language: 'zh-CN', status: 'published' }
    ]);
    expect(found.get({ plain: true }).body).toBe('你好');
  });

  it('中文请求只查一次，不产生多余往返', async () => {
    await dao.findEnabledTemplate('user.created', 'email', 'zh-CN');
    expect(state.calls).toEqual([{ language: 'zh-CN', status: 'published' }]);
  });
});

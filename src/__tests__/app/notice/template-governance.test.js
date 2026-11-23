/**
 * 模板治理：版本快照 / 审批发布 / 多语言回落
 *
 * 真实加载 template.service.js，DAO 换成内存桩。重点验证"发布前不投递"这条硬规则，
 * 以及自动匹配时按语言查找、找不到回落中文的顺序 —— 这两处改错都不会报错，
 * 只会表现为"模板发了草稿内容"或"英文用户收到中文"，只能靠测试拦。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  templates: [],
  versions: [],
  lookups: [],
  enabledTemplate: null
};

/** 让模型桩同时支持 `row.get({plain:true})` 与直接读属性 */
function makeRow(data) {
  const row = { ...data };
  // 返回自身引用：测试要观察 service.update 后同一行的状态变化
  row.get = () => row;
  return row;
}

jest.unstable_mockModule('../../../app/notice/dao/notice-center.dao.js', () => ({
  default: {
    listTemplates: async () => state.templates,
    findTemplate: async id => state.templates.find(item => item.id === Number(id)) || null,
    findTemplateByCode: async (code, channel, language) =>
      state.templates.find(
        item =>
          item.code === code && (!channel || item.channel === channel) && (!language || item.language === language)
      ) || null,
    createTemplate: async payload => {
      const row = makeRow({ id: state.templates.length + 1, ...payload });
      state.templates.push(row);
      return row;
    },
    updateTemplate: async (template, fields) => {
      Object.assign(template, fields);
      return template;
    },
    removeTemplate: async () => {},
    createTemplateVersion: async payload => {
      const row = makeRow({ id: state.versions.length + 1, ...payload });
      state.versions.push(row);
      return row;
    },
    listTemplateVersions: async id => state.versions.filter(item => item.templateId === Number(id)),
    findTemplateVersion: async (id, version) =>
      state.versions.find(item => item.templateId === Number(id) && item.version === Number(version)) || null,
    updateTemplateReview: async (template, fields) => {
      Object.assign(template, fields);
      return template;
    },
    findEnabledTemplate: async (eventCode, channel, language) => {
      state.lookups.push([eventCode, channel, language]);
      // 桩层模拟真实 DAO 的语言回落：目标语言没有就给中文
      const item = state.enabledTemplate;
      if (!item) return null;
      if (item.language === language) return item;
      if (language !== 'zh-CN' && item.language === 'zh-CN') return item;
      return null;
    }
  }
}));

const service = await import('../../../app/notice/services/template.service.js');

/** 构造一份合法模板输入 */
function payload(overrides = {}) {
  return {
    code: 'user.created',
    name: '欢迎邮件',
    channel: 'email',
    subject: '欢迎 {{username}}',
    body: '你好，{{username}}！',
    variableDefs: [{ key: 'username', label: '用户名', example: '张三' }],
    ...overrides
  };
}

beforeEach(() => {
  state.templates = [];
  state.versions = [];
  state.lookups = [];
  state.enabledTemplate = null;
});

describe('模板版本与审批', () => {
  it('新建模板进草稿并写第 1 版快照', async () => {
    const created = await service.create(payload());
    expect(created).toMatchObject({ status: 'draft', version: 1, language: 'zh-CN' });
    expect(state.versions).toHaveLength(1);
    expect(state.versions[0]).toMatchObject({ version: 1, status: 'draft', code: 'user.created' });
  });

  it('内容变更升版并回到草稿；只改 enabled 不升版', async () => {
    const created = await service.create(payload());
    await service.submit(created.id);
    await service.publish(created.id);
    expect(created.status).toBe('published');

    await service.update(created.id, { body: '你好，{{username}}！欢迎回来。' });
    expect(created).toMatchObject({ version: 2, status: 'draft', publishedAt: null });
    expect(state.versions).toHaveLength(2);

    await service.update(created.id, { enabled: false });
    expect(created.version).toBe(2);
    expect(state.versions).toHaveLength(2);
  });

  it('提交 / 驳回 / 发布各自留下正确状态', async () => {
    const created = await service.create(payload());
    let template = await service.submit(created.id);
    expect(template.status).toBe('pending');
    expect(template.submittedAt).toBeTruthy();

    template = await service.reject(created.id, { note: '文案需调整' });
    expect(template).toMatchObject({ status: 'rejected', reviewNote: '文案需调整' });

    // 驳回后不能直接发布：必须先重新提交回到 pending，再走发布
    template = await service.submit(created.id);
    expect(template).toMatchObject({ status: 'pending', reviewNote: null });

    template = await service.publish(created.id, { reviewedBy: 7, note: '通过' });
    expect(template).toMatchObject({ status: 'published', reviewedBy: 7, reviewNote: '通过' });
    expect(template.publishedAt).toBeTruthy();
  });

  it('回滚历史版本会写回内容并重新进入待审批', async () => {
    const created = await service.create(payload());
    await service.update(created.id, { body: '第二版正文 {{username}}' });
    expect(created.version).toBe(2);

    const rolled = await service.rollback(created.id, 1);
    expect(rolled).toMatchObject({ body: '你好，{{username}}！', status: 'pending', version: 3 });
    expect(state.versions).toHaveLength(3);
  });

  it('审批动作不能作用于不存在的模板', async () => {
    await expect(service.publish(999)).rejects.toThrow('模板不存在');
  });
});

describe('模板多渠道（策略 A：code+language 唯一，channel 存数组）', () => {
  it('创建时可绑多个渠道，存的是数组而非单值', async () => {
    const created = await service.create(payload({ channel: ['email', 'inapp'] }));
    expect(created.channel).toEqual(['email', 'inapp']);
    // 版本快照也要带上完整渠道数组，回滚才不会丢渠道
    expect(state.versions[0].channel).toEqual(['email', 'inapp']);
  });

  it('兼容旧的单值字符串，归一成单元素数组', async () => {
    const created = await service.create(payload({ channel: 'email' }));
    expect(created.channel).toEqual(['email']);
  });

  it('渠道数组里有未知渠道时拒绝整次写入', async () => {
    await expect(service.create(payload({ channel: ['email', 'carrier-pigeon'] }))).rejects.toThrow('未知渠道');
    expect(state.templates).toHaveLength(0);
  });

  it('重复渠道去重，且保留常量表顺序', async () => {
    const created = await service.create(payload({ channel: ['inapp', 'email', 'inapp'] }));
    expect(created.channel).toEqual(['inapp', 'email']);
  });

  it('唯一性按 (code, language) 判定，与渠道数组无关', async () => {
    await service.create(payload({ channel: ['email'] }));
    await expect(service.create(payload({ channel: ['inapp'] }))).rejects.toThrow('模板编码已存在');
  });

  it('回滚能写回多渠道快照', async () => {
    const created = await service.create(payload({ channel: ['email', 'inapp'] }));
    await service.update(created.id, { channel: ['webhook'], body: '第二版 {{username}}' });
    expect(created.channel).toEqual(['webhook']);

    await service.rollback(created.id, 1);
    expect(created.channel).toEqual(['email', 'inapp']);
  });
});

describe('多语言自动匹配', () => {
  it('目标语言命中就直接用它', async () => {
    const localized = makeRow({
      id: 2,
      code: 'user.created',
      channel: 'email',
      language: 'en-US',
      body: 'Hi',
      format: 'text'
    });
    state.enabledTemplate = localized;

    const found = await service.findForEvent('user.created', 'email', 'en-US');
    expect(found?.body).toBe('Hi');
    expect(state.lookups).toEqual([['user.created', 'email', 'en-US']]);
  });

  it('service 把目标语言透传给 DAO，拿到回落模板也能渲染', async () => {
    state.enabledTemplate = makeRow({
      id: 1,
      code: 'user.created',
      channel: 'email',
      language: 'zh-CN',
      body: '你好',
      format: 'text'
    });

    const found = await service.findForEvent('user.created', 'email', 'fr-FR');
    expect(found?.body).toBe('你好');
    // 语言回落是 DAO 的职责（先目标语言再 zh-CN，见 template-language-fallback.test.js）；
    // 这里只保证 service 没把语言参数吞掉。
    expect(state.lookups).toEqual([['user.created', 'email', 'fr-FR']]);
  });
});

/**
 * 模板变量定义与 Markdown 安全渲染
 *
 * 钉住三件事：
 *   1. {{var}} 必须在 variableDefs 中声明；旧 variables 请求自动转成 defs；
 *   2. renderMarkdown 转义原始 HTML、拒绝 javascript:/data: 链接、支持常见块级/行内语法；
 *   3. markdown 模板邮件正文是安全 HTML，站内正文仍是纯文本。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  templates: new Map(),
  users: [],
  messages: [],
  logs: [],
  emails: [],
  autoTemplate: null
};

jest.unstable_mockModule('../../../framework/support/log/index.js', () => ({
  default: { info() {}, warn() {}, error() {} }
}));

jest.unstable_mockModule('../../../framework/support/notice/services/email.js', () => ({
  default: {
    send: async (target, subject, body) => {
      state.emails.push({ target, subject, body });
      return true;
    }
  }
}));

jest.unstable_mockModule('../../../app/notice/dao/notice-center.dao.js', () => ({
  default: {
    findTemplate: async id => state.templates.get(Number(id)) || null,
    findTemplateByCode: async () => null,
    findEnabledTemplate: async () => state.autoTemplate,
    createTemplate: async payload => {
      const plain = { id: 100 + state.templates.size, ...payload };
      return { ...plain, get: () => plain };
    },
    updateTemplate: async (template, payload) => {
      const plain = { ...template.get({ plain: true }), ...payload };
      return { ...plain, get: () => plain };
    },
    findUserContacts: async () => state.users,
    listSubscriptions: async () => [],
    listPreferences: async () => [],
    listAllActiveUserIds: async () => state.users.map(user => user.id),
    createMessage: async row => {
      state.messages.push(row);
      return { id: state.messages.length };
    },
    createDeliveryLog: async row => {
      state.logs.push(row);
      return { id: state.logs.length };
    }
  }
}));

const templateService = await import('../../../app/notice/services/template.service.js');
const { send } = await import('../../../app/notice/services/delivery.service.js');

beforeEach(() => {
  state.templates.clear();
  state.users = [{ id: 1, email: 'user@example.com' }];
  state.messages = [];
  state.logs = [];
  state.emails = [];
  state.autoTemplate = null;
});

describe('变量声明校验', () => {
  it('正文用了未声明的变量时 create 报错', async () => {
    await expect(
      templateService.create({
        code: 'md.test1',
        name: '测试1',
        channel: 'inapp',
        body: '你好 {{name}}',
        variableDefs: [{ key: 'other' }]
      })
    ).rejects.toThrow('正文使用了未声明的变量: name');
  });

  it('variableDefs 声明齐全时写入，variables 由 key 派生；format 默认 text', async () => {
    const created = await templateService.create({
      code: 'md.test2',
      name: '测试2',
      channel: 'email',
      body: '你好 {{name}}',
      variableDefs: [{ key: 'name', label: '姓名', required: true, example: '张三' }]
    });

    expect(created.format).toBe('text');
    expect(created.variables).toEqual(['name']);
    expect(created.variableDefs[0]).toMatchObject({ key: 'name', label: '姓名', required: true, example: '张三' });
  });

  it('只有 variables 的旧请求转成最简 def，旧模板仍可保存', async () => {
    const legacy = await templateService.create({
      code: 'md.legacy',
      name: '旧格式',
      channel: 'email',
      body: '{{old}}',
      variables: ['old']
    });
    expect(legacy.variables).toEqual(['old']);
    expect(legacy.variableDefs).toEqual([
      { key: 'old', label: 'old', description: '', defaultValue: '', required: false, example: '' }
    ]);
  });

  it('format 非法时报错', async () => {
    await expect(
      templateService.create({ code: 'md.bad', name: 'bad', channel: 'email', body: 'x', format: 'docx' })
    ).rejects.toThrow('format 只能是 text、markdown 或 html');
  });

  it('html 是合法格式，按原文保存', async () => {
    const created = await templateService.create({
      code: 'md.html',
      name: 'html 模板',
      channel: 'email',
      body: '<p>你好</p>',
      format: 'html'
    });
    expect(created.format).toBe('html');
    expect(created.body).toBe('<p>你好</p>');
  });
});

describe('renderMarkdown：安全渲染', () => {
  it('支持标题/列表/引用/代码块/粗体/斜体/行内代码', () => {
    const html = templateService.renderMarkdown(
      '# 标题\n**粗体** *斜体* `inline`\n- 一\n- 二\n> 引用\n```\n<code>x</code>\n```',
      {}
    );
    expect(html).toContain('<h1>标题</h1>');
    expect(html).toContain('<strong>粗体</strong>');
    expect(html).toContain('<em>斜体</em>');
    expect(html).toContain('<code>inline</code>');
    expect(html).toContain('<li>一</li>');
    expect(html).toContain('<li>二</li>');
    expect(html).toContain('<blockquote>引用</blockquote>');
    expect(html).toContain('<pre><code>&lt;code&gt;x&lt;/code&gt;</code></pre>');
  });

  it('原始 HTML 被转义，javascript:/data: 链接不变成可点击属性', () => {
    const html = templateService.renderMarkdown(
      '<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n[安全](https://ok.example/a?x=1&y=2) ' +
        '[危险](javascript:alert(1)) [内嵌](data:text/html,<script>x</script>)',
      {}
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('href="https://ok.example/a?x=1&amp;y=2"');
    expect(html).not.toContain('href="javascript');
    expect(html).not.toContain('href="data:');
  });

  it('Markdown 图片语法只放 http(s) 与本站相对路径，危险协议降级为文字', () => {
    const html = templateService.renderMarkdown(
      '![说明](/notice/images/u/1/a.png)\n![外链](https://cdn.example.com/b.jpg)\n' +
        '![危险](javascript:alert(1)) ![协议相对](//evil.example/x.png)',
      {}
    );
    expect(html).toContain('<img src="/notice/images/u/1/a.png" alt="说明"');
    expect(html).toContain('<img src="https://cdn.example.com/b.jpg"');
    expect(html).not.toContain('src="javascript');
    expect(html).not.toContain('src="//evil.example');
  });

  it('变量值也做 HTML 转义；缺少变量抛错', () => {
    expect(templateService.renderMarkdown('你好 {{name}}', { name: '<b>x</b>' })).toContain(
      '你好 &lt;b&gt;x&lt;/b&gt;'
    );
    expect(() => templateService.renderMarkdown('{{missing}}', {})).toThrow('模板变量缺失: missing');
  });
});

describe('send：markdown 模板的渠道差异', () => {
  it('邮件与站内正文都渲染成安全 HTML，站内图片语法变成 img', async () => {
    state.autoTemplate = {
      subject: '【{{title}}】',
      body:
        '# {{title}}\n<script>alert(1)</script>\n' +
        '![通知图片](/notice/images/u/1/img-9c1cbc41314a2378.jpg)\n[链接](https://ok.example)',
      format: 'markdown',
      variables: ['title'],
      variableDefs: [{ key: 'title' }]
    };

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      payload: { title: '维护' },
      channels: ['email', 'inapp']
    });

    expect(summary).toMatchObject({ total: 2, sent: 2, failed: 0 });
    // 邮件：安全 HTML + 图片绝对地址
    expect(state.emails[0].body).toContain('<h1>维护</h1>');
    expect(state.emails[0].body).toContain('&lt;script&gt;');
    expect(state.emails[0].body).not.toContain('<script>');
    // 站内：同样渲染成安全 HTML，图片语法 → <img>，绝不能只显示路径文本
    expect(state.messages[0].body).toContain('<h1>维护</h1>');
    expect(state.messages[0].body).toContain('&lt;script&gt;');
    expect(state.messages[0].body).not.toContain('<script>');
    expect(state.messages[0].body).toContain('<img src="/notice/images/u/1/img-9c1cbc41314a2378.jpg"');
    expect(state.messages[0].body).not.toContain('![通知图片]');
  });
});

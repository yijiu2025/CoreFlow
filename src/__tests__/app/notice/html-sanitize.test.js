/**
 * HTML 白名单清洗器回归测试
 *
 * 判据：真实加载清洗函数，逐条验证「安全标签保留 / 危险内容剔除」。
 * 与前端 notice-html.ts 的规则必须一致，改规则时两个测试都要跟着动。
 */
import { describe, it, expect } from '@jest/globals';

const { sanitizeNoticeHtml, isSafeUrl } = await import('../../../app/notice/utils/html-sanitize.js');

describe('sanitizeNoticeHtml', () => {
  it('保留白名单标签与属性，链接自动补 rel', () => {
    const html = '<h2>标题</h2><p>你好 <strong>张三</strong><a href="https://example.com">链接</a></p>';
    const out = sanitizeNoticeHtml(html);
    expect(out).toContain('<h2>标题</h2>');
    expect(out).toContain('<strong>张三</strong>');
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('rel="noopener noreferrer"');
  });

  it('整块删除 script/style/iframe 及其内容', () => {
    const html = '<p>正常</p><script>alert(1)</script><style>body{display:none}</style><iframe src="x"></iframe>';
    const out = sanitizeNoticeHtml(html);
    expect(out).toContain('<p>正常</p>');
    expect(out).not.toContain('alert(1)');
    expect(out).not.toContain('display:none');
    expect(out).not.toContain('<iframe');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('<style');
  });

  it('剔除所有 on* 事件属性', () => {
    const html = '<img src="https://x.com/a.png" onerror="alert(1)" onload="hack()" alt="图" />';
    const out = sanitizeNoticeHtml(html);
    expect(out).toContain('src="https://x.com/a.png"');
    expect(out).toContain('alt="图"');
    expect(out).not.toMatch(/on(error|load|click)/i);
  });

  it('拒绝 javascript/data 协议，含 HTML 实体编码绕过', () => {
    expect(sanitizeNoticeHtml('<a href="javascript:alert(1)">x</a>')).not.toContain('javascript:');
    expect(sanitizeNoticeHtml('<a href="java&#115;cript:alert(1)">x</a>')).not.toContain('javascript:');
    expect(sanitizeNoticeHtml('<img src="data:text/html;base64,xxx" />')).not.toContain('data:');
    expect(isSafeUrl('https://example.com')).toBe(true);
    expect(isSafeUrl('/relative/path')).toBe(true);
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
  });

  it('非白名单标签转义成可见文本，不执行', () => {
    const out = sanitizeNoticeHtml('<custom-tag onclick="x">保留文本</custom-tag>');
    expect(out).not.toContain('<custom-tag');
    expect(out).toContain('保留文本');
    expect(out).toContain('&lt;custom-tag');
  });

  it('删除 HTML 注释，避免注释里的标签被当成真标签', () => {
    const out = sanitizeNoticeHtml('<!-- <img onerror=x> --><p>正文</p>');
    expect(out).not.toContain('<!--');
    expect(out).not.toContain('onerror');
    expect(out).toContain('<p>正文</p>');
  });

  it('自闭合标签不生成非法闭合标签', () => {
    const out = sanitizeNoticeHtml('A<br/>B<img src="https://x.com/a.png"/>C');
    expect(out).toContain('A<br>B');
    expect(out).not.toContain('</br>');
    expect(out).not.toContain('</img>');
  });

  it('完整 HTML 文档只取 body 内容，结构标签不变成可见文本', () => {
    const html =
      '<!DOCTYPE html><html><head><style>p{color:red}</style></head><body><h1>标题</h1><p>你好</p></body></html>';
    const out = sanitizeNoticeHtml(html);
    expect(out).toContain('<h1>标题</h1>');
    expect(out).toContain('<p>你好</p>');
    expect(out).not.toContain('&lt;html&gt;');
    expect(out).not.toContain('&lt;body&gt;');
    expect(out).not.toContain('DOCTYPE');
    expect(out).not.toContain('color:red');
  });

  it('html 外壳但没有 body 标签时剥掉 doctype/head/html', () => {
    const out = sanitizeNoticeHtml('<html><head><title>t</title></head><p>正文</p></html>');
    expect(out).toContain('<p>正文</p>');
    expect(out).not.toContain('&lt;html&gt;');
    expect(out).not.toContain('&lt;title&gt;');
  });

  it('常见安全语义标签保留，预览与站内投递一致', () => {
    const out = sanitizeNoticeHtml(
      '<section><article><header>抬头</header><main>正文</main><footer>落款</footer></article></section>'
    );
    expect(out).toContain('<section>');
    expect(out).toContain('<article>');
    expect(out).toContain('<header>抬头</header>');
    expect(out).toContain('<main>正文</main>');
    expect(out).toContain('<footer>落款</footer>');
  });
});

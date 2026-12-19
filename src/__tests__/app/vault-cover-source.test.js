/**
 * 条目封面描述 `describeCoverFile` 单测
 *
 * 覆盖四种封面形态：普通图片 / `.url` 外链 URL / 历史被包成 HTML 的 URL / 真实自包含 HTML。
 * 真实加载被测模块；文本读取通过第三参数注入，不碰磁盘。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { describe, expect, it } from '@jest/globals';
import { describeCoverFile, unwrapCoverImageHtml } from '../../app/vault/services/cover-source.js';

const WRAPPER_STYLE =
  '<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b1020}img{width:100%;height:100%;object-fit:cover;display:block}</style>';

describe('describeCoverFile', () => {
  it('普通图片 → 同源文件流地址', async () => {
    const cover = await describeCoverFile({ role: 'cover', mime: 'image/png', name: 'cover.png' }, 'AbC123xyz');
    expect(cover).toEqual({
      role: 'cover',
      isHtml: false,
      url: '/api/vault/v1/items/AbC123xyz/files/cover'
    });
  });

  it('.url / text/uri-list → 读出外链 URL，isHtml=false', async () => {
    const url = 'https://x.test/a.jpg';
    const cover = await describeCoverFile(
      { role: 'cover', mime: 'text/uri-list', name: 'cover.url' },
      'AbC123xyz',
      async () => `${url}\n`
    );
    expect(cover).toEqual({ role: 'cover', isHtml: false, url });
  });

  it('.url 内容不是合法 http(s) 地址 → url 为 null', async () => {
    const cover = await describeCoverFile(
      { role: 'cover', mime: 'text/uri-list', name: 'cover.url' },
      'AbC123xyz',
      async () => 'javascript:alert(1)'
    );
    expect(cover).toEqual({ role: 'cover', isHtml: false, url: null });
  });

  it('历史「URL 包成 HTML」→ 还原为外链 URL，不再当 HTML', async () => {
    const url = 'https://x.test/legacy.jpg';
    const cover = await describeCoverFile(
      { role: 'cover', mime: 'text/html', name: 'cover.html' },
      'AbC123xyz',
      async () => `${WRAPPER_STYLE}<img src="${url}" alt="">`
    );
    expect(cover).toEqual({ role: 'cover', isHtml: false, url });
    expect(unwrapCoverImageHtml(`${WRAPPER_STYLE}<img src="${url}" alt="">`)).toBe(url);
  });

  it('真实自包含 HTML → isHtml=true，url=null', async () => {
    const html = '<style>.x{color:red}</style><div class="x">hi</div>';
    const cover = await describeCoverFile(
      { role: 'cover', mime: 'text/html', name: 'cover.html' },
      'AbC123xyz',
      async () => html
    );
    expect(cover).toEqual({ role: 'cover', isHtml: true, url: null });
    expect(unwrapCoverImageHtml(html)).toBe('');
  });

  it('HTML 文本读取失败 → 仍按 HTML 描述，不抛错', async () => {
    const cover = await describeCoverFile(
      { role: 'cover', mime: 'text/html', name: 'cover.html' },
      'AbC123xyz',
      async () => null
    );
    expect(cover).toEqual({ role: 'cover', isHtml: true, url: null });
  });
});

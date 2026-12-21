/**
 * 藏宝阁文件 MIME 嗅探单测（重点：自包含 HTML 片段 / 封面预设不再被判 text/plain）
 *
 * 回归背景（2026-12-18）：`COVER_PRESETS` 与 `coverImageHtml()` 产出的封面是
 * `<style>…</style><div…>` 这类片段，没有 `<!doctype html>` / `<html>`。
 * 旧 `sniffTextMime()` 只认 `<html>` 开头 → 封面落库 `text/plain` + `.txt`，
 * 下载按纯文本 inline 显示整段源码（用户看到「封面乱码」）。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { describe, expect, it } from '@jest/globals';
import { sniffMime, extForMime, assertMimeForRole } from '../../app/vault/utils/mime.js';

/** @param {string} text 文本内容 */
const buf = text => Buffer.from(text, 'utf8');

describe('sniffMime · 自包含 HTML 片段', () => {
  it('封面预设以 <style> 开头 → text/html，扩展名 .html', () => {
    const html = '<style>html,body{margin:0;height:100%}</style><div class="o"></div>';
    expect(sniffMime(buf(html))).toBe('text/html');
    expect(extForMime('text/html')).toBe('.html');
  });

  it('coverImageHtml 以 <style>…<img> 开头 → text/html', () => {
    const html = '<style>html,body{margin:0}</style><img src="https://x.test/a.png" alt="">';
    expect(sniffMime(buf(html))).toBe('text/html');
  });

  it('注释开头的 HTML 片段 → text/html', () => {
    expect(sniffMime(buf('<!-- cover --><div>hi</div>'))).toBe('text/html');
  });

  it('标准整页 HTML 仍是 text/html', () => {
    expect(sniffMime(buf('<!DOCTYPE html><html><body></body></html>'))).toBe('text/html');
  });

  it('SVG 仍判 image/svg+xml（不被 HTML 片段规则抢走）', () => {
    expect(sniffMime(buf('<svg xmlns="http://www.w3.org/2000/svg"><circle/></svg>'))).toBe('image/svg+xml');
  });

  it('纯文本 / JSON 不受影响', () => {
    expect(sniffMime(buf('just some plain text'))).toBe('text/plain');
    expect(sniffMime(buf('{"a":1}'))).toBe('application/json');
    // 普通 XML 根标签不在 HTML 片段白名单里
    expect(sniffMime(buf('<rss><channel></channel></rss>'))).toBe('text/plain');
  });

  it('封面 role 的 * 白名单放行 text/html', () => {
    expect(assertMimeForRole('cover', 'text/html', ['*']).ok).toBe(true);
  });
});

describe('assertMimeForRole · 类型级通配（image/* 等）', () => {
  it('image/* 放行各类图片（media-block 图片槽）', () => {
    for (const mime of ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml']) {
      expect(assertMimeForRole('image', mime, ['image/*']).ok).toBe(true);
    }
  });

  it('video/* 放行视频、拒绝图片（media-block 视频槽）', () => {
    expect(assertMimeForRole('video', 'video/mp4', ['video/*']).ok).toBe(true);
    expect(assertMimeForRole('video', 'video/webm', ['video/*']).ok).toBe(true);
    expect(assertMimeForRole('video', 'image/png', ['video/*']).ok).toBe(false);
  });

  it('精确 MIME 仍只精确/前缀匹配，image/* 不吞 text/html', () => {
    expect(assertMimeForRole('image', 'text/html', ['image/*']).ok).toBe(false);
    expect(assertMimeForRole('html', 'text/html', ['text/html']).ok).toBe(true);
  });
});

describe('sniffMime · 图片 URL 封面（text/uri-list）', () => {
  it('整段就是一个 http(s) 图片地址 → text/uri-list，扩展名 .url', () => {
    const url = 'https://wx4.sinaimg.cn/mw690/73f7ce81ly1i89d4y8q3wj20kg10c0vu.jpg';
    expect(sniffMime(buf(url))).toBe('text/uri-list');
    expect(extForMime('text/uri-list')).toBe('.url');
  });

  it('前后带空白/换行的单个 URL 仍按 URL 识别', () => {
    expect(sniffMime(buf('  https://x.test/a.png\n'))).toBe('text/uri-list');
  });

  it('URL 再被包成 HTML（历史保存链路）仍判 text/html —— 兼容识别交给 cover-source', () => {
    const wrapped =
      '<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b1020}img{width:100%;height:100%;object-fit:cover;display:block}</style><img src="https://x.test/a.png" alt="">';
    expect(sniffMime(buf(wrapped))).toBe('text/html');
  });

  it('含空白/多行的文本不是 URL 文件；javascript: 地址也不认', () => {
    expect(sniffMime(buf('https://x.test/a.png and more text'))).toBe('text/plain');
    expect(sniffMime(buf('javascript:alert(1)'))).toBe('text/plain');
  });
});

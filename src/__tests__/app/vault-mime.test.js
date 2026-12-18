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

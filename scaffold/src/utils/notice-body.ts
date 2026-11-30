/**
 * 站内消息正文兜底渲染
 *
 * 后端已把 markdown 正文渲染成安全 HTML 入库（见 delivery.service 的 writeInAppMessage），
 * 但历史消息仍可能是未渲染的 markdown 纯文本 —— 于是 ![alt](/notice/images/...) 
 * 被 v-html 当纯文本显示成一串路径。本函数只补这一种情况。
 *
 * 🔴 不能对所有正文都跑 renderNoticeMarkdown：html 模板正文含 <p>/<img> 等真实标签，
 *    再走一次 markdown 渲染会把它们转义成可见文本。
 */
import { renderNoticeMarkdown } from './notice-markdown';

/** 命中 <p>/<img>/<a> 等真实标签即视为已渲染的 HTML */
const HTML_TAG_RE = /<[a-z][^>]*>/i;
/** 只认 markdown 图片语法，避免普通纯文本/其他 markdown 被误转 */
const MD_IMAGE_RE = /!\[[^\]]*\]\([^)]+\)/;

/**
 * 渲染库里取出的消息正文
 *
 * @param body 消息正文（安全 HTML，或历史遗留的 markdown 纯文本）
 * @returns 可安全 v-html 的片段
 */
export function renderStoredNoticeBody(body: string): string {
  const text = String(body ?? '');
  if (!text) return '';
  if (HTML_TAG_RE.test(text)) return text;
  if (!MD_IMAGE_RE.test(text)) return text;
  return renderNoticeMarkdown(text);
}

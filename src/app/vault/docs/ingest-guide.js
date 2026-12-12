/**
 * 藏宝阁（vault）入库规范生成器
 *
 * 唯一职责：调度各章节渲染器，返回一份**自包含**的 Markdown 入库说明书。
 * 章节实现在 `ingest-guide-sections-{a,b}.js`，共享工具在 `ingest-guide-shared.js`。
 * 这份文本由 `GET /api/vault/v1/ingest-guide` 原样返回，真实用法是「整段复制给任意 AI」——
 * 那个 AI 不知道这个项目，只看这段文字就要能正确整理素材并调接口上传。
 *
 * 三条不能退化的约束：
 *   1. **正文里不出现任何仓库路径与内部实现名词**。读者是外部 AI，它不知道也不关心
 *      「常量在哪个文件里」；出现路径只会让它困惑，或者让它去编造一个不存在的地址。
 *   2. **所有闭集表格由 import 的常量生成**，不许手抄枚举。常量一改规范自动跟着变，
 *      这是唯一能防漂移的办法。
 *   3. **出现接口就必须给可运行的 curl**，不许只写「调用上传接口」。
 *
 * 判据：一个完全不知道本项目的 AI，只看输出就能把条目建对、文件传对。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { sectionIntro, section1, section2, section3, section4, section5 } from './ingest-guide-sections-a.js';
import { section6, section7, section8, section9, section10, section11 } from './ingest-guide-sections-b.js';

/**
 * 生成入库规范全文
 * @param {{baseUrl?: string}} [options] 选项
 * @param {string} [options.baseUrl] 接口根地址
 * @returns {string} Markdown 文本，行尾 LF
 */
function buildIngestGuide(options) {
  const baseUrl = (options && options.baseUrl) || '/api/vault/v1';
  const lines = [];
  sectionIntro(lines, baseUrl);
  section1(lines, baseUrl);
  section2(lines, baseUrl);
  section3(lines, baseUrl);
  section4(lines, baseUrl);
  section5(lines, baseUrl);
  section6(lines, baseUrl);
  section7(lines, baseUrl);
  section8(lines, baseUrl);
  section9(lines, baseUrl);
  section10(lines, baseUrl);
  section11(lines, baseUrl);
  return lines.join('\n');
}

export { buildIngestGuide };

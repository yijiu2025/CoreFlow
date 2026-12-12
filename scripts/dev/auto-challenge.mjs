/**
 * 命令行自检：用真实浏览器自动过一次防火墙人机挑战
 *
 * 复用 `scripts/lib/challenge/auto-pass.mjs`（与管理后台挑战页同一套 issue → pow → verify 流程）。
 * 本仓未把 playwright 列为依赖，所以默认从已安装位置动态加载，也支持 `--playwright` 指定目录。
 *
 * 用法：
 *   node scripts/dev/auto-challenge.mjs --url http://localhost:5178/templates \
 *     --chrome "C:/Program Files/Google/Chrome/Application/chrome.exe" \
 *     --playwright "C:/Users/22701/AppData/Local/npm-cache/_npx/41b79885fbdb2a18/node_modules/playwright"
 *
 * 可选：`--cookie sid_vault=<签名值>`（可重复，注入会话；没带也能过 428，只是业务数据为空）
 *       `--headed` 有头模式 · `--retries 3` 重试次数
 *
 * ⚠️ 仅用于本地联调 / 自动化测试。退出码 0 = 已通过（或本来就没被挑战）。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { passChallenge } from '../lib/challenge/auto-pass.mjs';

/**
 * 解析参数
 *
 * @param {string[]} argv process.argv.slice(2)
 * @returns {object} 参数
 */
function parseArgs(argv) {
  const out = { url: 'http://localhost:5178/templates', cookies: [], retries: 3, headed: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--url') out.url = argv[++i];
    else if (arg === '--chrome') out.chrome = argv[++i];
    else if (arg === '--playwright') out.playwright = argv[++i];
    else if (arg === '--cookie') out.cookies.push(argv[++i]);
    else if (arg === '--retries') out.retries = Number(argv[++i]);
    else if (arg === '--headed') out.headed = true;
    else if (arg === '--help' || arg === '-h') {
      console.log(
        '用法：node scripts/dev/auto-challenge.mjs --url <页面地址> [--chrome <路径>] [--playwright <目录>] [--cookie name=value] [--headed] [--retries n]'
      );
      process.exit(0);
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  if (!out.url) throw new Error('缺少 --url');
  return out;
}

/**
 * 加载 playwright：先试项目里装的，再试 --playwright 指定的目录
 *
 * @param {string|undefined} dir 模块目录
 * @returns {Promise<object>} playwright 模块
 */
async function loadPlaywright(dir) {
  if (dir) {
    const entry = resolve(dir, 'index.mjs');
    return import(pathToFileURL(entry).href);
  }
  try {
    return await import('playwright');
  } catch {
    throw new Error('未找到 playwright：请 npm i -D playwright，或用 --playwright 指向已安装模块的目录');
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { chromium } = await loadPlaywright(args.playwright);
  const browser = await chromium.launch({
    executablePath: args.chrome || undefined,
    headless: !args.headed
  });

  try {
    const context = await browser.newContext();
    const cookies = args.cookies
      .filter(pair => typeof pair === 'string' && pair.includes('='))
      .map(pair => {
        const idx = pair.indexOf('=');
        return { name: pair.slice(0, idx), value: pair.slice(idx + 1), url: args.url };
      })
      .filter(c => c.name);
    if (cookies.length) await context.addCookies(cookies);

    const page = await context.newPage();
    await page.goto(args.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    const result = await passChallenge(page, {
      retries: args.retries,
      log: msg => console.log(msg)
    });
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.passed ? 0 : 1;
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(`自动过验证失败：${err?.message || err}`);
  process.exit(1);
});

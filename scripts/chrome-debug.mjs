#!/usr/bin/env node
/**
 * Chrome 直连调试工具（CDP）
 *
 * 目的：不改你正在用的 Chrome 配置，也能让 AI/脚本「直连浏览器自己观看调试」。
 *
 * 用法（在仓库根）：
 *   node scripts/chrome-debug.mjs launch             # 启动一个带调试端口的独立 Chrome 窗口
 *   node scripts/chrome-debug.mjs open <url>         # 在该 Chrome 里打开一个 URL（手机端推荐带 ?device=mobile&th=glass）
 *   node scripts/chrome-debug.mjs list               # 列出所有可调试的标签页
 *   node scripts/chrome-debug.mjs shot [url] [file]  # 截图（默认 390x844 手机视口），写 PNG
 *   node scripts/chrome-debug.mjs cookie <sid>      # 注入现成 sid（跳过 SSO，直接登录测试）
 *   node scripts/chrome-debug.mjs eval <expr>        # 在当前标签页执行 JS 并返回结果（读 DOM / 状态）
 *
 * 设计要点：
 *   · 用**独立 user-data-dir**（`.chrome-debug-profile`），不碰你日常 Chrome 的登录态与 Cookie；
 *   · 固定端口 9222，CDP 走原生 fetch + WebSocket（Node 24 内置，无需装 playwright）；
 *   · 手机预览用 `?device=mobile&th=glass` —— device 锁设备、th 锁主题包。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PORT = 9222;
const CDP = `http://127.0.0.1:${PORT}`;
const ROOT = process.cwd();
const PROFILE = join(ROOT, '.chrome-debug-profile');

/** Chrome 路径（Windows 常见位置优先） */
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`
];

function chromePath() {
  return CHROME_CANDIDATES.find(p => existsSync(p));
}

/** 等待 CDP 就绪（最多 15s） */
async function waitReady(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${CDP}/json/version`);
      if (res.ok) return await res.json();
    } catch {
      /* 还没起来 */
    }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error(`CDP 未在 ${timeoutMs}ms 内就绪（端口 ${PORT}）`);
}

/** 取所有标签页 */
async function targets() {
  const res = await fetch(`${CDP}/json/list`);
  return res.ok ? await res.json() : [];
}

/** 找第一个 page 类型标签 */
async function currentPage() {
  const list = await targets();
  return list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
}

/** CDP 会话：连上目标、发命令、收响应 */
class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
  }
  ready() {
    return new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = err => reject(err);
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  listen() {
    this.ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      }
    };
  }
  close() {
    this.ws.close();
  }
}

async function cmdLaunch() {
  const exe = chromePath();
  if (!exe) throw new Error('未找到 Chrome，请确认已安装到 Program Files 或 LOCALAPPDATA');
  if (!existsSync(PROFILE)) mkdirSync(PROFILE, { recursive: true });
  const args = [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=TranslateUI',
    'about:blank'
  ];
  const child = spawn(exe, args, { detached: true, stdio: 'ignore' });
  child.unref();
  const info = await waitReady();
  console.log('✓ Chrome CDP 已就绪');
  console.log(`  Browser: ${info.Browser}`);
  console.log(`  调试端点: ${CDP}`);
  console.log(`  用户目录: ${PROFILE}（独立，不影响日常 Chrome）`);
}

async function cmdOpen(url) {
  if (!url) throw new Error('用法: node scripts/chrome-debug.mjs open <url>');
  await waitReady();
  const res = await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const page = res.ok ? await res.json() : null;
  console.log(page ? `✓ 已打开: ${page.url}` : '打开失败（检查 CDP 是否运行）');
}

async function cmdList() {
  await waitReady();
  const list = await targets();
  for (const t of list.filter(t => t.type === 'page')) {
    console.log(`- ${t.title || '(无标题)'}\n  ${t.url}`);
  }
}

async function cmdShot(url, file) {
  await waitReady();
  if (url && url.startsWith('http')) {
    await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
    await new Promise(r => setTimeout(r, 1200));
  }
  const page = await currentPage();
  if (!page) throw new Error('没有可截图的标签页');
  const client = new CDPClient(page.webSocketDebuggerUrl);
  await client.ready();
  client.listen();
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true
  });
  const { data } = await client.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const out = file || join(ROOT, '.chrome-debug-shot.png');
  writeFileSync(out, Buffer.from(data, 'base64'));
  client.close();
  console.log(`✓ 截图已保存: ${out}`);
}

/**
 * 注入会话 Cookie（用现成 sid 直接登录，绕过 SSO iframe）
 *
 * 用法: node scripts/chrome-debug.mjs cookie <sid> [domain]
 * domain 默认 localhost；用 admin.localhost 预览时传 localhost 即可（.localhost 子域共享）。
 */
async function cmdCookie(sid, domain = 'localhost') {
  if (!sid) throw new Error('用法: node scripts/chrome-debug.mjs cookie <sid> [domain]');
  await waitReady();
  const page = await currentPage();
  if (!page) throw new Error('没有可执行的目标页');
  const client = new CDPClient(page.webSocketDebuggerUrl);
  await client.ready();
  client.listen();
  // 同一个 sid 同时写给 localhost 与 .localhost（子域共享），保证 admin/oauth 两端都认
  for (const d of [domain, 'localhost']) {
    await client.send('Network.setCookie', {
      name: 'sid',
      value: sid,
      domain: d,
      path: '/',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax'
    });
  }
  client.close();
  console.log(`✓ sid 已注入（domain: ${domain} + localhost）`);
}

async function cmdEval(expr) {
  if (!expr) throw new Error('用法: node scripts/chrome-debug.mjs eval "<js表达式>"');
  await waitReady();
  const page = await currentPage();
  if (!page) throw new Error('没有可执行的标签页');
  const client = new CDPClient(page.webSocketDebuggerUrl);
  await client.ready();
  client.listen();
  const result = await client.send('Runtime.evaluate', {
    expression: expr,
    returnByValue: true,
    awaitPromise: true
  });
  client.close();
  if (result.exceptionDetails) {
    console.error('JS 异常:', result.exceptionDetails.text);
    process.exitCode = 1;
  } else {
    console.log(typeof result.result.value === 'string' ? result.result.value : JSON.stringify(result.result.value, null, 2));
  }
}

const [cmd, ...rest] = process.argv.slice(2);
const actions = {
  launch: () => cmdLaunch(),
  open: () => cmdOpen(rest[0]),
  list: () => cmdList(),
  shot: () => cmdShot(rest[0], rest[1]),
  cookie: () => cmdCookie(rest[0], rest[1]),
  eval: () => cmdEval(rest.join(' '))
};

(async () => {
  try {
    if (!actions[cmd]) {
      console.log(`用法: node scripts/chrome-debug.mjs <launch|open|list|shot|eval> [参数]`);
      return;
    }
    await actions[cmd]();
  } catch (err) {
    console.error('✗', err.message);
    process.exitCode = 1;
  }
})();

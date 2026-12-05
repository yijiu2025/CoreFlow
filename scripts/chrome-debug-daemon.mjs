#!/usr/bin/env node
/**
 * Chrome 调试实例守护进程
 *
 * 保持前台运行（不 unref），让外层 Bash run_in_background 持有它 ——
 * 这样会话结束也不会把调试 Chrome 一起回收。CDP 端点固定在 9222。
 *
 * 用法：node scripts/chrome-debug-daemon.mjs
 * 停止：TaskStop 结束后台任务（脚本捕获 SIGTERM 会连带关闭 Chrome）
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const PORT = 9222;
const CDP = `http://127.0.0.1:${PORT}`;
const ROOT = process.cwd();
const PROFILE = join(ROOT, '.chrome-debug-profile');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`
];

const exe = CHROME_CANDIDATES.find(p => existsSync(p));
if (!exe) {
  console.error('未找到 Chrome');
  process.exit(1);
}
if (!existsSync(PROFILE)) mkdirSync(PROFILE, { recursive: true });

let child = null;

function launch() {
  child = spawn(
    exe,
    [
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=TranslateUI',
      'about:blank'
    ],
    { detached: false, stdio: 'ignore' }
  );
  console.log(`Chrome 调试实例启动，PID ${child.pid}`);
}

launch();

/**
 * 保活：每 5s 探活 CDP，掉线就重拉一个 Chrome。
 *
 * 🔴 不要在 child 'exit' 时退出守护 —— Chrome 偶尔会因为 profile 锁 / 更新自检
 *    自行关闭一个进程，但 CDP 端点仍可能由其它子进程持有。以 CDP 探活为准，
 *    失联才重启，能让调试会话稳定存活。
 */
const timer = setInterval(async () => {
  let alive = false;
  try {
    const res = await fetch(`${CDP}/json/version`);
    alive = res.ok;
  } catch {
    alive = false;
  }
  if (!alive) {
    console.warn('CDP 失联，重新拉起 Chrome…');
    try {
      child?.kill('SIGTERM');
    } catch {
      /* ignore */
    }
    launch();
  }
}, 5000);

function shutdown() {
  clearInterval(timer);
  try {
    child?.kill('SIGTERM');
  } catch {
    /* ignore */
  }
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

#!/usr/bin/env node
/**
 * 三端一键起停 —— 后端 + oauth21 + 管理前端（scaffold）
 *
 * === 为什么要有这个脚本 ===
 * 本地联调要同时开三个终端手抄三条命令（后端 3000 / oauth21 5174 / scaffold 5175），
 * 关的时候还要逐个 Ctrl+C；漏关一个就端口占用，下次表现为「vite 起不来」或
 * 「改了代码没生效」。本脚本把起 / 停 / 查收成三条命令，并在起之前做前置检查。
 *
 * === 用法 ===
 *   npm run dev:all            # 起三端（已在跑的跳过；detached，命令返回后仍存活）
 *   npm run dev:all:down       # 全停（按 pids.json，幂等）
 *   npm run dev:all:status     # 探活 + pid 存活表（退出码 0 = 三端全就绪）
 *
 * 也支持 `node scripts/dev-all.mjs up|down|status`。
 *
 * === 设计取舍（与 oauth21/scripts/probe.mjs 同源）===
 * · 三端各写各的日志到 .tmp/dev-all/<id>.log，不抢终端 —— 命令返回后可关窗口。
 * · detached + unref：命令返回后子进程继续活；down 按 pid 连进程树杀（Windows 用
 *   taskkill /T /F，否则 npm 壳死了 nodemon / vite 还占着端口）。
 * · 端口已被别的进程占用时**跳过**而不是杀掉别人的进程；busy（非 HTTP）才报错。
 * · 不自动装依赖、不自动迁移：这些是不可逆/耗时动作，必须人显式做（见 quick-start）。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { createConnection } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const STATE_DIR = join(ROOT, '.tmp', 'dev-all');
const PIDS_FILE = join(STATE_DIR, 'pids.json');
const LOG = (id) => join(STATE_DIR, `${id}.log`);

/** 单端就绪等待预算：冷 cacheDir 要重跑依赖预打包，给足 2 分钟 */
const READY_BUDGET_MS = 120_000;

/** 三端事实（端口与 vite.config / index.js / .env 同源，改端口必须同步这四份） */
const SERVICES = [
  {
    id: 'backend',
    label: '后端 API',
    cwd: ROOT,
    port: 3000,
    health: '/v1/health/live',
    cmd: 'npm',
    args: ['run', 'dev'],
    need: ['node_modules', 'index.js']
  },
  {
    id: 'oauth21',
    label: 'oauth21 登录',
    cwd: join(ROOT, 'oauth21'),
    port: 5174,
    health: '/',
    cmd: 'npm',
    args: ['run', 'dev'],
    need: ['node_modules', 'package.json']
  },
  {
    id: 'scaffold',
    label: '管理前端',
    cwd: join(ROOT, 'scaffold'),
    port: 5175,
    health: '/',
    cmd: 'npm',
    args: ['run', 'dev'],
    need: ['node_modules', 'package.json']
  }
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------------------------------------------------------------------
 * 探针
 * ------------------------------------------------------------------------- */

/** HTTP 存活：status < 500 就算活着（登录页未登录时 302/200 都算） */
function httpAlive(port, path, timeoutMs = 1500) {
  return new Promise((done) => {
    const req = get({ host: '127.0.0.1', port, path, timeout: timeoutMs }, (res) => {
      res.resume();
      done(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('timeout', () => {
      req.destroy();
      done(false);
    });
    req.on('error', () => done(false));
  });
}

/** TCP 连通：区分「端口被占但不是我们的服务」与「空闲」 */
function tcpOpen(port) {
  return new Promise((done) => {
    const sock = createConnection({ host: '127.0.0.1', port });
    const finish = (ok) => {
      sock.destroy();
      done(ok);
    };
    sock.setTimeout(800);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', () => finish(false));
  });
}

async function portState(svc) {
  if (await httpAlive(svc.port, svc.health)) return 'up';
  return (await tcpOpen(svc.port)) ? 'busy' : 'free';
}

/* ---------------------------------------------------------------------------
 * 状态文件
 * ------------------------------------------------------------------------- */

function readPids() {
  try {
    const arr = JSON.parse(readFileSync(PIDS_FILE, 'utf8'));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function writePids(entries) {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(PIDS_FILE, `${JSON.stringify(entries, null, 2)}\n`);
}

/* ---------------------------------------------------------------------------
 * up
 * ------------------------------------------------------------------------- */

/** Node 版本门槛：.nvmrc / package.json engines 都钉在 24（geoip-lite 等运行期依赖） */
function checkNode() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 24) return true;
  console.error(`✗ Node >= 24 才能启动（当前 ${process.versions.node}）—— 见 .nvmrc`);
  return false;
}

function checkDeps(svc) {
  const missing = svc.need.filter((name) => !existsSync(join(svc.cwd, name)));
  if (missing.length === 0) return true;
  console.error(`✗ ${svc.label} 缺 ${missing.join(' / ')}；先装依赖：`);
  console.error(svc.id === 'backend' ? '    npm install' : `    npm install --prefix ${svc.id}`);
  return false;
}

async function startOne(svc) {
  const state = await portState(svc);
  if (state === 'up') {
    console.log(`  ⏭  ${svc.label}（${svc.port}）：已在运行，跳过`);
    return { id: svc.id, port: svc.port, pid: null, skipped: true };
  }
  if (state === 'busy') {
    console.error(`  ✗ ${svc.label}（${svc.port}）：端口被占且不是我们的服务 —— 先腾地方`);
    return { id: svc.id, port: svc.port, failed: true };
  }

  mkdirSync(STATE_DIR, { recursive: true });
  const fd = openSync(LOG(svc.id), 'w');
  // 🔴 shell:true 时不要把 args 分开传：Node 会发 DEP0190（参数未转义直接拼接）。
  //    这里命令全是脚本内硬编码常量、无外部输入，拼成一条字符串交给 shell 是安全的。
  const fullCmd = [svc.cmd, ...svc.args].join(' ');
  const child = spawn(fullCmd, [], {
    cwd: svc.cwd,
    shell: true, // Windows 上 npm 是 npm.cmd；shell:true 才能解析（与项目其它 spawn 一致）
    env: { ...process.env, FORCE_COLOR: '0' },
    stdio: ['ignore', fd, fd],
    detached: true // 命令返回后继续存活
  });
  closeSync(fd);
  child.unref();

  const earlyExit = new Promise((res) => child.once('exit', (code) => res({ earlyExit: true, code })));
  const waitReady = (async () => {
    const started = Date.now();
    while (Date.now() - started < READY_BUDGET_MS) {
      if (child.exitCode !== null || child.signalCode !== null) break;
      if (await httpAlive(svc.port, svc.health, 1500)) return { ready: true };
      await sleep(1000);
    }
    return { ready: false };
  })();

  const result = await Promise.race([earlyExit, waitReady]);
  if (result.ready) {
    console.log(`  ✓ ${svc.label}（${svc.port}）：就绪（pid ${child.pid}，日志 .tmp/dev-all/${svc.id}.log）`);
    return { id: svc.id, port: svc.port, pid: child.pid };
  }
  const why = result.earlyExit
    ? `进程提前退出（exit ${result.code}）`
    : `${READY_BUDGET_MS / 1000}s 内没就绪`;
  console.error(`  ✗ ${svc.label}（${svc.port}）：${why}`);
  try {
    console.error(readFileSync(LOG(svc.id), 'utf8').split('\n').filter(Boolean).slice(-8).join('\n'));
  } catch {
    /* 日志读不到不影响主流程 */
  }
  return { id: svc.id, port: svc.port, failed: true };
}

async function up() {
  if (!checkNode()) process.exit(1);
  if (SERVICES.some((svc) => !checkDeps(svc))) process.exit(1);

  console.log('🚀 起三端（后端 3000 / oauth21 5174 / 管理前端 5175）');
  const entries = [];
  let failed = 0;
  for (const svc of SERVICES) {
    const r = await startOne(svc);
    if (r.failed) failed++;
    else entries.push(r);
  }
  writePids(entries);

  if (failed > 0) {
    console.error(`\n${failed} 端没起来（见上）。已起的部分可用 npm run dev:all:down 停掉。`);
    process.exit(1);
  }
  const skipped = entries.filter((e) => e.skipped).length;
  console.log(`\n三端就绪${skipped ? `（${skipped} 端原本就在跑，已跳过）` : ''}。`);
  console.log('  后端     http://localhost:3000');
  console.log('  oauth21  http://oauth.localhost:5174');
  console.log('  管理前端 http://admin.localhost:5175');
  console.log('  域名必须用 *.localhost 隔离 cookie（端口不参与 cookie 划分），见 docs/guide/quick-start');
  process.exit(0);
}

/* ---------------------------------------------------------------------------
 * down
 * ------------------------------------------------------------------------- */

function killPid(pid) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { shell: true, stdio: 'ignore' });
  } else {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      /* 已经没了 */
    }
  }
}

function down() {
  const entries = readPids().filter((e) => typeof e.pid === 'number');
  if (entries.length === 0) {
    console.log('没有本脚本记录的实例（pids.json 空或不存在）');
    writePids([]);
    process.exit(0);
  }
  for (const e of entries) {
    killPid(e.pid);
    console.log(`  ✓ 停 ${e.id}（${e.port}，pid ${e.pid}）`);
  }
  writePids([]);
  console.log('三端已停。复核：npm run dev:all:status');
  process.exit(0);
}

/* ---------------------------------------------------------------------------
 * status
 * ------------------------------------------------------------------------- */

async function status() {
  const byId = new Map(readPids().map((e) => [e.id, e]));
  console.log('📡 三端状态');
  let downCount = 0;
  for (const svc of SERVICES) {
    const state = await portState(svc);
    const rec = byId.get(svc.id);
    let pidNote = '';
    if (rec?.pid) {
      let alive = true;
      try {
        process.kill(rec.pid, 0);
      } catch {
        alive = false;
      }
      pidNote = alive ? `pid ${rec.pid} 存活` : `pid ${rec.pid} 已死（端口可能是别的进程）`;
    } else if (state === 'up') {
      pidNote = '外部进程（非 dev:all 启动）';
    }
    if (state === 'up') {
      console.log(`  ✓ ${svc.label}（${svc.port}）：就绪${pidNote ? `（${pidNote}）` : ''}`);
    } else {
      downCount++;
      console.log(`  ✗ ${svc.label}（${svc.port}）：${state === 'busy' ? '端口被占且非 HTTP' : '未就绪'}${pidNote ? `（${pidNote}）` : ''}`);
    }
  }
  process.exit(downCount > 0 ? 1 : 0);
}

/* ---------------------------------------------------------------------------
 * 入口
 * ------------------------------------------------------------------------- */

const cmd = process.argv[2];
if (cmd === 'up') await up();
else if (cmd === 'down') down();
else if (cmd === 'status') await status();
else {
  console.log('用法：node scripts/dev-all.mjs up|down|status（或 npm run dev:all / dev:all:down / dev:all:status）');
  process.exit(2);
}

/**
 * coc-tracker HTTP 服务入口
 * 提供网页粘贴框、状态接口与定时邮件调度；单进程运行，状态落盘到 JSON 文件。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './lib/config.js';
import { loadState, saveState } from './lib/store.js';
import { createMailer } from './lib/mailer.js';
import { createEngine } from './lib/engine.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const indexHtml = fs.readFileSync(path.join(currentDir, 'public', 'index.html'), 'utf8');

const config = loadConfig(process.env);
const state = loadState(config.dataDir);
const mailer = createMailer({
  smtp: config.smtp,
  mailTo: config.mailTo,
  mailPrefix: config.mailPrefix,
  mode: config.mailMode
});
const engine = createEngine({
  state,
  config,
  mailer,
  save: nextState => saveState(config.dataDir, nextState)
});

const CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/**
 * 常量时间字符串比较
 *
 * @param {string} a 字符串 A
 * @param {string} b 字符串 B
 * @returns {boolean}
 */
function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * 校验 Basic Auth
 *
 * @param {http.IncomingMessage} req 请求
 * @returns {boolean}
 */
function isAuthorized(req) {
  if (!config.accessPassword) return true;
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return false;
  let decoded;
  try {
    decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  } catch {
    return false;
  }
  const index = decoded.indexOf(':');
  if (index < 0) return false;
  const user = decoded.slice(0, index);
  const pass = decoded.slice(index + 1);
  return safeEqual(user, config.accessUser) && safeEqual(pass, config.accessPassword);
}

/**
 * 读取请求体
 *
 * @param {http.IncomingMessage} req 请求
 * @param {number} [limit=1024*1024] 大小上限（字节）
 * @returns {Promise<string>}
 */
function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let finished = false;

    req.on('data', chunk => {
      if (finished) return;
      size += chunk.length;
      if (size > limit) {
        finished = true;
        const err = new Error('请求体过大');
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!finished) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', err => {
      if (!finished) {
        finished = true;
        reject(err);
      }
    });
  });
}

/**
 * 发送 JSON 响应
 *
 * @param {http.ServerResponse} res 响应
 * @param {number} status 状态码
 * @param {object} data 响应数据
 * @param {object} [extraHeaders] 额外响应头
 */
function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders
  });
  res.end(body);
}

/**
 * 处理 HTTP 请求
 *
 * @param {http.IncomingMessage} req 请求
 * @param {http.ServerResponse} res 响应
 */
async function handleRequest(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);

  if (req.method === 'GET' && pathname === '/healthz') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (!isAuthorized(req)) {
    sendJson(res, 401, { error: '需要登录' }, { 'WWW-Authenticate': 'Basic realm="coc-tracker", charset="UTF-8"' });
    return;
  }

  if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': CSP
    });
    res.end(indexHtml);
    return;
  }

  if (req.method === 'GET' && pathname === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET' && pathname === '/api/state') {
    sendJson(res, 200, engine.getPublicState());
    return;
  }

  if (req.method === 'POST' && pathname === '/api/snapshot') {
    try {
      const raw = await readBody(req);
      let text = raw;
      try {
        const body = JSON.parse(raw);
        if (body && typeof body === 'object' && typeof body.text === 'string') {
          text = body.text;
        }
      } catch {
        text = raw;
      }
      engine.setSnapshot(text);
      sendJson(res, 200, engine.getPublicState());
    } catch (err) {
      const status = err && err.statusCode ? err.statusCode : 400;
      sendJson(res, status, {
        error: err && err.message ? err.message : '解析失败',
        code: err && err.code ? err.code : 'ERROR'
      });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/test-email') {
    const result = await engine.sendTestEmail();
    sendJson(res, result.ok ? 200 : 502, result);
    return;
  }

  sendJson(res, 404, { error: 'Not Found' });
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch(err => {
    console.error(`[coc-tracker] 请求处理异常: ${err.message}`);
    if (!res.headersSent) {
      sendJson(res, 500, { error: '服务器内部错误' });
    } else {
      res.end();
    }
  });
});

/**
 * 运行一轮调度（捕获异常，避免打断定时器）
 */
async function runTick() {
  try {
    await engine.tick();
  } catch (err) {
    console.error(`[coc-tracker] 调度异常: ${err.message}`);
  }
}

let timer = null;
let shuttingDown = false;

/**
 * 优雅退出
 *
 * @param {string} signal 信号名
 */
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[coc-tracker] 收到 ${signal}，正在退出`);
  if (timer) clearInterval(timer);
  server.close(() => {
    try {
      saveState(config.dataDir, state);
    } catch (err) {
      console.error(`[coc-tracker] 退出时保存状态失败: ${err.message}`);
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.listen(config.port, config.host, async () => {
  console.log(`✅ [coc-tracker] 服务已启动: http://${config.host}:${config.port}`);
  console.log(
    `   时区 ${config.timeZone} · 晚间清单 ${config.eveningTime}（未来 ${config.eveningWindowHours} 小时） · 完成前 ${config.remindBeforeMin} 分钟提醒 · 每日汇总 ${config.summaryTime}`
  );
  console.log(
    config.sleepEnabled
      ? `   睡眠免打扰 ${config.sleepStart}–${config.sleepEnd}（期间不发邮件） · 睡前提醒 ${config.bedtimeTime}`
      : '   睡眠免打扰未启用'
  );
  if (!config.accessPassword) {
    console.warn('⚠️ [coc-tracker] 未设置 COC_ACCESS_PASSWORD，页面无访问保护');
  }
  if (!mailer.configured) {
    console.warn(
      `⚠️ [coc-tracker] 邮件未配置（SMTP_SERVER=${config.smtp.host || '空'}, 收件人=${config.mailTo || '空'}），提醒不会发出`
    );
  } else {
    console.log(`📧 [coc-tracker] 收件邮箱: ${config.mailTo}（模式: ${mailer.mode}）`);
  }

  await runTick();
  timer = setInterval(runTick, config.tickIntervalMs);
});

#!/usr/bin/env node
/**
 * 单会话滚动截图 —— 绕开 chrome-debug.mjs `shot` 的滚动复位陷阱。
 *
 * 为什么需要它：`chrome-debug.mjs shot` 每次都调 `Emulation.setDeviceMetricsOverride`，
 * 该调用会把 scrollY 复位成 0，所以「先 eval 滚动、再 shot」拿到的永远是首屏，
 * 证明不了滚动后的状态（TabBar 锚定、导航透字这类判据全靠滚动后的画面）。
 *
 * 用法：node scripts/shot-scrolled.mjs <scrollY> <out.png> [url]
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const PORT = 9222;
const CDP = `http://127.0.0.1:${PORT}`;
const [, , scrollYArg = '0', out = '.tmp/shot.png', urlArg = ''] = process.argv;
const scrollY = Number(scrollYArg);

async function targets() {
  const r = await fetch(`${CDP}/json/list`);
  return r.json();
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    ws.addEventListener('open', () =>
      resolve({
        send(method, params = {}) {
          const myId = ++id;
          ws.send(JSON.stringify({ id: myId, method, params }));
          return new Promise((res, rej) => pending.set(myId, { res, rej }));
        },
        close: () => ws.close()
      })
    );
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
      }
    });
    ws.addEventListener('error', reject);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const list = await targets();
const page = list.find((t) => t.type === 'page' && t.url.includes('localhost:5175')) || list.find((t) => t.type === 'page');
if (!page) {
  console.error('没有可用标签页');
  process.exit(1);
}

const c = await connect(page.webSocketDebuggerUrl);
if (urlArg) {
  await c.send('Page.navigate', { url: urlArg });
  await sleep(5000);
}

// 只在需要时设一次 metrics，之后**不再重设** —— 重设就是复位的元凶
await c.send('Emulation.setDeviceMetricsOverride', {
  width: 390,
  height: 844,
  deviceScaleFactor: 2,
  mobile: true
});
await sleep(600);

await c.send('Runtime.evaluate', { expression: `window.scrollTo(0, ${scrollY}); 0`, awaitPromise: false });
await sleep(700);

const { result } = await c.send('Runtime.evaluate', {
  expression: `JSON.stringify({ scrollY: Math.round(window.scrollY), navBg: getComputedStyle(document.querySelector('.gl-nav')||document.body).backgroundColor })`,
  returnByValue: true
});
console.log('状态:', result.value);

const { data } = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
writeFileSync(out, Buffer.from(data, 'base64'));
console.log('✓ 已保存', out, '（scrollY=' + scrollY + '）');
c.close();
process.exit(0);

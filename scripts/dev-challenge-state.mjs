/**
 * 开发工具：手动把某个 IP 置入 / 移出「人机挑战态」
 *
 * 为什么需要它：挑战页（/challenge.html）在「当前没有被要求验证」时会**直接放行
 * 跳回原页**（`Not Challenged` → phase ok → 跳转，这是 challenge-client 的刻意设计）。
 * 想亲眼看挑战页的通过 / 失败长什么样，就得先让自己的 IP 真的处于挑战态 ——
 * 正常路径要靠触发限频 / bot 检测，开发时太绕，这个脚本直写 Redis 状态。
 *
 * 用法：
 *   node --env-file=.env scripts/dev-challenge-state.mjs on   [ttlSec=300] [ip=127.0.0.1]
 *   node --env-file=.env scripts/dev-challenge-state.mjs off  [ip=127.0.0.1]
 *   node --env-file=.env scripts/dev-challenge-state.mjs status [ip=127.0.0.1]
 *
 * 说明：
 *   · 默认同时写 127.0.0.1 / ::1 / ::ffff:127.0.0.1 三个变体 —— 本机访问后端时
 *     request.ip 落在哪个变体取决于协议栈，全写免得"写了个看不到的"。
 *   · `on` 之后用浏览器打开 http://localhost:5175/challenge.html?return=%2F 就能看到
 *     真实挑战页；PoW 会自动求解（约几十毫秒），成功后驻留 600ms 跳回 return 路径，
 *     且 pipeline 会清掉挑战态（相当于真的通过了）。
 *   · 想看「失败」：打开页面后用 DevTools → Network → Request blocking 屏蔽
 *     `challenge/verify` 请求，页面重试耗尽后进入 error 态（红字 + 重试按钮）。
 *
 * ⚠️ 只写防火墙自己的状态键（与 bot-detector / brute-force 写的是同一把锁），
 *    不碰业务表；`off` 只解除本 IP 的封禁条目，不影响白名单等其他数据。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { setBlock, removeBlock } from '../src/framework/ingress/firewall/block-manager.js';
import { readAccessState } from '../src/framework/ingress/firewall/util/redis.js';
import { connectStandalone } from '../src/framework/persistence/redis/index.js';

/** 本机访问的三个地址变体全写，避免"写了个服务端看不到的" */
const IP_VARIANTS = ip => (ip === '127.0.0.1' ? ['127.0.0.1', '::1', '::ffff:127.0.0.1'] : [ip]);

const action = process.argv[2] || 'status';
const ttlSec = Number(process.argv[3] || 300);
const ip = process.argv[4] || '127.0.0.1';
const ips = IP_VARIANTS(ip);

async function main() {
  // 🔴 必须先连 Redis：不连的话 isRedisReady()=false，读写双双降级到**本进程内存**，
  //    写进去的东西后端服务根本看不见（表现为"置入了挑战态但页面还是直接跳走"）。
  const redis = await connectStandalone();
  if (!redis.ready) {
    console.error(`⚠️ Redis 未连接：${redis.reason || redis.code} —— 状态会落在内存里，后端看不到`);
    process.exit(1);
  }

  if (action === 'on') {
    const now = Date.now();
    for (const variant of ips) {
      await setBlock(variant, {
        status: 'CHALLENGE',
        source: 'manual-dev',
        permanent: false,
        createdAt: now,
        expiresAt: now + ttlSec * 1000
      });
    }
    console.log(`✅ 已置入挑战态：${ips.join(' / ')}（${ttlSec}s 后自动过期）`);
    console.log('   现在打开 http://localhost:5175/challenge.html?return=%2F 即可看到真实挑战页');
  } else if (action === 'off') {
    for (const variant of ips) await removeBlock(variant);
    console.log(`✅ 已解除挑战态：${ips.join(' / ')}`);
  } else if (action === 'status') {
    const state = await readAccessState({ ip, fingerprint: null, deviceId: null });
    console.log(`IP=${ip} 的访问状态：`, JSON.stringify(state, null, 2));
    console.log(
      state.ipBlock?.status === 'CHALLENGE'
        ? '→ 当前处于挑战态（打开挑战页会出题）'
        : '→ 未处于挑战态（挑战页会直接放行跳走）'
    );
  } else {
    console.log('用法：node --env-file=.env scripts/dev-challenge-state.mjs on|off|status [ttlSec] [ip]');
    process.exit(1);
  }
  process.exit(0);
}

main().catch(err => {
  console.error('执行失败:', err?.message || err);
  process.exit(1);
});

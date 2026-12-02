/**
 * 防火墙配置「实际生效」验证
 *
 * 验证的不是"配置写进去了"，而是"防护执行点真的按新配置拦了"。
 * 链路：写入配置 → 内存单例更新 → checkGlobalBlock 按新配置拦截 → 磁盘落盘 → 恢复 → 行为回退。
 *
 * 为什么用 manualBlacklistIps 做探针：
 *   - 它在 checkGlobalBlock() 里恒检查（纯内存比对，不依赖 Redis 状态）；
 *   - 命中即抛 403，行为可观察、无歧义；
 *   - 用 RFC 5737 文档保留地址 203.0.113.x，真实流量绝不会来自这些地址。
 *
 * 脚本全程 try/finally 恢复原配置（内存 + 磁盘），不会把防火墙留在测试状态。
 *
 * 跑法：node --env-file=.env scripts/verify-firewall-config-effective.mjs
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import fs from 'node:fs';
import {
  updatePersistedSettings,
  loadPersistedSettings,
  FIREWALL_FILE
} from '../src/framework/ingress/firewall/config/persisted.js';
import { readSecuritySettings } from '../src/framework/ingress/firewall/interface/config-access.js';
import { checkGlobalBlock } from '../src/framework/ingress/firewall/block-manager.js';

const TEST_IP = '203.0.113.77';
const CONTROL_IP = '203.0.113.78';

let failed = 0;
function check(cond, label) {
  if (cond) {
    console.log(`  ✅ ${label}`);
  } else {
    failed += 1;
    console.log(`  ❌ ${label}`);
  }
}

/** 某个 IP 是否被拦截，返回 statusCode（未拦截返回 null） */
async function blockStatus(ip) {
  try {
    await checkGlobalBlock(ip);
    return null;
  } catch (err) {
    return err.statusCode ?? 'unknown';
  }
}

// 注册配置读取器（注册动作在 loadPersistedSettings 内部，模块 import 时不会自动跑）
loadPersistedSettings();

// 备份：内存 defense + 磁盘原文（finally 用它做兜底恢复）
const backupDefense = JSON.parse(JSON.stringify(readSecuritySettings().defense));
const diskBackup = fs.existsSync(FIREWALL_FILE) ? fs.readFileSync(FIREWALL_FILE, 'utf-8') : null;

try {
  console.log('① 写入测试配置：把测试 IP 加入手动黑名单');
  const result = updatePersistedSettings({ defense: { manualBlacklistIps: [TEST_IP] } });
  check(result.misplaced.length === 0, '配置键位正确（无错位归位）');

  console.log('② 验证内存单例立即更新（无需重启）');
  const live = readSecuritySettings().defense.manualBlacklistIps;
  check(Array.isArray(live) && live.includes(TEST_IP), 'readSecuritySettings() 读到新黑名单');

  console.log('③ 验证防护执行点真的按新配置拦截（核心判据）');
  const testStatus = await blockStatus(TEST_IP);
  check(testStatus === 403, `测试 IP 被 checkGlobalBlock 拦截（status=${testStatus}）`);
  const controlStatus = await blockStatus(CONTROL_IP);
  check(controlStatus === null, `对照 IP 正常放行（status=${controlStatus}，排除全拦假绿）`);

  console.log('④ 验证磁盘落盘（重启后仍生效）');
  const disk = JSON.parse(fs.readFileSync(FIREWALL_FILE, 'utf-8'));
  check(
    Array.isArray(disk?.securitySettings?.defense?.manualBlacklistIps) &&
      disk.securitySettings.defense.manualBlacklistIps.includes(TEST_IP),
    '磁盘文件包含新黑名单'
  );

  console.log('⑤ 恢复配置并验证行为回退');
  updatePersistedSettings({ defense: backupDefense });
  const restoredStatus = await blockStatus(TEST_IP);
  check(restoredStatus === null, `恢复后测试 IP 不再被拦截（status=${restoredStatus}）`);

  console.log('⑥ 验证部分字段 PATCH：只改一个键，其余键保持原值');
  const beforePatch = readSecuritySettings().defense;
  const originalChallenge = beforePatch.enableChallenge;
  const originalMaxConn = beforePatch.maxConn;
  const originalBlacklist = JSON.stringify(beforePatch.manualBlacklistIps);
  updatePersistedSettings({ defense: { enableChallenge: !originalChallenge } });
  const afterPatch = readSecuritySettings().defense;
  check(afterPatch.enableChallenge === !originalChallenge, '提交的键已更新');
  check(
    afterPatch.maxConn === originalMaxConn &&
      JSON.stringify(afterPatch.manualBlacklistIps) === originalBlacklist,
    '未提交的键保持原值（PATCH 不丢配置）'
  );
  updatePersistedSettings({ defense: { enableChallenge: originalChallenge } });

  if (failed === 0) {
    console.log('\n✅ 防火墙配置实际生效：写入 → 内存生效 → 防护拦截 → 落盘 → 恢复回退 → 部分 PATCH，全链路通过');
  } else {
    console.log(`\n❌ ${failed} 项验证失败`);
  }
  process.exitCode = failed === 0 ? 0 : 1;
} catch (err) {
  console.error('❌ 验证脚本异常:', err);
  process.exitCode = 2;
} finally {
  // 兜底恢复：即使中途失败，也把磁盘和内存恢复到原状（幂等）
  if (diskBackup !== null) {
    fs.writeFileSync(FIREWALL_FILE, diskBackup, 'utf-8');
  } else if (fs.existsSync(FIREWALL_FILE)) {
    fs.unlinkSync(FIREWALL_FILE);
  }
  loadPersistedSettings();
  console.log('🛡️  已恢复原配置（内存 + 磁盘）');
}

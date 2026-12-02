/**
 * 防火墙 CLI 插件
 *
 * 用法：
 *   npm run cli -- firewall status          # 防护开关与关键阈值
 *   npm run cli -- firewall blocks [50]     # 生效中的封禁
 *   npm run cli -- firewall unblock <ip>    # 解封（高危需确认）
 *   npm run cli -- firewall audit [50]      # 最近操作日志
 *   npm run cli -- firewall stats           # 遥测汇总
 *   npm run cli -- firewall clear           # 清空遥测（高危需确认）
 *
 * 🔴 这里只读 framework 的引擎/遥测与本 app 的 DAO，不改任何 config 文件：
 *   配置写入的唯一入口是管理后台 PATCH /firewall/settings，CLI 绕开它会漏审计。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import {
  printTable,
  printInfo,
  printError,
  printWarning,
  printSuccess,
  printLine,
  printKeyValue,
  createRl,
  ask,
  closeRl
} from '../../../framework/support/cli/index.js';
import { logStdout } from '../../../framework/support/log/index.js';
import {
  getActiveBlocks,
  removeBlock,
  removeBlockFp,
  removeBlockDevice
} from '../../../framework/ingress/firewall/block-manager.js';
import { getSummaryAggregated, clearAll } from '../../../framework/ingress/firewall/telemetry/store.js';
import { readSecuritySettings, updatePersistedSettings, applyListChange } from '../dao/dao.js';
import { listFirewallAudit } from '../dao/firewall-audit.dao.js';
import { logAuditEvent } from '../../../framework/security/auth/index.js';

/** 命令行参数：子命令之后的部分（argv = [node, cli.js, <command>, <subcommand>, ...params]） */
function args() {
  return process.argv.slice(4);
}

/** 把底层封禁记录归一成表格行 */
function blockRow(row) {
  const kind = row.kind || row.type || (row.fingerprint ? 'fingerprint' : row.deviceId ? 'device' : 'ip');
  const value = row.value ?? row.ip ?? row.fingerprint ?? row.deviceId ?? '—';
  return [
    kind,
    String(value),
    String(row.reason || '—'),
    row.remainingSeconds != null ? `${row.remainingSeconds}s` : '—'
  ];
}

/** 防护开关与关键阈值 */
async function status() {
  const defense = (readSecuritySettings() || {}).defense || {};
  const switches = {
    总开关: defense.enableFirewall ?? '（默认）',
    封禁拦截: defense.enableGlobalBlock ?? '（默认）',
    全局限流: defense.enableRateLimit ?? '（默认）',
    端点限流: defense.enableEndpointRateLimit ?? '（默认）',
    自动封禁扫描器: defense.enableAutoBlacklist ?? '（默认）',
    暴破防护: defense.enableBruteForce ?? '（默认）',
    连接数闸门: defense.enableConnLimit ?? '（默认）',
    地理围栏: defense.enableGeoFilter ?? '（默认）',
    'Bot 检测': defense.enableBotChallenge ?? '（默认）',
    人机挑战: defense.enableChallenge ?? '（默认）',
    设备维度封禁: defense.enableDeviceBlock ?? '（默认）',
    告警: defense.alert?.enabled ?? '（默认）'
  };
  printKeyValue(
    Object.entries(switches).map(([k, v]) => [k, v === true ? '开启' : v === false ? '关闭' : String(v)]),
    18
  );
  printLine();
  printKeyValue(
    [
      ['窗口请求数', defense.rateLimitRequests ?? '—'],
      ['窗口（秒）', defense.rateLimitWindow ?? '—'],
      ['404 封禁阈值', defense.maxNotFoundAttempts ?? '—'],
      ['账号失败阈值', defense.bruteLimit ?? '—'],
      ['单 IP 最大连接', defense.maxConn ?? '—'],
      ['告警冷却（秒）', defense.alert?.cooldownMs != null ? Math.round(defense.alert.cooldownMs / 1000) : '—']
    ],
    18
  );
}

/** 生效中的封禁 */
async function blocks() {
  const limit = Math.min(200, Math.max(1, Number(args()[0]) || 50));
  const all = await getActiveBlocks();
  if (!all.length) {
    printInfo('当前没有生效中的封禁');
    return;
  }
  logStdout(`\n生效中的封禁（共 ${all.length} 条，显示前 ${Math.min(limit, all.length)} 条）：`);
  printTable(['维度', '对象', '原因', '剩余'], all.slice(0, limit).map(blockRow));
}

/** 解封：IP / 指纹 / 设备按维度走对应接口 */
async function unblock() {
  const value = args()[0];
  if (!value) {
    printError('用法: npm run cli -- firewall unblock <ip|指纹|设备ID>');
    return;
  }
  const all = await getActiveBlocks();
  const hit = all.find(row => [row.ip, row.fingerprint, row.deviceId].some(v => String(v || '') === value));
  if (!hit) {
    printError(`未找到生效中的封禁: ${value}`);
    return;
  }

  const rl = createRl();
  try {
    const ok = await ask(rl, `确认解除 ${value} 的封禁？(y/N) `);
    if (!/^y(es)?$/i.test(String(ok).trim())) {
      printInfo('已取消');
      return;
    }
    let kind = 'ip';
    if (hit.fingerprint && String(hit.fingerprint) === value) {
      await removeBlockFp(value);
      kind = 'fingerprint';
    } else if (hit.deviceId && String(hit.deviceId) === value) {
      await removeBlockDevice(value);
      kind = 'device';
    } else {
      await removeBlock(value);
    }
    await auditListChange('blocked', 'remove', [value], kind);
    printSuccess(`已解除 ${value} 的封禁`);
  } finally {
    closeRl(rl);
  }
}

/** CLI 以本地运维身份记审计（userId 为空；与后台 API 用同一套事件码） */
async function logCliAudit(type, details) {
  await logAuditEvent({
    type,
    userId: null,
    ip: '127.0.0.1',
    userAgent: 'coreflow-cli',
    appId: 'firewall',
    details
  });
}

/**
 * 名单变更统一记审计
 *
 * details 形状对齐后台 API（含 count / kind），保证 CLI 与面板操作在审计表里
 * 能用同一套字段检索、同一套前端摘要渲染。
 */
async function auditListChange(list, op, values, kind) {
  await logCliAudit('FIREWALL_LIST_CHANGE', { list, op, kind, count: values.length, values });
}

/** 加入手动黑名单（认证前拦截） */
async function ban() {
  const value = args()[0];
  if (!value) {
    printError('用法: npm run cli -- firewall ban <ip>');
    return;
  }
  const result = applyListChange(readSecuritySettings().defense, 'blackIps', 'add', [value]);
  if (!result.applied.length) {
    printInfo(`${value} 已在手动黑名单`);
    return;
  }
  updatePersistedSettings({ defense: result.defense });
  if (result.invalid?.length) printWarning(`已忽略非法值: ${result.invalid.join('、')}`);
  await auditListChange('blackIps', 'add', result.applied);
  printSuccess(`已加入手动黑名单: ${result.applied.join('、')}`);
}

/** 加入手动白名单（跳过封禁检查） */
async function allow() {
  const value = args()[0];
  if (!value) {
    printError('用法: npm run cli -- firewall allow <ip>');
    return;
  }
  const result = applyListChange(readSecuritySettings().defense, 'whiteIps', 'add', [value]);
  if (!result.applied.length) {
    printInfo(`${value} 已在手动白名单`);
    return;
  }
  updatePersistedSettings({ defense: result.defense });
  if (result.invalid?.length) printWarning(`已忽略非法值: ${result.invalid.join('、')}`);
  await auditListChange('whiteIps', 'add', result.applied);
  printSuccess(`已加入手动白名单: ${result.applied.join('、')}`);
}

/** 移出手动白名单 */
async function unallow() {
  const value = args()[0];
  if (!value) {
    printError('用法: npm run cli -- firewall unallow <ip>');
    return;
  }
  const result = applyListChange(readSecuritySettings().defense, 'whiteIps', 'remove', [value]);
  if (!result.applied.length) {
    printInfo(`${value} 不在手动白名单`);
    return;
  }
  updatePersistedSettings({ defense: result.defense });
  await auditListChange('whiteIps', 'remove', result.applied);
  printSuccess(`已移出手动白名单: ${result.applied.join('、')}`);
}

/** 最近操作日志 */
async function audit() {
  const limit = Math.min(200, Math.max(1, Number(args()[0]) || 50));
  const rows = await listFirewallAudit(limit);
  if (!rows.length) {
    printInfo('暂无防火墙操作记录');
    return;
  }
  printTable(
    ['时间', '事件', '操作者', '详情'],
    rows.map(row => [
      row.createdAt || '—',
      row.event || '—',
      row.username || '系统',
      row.details?.list ? `${row.details.list} ${row.details.op}` : (row.details?.changedKeys || []).join('、') || '—'
    ])
  );
}

/** 遥测汇总 */
async function stats() {
  const s = await getSummaryAggregated();
  printKeyValue(
    [
      ['总请求', Number(s.totalRequests) || 0],
      ['已拦截', Number(s.totalBlocked) || 0],
      ['拦截率', s.totalRequests ? `${((s.totalBlocked / s.totalRequests) * 100).toFixed(1)}%` : '0.0%'],
      ['缓冲区记录', Number(s.bufferedCount) || 0],
      ['地域 TOP', (s.topRegions || []).length],
      ['路径 TOP', (s.topPaths || []).length],
      ['IP TOP', (s.topIps || []).length]
    ],
    16
  );
}

/** 清空遥测（高危） */
async function clear() {
  const rl = createRl();
  try {
    const ok = await ask(rl, '将清空所有防火墙遥测统计（不可恢复），确认？(y/N) ');
    if (!/^y(es)?$/i.test(String(ok).trim())) {
      printInfo('已取消');
      return;
    }
    await clearAll();
    await logCliAudit('FIREWALL_TELEMETRY_CLEAR', {});
    printSuccess('遥测统计已清空');
  } catch (err) {
    printError(`清空失败: ${err.message}`);
  } finally {
    closeRl(rl);
  }
}

/** CLI 插件描述 */
const firewallCliConfig = {
  command: 'firewall',
  appName: 'firewall',
  description: '防火墙运维',
  subcommands: {
    status: { description: '查看防护开关与关键阈值', handler: status },
    blocks: { description: '查看生效中的封禁', handler: blocks },
    unblock: { description: '解除封禁', handler: unblock },
    ban: { description: '加入手动黑名单', handler: ban },
    allow: { description: '加入手动白名单', handler: allow },
    unallow: { description: '移出手动白名单', handler: unallow },
    audit: { description: '查看操作日志', handler: audit },
    stats: { description: '查看遥测汇总', handler: stats },
    clear: { description: '清空遥测统计（高危）', handler: clear }
  }
};

export default firewallCliConfig;

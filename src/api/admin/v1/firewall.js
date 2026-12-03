/**
 * 防火墙管理后台接口
 *
 * GET    /admin/v1/firewall/summary    —— 流量与拦截汇总（地域/路径/IP 分布，跨实例聚合）
 * GET    /admin/v1/firewall/records    —— 最近访问记录（跨实例聚合）
 * GET    /admin/v1/firewall/challenge  —— 人机挑战链路统计
 * GET    /admin/v1/firewall/blocks     —— 生效中的封禁名单（分页）
 * GET    /admin/v1/firewall/whitelist  —— 生效中的白名单
 * GET    /admin/v1/firewall/node       —— 防御节点定位信息
 * PATCH  /admin/v1/firewall/node       —— 更新节点定位（遥测大盘地图用）
 * POST   /admin/v1/firewall/node/detect —— 自动探测本机出口 IP 与归属地（不落盘）
 * POST   /admin/v1/firewall/list       —— 名单移入 / 移出（手动配置 + 动态封禁）
 * GET    /admin/v1/firewall/audit      —— 防火墙专属操作日志
 * GET    /admin/v1/firewall/settings   —— 当前生效的安全策略
 * PATCH  /admin/v1/firewall/settings   —— 保存安全策略（唯一策略写入口）
 * GET    /admin/v1/firewall/panel      —— 面板展示配置（低权限，大屏可读）
 * GET    /admin/v1/firewall/export     —— CSV 导出（blocks / whitelist / records）
 * POST   /admin/v1/firewall/clear      —— 清空遥测统计（高危）
 *
 * 读接口统一要求 FIREWALL.READ，写接口统一要求 FIREWALL.WRITE（high_risk），
 * 通配 `admin:firewall:*` 覆盖全部。不引入旧独立项目的 `fw:*` 权限体系。
 *
 * ── 数据来源 ──
 * 汇总/明细/挑战来自 framework 遥测（记录就在防护核心里产生，计数器同层）；
 * 封禁/白名单来自 `block-manager.js`；节点与策略来自 `config/persisted.js`。
 *
 * @author yijiu2025
 * @since 2026-11-09
 * @since 2026-12-02 融合旧独立项目遥测大盘能力
 */
import net from 'node:net';
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { ADMIN_PERMISSIONS } from '../../../app/admin/permission/index.js';
import {
  getSummaryAggregated,
  getChallengeStatsAggregated,
  getRecentRecordsAggregated,
  clearAll
} from '../../../framework/ingress/firewall/telemetry/store.js';
import {
  getActiveBlocks,
  getActiveWhitelist,
  removeBlock,
  removeBlockFp,
  removeBlockDevice,
  removeWhitelist,
  removeWhitelistFp,
  removeWhitelistDevice,
  setWhitelist,
  setWhitelistFp,
  setWhitelistDevice
} from '../../../framework/ingress/firewall/block-manager.js';
import { readSecuritySettings } from '../../../framework/ingress/firewall/interface/config-access.js';
import { getServerNode, updateServerNodeMetadata } from '../../../framework/ingress/firewall/config/persisted.js';
import { updatePersistedSettings } from '../../../framework/ingress/firewall/config/persisted.js';
import {
  applyListChange,
  MANUAL_LIST_KEYS,
  DYNAMIC_LISTS
} from '../../../framework/ingress/firewall/config/manual-lists.js';
import { parseKeys, pickDefensePaths } from '../../../framework/ingress/firewall/config/projection.js';
import { detectPublicNode, IP_SOURCE_IDS } from '../../../framework/ingress/firewall/util/public-ip.js';
import { toSettingsJsonProperties } from '../../../framework/ingress/firewall/config/schema.js';
import { listFirewallAudit } from '../../../app/firewall/dao/firewall-audit.dao.js';
import { PANEL_DEFAULTS, readFirewallPanel } from '../../../app/firewall/config/panel.js';
import { logAuditEvent } from '../../../framework/security/auth/index.js';
import { withFail } from '../../../app/admin/utils/respond.js';

/**
 * 把底层维度记录归一成前端视图
 *
 * 底层形状（block-manager 的 flattenDimension）：
 *   `{ ip|fingerprint|deviceId, type, status, permanent, createdAt(ms), expiresAt, remainingSeconds }`
 * 视图形状：`{ id, kind, value, reason, remainingSeconds, createdAt(ISO) }`
 */
function toBlockView(row) {
  const value = row.ip ?? row.fingerprint ?? row.deviceId ?? '';
  const kind = row.type || (row.ip ? 'ip' : row.fingerprint ? 'fingerprint' : 'device');
  const createdAt = Number.isFinite(row.createdAt) ? new Date(row.createdAt).toISOString() : null;

  return {
    id: `${kind}:${value}`,
    kind,
    value: String(value),
    reason: row.reason || row.status || '—',
    permanent: Boolean(row.permanent),
    remainingSeconds: row.permanent ? null : (row.remainingSeconds ?? null),
    createdAt
  };
}

/**
 * 归一遥测记录时间为 ISO 字符串（导出用）
 *
 * 热路径上报的记录时间字段是 `time`（ISO 字符串）；`createdAt`/`timestamp` 只在
 * 旧数据和测试夹具里出现。集中在这里读，避免导出/接口各处口径不一。
 */
function toRecordTime(row) {
  const raw = row?.time ?? row?.createdAt ?? row?.timestamp;
  if (typeof raw === 'number' && Number.isFinite(raw)) return new Date(raw).toISOString();
  if (typeof raw === 'string' && raw) {
    const ts = new Date(raw).getTime();
    if (Number.isFinite(ts)) return new Date(ts).toISOString();
  }
  return '';
}

/**
 * CSV 单元格转义：防公式注入（=,+,-,@ 开头）+ 引号/换行
 *
 * 导出值可能来自攻击者控制的 IP / 路径 / User-Agent，直接拼进 CSV 会在
 * Excel 里被当公式执行。前置单引号是最稳妥的中和方式。
 */
function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function toCsv(headers, rows) {
  return [headers.map(csvCell).join(','), ...rows.map(row => row.map(csvCell).join(','))].join('\r\n');
}

async function registerConsoleFirewallRoutes(fastify) {
  registerGroupMetadata({
    name: 'adminFirewall',
    alias: '管理后台防火墙监控',
    description: '防火墙遥测大盘、封禁名单、白名单、安全策略',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'adminFirewallSummary',
    alias: '防火墙汇总',
    method: 'GET',
    url: '/firewall/summary',
    requireLogin: true,
    // 普通监控页用 READ，全屏大屏用独立 WALL；两者都可读这份汇总
    requirePermission: { any: [ADMIN_PERMISSIONS.FIREWALL.READ, ADMIN_PERMISSIONS.FIREWALL.WALL] },
    handler: withFail(async (request, reply) => {
      return reply.result.success('获取成功', await getSummaryAggregated());
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminFirewallRecords',
    alias: '防火墙访问记录',
    method: 'GET',
    url: '/firewall/records',
    requireLogin: true,
    requirePermission: { any: [ADMIN_PERMISSIONS.FIREWALL.READ, ADMIN_PERMISSIONS.FIREWALL.WALL] },
    schema: {
      querystring: {
        type: 'object',
        properties: { limit: { type: 'integer', minimum: 1, maximum: 500, default: 100 } }
      }
    },
    handler: withFail(async (request, reply) => {
      const limit = Number(request.query?.limit) || 100;
      return reply.result.success('获取成功', await getRecentRecordsAggregated(limit));
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminFirewallChallenge',
    alias: '防火墙挑战统计',
    method: 'GET',
    url: '/firewall/challenge',
    requireLogin: true,
    requirePermission: { any: [ADMIN_PERMISSIONS.FIREWALL.READ, ADMIN_PERMISSIONS.FIREWALL.WALL] },
    handler: withFail(async (request, reply) => {
      return reply.result.success('获取成功', await getChallengeStatsAggregated());
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminFirewallBlocks',
    alias: '封禁名单',
    method: 'GET',
    url: '/firewall/blocks',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.FIREWALL.READ,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          pageNum: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 200, default: 20 }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const { pageNum = 1, pageSize = 20 } = request.query;
      const all = (await getActiveBlocks()).map(toBlockView);
      const start = (Number(pageNum) - 1) * Number(pageSize);
      return reply.result.success('获取成功', {
        rows: all.slice(start, start + Number(pageSize)),
        total: all.length,
        pageNum: Number(pageNum),
        pageSize: Number(pageSize)
      });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminFirewallWhitelist',
    alias: '白名单',
    method: 'GET',
    url: '/firewall/whitelist',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.FIREWALL.READ,
    handler: withFail(async (request, reply) => {
      const rows = (await getActiveWhitelist()).map(toBlockView);
      return reply.result.success('获取成功', rows);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminFirewallNode',
    alias: '防御节点信息',
    method: 'GET',
    url: '/firewall/node',
    requireLogin: true,
    requirePermission: { any: [ADMIN_PERMISSIONS.FIREWALL.READ, ADMIN_PERMISSIONS.FIREWALL.WALL] },
    handler: withFail(async (request, reply) => {
      return reply.result.success('获取成功', getServerNode());
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminFirewallNodeUpdate',
    alias: '更新防御节点信息',
    method: 'PATCH',
    url: '/firewall/node',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.FIREWALL.WRITE,
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string', maxLength: 100 },
          country: { type: 'string', maxLength: 100 },
          region: { type: 'string', maxLength: 100 },
          city: { type: 'string', maxLength: 100 },
          ip: { type: 'string', maxLength: 100 },
          lat: { type: ['number', 'null'], minimum: -90, maximum: 90 },
          lon: { type: ['number', 'null'], minimum: -180, maximum: 180 }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const before = getServerNode();
      const node = updateServerNodeMetadata(request.body);
      const changedKeys = Object.keys(node).filter(key => JSON.stringify(before[key]) !== JSON.stringify(node[key]));
      await logAuditEvent({
        type: 'FIREWALL_NODE_UPDATE',
        userId: request.state.user?.userId ? Number(request.state.user.userId) : null,
        ip: request.ip,
        userAgent: request.headers['user-agent'] || '',
        appId: 'admin',
        details: { changedKeys }
      });
      return reply.result.success('保存成功', node);
    })
  });

  /**
   * 自动获取本机出口 IP 并回填节点字段
   *
   * 只返回探测结果，**不落盘** —— 管理员在弹窗里看到后仍可改（例如给节点起名），
   * 点保存才写配置。这样"自动获取"是一次建议，不会绕过人工确认。
   *
   * 数据源可显式传 `source`；不传则跟随面板配置 activeIpApi（切换后自动生效）。
   */
  registerSecureRoute(fastify, {
    name: 'adminFirewallNodeDetect',
    alias: '自动获取防御节点信息',
    method: 'POST',
    url: '/firewall/node/detect',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.FIREWALL.WRITE,
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          source: { type: 'string', enum: [...IP_SOURCE_IDS] }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const requested = request.body?.source || readFirewallPanel().activeIpApi;
      const info = await detectPublicNode(requested);
      await logAuditEvent({
        type: 'FIREWALL_NODE_DETECT',
        userId: request.state.user?.userId ? Number(request.state.user.userId) : null,
        ip: request.ip,
        userAgent: request.headers['user-agent'] || '',
        appId: 'admin',
        details: { detectedIp: info.ip, source: info.source, requested }
      });
      return reply.result.success('获取成功', info);
    })
  });

  /**
   * 名单移入 / 移出
   *
   * 手动名单（blackIps / blackUsers / whiteIps）落到 `defense` 数组；动态名单
   * （blocked / activeWhitelist）落在 Redis，解封/移除按 kind 分派到对应维度。
   * 每一笔都记审计（含操作者、名单、动作、对象），不因为"只是加个 IP"就没痕。
   */
  registerSecureRoute(fastify, {
    name: 'adminFirewallListChange',
    alias: '防火墙名单移入移出',
    method: 'POST',
    url: '/firewall/list',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.FIREWALL.WRITE,
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['list', 'op', 'values'],
        properties: {
          list: { type: 'string', enum: [...Object.keys(MANUAL_LIST_KEYS), ...DYNAMIC_LISTS] },
          op: { type: 'string', enum: ['add', 'remove'] },
          kind: { type: 'string', enum: ['ip', 'fingerprint', 'device'], default: 'ip' },
          values: { type: 'array', items: { type: 'string', maxLength: 200 }, minItems: 1, maxItems: 200 },
          durationSeconds: { type: 'integer', minimum: 1, maximum: 2592000, default: 86400 }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const { list, op, kind = 'ip', values, durationSeconds = 86400 } = request.body;

      if (MANUAL_LIST_KEYS[list]) {
        const before = readSecuritySettings().defense;
        const result = applyListChange(before, list, op, values);
        if (result.applied.length === 0) {
          return reply.result.success('无变更', {
            list,
            op,
            applied: [],
            invalid: result.invalid,
            total: result.total
          });
        }
        updatePersistedSettings({ defense: result.defense });
        await logAuditEvent({
          type: 'FIREWALL_LIST_CHANGE',
          userId: request.state.user?.userId ? Number(request.state.user.userId) : null,
          ip: request.ip,
          userAgent: request.headers['user-agent'] || '',
          appId: 'admin',
          details: { list, op, count: result.applied.length, values: result.applied }
        });
        return reply.result.success('保存成功', {
          list,
          op,
          applied: result.applied,
          invalid: result.invalid,
          total: result.total
        });
      }

      // 动态名单：只处理 IP 维度以外按 kind 分派；值已在 schema 限制长度，
      // 这里再挡一层空白，避免把空串写进 Redis 造成永远命中的封禁键。
      const targets = values.map(value => String(value || '').trim()).filter(Boolean);
      // 动态名单是 Redis 精确键：IP 维度必须是真 IP，中文 / 空串写进去只会变成永远命不中的死键
      const usable = kind === 'ip' ? targets.filter(value => net.isIP(value) > 0) : targets;
      const applied = [];
      for (const value of usable) {
        if (list === 'blocked' && op === 'remove') {
          let removed;
          if (kind === 'fingerprint') removed = await removeBlockFp(value);
          else if (kind === 'device') removed = await removeBlockDevice(value);
          else removed = await removeBlock(value);
          // 只报真正删掉的：条目可能已过期/被其它实例解封，虚报会让前端以为操作成功
          if (removed) applied.push(value);
        } else if (list === 'blocked' && op === 'add') {
          // 把已封禁对象固化成手动黑名单 IP：解封 + 写配置，两步都留痕
          if (kind !== 'ip') throw new Error('只有 IP 维度支持移入手动黑名单');
          const result = applyListChange(readSecuritySettings().defense, 'blackIps', 'add', [value]);
          // 即使该 IP 早已在手动黑名单里，也要解封 —— 用户的意图是"从封禁列表移走"
          if (result.applied.length) updatePersistedSettings({ defense: result.defense });
          await removeBlock(value);
          applied.push(value);
        } else if (list === 'activeWhitelist' && op === 'remove') {
          let removed;
          if (kind === 'fingerprint') removed = await removeWhitelistFp(value);
          else if (kind === 'device') removed = await removeWhitelistDevice(value);
          else removed = await removeWhitelist(value);
          if (removed) applied.push(value);
        } else if (list === 'activeWhitelist' && op === 'add') {
          if (kind === 'fingerprint') await setWhitelistFp(value, durationSeconds);
          else if (kind === 'device') await setWhitelistDevice(value, durationSeconds);
          else await setWhitelist(value, durationSeconds);
          applied.push(value);
        }
      }
      if (applied.length) {
        await logAuditEvent({
          type: 'FIREWALL_LIST_CHANGE',
          userId: request.state.user?.userId ? Number(request.state.user.userId) : null,
          ip: request.ip,
          userAgent: request.headers['user-agent'] || '',
          appId: 'admin',
          details: { list, op, kind, count: applied.length, values: applied }
        });
      }
      return reply.result.success('保存成功', { list, op, applied, invalid: [], total: applied.length });
    })
  });

  /** 防火墙专属操作日志（本模块权限即可看，不要求 admin:log:read） */
  registerSecureRoute(fastify, {
    name: 'adminFirewallAudit',
    alias: '防火墙操作日志',
    method: 'GET',
    url: '/firewall/audit',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.FIREWALL.READ,
    schema: {
      querystring: {
        type: 'object',
        properties: { limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 } }
      }
    },
    handler: withFail(async (request, reply) => {
      const rows = await listFirewallAudit(Number(request.query?.limit) || 50);
      return reply.result.success('获取成功', rows);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminFirewallSettings',
    alias: '防火墙安全策略',
    method: 'GET',
    url: '/firewall/settings',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.FIREWALL.READ,
    schema: {
      querystring: {
        type: 'object',
        properties: { keys: { type: 'string', maxLength: 1000 } }
      }
    },
    handler: withFail(async (request, reply) => {
      const settings = readSecuritySettings();
      // 按区拉取：前端只传本页字段的路径，后端做纯投影。不传 keys 时仍返回全量，
      // 保持旧调用方（含测试）兼容。
      const keys = parseKeys(request.query?.keys);
      const view = keys.length ? { ...settings, defense: pickDefensePaths(settings.defense, keys) } : settings;
      return reply.result.success('获取成功', view);
    })
  });

  /**
   * 面板展示配置（轨迹开关等）
   *
   * 独立低权限接口：全屏大屏只持 WALL，不能读完整 settings（含 defense 与告警地址），
   * 但必须能读自己要渲染的面板开关。写仍走 PATCH /firewall/settings（要求 WRITE）。
   */
  registerSecureRoute(fastify, {
    name: 'adminFirewallPanel',
    alias: '防火墙面板配置',
    method: 'GET',
    url: '/firewall/panel',
    requireLogin: true,
    requirePermission: { any: [ADMIN_PERMISSIONS.FIREWALL.READ, ADMIN_PERMISSIONS.FIREWALL.WALL] },
    handler: withFail(async (request, reply) => {
      return reply.result.success('获取成功', readFirewallPanel());
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminFirewallSettingsUpdate',
    alias: '保存防火墙安全策略',
    method: 'PATCH',
    url: '/firewall/settings',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.FIREWALL.WRITE,
    schema: {
      // 未知字段必须拒绝：否则拼错的配置键会被 200 静默吞掉，用户以为改了其实没生效
      body: { type: 'object', properties: toSettingsJsonProperties(), additionalProperties: false }
    },
    handler: withFail(async (request, reply) => {
      const beforeSettings = readSecuritySettings();
      const before = beforeSettings.defense;
      const result = updatePersistedSettings(request.body);
      const after = result.value.defense;
      const changedKeys = Object.keys(after).filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
      // 面板键（showTrajectory / activeIpApi）也能通过本接口保存，必须一并进审计；
      // 否则"关了轨迹动画"这种改动在审计里查不到。
      changedKeys.push(
        ...Object.keys(PANEL_DEFAULTS).filter(
          key => JSON.stringify(beforeSettings[key]) !== JSON.stringify(result.value[key])
        )
      );

      // P3-2：记下变更前后值，审计才能回答「谁把什么从什么改成了什么」。
      // 敏感字段（邮箱/收件人/Webhook URL）只记占位符，避免审计表变成凭据泄露源。
      const SENSITIVE_AUDIT_KEYS = new Set(['email', 'recipients', 'webhookUrl']);
      const auditValue = value => {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          return Object.fromEntries(
            Object.entries(value).map(([k, v]) => [k, SENSITIVE_AUDIT_KEYS.has(k) && v ? '[REDACTED]' : v])
          );
        }
        if (typeof value === 'string' && value.length > 200) {
          return `${value.slice(0, 200)}…(len=${value.length})`;
        }
        return value;
      };
      const changes = {};
      for (const key of changedKeys) {
        // 用 PANEL_DEFAULTS 显式判面板键，不能靠「before 里有没有」——
        // 新增 defense 字段时 before 尚未有该键，会被误判成面板键而取到 undefined。
        const isPanel = Object.prototype.hasOwnProperty.call(PANEL_DEFAULTS, key);
        changes[key] = {
          before: auditValue(isPanel ? beforeSettings[key] : before[key]),
          after: auditValue(isPanel ? result.value[key] : after[key])
        };
      }

      await logAuditEvent({
        type: 'FIREWALL_SETTINGS_UPDATE',
        userId: request.state.user?.userId ? Number(request.state.user.userId) : null,
        ip: request.ip,
        userAgent: request.headers['user-agent'] || '',
        appId: 'admin',
        details: { changedKeys, changes, misplaced: result.misplaced }
      });
      return reply.result.success('保存成功', { changedKeys, misplaced: result.misplaced });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminFirewallExport',
    alias: '导出防火墙数据',
    method: 'GET',
    url: '/firewall/export',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.FIREWALL.READ,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['blocks', 'whitelist', 'records'], default: 'blocks' },
          limit: { type: 'integer', minimum: 1, maximum: 1000, default: 500 }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const type = request.query?.type || 'blocks';
      const limit = Number(request.query?.limit) || 500;
      let csv;
      let filename;
      if (type === 'records') {
        const rows = await getRecentRecordsAggregated(limit);
        csv = toCsv(
          ['时间', 'IP', '地区', '城市', 'URL', '方法', '状态码', '是否拦截', '命中规则', 'API'],
          rows.map(r => [
            // 🔴 后端遥测记录的时间字段是 `time`（ISO 字符串），createdAt/timestamp 是历史遗留名，
            //    只认后两者会让导出时间列恒为空。
            toRecordTime(r),
            r.ip,
            r.region,
            r.city,
            r.url,
            r.method,
            r.statusCode,
            r.blocked ? '是' : '否',
            r.reason || r.rule || '',
            r.apiName || r.apiKey || ''
          ])
        );
        filename = 'firewall-records.csv';
      } else {
        const rows = (type === 'blocks' ? await getActiveBlocks() : await getActiveWhitelist()).map(toBlockView);
        csv = toCsv(
          ['维度', '对象', '原因', '是否永久', '剩余秒数', '创建时间'],
          rows.map(r => [
            r.kind,
            r.value,
            r.reason,
            r.permanent ? '是' : '否',
            r.remainingSeconds ?? '',
            r.createdAt || ''
          ])
        );
        filename = `firewall-${type}.csv`;
      }
      reply.header('Content-Type', 'text/csv; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename="${filename}"`);
      return reply.send(`\uFEFF${csv}`);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminFirewallClear',
    alias: '清空防火墙统计',
    method: 'POST',
    url: '/firewall/clear',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.FIREWALL.WRITE,
    handler: withFail(async (request, reply) => {
      await clearAll();
      await logAuditEvent({
        type: 'FIREWALL_TELEMETRY_CLEAR',
        userId: request.state.user?.userId ? Number(request.state.user.userId) : null,
        ip: request.ip,
        userAgent: request.headers['user-agent'] || '',
        appId: 'admin',
        details: {}
      });
      return reply.result.success('统计已清空');
    })
  });
}

export default registerConsoleFirewallRoutes;
export { toRecordTime };

// 纯视图函数对外导出：管理前端的列（kind / value / createdAt）就是靠它对齐的
export { toBlockView, csvCell, toCsv };

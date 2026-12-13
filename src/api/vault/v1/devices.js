/**
 * 藏宝阁 · 本应用登录设备
 *
 * GET  /api/vault/v1/devices            —— 当前用户登录过藏宝阁的设备
 * POST /api/vault/v1/devices/kick       —— 下线其中一台（body: { id }，会话行主键）
 * POST /api/vault/v1/devices/kick-others —— 下线除当前外的全部本应用设备
 *
 * 🔴 数据来源：**框架共享会话表 `session_tokens`**（`app_id='vault'` 过滤），
 *    不再维护 vault 自己的镜像表。框架层已有完整实现：
 *      · `listDeviceRows({ userId, appId })` —— 原生按应用过滤，只取本应用设备；
 *      · `currentTokenHash` / `listLiveTokenHashes` —— 标记当前会话与精确存活；
 *      · `findOwnedDeviceRow(id, userId)` —— 按 (id, userId) 取回完整设备码并校验归属；
 *      · `kickDeviceEverywhere(userId, appId, deviceId)` —— Redis + DB + refresh 三步下线。
 *    打码（maskDeviceId）与合并（mergeSameDeviceRows）沿用框架口径，前端只拿打码值。
 *
 * 🔴 安全边界：id 是 session_tokens 行主键，服务端用 `findOwnedDeviceRow(id, userId)`
 *    校验归属，越权查不到行（返回 404，不泄露存在性）；appId 钉死 'vault'，
 *    既不拉全平台设备，也不会误伤其它应用的会话。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { createLogger } from '../../../framework/support/log/index.js';
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import {
  currentTokenHash,
  findOwnedDeviceRow,
  listDeviceRows,
  listLiveTokenHashes,
  kickDeviceEverywhere,
  isStaleSession,
  clearAuthCookies
} from '../../../framework/security/auth/index.js';
import { maskDeviceId } from '../../../app/user/services/session-view.service.js';

const log = createLogger('api.vault.devices');

/** 应用标识：编译期钉死，绝不从请求取 */
const APP_ID = 'vault';

/**
 * 把框架 session_tokens 行投影成前端设备视图
 * 前端约定字段：id / maskedId / ip / lastActive / isCurrent
 */
function toDeviceView(row, currentHash, liveTokens) {
  const live = liveTokens ? liveTokens.has(row.token) : !isStaleSession(row);
  return {
    id: row.id,
    maskedId: maskDeviceId(row.device_id || row.device_id_original || ''),
    ip: row.ip || '',
    lastActive: row.last_active || null,
    isCurrent: Boolean(currentHash) && row.token === currentHash,
    live
  };
}

async function registerDeviceRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultDevices',
    alias: '藏宝阁登录设备',
    description: '本应用登录设备列表与下线（数据来源：框架 session_tokens，按 app_id 过滤）',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  /** GET /devices —— 只看本应用（app_id='vault'）设备 */
  registerSecureRoute(fastify, {
    name: 'vaultListDevices',
    alias: '获取本应用登录设备',
    method: 'GET',
    url: '/devices',
    requireLogin: true,
    handler: async (request, reply) => {
      const user = request.state?.user || {};
      if (!user.userId) return reply.code(401).send({ code: 401, message: '未登录', data: null });

      const rows = await listDeviceRows({ userId: user.userId, appId: APP_ID });
      const currentHash = currentTokenHash(user.sessionId);
      const liveTokens = await listLiveTokenHashes(Number(user.userId));
      const devices = rows.map(row => toDeviceView(row, currentHash, liveTokens));
      return reply.result.success('获取成功', { devices, total: devices.length });
    }
  });

  /** POST /devices/kick —— 下线一台（body: { id }，session_tokens 行主键） */
  registerSecureRoute(fastify, {
    name: 'vaultKickDevice',
    alias: '下线一台本应用设备',
    method: 'POST',
    url: '/devices/kick',
    requireLogin: true,
    handler: async (request, reply) => {
      const user = request.state?.user || {};
      if (!user.userId) return reply.code(401).send({ code: 401, message: '未登录', data: null });

      const id = Number(request.body?.id);
      if (!Number.isInteger(id) || id <= 0) {
        return reply.code(400).send({ code: 400, message: '缺少设备行 id', data: null });
      }

      // (id, userId) 双条件取回完整设备码并校验归属；越权查不到行
      const row = await findOwnedDeviceRow(id, user.userId);
      if (!row) return reply.code(404).send({ code: 404, message: '设备不存在', data: null });
      if (!row.device_id || row.app_id !== APP_ID) {
        return reply.result.fail('该设备不是本应用的可下线设备');
      }

      const result = await kickDeviceEverywhere(Number(user.userId), APP_ID, row.device_id);
      const current = Boolean(user.deviceId) && user.deviceId === row.device_id;
      if (current) clearAuthCookies(reply, request.cookies);
      return reply.result.success(current ? '当前设备已下线' : '设备已下线', {
        id,
        current,
        kicked: result.kicked,
        revoked: result.revoked,
        clearedRefresh: result.clearedRefresh
      });
    }
  });

  /** POST /devices/kick-others —— 下线除当前外的全部本应用设备 */
  registerSecureRoute(fastify, {
    name: 'vaultKickOtherDevices',
    alias: '下线其它本应用设备',
    method: 'POST',
    url: '/devices/kick-others',
    requireLogin: true,
    handler: async (request, reply) => {
      const user = request.state?.user || {};
      if (!user.userId) return reply.code(401).send({ code: 401, message: '未登录', data: null });

      const rows = await listDeviceRows({ userId: user.userId, appId: APP_ID });
      const targets = rows.filter(r => r.device_id && (!user.deviceId || r.device_id !== user.deviceId));
      const results = [];
      for (const row of targets) {
        try {
          const res = await kickDeviceEverywhere(Number(user.userId), APP_ID, row.device_id);
          results.push({ id: row.id, kicked: res.kicked, revoked: res.revoked });
        } catch (err) {
          log.warn('下线某台设备失败，继续处理其余', { id: row.id, error: err?.message });
        }
      }
      return reply.result.success(`已下线 ${results.length} 台设备`, { kicked: results.length, results });
    }
  });
}

export default registerDeviceRoutes;

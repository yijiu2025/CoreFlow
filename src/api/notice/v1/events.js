/**
 * 通知事件与全局订阅接口
 *
 * GET /notice/v1/events         —— 事件清单 + 每个事件的渠道默认开关
 * PUT /notice/v1/events/:code   —— 保存某事件的全局默认渠道
 *
 * 全局订阅是「用户没设置过」时的默认值，不是强制值：用户在个人偏好里显式关闭
 * 仍然优先。接口同时返回渠道清单（id / 名称 / 是否接入），前端不需要再维护一份。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { NOTICE_PERMISSIONS } from '../../../app/notice/permission/index.js';
import noticeCenterDao from '../../../app/notice/dao/notice-center.dao.js';
import {
  NOTICE_CHANNELS,
  NOTICE_EVENTS,
  getChannel,
  getEvent,
  isEventLocked,
  isForcePopupEvent,
  listEventCategories
} from '../../../app/notice/constants.js';
import {
  ensureLoaded,
  listVisibleEvents,
  listAllDefinitions,
  saveDefinition,
  removeDefinition,
  restoreDefinition
} from '../../../app/notice/services/event-registry.service.js';

/**
 * 组装接口返回的事件行
 *
 * @param {object} event 事件定义
 * @param {Map<string, boolean>} subscriptionMap `eventCode|channel` → 是否开启
 * @returns {object} 事件 + subscriptions 映射
 */
function serializeEvent(event, subscriptionMap) {
  const subscriptions = {};
  for (const channel of NOTICE_CHANNELS) {
    const key = `${event.code}|${channel.id}`;
    subscriptions[channel.id] = subscriptionMap.has(key)
      ? subscriptionMap.get(key)
      : event.defaultChannels.includes(channel.id);
  }
  return {
    code: event.code,
    label: event.label,
    description: event.description,
    category: event.category || '其他',
    // auto = 业务代码自动触发；manual = 管理员在发送页手动下发。
    // 前端发送页只列 manual，避免把编码约定只服务于自动事件的码混进手选场景。
    trigger: event.trigger || 'auto',
    tier: event.tier || 'normal',
    defaultChannels: event.defaultChannels,
    // 个人偏好页据此决定要不要渲染格子；锁定事件只有一行只读说明（lockedEvents）
    userConfigurable: event.userConfigurable !== false,
    personalChannelsAllowed: event.personalChannelsAllowed === true,
    // 变量契约：`{{key}}` 的清单与示例，模板页与个人渠道测试消息复用
    variables: Array.isArray(event.variables) ? event.variables : [],
    // 发送页签的「强制弹窗」勾选框是否出现，以此为准（白名单在前端不写死）
    forcePopup: isForcePopupEvent(event.code),
    subscriptions
  };
}

/**
 * 读取全部全局订阅（`eventCode|channel` → enabled）
 *
 * @returns {Promise<Map<string, boolean>>}
 */
async function loadSubscriptionMap() {
  const rows = await noticeCenterDao.listSubscriptions();
  const map = new Map();
  for (const row of rows) {
    const plain = row.get({ plain: true });
    map.set(`${plain.eventCode}|${plain.channel}`, Boolean(plain.enabled));
  }
  return map;
}

async function registerEventRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeEvents',
    alias: '通知事件订阅',
    description: '事件清单与全局默认渠道',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'noticeListEvents',
    alias: '事件与默认订阅',
    method: 'GET',
    url: '/events',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.READ,
    handler: async (request, reply) => {
      await ensureLoaded();
      const subscriptionMap = await loadSubscriptionMap();
      return reply.result.success('获取成功', {
        channels: NOTICE_CHANNELS.map(channel => ({
          id: channel.id,
          label: channel.label,
          implemented: channel.implemented
        })),
        // 分类来自"当前生效的事件"，管理员新建分类后前端下拉自动出现
        categories: listEventCategories(),
        events: listVisibleEvents().map(event => serializeEvent(event, subscriptionMap))
      });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeSaveEventSubscriptions',
    alias: '保存事件默认渠道',
    method: 'PUT',
    url: '/events/:code',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.UPDATE,
    schema: {
      params: { type: 'object', required: ['code'], properties: { code: { type: 'string', maxLength: 64 } } },
      body: {
        type: 'object',
        required: ['subscriptions'],
        properties: {
          subscriptions: {
            type: 'object',
            additionalProperties: { type: 'boolean' }
          }
        }
      }
    },
    handler: async (request, reply) => {
      await ensureLoaded();
      const event = getEvent(request.params.code);
      if (!event) return reply.result.fail(`未知事件: ${request.params.code}`);

      const entries = Object.entries(request.body.subscriptions || {});
      if (entries.length === 0) return reply.result.fail('没有需要保存的渠道');

      for (const [channel, enabled] of entries) {
        if (!getChannel(channel)) return reply.result.fail(`未知渠道: ${channel}`);
        // 锁定事件（如用户个人类：仅邮件必达）按 defaultChannels 系统统一投递，
        // 订阅开关对它无效。拒绝保存非默认渠道，避免前端/接口写入永不生效的假配置。
        if (isEventLocked(event) && !event.defaultChannels.includes(channel)) {
          return reply.result.fail(
            `事件「${event.label}」仅支持 ${event.defaultChannels.join('、')}，渠道由系统锁定不可修改`
          );
        }
        await noticeCenterDao.saveSubscription(event.code, channel, enabled);
      }

      const subscriptionMap = await loadSubscriptionMap();
      return reply.result.success('已保存', serializeEvent(event, subscriptionMap));
    }
  });

  /* ── 事件定义管理（可增删改事件类型） ─────────────────────── */

  registerSecureRoute(fastify, {
    name: 'noticeListEventDefs',
    alias: '事件定义清单',
    method: 'GET',
    url: '/event-defs',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.READ,
    handler: async (request, reply) => {
      const definitions = await listAllDefinitions();
      // 内置事件没有库记录，也要出现在管理列表里（可编辑措辞/变量、可"删除"出清单）
      const builtins = listVisibleEvents()
        .filter(event => !definitions.some(def => def.code === event.code))
        .map(event => ({
          ...event,
          description: event.description || '',
          userConfigurable: event.userConfigurable !== false,
          personalChannelsAllowed: event.personalChannelsAllowed === true,
          enabled: true,
          builtin: true
        }));
      const all = [...definitions.map(def => ({ ...def, builtin: isBuiltinEvent(def.code) })), ...builtins].sort(
        (a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || String(a.code).localeCompare(String(b.code))
      );
      return reply.result.success('获取成功', {
        definitions: all,
        categories: listEventCategories(),
        channels: NOTICE_CHANNELS.map(channel => ({
          id: channel.id,
          label: channel.label,
          implemented: channel.implemented
        }))
      });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeSaveEventDef',
    alias: '新建或编辑事件类型',
    method: 'POST',
    url: '/event-defs',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.UPDATE,
    schema: {
      body: {
        type: 'object',
        required: ['code', 'label'],
        properties: {
          code: { type: 'string', maxLength: 64 },
          label: { type: 'string', maxLength: 128 },
          description: { type: 'string', maxLength: 1000 },
          trigger: { type: 'string', enum: ['auto', 'manual'] },
          category: { type: 'string', maxLength: 64 },
          tier: { type: 'string', enum: ['normal', 'critical', 'popup'] },
          defaultChannels: { type: 'array', items: { type: 'string' } },
          userConfigurable: { type: 'boolean' },
          personalChannelsAllowed: { type: 'boolean' },
          variables: { type: 'array', items: { type: 'object' } },
          enabled: { type: 'boolean' },
          sortOrder: { type: 'number' }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const saved = await saveDefinition(request.body);
        return reply.result.success('已保存', saved);
      } catch (err) {
        return reply.result.fail(err.message || '保存失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeUpdateEventDef',
    alias: '编辑事件类型',
    method: 'PUT',
    url: '/event-defs/:code',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.UPDATE,
    schema: {
      params: { type: 'object', required: ['code'], properties: { code: { type: 'string', maxLength: 64 } } },
      body: {
        type: 'object',
        required: ['label'],
        properties: {
          label: { type: 'string', maxLength: 128 },
          description: { type: 'string', maxLength: 1000 },
          trigger: { type: 'string', enum: ['auto', 'manual'] },
          category: { type: 'string', maxLength: 64 },
          tier: { type: 'string', enum: ['normal', 'critical', 'popup'] },
          defaultChannels: { type: 'array', items: { type: 'string' } },
          userConfigurable: { type: 'boolean' },
          personalChannelsAllowed: { type: 'boolean' },
          variables: { type: 'array', items: { type: 'object' } },
          enabled: { type: 'boolean' },
          sortOrder: { type: 'number' }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const saved = await saveDefinition(request.body, request.params.code);
        return reply.result.success('已保存', saved);
      } catch (err) {
        return reply.result.fail(err.message || '保存失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeRemoveEventDef',
    alias: '删除事件类型',
    method: 'DELETE',
    url: '/event-defs/:code',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.UPDATE,
    schema: {
      params: { type: 'object', required: ['code'], properties: { code: { type: 'string', maxLength: 64 } } }
    },
    handler: async (request, reply) => {
      try {
        const result = await removeDefinition(request.params.code);
        return reply.result.success(
          result.restoredBuiltin ? '已从清单移除（内置定义保留，业务触发仍可用）' : '已删除',
          result
        );
      } catch (err) {
        return reply.result.fail(err.message || '删除失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeRestoreEventDef',
    alias: '恢复事件类型',
    method: 'POST',
    url: '/event-defs/:code/restore',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.UPDATE,
    schema: {
      params: { type: 'object', required: ['code'], properties: { code: { type: 'string', maxLength: 64 } } }
    },
    handler: async (request, reply) => {
      try {
        await restoreDefinition(request.params.code);
        return reply.result.success('已恢复');
      } catch (err) {
        return reply.result.fail(err.message || '恢复失败');
      }
    }
  });
}

/** 事件码是否属于内置种子（管理页给"内置/自定义"打标） */
function isBuiltinEvent(code) {
  return NOTICE_EVENTS.some(event => event.code === String(code));
}

export default registerEventRoutes;

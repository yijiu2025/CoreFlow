/**
 * 通知事件与全局路由接口
 *
 * GET /notice/v1/events         —— 事件清单 + 每个事件的渠道默认开关 + 路由表
 * PUT /notice/v1/events/:code   —— 保存某事件的路由表（渠道/模板/语言/自动执行/优先级）
 *
 * 路由表（notice_event_subscriptions）现在是「事件 → 渠道组 → 模板」的唯一桥梁：
 * 一行 = 某事件的一组渠道 × 一组语言用哪封模板、是否自动执行、开关与优先级。
 * 模板是纯内容（无 code / 无 channel），由 template_id 引用。
 *
 * 全局路由是「用户没设置过」时的默认值，不是强制值：用户在个人偏好里显式关闭
 * 仍然优先。接口同时返回渠道清单与可选模板，前端不需要再拼一份。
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
import { toList } from '../../../app/notice/utils/route-values.js';

/**
 * 组装接口返回的事件行
 *
 * @param {object} event 事件定义
 * @param {Map<string, boolean>} subscriptionMap `eventCode|channel` → 是否开启
 * @param {Map<string, object>} routeMap `eventCode|channel|language` → 完整路由行
 * @returns {object} 事件 + subscriptions 映射 + routes 路由表
 */
function serializeEvent(event, subscriptionMap, routeMap = new Map()) {
  const subscriptions = {};
  for (const channel of NOTICE_CHANNELS) {
    const key = `${event.code}|${channel.id}`;
    subscriptions[channel.id] = subscriptionMap.has(key)
      ? subscriptionMap.get(key)
      : event.defaultChannels.includes(channel.id);
  }
  // 该事件的完整路由行：前端表格逐行渲染（渠道 / 模板 / 语言 / 自动执行 / 优先级）
  const routes = [...routeMap.values()].filter(route => route.eventCode === event.code);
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
    // 管理页合并弹窗回填：事件级开关 / 排序 / 内置标记（内置事件改码由前端二次确认）
    enabled: event.enabled !== false,
    sortOrder: Number(event.sortOrder || 0),
    builtin: isBuiltinEvent(event.code),
    // 发送页签的「强制弹窗」勾选框是否出现，以此为准（白名单在前端不写死）
    forcePopup: isForcePopupEvent(event.code),
    subscriptions,
    routes
  };
}

/**
 * 读取全部路由行 → 两个映射：
 *   · boolean 映射 `eventCode|channel` → enabled（兼容老偏好页）
 *   · 完整路由映射 `eventCode|id` → 路由字段（一条规则可含多个渠道 / 语言）
 *
 * 🔴 路由行的 channel / language 存 JSON 数组串，booleanMap 要逐个渠道展开；
 *    routeMap 以主键为键，编辑时换渠道组合也不会与别的行串位。
 *
 * @returns {Promise<{booleanMap: Map, routeMap: Map}>}
 */
async function loadSubscriptionMap() {
  const rows = await noticeCenterDao.listSubscriptions();
  const booleanMap = new Map();
  const routeMap = new Map();
  for (const row of rows) {
    const plain = typeof row.get === 'function' ? row.get({ plain: true }) : row;
    for (const channel of toList(plain.channel)) {
      booleanMap.set(`${plain.eventCode}|${channel}`, Boolean(plain.enabled));
    }
    routeMap.set(`${plain.eventCode}|${plain.id}`, {
      id: plain.id,
      eventCode: plain.eventCode,
      channel: toList(plain.channel),
      templateId: plain.templateId || null,
      language: toList(plain.language),
      description: plain.description || '',
      enabled: Boolean(plain.enabled),
      autoExecute: plain.autoExecute !== false,
      priority: Number(plain.priority || 0),
      conditions: plain.conditions || null
    });
  }
  return { booleanMap, routeMap };
}

/** 可选模板（路由表格的下拉用）：只给已发布且启用的，避免选到草稿 */
async function loadSelectableTemplates() {
  const rows = await noticeCenterDao.listTemplates({ status: 'published' });
  return rows
    .map(row => (typeof row.get === 'function' ? row.get({ plain: true }) : row))
    .filter(template => template.enabled !== false)
    .map(template => ({
      id: template.id,
      name: template.name,
      language: template.language || 'zh-CN',
      format: template.format || 'text',
      subject: template.subject || null,
      body: String(template.body || ''),
      variables: Array.isArray(template.variableDefs) ? template.variableDefs : []
    }));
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
    requirePermission: {
      any: [
        NOTICE_PERMISSIONS.CONFIG.READ,
        NOTICE_PERMISSIONS.CONFIG.UPDATE,
        NOTICE_PERMISSIONS.SEND.EXECUTE,
        NOTICE_PERMISSIONS.TEMPLATE.WRITE
      ]
    },
    handler: async (request, reply) => {
      await ensureLoaded();
      const { booleanMap, routeMap } = await loadSubscriptionMap();
      const templates = await loadSelectableTemplates();
      return reply.result.success('获取成功', {
        channels: NOTICE_CHANNELS.map(channel => ({
          id: channel.id,
          label: channel.label,
          implemented: channel.implemented
        })),
        // 分类来自"当前生效的事件"，管理员新建分类后前端下拉自动出现
        categories: listEventCategories(),
        // 纯内容模板清单，路由表格据此选 template_id
        templates,
        events: listVisibleEvents().map(event => serializeEvent(event, booleanMap, routeMap))
      });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeSaveEventSubscriptions',
    alias: '保存事件路由表',
    method: 'PUT',
    url: '/events/:code',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.UPDATE,
    schema: {
      params: { type: 'object', required: ['code'], properties: { code: { type: 'string', maxLength: 64 } } },
      body: {
        type: 'object',
        properties: {
          // 新：完整路由行数组（表格化配置）
          routes: {
            type: 'array',
            maxItems: 50,
            items: {
              type: 'object',
              required: ['channel'],
              properties: {
                id: { type: ['integer', 'null'], minimum: 1 },
                // 一条规则可选多个渠道 / 多种语言；单值写法仍兼容旧调用方
                channel: {
                  oneOf: [
                    { type: 'string', minLength: 1, maxLength: 32 },
                    { type: 'array', minItems: 1, maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 32 } }
                  ]
                },
                language: {
                  oneOf: [
                    { type: 'string', minLength: 1, maxLength: 16 },
                    { type: 'array', minItems: 1, maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 16 } }
                  ]
                },
                description: { type: ['string', 'null'], maxLength: 500 },
                templateId: { type: ['integer', 'null'], minimum: 1 },
                enabled: { type: 'boolean' },
                autoExecute: { type: 'boolean' },
                priority: { type: 'number' },
                conditions: { type: ['string', 'null'], maxLength: 2000 }
              }
            }
          },
          // 兼容旧：{ channel: boolean } 开关映射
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

      const routes = Array.isArray(request.body.routes) ? request.body.routes : null;
      const legacy = request.body.subscriptions;

      if (!routes && (!legacy || Object.keys(legacy).length === 0)) {
        return reply.result.fail('没有需要保存的渠道');
      }

      const validateChannels = channels => {
        for (const channel of toList(channels)) {
          if (!getChannel(channel)) throw new Error(`未知渠道: ${channel}`);
          // 🔴 userConfigurable=false 只锁用户侧（个人不能在偏好里改），
          // 管理员可在路由表给任意事件配置任意已接入渠道，不再按 defaultChannels 拦截。
        }
      };

      try {
        if (routes) {
          // 全量替换该事件的路由表：先校验全部，再写入，避免半途失败留下半成品
          for (const route of routes) validateChannels(route.channel);
          const existing = (await noticeCenterDao.listSubscriptions(event.code)).map(row =>
            typeof row.get === 'function' ? row.get({ plain: true }) : row
          );
          const incomingIds = new Set(routes.filter(route => route.id).map(route => Number(route.id)));
          // 删除本次没提交的旧行（前端是全量表格）。按主键删，避免 JSON 串渠道换组合后残留旧行。
          for (const row of existing) {
            if (!row.id || !incomingIds.has(Number(row.id))) {
              await noticeCenterDao.removeSubscriptionById(event.code, row.id);
            }
          }
          for (const route of routes) {
            await noticeCenterDao.saveSubscription(event.code, route.channel, {
              id: route.id,
              description: route.description,
              language: route.language,
              templateId: route.templateId,
              enabled: route.enabled !== false,
              autoExecute: route.autoExecute !== false,
              priority: Number(route.priority || 0),
              conditions: route.conditions || null
            });
          }
        } else {
          // 旧路径：只改开关
          for (const [channel, enabled] of Object.entries(legacy)) {
            validateChannels(channel);
            await noticeCenterDao.saveSubscription(event.code, channel, enabled);
          }
        }
      } catch (err) {
        return reply.result.fail(err.message);
      }

      const { booleanMap, routeMap } = await loadSubscriptionMap();
      return reply.result.success('已保存', serializeEvent(event, booleanMap, routeMap));
    }
  });

  /* ── 事件定义管理（可增删改事件类型） ─────────────────────── */

  registerSecureRoute(fastify, {
    name: 'noticeListEventDefs',
    alias: '事件定义清单',
    method: 'GET',
    url: '/event-defs',
    requireLogin: true,
    requirePermission: { any: [NOTICE_PERMISSIONS.CONFIG.READ, NOTICE_PERMISSIONS.CONFIG.UPDATE] },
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
          // 任意事件均可改码；内置事件由前端二次确认后放行，改码级联路由与个人偏好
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

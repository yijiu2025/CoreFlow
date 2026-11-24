/**
 * 通知可用变量表接口
 *
 * `GET /notice/v1/variables` 返回模板里可以写的所有 `{{key}}`：
 *   · global —— 用户资料类变量，投递层按收件人 userId 查库自动补齐，管理员不用手填；
 *   · events —— 各事件自带的参数变量，由业务代码 / 管理员在发送时显式传入。
 *
 * 🔴 这份清单与 `constants.js` 的 NOTICE_GLOBAL_VARIABLES 同源，前端模板编辑器
 * 与发送页都读它。以前前端只能从模板自己的 variableDefs 猜「还有哪些变量能用」，
 * 结果是 {{email}} 这类明明系统会自动填的变量，管理员却不知道、也不敢写。
 *
 * @author yijiu2025
 * @since 2026-11-24
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { NOTICE_PERMISSIONS } from '../../../app/notice/permission/index.js';
import { NOTICE_GLOBAL_VARIABLES, NOTICE_VARIABLE_SOURCES } from '../../../app/notice/constants.js';
import { ensureLoaded, listVisibleEvents } from '../../../app/notice/services/event-registry.service.js';

async function registerVariableRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeVariables',
    alias: '通知可用变量',
    description: '模板可用的全局与事件变量字典',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'noticeListVariables',
    alias: '可用变量表',
    method: 'GET',
    url: '/variables',
    requireLogin: true,
    requirePermission: {
      any: [NOTICE_PERMISSIONS.CONFIG.READ, NOTICE_PERMISSIONS.TEMPLATE.WRITE, NOTICE_PERMISSIONS.SEND.EXECUTE]
    },
    handler: async (request, reply) => {
      await ensureLoaded();
      const events = listVisibleEvents()
        .filter(event => Array.isArray(event.variables) && event.variables.length > 0)
        .map(event => ({
          code: event.code,
          label: event.label,
          variables: event.variables.map(variable => ({
            key: variable.key,
            label: variable.label || variable.key,
            description: variable.description || '',
            example: variable.example || '',
            defaultValue: variable.defaultValue || '',
            required: variable.required === true,
            source: 'event',
            autoFilled: false
          }))
        }));

      return reply.result.success('获取成功', {
        global: NOTICE_GLOBAL_VARIABLES,
        sources: NOTICE_VARIABLE_SOURCES,
        events,
        note: '用户资料类变量由系统按收件人自动补齐，无需填写；事件参数类变量由发送方显式传入。'
      });
    }
  });
}

export default registerVariableRoutes;

/**
 * 全局错误处理器
 *
 * 从 `src/app.js` 抽出（2026-11-07）。这里藏着一条**必须被测试盯住的安全属性**：
 * 生产环境的非预期 500 不回显内部错误原文（否则 SQL / 路径 / 内网地址会顺着响应外泄）。
 * 正因为如此，它必须能被单独 import 驱动 —— 放在入口文件里时，任何想做单测的人
 * 都得连带 mock 静态插件（`@fastify/static` 依赖 ESM-only 的 content-disposition，
 * jest 的 CJS 运行时加载即炸），于是历史上出现过"复制一份 handler 来测"的假绿。
 *
 * 统一响应格式：ApiException 携带业务码、AJV 校验失败聚合为 400、通用错误保持原状。
 *
 * @author yijiu2025
 * @since 2026-11-07
 */
import { ApiException } from '../../../shared/exceptions.js';
import { createLogger } from '../../support/log/index.js';

const log = createLogger('app.http.error');

/** 单次响应最多回显的校验错误条数，超出只报总数（见 describeValidationFailure 的说明） */
const MAX_VALIDATION_ISSUES = 3;

/**
 * 从 AJV 的 `instancePath`（JSON Pointer，形如 `/items/0/title`）里取出用户能认出的字段名。
 *
 * 直接把 `/items/0/title` 抛给用户没有意义：斜杠和数字下标是机器的定位方式。
 * 取最后一段非数字段，因为用户要改的是「哪个字段」，不是它在数组里排第几。
 * 空路径代表错误落在整个请求体上（例如 `required` 报在父对象上）。
 *
 * @param {string} instancePath - AJV 错误项的定位路径
 * @returns {string} 面向用户的字段名
 */
function resolveFieldName(instancePath) {
  const segments = String(instancePath ?? '').split('/').filter(Boolean);
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    if (!/^\d+$/.test(segments[i])) return segments[i];
  }
  return '请求体';
}

/**
 * 把单条 AJV 校验错误翻译成中文提示
 *
 * 只覆盖真正会在业务 schema 里出现的关键字；未覆盖的（`oneOf`/`anyOf` 等组合关键字
 * 报错极其晦涩）回退到原文，宁可露出英文也不丢信息 —— 报错里少了线索，
 * 用户只会更困惑。`keyword` 本身是机器码，不适合直接展示。
 *
 * @param {object} issue - AJV 错误项（含 keyword / instancePath / params / message）
 * @returns {string} 中文提示
 */
function describeValidation(issue) {
  const params = issue.params || {};
  const field = resolveFieldName(issue.instancePath);

  switch (issue.keyword) {
    // required 报在父对象上，缺失的字段名只在 params.missingProperty 里
    case 'required':
      return `缺少必填项「${params.missingProperty || field}」`;
    case 'type':
      return `「${field}」类型不对`;
    case 'enum':
      return `「${field}」只能是这几个值之一：${(params.allowedValues || []).join('/')}`;
    case 'maxLength':
      return `「${field}」最多 ${params.limit} 个字符`;
    case 'minLength':
      return `「${field}」至少 ${params.limit} 个字符`;
    case 'pattern':
    case 'format':
      // pattern 的正则与 format 的名称对用户都是噪音，说清「格式不对」即可
      return `「${field}」格式不对`;
    case 'minimum':
      return `「${field}」不能小于 ${params.limit}`;
    case 'maximum':
      return `「${field}」不能大于 ${params.limit}`;
    case 'maxItems':
      return `「${field}」最多 ${params.limit} 项`;
    case 'minItems':
      return `「${field}」至少 ${params.limit} 项`;
    case 'additionalProperties':
      return `不认识的字段「${params.additionalProperty}」`;
    default:
      return issue.message || field;
  }
}

/**
 * 聚合一组 AJV 错误为一句给用户看的话
 *
 * 只取前若干条：一次刷 20 条没人读得下去，而且第 4 条之后往往是同一类错误
 * 在不同数组元素上重复触发（`/items/0/title`、`/items/1/title`…）。
 * 剩余条数用顿号式括注收尾，让用户知道还有问题没列出来。
 *
 * @param {Array<object>} issues - AJV 错误数组
 * @returns {string} 中文校验摘要
 */
function describeValidationFailure(issues) {
  const shown = issues.slice(0, MAX_VALIDATION_ISSUES).map(describeValidation);
  const rest = issues.length - shown.length;
  return shown.join('；') + (rest > 0 ? `（还有 ${rest} 处）` : '');
}

/**
 * 创建全局错误处理器
 *
 * @param {boolean} isProduction - 是否生产环境（控制堆栈与原文是否外泄）
 * @returns {import('fastify').ErrorHandler} Fastify 错误处理函数
 */
function createErrorHandler(isProduction) {
  return (error, request, reply) => {
    let statusCode = error.statusCode ?? error.status ?? 500;
    let bizCode = null;
    let message = error.message || '服务器内部错误';
    let data = null;

    if (error instanceof ApiException) {
      statusCode = error.statusCode;
      bizCode = error.bizCode;
      message = error.message;
      data = error.data;
    } else if (error.validation) {
      /*
       * AJV 的原始 message 是英文（`must not have more than 24 characters`），
       * 会原样出现在页面上。用户看到的是「与当前操作毫无关系的一句英文」——
       * 比如多选品类时被 kind 的列宽卡住，报的却是字符数。校验话术是给用户读的，
       * 不是给开发者读的；机器码已经在 `code` 里了。
       */
      statusCode = 400;
      message = describeValidationFailure(error.validation);
    } else if (isProduction && statusCode >= 500) {
      // 生产环境非预期 500 不回显内部错误原文（可能含 SQL/路径/内网地址）
      message = '服务器内部错误，请稍后重试';
    }

    // 500+ 记录完整错误栈，400 仅记录摘要（统一日志出口，落 logs/*.log）
    if (statusCode >= 500) {
      log.error('服务器内部错误', error, { statusCode });
    } else {
      log.warn('请求异常', { statusCode, message });
    }

    reply.status(statusCode).send({
      code: bizCode ?? statusCode,
      message,
      data: data ?? null,
      timestamp: Date.now(),
      requestId: request.id,
      stack: !isProduction ? error.stack : undefined,
      app: request.state?.appName || 'system'
    });
  };
}

export { createErrorHandler };

/**
 * 通知路由行的渠道 / 语言取值归一
 *
 * 背景（2026-11-29）：事件路由从「一行 = 事件 × 单渠道 × 单语言」升级为
 * 「一行 = 一条规则，渠道与语言都是多选」。数据库里两列存 JSON 数组字符串，
 * 但存量行、旧调用方与测试桩仍可能给单值（'email' / 'zh-CN'）。
 * 这里把「读成数组」「写成存储形态」「展开成单渠道行」三件事收在一处，
 * 避免每个消费方各写一份解析、漏掉 JSON 形态后出现"配置存在却不投递"的静默故障。
 *
 * 🔴 本文件是零依赖叶子层：DAO / API / preference.service 都可 import，不成环。
 *
 * @author yijiu2025
 * @since 2026-11-29
 */

/**
 * 把 DB 值归一成字符串数组
 *
 * 接受三种形态：数组、JSON 数组字符串（["email","inapp"]）、单值字符串（email）。
 * 非法 JSON 不当成错误：按单值处理，保证存量脏数据最多影响一行路由而不是炸掉整页。
 *
 * @param {unknown} value 原始值
 * @returns {string[]} 去空后的字符串数组
 */
function toList(value) {
  if (Array.isArray(value)) {
    return [
      ...new Set(
        value
          .filter(item => item !== null && item !== undefined)
          .map(item => String(item).trim())
          .filter(Boolean)
      )
    ];
  }
  if (value === null || value === undefined) return [];
  const raw = String(value).trim();
  if (!raw) return [];
  if (raw.startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return [
          ...new Set(
            parsed
              .filter(item => item !== null && item !== undefined)
              .map(item => String(item).trim())
              .filter(Boolean)
          )
        ];
      }
    } catch {
      /* 不是合法 JSON 就按单值处理 */
    }
  }
  return [raw];
}

/**
 * 转成落库形态：始终是 JSON 数组字符串
 *
 * 单值也包成数组，这样 (event_code, channel, language) 唯一键在"旧布尔开关"路径
 * 与"新多选路由"路径上口径一致，不会写出两种形态造成重复行。
 *
 * @param {unknown} value 原始值
 * @returns {string} JSON 数组字符串
 */
function toStored(value) {
  return JSON.stringify(toList(value));
}

/**
 * 把路由行按渠道展开成「一行一渠道」
 *
 * 既有纯函数（resolveEnabledChannels / buildUserMatrix）按单渠道建 Map，
 * 在它们入口展开即可兼容多选，不必改判定逻辑本身。传入的行应当是 plain object。
 *
 * @param {Array<object>} rows 路由行
 * @returns {Array<object>} 展开后的行数组
 */
function expandByChannel(rows) {
  const expanded = [];
  for (const row of rows || []) {
    for (const channel of toList(row && row.channel)) {
      expanded.push({ ...row, channel });
    }
  }
  return expanded;
}

export { toList, toStored, expandByChannel };

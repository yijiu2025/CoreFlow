/**
 * 封面显示位置（CSS object-position）纯函数
 *
 * 存储格式固定为 `"X% Y%"`（X 水平 / Y 垂直，各 0–100 的整数，默认 `"50% 50%"`）。
 * 后端统一归一化，前端只做展示与编辑。空串 = 未配置（按 CSS 默认居中渲染）。
 *
 * 放在独立小文件：`cover-source.js`（检索 cover 描述）与 item/collection service
 * 都需要同一套规则，避免三处各写一份、一边改了另一边没改。
 *
 * @author yijiu2025
 * @since 2026-12-19
 */

/** 默认位置（居中，与 CSS object-position 默认值一致） */
const COVER_POSITION_DEFAULT = '50% 50%';

/** 位置字符串最大长度（模型列 VARCHAR(16)） */
const COVER_POSITION_MAX = 16;

/** `"50% 50%"` 形式（两个百分数，中间空白） */
const POSITION_TWO = /^(\d{1,3}(?:\.\d+)?)%\s+(\d{1,3}(?:\.\d+)?)%$/;

/**
 * 归一化封面显示位置
 *
 * 接受 `"X% Y%"` 或 `"X Y"`（缺省百分号按百分比处理），数值夹到 0–100 并四舍五入取整；
 * 非法输入（非字符串、非数字、负数、缺分量、超长）返回空串（= 未配置，按居中渲染）。
 *
 * @param {unknown} value 原始值
 * @returns {string} 归一化后的 `"X% Y%"`；非法返回空串
 */
function normalizeCoverPosition(value) {
  if (typeof value !== 'string') return '';
  const text = value.trim().slice(0, COVER_POSITION_MAX * 2);
  if (!text) return '';
  const matched = text.match(POSITION_TWO) || text.match(/^(\d{1,3}(?:\.\d+)?)\s+(\d{1,3}(?:\.\d+)?)$/);
  if (!matched) return '';
  const x = Math.round(Number(matched[1]));
  const y = Math.round(Number(matched[2]));
  if (!Number.isFinite(x) || !Number.isFinite(y)) return '';
  if (x < 0 || x > 100 || y < 0 || y > 100) return '';
  return `${x}% ${y}%`;
}

/**
 * 读取行上的位置（空 = 默认居中）
 *
 * @param {unknown} value 存储值
 * @returns {string} 归一化后的 `"X% Y%"`，空/非法回落 `"50% 50%"`
 */
function resolveCoverPosition(value) {
  return normalizeCoverPosition(value) || COVER_POSITION_DEFAULT;
}

const coverPositionUtils = {
  normalizeCoverPosition,
  resolveCoverPosition,
  COVER_POSITION_DEFAULT,
  COVER_POSITION_MAX
};

export { normalizeCoverPosition, resolveCoverPosition, COVER_POSITION_DEFAULT, COVER_POSITION_MAX };
export default coverPositionUtils;

/**
 * 封面显示位置与缩放（CSS object-position + scale）纯函数
 *
 * 存储格式：`"X% Y%"`（仅位置，缩放默认 100%）或 `"X% Y% Z%"`（X 水平 / Y 垂直各
 * 0–100 整数；Z 缩放 100–400 整数，100% = object-fit: cover 铺满，不另外放大）。
 * 后端统一归一化，前端只做展示与编辑；空串 = 未配置（按默认居中、100% 渲染）。
 *
 * 放在独立小文件：`cover-source.js`（检索 cover 描述）与 item/collection service
 * 都需要同一套规则，避免三处各写一份、一边改了另一边没改。
 *
 * @author yijiu2025
 * @since 2026-12-19
 */

/** 默认位置（居中，与 CSS object-position 默认值一致） */
const COVER_POSITION_DEFAULT = '50% 50%';

/** 缩放默认 / 上下限（百分比：只放大不缩小，避免封面出现留白） */
const COVER_ZOOM_DEFAULT = 100;
const COVER_ZOOM_MIN = 100;
const COVER_ZOOM_MAX = 400;

/** 位置字符串最大长度（模型列 VARCHAR(16)；最长的 `"100% 100% 400%"` 14 字符） */
const COVER_POSITION_MAX = 16;

/** `"50% 50%"` / `"50% 50% 150%"` 形式（二或三个百分数，中间空白） */
const POSITION_TWO = /^(\d{1,3}(?:\.\d+)?)%\s+(\d{1,3}(?:\.\d+)?)%$/;
const POSITION_THREE = /^(\d{1,3}(?:\.\d+)?)%\s+(\d{1,3}(?:\.\d+)?)%\s+(\d{1,3}(?:\.\d+)?)%$/;
const POSITION_TWO_PLAIN = /^(\d{1,3}(?:\.\d+)?)\s+(\d{1,3}(?:\.\d+)?)$/;
const POSITION_THREE_PLAIN = /^(\d{1,3}(?:\.\d+)?)\s+(\d{1,3}(?:\.\d+)?)\s+(\d{1,3}(?:\.\d+)?)$/;

/**
 * 归一化封面显示位置（与前端 `cover-editor.ts` 同规则）
 *
 * 接受 `"X% Y%"`、`"X% Y% Z%"` 或省略百分号的纯数字形式；数值四舍五入取整，
 * X/Y 夹在 0–100、Z 夹在 100–400，越界/非法（非字符串、缺分量、超长）返回空串。
 * 缩放为 100% 时输出省略第三段的 `"X% Y%"`，保持旧数据形态。
 *
 * @param {unknown} value 原始值
 * @returns {string} 归一化后的 `"X% Y%"` 或 `"X% Y% Z%"`；非法返回空串
 */
function normalizeCoverPosition(value) {
  if (typeof value !== 'string') return '';
  const text = value.trim().slice(0, COVER_POSITION_MAX * 2);
  if (!text) return '';
  const matched =
    text.match(POSITION_THREE) ||
    text.match(POSITION_TWO) ||
    text.match(POSITION_THREE_PLAIN) ||
    text.match(POSITION_TWO_PLAIN);
  if (!matched) return '';
  const x = Math.round(Number(matched[1]));
  const y = Math.round(Number(matched[2]));
  const zoom = matched[3] !== undefined ? Math.round(Number(matched[3])) : COVER_ZOOM_DEFAULT;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom)) return '';
  if (x < 0 || x > 100 || y < 0 || y > 100) return '';
  if (zoom < COVER_ZOOM_MIN || zoom > COVER_ZOOM_MAX) return '';
  return zoom === COVER_ZOOM_DEFAULT ? `${x}% ${y}%` : `${x}% ${y}% ${zoom}%`;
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
  COVER_POSITION_MAX,
  COVER_ZOOM_DEFAULT,
  COVER_ZOOM_MIN,
  COVER_ZOOM_MAX
};

export {
  normalizeCoverPosition,
  resolveCoverPosition,
  COVER_POSITION_DEFAULT,
  COVER_POSITION_MAX,
  COVER_ZOOM_DEFAULT,
  COVER_ZOOM_MIN,
  COVER_ZOOM_MAX
};
export default coverPositionUtils;

/**
 * 设备词汇（宿主事实）—— 单一来源
 *
 * 数组序 = 优先级，**末条 = 兜底设备**。词汇经 `createThemeState({ devices })` 注入
 * 主题 store；判定由 `useRenderDevice` 负责（skinsuite 不做判定）。
 *
 * [!] 本文件不 import 任何主题库的东西。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { DeviceVocab } from 'skinsuite';

export const DEVICES: DeviceVocab[] = [
  { id: 'mobile', label: '手机端', urlKey: 'mobile' },
  { id: 'standard', label: '桌面端', urlKey: 'std' }
];

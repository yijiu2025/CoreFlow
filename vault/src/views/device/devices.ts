/**
 * 设备词汇（宿主事实）—— 单一来源
 *
 * 对齐 oauth21 `src/view/devices.ts` 的形态：一份声明 = 词汇 + 容器布线，末条 = 兜底。
 * vault 的主题包按 `<设备>/<页面>/index.vue` 分目录，两台设备各扫自己的目录树。
 *
 * [!] 本文件不 import 任何主题库的东西 —— 设备事实是宿主的决定。词汇投影经
 *     `DEVICE_VOCAB` 注入 `createThemeState({ devices })`；判定由 `device.useRenderDevice()`
 *     负责（skinsuite 不做判定）。
 *
 * @author yijiu2025
 * @since 2026-12-13（按 oauth21 架构重设计；原 2026-12-07）
 */
import type { Component } from 'vue';
import { createDeviceModule, pageContainers } from '@/device';
import type { HostDeviceInput } from '@/device';

/** 设备清单：一条 = 词汇（id/label/urlKey）+ 该设备的容器布线（序 = 优先级，末条 = 兜底） */
export const DEVICES: readonly HostDeviceInput[] = [
  {
    id: 'mobile',
    label: '手机端',
    urlKey: 'mobile',
    containers: () =>
      pageContainers(
        import.meta.glob<{ default: Component }>('../../theme/themes/default/mobile/*/index.vue', {
          eager: false
        })
      )
  },
  {
    id: 'standard',
    label: '桌面端',
    urlKey: 'std',
    containers: () =>
      pageContainers(
        import.meta.glob<{ default: Component }>('../../theme/themes/default/standard/*/index.vue', {
          eager: false
        })
      )
  }
];

/** 设备模块实例（判定接线 + 页面装配）—— 分发器经它消费 */
export const device = createDeviceModule({ devices: DEVICES });

/**
 * 词汇投影（只取 id / label / urlKey 三字段）注入主题 store
 *
 * 设备侧事实（containers 等）不进主题库 —— 两侧唯一耦合点就是这份投影。
 */
export const DEVICE_VOCAB = DEVICES.map(({ id, label, urlKey }) => ({ id, label, urlKey }));

/**
 * 设备机制层类型契约（库级别）—— 零宿主事实、零主题库依赖
 *
 * 对齐 oauth21 `src/device/types.ts` 的形状：宿主只有「一台设备的声明」这一份事实
 * （词汇 + 容器布线），机制层只认契约；词汇投影交给主题 store 注入。
 *
 * @author yijiu2025
 * @since 2026-12-13（按 oauth21 架构重设计 vault 设备识别）
 */
import type { Component } from 'vue';

/** 容器加载器（与 import.meta.glob 的取值形态一致） */
export type DeviceContainerLoader = () => Promise<{ default: Component }>;

/** 设备词汇形状（宿主纯数据三字段；注入 createThemeState({ devices }) 的投影源） */
export interface HostDeviceVocab {
  /** 设备 id = 主题包内目录名，只允许 `[a-z0-9-]` */
  id: string;
  /** 中文名（调试面板 / 日志用） */
  label: string;
  /** URL 参数后缀（`?th_<urlKey>` / `?th_color_<urlKey>`）；缺省回落 id */
  urlKey: string;
}

/** 宿主声明形态：词汇 + 该设备的容器布线构建器（一份声明，无平行结构） */
export interface HostDeviceInput extends HostDeviceVocab {
  /** 构建该设备的「页面 → 容器加载器」表（惰性：工厂装配时调用一次） */
  containers: () => ReadonlyMap<string, DeviceContainerLoader>;
}

/** 一台设备的完整形状（词汇 + 已构建的容器表；createDeviceModule 的装配产物） */
export interface HostDeviceDef extends HostDeviceVocab {
  /** 「页面 → 容器加载器」表 */
  containers: ReadonlyMap<string, DeviceContainerLoader>;
}

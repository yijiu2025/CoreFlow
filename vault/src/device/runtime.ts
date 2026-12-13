/**
 * 设备模块运行时工厂 —— `createDeviceModule({ devices })`（库级别）
 *
 * 与 oauth21 `src/device/runtime.ts` 同一装配语言：设备的事实（词汇 + 容器布线）在宿主，
 * 本工厂只收契约。宿主调一次得到模块实例，分发器经实例消费 `useRenderDevice` /
 * `useDevicePage`；词汇校验收口保证输出 ⊆ 词汇表。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { computed, defineAsyncComponent, onMounted } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import type { Component } from 'vue';
import { useRoute } from 'vue-router';
import { resolveRenderDevice } from './resolve/render-device';
import { viewportDevice } from './resolve/viewport';
import { lookupContainer } from './tools';
import type { DeviceContainerLoader, HostDeviceDef, HostDeviceInput } from './types';

/** createDeviceModule 的注入契约 */
export interface DeviceModuleOptions {
  /** 设备清单（数组序 = 优先级，**末条 = 兜底设备**） */
  devices: readonly HostDeviceInput[];
}

/** 设备模块实例（宿主持有一个） */
export interface DeviceModule {
  /** 当前该渲染的设备 id —— 保证 ⊆ 词汇表（非法值落末条 + dev 警告一次） */
  useRenderDevice(): Readonly<Ref<string>>;
  /** 设备页装配：判定 + 容器 Map + 挂载预热 */
  useDevicePage(page: string): ComputedRef<Component | undefined>;
}

export function createDeviceModule(options: DeviceModuleOptions): DeviceModule {
  const DEVICE_DEFS: readonly HostDeviceDef[] = options.devices.map(({ id, label, urlKey, containers }) => ({
    id,
    label,
    urlKey,
    containers: containers()
  }));

  const deviceIds = (): string[] => DEVICE_DEFS.map(d => d.id);
  const FALLBACK_ID = DEVICE_DEFS[DEVICE_DEFS.length - 1]?.id ?? '';
  const KNOWN_IDS = new Set(DEVICE_DEFS.map(d => d.id));
  const resolveContainerOf = (id: string, page: string): DeviceContainerLoader =>
    lookupContainer(DEVICE_DEFS, id, page);

  /** dev 下同一非法 id 只警告一次 */
  const warnedUnknown = new Set<string>();

  function useRenderDevice(): Readonly<Ref<string>> {
    const route = useRoute();
    return computed(() => {
      const raw = resolveRenderDevice(route.query, viewportDevice().value);
      if (KNOWN_IDS.has(raw)) return raw;
      if (import.meta.env.DEV && !warnedUnknown.has(raw)) {
        warnedUnknown.add(raw);
        console.warn(
          `[device] ?device=${raw} 不在设备清单内，已落兜底「${FALLBACK_ID}」` +
            `（清单：${[...KNOWN_IDS].join(' / ')}）`
        );
      }
      return FALLBACK_ID;
    });
  }

  function useDevicePage(page: string): ComputedRef<Component | undefined> {
    const device = useRenderDevice();
    const deviceComponents = new Map(deviceIds().map(id => [id, defineAsyncComponent(resolveContainerOf(id, page))]));
    const activeComponent = computed<Component | undefined>(() => deviceComponents.get(device.value)!);

    onMounted(() => {
      for (const id of deviceIds()) {
        void resolveContainerOf(id, page)().catch(() => {});
      }
    });

    return activeComponent;
  }

  return { useRenderDevice, useDevicePage };
}

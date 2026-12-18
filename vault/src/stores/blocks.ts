/**
 * 积木库 store（`/api/vault/v1/blocks` 的全局缓存）
 *
 * 🔴 积木库是**全局共享的配置数据**：条目详情、新建页、模板管理三端都要读它
 *    来判断「哪些积木存活 / 长什么样」。此前每个页面在 `onMounted` 里各自
 *    `fetchBlocks(true)`，结果是**每次点开一条内容都重新拉一次全量积木清单**，
 *    海量重复请求。
 *
 * 这里的职责只有两件事：
 *  ① **缓存**——已加载过且非 force 直接返回缓存，切页 / 点内容不再重复打接口；
 *  ② **并发去重**——首屏多个组件同时 `load()` 共用同一个 Promise，只发一条请求。
 *
 * [!] 缓存失效时机（写操作后必须 `load(true)` 强制重取）：
 *    · 新建 / 更新 / 启停 / 卸载 / 删除积木（模板管理页）
 *    · 登录态变化（登出 / 换账号时由 session store 调 `reset()` 清空）
 *
 * [!] 加载失败给空数组兜底而非抛错：各端原本就是「失败降级放行」语义
 *    （`blockAlive(code, null)` 返回 true，不把整页板块藏没）。失败不写缓存标记，
 *    下次进入页面还能重试。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { fetchBlocks } from '@/api/vault';
import type { VaultBlock } from '@/api/types';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:blocks');

export const useBlocksStore = defineStore('vaultBlocks', () => {
  /** 全量积木（含停用项，与 `includeDisabled=1` 同口径——详情/新建需要用它判存活） */
  const blocks = ref<VaultBlock[]>([]);
  const loading = ref(false);
  /** 是否已成功加载过一次（空列表也算已加载，避免反复请求） */
  const loaded = ref(false);
  /** 服务端下发的管理能力标记（模板管理页用） */
  const canManage = ref(false);
  /** 加载中 Promise（并发去重） */
  let pending: Promise<VaultBlock[]> | null = null;

  /** 按编码索引（各端判存活 / 按 code 查积木用） */
  const byCode = computed(() => {
    const map = new Map<string, VaultBlock>();
    for (const block of blocks.value) map.set(block.code, block);
    return map;
  });

  /**
   * 加载积木库（幂等）
   *
   * @param force 强制重取（写操作后调用，无视缓存）
   * @returns 积木数组；加载失败时返回当前缓存（通常为空数组）兜底
   */
  async function load(force = false): Promise<VaultBlock[]> {
    if (!force && loaded.value) return blocks.value;
    if (pending && !force) return pending;
    loading.value = true;
    const request: Promise<VaultBlock[]> = fetchBlocks(true)
      .then(res => {
        blocks.value = res.blocks ?? [];
        canManage.value = Boolean(res.canManage);
        loaded.value = true;
        return blocks.value;
      })
      .catch(error => {
        // 积木库缺失 ≠ 积木被删：保留已有缓存，各端 blockAlive 降级放行
        log.warn('积木库加载失败，各端按降级放行处理', error);
        return blocks.value;
      })
      .finally(() => {
        // 只有自己还是当前请求时才清 pending，避免 force 重取时被旧请求的 finally 误清
        if (pending === request) {
          pending = null;
        }
        loading.value = false;
      });
    pending = request;
    return request;
  }

  /** 强制重取（写操作后调用；语义同 load(true)） */
  function refresh(): Promise<VaultBlock[]> {
    return load(true);
  }

  /** 清空缓存（登出 / 换账号时用，避免下一个人看到上一个人的积木库） */
  function reset(): void {
    blocks.value = [];
    canManage.value = false;
    loaded.value = false;
    pending = null;
  }

  return { blocks, byCode, canManage, loading, loaded, load, refresh, reset };
});

/**
 * 集合树 store（服务端下发的唯一入口）
 *
 * 🔴 集合树是**全局共享数据**：库浏览页、条目详情页、集合管理页、上传页都要读同一棵树。
 *    这里的职责只有两件事：
 *      ① **缓存**——树已经加载过就直接返回，切换页面 / 点击内容不再重复打 `/collections`；
 *      ② **并发去重**——首屏多个页面同时 `load()` 时共用同一个 Promise，只发一条请求。
 *
 * [!] 缓存失效的时机（**写操作后必须 force 重取**）：
 *    · 新建集合（集合管理页 / 上传页新建目录）
 *    · 改集合（改名、改封面、改文档、拖拽换父级、排序）
 *    · 删集合
 *    以上动作完成之后调用 `load(true)`，保证库页侧栏 / 详情页面包屑立刻同步，
 *    而不是"改了集合但页面还是旧数据"。
 *
 * [!] 加载失败给空数组兜底而非抛错：树是"增强数据"，缺失时页面应降级（侧栏空、
 *    下拉空），而不是白屏。失败不写缓存标记，下次进入页面还能重试。
 *
 * @author yijiu2025
 * @since 2026-12-16
 */
import { ref } from 'vue';
import { defineStore } from 'pinia';
import { fetchCollections } from '@/api/vault';
import type { VaultCollection } from '@/api/types';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:collections');

export const useCollectionsStore = defineStore('vaultCollections', () => {
  /** 集合树（后端原始树形结构，不在这里摊平） */
  const collections = ref<VaultCollection[]>([]);
  const loading = ref(false);
  /** 是否已经成功加载过一次（空树也算已加载，避免反复请求） */
  const loaded = ref(false);
  /** 加载中 Promise（并发去重） */
  let pending: Promise<VaultCollection[]> | null = null;

  /**
   * 加载集合树（幂等）
   *
   * @param force 强制重取（写操作后调用，无视缓存）
   * @returns 集合树数组；加载失败时返回空数组兜底
   */
  async function load(force = false): Promise<VaultCollection[]> {
    if (!force && loaded.value) return collections.value;
    if (pending && !force) return pending;
    loading.value = true;
    const request = fetchCollections()
      .then(list => {
        collections.value = list;
        loaded.value = true;
        return list;
      })
      .catch(error => {
        // 增强数据缺失不该白屏：保留已有缓存（若有），页面侧自行降级
        log.warn('集合树加载失败，页面按空树降级', error);
        return collections.value;
      })
      .finally(() => {
        loading.value = false;
        pending = null;
      });
    pending = request;
    return request;
  }

  /** 强制重取（写操作后调用；语义同 load(true)） */
  function refresh(): Promise<VaultCollection[]> {
    return load(true);
  }

  /** 清空缓存（登出 / 换账号时用，避免下一个人看到上一个人的集合） */
  function reset(): void {
    collections.value = [];
    loaded.value = false;
    pending = null;
  }

  return { collections, loading, loaded, load, refresh, reset };
});

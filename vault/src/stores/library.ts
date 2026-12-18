/**
 * 库浏览数据缓存 store（`/catalog` 统计条 + `/search` 结果集）
 *
 * 🔴 背景：库浏览页（`Library.vue`）每次挂载都会 `refresh()`，连同「点内容进详情再返回
 *    库页」也会重新挂载组件 → 每次都在发 `GET /catalog` 与 `GET /search`。两个都是
 *    读多写少的数据，没必要每次重复请求：
 *
 *   · `/catalog`  totals（当前档位的 items / unfiled）→ 全局只缓存一份，写操作后失效；
 *   · `/search`   结果集按「完整查询参数」做 key 缓存（同一筛选 + 同页码命中直接复用）；
 *                 翻页/换筛选是新的查询自然重新请求。
 *
 * [!] 失效机制（写操作后必须让缓存失效）：
 *     `api/vault.ts` 里的写接口（建/改/删条目、传/删文件、发布、集合增删改）成功后
 *     会调用 `bumpVaultCacheVersion()` 自增版本号；本 store 每次读之前比对版本号，
 *     变了就清空 catalog 标记与 search 缓存，并重取最新数据。
 *     不依赖各页面 manually `loadResults()` 的时机 —— 详情页里传图 / 改元数据 /
 *     删除后回到库页，看到的也是最新数据。
 *
 * [!] 加载失败兜底：catalog 失败保留上一次缓存（若有）；search 失败不写缓存（下次还能重试），
 *     调用方按原逻辑把错误显示出来。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { ref } from 'vue';
import { defineStore } from 'pinia';
import { fetchCatalog, searchItems } from '@/api/vault';
import type { VaultCatalog, VaultSearchParams, VaultSearchResult } from '@/api/types';
import { getVaultCacheVersion } from '@/api/cache-version';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:library');

/** 把检索参数序列化成稳定 key（对象属性按固定字段顺序拼，避免属性顺序不同导致 key 不一致） */
function searchKey(params: VaultSearchParams): string {
  const collection = Array.isArray(params.collection)
    ? params.collection.join(',')
    : params.collection == null
      ? ''
      : String(params.collection);
  return JSON.stringify([
    params.q ?? '',
    (params.templateId ?? []).join(','),
    collection,
    (params.tags ?? []).join(','),
    params.visibility ?? '',
    params.mine ? 1 : 0,
    params.sort ?? '',
    params.page ?? 1,
    params.pageSize ?? 24
  ]);
}

export const useLibraryStore = defineStore('vaultLibrary', () => {
  /** 状态统计条（只含 totals） */
  const catalog = ref<VaultCatalog>({});
  const catalogLoaded = ref(false);
  let catalogPending: Promise<VaultCatalog> | null = null;

  /** 检索结果缓存：key = 完整查询参数 */
  const searchCache = new Map<string, VaultSearchResult>();
  /** 在途检索去重：同一 key 并发请求共用同一个 Promise */
  const searchPending = new Map<string, Promise<VaultSearchResult>>();

  /** 上次同步的写操作版本号；版本变化即视为全部缓存失效 */
  let seenVersion = getVaultCacheVersion();

  function syncVersion(): void {
    const current = getVaultCacheVersion();
    if (current === seenVersion) return;
    seenVersion = current;
    catalogLoaded.value = false;
    catalogPending = null;
    searchCache.clear();
    searchPending.clear();
  }

  /**
   * 读状态统计条（`/catalog`）
   *
   * @param force 强制重取（手动刷新按钮用）
   * @returns 统计条；失败时返回当前缓存（首次失败为空对象）
   */
  async function loadCatalog(force = false): Promise<VaultCatalog> {
    syncVersion();
    if (!force && catalogLoaded.value) return catalog.value;
    if (!force && catalogPending) return catalogPending;
    const request: Promise<VaultCatalog> = fetchCatalog()
      .then(result => {
        catalog.value = result;
        catalogLoaded.value = true;
        return result;
      })
      .catch(error => {
        log.warn('状态统计加载失败，沿用已有缓存', error);
        return catalog.value;
      })
      .finally(() => {
        if (catalogPending === request) catalogPending = null;
      });
    catalogPending = request;
    return request;
  }

  /**
   * 检索（`/search`，按查询参数缓存）
   *
   * @param params 检索参数
   * @param force 强制重取（手动刷新按钮用）
   * @returns 检索结果；请求失败向上抛出（不写缓存）
   */
  async function search(params: VaultSearchParams, force = false): Promise<VaultSearchResult> {
    syncVersion();
    const key = searchKey(params);
    if (!force) {
      const cached = searchCache.get(key);
      if (cached) return cached;
      const pending = searchPending.get(key);
      if (pending) return pending;
    }
    const request: Promise<VaultSearchResult> = searchItems(params)
      .then(result => {
        searchCache.set(key, result);
        return result;
      })
      .finally(() => {
        if (searchPending.get(key) === request) searchPending.delete(key);
      });
    searchPending.set(key, request);
    return request;
  }

  /** 清空缓存（登出 / 换账号时用，避免下一个人看到上一个人的库数据） */
  function reset(): void {
    catalog.value = {};
    catalogLoaded.value = false;
    catalogPending = null;
    searchCache.clear();
    searchPending.clear();
    seenVersion = getVaultCacheVersion();
  }

  return { catalog, catalogLoaded, loadCatalog, search, reset };
});

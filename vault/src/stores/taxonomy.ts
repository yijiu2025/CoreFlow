/**
 * 权威枚举 store（roles 由后端积木 fileSlots 聚合 + 展示元数据）
 *
 * 🔴 本 store 是前端读取「有哪些文件 role、每类什么契约、展示文案」的**唯一入口**。
 *    品类（category）已从闭集改为「模板即类别」：类别清单走 `/templates`，
 *    不要再往这里加 kinds —— 那是已删除的历史概念。
 *    服务端 `src/app/vault/services/taxonomy.service.js` 经 `/api/vault/v1/taxonomy`
 *    下发 role 契约；改 role 只需改后端，前端零发版。
 *
 * [!] 加载是**幂等且并发去重**的：全局只发一条 /taxonomy 请求，后到者等同一份结果。
 *    taxonomy 是全局静态数据（不随用户变），一次加载终身缓存，不做 force 重取。
 *
 * [!] 加载失败给空兜底而非抛错：这是个"增强数据"，缺失时页面应降级
 *    （role 名回落 key），而不是白屏。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { fetchTaxonomy } from '@/api/vault';
import type { VaultTaxonomy } from '@/api/types';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:taxonomy');

/** taxonomy 里一个 role 的条目 */
export type TaxonomyRole = VaultTaxonomy['roles'][number];

export const useTaxonomyStore = defineStore('taxonomy', () => {
  const data = ref<VaultTaxonomy | null>(null);
  const loading = ref(false);
  /** 并发去重：后到者等同一个 Promise，避免首屏多个组件各发一条 */
  let pending: Promise<VaultTaxonomy | null> | null = null;

  const roles = computed<TaxonomyRole[]>(() => data.value?.roles ?? []);

  /** 按 key 取 role 条目 */
  function role(key: string): TaxonomyRole | null {
    return roles.value.find(r => r.key === key) ?? null;
  }

  /** role 中文名（未命中回落 key） */
  function roleName(key: string): string {
    return role(key)?.label || key;
  }

  /**
   * 加载权威枚举（幂等）
   *
   * @returns taxonomy 数据；加载失败时返回 null（调用方按空兜底处理）
   */
  async function load(): Promise<VaultTaxonomy | null> {
    if (data.value) return data.value;
    if (pending) return pending.catch(() => null);
    loading.value = true;
    pending = fetchTaxonomy()
      .then(result => {
        data.value = result;
        return result;
      })
      .catch(error => {
        // 增强数据缺失不该白屏：留空，页面侧回落成 key
        log.debug('加载权威枚举失败，role 展示回落为 key', error);
        return null;
      })
      .finally(() => {
        loading.value = false;
        pending = null;
      });
    return pending;
  }

  return {
    data,
    loading,
    roles,
    role,
    roleName,
    load
  };
});

/**
 * 权威枚举 store（kind / role 闭集 + 展示元数据）
 *
 * 🔴 本 store 是前端读取「有哪些品类、每类什么契约、展示文案」的**唯一入口**。
 *    原 `constants/vault.ts` 的 KINDS / KIND_META 硬编码已搬到服务端
 *    `src/app/vault/utils/kind.js`，经 `/api/vault/v1/taxonomy` 下发。
 *    改品类只需改后端，前端零发版。提示词真相源已 DB 化（模板 aiPrompt），
 *    本 store 的 aiPrompt 等展示字段仅作空壳兜底。
 *
 * [!] 加载是**幂等且并发去重**的：全局只发一条 /taxonomy 请求，后到者等同一份结果。
 *    taxonomy 是全局静态数据（不随用户变），一次加载终身缓存，不做 force 重取。
 *
 * [!] 加载失败给空兜底而非抛错：这是个"增强数据"，缺失时页面应降级（品类名回落 key），
 *    而不是白屏。判据跟 fetchTaxonomy 的注释一致——失败不阻塞页面。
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

/** taxonomy 里一个 kind 的完整条目（含展示字段） */
export type TaxonomyKind = VaultTaxonomy['kinds'][number];
/** taxonomy 里一个 role 的条目 */
export type TaxonomyRole = VaultTaxonomy['roles'][number];

export const useTaxonomyStore = defineStore('taxonomy', () => {
  const data = ref<VaultTaxonomy | null>(null);
  const loading = ref(false);
  /** 并发去重：后到者等同一个 Promise，避免首屏多个组件各发一条 */
  let pending: Promise<VaultTaxonomy | null> | null = null;

  const kinds = computed<TaxonomyKind[]>(() => data.value?.kinds ?? []);
  const roles = computed<TaxonomyRole[]>(() => data.value?.roles ?? []);
  /** 品类闭集（顺序即展示顺序，来自后端权威声明） */
  const kindIds = computed<string[]>(() => kinds.value.map(k => k.key));

  /** 按 key 取品类；未加载 / 未知 key 返回 null */
  function kind(key: string): TaxonomyKind | null {
    return kinds.value.find(k => k.key === key) ?? null;
  }

  /** 是否合法 kind（替换原 constants 的 isVaultKind） */
  function isVaultKind(value: unknown): boolean {
    return typeof value === 'string' && kindIds.value.includes(value);
  }

  /** 品类中文名（未命中回落 key，避免空白） */
  function kindName(key: string): string {
    return kind(key)?.name || key || '—';
  }

  /** 品类一句话说明 */
  function kindHint(key: string): string {
    return kind(key)?.hint || '';
  }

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
        log.debug('加载权威枚举失败，品类展示回落为 key', error);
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
    kinds,
    roles,
    kindIds,
    kind,
    isVaultKind,
    kindName,
    kindHint,
    role,
    roleName,
    load
  };
});

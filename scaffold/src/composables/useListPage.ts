/**
 * 列表页通用状态（分页 / 加载 / 错误 / 刷新）
 *
 * 各页面的差异只在「取数函数」与「查询条件」，分页与错误处理不该各写一遍。
 *
 * 两个扩展点覆盖"复杂列表页"的常见需求，而不把业务塞进本文件：
 *   · `beforeLoad`：每次取数前调用（同步地址栏 / 清空勾选），保证所有取数入口一致；
 *   · `toPayload`：query → 取数载荷的映射（默认剔除空串 / null / undefined）。
 *     复杂页的 `noRole: false` 要转成 undefined 才不下发，就用这个钩子覆盖。
 *
 * @author yijiu2025
 * @since 2026-11-09
 */
import { computed, reactive, ref, type ComputedRef, type Ref } from 'vue';

/** 列表取数函数签名 */
export type ListFetcher<T> = (query: Record<string, unknown>) => Promise<{ rows: T[]; total: number }>;

/** 列表查询对象的最小形状（分页字段 + 任意筛选字段） */
export type ListQuery = { pageNum: number; pageSize: number } & Record<string, unknown>;

/** 泛型 Q 的最小约束：只钉分页两字段，筛选字段由各页自己的 interface 声明（无需索引签名） */
export type MinListQuery = { pageNum: number; pageSize: number };

/** 通用列表状态 */
export interface ListState<T, Q extends MinListQuery = ListQuery> {
  rows: Ref<T[]>;
  total: Ref<number>;
  loading: Ref<boolean>;
  errorMessage: Ref<string>;
  query: Q;
  pageCount: ComputedRef<number>;
  load: () => Promise<void>;
  search: () => void;
  reset: (defaults?: Record<string, unknown>) => void;
  turnPage: (delta: number) => void;
}

/** 扩展点（都不传时行为与最初版本一致） */
export interface UseListPageOptions<Q extends MinListQuery = ListQuery> {
  /** 每次真正取数前调用：同步地址栏、清空勾选等副作用放这里，覆盖所有取数入口 */
  beforeLoad?: () => void;
  /** query → 取数载荷；默认剔除空串 / null / undefined */
  toPayload?: (query: Q) => Record<string, unknown>;
}

/**
 * 创建通用列表状态
 *
 * @param fetcher 取数函数（接收 query 映射后的载荷）
 * @param defaults 额外筛选条件默认值（会合并进 query）
 * @param options 扩展点（beforeLoad / toPayload）
 * @returns 列表状态与方法
 */
export function useListPage<T, Q extends MinListQuery = ListQuery>(
  fetcher: ListFetcher<T>,
  defaults: Record<string, unknown> = {},
  options: UseListPageOptions<Q> = {}
): ListState<T, Q> {
  const rows = ref<T[]>([]) as Ref<T[]>;
  const total = ref(0);
  const loading = ref(false);
  const errorMessage = ref('');
  const query = reactive({ pageNum: 1, pageSize: 20, ...defaults }) as Q;

  const pageCount = computed(() => Math.max(1, Math.ceil(total.value / query.pageSize)));

  /** 默认载荷：空串 / null / undefined 不下发（后端 schema 对空值可能直接 400） */
  function defaultToPayload(q: Q): Record<string, unknown> {
    const payload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(q as Record<string, unknown>)) {
      if (value === '' || value === null || value === undefined) continue;
      payload[key] = value;
    }
    return payload;
  }

  /**
   * 加载当前页
   *
   * @returns 无
   */
  async function load(): Promise<void> {
    // 所有取数入口（搜索 / 翻页 / 重置 / 刷新 / 业务成功后回填）都先走这里，
    // 地址栏同步与勾选清空不会漏掉任何一处。
    options.beforeLoad?.();
    loading.value = true;
    errorMessage.value = '';
    try {
      const payload = options.toPayload ? options.toPayload(query) : defaultToPayload(query);
      const result = await fetcher(payload);
      rows.value = result.rows;
      total.value = result.total;
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : '加载失败';
      rows.value = [];
      total.value = 0;
    } finally {
      loading.value = false;
    }
  }

  /** 查询（回第一页） */
  function search(): void {
    query.pageNum = 1;
    void load();
  }

  /**
   * 重置筛选条件
   *
   * @param extra 要恢复的默认值
   */
  function reset(extra: Record<string, unknown> = {}): void {
    const mutable = query as Record<string, unknown>;
    for (const key of Object.keys(defaults)) mutable[key] = defaults[key];
    Object.assign(mutable, extra);
    query.pageNum = 1;
    void load();
  }

  /**
   * 翻页
   *
   * @param delta 页码增量（-1 / 1）
   */
  function turnPage(delta: number): void {
    const next = query.pageNum + delta;
    if (next < 1 || next > pageCount.value) return;
    query.pageNum = next;
    void load();
  }

  return { rows, total, loading, errorMessage, query, pageCount, load, search, reset, turnPage };
}

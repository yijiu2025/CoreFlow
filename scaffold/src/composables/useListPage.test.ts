/**
 * useListPage 单测（真实加载 composable）
 *
 * 覆盖：首屏取数 / 空值过滤 / 分页边界 / 搜索回第一页 / 重置 / 错误态。
 * fetcher 是测试内自己写的假实现，但被测的 useListPage 是真实模块 —— 不是手写常量自测。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { describe, it, expect, vi } from 'vitest';
import { useListPage } from './useListPage';

describe('useListPage', () => {
  it('首屏按默认分页取数，rows/total/pageCount 正确', async () => {
    const fetcher = vi.fn(async (_query: Record<string, unknown>) => ({ rows: [{ id: 1 }, { id: 2 }], total: 42 }));
    const s = useListPage(fetcher);
    await s.load();
    expect(fetcher).toHaveBeenCalledTimes(1);
    // 默认分页 + 无筛选时，下发的 query 只有分页字段
    expect(fetcher.mock.calls[0][0]).toEqual({ pageNum: 1, pageSize: 20 });
    expect(s.rows.value).toHaveLength(2);
    expect(s.total.value).toBe(42);
    expect(s.pageCount.value).toBe(3); // ceil(42/20)
  });

  it('空串 / null / undefined 的筛选值不下发（避免后端 schema 400）', async () => {
    const fetcher = vi.fn(async (_query: Record<string, unknown>) => ({ rows: [], total: 0 }));
    const s = useListPage(fetcher, { keyword: '', deptId: null, status: undefined });
    await s.load();
    expect(fetcher.mock.calls[0][0]).toEqual({ pageNum: 1, pageSize: 20 });
  });

  it('默认值中的有效筛选会随查询下发', async () => {
    const fetcher = vi.fn(async (_query: Record<string, unknown>) => ({ rows: [], total: 0 }));
    const s = useListPage(fetcher, { status: 1 });
    await s.load();
    expect(fetcher.mock.calls[0][0]).toMatchObject({ status: 1 });
  });

  it('翻页受 pageCount 边界约束', async () => {
    const fetcher = vi.fn(async (_query: Record<string, unknown>) => ({ rows: [], total: 40 })); // 2 页
    const s = useListPage(fetcher);
    await s.load();
    s.turnPage(1);
    expect(s.query.pageNum).toBe(2);
    s.turnPage(1); // 已到末页，不动
    expect(s.query.pageNum).toBe(2);
    s.turnPage(-1);
    expect(s.query.pageNum).toBe(1);
    s.turnPage(-1); // 已到首页，不动
    expect(s.query.pageNum).toBe(1);
  });

  it('search 回第一页；reset 恢复默认值并回第一页', async () => {
    const fetcher = vi.fn(async (_query: Record<string, unknown>) => ({ rows: [], total: 100 }));
    const s = useListPage(fetcher, { keyword: '' });
    await s.load();
    s.query.pageNum = 4;
    s.query.keyword = 'abc';
    s.search();
    expect(s.query.pageNum).toBe(1);
    expect(s.query.keyword).toBe('abc'); // search 不清筛选
    s.reset();
    expect(s.query.keyword).toBe(''); // reset 恢复默认
    expect(s.query.pageNum).toBe(1);
  });

  it('取数抛错时进入错误态并清空列表', async () => {
    const fetcher = vi.fn(async (_query: Record<string, unknown>) => {
      throw new Error('网络炸了');
    });
    const s = useListPage(fetcher);
    await s.load();
    expect(s.errorMessage.value).toBe('网络炸了');
    expect(s.rows.value).toEqual([]);
    expect(s.total.value).toBe(0);
    expect(s.loading.value).toBe(false);
  });

  it('pageSize 变化时 pageCount 重算', async () => {
    const s = useListPage(async () => ({ rows: [], total: 100 }));
    await s.load();
    expect(s.pageCount.value).toBe(5); // 100/20
    s.query.pageSize = 50;
    expect(s.pageCount.value).toBe(2); // 100/50
  });

  it('beforeLoad 在每次取数前调用（覆盖 search / 翻页 / 重置所有入口）', async () => {
    const beforeLoad = vi.fn();
    const s = useListPage(async () => ({ rows: [], total: 100 }), { keyword: '' }, { beforeLoad });
    await s.load(); // ① 首屏
    s.query.pageNum = 4;
    s.search(); // ② 搜索
    s.turnPage(1); // ③ 翻页
    s.reset(); // ④ 重置
    expect(beforeLoad).toHaveBeenCalledTimes(4);
  });

  it('toPayload 覆盖默认映射：false 转 undefined 后不下发', async () => {
    const fetcher = vi.fn(async (_query: Record<string, unknown>) => ({ rows: [], total: 0 }));
    const s = useListPage(
      fetcher,
      { noRole: false, keyword: '' },
      {
        toPayload: q => ({
          pageNum: q.pageNum,
          pageSize: q.pageSize,
          keyword: q.keyword || undefined,
          noRole: q.noRole || undefined
        })
      }
    );
    await s.load();
    expect(fetcher.mock.calls[0][0]).toEqual({ pageNum: 1, pageSize: 20 });
    s.query.noRole = true;
    await s.load();
    expect(fetcher.mock.calls[1][0]).toEqual({ pageNum: 1, pageSize: 20, noRole: true });
  });

  it('泛型 Q 保留筛选字段类型（deptId: number | null）', async () => {
    interface Q {
      pageNum: number;
      pageSize: number;
      deptId: number | null;
    }
    const s = useListPage<{ id: number }, Q>(
      async () => ({ rows: [{ id: 1 }], total: 1 }),
      { deptId: null }
    );
    s.query.deptId = 12; // 类型层面允许赋值 number
    expect(s.query.deptId).toBe(12);
  });
});

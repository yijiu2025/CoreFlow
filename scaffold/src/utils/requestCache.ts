/**
 * 请求级短时缓存（staleness 窗口）
 *
 * 只解决一件事：同一份"几乎不会变"的辅助数据，在窗口期内被多个页面反复取。
 * 典型场景是部门树、用户下拉选项、应用目录 —— 进「用户管理」要部门树，进
 * 「角色管理」也要应用目录，来回切几次就打几次，而它们一分钟内根本不会变。
 *
 * 🔴 三条边界，写错就会变成 bug：
 *    · **只给读**：这是给 onMounted 里那次"进页面顺手取一份"用的，任何**用户主动
 *      触发**的取数（搜索 / 翻页 / 保存后回填 / 点刷新）都必须绕过它，否则刚保存完
 *      看到的还是旧数据；
 *    · **失败不缓存**：抛错就丢掉，不记住这个错误 —— 否则后端恢复后还要等窗口过去；
 *    · **必须有失效入口**：写操作所在的页面要调 `invalidateCache(前缀)`，
 *      不然 TTL 内跨页会看到旧名单（部门改名、应用导入都会踩到）。
 *
 * 并发同一 key 只发一次（in-flight 去重），避免多个组件同时挂载时的重复请求。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */

/** 一条已完成的缓存记录 */
interface CacheEntry {
  /** 写入时间（毫秒时间戳） */
  at: number;
  /** 取数结果 */
  value: unknown;
}

/** 已完成的缓存条目 */
const store = new Map<string, CacheEntry>();
/** 正在进行中的请求（同 key 复用一个 Promise） */
const pending = new Map<string, Promise<unknown>>();

/**
 * 取一份短时缓存的数据
 *
 * @param key 缓存键，建议用 `域:对象` 形式（如 `dept:tree`），便于前缀失效
 * @param fetcher 真实取数函数
 * @param ttlMs 窗口期（毫秒），默认 60 秒
 * @returns 取数结果
 */
function cachedGet<T>(key: string, fetcher: () => Promise<T>, ttlMs = 60_000): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return Promise.resolve(hit.value as T);

  const inflight = pending.get(key);
  if (inflight) return inflight as Promise<T>;

  const task = fetcher()
    .then(value => {
      store.set(key, { at: Date.now(), value });
      pending.delete(key);
      return value;
    })
    .catch((err: unknown) => {
      /* 失败不缓存：后端恢复后不该再等一个窗口期 */
      pending.delete(key);
      throw err;
    });

  pending.set(key, task);
  return task;
}

/**
 * 失效缓存
 *
 * @param prefix 前缀；不传则清空全部。传 `dept:` 会清掉所有以它开头的键
 */
function invalidateCache(prefix?: string): void {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of [...store.keys()]) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}

export { cachedGet, invalidateCache };

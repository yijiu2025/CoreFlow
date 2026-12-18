/**
 * 藏宝阁写操作版本号（读缓存失效信号）
 *
 * 🔴 库页的 `/catalog` 与 `/search` 结果走 `stores/library.ts` 缓存；凡是会改变
 *    条目数据 / 统计数字的写操作成功后，调用 `bumpVaultCacheVersion()` 自增版本，
 *    读缓存下次访问时发现版本变化即清空重取，避免「改了数据但库页还是旧列表」。
 *
 * 独立成模块（不依赖 pinia / store）：`api/vault.ts` 的写接口可以直接引用，
 * 不会和 store 形成循环依赖。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
let vaultCacheVersion = 0;

/** 写操作成功后调用：让库页读缓存失效（版本号变化） */
export function bumpVaultCacheVersion(): void {
  vaultCacheVersion += 1;
}

/** 读当前版本号（store 在读写缓存前比对） */
export function getVaultCacheVersion(): number {
  return vaultCacheVersion;
}

/**
 * 缓存页面的「重新进入」处理
 *
 * 页面被 `<KeepAlive>` 缓存后 `onMounted` 只跑第一次，第二次进来用的是原样保留
 * 的现场（筛选、分页、滚动都还在）—— 这正是我们想要的。
 *
 * 但有一种情况必须重新取数：**带着不同的 query 跳进来**。例如用户管理页首次是
 * 无参进入，之后从别处点 `/system/user?keyword=张`，地址栏变了而页面还是上一批
 * 数据，用户会以为搜索坏了。
 *
 * 判据用 `route.fullPath` 全等：原样返回（含从详情页返回列表）不动数据，
 * query 变了才重新取数。首次挂载时 `onMounted` 先记下 fullPath，紧接着的
 * `onActivated` 会判等 ⇒ 不会重复取一次。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import { onActivated, onMounted } from 'vue';
import { useRoute } from 'vue-router';

/**
 * 缓存页面在「query 变了」时重新取数
 *
 * @param reload 重新取数（可含地址栏还原逻辑）
 */
function useActivatedRefresh(reload: () => void | Promise<void>): void {
  const route = useRoute();
  let lastPath = '';

  onMounted(() => {
    lastPath = route.fullPath;
  });

  onActivated(() => {
    if (route.fullPath === lastPath) return;
    lastPath = route.fullPath;
    void reload();
  });
}

export { useActivatedRefresh };

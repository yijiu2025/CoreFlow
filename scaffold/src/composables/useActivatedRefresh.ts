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
 * 🔴 为什么还要一个 `watch(route.fullPath)`：页面自己会改地址栏。用户管理页每次
 *    取数都 `router.replace({ query })` 把筛选条件写进 URL —— 只靠"挂载时记一次"，
 *    用户搜索完之后点进详情再返回，地址栏是 `?keyword=张` 而记下的还是无参路径，
 *    于是被判成"外部带新 query 进来"，列表白白重拉一次（KeepAlive 的现场就白留了）。
 *    所以组件在场期间跟着更新基准路径；被缓存（`onDeactivated`）之后不再更新，
 *    否则"离开这一页"那一次导航也会被当成自家地址。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import { onActivated, onDeactivated, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';

/**
 * 缓存页面在「query 变了」时重新取数
 *
 * @param reload 重新取数（可含地址栏还原逻辑）
 */
function useActivatedRefresh(reload: () => void | Promise<void>): void {
  const route = useRoute();
  /** 本页上一次"算数"的地址（自己同步 query 也算） */
  let lastPath = '';
  /** 本页当前是否在场（被 KeepAlive 收起来时为 false） */
  let active = false;

  onMounted(() => {
    lastPath = route.fullPath;
    active = true;
  });

  onActivated(() => {
    active = true;
    if (route.fullPath === lastPath) return;
    lastPath = route.fullPath;
    void reload();
  });

  onDeactivated(() => {
    active = false;
  });

  watch(
    () => route.fullPath,
    path => {
      if (active) lastPath = path;
    },
    /* post：先让 `onDeactivated` 把 active 置 false，再判这次导航算不算自家的 */
    { flush: 'post' }
  );
}

export { useActivatedRefresh };

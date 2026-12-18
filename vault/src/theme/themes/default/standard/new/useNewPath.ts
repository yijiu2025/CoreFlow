/**
 * 新建入库 · 存放路径派生与切换（路径树 / 当前层子目录）
 *
 * 从 `standard/new/index.vue` 抽出：把扁平的 `collectionOptions` 按 DFS 顺序还原成
 * 带 `parentId` 的树节点，再按当前模式计算高亮路径与可进入的子目录：
 *   · 目录模式：`dirSelectedIds` 就是当前路径链（新建目录将挂到链尾）；
 *   · 内容模式：从 `collectionId` 反推出「根 → 所属集合」链。
 *
 * 本 composable 只读 `ctx` 中已有的响应式字段并调其 `setMode` / `resetForm`，
 * 不请求、不自行判断业务口径。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, type ComputedRef } from 'vue';
import type { CreateViewContext } from '@/theme/views/new';

/** 路径树节点（由扁平目录选项还原） */
export interface PathNode {
  id: number;
  name: string;
  depth: number;
  parentId: number | null;
}

/** `useNewPath` 返回的方法与派生值 */
export interface UseNewPathReturn {
  /** 路径条上要显示的节点（根 → 当前） */
  selectedPath: ComputedRef<PathNode[]>;
  /** 当前层可进入的子目录 */
  currentChildren: ComputedRef<PathNode[]>;
  /** 点路径条某一级：目录模式设为挂靠父路径，内容模式选中该集合 */
  selectPathNode: (node: PathNode) => void;
  /** 回到根目录（内容模式 = 未归类） */
  chooseRoot: () => void;
  /** 清空当前模式的表单 */
  resetCurrent: () => void;
}

/**
 * 创建存放路径派生状态与切换动作
 *
 * @param ctx 新建入库版式上下文
 * @returns 路径派生值与切换动作
 */
export function useNewPath(ctx: CreateViewContext): UseNewPathReturn {
  const {
    mode,
    dirName,
    dirCover,
    dirDescription,
    dirSelectedIds,
    dirError,
    dirDone,
    collectionOptions,
    collectionId,
    resetForm
  } = ctx;

  /** 把扁平的 collectionOptions 按 DFS 顺序还原成带 parentId 的节点 */
  const pathNodes = computed<PathNode[]>(() => {
    const stack: PathNode[] = [];
    return collectionOptions.value.map(opt => {
      const node: PathNode = { id: opt.id, name: opt.name, depth: opt.depth, parentId: null };
      while (stack.length && stack[stack.length - 1].depth >= node.depth) stack.pop();
      node.parentId = stack.length ? stack[stack.length - 1].id : null;
      stack.push(node);
      return node;
    });
  });

  /**
   * 从某个节点反推到根的 id 链（含自身）
   *
   * @param id 节点 id；`null` 返回空链
   * @returns 根 → 自身的 id 数组
   */
  function pathToRoot(id: number | null): number[] {
    if (id == null) return [];
    const byId = new Map(pathNodes.value.map(node => [node.id, node]));
    const chain: number[] = [];
    let cur = byId.get(id);
    while (cur) {
      chain.unshift(cur.id);
      cur = cur.parentId == null ? undefined : byId.get(cur.parentId);
    }
    return chain;
  }

  /** 当前模式下的路径链：目录模式读 dirSelectedIds，内容模式从 collectionId 反推 */
  const activeIds = computed<number[]>(() =>
    mode.value === 'directory' ? dirSelectedIds.value : pathToRoot(collectionId.value)
  );

  /** 路径条上要显示的节点 */
  const selectedPath = computed<PathNode[]>(() => {
    const byId = new Map(pathNodes.value.map(node => [node.id, node]));
    return activeIds.value.map(id => byId.get(id)).filter((node): node is PathNode => Boolean(node));
  });

  /** 当前层可进入的子目录 */
  const currentChildren = computed<PathNode[]>(() => {
    const parentId = activeIds.value.length ? activeIds.value[activeIds.value.length - 1] : null;
    return pathNodes.value.filter(node => node.parentId === parentId);
  });

  /**
   * 点路径条某一级：目录模式设为挂靠父路径，内容模式选中该集合
   *
   * @param node 被点击的路径节点
   * @returns 无
   */
  function selectPathNode(node: PathNode): void {
    const chain = pathToRoot(node.id);
    if (mode.value === 'directory') dirSelectedIds.value = chain;
    else collectionId.value = node.id;
  }

  /**
   * 回到根目录（内容模式 = 未归类）
   *
   * @returns 无
   */
  function chooseRoot(): void {
    if (mode.value === 'directory') dirSelectedIds.value = [];
    else collectionId.value = null;
  }

  /**
   * 清空当前模式的表单
   *
   * @returns 无
   */
  function resetCurrent(): void {
    if (mode.value === 'directory') {
      dirName.value = '';
      dirCover.value = '';
      dirDescription.value = '';
      dirError.value = '';
      dirDone.value = null;
    } else {
      resetForm();
    }
  }

  return {
    selectedPath,
    currentChildren,
    selectPathNode,
    chooseRoot,
    resetCurrent
  };
}

/**
 * 集合树工具（纯函数）
 *
 * 后端 `/collections` 可能给「扁平数组」（每行带 `parentId`）也可能给已经嵌好的树，
 * 这里统一成树；页面永远只面对树。集合树可无限下钻，前端只保留一个很高的安全上限
 * 防止脏数据（成环）把递归拖死，正常业务不会碰到。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { VaultCollection } from '@/api/types';

/** 安全上限（默认 32 层）；不是业务限制，只防成环脏数据导致递归爆栈 */
export const MAX_DEPTH = 32;

/**
 * 扁平列表 → 树（已嵌好的直接返回）
 *
 * @param list 接口返回的集合（扁平或已嵌套）
 * @returns 根节点数组，每层的 `children` 按 `sortOrder` 排序
 */
export function toTree(list: VaultCollection[]): VaultCollection[] {
  const hasNested = list.some(node => Array.isArray(node.children) && (node.children?.length ?? 0) > 0);

  /*
   * [!] 必须保留后端给的真实 children：早先这里先 `nodes = list.map(n => ({...n, children: []}))`
   *    把每行的 children 覆盖成空，嵌套分支再做 `node.children ?? []` 拿到的是被清空后的空数组
   *    —— 结果整棵树只剩根节点，集合管理页只显示一行「前端开发」，子集合全丢。
   *    判据：`/collections` 返回嵌套树时，页面行数必须等于树的节点总数（不是根节点数）。
   */
  const clone = (node: VaultCollection): VaultCollection => ({
    ...node,
    children: (node.children ?? []).map(clone)
  });

  if (hasNested) {
    // 已经嵌套：只做排序，按原样深拷贝保留子树（不再重新挂载）
    const sortRecursive = (items: VaultCollection[]): VaultCollection[] =>
      [...items]
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name))
        .map(item => ({ ...item, children: sortRecursive(item.children ?? []) }));
    return sortRecursive(list.map(clone));
  }

  // 扁平数组：按 parentId 重新挂载
  const byId = new Map<number, VaultCollection>();
  const nodes = list.map(node => ({ ...node, children: [] as VaultCollection[] }));
  nodes.forEach(node => byId.set(node.id, node));

  const roots: VaultCollection[] = [];
  nodes.forEach(node => {
    const parent = node.parentId != null ? byId.get(node.parentId) : undefined;
    if (parent) parent.children!.push(node);
    else roots.push(node);
  });

  const sortRecursive = (items: VaultCollection[]): VaultCollection[] =>
    items
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name))
      .map(item => ({ ...item, children: sortRecursive(item.children ?? []) }));

  return sortRecursive(roots);
}

/** 树 → 扁平序列（带层级，用于下拉 / 拖拽列表） */
export function flattenTree(
  nodes: VaultCollection[],
  depth = 0
): Array<{ node: VaultCollection; depth: number }> {
  const out: Array<{ node: VaultCollection; depth: number }> = [];
  nodes.forEach(node => {
    out.push({ node, depth });
    if (node.children?.length) out.push(...flattenTree(node.children, depth + 1));
  });
  return out;
}

/**
 * 找节点（深度优先）
 *
 * @param nodes 树
 * @param id 目标 id
 * @returns 命中的节点
 */
export function findNode(nodes: VaultCollection[], id: number): VaultCollection | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const hit = node.children?.length ? findNode(node.children, id) : null;
    if (hit) return hit;
  }
  return null;
}

/** 取某节点及其全部后代的 id（禁止「拖进自己的子树」用） */
export function subtreeIds(node: VaultCollection): number[] {
  const out: number[] = [node.id];
  (node.children ?? []).forEach(child => out.push(...subtreeIds(child)));
  return out;
}

/**
 * 某节点整棵子树的条目数（含自己这一层）
 *
 * [!] 别用 `node.itemCount` 当分类的条目数：那是**只属于该层**的直接计数。
 *    父集合本身通常不直接挂条目（条目都归在最下面那层），于是父级 tab 上会写着 0，
 *    而点进去明明有 5 条 —— 用户会以为分类是空的。tab / 侧栏上的数字一律用这个。
 *
 * @param node 集合节点
 * @returns 自己 + 全部后代的条目数之和
 */
export function subtreeItemCount(node: VaultCollection): number {
  /*
   * [!] 后端 tree() 已按 vault_items 实时算出「子树合计」并写进 itemCount（不信冗余列）。
   *    这里若再递归 sum 会翻倍。早先配合「直属计数」冗余列才需要递归求和；现在
   *    口径统一为后端给合计，前端直接读。判据：侧栏「组件」=1、「前端开发」=5。
   */
  return Number(node.itemCount ?? 0) || 0;
}

/**
 * 从根到该节点的路径（面包屑 / 详情页「所属集合」）
 *
 * @param nodes 树
 * @param id 目标 id
 * @returns 从根到目标的节点数组（未命中为空数组）
 */
export function pathTo(nodes: VaultCollection[], id: number): VaultCollection[] {
  for (const node of nodes) {
    if (node.id === id) return [node];
    const rest = node.children?.length ? pathTo(node.children, id) : [];
    if (rest.length) return [node, ...rest];
  }
  return [];
}

/** 集合路径文案（`设计资源 / 落地页`） */
export function collectionPath(nodes: VaultCollection[], id: number | null | undefined): string {
  if (id == null) return '未归类';
  const path = pathTo(nodes, id);
  return path.length ? path.map(node => node.name).join(' / ') : '未知集合';
}

/**
 * 统计整棵树的集合数
 *
 * @param nodes 树
 * @returns 节点总数
 */
export function countNodes(nodes: VaultCollection[]): number {
  return nodes.reduce((sum, node) => sum + 1 + countNodes(node.children ?? []), 0);
}

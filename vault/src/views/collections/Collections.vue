<script setup lang="ts">
/**
 * 集合管理 —— 业务容器
 *
 * 树的真相在后端（`/api/vault/v1/collections`）；这里只做四件事：
 *   ① 把树摊平成行（带 `depth` / `canAddChild` / 封面）；
 *   ② 拦下**必然失败**的编辑：同级重名、拖进自己的子树；
 *   ③ 排序 = 改写同级 `sortOrder` 后重新拉取（不在前端模拟服务端的顺序）；
 *   ④ 后端拒删（有子集合或有条目）时把它的话术原样显示 —— 前端不猜"能不能删"。
 *
 * 拖拽只搬运 `parentId`：跨层移动就是改父级，同级排序就是改 `sortOrder`，两件事
 * 用两个接口，不造第三套语义。
 *
 * [!] 弹窗（新建 / 子集 / 预览）的开关与表单草稿都在版式里，是纯 UI 状态；
 *    容器只暴露动作：createCollection(draft) / updateCollection / loadPreview。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import {
  createCollection,
  deleteCollection,
  searchItems,
  updateCollection,
  uploadCollectionCover,
  fileUrl
} from '@/api/vault';
import type { VaultCollection, VaultItemSummary } from '@/api/types';
import { findNode, flattenTree, toTree } from '@/utils/tree';
import { useCollectionsStore } from '@/stores/collections';
import { useSessionStore } from '@/stores/session';
import { COLLECTION_MANAGE_CODES } from '@/utils/permission';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { createLogger } from 'wb-logkit';
import type { CollectionDraft, CollectionRow, CollectionsViewContext, PreviewItem } from '@/theme/views/collections';

const log = createLogger('vault:collections');

const router = useRouter();
const device = useRenderDevice();
const collectionsStore = useCollectionsStore();
const session = useSessionStore();

/** 是否有集合写权限（collection:write / item:write / 管理员）；无权限时页面只读 */
const canManage = computed(() => session.hasAnyPermission(COLLECTION_MANAGE_CODES));

const loading = ref(true);
const error = ref('');
const busy = ref(false);

/**
 * 集合树（取 store 的共享缓存；每次进入本页不必重新请求，写操作后再强制刷新）
 */
const tree = computed<VaultCollection[]>(() => toTree(collectionsStore.collections));

const editingId = ref<number | null>(null);
const editingName = ref('');
const draggingId = ref<number | null>(null);
const dropTargetId = ref<number | null>(null);
/** 最近一次新建成功的集合 id（版式建集合后补传封面图片用；null = 没有或已消费） */
const lastCreatedCollectionId = ref<number | null>(null);

/**
 * 拉树（`force = true` 时绕过缓存强制重取 —— 写操作后 / 用户点「刷新」时用）
 *
 * @param force 是否强制重取
 * @returns 无
 */
async function refresh(force = false): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    await collectionsStore.load(force);
  } catch (err) {
    error.value = err instanceof Error ? err.message : '集合加载失败';
    log.warn('集合树加载失败', err);
  } finally {
    loading.value = false;
  }
}

/** 写操作完成后的强制重取（无视缓存） */
function forceRefresh(): Promise<void> {
  return refresh(true);
}

/** 摊平后的行（版式只吃这个） */
const rows = computed<CollectionRow[]>(() =>
  flattenTree(tree.value).map(({ node, depth }) => ({
    id: node.id,
    name: node.name,
    depth,
    itemCount: node.itemCount ?? 0,
    // 集合树可无限下钻，任何层级都能继续加子级（MAX_DEPTH 只是后端防成环的安全上限）
    canAddChild: true,
    cover: node.cover || '',
    coverType: node.coverType || '',
    coverPosition: node.coverPosition || '',
    docMd: node.docMd || ''
  }))
);

/** 同级重名检查（后端也会校验，这里先拦一次省一次往返） */
function siblingNameTaken(name: string, parentId: number | null, exceptId?: number): boolean {
  const siblings = parentId == null ? tree.value : (findNode(tree.value, parentId)?.children ?? []);
  return siblings.some(node => node.id !== exceptId && node.name.trim() === name.trim());
}

/**
 * 建集合
 *
 * @param draft 弹窗表单（名字 / 挂载点 / 封面）
 * @returns 成功与否（版式据此决定关不关弹窗）
 */
async function doCreate(draft: CollectionDraft): Promise<boolean> {
  const name = draft.name.trim();
  if (!name) {
    error.value = '集合名不能为空';
    return false;
  }
  if (siblingNameTaken(name, draft.parentId)) {
    error.value = `同一层已有「${name}」`;
    return false;
  }
  busy.value = true;
  error.value = '';
  try {
    const created = await createCollection({
      name,
      parentId: draft.parentId,
      cover: draft.cover.trim(),
      coverType: draft.coverType,
      coverPosition: draft.coverPosition,
      docMd: draft.docMd
    });
    lastCreatedCollectionId.value = created?.id ?? null;
    await forceRefresh();
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : '创建失败';
    return false;
  } finally {
    busy.value = false;
  }
}

/**
 * 上传集合封面图片（multipart；后端落真图片文件、覆盖并清理旧上传文件）
 *
 * @param id 集合主键
 * @param file 已压缩的图片文件
 * @param position 封面显示位置（可选）
 * @returns 成功与否
 */
async function doUploadCover(id: number, file: File, position?: string): Promise<boolean> {
  busy.value = true;
  error.value = '';
  try {
    await uploadCollectionCover(id, file, position);
    await forceRefresh();
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : '封面上传失败';
    return false;
  } finally {
    busy.value = false;
  }
}

/**
 * 改集合（改名 / 改封面）
 *
 * @param id 集合主键
 * @param patch 要改的字段
 * @returns 成功与否
 */
async function doUpdate(
  id: number,
  patch: { name?: string; cover?: string; coverPosition?: string; docMd?: string }
): Promise<boolean> {
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name) {
      error.value = '集合名不能为空';
      return false;
    }
    const node = findNode(tree.value, id);
    if (node && siblingNameTaken(name, node.parentId, id)) {
      error.value = `同一层已有「${name}」`;
      return false;
    }
    patch = { ...patch, name };
  }
  busy.value = true;
  error.value = '';
  try {
    await updateCollection(id, patch);
    await forceRefresh();
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : '修改失败';
    return false;
  } finally {
    busy.value = false;
  }
}

/** 进入改名态 */
function startRename(row: CollectionRow): void {
  editingId.value = row.id;
  editingName.value = row.name;
}

/** 取消改名 */
function cancelRename(): void {
  editingId.value = null;
  editingName.value = '';
}

/**
 * 提交改名
 *
 * @returns 无
 */
async function commitRename(): Promise<void> {
  const id = editingId.value;
  if (id == null) return;
  await doUpdate(id, { name: editingName.value });
  cancelRename();
}

/**
 * 删除集合（二次确认；后端会拒删有子或有条目的）
 *
 * @param row 目标行
 * @returns 无
 */
async function doRemove(row: CollectionRow): Promise<void> {
  // 只问「删不删」。原来后面还挂着一句「有子集合或条目时后端会拒绝」——
  // 那是把后端校验规则提前念一遍，用户既不能据此改变决定，真被拒时也照样会看到原因。
  if (!window.confirm(`删除集合「${row.name}」？`)) return;
  busy.value = true;
  error.value = '';
  try {
    await deleteCollection(row.id);
    await forceRefresh();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '删除失败';
  } finally {
    busy.value = false;
  }
}

/** 开始拖拽 */
function startDrag(row: CollectionRow): void {
  draggingId.value = row.id;
}

/** 记录落点（用于高亮） */
function hoverDrop(rowId: number | null): void {
  dropTargetId.value = rowId;
}

/**
 * 放到某个集合下（`null` = 顶层）
 *
 * 两条必拦：拖到自己下面、拖进自己的子树。层级不设业务上限，可无限下钻。
 *
 * @param parentId 目标父级
 * @returns 无
 */
async function dropOn(parentId: number | null): Promise<void> {
  const dragId = draggingId.value;
  draggingId.value = null;
  dropTargetId.value = null;
  if (dragId == null) return;
  if (parentId === dragId) return;

  const node = findNode(tree.value, dragId);
  if (!node) return;
  if (node.parentId === parentId) return; // 没动，不用请求

  if (parentId != null) {
    const target = findNode(tree.value, parentId);
    if (!target) return;
    // 拖进自己子树 = 造环
    const descendants = flattenTree(node.children ?? []).map(({ node: child }) => child.id);
    if (descendants.includes(parentId)) {
      error.value = '不能把集合移动到它自己的子集合里';
      return;
    }
  }

  busy.value = true;
  error.value = '';
  try {
    await updateCollection(dragId, { parentId });
    await forceRefresh();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '移动失败';
  } finally {
    busy.value = false;
  }
}

/**
 * 同级上移 / 下移
 *
 * 做法：取同级数组 → 换位 → 把新下标整体写成 `sortOrder`。
 * 只改两项也可以，但"整体重排"能顺手把历史遗留的重复 `sortOrder` 归一。
 *
 * @param row 目标行
 * @param delta -1 上移 / 1 下移
 * @returns 无
 */
async function reorder(row: CollectionRow, delta: number): Promise<void> {
  const node = findNode(tree.value, row.id);
  if (!node) return;
  const siblings = node.parentId == null ? tree.value : (findNode(tree.value, node.parentId)?.children ?? []);
  const index = siblings.findIndex(item => item.id === row.id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= siblings.length) return;

  const ordered = [...siblings];
  const [moved] = ordered.splice(index, 1);
  ordered.splice(target, 0, moved);
  busy.value = true;
  error.value = '';
  try {
    for (let i = 0; i < ordered.length; i += 1) {
      // 只在顺序真的变了时发请求：整排都 PATCH 会放大无意义的写
      if (ordered[i].sortOrder !== i) await updateCollection(ordered[i].id, { sortOrder: i });
    }
    await forceRefresh();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '排序失败';
  } finally {
    busy.value = false;
  }
}

/**
 * 取预览弹窗的条目列表
 *
 * [!] 集合计数是「子树合计」（后端 tree 已累加），所以预览要连子集合一起查，
 *    否则父集合的预览里永远是空列表 —— 与库页「一级集合」同一套口径。
 *
 * @param row 目标集合行
 * @returns 预览条目数组
 */
async function loadPreview(row: CollectionRow): Promise<PreviewItem[]> {
  const node = findNode(tree.value, row.id);
  const collectionIds = node
    ? [row.id, ...flattenTree(node.children ?? []).map(({ node: child }) => child.id)]
    : [row.id];
  try {
    const result = await searchItems({ collection: collectionIds, pageSize: 12 });
    return result.items.map((item: VaultItemSummary) => {
      // 归属取条目自己挂的集合，不用预览弹窗的父集合名——预览包含整棵子树，父名会越级
      const owner = item.collectionId != null ? findNode(tree.value, item.collectionId) : null;
      return toPreviewItem(item, owner?.name || '');
    });
  } catch (err) {
    error.value = err instanceof Error ? err.message : '预览加载失败';
    return [];
  }
}

/** 搜索结果 → 预览卡（封面 URL 在容器算好，版式只渲染） */
function toPreviewItem(item: VaultItemSummary, collectionName: string): PreviewItem {
  const cover = item.cover ?? null;
  return {
    publicId: item.publicId,
    title: item.title,
    summary: item.summary,
    collectionName,
    // 预览卡版式只有 <img>，HTML 封面没有图片可渲染 → 交给占位块，别把 HTML 当图片 src
    coverUrl: cover && cover.type !== 'html' ? cover.url || fileUrl(item.publicId, cover.role, 0) : null,
    // 图片型封面的显示位置（空/非法回落居中）
    coverPosition: cover && cover.type !== 'html' ? cover.position || '50% 50%' : '50% 50%'
  };
}

/** 从预览弹窗跳到库浏览看完整列表 */
function openCollection(row: CollectionRow): void {
  void router.push({ name: 'library', query: { collection: String(row.id) } });
}

const ctx: CollectionsViewContext = {
  rows,
  loading,
  error,
  busy,
  editingId,
  editingName,
  draggingId,
  dropTargetId,
  createCollection: doCreate,
  updateCollection: doUpdate,
  uploadCollectionCover: doUploadCover,
  lastCreatedCollectionId,
  startRename,
  commitRename,
  cancelRename,
  remove: doRemove,
  startDrag,
  hoverDrop,
  dropOn,
  reorder,
  loadPreview,
  openCollection,
  canManage,
  refresh: () => refresh(true)
};

onMounted(() => {
  void refresh();
});
</script>

<template>
  <ThemeView page="collections" :device="device" :ctx="ctx" scope="inherit" />
</template>

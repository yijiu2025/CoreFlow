/**
 * 集合管理页面域声明（page: collections）+ 「版式契约」
 *
 * 集合树可无限下钻，所以 `canAddChild` 恒为 true —— 层级只由后端从父节点推导，
 * 前端不再用"第三层"这种业务上限拦入口。
 * 拖拽排序 / 改父级这类动作**只调 ctx 里的方法**，版式不自己算 `parentId`。
 *
 * 新建 / + 子集 / 查看都走弹窗：弹窗的开关与表单草稿是**纯 UI 状态**，留在版式里；
 * 提交动作（落库、取预览数据）才通过 ctx 交给容器。这样容器不必知道"弹窗长什么样"。
 *
 * 后端拒删（有子集合或有条目）时，容器把后端话术放进 `error` 原样显示 —— 前端不
 * 自己猜"能不能删"，两处各判一次必然分叉。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { ComputedRef, Ref } from 'vue';
import { defineThemePage } from 'skinsuite/vue';

/** 树的一行（已扁平化，带层级与动作可用性） */
export interface CollectionRow {
  id: number;
  name: string;
  /**
   * 层级（0 = 顶层）
   *
   * 只用来算缩进（`paddingLeft: 10 + depth * 20`），**不要**再画成「第几层」的徽章 ——
   * 缩进本身就是层数，标个 1/2/3 是把同一件事说两遍。
   */
  depth: number;
  itemCount: number;
  /** 是否还能加子集（恒 true：集合树可无限下钻） */
  canAddChild: boolean;
  /** 封面内容：http(s) URL / 自包含 HTML 片段（sandbox iframe 渲染）/ 上传图片的读流地址；空 = 默认流光 */
  cover: string;
  /** 封面的显式类型（image/url/html；空 = 未设置） */
  coverType: string;
  /** 封面显示位置（CSS `object-position`，如 `"50% 50%"`；仅图片型封面生效） */
  coverPosition: string;
  /** Markdown 文档（查看弹窗内嵌渲染）；空 = 不显示文档区 */
  docMd: string;
}

/** 新建 / 子集弹窗提交的表单 */
export interface CollectionDraft {
  name: string;
  parentId: number | null;
  /** 封面内容：http(s) URL 或自包含 HTML 片段（image 类型时为空串，文件走 coverFile 暂存） */
  cover: string;
  /** 封面的显式类型（弹窗保存时确定：image/url/html；空 = 未设置） */
  coverType: string;
  /** 封面显示位置（CSS `object-position`；仅图片型封面生效） */
  coverPosition: string;
  /** 集合说明（纯文字；沿用 docMd 字段存储，不做 Markdown 渲染） */
  docMd: string;
}

/** 预览弹窗里的一条条目 */
export interface PreviewItem {
  publicId: string;
  title: string;
  summary: string;
  /**
   * 条目实际所属集合名（不是上位品类）
   *
   * [!] 预览卡片要显示「卡片滑动」这种最末级归属，不能拿品类名（「组件片段」）
   *    冒充归属——那是越级，用户会以为条目挂错了地方。
   */
  collectionName: string;
  coverUrl: string | null;
  /** 封面显示位置（CSS `object-position`；空/非法回落居中） */
  coverPosition: string;
}

/** 集合管理版式上下文 */
export interface CollectionsViewContext {
  rows: ComputedRef<CollectionRow[]>;
  loading: Ref<boolean>;
  error: Ref<string>;
  busy: Ref<boolean>;
  /** 正在改名的行（`null` = 没有） */
  editingId: Ref<number | null>;
  editingName: Ref<string>;
  /** 当前被拖起的行 id（`null` = 没有拖拽） */
  draggingId: Ref<number | null>;
  /** 当前悬停的落点行 id（`null` = 没有拖拽） */
  dropTargetId: Ref<number | null>;
  /** 建集合（draft.parentId = null 即顶层；同级重名由容器拦下并把原因写进 error） */
  createCollection: (draft: CollectionDraft) => Promise<boolean>;
  /** 改集合（改名 / 改封面(URL/HTML) / 改文档；`coverType` 显式类型随封面落 `cover_type`） */
  updateCollection: (
    id: number,
    patch: { name?: string; cover?: string; coverType?: string; coverPosition?: string; docMd?: string }
  ) => Promise<boolean>;
  /** 上传集合封面图片（multipart；后端落真图片文件、覆盖并清理旧上传文件） */
  uploadCollectionCover: (id: number, file: File, position?: string) => Promise<boolean>;
  /** 最近一次新建成功的集合 id（版式「新建+上传图片」两段提交用；null = 没有） */
  lastCreatedCollectionId: Ref<number | null>;
  startRename: (row: CollectionRow) => void;
  commitRename: () => Promise<void>;
  cancelRename: () => void;
  remove: (row: CollectionRow) => Promise<void>;
  startDrag: (row: CollectionRow) => void;
  hoverDrop: (rowId: number | null) => void;
  /** 放到某集合下（`parentId: null` = 顶层）；非法移动由容器拦下并提示 */
  dropOn: (parentId: number | null) => Promise<void>;
  /** 同级上移 / 下移（`delta` = -1 / 1） */
  reorder: (row: CollectionRow, delta: number) => Promise<void>;
  /** 取某集合（含其子树）的条目供预览弹窗渲染；版式只渲染，不请求 */
  loadPreview: (row: CollectionRow) => Promise<PreviewItem[]>;
  /** 从预览弹窗跳到库浏览看完整列表 */
  openCollection: (row: CollectionRow) => void;
  /** 是否有集合写权限（collection:write / item:write / 管理员）；无权限时页面只读 */
  canManage: ComputedRef<boolean>;
  refresh: () => Promise<void>;
}

/** 页面域声明 */
defineThemePage({ page: 'collections' });

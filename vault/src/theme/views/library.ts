/**
 * 库浏览页面域声明（page: library）+ 「版式契约」
 *
 * `defineThemePage({ page: 'library' })` 一次声明即注册进页面域 —— `<ThemeView page="library">`
 * 与 `<ThemeScope page="library">` 都靠它。**这是壳页**：配色只声明在
 * `themes/default/<设备>/library/colors/` 下，其余三页用 `scope="inherit"` 沿用。
 *
 * 契约里全是"容器算好的结论"：卡片封面取哪张、集合路径文案、筛选是否命中等。
 * 版式只渲染，不判断、不请求、不跳路由。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { ComputedRef, Ref } from 'vue';
import { defineThemePage } from 'skinsuite/vue';

/** 左侧集合树的一行（`id: null` = 「全部」这行） */
export interface LibraryTreeRow {
  id: number | null;
  name: string;
  depth: number;
  /** 父集合 id（根集合为 null）。侧栏用它把子集合缩进挂在父行下面 */
  parentId: number | null;
  count: number;
  active: boolean;
  /** 封面内容：http(s) URL 或自包含 HTML 片段；空 = 默认流光 */
  cover?: string;
  /** 封面类型（'' = 未设置 | image | url | html） */
  coverType?: string;
  /** 封面显示位置（CSS `object-position`，如 `"50% 50%"`；仅图片型封面生效，空 = 居中） */
  coverPosition?: string;
  /** 集合说明（纯文字，存 docMd 字段）；右键编辑时用现值回填 */
  docMd?: string;
}
/** 一张卡片（封面 URL 已解析好，版式不做 role 优先级判断） */
export interface LibraryCard {
  publicId: string;
  title: string;
  summary: string;
  /**
   * 卡片角标文案（模板名）
   *
   * 条目落库时写 `meta.templateCode`，容器据此查模板清单回填模板名；查不到时退回
   * code 本身，老条目（没有 templateCode）为空串 → 版式不渲染角标。
   *
   * 这里原本还有一个 `kind: string` 原始 key —— 版式从头到尾只读这个字段，
   * 那个字段谁都没用过。契约里留一个没人读的字段，下一个人就会以为"版式能拿到
   * 原始品类"，于是绕开 `KIND_META` 自己判 —— 而它其实永远是空。
   */
  kindName: string;
  tags: string[];
  /** 封面地址；无图时为 null（版式画占位块） */
  coverUrl: string | null;
  /** 封面显示位置（CSS `object-position`，如 `"50% 50%"`；空/非法回落居中） */
  coverPosition: string;
  /**
   * 卡片自定义背景（CSS 背景值，来自条目 meta.cardBg）。
   * 空串表示没有配置，版式回退到封面图 / 首字占位。
   */
  cardBg: string;
  /**
   * 卡片封面比例（来自条目 meta.cardRatio，如 `4 / 3` / `1 / 1` / `16 / 9`）。
   * 空串表示没配置，版式回退到 4 / 3。
   */
  cardRatio: string;
  /**
   * 入口卡片封面是不是自包含 HTML（来自 `/search` 摘要的 `cover.type === 'html'`）。
   *
   * [!] 这是 **`cover` role**（入口卡片封面），不是详情页展示图 `source`。
   *    true → 版式把 animatedSrc 塞进 iframe 跑动效封面；false → 走 coverUrl 的 <img>。
   */
  animatedCover: boolean; /**
   * HTML 封面封面的预览地址（iframe src 直连 cover 文件接口；空串 = 封面是图片）
   *
   * [!] 这里**不是** HTML 源码：容器只给一个 `?inline=1` 的 URL，浏览器自己流式
   *    加载并缓存。版式只管把它塞进 `<iframe :src="..." sandbox="allow-scripts">`。
   *    详情页展示图走另一条（source role），与此严格分开。
   */
  animatedSrc: string;
  fileCount: number;
  visibility: string;
  /** 所属集合路径文案（如 `设计资源 / 落地页`） */
  collectionText: string;
  updatedText: string;
}

/** tab 条上的一个子集合 */
export interface LibraryTabItem {
  id: number;
  name: string;
  /** 整棵子树的条目数（不是这一层的直接计数） */
  count: number;
  active: boolean;
}

/**
 * 一行 tab（= 当前选中路径上某个节点的子集合）
 *
 * 为什么是「行」而不是「一条」：集合最多三层，选中二级节点后它自己也可能有子集合。
 * 按路径逐级展开，既保住层级感，又不用做嵌套下拉。
 * `activeId === null` 表示当前选中的就是这个父级本身（该行的「全部」高亮）。
 */
export interface LibraryTabRow {
  parentId: number;
  parentName: string;
  /** 整棵子树的条目数（该行「全部」按钮上显示的数字） */
  parentCount: number;
  /** 0 = 一级集合的子集合；1 = 二级集合的子集合。版式据此换视觉权重 */
  level: number;
  items: LibraryTabItem[];
  activeId: number | null;
}

/**
 * 面包屑上的一节（当前选中集合的祖先链，含自己）
 *
 * 与 `tabRows` 的分工：面包屑回答「我在树的哪一层」，tab 回答「这一层还有哪些兄弟」。
 * 两者都由 `pathTo()` 算出来，不是两套数据。
 */
export interface LibraryCrumb {
  id: number;
  name: string;
  /** 0 / 1 / 2 */
  depth: number;
  /** 是不是路径末端（= 当前选中） */
  current: boolean;
}

/** 库浏览版式上下文 */
export interface LibraryViewContext {
  /** 搜索词（与输入框双向绑定） */
  q: Ref<string>;
  tree: ComputedRef<LibraryTreeRow[]>;
  /** 二级分类 tab 条（按选中路径逐级展开；没有子集合时为空数组） */
  tabRows: ComputedRef<LibraryTabRow[]>;
  /** 当前选中集合的祖先链（含自己）；未选中集合时为空数组 */
  crumb: ComputedRef<LibraryCrumb[]>;
  cards: ComputedRef<LibraryCard[]>;
  /**
   * 是否处于搜索/筛选态（关键词 / 模板任一命中；选中集合另看 `collection`）。
   *
   * [!] 普通浏览时画廊只画**集合入口**，条目不直接铺（用户口径：内容靠搜索）；
   *    只有搜索态、或当前层是没有子集合的叶子集合，才画条目格子。版式据此切换，
   *    不在版式里自己读 q / template。
   */
  searching: ComputedRef<boolean>;
  /** 是否停在「精选」（按访问量排序的全库视图）；与集合 / 未归类互斥 */
  featured: Ref<boolean>;
  total: Ref<number>;
  page: Ref<number>;
  pageCount: ComputedRef<number>;
  loading: Ref<boolean>;
  error: Ref<string>;
  /** 提交搜索（回车 / 点按钮） */
  submitSearch: () => void;
  /** 切到「精选」：清空筛选并按访问量降序拉全库 */
  selectFeatured: () => void;
  selectCollection: (id: number | null) => void;
  /**
   * 切到「未归类」（`collectionId IS NULL`）
   *
   * 与 `selectCollection(null)` 是两件事：后者是「全部资源」，前者是
   * 「一条集合都没挂的条目」。设计稿侧栏最后一行 `未归类 (null)` 就是它 ——
   * 这是清理库时最常问的一句「还有什么没归位」。
   */
  selectUnfiled: () => void;
  /** 当前是否停在「未归类」口径 */
  unfiled: Ref<boolean>;
  /**
   * 「未归类」的条数（`collectionId IS NULL`）
   *
   * [!] 以前侧栏这一行写的是 `unfiled ? total : '—'`：没选中时画一个横杠，选中时
   *    又变成**筛选后**的总数 —— 同一个位置在两种状态下是两个含义，而且一列数字里
   *    夹一个 `—` 看起来像"这一行坏了"。条数来自 `/catalog` 的 `totals.unfiled`，
   *    与集合行的 `itemCount` 同源（都是全库口径，不受当前筛选影响）。
   *
   * [!] 是 `number | null` 而不是 `number`：后端没发这个字段时（旧版本 / 接口降级）
   *    必须画 `—`。兜底成 0 就是在说「一条都没漏」，而真实情况可能是二十条没归位。
   */
  unfiledCount: ComputedRef<number | null>;
  setPage: (page: number) => void;
  resetFilters: () => void;
  openItem: (publicId: string) => void;
  goCreate: () => void;
  /** 去集合树管理页（侧栏「集合树管理」那一行；仅持管理码/创作者可见） */
  goCollections: () => void;
  /**
   * 能否进入集合树管理（collection:write 或创作者 item:write）
   *
   * 版式据此显隐侧栏「集合树管理」入口；真判定在后端 service 层。
   */
  canManageCollections: ComputedRef<boolean>;
  refresh: () => Promise<void>;
  /**
   * 复制条目的 12 位 publicId
   *
   * 卡片上直接给出并支持一键复制 —— 这是本应用最常用的动作：把 id 粘给 AI，
   * 让它 `GET /items/:publicId` 取详情。藏在详情页里等于每次都要多点两下。
   */
  copyPublicId: (publicId: string) => void;
  /** 刚复制成功的那条 id（1.6s 后自动清空；版式据此把按钮切成「已复制」） */
  copiedId: Ref<string>;
  /**
   * 替换条目封面（卡片右键菜单「更换封面」弹窗用）
   *
   * 后端同 role 是追加，所以「换封面」= 删掉所有旧 cover + 传一张新 cover。
   * 这套语义收在容器里（`utils/cover.ts`），版式只把弹窗产出的 File 交过来。
   * `coverType` 是弹窗显式给出的类型（image/url/html），随上传落后端 `cover_type`。
   */
  replaceCover: (publicId: string, file: File, position?: string, coverType?: string) => Promise<void>;
  /** 正在换封面的条目 id（空串 = 没有）；版式只禁用那一张卡片，不锁整页 */
  replacingCover: Ref<string>;
  /**
   * 读取某条目当前封面（给「更换封面」弹窗回填）
   *
   * 返回 `{ html, url, position }`：自包含 HTML 落 `html`、图片落 `url`、
   * 图片型封面的显示位置落 `position`（`"50% 50%"`）；无封面时 html/url 为空。
   */
  loadItemCover: (publicId: string) => Promise<{ html: string; url: string; position: string }>;
  /**
   * 清除某条目封面（删光该条目 cover role 的全部文件，卡片回落到默认占位）
   *
   * @returns 无异常即成功
   */
  clearItemCover: (publicId: string) => Promise<void>;
  /**
   * 改集合的名字 / 说明 / 封面（库页集合卡片右键编辑用）
   *
   * 成功返回 true；版式负责关弹窗，容器负责重拉目录（树上的名字、说明、封面会立刻更新）。
   * cover 供「设置封面」弹窗提交：传空 cover = 清掉封面回到默认流光。
   * `coverType` 是弹窗显式给出的类型（url/html），随封面落 `cover_type`。
   * [!] 只提交本次要改的字段，别把别处已存的值顺手覆盖（见容器的 updateCollection 注释）。
   */
  updateCollection: (
    id: number,
    patch: { name?: string; docMd?: string; cover?: string; coverType?: string; coverPosition?: string }
  ) => Promise<boolean>;
  /**
   * 上传集合封面图片（库页集合卡片「设置封面」弹窗选了本地图时用）
   *
   * multipart 上传，后端落真图片文件（≤2MB，前端已压缩）并覆盖清理旧上传文件。
   * 成功返回 true；容器负责重拉目录让卡片立刻更新。
   */
  uploadCollectionCover: (id: number, file: File, position?: string) => Promise<boolean>;
}

/** 页面域声明（`<ThemeView page="library">` / `<ThemeScope page="library">` 依赖它） */
defineThemePage({ page: 'library' });

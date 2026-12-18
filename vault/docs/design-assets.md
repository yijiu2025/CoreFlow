# 设计资产模型（主题 · 页面 · 版式 · 组件）

> 这份文档回答一个问题：**怎么把一套 UI 拆成「可被另一个 AI 复现」的记录。**
> 它不改变 vault 已有的三张表语义，只在上面加两样东西：**关系**和**可校验的规格**。
>
> ⚠️ 历史设计稿：文中 `kind` 闭集（9 个）与 `utils/kind.js` 已在「模板即类别」重构中删除，
> 实际类别由 `vault_templates` 承载；`vault_item_links` / `spec_key` 尚未落地。
> 当前实现契约以 `architecture.md` / `api-contract.md` 为准。

---

## 0. 先立一条判据：四样东西不是同一个维度

用户的说法是「一套主题有好几个页面、好几种版式，一个页面有好几种组件」。这四样混在一层
分类里必然崩，因为它们是**四条正交的轴**，判据各不相同：

| 轴 | 回答的问题 | 换掉它，什么会变 | 判据 |
| --- | --- | --- | --- |
| **theme / 皮肤** | 看起来是什么材质 | 颜色、圆角、阴影、模糊、密度全变；**DOM 结构与占位不变** | 同一版式换皮肤，骨架截图能对上，配色全错位 |
| **page / 页面** | 这是哪一屏 | URL 变 | 一个路由一屏，带自己的标题与状态机 |
| **layout / 版式** | 这一屏的内容怎么排 | 区域划分、轨道、顺序、塌缩点变；**组件集合可以完全不变** | 同一页面换版式，卡片个数一样、位置全变 |
| **component / 组件** | 这一块内容长什么样 | 只影响自己那块盒子内部 | 能被两个不同页面/版式引用而不改一行 spec |

正交性检查（三条，缺一条说明轴划错了）：

1. 换 `theme` 不改 `layout` 任何字段；
2. 换 `layout` 不改 `theme` 任何字段；
3. 同一个 `component` 能同时挂在两个 `layout` 上，且不需要为每个 `layout` 复制一份。

---

## 1. 现状为什么装不下

现有 vault 是「扁平的条目 + 9 个 kind」（`requirements.md` §2.1）。三个真实缺口：

### 1.1 `kind` 是**校验规则选择器**，不是分类法

`kind` 决定「这条记录必需哪些 role 的文件」与「前端走哪个渲染分支」（`utils/kind.js`）。
它只有 9 个值，且**新增必须发版**。把「主题 / 页面 / 版式 / 组件」硬塞成 kind 会得到：
新增一个设计维度就要动模型、迁移、service、前端四层 —— 代价和收益完全不成比例。

**结论：层级不靠 kind 表达。** 已有的 `theme` / `layout` / `component` / `spec` 四个 kind
够用，缺的是它们之间的**关系**。

### 1.2 条目之间零关联

「这套主题包含这 4 个版式」「这个版式按顺序用了这 6 个组件」——现在一条都表达不了。
`tags` 是无向字符串、无序、无类型，替代不了「有向且有序的包含」。

### 1.3 `meta` 是自由 JSON，不可依赖

`meta` 没有 schema、没有版本、没有索引。两个生产者（人 / AI）各写各的，字段名一漂移，
消费方拿到的就是一堆形状不一的字典。要「被别的 AI 调用后仿写出一样的」，规格必须
**版本化 + 服务端校验**，否则记录得越多越不可信。

---

## 2. 加两张结构

### 2.1 `vault_items` 加两列（不是新表）

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `spec_key` | STRING(48) null | `<kind>@<version>`，例如 `layout@1`、`component@1`。空表示这条没有结构化规格 |
| `spec` | JSON null | 按 `spec_key` 校验的结构化规格，见 §3 |

不复用 `meta`：`meta` 继续放「给人看的、不参与校验」的东西（`useCase`、`vars`、
`turnaround` 之类）。`spec` 一旦进来就必须过 schema —— **同一列里混着"要校验的"和
"随便写的"，校验就形同虚设**。

为什么不单独开 `vault_specs` 表：一条条目只存一个当前版本，覆盖即升级。
「历史版本」这件事由文件层承担（`vault_files` 内容寻址，`source` 文件的 sha 就是版本指纹），
再造一张版本表只会得到一份没人回滚的日志。

### 2.2 新表 `vault_item_links`

| 列 | 类型 | 说明 |
| --- | --- | --- |
| id | BIGINT UNSIGNED PK | |
| ownerId | BIGINT UNSIGNED | 与条目同属主（读写判据不变，仍是 owner 归属） |
| fromItemId | BIGINT UNSIGNED | 主体 |
| toItemId | BIGINT UNSIGNED | 客体 |
| relation | STRING(24) | 闭集，见 §2.3 |
| sortOrder | INTEGER | 只在有序关系里有意义 |
| label | STRING(60) null | 该关系上的补充标签（如组件在版式里的区域名） |
| createdAt | DATETIME | |

索引：`unique(from_item_id, to_item_id, relation)`、`(owner_id, from_item_id, sort_order)`、
`(owner_id, to_item_id)`（反向查「谁在用我」必须有这条，否则详情页要全表扫）。

`sortOrder` 是必须的：「这个版式用了哪些组件」**顺序就是信息**（顶栏 → 主区 → 右侧栏）。
用 `id` 排序会在删除重插后全部错位。

### 2.3 关系闭集（5 种，代码常量）

放 `src/app/vault/utils/link.js`，与 `kind.js` 同构（单一来源、不可运行期扩展）。

| relation | from → to | 语义 | 有序 |
| --- | --- | --- | --- |
| `contains` | page → layout | 这个页面有哪几种版式 | 是 |
| `uses` | layout → component | 这个版式按顺序用了哪些组件 | 是 |
| `styled_by` | layout / component → theme | 这套皮肤实现了它 | 否 |
| `variant_of` | layout → layout | B 是 A 的变体（派生，见 §4） | 否 |
| `documents` | spec → 任意 | 这份规范在描述谁 | 否 |

**合法性矩阵**：`relation` 与两端 `kind` 的组合在 service 层校验，不合法直接 400。
比如 `uses` 的 from 必须是 `layout`、to 必须是 `component`。
不校验的话第一次录错就会在「配方」接口里炸出一个空组件。

---

## 3. 四种 spec

`spec_key` 与 `kind` 一一对应：`theme@1` / `page@1` / `layout@1` / `component@1`。
校验器注册表在 `src/app/vault/utils/specs/index.js`，每个 key 一个 JSON Schema，
用项目已有的 AJV 校验。**未知 `spec_key` 一律 400** —— 不做「先存了再说」，
存进去的脏数据比没数据更坏。

### 3.1 `theme@1` —— 只有令牌与效果，没有布局

```json
{
  "material": "glass",
  "modes": ["light", "dark"],
  "tokens": {
    "--mauth-surface": { "light": "#ffffff", "dark": "#141821" },
    "--mauth-primary-2": { "light": "#6366f1", "dark": "#7c8cff" }
  },
  "scale": {
    "radius": { "sm": "8px", "md": "12px", "lg": "16px" },
    "space": [4, 8, 12, 16, 24, 32],
    "font": { "body": "14px", "title": "15px", "kpi": "28px" }
  },
  "effects": { "blur": "18px", "border": "1px solid", "shadow": "0 12px 32px" }
}
```

两个刻意的约束：

- **令牌值写成 `{light, dark}` 双模对象，不是两套数组。** 分开写一定会漂移 ——
  新增一个令牌时只补了一份，深色下那个属性就静默消失（这个项目踩过）。
- **`effects` 里只存参数，不存完整颜色。** 颜色必须是 `tokens` 的键，
  这样「换皮肤只需替换 tokens」才有意义。

### 3.2 `page@1` —— 一屏的契约

```json
{
  "route": "/library",
  "title": "库浏览",
  "device": ["standard", "mobile"],
  "regions": ["nav", "content"],
  "queries": ["q", "collection", "tag", "page"],
  "states": ["loading", "empty", "error"]
}
```

`states` 不是为了好看：AI 仿写时最容易漏的就是空态与失败态，
把它们写成枚举，验收清单就能逐条问「这三种画了吗」。

### 3.3 `layout@1` —— 骨架与区域

以库里真实的「概览页布局 A · 参考版」为例（九列等比）：

```json
{
  "page": "overview",
  "device": "standard",
  "canvas": { "ratio": "352:156", "w": 1440, "h": 900 },
  "place": {
    "id": "root", "label": "舞台", "dir": "row", "align": "start", "gap": 4,
    "tracks": [
      { "id": "rail", "label": "左侧竖卡", "size": "15.4%", "cross": "10.9%" },
      { "id": "g1", "role": "gap", "size": "2.0%" },
      { "id": "main", "label": "主区", "size": "82.6%", "dir": "column", "gap": 0,
        "tracks": [
          { "id": "top", "label": "顶栏", "size": "auto", "cross": "100%" },
          { "id": "g2", "role": "gap", "size": "0.31fr" },
          { "id": "cards", "label": "卡片行", "size": "5.54fr", "dir": "row", "gap": 0,
            "tracks": [
              { "id": "trend", "label": "折线卡", "size": "96fr" },
              { "id": "g3", "role": "gap", "size": "7.5fr" },
              { "id": "ring", "label": "圆环卡", "size": "57fr" },
              { "id": "g4", "role": "gap", "size": "7.5fr" },
              { "id": "photo", "label": "图片卡", "size": "57fr" },
              { "id": "g5", "role": "gap", "size": "7.5fr" },
              { "id": "side", "label": "第四列", "size": "47fr" }
            ] },
          { "id": "g6", "role": "gap", "size": "1.08fr" },
          { "id": "foot", "label": "底部行", "size": "2.7fr", "dir": "row", "gap": 0,
            "tracks": [
              { "id": "foot1", "size": "1fr" }, { "id": "foot2", "size": "1fr" },
              { "id": "foot3", "size": "1fr" }, { "id": "foot4", "size": "1fr" }
            ] }
        ] }
    ]
  },
  "rel": [
    { "type": "align", "a": "rail", "b": "top", "edge": "top", "note": "竖卡顶边与顶栏齐平" },
    { "type": "equal", "a": "trend", "b": "ring", "axis": "h", "note": "三卡等高" },
    { "type": "equal", "a": "ring", "b": "photo", "axis": "h" },
    { "type": "ratio", "a": "ringInset", "of": "ring", "axis": "w", "value": 0.72,
      "note": "环径 = 卡宽 72%" },
    { "type": "overhang", "a": "float1", "of": "photo", "edge": "right", "by": 0.12,
      "note": "浮卡压第四列并越出右缘" },
    { "type": "overhang", "a": "float2", "of": "photo", "edge": "bottom", "by": 0.04,
      "note": "第二张浮卡越出下缘" }
  ],
  "collapse": [
    { "at": 820, "track": "rail", "to": "drawer", "note": "侧栏收成抽屉" },
    { "at": 720, "track": "cards", "dir": "column", "gap": 12, "note": "卡片行改竖排" }
  ],
  "assert": [
    { "id": "rail", "box": [0.0, 0.0, 0.161, 0.109] },
    { "id": "main/top", "box": [0.181, 0.0, 0.846, 0.083] },
    { "id": "main/cards/trend", "box": [0.181, 0.103, 0.345, 0.462] },
    { "id": "main/cards/ring", "box": [0.559, 0.103, 0.205, 0.462] },
    { "id": "main/cards/photo", "box": [0.795, 0.103, 0.205, 0.462] },
    { "id": "main/foot", "box": [0.181, 0.776, 0.846, 0.224] }
  ]
}
```

三条要读出来的东西：

- **`place` 里没有行号、没有列号、没有像素坐标。** 一个元素的位置 = 它的祖先链 + 它在兄弟里的下标。
  这就是「相对位置」的直接表达：`main/cards/ring` 说的是「主区 → 卡片行 → 第 3 槽」，
  窗口怎么缩，这句话都成立。
- **`role: "gap"` 的轨道是间隙，不是元素。** 参考图里两处间隙不等（4px 与 14px），
  取一个统一 `gap` 会失真，所以把间隙也写成轨道 —— 它参与切分，但不挂内容。
- **`rel` 只写「流表达不了的关系」。** 三卡等高、环径是卡宽的 72%、浮卡有意越界，
  这三件事用嵌套说不了，才进 `rel`；其余靠 `tracks` 的顺序与尺寸就够了。

### 3.4 `component@1` —— 组件的槽位几何

用户截图里那张「操作成功率」卡，红框圈的是**标题 / 今日徽标 / 环形图 / 两个 KPI**。
用**同一套 `place`** 描述，只是叶子轨道挂 `slot` 而不是 `component`：

```json
{
  "name": "操作成功率卡",
  "box": { "minW": 320, "radius": "lg", "padding": 16 },
  "place": {
    "id": "card", "dir": "column", "gap": 12,
    "tracks": [
      { "id": "head", "label": "标题行", "dir": "row", "align": "center",
        "justify": "between", "size": "auto",
        "tracks": [
          { "id": "title", "label": "标题", "slot": "text", "size": "auto" },
          { "id": "badge", "label": "今日徽标", "slot": "chip", "size": "auto" }
        ] },
      { "id": "body", "dir": "row", "gap": 16, "align": "center", "size": "1fr",
        "tracks": [
          { "id": "ring", "slot": "chart", "size": "44%" },
          { "id": "kpis", "dir": "column", "gap": 8, "size": "1fr",
            "tracks": [
              { "id": "kpi1", "slot": "kpi", "size": "1fr" },
              { "id": "kpi2", "slot": "kpi", "size": "1fr" }
            ] }
        ] }
    ]
  },
  "slots": [
    { "id": "title", "kind": "text",  "text": "操作成功率", "style": { "size": 15, "weight": 600 } },
    { "id": "badge", "kind": "chip",  "text": "今日" },
    { "id": "ring",  "kind": "chart", "chart": { "type": "radial", "value": 100, "max": 100 } },
    { "id": "kpi1",  "kind": "kpi",   "label": "今日操作", "value": "5次" },
    { "id": "kpi2",  "kind": "kpi",   "label": "失败",     "value": "0次" }
  ],
  "rel": [
    { "type": "pin",   "a": "badge", "to": "title", "edge": "right", "gap": 8 },
    { "type": "equal", "a": "kpi1",  "b": "kpi2",  "axis": "w", "note": "两条 KPI 等宽" },
    { "type": "align", "a": "kpi1",  "b": "kpi2",  "edge": "left" },
    { "type": "align", "a": "kpis",  "b": "ring",  "edge": "center", "axis": "y" }
  ],
  "assert": [
    { "id": "title", "box": [0.03, 0.05, 0.55, 0.10] },
    { "id": "ring",  "box": [0.04, 0.18, 0.44, 0.66] },
    { "id": "kpi1",  "box": [0.60, 0.24, 0.36, 0.16] },
    { "id": "kpi2",  "box": [0.60, 0.48, 0.36, 0.16] }
  ]
}
```

这张 spec 读起来就是人话，逐句对应：

| 句子 | 对应声明 |
| --- | --- |
| 标题在卡片顶上，徽标贴着标题的右端 | `card.tracks[0].id=head` + `rel: pin(badge→title.right)` |
| 环形图在标题行下面，占卡宽的 44% | `body.tracks[0] = "44%"` |
| 两个 KPI 竖排在环的右边，等高、等宽、左端对齐 | `kpis.dir=column` + `rel: equal(w)` + `rel: align(left)` |
| 两条 KPI 与环在垂直方向居中对齐 | `body.align=center` + `rel: align(center,y)` |

**没有一处写「第几行第几列」。** 上面这四句话是同一份数据的两种读法 ——
`place` 给机器，表格给人，互相能对上。

### 3.5 双轨制：`place` 负责生成，`assert` 负责验收

这是整份方案里最要紧的一条判断。

- **只给坐标**（Figma 式的绝对定位）：AI 能画出这一张，但产不出响应式代码，
  窗口一缩就散架。
- **只给结构**（`place`）：AI 写得出来，可它**没法自检** —— 写完了也不知道
  自己排得对不对，只能等人看图。

所以两者并排：`place` 是「怎么写」，`assert` 是「算不算对」。
`assert.box` = `[x, y, w, h]`，**相对元素盒子归一化到 0–1**。

验收方式是可自动化的：渲染出来后量每个 slot 的
`getBoundingClientRect()`，除以父盒子的宽高，与 `assert.box` 逐项比对，
任一维误差 > `0.02` 判不合格。这样就有一条**机器判据**，不用人盯着截图说"差不多"。

`assert` 不是必填。填了就必须对得上，没填就是"只要求结构"。

两者的分工不要搞反：**`place` 是源头，`assert` 是快照**。
`place` 改了要重算 `assert`；`assert` 与渲染不符时，先怀疑 `assert` 记的是旧版式。

### 3.6 三条路径 = 集合树，末段是**条目**不是集合

用户给的三条路径：

```
前端开发 → 版式 → A 版式（内含 xxx 组件，可超链接到 a 组件）
前端开发 → 组件 → aaa 系列 → a 组件
前端开发 → 主题 → A 主题（含 a / b / c 版式）
```

对照 `vault_collections` 的 `parent_id` + `depth`（0/1/2，最多三层）：
**不需要抬高 depth 上限**，因为三条路径的最后一段都是「条目」。

| 路径 | 集合（容器） | 条目（内容） |
| --- | --- | --- |
| 前端开发 → 版式 | `前端开发`(0) → `版式`(1) | A / B / C / D 四条 `layout` |
| 前端开发 → 组件 → aaa 系列 | `前端开发`(0) → `组件`(1) → `aaa 系列`(2) | `component` |
| 前端开发 → 主题 | `前端开发`(0) → `主题`(1) | `theme` |

把「前端布局」当成一个分类，是把**容器**和**内容**混了：集合回答「存在哪一栏」，
条目回答「这是哪个东西」。一条条目只属于一个集合，但可以被任意多条关系引用（§2.2），
所以「A 主题包含 a/b/c 版式」用 `contains` 关系表达，**不要**为了让它出现在三个地方就复制三份。

### 3.7 放置描述：名字路径 + 嵌套轨道（替代坐标矩阵）

早前一版用「格子表」描述放置：

```json
"grid": { "type": "matrix", "rows": 2, "cols": 2 },
"cells": [
  { "at": [1, 1], "span": [1, 2], "slot": "title" },
  { "at": [2, 1], "span": [1, 1], "slot": "ring" },
  { "at": [2, 2], "span": [1, 1], "slot": "kpis" }
]
```

它抄的是用户原话「具体位置是（1，1）title」，写法直觉，但**表达不了元素之间的关系**，
而且会把版式锁死。四处硬伤，都是实测出来的：

| 场景 | 矩阵为什么不行 |
| --- | --- |
| 徽标贴标题右端 | `at:[1,1]` 只能让 badge 也落在 (1,1)，与 title 重叠；要错开就得把这一行再切子网格，而 `cells` 是**一层平面**，没有子网格 |
| 两条 KPI 等宽 | 矩阵只说「各占 1 格」；格子等宽是网格碰巧如此，不是声明。换一次 `cols` 值就散 |
| 浮卡越出右缘 12% | 「有意越界」在格子里没有词汇，只能加注释 —— 注释不进渲染也不进校验 |
| 加一个统计项 | 在 (1,2) 插入后，后面所有行号列号全变，`assert` 跟着改，漏一处就是假绿 |

根子上是一句话：**矩阵记录的是「位置」，我们要的是「关系」。**
位置在响应式里根本不存在（窗口一变就变），关系才不变。所以换成

#### 3.7.1 新结构：一棵轨道树

一个节点两种形态 —— **有 `tracks` 的就是容器，没有的就是叶子**：

```
node = {
  id:       string           // 名字，路径分隔符用 /
  label?:   string           // 人读的名字
  role?:    "gap"             // 只作间隙的轨道，不挂内容
  size:     string | number   // 主轴尺寸： "52fr" / "16.1%" / "auto" / "content" / 12(=12px)
  cross?:   string | number   // 交叉轴尺寸；缺省随容器的 align（如左侧竖卡只占前两行高）
  dir?:     "row" | "column"  // 有 tracks 才需要，决定主轴
  gap?:     number            // 子轨间距（px）
  align?:   "start" | "center" | "end" | "stretch"   // 交叉轴落点
  justify?: "start" | "center" | "end" | "between" | "around"
  overflow?: "clip" | "visible"                      // 越界可见（浮卡要靠它）
  tracks?:  node[]            // 有序子轨 —— 顺序就是放置顺序
  slot?:    string            // 组件内部：挂槽位 id
  component?: string          // 版式层：挂组件 publicId（即「超链接」）
}
```

三件事随之消失：

- **行号列号没了。** 位置 = 祖先链 + 兄弟下标。`main/cards/ring` 不会因为前面加了一张卡而改变。
- **「跨列」没了。** 跨列不是一种关系，是**父容器的边界**。顶栏横跨 trend 到 side，
  是因为它挂在 `main` 上、而 `main` 只包含那几列 —— 不用 `span`。
- **`at` 与 `span` 两个数组没了。** 数组下标本身就是顺序，尺寸就在 `size` 里，一个事实一个字段。

#### 3.7.2 名字路径 = 可读、可跳、可断言

用户原话把位置说成「（1，1）title」。新写法把它升级成**名字路径**：

| 旧 | 新 |
| --- | --- |
| （1，1）title | `card/head/title` |
| （2，1）ring | `card/body/ring` |
| （2，2）kpis | `card/body/kpis` |

路径比坐标多出三件东西，正好是这条需求真正要的：

1. **加减元素不用重编号。** 在 `body` 里插一个 `legend`，其余路径一个字不变。
2. **路径就是地址。** 版式里 `component` 指向 `CpVrhjBHJ0jN`，详情页渲染成一枚可点链接，
   点进去就是那个组件 —— 用户说的「可以超链接到 a 组件」，落地形态就是路径。
3. **`assert` 能用路径说话。** `assert: [{ id: "card/body/ring", box: [...] }]`，
   人对得上、机器也解析得了。

#### 3.7.3 `rel`：五种流表达不了的关系

`tracks` 的顺序 + `size` 已经覆盖大多数情况；下面五种必须显式写，
**两端必须是已存在的 `id` 或路径**，否则校验 400：

| `type` | 含义 | 例子 |
| --- | --- | --- |
| `equal` | 两者同一轴尺寸相等 | 三张卡等高、两条 KPI 等宽 |
| `align` | 某条边对齐（`left/right/top/bottom/center`） | 两条 KPI 左端对齐；KPI 组与环垂直居中 |
| `ratio` | A 的某轴尺寸 = B 的倍数 | 环径 = 卡宽 72% |
| `pin` | 钉在另一元素的某角/边，带间距 | 徽标钉标题右端 8px |
| `overhang` | 有意越界，按倍数越出 | 浮卡越出右缘 12% |

```json
"rel": [
  { "type": "pin",   "a": "badge", "to": "title", "edge": "right", "gap": 8 },
  { "type": "equal", "a": "kpi1",  "b": "kpi2",  "axis": "w" },
  { "type": "overhang", "a": "float1", "of": "photo", "edge": "right", "by": 0.12 }
]
```

`overhang` 需要最近的可越界祖先带 `overflow: "visible"`，否则按 `clip` 处理 ——
这一条不说清，浮卡会被静默裁掉（这个仓库在别处踩过 `overflow:hidden` 裁弹窗）。

#### 3.7.4 读回成话：给人和给 AI 的同一份描述

`place` + `rel` 可以直接生成一段中文，AI 仿写时读这段，人验收时也读这段。
生成规则只有三条，够用：

1. 从上往下遍历树，每层写「`<父>` 里依次是 `<子1>`、`<子2>`…（`dir` 为横/竖，`size` 跟着写）」；
2. `role:"gap"` 的轨道改写成「间隙 X」；
3. 遍历完 `rel`，每条翻成一句「`a` 与 `b` …」。

以 §3.4 那张卡为例，输出就是：

> 卡片自上而下两块：标题行、内容行。
> 标题行里左右两端分放「标题」「今日徽标」，垂直居中。
> 内容行里依次是环形图（占 44%）与 KPI 列（占剩余）。
> KPI 列自上而下两条 KPI，等宽、左端对齐。KPI 列与环形图垂直居中对齐。

这段话是可核对的：四句 → 四处声明，缺一句就能指出来。**这就是「更详细的描述」**，
比坐标表多出来的不是字数，是**能被反驳**。

#### 3.7.5 旧 → 新，一张对照表

库里 4 套版式（§7 的 P1）都按这张表转，不重画：

| 旧字段 | 新落点 |
| --- | --- |
| `meta.grid.columns`（`"52fr 7fr 96fr …"`） | 拆成 `place.tracks[]`，`fr` 值原样进 `size`；空轨道标 `role:"gap"` |
| `meta.grid.rows` | 同一棵树的下一层（`dir: "column"`），不另起结构 |
| `meta.ratios[].w`（`"34.5%"` / `"1.55 : 1"` / `"四列均分"`） | `size`（百分比原样；比例式换成等分 `1fr` 组 + `rel: equal`；「均分」换成 N 个 `1fr`） |
| `meta.ratios[].h` | 同上，落在 `dir:"column"` 那层的 `size` |
| `meta.ratios[].element` | `label`（人读的名字不丢） |
| `meta.ratios[].note`（「环径 72% 卡宽」「越出右缘」「三等分」） | 归到 `rel`：`ratio` / `overhang` / `equal`；说不成关系的留在 `label` 旁不丢 |
| `meta.ratios[].ref`（`"52×99"` 之类的像素参考） | `assert.box` 的材料，不留在 place 里（place 不存像素） |
| `meta.canvas` / `meta.tech` | 原名保留，`canvas` 与 `place` 平级 |

转换判据：**转完的 `place` 能重画出原图**（`assert` 误差 < 0.02），
且 `grid.columns` 里每一个 `fr` 值都能在新结构里找到对应 `size` —— 少一个就是漏转。

### 3.8 源码 = 实物，spec = 图纸

「或者使用这个组件的源码，要可以直接展示看到」—— 这条给 `source` 加了一条硬要求：
**自包含**。单文件 HTML，样式内联或写在 `<style>` 里，不依赖构建、不引用相对路径的
js / css / 图片（图片用 data URI 或绝对外链）。

满足之后，详情页可以直接把 `source` 塞进
`<iframe sandbox="allow-scripts">` 的 `srcdoc` 渲染 —— 不起服务、不打包、不污染宿主页。

`spec` 与 `source` 是「图纸」与「实物」，两个都要：

| | `spec` | `source` |
| --- | --- | --- |
| 给谁 | AI | 人 |
| 回答 | 怎么生成 | 是不是这个 |
| 判据 | 过 schema、`assert` 误差 < 0.02 | 在 iframe 里渲染出来就是截图那张 |

两者不一致时**以 `source` 为准**（它才是用户真正看到的），并把差异回写 `spec`。
只留 spec 会让仿写「结构对、长相不像」；只留 source 会让 AI 只能整段复制、改一个尺寸就崩。

---

## 4. 组合：不做笛卡尔积

最容易走错的一步是把「主题 × 页面 × 版式」建成 3 层目录，得到 4 主题 × 6 页面 × 4 版式
= 96 条记录，其中 90 条是同一份骨架换了个颜色。任何一次结构微调要改 96 处。

**规则：**

1. `theme` 条目只存令牌与效果，**不存任何布局字段**；
2. `layout` 条目只存骨架与区域，**不存任何颜色字面量**（只能引用 token 名）；
3. 二者的结合**在查询时拼**（§5 的 recipe 接口），不落库；
4. 只有当某个 theme 对某个 layout 存在**结构性差异**（不只是换色，比如玻璃主题把
   侧栏改成浮层）时，才新建一条 layout，用 `variant_of` 指回基准，并在 spec 里写
   `overrides` 说明差在哪几条。

这样新增一套皮肤 = 1 条记录；新增一个版式 = 1 条记录；两者相乘不产生新记录。
**代价**：查询要靠拼装，不能一条 SQL 出结果 —— 这是这笔账里唯一要付的利息，值得。

---

## 5. 接口

### 5.1 写

```
POST /api/vault/v1/items            body 增加 specKey / spec
PUT  /api/vault/v1/items/:publicId  body 增加 specKey / spec
POST /api/vault/v1/items/:publicId/links    { toPublicId, relation, sortOrder?, label? }
DELETE /api/vault/v1/items/:publicId/links/:linkId
```

写入时三件校验，缺一不可：

1. `specKey` 的 kind 段必须等于条目的 `kind`（`component@1` 不能挂在 layout 上）；
2. `spec` 过对应 schema；
3. `relation` 两端 kind 在 §2.3 矩阵内。

### 5.2 读：一个「配方」换取全部可复现信息

```
GET /api/vault/v1/recipes?page=library&theme=glass&layout=a&device=standard
```

返回的是**一次组装好的成品**，不是让调用方自己拼：

```json
{
  "page":   { "publicId": "...", "spec": { } },
  "layout": { "publicId": "...", "spec": { } },
  "theme":  { "publicId": "...", "spec": { }, "tokens": { } },
  "components": [
    { "publicId": "...", "name": "筛选栏", "spec": { }, "preview": "/api/.../files/xxx" }
  ],
  "assets": { "layoutPreview": "/api/...", "layoutSource": "/api/..." },
  "checklist": [
    "画布 1440×900，两列 268px / 1fr，gap 20px",
    "≤820px 时侧栏变抽屉，入口在结果区工具行左侧",
    "三种状态都要画：loading / empty / error"
  ]
}
```

`checklist` 由 spec **自动生成**，不是手写的。它才是 AI 真正读的那几行 ——
一份 200 行的 JSON 不如 5 句祈使句好执行。生成规则：`place` 出轨道句（按 §3.7.4 的三条）、
`rel` 出关系句、`collapse` 出响应式句、`states` 出状态句、`assert` 出比例句。

**为什么必须有这个接口**：现在的 `/items/:id` 是「一条记录 + 它自己的文件」。
要复现一个页面，调用方得自己走 5~8 次请求、还得知道先看哪条关系。
「能查到」和「能照着做出来」之间差的就是这一步拼装。

### 5.3 `ingest-guide` 要跟着升级

`GET /ingest-guide` 现在是「一个 AI 照着这段文字就能入库」。加了 spec 与 relation 之后，
它必须补两段：**怎么写 spec**、**怎么挂关系**，否则新入库的条目仍然是一堆孤立文件。
这份 guide 的判据不变：完全不了解本项目的 AI，只看这段文字就能正确录入。

---

## 6. 前端落点

| 位置 | 加什么 | 为什么 |
| --- | --- | --- |
| 条目详情页 | 「关系」区：包含哪些 / 被谁使用 | 关系是这套模型的主要信息，藏在 API 里等于没做 |
| 条目详情页 | 「源码」区：`source` 直接进 `<iframe sandbox>` 渲染 | 用户要「可以直接展示看到」。spec 写得再准，看不见实物就不敢用 |
| 条目详情页 | 「规格」区：把 spec 按可读表格铺开（轨道、比例、槽位） | 用户已经在看 `meta.ratios` 表，这里是同一件事的规范化版本 |
| 新建/编辑 | `spec_key` 选择 + JSON 编辑器（可后置） | 先保证能读，写入可以走 API |

---

## 7. 落地顺序

| 阶段 | 内容 | 是否动既有数据 |
| --- | --- | --- |
| **P0** | 迁移加 `vault_item_links` 表 + `items.spec_key/spec` 两列；`utils/link.js`；`utils/specs/*` schema 注册表；POST/PUT 接 spec 与校验 | 否（新列可空） |
| **P1** | 回填：现有 4 条 `layout` 的 `meta.grid / meta.ratios` → `spec`（映射按 §3.7.5 那张表：`place.tracks[]` ← `meta.grid.columns/rows`，`rel` ← `ratios.note`，`assert.box` ← `ratios.ref`） | 是（只填新列，不改旧字段） |
| **P2** | `/links` 增删查；`/recipes` 组装；`/items/:id` 响应带 `relations` | 否 |
| **P3** | 首批内容：4 套皮肤（`theme@1`）+ 6 个页面（`page@1`）+ 4 条版式挂好 `uses` / `styled_by` + 先录 4 个组件 | 是（新增条目） |
| **P4** | 详情页关系区与规格区；可选：仿写校验脚本（截图量 bbox 比对 `assert`） | 否 |

P0 不动 `kind` 闭集、不动 `REQUIRED_ROLE_GROUPS`，所以**不需要发版**，也不影响已在库的 4 条。
P3 之前，模型是「能存但空」的状态 —— 这是故意的，先把管道铺好再灌内容。

---

## 8. 明确不做

| 不做 | 理由 |
| --- | --- |
| 图数据库（Neo4j 之类） | 关系只有 5 种、规模几百条，MySQL 一张关联表 + 一个反查索引足够。多一个存储就多一份运维与备份 |
| 绝对像素定位 | 那是 Figma 的活。我们存结构与比例，像素是渲染结果不是设计意图 |
| 版本树 / 分支 | 一条只存当前版本，覆盖即升级；历史在文件层（内容寻址）。分支会把「哪条是现在用的」变成一个新问题 |
| 新增 kind 表达层级 | `kind` 是校验规则选择器。加 `page` 这种 kind 会连带改模型、迁移、service、前端四层，换来一个 `meta.page` 字符串就能表达的东西 |
| 在 spec 里写颜色字面量 | 颜色只能来自 `theme.tokens`，否则换皮肤要改 spec，「皮肤」这个概念就失效了 |
| 把 `meta` 升级成 spec | 两个语义混一列，校验必然被绕过。分开才守得住 |

---

## 9. 怎么算做成了

三条可验证的判据：

1. **复现判据**：只给一个 `recipe` 响应 + 一张 `preview`，一个没看过本项目的 AI
   能产出结构一致的页面，`assert.box` 误差 < 0.02。
2. **正交判据**：同一 `layout` 换 `theme`，`layout` 的 spec 一个字段都不改；导出的
   截图骨架能对上、配色全变。
3. **增维判据**：给一套主题加一个新页面，只新增 1 条 `page` + 1 条 `layout`，
   `theme` 不动，`recipes` 立刻能查到 —— 如果需要动 `theme`，说明轴划错了。
4. **路径判据**：§3.6 的三条路径在集合树里都能走通，且最后一段点进去是**条目详情**
   而不是一个空集合；中途不出现「同一批名字在两个地方都要维护」。

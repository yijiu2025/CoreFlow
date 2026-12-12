/**
 * 藏宝阁（vault）两套闭集：kind（品类）与 file role（文件角色）
 *
 * 🔴 **本文件是这两套闭集的唯一来源**：模型、迁移、service、路由、前端（经 /taxonomy）
 *    都只能 import 这里，任何地方不得自行复制一份枚举。
 *    理由：AI 要先拿到稳定枚举才能生成检索条件；两份枚举一漂移，写进库的 kind 立刻五花八门。
 *
 * 为什么是「闭集」而不是数据库字典表：kind 决定**校验规则**（哪些 role 必填）与
 *    **前端渲染分支**（3D 查看器 / 代码高亮 / 图片灯箱），运行期乱加会渲染不出来。
 *    新增 kind = 改本文件 + 发版。
 *
 * 校验口径（依据 architecture.md §3 + requirements.md §2.1）：
 *   1. kind 必须在 9 个里，role 必须在 22 个里 —— 拼错（`preivew`）必须当场拒掉；
 *   2. 「必需 role」只用于**发布/入库完整度**判定（`missingRequiredRoles`），
 *      不用于拒绝上传 —— 两阶段写入是「先掉元数据、再逐个传文件」，
 *      传第一个文件时另一条必需 role 本来就还没传。
 *      故 OPTIONAL_ROLES 定义为闭集里「除必需候选之外」的其余全部 role。
 *   3. drama 的必需项是 `script` **或** `storyboard`（二选一），
 *      因此必需项按「组」表达：每组内命中一个即可，见 REQUIRED_ROLE_GROUPS。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */

/**
 * kind 闭集（9 个），顺序即 /taxonomy 与首页宫格的展示顺序
 * @type {string[]}
 */
const KINDS = ['layout', 'component', 'theme', 'image', 'model3d', 'drama', 'prompt', 'spec', 'dataset'];

/**
 * file role 闭集（22 个）
 *
 * 一个 item 的同一 role 至多一个文件（vault_files 的 `unique(item_id, role)` 是硬约束）。
 * 不搞 `preview-1` / `preview-2` —— AI 取文件时永远不该问「取哪一张」。
 * @type {string[]}
 */
const ROLES = [
  'cover',
  'preview',
  'thumb',
  'source',
  'bundle',
  'model',
  'texture',
  'turnaround-front',
  'turnaround-back',
  'turnaround-left',
  'turnaround-right',
  'turnaround-top',
  'turnaround-bottom',
  'script',
  'storyboard',
  'video',
  'audio',
  'subtitle',
  'doc',
  'data',
  'original',
  'attachment'
];

/**
 * 必需 role **分组**：kind → 组数组，每组是「候选 role」，组内命中任意一个即算满足
 *
 * 只有 drama 是真二选一（剧本 or 分镜）；其余 kind 的每组只有一个候选，
 * 用统一结构表达是为了让 `missingRequiredRoles` 不必写 special case。
 * prompt 无必需文件（正文写进 summary/description/meta.vars）。
 * @type {Record<string, string[][]>}
 */
const REQUIRED_ROLE_GROUPS = {
  layout: [['preview'], ['source']],
  component: [['preview'], ['source']],
  theme: [['preview']],
  image: [['original']],
  model3d: [['model']],
  drama: [['script', 'storyboard']],
  prompt: [],
  spec: [['doc']],
  dataset: [['data']]
};

/**
 * 必需 role 候选全集：kind → role 数组（由 REQUIRED_ROLE_GROUPS 派生，不手写以免漂移）
 * @type {Record<string, string[]>}
 */
const REQUIRED_ROLES = Object.fromEntries(
  KINDS.map(kind => {
    const groups = REQUIRED_ROLE_GROUPS[kind] || [];
    return [kind, [...new Set(groups.flat())]];
  })
);

/**
 * 可选 role：kind → role 数组（闭集里除必需候选之外的其余 role）
 * @type {Record<string, string[]>}
 */
const OPTIONAL_ROLES = Object.fromEntries(
  KINDS.map(kind => [kind, ROLES.filter(role => !REQUIRED_ROLES[kind].includes(role))])
);

/**
 * kind 的对外说明（/taxonomy 直接原样返回给 AI）
 * @type {Record<string, {label: string, description: string}>}
 */
const KIND_META = {
  layout: {
    label: '整页布局',
    description: '落地页 / 后台页 / 详情页的完整版式，AI 可直接照抄结构与配色；必需 preview（效果图）+ source（源码）'
  },
  component: {
    label: '组件片段',
    description: '卡片、表格、导航、动效块等可独立嵌入的片段；必需 preview（效果图）+ source（源码）'
  },
  theme: {
    label: '配色皮肤',
    description: '色板、暗色方案、渐变集；配色值放 meta.tokens，必需 preview（效果图）'
  },
  image: {
    label: '图片素材',
    description: '生成图、参考图、纹理、背景；必需 original（原始图），宽高放 meta.width/height'
  },
  model3d: {
    label: '3D 资源',
    description: 'glb/obj/fbx + 贴图 + 六视图；必需 model（主模型，glb 优先），六视图用 turnaround-* 各一'
  },
  drama: {
    label: '短剧任务',
    description: '剧本、分镜、角色设定、生成参数；必需 script 或 storyboard 之一，episodes/characters/genParams 放 meta'
  },
  prompt: {
    label: '提示词模板',
    description: '可复用的 prompt + 变量声明；正文写进 summary/description，变量契约放 meta.vars，无必需文件'
  },
  spec: {
    label: '规范文档',
    description: '设计规范、代码规范、风格指南；必需 doc（md/pdf 正文），适用范围放 meta.appliesTo'
  },
  dataset: {
    label: '数据集',
    description: '语料、标注、结构化样本；必需 data（json/csv），行数与字段放 meta.rows/meta.schema'
  }
};

/**
 * 是否合法 kind
 * @param {unknown} value 待判定值
 * @returns {boolean}
 */
function isKind(value) {
  return typeof value === 'string' && KINDS.includes(value);
}

/**
 * 是否合法 role
 * @param {unknown} value 待判定值
 * @returns {boolean}
 */
function isRole(value) {
  return typeof value === 'string' && ROLES.includes(value);
}

/**
 * 自定义角色：预设 22 类之外，允许上传时填「三视图」这类自定义归属标签。
 * 🔴 role 会进 URL 路径与磁盘文件名，故只收中英文/数字/下划线/短横线，长度 ≤32（列宽同口径）。
 * @param {unknown} value 待判定值
 * @returns {boolean} 是否为合法自定义 role
 */
function isCustomRole(value) {
  return typeof value === 'string' && /^[\u4e00-\u9fa5A-Za-z0-9_-]{1,32}$/.test(value);
}

/**
 * 上传/槽位可接受的 role：预设闭集 + 自定义标签
 * @param {unknown} value 待判定值
 * @returns {boolean} 是否可接受
 */
function isAcceptableRole(value) {
  return isRole(value) || isCustomRole(value);
}

/**
 * 校验 (kind, role) 组合
 *
 * 只判两个闭集的成员资格 + kind 是否被识别（未知 kind 无法确定任何规则）。
 * 不断言「必需 role 是否已齐」—— 那是 `missingRequiredRoles` 的职责，
 * 且必须等文件传完（或 publish 时）才判得了。
 *
 * @param {unknown} kind 品类
 * @param {unknown} role 文件角色
 * @returns {{ok: boolean, error: string}} `error` 为人类可读原因，ok 时为空串
 */
function validateKindRole(kind, role) {
  if (!isKind(kind)) return { ok: false, error: `INVALID_KIND:未知品类 ${String(kind)}` };
  if (!isAcceptableRole(role)) return { ok: false, error: `INVALID_ROLE:未知文件角色 ${String(role)}` };
  return { ok: true, error: '' };
}

/**
 * 计算某 kind 还缺哪些必需 role（每组命中一个即算满足）
 *
 * 输出是「每组一个代表」：`drama` 缺 `script`/`storyboard` 时返回 `['script']`
 * （提示 AI 至少补一个），其余 kind 返回的就是缺的那个 role 本身。
 *
 * @param {string} kind 品类
 * @param {Iterable<string>} presentRoles 该 item 已有的 role
 * @returns {string[]} 缺失项；kind 未知时返回空数组（调用方应先校验 kind）
 */
function missingRequiredRoles(kind, presentRoles) {
  if (!isKind(kind)) return [];
  const present = new Set(presentRoles || []);
  const missing = [];
  for (const group of REQUIRED_ROLE_GROUPS[kind]) {
    if (!group.some(role => present.has(role))) missing.push(group[0]);
  }
  return missing;
}

export {
  KINDS,
  ROLES,
  REQUIRED_ROLE_GROUPS,
  REQUIRED_ROLES,
  OPTIONAL_ROLES,
  KIND_META,
  isKind,
  isRole,
  isCustomRole,
  isAcceptableRole,
  validateKindRole,
  missingRequiredRoles
};

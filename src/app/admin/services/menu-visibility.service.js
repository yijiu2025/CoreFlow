/**
 * 菜单可见性规则（**唯一来源**）
 *
 * 两处消费：
 * 1. `GET /admin/v1/session/routes` 的裁剪 —— 决定侧栏能看见什么；
 * 2. `POST/PUT /admin/v1/menus` 的写入校验 —— 决定什么样的菜单允许入库。
 *
 * 两条规则必须成对存在：
 *   · 读侧**默认拒绝**（没授权就不下发）；
 *   · 写侧**必须声明权限码**（除了 `/settings/` 自助区）。
 *
 * 只做读侧的默认拒绝，管理员仍能建出一个"没有权限码的页面菜单" —— 它拿不到任何
 * 授权，看起来是隐藏了，但只要哪天有人为了"先让它显示出来"放宽判据，就会变成
 * 全员可见。写侧直接拒掉，这类数据压根进不来。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */

/**
 * 自助区路径前缀（保留命名空间）
 *
 * 只有"每个后台用户管自己"的页面可以落在这里：个人资料、通知偏好、外观与主题、
 * 账号与安全、消息中心、我的操作日志。它们不参与菜单授权，登录即可见。
 *
 * ⚠️ 具体有哪几页**以 `sys_menu` 为准**，不要在代码里维护清单 —— 清单一定会随新增
 *    页面腐坏，而判据（前缀）不会。
 *
 * 🔴 管理页**不准**挂进来 —— 落进来就等于对所有登录用户开放。新增自助页只能
 *    复用这个前缀，不要另起一个。
 */
const SELF_SERVICE_PREFIX = '/settings/';

/**
 * 路径是否属于自助区
 *
 * @param {unknown} path 菜单路径
 * @returns {boolean} 是否自助区路径
 */
function isSelfServicePath(path) {
  return String(path || '').startsWith(SELF_SERVICE_PREFIX);
}

/**
 * 校验「页面菜单必须声明权限码」
 *
 * 判据只看 `type === 'menu'`：
 *   · `dir` 是容器，本身不进路由，不需要码；
 *   · `btn` 在 `toModelFields` 里已有更严的规则（必须填码）。
 *
 * 例外只有自助区：`/settings/` 下的页面允许不填码，这是**显式白名单**，
 * 不是"没写码就放行"。
 *
 * @param {object} payload 菜单字段（模型口径：`type` / `permission` / `path`）
 * @returns {void}
 * @throws {Error} `INVALID_PARAM:...`
 */
function assertMenuDeclaresPermission(payload) {
  if (payload?.type !== 'menu') return;
  if (payload.permission) return;
  if (isSelfServicePath(payload.path)) return;
  throw new Error('INVALID_PARAM:页面菜单必须填写权限码；只有 /settings/ 下的自助页（个人资料、通知偏好等）可以不填');
}

/**
 * 是否自助区页面
 *
 * 两个条件都要满足：路径在 `/settings/` 下，且**没有声明权限码** —— 一旦声明，
 * 它就是管理页，按角色授权走（自助区不是管理页的后门）。
 *
 * 🔴 判据是**路径前缀**，不是"没写权限码"：后者等于"漏写一个码就自动对
 *    所有人放行" —— 新建一个顶级页面、忘了填码，当天就全员可见。
 *
 * @param {object} node 菜单节点
 * @returns {boolean} 是否自助页
 */
function isSelfServicePage(node) {
  return node?.type === 'menu' && node.permission == null && isSelfServicePath(node.path);
}

/**
 * 顶级自助目录：**全部子项**都是自助区页面才整组成立
 *
 * 只要有一个子项带权限码 / 不在 `/settings/` 下，这一组就按授权走：
 * 混合组放行等于把管理页送给所有人，而带码子项又会被前端过滤掉，
 * 结果是一个点开空一半的目录。
 *
 * 🔴 "是否顶层"用**递归深度**判，不用 `parent_id`：后者是数据字段，
 *    漏填或被改成 0 会让一个深层目录冒充顶级自助目录 —— 判错就是
 *    "给所有人放开一组页面"。树形是递归出来的结构事实，伪造不了。
 *
 * @param {object} node 菜单节点
 * @param {number} depth 当前层级（0 = 顶级）
 * @returns {boolean} 是否自助目录
 */
function isSelfServiceDir(node, depth) {
  if (depth !== 0 || node?.type !== 'dir') return false;
  const children = node.children || [];
  return children.length > 0 && children.every(isSelfServicePage);
}

/**
 * 「个人设置」这一组菜单的 id（目录 + 其下全部自助页）
 *
 * 两个消费方，语义必须一致：
 *   1. 新建角色时作为**默认授权** —— 个人设置默认人人都有，但开关要能关；
 *   2. 菜单树工具（对账 / 提示）想知道"哪一组是不需要权限码的"。
 *
 * 只从树里取，不在代码里写死 id：菜单是数据，id 会随重建变化。
 *
 * @param {Array<object>} tree 菜单树（前端同构结构，含 `children`）
 * @returns {number[]} 菜单 id 列表（目录在前）；没有自助目录时为空数组
 */
function selfServiceMenuIds(tree) {
  const dir = (tree || []).find(node => isSelfServiceDir(node, 0));
  if (!dir) return [];
  return [Number(dir.id), ...(dir.children || []).map(child => Number(child.id))];
}

export {
  SELF_SERVICE_PREFIX,
  isSelfServicePath,
  isSelfServicePage,
  isSelfServiceDir,
  selfServiceMenuIds,
  assertMenuDeclaresPermission
};

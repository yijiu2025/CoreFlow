/**
 * 系统管理接口（用户 / 角色 / 菜单 / 部门 / 岗位 / 字典 / 参数）
 *
 * 路径前缀 `/api/admin/v1`；列表统一返回 `{ rows, total, pageNum, pageSize }`。
 *
 * @author yijiu2025
 * @since 2026-11-09
 */
import http, { ApiError, del, download, get, patch, post, put } from './http';
import type {
  DangerConfirm,
  DeptHistoryRow,
  DeptNode,
  GrantHistoryPage,
  MenuNode,
  PageResult,
  PermissionGraph,
  PendingKick,
  PostMember,
  RoleRow,
  StepUpChallenge,
  StepUpFactors,
  StepUpPayload,
  TempPasswordRow,
  UserAppRow,
  UserDeletionRequest,
  UserProfile,
  UserOptions,
  UserRow,
  UserSessionRow
} from './types';

const BASE = '/api/admin/v1';

/* ── 用户 ─────────────────────────────────────────────────── */

/** 用户分页查询参数 */
export interface UserQuery {
  pageNum?: number;
  pageSize?: number;
  keyword?: string;
  deptId?: number | null;
  /** 子应用过滤：只留在该应用里有角色的人（空 = 全部应用） */
  appId?: string | null;
  status?: number | null;
  /** 只看「一个有效角色都没有」的账号（供超管补授权；非超管被应用域先过滤成空） */
  noRole?: boolean;
  /** 只看当前在线（Redis 有有效会话）的用户 */
  online?: boolean;
  /** 按在线会话来源应用筛选（命中该 app 的有效会话） */
  onlineApp?: string | null;
  /**
   * 按相关性排序（完全相等 > 账号前缀 > 邮箱前缀 > 其它模糊）
   *
   * 只给"先搜后选"的下拉用（负责人 / 经办人）。用户列表页不开 —— 那里要"最新的在前"。
   */
  rankByKeyword?: boolean;
}

/** 用户分页 */
export function listUsers(query: UserQuery): Promise<PageResult<UserRow>> {
  return get(`${BASE}/users`, query as Record<string, unknown>);
}

/** 用户表单引用选项（部门 / 角色 / 岗位） */
export function userOptions(): Promise<UserOptions> {
  return get(`${BASE}/users/options`);
}

/** 某用户的授权历史（授权 / 取消流水） */
export function userGrants(id: number, query: Record<string, unknown> = {}): Promise<GrantHistoryPage> {
  return get(`${BASE}/users/${id}/grants`, query);
}

/**
 * 批量授权：对多个用户追加 / 移除同一组角色
 *
 * 刻意只有 add / remove，没有 replace —— 覆盖式批量的破坏力太大
 * （一次误操作会把一批人原有角色全冲掉，流水只能事后解释、无法恢复）。
 */
export function batchGrantRoles(body: {
  userIds: number[];
  roleIds: number[];
  mode: 'add' | 'remove';
}): Promise<{ count: number }> {
  return post(`${BASE}/users/roles/batch`, body);
}

/** 新建用户 */
export function createUser(body: Record<string, unknown>): Promise<{ id: number; uid: string }> {
  return post(`${BASE}/users`, body);
}

/** 编辑用户 */
export function updateUser(id: number, body: Record<string, unknown>): Promise<null> {
  return put(`${BASE}/users/${id}`, body);
}

/** 启用 / 冻结用户 */
export function updateUserStatus(id: number, status: number): Promise<null> {
  return put(`${BASE}/users/${id}/status`, { status });
}

/* ── 二次验证（高危写操作的前置） ─────────────────────────── */

/** 我可用哪些验证方式（只回脱敏邮箱与布尔值） */
export function stepUpFactors(): Promise<StepUpFactors> {
  return get(`${BASE}/stepup/factors`);
}

/**
 * 为「某动作 + 某目标」签发一次性凭据
 *
 * 凭据绑定动作与目标：为了看 A 而通过的验证，不能拿去删 B。
 */
export function requestStepUpChallenge(body: {
  action: 'user.delete' | 'user.app-deactivate' | 'user.temp-password';
  targetId: number;
  method?: 'email' | 'password';
}): Promise<StepUpChallenge> {
  return post(`${BASE}/stepup/challenge`, body);
}

/* ── 账号高危操作（都要 stepUp 一次性凭据） ────────────────── */

/** 待执行的注销申请 + 会话未踢干净的记录 */
/**
 * 用户详情（概览 / 应用 / 角色权限 / 最近记录）
 *
 * 后端一个接口给全，职级可见性也在后端判（同级能看、下级看不了上级）。
 */
export function userProfile(id: number): Promise<UserProfile> {
  return get(`${BASE}/users/${id}/profile`);
}

/**
 * 调整某一条权限：allow / deny / inherit
 *
 * 落 PBAC 个人策略（`iam_inline_policy`），Deny 优先于角色授予。
 */
export function setUserPermission(
  id: number,
  body: { appId: string; code: string; effect: 'allow' | 'deny' | 'inherit' }
): Promise<{ appId: string; appLabel: string; allow: string[]; deny: string[] }> {
  return put(`${BASE}/users/${id}/permissions`, body);
}

export function userDeletion(
  id: number
): Promise<{ requests: UserDeletionRequest[]; pendingKicks: PendingKick[]; confirm: DangerConfirm }> {
  return get(`${BASE}/users/${id}/deletion`);
}

/**
 * 发起删除（缓冲期，到期才清数据）
 *
 * `confirm` 需要前端让操作者手打 GET 详情里返回的 `confirm.value`（邮箱 / 手机号 /
 * 用户 ID，由后端挑一个最好打的），服务端会按同一套规则比对，防手滑。
 */
export function requestUserDeletion(
  id: number,
  body: { stepUp: StepUpPayload; confirm: string; reason?: string }
): Promise<{ id: number; scheduledAt: string; graceDays: number }> {
  return post(`${BASE}/users/${id}/deletion`, body);
}

/** 撤销注销申请 */
export function cancelUserDeletion(id: number, requestId: number): Promise<{ id: number; status: number }> {
  return post(`${BASE}/users/${id}/deletion/${requestId}/cancel`);
}

/** 该用户在各应用的账号状态 */
export function userApps(id: number): Promise<{ rows: UserAppRow[]; total: number }> {
  return get(`${BASE}/users/${id}/apps`);
}

/** 注销该用户在某应用的账号（不动主账号） */
export function deactivateUserApp(
  id: number,
  appId: string,
  body: { stepUp: StepUpPayload; reason?: string }
): Promise<{ id: number; appId: string; scheduledAt: string; graceDays: number }> {
  return post(`${BASE}/users/${id}/apps/${encodeURIComponent(appId)}/deactivation`, body);
}

/** 当前有效的临时密码（不含明文） */
export function userTempPasswords(id: number): Promise<{ rows: TempPasswordRow[]; total: number }> {
  return get(`${BASE}/users/${id}/temp-password`);
}

/** 签发临时密码（明文只返回一次） */
export function issueUserTempPassword(
  id: number,
  body: { stepUp: StepUpPayload; ttlMinutes?: number; maxUses?: number; reason?: string }
): Promise<{ id: number; password: string; expiresAt: string; maxUses: number }> {
  return post(`${BASE}/users/${id}/temp-password`, body);
}

/** 导出用户 CSV */
export function exportUsers(query: UserQuery): Promise<void> {
  return download(`${BASE}/users/export`, 'users.csv', query as Record<string, unknown>);
}

/** 导入行（CSV 已在浏览器解析成结构化数据；部门/角色写名称，后端负责映射成 id） */
export interface UserImportRow {
  username: string;
  email?: string;
  password: string;
  dept?: string;
  roles?: string[];
}

/** 批量导入结果（逐行成败，单行失败不影响其他行） */
export interface UserImportResult {
  created: number;
  failed: Array<{ line: number; username: string; reason: string }>;
}

/**
 * 批量导入用户（第一步）：签发二次验证凭据
 *
 * 🔴 必须把**同一批 rows** 传上来：服务端会算一份内容指纹存进挑战记录，
 *    执行时再用同一份指纹比对。前端换过任意一行都要重新领凭据。
 *
 * @param rows 解析后的行（最多 500）
 * @param method 验证方式（缺省按账号可用因素推荐）
 * @returns 挑战信息 + 本批行数
 */
export function createUserImportChallenge(
  rows: UserImportRow[],
  method?: 'email' | 'password'
): Promise<StepUpChallenge & { matched: number }> {
  return post(`${BASE}/users/import/challenge`, { rows, method });
}

/**
 * 批量导入用户（第二步：带凭据执行）
 *
 * @param rows 解析后的行（最多 500）
 * @param stepUp 一次性验证凭据
 * @returns 成功条数与失败明细
 */
export function importUsers(rows: UserImportRow[], stepUp: StepUpPayload): Promise<UserImportResult> {
  return post(`${BASE}/users/import`, { rows, stepUp });
}

/* ── 角色 ─────────────────────────────────────────────────── */

/** 角色分页 */
export function listRoles(query: Record<string, unknown>): Promise<PageResult<RoleRow>> {
  return get(`${BASE}/roles`, query);
}

/** 新建角色 */
export function createRole(body: Record<string, unknown>): Promise<{ id: number }> {
  return post(`${BASE}/roles`, body);
}

/** 编辑角色 */
export function updateRole(id: number, body: Record<string, unknown>): Promise<null> {
  return put(`${BASE}/roles/${id}`, body);
}

/** 删除角色 */
export function removeRole(id: number): Promise<null> {
  return del(`${BASE}/roles/${id}`);
}

/** 角色已授权菜单 */
export function roleMenus(id: number): Promise<{ menuIds: number[] }> {
  return get(`${BASE}/roles/${id}/menus`);
}

/** 保存角色菜单授权 */
export function saveRoleMenus(id: number, menuIds: number[]): Promise<{ count: number }> {
  return put(`${BASE}/roles/${id}/menus`, { menuIds });
}

/** 权限码目录（角色表单勾选） */
export function permissionCatalog(): Promise<
  Array<{ domain: string; domainName: string; code: string; label: string }>
> {
  return get(`${BASE}/permissions/catalog`);
}

/* ── 设备会话（注意前缀不同） ─────────────────────────────── */

/**
 * 某用户的所有设备会话
 *
 * 🔴 路径**不走** `BASE`：会话管理挂在 user 域（`/api/admin/user/v1/sessions/*`），
 *    与后台的 `/api/admin/v1` 是两个前缀。拼错会 404，而 404 在这里
 *    很容易被当成"这个人没有设备"。
 *
 * @param query userId 为数字主键（后端明确拒绝 uid/UUID）
 * @returns 设备会话列表
 */
export function listUserSessions(query: { userId: number; appId?: string }): Promise<UserSessionRow[]> {
  return get('/api/admin/user/v1/sessions/list', query);
}

/**
 * 按设备码踢下线（只影响这一台设备）
 *
 * `kicked = 0` 是正常结果：该设备当前没有活跃会话（可能已过期或已被踢）。
 *
 * @param body 目标与设备码
 * @returns 实际踢出的会话数
 */
export function kickUserSession(body: {
  userId: number;
  appId: string;
  deviceId: string;
}): Promise<{ kicked: number; revoked: number; clearedRefresh: number }> {
  return post('/api/admin/user/v1/sessions/kick-by-device', body);
}

/* ── 菜单 ─────────────────────────────────────────────────── */

/** 菜单树 */
export function menuTree(appId?: string): Promise<MenuNode[]> {
  return get(`${BASE}/menus/tree`, appId ? { appId } : undefined);
}

/**
 * 可配置的应用（注册过权限码的那些）
 *
 * `writable` = 当前账号能否配置该应用的菜单。前端据此置灰/过滤，
 * 真正的闸在写接口（`assertAppWritable`）。
 */
export function menuApps(): Promise<Array<{ id: string; name: string; writable: boolean }>> {
  return get(`${BASE}/menus/apps`);
}

/**
 * 本应用可用的权限码
 *
 * 🔴 只有本应用的码（`admin:` 开头）。**不要**改用 `/permissions/catalog` ——
 *    那是 8 个应用合并后的全量目录，拿它做菜单候选等于把"能用别的应用的码"
 *    摆到界面上；后端也会拒写非本应用的码。
 */
export function menuPermissionOptions(
  appId?: string
): Promise<{ appId?: string; appName?: string; options: Array<{ code: string; label: string; type: string }> }> {
  return get(`${BASE}/menus/permission-options`, appId ? { appId } : undefined);
}

/** 新建菜单 */
export function createMenu(body: Record<string, unknown>): Promise<{ id: number }> {
  return post(`${BASE}/menus`, body);
}

/** 编辑菜单 */
export function updateMenu(id: number, body: Record<string, unknown>): Promise<null> {
  return put(`${BASE}/menus/${id}`, body);
}

/** 删除菜单 */
export function removeMenu(id: number): Promise<null> {
  return del(`${BASE}/menus/${id}`);
}

/* ── 部门 ─────────────────────────────────────────────────── */

/** 部门树（含成员数与上级链） */
export function deptTree(): Promise<DeptNode[]> {
  return get(`${BASE}/depts/tree`);
}

/**
 * 部门变更历史（读审计：谁在什么时候改了什么）
 */
export function deptHistory(id: number, limit = 50): Promise<{ rows: DeptHistoryRow[]; total: number }> {
  return get(`${BASE}/depts/${id}/history`, { limit });
}

/** 新建部门 */
export function createDept(body: Record<string, unknown>): Promise<{ id: number }> {
  return post(`${BASE}/depts`, body);
}

/** 编辑部门 */
export function updateDept(id: number, body: Record<string, unknown>): Promise<null> {
  return put(`${BASE}/depts/${id}`, body);
}

/** 删除部门 */
export function removeDept(id: number): Promise<null> {
  return del(`${BASE}/depts/${id}`);
}

/* ── 岗位 ─────────────────────────────────────────────────── */

/** 岗位分页 */
export function listPosts<T = Record<string, unknown>>(query: Record<string, unknown>): Promise<PageResult<T>> {
  return get(`${BASE}/posts`, query);
}

/** 新建岗位 */
export function createPost(body: Record<string, unknown>): Promise<{ id: number }> {
  return post(`${BASE}/posts`, body);
}

/** 编辑岗位 */
export function updatePost(id: number, body: Record<string, unknown>): Promise<null> {
  return put(`${BASE}/posts/${id}`, body);
}

/** 岗位在岗成员 */
export function postUsers(id: number): Promise<PostMember[]> {
  return get(`${BASE}/posts/${id}/users`);
}

/** 删除岗位 */
export function removePost(id: number): Promise<null> {
  return del(`${BASE}/posts/${id}`);
}

/** 权限关系整图（溯源 / 星图共用） */
export function permissionGraph(): Promise<PermissionGraph> {
  return get(`${BASE}/permissions/graph`);
}

/* ── 应用管理 ──────────────────────────────────────────────── */

/**
 * 一个应用的清单行
 *
 * 应用是**代码声明**的（`src/app/<app>/config.js`），接口只读：没有增删改。
 * `counts` 是各应用授权数据的规模，用来回答"这个应用配齐了没有"。
 */
export interface AppOverview {
  /** 应用标识（会话里的 appId） */
  appId: string;
  /** 显示名 */
  name: string;
  /** 一句话说明 */
  description: string;
  /** 权限命名空间：角色/菜单/权限码都挂在它下面（console → admin） */
  permissionAppId: string;
  /**
   * 平台内置（守卫 / 通知 / 用户中心 / 授权中心）
   *
   * 它们的 `app_id` 是权限命名空间、接口是基础设施入口，不是"可以授权给业务用户的应用"。
   * 列表按它分组，内置项的准入与默认角色不参与展示。
   */
  builtin: boolean;
  /** 授权即送的默认角色 */
  defaultRole: string;
  /** 登录准入策略（null = 不限制） */
  access: {
    anyPermission: string[];
    anyRole: string[];
    /** 自助区准入：true = 登录即可进（只看得见个人设置） */
    selfService: boolean;
    denyMessage: string;
  } | null;
  /** 应用声明的 Host（多域名部署用） */
  hosts: string[];
  /** 授权数据规模 */
  counts: { roles: number; menus: number; permissionCodes: number; oauthClients: number };
  /** 接口开关规模（`disabled` = 已关闭的节点数，含系统与模块级） */
  apis: { total: number; disabled: number };
  /**
   * 应用级运行状态（记录态，≠ 运行时态）
   *
   * 🔴 冷重启门控：后台改状态只改"记录"，真正生效要等重启。前端据此渲染四态标签，
   *    并配合 `pendingRestart` 呈现"待重启生效"中间态。后端尚未返回时按 enabled 兼容。
   */
  status?: AppStatus;
  /** 有变更已落库但尚未重启生效（记录态 ≠ 运行时态） */
  pendingRestart?: boolean;
  /** 安装时间（ISO 串；未安装为 null） */
  installedAt?: string | null;
  /** 最近一次应用级变更（审计摘要） */
  lastOperation?: AppOperation | null;
  /**
   * 业务版本（正整数或 semver）
   *
   * 来自生命周期状态层 `state.appVersion`，缺省回落磁盘 manifest 声明；
   * 仅用于展示，真正的升级判定在服务端做，前端不据此放行按钮。
   */
  appVersion?: string | number;
  /**
   * 生命周期状态机的 CAS 版本（≠ 业务版本）
   *
   * 并发控制用；详情里的"版本号"只读 `appVersion`，不要用这个字段展示。
   */
  version?: number | string;
  /**
   * 控制台入口（后端未升级时可能缺失，按 null 处理）
   *
   * 前端只读 `reachable` 决定入口显不显示；换签能否成功由服务端再判一次。
   */
  console?: AppConsoleInfo | null;
  /**
   * 应用前端入口（`web.enabled === true` 的那个主挂载点，**不是**控制台）
   *
   * 与 `console` 是两个独立开关：藏宝阁这类"只有用户端页面、没有后台控制台"的应用
   * 只能从这里拿到入口。`url` 是**站内绝对路径**（`/vault/`），不含 host ——
   * 前端用 `location.origin` 拼绝对地址，这样同一份数据在「IP 访问」和「域名访问」
   * 下都自动正确：后台不需要知道域名，换域名也不用改任何配置。
   */
  web?: AppWebEntry | null;
  /** 当前账号对各动作的执行权（后端已判好，前端据此置灰而非隐藏） */
  actions?: AppActions;
}

/**
 * 应用前端主挂载点
 *
 * 为什么只有这些字段：前端要做的判断只有「能不能点」+「拼成哪个地址」，
 * 其余（是否部署了产物、是否被卸载）都已经在 `available` / `reason` 里算完。
 */
export interface AppWebEntry {
  /** 可打开（已启用 + 挂载点存在） */
  available: boolean;
  /** 挂载前缀（站内绝对路径，无尾斜杠）；不可用时为空串 */
  prefix: string;
  /** 入口 URL（带尾斜杠）；不可用时为空串 */
  url: string;
  /** `webapps/` 下的产物目录名（排障用：对不上就是挂错了目录） */
  dir: string;
  /** 是否 SPA（决定直链子路由会不会被回退到 index.html） */
  spa: boolean;
  /** 不可用的原因码（`no-web` / `uninstalled` / `disabled`）；可用时为 null */
  reason: string | null;
}

/** 应用状态（记录态） */
export type AppStatus = 'enabled' | 'disabled' | 'uninstalled';

/** 应用级变更记录摘要 */
export interface AppOperation {
  type: string;
  at: string;
  by: string;
  result: 'ok' | 'fail' | string;
  message?: string;
}

/** 各动作的执行权（后端算好，前端仅置灰；服务端另有守卫） */
export interface AppActions {
  enable: boolean;
  disable: boolean;
  install: boolean;
  uninstall: boolean;
  edit: boolean;
}

/**
 * 控制台二级导航节点
 *
 * 由**服务端**按当前账号的权限过滤后下发，前端只负责画 —— 前端不做任何权限判断，
 * 也不该拿到"看不见的节点"（节点名本身会泄露应用结构，例如「白名单」「规则管理」）。
 */
export interface AppConsoleSection {
  id: string;
  label: string;
  /**
   * 控制台内的站内绝对路径（`/rules`），**不含挂载前缀**。
   * 空串 = 纯分组标题（不可点，只用来给 `children` 归类）。
   */
  path: string;
  /** 子节点（服务端最多下发两层，更深的层级已被截断） */
  children: AppConsoleSection[];
}

/**
 * 应用卡片上的操作（`web.console.actions` 声明，服务端过滤后下发）
 *
 * 🔴 只有两种去处：`to`（控制台内深链，仍是不含前缀的相对路径）与 `url`（外链）。
 *    平台**不支持**「直接执行」类动作 —— 卡片上直接调写接口会绕过应用页面里的
 *    二次确认、字段校验与审批链。
 */
export interface AppConsoleAction {
  id: string;
  label: string;
  /** 白名单图标名（`shield` / `list` / `scroll` …），空串表示用默认图标 */
  icon: string;
  /** 控制台内深链（`/rules`），不含挂载前缀；与 `url` 二选一 */
  to: string;
  /** 外链（`https://…`）；与 `to` 二选一 */
  url: string;
  /** `card` = 卡片操作区（最多 2 个，超出由服务端降级为 `overflow`）；`overflow` = 收进「···」 */
  placement: 'card' | 'overflow';
}

/** 应用控制台入口（服务端算好，前端只负责显示） */
export interface AppConsoleInfo {
  /** 应用真的带了控制台产物且未卸载 */
  available: boolean;
  /** 应用声明了 `web.console.enabled`（即便产物没解出来也为 true，用于区分「没声明」与「声明了没部署」） */
  declared?: boolean;
  /** embed=同源 iframe 嵌入；redirect=换签后整页跳转；none=无入口 */
  mode: 'embed' | 'redirect' | 'none';
  /** 自定义入口文案，空则用「进入控制台」 */
  label: string;
  /** 控制台挂载前缀（站内绝对路径，无尾斜杠）；以服务端挂载表为准，不可用时为空串 */
  prefix: string;
  /** 控制台入口 URL（带尾斜杠）；available=false 时为空串 */
  url: string;
  /** 控制台内部分区（树；已按权限过滤；仅用于导航与深链，不参与鉴权） */
  sections: AppConsoleSection[];
  /** 应用卡片上的操作（已按权限过滤；`reachable=false` 时为空数组） */
  actions: AppConsoleAction[];
  /**
   * 🔴 唯一的放行判据 = available && 挂载存在 && 当前账号通过了应用的准入策略
   * （服务端已判好，与换签闸门 `checkAppAccess` 同一份 `access`）
   *
   * 前端不得用 `available` 自己判断能否进入：前端只能决定按钮灰不灰，
   * 不能决定能不能发券（换签端点在服务端会再判一次）。
   */
  reachable: boolean;
  /**
   * 不可用的原因（`reachable=false` 且无权限时为空串——那是没权限，不是部署问题）
   *
   * - `''` 可用
   * - `'not-declared'` 应用没声明 `web.console.enabled`
   * - `'missing-entry'` 声明了但 `webapps/<dir>/index.html` 不存在（包没带产物 / 解包失败）
   * - `'no-mount'` 入口文件在，但挂载表里没有（前缀为空 / 与主挂载点同前缀 / 被别的应用抢占）
   */
  reason?: '' | 'not-declared' | 'missing-entry' | 'no-mount';
}

/** `GET /apps/:appId/console` 的返回：应用身份 + 入口信息 */
export interface AppConsoleResult {
  appId: string;
  name: string;
  /** 后端未升级 / 应用没声明 `web.console` 时为 null */
  console: AppConsoleInfo | null;
}

/** `POST /apps/:appId/console/session` 的返回（此时 cookie 已落地） */
export interface AppConsoleSessionResult {
  appId: string;
  mode: AppConsoleInfo['mode'];
  /** 控制台入口 URL（带尾斜杠） */
  url: string;
}

/** 可安装候选项 */
export interface AppCandidate {
  appId: string;
  name: string;
  description: string;
  builtin?: boolean;
}

/** 应用详情（清单 + 模块构成证据） */
export interface AppDetail extends AppOverview {
  /** 四类源码挂载点（任何状态都返回，禁用态照样要看到路径证据） */
  modules?: {
    app?: string;
    api?: string;
    models?: string;
    migrations?: string;
  };
}

/** 改状态的返回：带 effect 与 pendingRestart，前端据此播报并刷新清单 */
export interface AppStatusResult {
  app: AppOverview;
  effect: 'immediate' | 'restart-required' | string;
  pendingRestart: boolean;
}

/** 安装 / 卸载的返回：卸载带 dataPolicy:'retained'，前端据此写死后果文案 */
export interface AppInstallResult {
  app: AppOverview;
  effect: 'immediate' | 'restart-required' | string;
  pendingRestart: boolean;
  dataPolicy?: 'retained';
}

/** 应用清单返回（清单 + 冷重启提示口径，后端已算好权威计数） */
export interface AppListResult {
  apps: AppOverview[];
  total: number;
  /** 记录态已改、待冷重启生效的应用数 */
  pendingRestartCount?: number;
  /** 是否已下发过重启请求标记 */
  restartRequested?: boolean;
}

/** 应用清单（只读） */
export function listApps(): Promise<AppListResult> {
  return get(`${BASE}/apps`);
}

/** 可安装项（后端扫 `src/app/*` 与已注册项的差集） */
export function listAppCandidates(): Promise<{ apps: AppCandidate[]; total: number }> {
  return get(`${BASE}/apps/candidates`);
}

/** 应用详情：身份带 + 模块构成 + 授权数据 + 最近变更 */
export function getApp(appId: string): Promise<AppDetail> {
  return get(`${BASE}/apps/${encodeURIComponent(appId)}`);
}

/**
 * 取应用控制台入口信息（服务端已判好 reachable）
 *
 * 只回答"有没有入口、长什么样"；**能不能进**要调下面的换签端点。
 */
export function fetchAppConsole(appId: string): Promise<AppConsoleResult> {
  return get(`${BASE}/apps/${encodeURIComponent(appId)}/console`);
}

/**
 * 进入应用控制台前换签：服务端下发 `sid_<appId>` cookie
 *
 * 🔴 必须先调它再渲染 iframe —— 同源 iframe 里的应用请求走 `/api/<system>/...`，
 *    后端按路径前缀判归属、只认 `sid_<appId>`；没有这张 cookie 就是 401。
 *    顺序反过来（先渲染 iframe）用户会看到控制台一进去就 401，且刷新也不会自愈。
 *
 * 失败形态：403（换签被拒）/ 409（并发会话超限）/ 404（应用不存在）。
 */
export function grantAppConsoleSession(appId: string): Promise<AppConsoleSessionResult> {
  return post(`${BASE}/apps/${encodeURIComponent(appId)}/console/session`, {});
}

/** 启用 / 禁用（记录态；实际生效等重启） */
export function setAppStatus(
  appId: string,
  body: { status: 'enabled' | 'disabled'; reason?: string; expectedVersion?: string }
): Promise<AppStatusResult> {
  return put(`${BASE}/apps/${encodeURIComponent(appId)}/status`, body);
}

/** 安装（把候选项加入运行时注册表，重启后真正加载） */
export function installApp(
  appId: string,
  body: { reason?: string; expectedVersion?: string } = {}
): Promise<AppInstallResult> {
  return post(`${BASE}/apps/${encodeURIComponent(appId)}/install`, body);
}

/** 卸载（不删源码、不回滚 migrations；confirmAppId 必须手打一致） */
export function uninstallApp(
  appId: string,
  body: { confirmAppId: string; reason?: string; expectedVersion?: string }
): Promise<AppInstallResult> {
  return post(`${BASE}/apps/${encodeURIComponent(appId)}/uninstall`, body);
}

/** 编辑应用（v1 只开放 name / description） */
export function patchApp(
  appId: string,
  body: { patch: { name?: string; description?: string }; expectedVersion?: string }
): Promise<{ app: AppOverview; effect: string; pendingRestart: boolean }> {
  return patch(`${BASE}/apps/${encodeURIComponent(appId)}`, body);
}

/**
 * 触发重启请求（可选端点）
 *
 * 🔴 后端未必暴露 `POST /apps/restart`：调用方只有拿到成功才显示"请求重启"入口，
 *    404 时退化为"请联系运维重启"。绝不渲染点了没反应的按钮。
 * 🔴 即便端点存在，它也只**落请求标记**，真正重启由运维 / supervisor 完成；
 *    文案必须说"已提交请求"而不是"已重启"。
 */
export interface AppRestartResult {
  ok: boolean;
  at?: string;
  /** 后端写入的重启标记（运维据此识别） */
  marker?: string;
  pendingRestartCount?: number;
}

export function restartApps(): Promise<AppRestartResult> {
  return post(`${BASE}/apps/restart`);
}

/* ── 应用接口开关 ───────────────────────────────────────────── */

/** 接口树节点（系统 / 模块 / 接口同构） */
export interface AppApiNode {
  key: string;
  id?: string;
  name?: string;
  description?: string;
  prefix?: string;
  enabled: boolean;
  requireLogin?: boolean;
  requirePermission?: string | null;
  allowIps?: string[];
  allowRoles?: string[];
  /** 保护性接口：不允许关闭（登录/授权、应用管理与会话自身） */
  critical?: boolean;
  /** 代码级只读：HTTP 方法与挂载路径（用于列表展示 `GET /apps`） */
  method?: string;
  url?: string;
  /**
   * 被哪个祖先"挂空"：`system` = 系统总开关已关，`group` = 模块开关已关
   *
   * 有值时**不允许再改这一层** —— 改完也不生效，请求在更外层就被拦了。
   */
  blockedBy?: 'system' | 'group' | null;
}

/** 模块节点 */
export interface AppApiGroup extends AppApiNode {
  apis: AppApiNode[];
}

/** 系统节点 */
export interface AppApiSystem extends AppApiNode {
  groups: AppApiGroup[];
}

/** 某应用的接口树 */
export function listAppApis(appId: string): Promise<{ appId: string; systems: AppApiSystem[]; total: number }> {
  return get(`${BASE}/apps/${appId}/apis`);
}

/** 切换接口开关的入参 */
export interface AppApiToggleBody {
  systemKey: string;
  groupKey?: string;
  apiKey?: string;
  stepupToken?: string;
}

/** 切换接口开关（系统 / 模块 / 接口） */
export function toggleAppApi(appId: string, body: AppApiToggleBody): Promise<{ enabled: boolean }> {
  return post(`${BASE}/apps/${appId}/apis/toggle`, body);
}

/** 申请接口开关的二次认证（返回 challengeId 与打码后的目标） */
export function appApiStepUpChallenge(
  appId: string,
  body: {
    systemKey: string;
    groupKey?: string;
    apiKey?: string;
    action: 'toggle' | 'patch';
    patch?: Record<string, unknown>;
    /** 变更原因（后端要求 4-200 字，写进审计并绑进票据） */
    reason?: string;
    method?: 'email' | 'password';
  }
): Promise<{
  challengeId: string;
  method: string;
  maskedTarget: string;
  expiresIn: number;
  patch?: Record<string, unknown>;
}> {
  return post(`${BASE}/apps/${appId}/apis/stepup/challenge`, body);
}

/** 核验二次认证，换回票据 */
export function appApiStepUpVerify(
  appId: string,
  body: { challengeId: string; code?: string; password?: string }
): Promise<{ ticket: string; expiresIn: number; method: string }> {
  return post(`${BASE}/apps/${appId}/apis/stepup/verify`, body);
}

/** 接口开关的二次验证策略 */
export interface AppSwitchPolicy {
  requireStepUp: boolean;
  /** 当前账号能否修改（只有超管） */
  canEdit: boolean;
}

/** 读策略 */
export function getAppSwitchPolicy(): Promise<AppSwitchPolicy> {
  return get(`${BASE}/apps/switch-policy`);
}

/** 改策略（仅超管；后端会再判一次） */
export function setAppSwitchPolicy(requireStepUp: boolean): Promise<{ requireStepUp: boolean }> {
  return put(`${BASE}/apps/switch-policy`, { requireStepUp });
}

/** 编辑某个接口节点的可写字段 */
export interface AppApiPatch {
  description?: string;
  requireLogin?: boolean;
  allowIps?: string[];
  allowRoles?: string[];
}

export function updateAppApi(
  appId: string,
  body: {
    systemKey: string;
    groupKey?: string;
    apiKey?: string;
    patch: AppApiPatch;
    stepupToken?: string;
  }
): Promise<{ node: AppApiNode | null }> {
  return patch(`${BASE}/apps/${appId}/apis`, body);
}

/* ── 应用包导入（签名包 → 校验 → 确认落盘） ───────────────────── */

/**
 * 后端机器可读失败原因
 *
 * 🔴 这些值只在 `useImportApp.ts` 里被翻译成用户文案，界面任何位置都不直出。
 *    联合类型里留了开放分支：后端以后加枚举不会让前端类型崩掉，只会退到兜底文案。
 */
export type AppImportReason =
  | 'SIGNATURE_INVALID'
  | 'VERSION_NOT_NEWER'
  | 'DEPENDENCY_MISSING'
  | 'INVALID_BUNDLE'
  | 'BUNDLE_TOO_LARGE'
  | 'APP_ID_CONFLICT'
  | 'IMPORT_FAILED'
  | 'VERSION_CONFLICT'
  | 'FORBIDDEN'
  | 'STEPUP_REQUIRED'
  | (string & {});

/**
 * 失败子码：同一个 reason 可能来自不同阶段，文案必须分流
 *
 * - DETAIL_BUILTIN          → APP_ID_CONFLICT，内置应用不可导入（报告态）
 * - DETAIL_CONFIRM_MISMATCH → APP_ID_CONFLICT，手打 appId 不符（确认态就地提示）
 * - DETAIL_ALREADY_INSTALLED→ VERSION_NOT_NEWER，已安装且版本不更新（报告态）
 */
export type AppImportDetail =
  | 'DETAIL_BUILTIN'
  | 'DETAIL_CONFIRM_MISMATCH'
  | 'DETAIL_ALREADY_INSTALLED'
  | (string & {});

/** 包内清单（字段可有缺省：结构非法的包本来就可能缺字段） */
export interface AppImportManifest {
  appId: string;
  name?: string;
  /** 后端 version 是整数；展示层统一按 vN 口径处理 */
  version?: string | number;
  description?: string;
  builtin?: boolean;
  dependsOn?: string[];
}

export interface AppImportSignature {
  valid: boolean;
  keyId?: string;
}

/** 四类源码目录清单（值是路径明细，前端默认折叠） */
export interface AppImportFileGroups {
  app?: string[];
  api?: string[];
  models?: string[];
  migrations?: string[];
}

export interface AppImportMigration {
  id?: string;
  kind?: string;
  table?: string;
  column?: string;
  description?: string;
  /** 后端显式标记的破坏性迁移；前端还会按 kind 名再做一次识别 */
  destructive?: boolean;
}

/** 升级差分（新增应用时无 upgrade，只有 manifest） */
export interface AppImportUpgrade {
  current: string;
  target: string;
  added?: string[];
  changed?: string[];
  removed?: string[];
}

export interface AppImportDependencies {
  missing?: string[];
}

export interface AppImportValidateReport {
  ok: boolean;
  reason?: AppImportReason;
  manifest?: AppImportManifest;
  signature?: AppImportSignature;
  files?: AppImportFileGroups;
  migrations?: AppImportMigration[];
  /** 升级决策（后端 `decision`）：install = 新应用，upgrade = 版本升级 */
  decision?: {
    kind: 'install' | 'upgrade' | string;
    currentVersion?: string | number;
    targetVersion?: string | number;
    state?: string;
    missingDependencies?: string[];
  };
  upgrade?: AppImportUpgrade;
  dependencies?: AppImportDependencies;
  /** 后端复核后的包摘要：stepup 挑战必须绑定这个值，不能用前端自己算的 */
  sha256?: string;
  errors?: string[];
  warnings?: string[];
  /** 后端附带的补充说明，仅作兜底，不用来拼用户可读原因 */
  message?: string;
}

export interface AppImportApplyResult {
  app: AppOverview;
  migrated?: string[];
  pendingRestart: boolean;
  /** 生命周期状态（后端 state.appVersion 与 app.appVersion 同值） */
  state?: Record<string, unknown>;
  report?: AppImportValidateReport;
  /** 执行阶段结果：verify / write / migrate / finish，仅内部用于定位失败步 */
  steps?: Record<string, { status?: string; error?: string }>;
  rollback?: AppImportRollback;
}

/**
 * 验签密钥就绪状态（超管点「导入应用」时的前置检查）
 *
 * 🔴 前端**不做二次推断**：`ready` 与 `reason` 都由服务端算好下发。
 *    判据在 `src/framework/security/app-import/key-store.js` 的 `getKeyStatus()`，
 *    前端只负责把三种 reason 翻译成人话。
 */
export interface AppImportKeyStatus {
  ready: boolean;
  /** no-key = 一把都没有；no-active = 有密钥但没有当前生效的那把 */
  reason: 'no-key' | 'no-active' | null;
  activeKeyId: string | null;
  fingerprint: string | null;
  createdAt: string | null;
  /** 当前生效密钥已使用天数（后端算好；无可解析 createdAt 时为 null） */
  ageDays: number | null;
  /** 操作者是否点过「我已保存私钥」；只影响提示，不影响 ready */
  privateKeyConfirmed: boolean;
  total: number;
  warnings: Array<'private-key-unconfirmed' | 'key-age-warn' | 'key-age-stale'>;
}

/** 一把验签密钥（管理页列表行） */
export interface AppImportKeyItem {
  keyId: string;
  algorithm: string;
  publicKeyPem: string;
  fingerprint: string;
  /** active 生效 / retired 已轮换（旧包仍可验）/ revoked 已撤销（旧包验不过） */
  status: 'active' | 'retired' | 'revoked';
  createdAt: string | null;
  createdBy: { userId?: number | null; username?: string; email?: string } | null;
  deliveredAt: string | null;
  confirmedAt: string | null;
  retiredAt: string | null;
  revokedAt: string | null;
  note: string;
  /** 这把密钥已使用天数（后端算好） */
  ageDays: number | null;
  /** 天龄档位：后端按 180 / 365 天判定，前端只做样式映射 */
  ageLevel: 'ok' | 'warn' | 'stale' | null;
}

/** 密钥管理页数据 */
export interface AppImportKeyList {
  activeKeyId: string | null;
  keys: AppImportKeyItem[];
  status: AppImportKeyStatus;
}

/** 需要二次验证的密钥动作 */
export type AppImportKeyAction = 'generate' | 'retire' | 'revoke';

/**
 * 生成密钥的响应
 *
 * 🔴 `privateKeyPem` 是**全系统唯一一次**出现私钥的地方：服务端不落盘、不再提供
 *    任何查询接口。前端拿到后必须立刻让用户存下来，关闭弹窗即永久丢失。
 */
export interface AppImportKeyIssued {
  key: {
    keyId: string;
    algorithm: string;
    publicKeyPem: string;
    fingerprint: string;
    status: string;
    createdAt: string;
  };
  privateKeyPem: string;
  /** 本次轮换掉的旧密钥（首次生成时为 null） */
  retiredKeyId: string | null;
  notified: { mailed: number; total: number };
}

/**
 * 回滚描述
 *
 * 🔴 后端两种写法都出现过：早期是字符串 `'full'|'partial'`，最终实现是对象
 *    `{ mode:'none'|'full'|'partial', errors, migrationsRolledBack }`。归一放在
 *    `useImportApp.rollbackOf()`，展示层只认归一后的三态。
 */
export type AppImportRollback =
  | 'none'
  | 'full'
  | 'partial'
  | { mode?: 'none' | 'full' | 'partial' | string; errors?: string[]; migrationsRolledBack?: number };

/** 失败信封里可能带的机器可读细节（供错误归一使用，不直接渲染） */
export interface AppImportFailureData {
  reason?: AppImportReason;
  /** 子码：与 reason 一起决定文案分流，见 AppImportDetail */
  detail?: AppImportDetail;
  rollback?: AppImportRollback;
  manifest?: AppImportManifest;
  upgrade?: AppImportUpgrade;
  dependencies?: AppImportDependencies;
  currentVersion?: string | number;
  targetVersion?: string | number;
  missingDependencies?: string[];
  report?: AppImportValidateReport;
  steps?: Record<string, { status?: string; error?: string }>;
}

/**
 * 带结构化失败细节的导入错误
 *
 * 🔴 全局 `http` 拦截器把非 200 信封压成 `ApiError` 时只保留 message/code/status，
 *    `data.reason` / `data.rollback` 会丢。「回滚是完整还是部分」直接决定结果态给哪套按钮，
 *    所以导入接口走下面的 `postImportForm`，用 per-request validateStatus 保留原始信封。
 */
export class AppImportError extends ApiError {
  readonly data: AppImportFailureData | null;

  constructor(message: string, code: number, status: number, data: AppImportFailureData | null) {
    super(message, code, status);
    this.name = 'AppImportError';
    this.data = data;
  }
}

interface ImportEnvelope<T> {
  code: number;
  message: string;
  data: T;
  __risk__?: unknown;
}

const IMPORT_FALLBACK_MESSAGE = '导入未完成，请稍后重试或联系运维';

/** multipart 原始信封请求：业务失败不抛给全局拦截器，留 reason / rollback 给调用方 */
async function postImportForm<T>(url: string, form: FormData): Promise<T> {
  const res = await http.post<ImportEnvelope<T>>(url, form, {
    /*
     * 401 仍交给全局拦截器（统一跳登录）；400/403/409/500 等业务失败在这里自己解包。
     * 这样既保住结构化 reason，又不破坏会话失效的收口路径。
     */
    validateStatus: status => status === 200 || (status >= 400 && status !== 401)
  });
  const envelope = res.data;
  if (envelope && typeof envelope === 'object' && envelope.code === 200) return envelope.data;
  const data =
    envelope && typeof envelope === 'object' && envelope.data && typeof envelope.data === 'object'
      ? (envelope.data as AppImportFailureData)
      : null;
  throw new AppImportError(
    envelope && typeof envelope.message === 'string' && envelope.message
      ? envelope.message
      : IMPORT_FALLBACK_MESSAGE,
    envelope && typeof envelope.code === 'number' ? envelope.code : res.status,
    res.status,
    data
  );
}

/** 第一步：上传 zip 做离线校验（不改任何状态） */
export function validateAppImport(file: File, expectedSha256?: string): Promise<AppImportValidateReport> {
  const form = new FormData();
  form.append('file', file, file.name);
  if (expectedSha256) form.append('expectedSha256', expectedSha256);
  return postImportForm<AppImportValidateReport>(`${BASE}/apps/import/validate`, form);
}

/**
 * 第二步：真正落盘 + 迁移
 *
 * 🔴 `confirmAppId` 必须等于报告里的 appId；前端的手打比对只是防手滑，
 *    服务端会再验一次 —— 安全边界不在前端。
 */
export function applyAppImport(
  file: File,
  body: {
    confirmAppId: string;
    reason: string;
    /** 透传 validate 返回的 sha256（不是浏览器自算的整包哈希） */
    expectedSha256?: string;
    /** 由 `/apps/import/stepup/verify` 换回的一次性票据 */
    stepupToken: string;
  }
): Promise<AppImportApplyResult> {
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('confirmAppId', body.confirmAppId);
  form.append('reason', body.reason);
  if (body.expectedSha256) form.append('expectedSha256', body.expectedSha256);
  // 后端优先读 x-stepup-token，表单字段是 multipart 场景下的兼容路径
  form.append('stepupToken', body.stepupToken);
  return postImportForm<AppImportApplyResult>(`${BASE}/apps/import/apply`, form);
}

/**
 * 导入二次验证：领挑战（发码 / 密码）
 *
 * 🔴 sha256 必须原样透传 validate 报告里后端复核过的值（签名摘要排除 sig.json 自身），
 *    票据会绑定这个摘要，浏览器自算的整包哈希必然对不上。
 */
export function requestImportStepup(body: {
  sha256: string;
  appId: string;
  /** 后端 schema 要求 string（manifest.version 可能是整数，调用方负责 String 化） */
  version?: string;
  reason: string;
  method: 'email' | 'password';
}): Promise<StepUpChallenge> {
  return post(`${BASE}/apps/import/stepup/challenge`, { ...body, action: 'import' });
}

/** 导入二次验证：核验验证码 / 密码，换一次性 ticket */
export function verifyImportStepup(body: StepUpPayload): Promise<{ ticket: string; expiresIn: number; method: string }> {
  return post(`${BASE}/apps/import/stepup/verify`, body);
}

/* ── 验签密钥生命周期 ─────────────────────────────────────
 *
 * 模型：平台生成密钥对，公钥自动生效，私钥只在生成响应里出现一次。
 * 所以这里**没有**「读取当前公钥给导入者看」的接口 —— 导入者只需要知道
 * 「就绪 / 未就绪」，公钥全文只出现在密钥管理页（供核对与外部系统对接）。
 */

/** 导入前置检查：密钥是否已就绪（ready=false 时前端应拦住上传） */
export function getImportKeyStatus(): Promise<AppImportKeyStatus> {
  return get(`${BASE}/apps/import/keys/status`);
}

/** 密钥管理页：全部密钥 + 当前状态 */
export function listImportKeys(): Promise<AppImportKeyList> {
  return get(`${BASE}/apps/import/keys`);
}

/**
 * 密钥高危动作：领二次验证挑战
 *
 * 三种动作共用一个入口，用 `action` 分流；票据与「动作 + 目标 keyId」绑定，
 * 所以生成时不用带 keyId，退休/撤销必须带。
 */
export function requestImportKeyStepup(body: {
  action: AppImportKeyAction;
  keyId?: string;
  reason: string;
  method: 'email' | 'password';
}): Promise<StepUpChallenge> {
  return post(`${BASE}/apps/import/keys/stepup/challenge`, body);
}

/** 密钥高危动作：核验验证码 / 密码，换一次性 ticket */
export function verifyImportKeyStepup(body: StepUpPayload): Promise<{ ticket: string; expiresIn: number; method: string }> {
  return post(`${BASE}/apps/import/keys/stepup/verify`, body);
}

/** 生成（或轮换）密钥对；响应里的 privateKeyPem 只此一次 */
export function generateImportKey(body: {
  ticket: string;
  reason: string;
  note?: string;
  passphrase: string;
}): Promise<AppImportKeyIssued> {
  return post(`${BASE}/apps/import/keys/generate`, body);
}

/** 确认已保存私钥（只记一次时间戳，不含任何校验含义） */
export function ackImportKey(keyId: string): Promise<{ keyId: string; confirmedAt: string }> {
  return post(`${BASE}/apps/import/keys/${encodeURIComponent(keyId)}/ack`, {});
}

/** 退休密钥：新包不能用它签，旧包仍可验 */
export function retireImportKey(
  keyId: string,
  body: { ticket: string; reason: string }
): Promise<{ keyId: string; status: string; retiredAt: string }> {
  return post(`${BASE}/apps/import/keys/${encodeURIComponent(keyId)}/retire`, body);
}

/** 撤销密钥：用该密钥签名的包立刻验不过 */
export function revokeImportKey(
  keyId: string,
  body: { ticket: string; reason: string }
): Promise<{ keyId: string; status: string; revokedAt: string }> {
  return post(`${BASE}/apps/import/keys/${encodeURIComponent(keyId)}/revoke`, body);
}

/**
 * 下载应用开发工具包（zip）
 *
 * 文件名由服务端 Content-Disposition 给，但这里也起一个同名兜底
 * —— 浏览器对 blob 下载不读响应头里的文件名。
 */
export function downloadAppDevKit(): Promise<void> {
  const stamp = new Date().toISOString().slice(0, 10);
  return download(`${BASE}/apps/import/dev-kit`, `app-dev-kit-${stamp}.zip`, undefined, 'application/zip');
}

/**
 * 应用总览（应用管理页的数据装配）
 *
 * 本服务把三份事实拼成一张表：
 *   ① `config.js` 声明（启动期注册表）—— 权限命名空间 / 准入 / 角色规模；
 *   ② `manifest.json`（磁盘发现）—— 磁盘上存在哪些应用、是否内置、依赖谁；
 *   ③ 生命周期状态（`data/app-lifecycle/<app>/state.json`）—— 启停 / 卸载 / 待重启。
 *
 * 没有 manifest 的旧应用（单测中的假应用、尚未补清单的新应用）走原有回退逻辑，
 * 状态一律视为 enabled —— 新机制不能让它们从清单里消失。
 *
 * v1 的覆盖层只允许 name / description：access / default_role 是准入策略，必须代码评审。
 *
 * @author yijiu2025
 * @since 2026-11-21
 */
import fs from 'node:fs';
import path from 'node:path';
import { ADMIN_PERMISSIONS } from '../permission/index.js';
import {
  getEffectiveAppConfig,
  listAppConfigs,
  resolvePermissionAppId
} from '../../../framework/config/app-registry.js';
import { WEBAPPS_ROOT } from '../../../framework/config/paths.js';
import { listAppManifests } from '../../../framework/config/app-manifest.js';
import { getAppState, listAppStates } from '../../../framework/config/app-lifecycle.js';
import { listWebMounts } from '../../../framework/ingress/http/web-apps.js';
import { actionMetaRegistry } from '../../../framework/security/pbac/index.js';
import { matchesAccessPolicy } from '../../../framework/security/auth/permission/app-access.js';
import appOverviewDao from '../dao/app-overview.dao.js';
import { coversPermissionCode, isCodeDenied, isUnrestrictedGranter } from '../services/access-scope.service.js';

/** 禁止停用的后台自身（停了就再也打不开应用管理页） */
const ADMIN_APP_ID = 'admin';

/**
 * 每个权限命名空间下的权限码数量
 *
 * @returns {Map<string, number>} `domain → 权限码数`
 */
function permissionCodeCounts() {
  const map = new Map();
  for (const meta of actionMetaRegistry) {
    const actions = Array.isArray(meta.actions) ? meta.actions : [];
    if (!meta.domain) continue;
    map.set(meta.domain, (map.get(meta.domain) || 0) + actions.length);
  }
  return map;
}

/**
 * 访问策略的对外形状
 *
 * @param {object|undefined} access 应用配置里的 `access`
 * @returns {{anyPermission: string[], anyRole: string[], selfService: boolean, denyMessage: string}|null} 策略
 */
function normalizeAccess(access) {
  if (!access || typeof access !== 'object') return null;
  const anyPermission = Array.isArray(access.anyPermission) ? access.anyPermission : [];
  const anyRole = Array.isArray(access.anyRole) ? access.anyRole : [];
  const denyMessage = typeof access.denyMessage === 'string' ? access.denyMessage : '';
  if (anyPermission.length === 0 && anyRole.length === 0) return null;
  const selfService = access.selfService === true;
  return { anyPermission, anyRole, selfService, denyMessage };
}

/**
 * 找出「只作为权限命名空间存在」的应用配置
 *
 * 判据（三条同时成立才隐藏）：
 *   ① 某个 app_id 被**别的**应用当作 `permission_app_id` 引用；
 *   ② 它自己也有配置（否则谈不上隐藏，它本来就不在清单里）；
 *   ③ 它自己**没声明任何「我在提供服务」的字段** —— `builtin` / `web` /
 *      `access` / `default_role` 全空，是个只有 app_id + name 的空壳。
 * 满足才不单独成行（它的数据已经算在引用它的那行里了）。
 *
 * 🔴 ③ 是 2026-12-07 补的，原来只有 ①②。缺了它，任何应用只要被别的应用
 *   写成 `permission_app_id` 就会**整行消失**：接口数、启停、卸载入口全不见，
 *   而它的权限统计还挂在别人的行里。真实事故：`app/firewall/config.js` 曾把
 *   `admin` 写成权限命名空间，于是管理后台自己那 138 条接口从应用管理页
 *   消失了，页面只剩「共 5 个」。
 *
 * 🔴 判据用「配置字段」而不是「磁盘有没有 manifest」：`app-overview.test.js`
 *   是跑在真实磁盘上的（它靠真实 `notice` 的 manifest 断言发现逻辑），
 *   拿 manifest 当判据会让测试里的空壳应用被真实 manifest 命中而失去意义。
 *
 * @param {object[]} configs 全部应用配置
 * @returns {Set<string>} 只作为命名空间的应用标识
 */
function namespaceOnlyAppIds(configs) {
  const byId = new Map(configs.map(config => [String(config.app_id), config]));
  const referenced = new Set();
  for (const config of configs) {
    const namespace = resolvePermissionAppId(String(config.app_id));
    if (namespace && namespace !== String(config.app_id)) referenced.add(namespace);
  }
  return new Set(
    [...referenced].filter(id => {
      const config = byId.get(id);
      if (!config) return false;
      return !(config.builtin || config.web || config.access || config.default_role);
    })
  );
}

/**
 * 某应用的「管理码」
 *
 * @param {string} appId 应用标识
 * @returns {string} 权限码
 */
function appManageCode(appId) {
  return `admin:app:${appId}:manage`;
}

/**
 * 操作者能否管理某个应用
 *
 * @param {object} actor 操作者（`request.state.user`）
 * @param {string} appId 应用标识
 * @returns {boolean} 是否可管理
 */
function canManageApp(actor, appId) {
  if (!actor) return true;
  const code = appManageCode(appId);
  if (coversPermissionCode(actor.permissions, code)) return true;
  if (isCodeDenied(actor.permissions, code)) return false;
  return isUnrestrictedGranter(actor);
}

/**
 * 操作者是否覆盖某个权限码（deny 优先，最高授权方放行）
 *
 * 与 `coversPermissionCode` 的差别只有一个：`coversPermissionCode` 只回答"allows 里
 * 有没有"，不回答"这个人是不是本来就不受权限清单约束"。超管 / `admin:*` 持有者
 * 即使没在提案里显式列出某个码，也应当覆盖它 —— 否则新增一个权限码就会出现
 * "超管看不见这个按钮"的幽灵缺陷。判定顺序与 `canManageApp` 完全一致：
 * **显式 deny → allows 命中 → 最高授权方**。
 *
 * @param {object} actor 操作者（`request.state.user`）
 * @param {string} code 权限码（完整形态，含命名空间）
 * @returns {boolean} 是否覆盖
 */
function actorCovers(actor, code) {
  if (!actor) return true;
  if (!code) return true;
  if (isCodeDenied(actor.permissions, code)) return false;
  return coversPermissionCode(actor.permissions, code) || isUnrestrictedGranter(actor);
}

/**
 * 操作者能否进入某应用的**控制台**（准入判定）
 *
 * 🔴 这是「入口按钮亮不亮」的唯一真相，必须与换签闸门同一个口径 ——
 *    换签走 `checkAppAccess(appId, userId)`，它读的是应用 `config.js` 的 `access`；
 *    这里读的是同一份 `access`，用的是同一套匹配规则（`matchesAccessPolicy`，
 *    双向通配 + deny 优先 + `selfService`）。两处各写一份的结果必然是
 *    "按钮亮着点进去 403"或"有权限但按钮不亮"。
 *
 * 三级判据（顺序即语义）：
 *   ① 应用**没声明** `access` ⇒ 准入不设限（与 `checkAppAccess` 的早退分支一致）。
 *      这类应用任何已登录账号都能换签到，所以按钮本来就该亮 —— 亮与不亮都必须
 *      反映真实可换签结果，而不是"看起来更安全"。
 *   ② 声明了 ⇒ 按其 `anyPermission` / `anyRole` / `selfService` 判定。
 *   ③ 兜底地板：至少要有本页自己的查看码（`admin:app:read`）。走到这里说明
 *      操作者有办法站在应用管理页上，但仍然不该在"连页面都无权"时被判 reachable。
 *
 * ⚠️ 为什么不再用 `canManageApp`（`admin:app:<id>:manage`）：那是**改应用配置 /
 *    启停**的权。用它当入口判据会把"能改配置的人"和"要看这个应用的人"绑成同一类，
 *    表现为「只是要看防火墙日志的人进不去，而能无条件改配置的超管才进得去」。
 *
 * @param {object} actor 操作者（`request.state.user`）
 * @param {object|null} access 应用 `config.js` 的 `access` 段（已归一或原始均可）
 * @returns {boolean} 是否可进入
 */
function canEnterApp(actor, access) {
  if (!actor) return true;
  if (!actorCovers(actor, ADMIN_PERMISSIONS.APP.READ)) return false;
  const policy = normalizeAccess(access);
  if (!policy) return true;
  const verdict = matchesAccessPolicy(policy, {
    codes: Array.isArray(actor.permissions?.allows) ? actor.permissions.allows : [],
    roles: Array.isArray(actor.roles) ? actor.roles : [],
    denies: Array.isArray(actor.permissions?.denies) ? actor.permissions.denies : [],
    /* 走到这里说明请求已通过认证 —— 与 checkAppAccess 的 authenticated:true 对齐 */
    authenticated: true
  });
  return verdict.allowed === true;
}

/**
 * 操作者能否执行应用生命周期变更
 *
 * 与 canManageApp 分权：能编辑展示字段，不代表能停用整个应用。
 * 显式 deny 优先，超管 / `admin:*` 不受限。
 *
 * @param {object} actor 操作者
 * @returns {boolean} 是否可变更生命周期
 */
function canManageLifecycle(actor) {
  if (!actor) return true;
  const code = ADMIN_PERMISSIONS.APP.LIFECYCLE;
  if (isCodeDenied(actor.permissions, code)) return false;
  return coversPermissionCode(actor.permissions, code) || isUnrestrictedGranter(actor);
}

/**
 * 服务端算出的可执行动作
 *
 * 前端一律渲染按钮并按本对象置灰（不隐藏），避免"同一个应用在不同账号下界面结构不同"。
 *
 * @param {string} appId 应用标识
 * @param {object} actor 操作者
 * @param {object} state 生命周期状态
 * @param {boolean} builtin 是否内置
 * @returns {{enable: boolean, disable: boolean, install: boolean, uninstall: boolean, edit: boolean}} 动作
 */
function buildActions(appId, actor, state, builtin) {
  const managed = canManageApp(actor, appId);
  const lifecycle = managed && canManageLifecycle(actor);
  const status = state?.status || 'enabled';
  const protectedApp = builtin === true || appId === ADMIN_APP_ID;
  return {
    enable: lifecycle && status !== 'enabled',
    disable: lifecycle && status === 'enabled' && !protectedApp,
    install: lifecycle && status === 'uninstalled',
    uninstall: lifecycle && status !== 'uninstalled' && !protectedApp,
    edit: managed && status !== 'uninstalled'
  };
}

/**
 * 控制台二级导航的最大层级
 *
 * 声明的是**树**（`sections[].children`），但只允许两层：控制台本身嵌在平台页壳
 * 里，再往下画第三级就只能在 220px 宽的侧栏里做缩进，点起来比滚鼠标还慢。
 * 更深的层级一律截断（静默丢弃），而不是渲染成一棵树 —— 声明错了要在评审时发现，
 * 不能等到界面上出现一排缩进方块。
 */
const MAX_SECTION_DEPTH = 2;

/** 卡片操作区最多保留几个主操作，其余自动降级到「···」 */
const MAX_CARD_ACTIONS = 2;

/**
 * 允许的图标名（白名单）
 *
 * 🔴 只接受**名字**，不接受 SVG 字符串 / 任意 HTML：`config.js` 是应用代码，
 *    但渲染发生在平台页面上，把任意标记塞进 DOM 等于给每个装着控制台的应用
 *    开了一个跨应用 XSS 的口子。名字由平台映射到 `lucide-vue-next` 的具名图标，
 *    不在表里的一律回落默认图标（不报错，也不渲染未知内容）。
 */
const CONSOLE_ACTION_ICONS = new Set([
  'activity',
  'bell',
  'book',
  'chart',
  'database',
  'gauge',
  'key',
  'list',
  'lock',
  'plug',
  'scroll',
  'settings',
  'shield',
  'sliders',
  'terminal',
  'users'
]);

/** 允许的动作落位；缺省按 `overflow`（宁可变矮，不要撑破卡片） */
const CONSOLE_ACTION_PLACEMENTS = new Set(['card', 'overflow']);

/**
 * 归一单条导航节点
 *
 * @param {object} item 原始声明
 * @param {string} id 已校验的标识
 * @param {object[]} children 已过滤的子节点（有子项时 `path` 可省 ⇒ 纯分组标题）
 * @returns {{id:string,label:string,path:string,children:object[]}} 节点
 */
function toSectionNode(item, id, children) {
  const declaredPath = typeof item.path === 'string' ? item.path.trim() : '';
  const path = declaredPath
    ? declaredPath.startsWith('/')
      ? declaredPath
      : `/${declaredPath.replace(/^\.?\//, '')}`
    : /* 自己是页面且没写 path：按 id 兜一个；有子项则不兜（纯分组不可点） */
      children.length === 0
      ? `/${id}`
      : '';
  return {
    id,
    label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : id,
    path,
    children
  };
}

/**
 * 归一控制台导航树（**服务端按操作者过滤**）
 *
 * 🔴 权限过滤必须在服务端做完：前端拿到的就是"这个人能看的导航"。让前端按
 *    `permission` 自己过滤等于把权限清单下发给浏览器 —— 一改前端就能看见全部节点名，
 *    而节点名本身就会泄露应用结构（"白名单"、"规则管理"）。
 *
 * 保留规则（顺序即优先级）：
 *   ① `permission` 为空，或操作者覆盖该码 ⇒ 节点自身可见；
 *   ② 自身不可见但**有子项可见** ⇒ 降级为纯分组标题（`path: ''`，不可点），
 *      避免"分组没了、子页面也就找不到了"；
 *   ③ 自身不可见且子项全不可见 ⇒ 整组消失；
 *   ④ 既没有 `path` 也没有子项 ⇒ 不是导航项，丢弃（防止手写配置造出空壳按钮）。
 *
 * @param {Array} list 原始声明
 * @param {object} actor 操作者
 * @param {number} [depth=1] 当前层级（1 起）
 * @returns {object[]} 过滤后的导航树
 */
function normalizeSections(list, actor, depth = 1) {
  if (!Array.isArray(list) || depth > MAX_SECTION_DEPTH) return [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id || seen.has(id)) continue;
    const permission = typeof item.permission === 'string' ? item.permission.trim() : '';
    const allowed = !permission || actorCovers(actor, permission);
    const children = normalizeSections(item.children, actor, depth + 1);
    if (!allowed && children.length === 0) continue;
    if (!allowed) {
      /* 自己无权、子项有权：只留分组标题，不挂 path —— 点不进去也就无从越权 */
      seen.add(id);
      out.push({
        id,
        label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : id,
        path: '',
        children
      });
      continue;
    }
    /*
     * 分组塌陷：声明里**有**子项，但过滤后一个都不剩，自己又没写 `path`。
     *
     * 🔴 这种情况必须整组丢掉，不能让它退化成「可按 id 兜一个 path」的叶子 ——
     *    否则一个没有子项权限的账号会看到「防护策略」这个可点按钮，点进去是应用里
     *    根本不存在的 `/policy` 页。兜底 path 只对"声明里本来就没有子项"的叶子有效。
     */
    const declaredPath = typeof item.path === 'string' ? item.path.trim() : '';
    const hadChildren = Array.isArray(item.children) && item.children.length > 0;
    if (hadChildren && children.length === 0 && !declaredPath) continue;
    const node = toSectionNode(item, id, children);
    if (!node.path && node.children.length === 0) continue;
    seen.add(id);
    out.push(node);
  }
  return out;
}

/**
 * 归一应用卡片上的操作（**服务端按操作者过滤**）
 *
 * 🔴 只允许「跳转」，不允许「直接执行」：声明里只有 `to`（控制台内深链）与
 *    `url`（外链）两种去处。允许直接执行意味着卡片上出现一个能写数据的按钮，
 *    而它绕过了应用页面里的二次确认、字段校验与审批链 —— 那是把应用的护栏
 *    从外面拆掉。
 * 🔴 `to` 保持**控制台内相对路径**（`/rules`），不带前缀：前缀的唯一真相是挂载表
 *    （`listWebMounts()`），这里再拼一次就会在"改前缀"时出现两处各说各话。
 *    前端用同一份 `prefix` 拼成最终地址。
 * 🔴 `placement: 'card'` 只是**期望**：超过 `MAX_CARD_ACTIONS` 的顺序降级为
 *    `overflow`，避免应用声明五个主操作把 220px 的卡片撑成两行按钮。
 *
 * @param {object|null} cfg `web.console` 配置
 * @param {object} actor 操作者
 * @param {boolean} reachable 是否可进入控制台（进不去就一个动作都不下发）
 * @returns {object[]} 动作列表（已按权限与数量过滤）
 */
function normalizeConsoleActions(cfg, actor, reachable) {
  if (!reachable || !cfg || !Array.isArray(cfg.actions)) return [];
  const out = [];
  const seen = new Set();
  for (const item of cfg.actions) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    if (!id || !label || seen.has(id)) continue;
    const to = typeof item.to === 'string' && item.to.startsWith('/') ? item.to : '';
    const url = typeof item.url === 'string' && /^https?:\/\//i.test(item.url) ? item.url : '';
    /* 两种去处都没写 / 写了不合法 ⇒ 不是一个可用的动作，直接丢（不渲染死按钮） */
    if (!to && !url) continue;
    const permission = typeof item.permission === 'string' ? item.permission.trim() : '';
    if (permission && !actorCovers(actor, permission)) continue;
    seen.add(id);
    out.push({
      id,
      label,
      /* 白名单外的图标降级为空串：前端用默认图标补，不渲染未知内容 */
      icon: CONSOLE_ACTION_ICONS.has(item.icon) ? item.icon : '',
      to,
      url,
      placement: CONSOLE_ACTION_PLACEMENTS.has(item.placement) ? item.placement : 'overflow'
    });
  }
  let cardUsed = 0;
  return out.map(action => {
    if (action.placement !== 'card') return action;
    if (cardUsed < MAX_CARD_ACTIONS) {
      cardUsed += 1;
      return action;
    }
    return { ...action, placement: 'overflow' };
  });
}

/**
 * 控制台入口（服务端算，前端只负责显示）
 *
 * 🔴 `prefix` 的唯一真相是**挂载表**（`listWebMounts()`），不是 `config.js` 里
 * `web.console.prefix` 的原文。挂载表会做两件这里不能省的事：
 *   ① 前缀归一（补前导 `/`、去尾 `/`）—— 配置写 `crm-console` 时，自己拼出来是
 *      相对 URL `crm-console/`，iframe 会相对当前页解析成 404；
 *   ② 前缀去重（同前缀只留排序后的第一个，其余告警丢弃）—— 被丢弃的应用若仍报
 *      `reachable: true`，就是「按钮亮着、点进去 404」，用户无从判断原因。
 * 因此这里只认挂载表里 `console === true && appId 匹配` 的那一条，找不到就没有前缀。
 *
 * `reason` 让「为什么不可用」可诊断，而不是静默消失：
 *   - `''`              —— 可用（`reachable` 仍可能为 false，那是**没权限**，不是部署问题）
 *   - `'not-declared'`  —— 应用没声明 `web.console.enabled`
 *   - `'missing-entry'` —— 声明了但 `webapps/<dir>/index.html` 不存在
 *   - `'no-mount'`      —— 声明了、入口文件也在，但挂载表里没有该控制台挂载点
 *                          （前缀为空 / 与主挂载点同前缀 / 被别的应用抢占）
 * 判定顺序：not-declared → missing-entry → no-mount → ''。
 *
 * 🔴 `reachable` 是唯一的放行判据，语义见 `canEnterApp`：**部署可用 + 准入通过**。
 *    它不再要求「管理码」（`admin:app:<id>:manage`）—— 那是改配置的权，不是进门权。
 *    前端不得自行用 `available` 判断能否进入：前端只能决定按钮灰不灰，
 *    不能决定能不能发券（换签端点在服务端会再判一次，且用的是同一份 `access`）。
 *
 * 🔴 `sections` / `actions` 只在 `reachable` 时下发：进不去控制台的人不该看到
 *    里面的导航结构（节点名本身就泄露应用结构）。
 *
 * @param {string} appId 应用标识
 * @param {object|undefined} web 应用配置的 `web` 段
 * @param {object} state 生命周期状态
 * @param {object} actor 操作者
 * @param {Array<{appId:string, prefix:string, dir:string, console?:boolean}>} [mounts]
 *        挂载表（`listWebMounts()` 的结果）。批量装配时由调用方在循环外算一次传入，
 *        避免每个应用重复扫描全部配置（O(n²)）；单次调用可省略，走默认值。
 * @param {object|null} [access] 应用 `config.js` 的 `access` 段（准入策略，准入与换签同源）
 * @returns {{available:boolean, declared:boolean, reason:string, mode:string, label:string, prefix:string, url:string, sections:object[], actions:object[], reachable:boolean}} 控制台入口
 */
function buildConsoleEntry(appId, web, state, actor, mounts = listWebMounts(), access = null) {
  const cfg = web && typeof web.console === 'object' && web.console ? web.console : null;
  /*
   * 三道「真的能用吗」缺一不可：
   *   ① 应用声明了 console.enabled；
   *   ② 应用没被卸载；
   *   ③ webapps/ 下**真的存在**入口文件。
   *
   * ③ 是必须的：`web.console.enabled=true` 只说明「包声称带控制台」，
   * 产物可能没随包解出来（老版本包 / 解包失败 / 目录名写错）。少了这一条，
   * 前端会渲染一个按钮，点进去是 404 —— 用户无从判断是没权限还是没部署。
   */
  /* 控制台挂载点：prefix / dir 一律以挂载表为准（挂载表内部已归一前缀并去重） */
  const consoleMount = (mounts || []).find(mount => mount.console === true && mount.appId === appId) || null;
  const prefix = consoleMount ? consoleMount.prefix : '';
  /* 挂载表用的就是 `consoleCfg.dir || `${dir}/console``，这里同源，避免两处各算一套 */
  const dir = consoleMount ? consoleMount.dir : String(cfg?.dir || `${web?.dir || appId}/console`);
  const declared = Boolean(cfg && cfg.enabled === true && state?.status !== 'uninstalled');
  const entryFile = path.join(WEBAPPS_ROOT, dir, 'index.html');
  const available = declared && fs.existsSync(entryFile);
  const reason = !declared ? 'not-declared' : !available ? 'missing-entry' : !consoleMount ? 'no-mount' : '';
  const reachable = available && Boolean(prefix) && canEnterApp(actor, access);
  return {
    available,
    /* declared 但产物缺失：前端可据此给出「已声明未部署」的运维提示，而不是静默消失 */
    declared,
    /* 不可用原因（见函数头 JSDoc）；'' = 可用 */
    reason,
    mode: available ? (cfg.mode === 'redirect' ? 'redirect' : 'embed') : 'none',
    label: available && typeof cfg.label === 'string' && cfg.label.trim() ? cfg.label.trim() : '',
    prefix,
    /* 尾斜杠不可省：iframe src 是 /prefix/ 时 <base href> 与相对资源才对齐 */
    url: available && prefix ? `${prefix.replace(/\/+$/, '')}/` : '',
    sections: reachable ? normalizeSections(cfg.sections, actor) : [],
    actions: normalizeConsoleActions(cfg, actor, reachable),
    reachable
  };
}

/**
 * 前端入口（应用**面向终端用户**的页面，不是控制台）
 *
 * 与 `buildConsoleEntry` 是两条独立的入口：控制台的判据是
 * `web.console.enabled === true`，主挂载点的判据是 `web.enabled === true`，
 * 在挂载表里以 `console` 标记区分。一个应用可以只有前端没有控制台
 * （vault 就是），也可以只有控制台没有前端（firewall / notice / guard）。
 *
 * 🔴 只下发**站内绝对路径**，绝不下发主机名。
 *    `url` 是 `/vault/` 这种以 `/` 开头的路径，由前端用
 *    `new URL(entry.url, window.location.origin)` 拼成绝对地址。
 *    这样「用 IP 访问得 IP、绑了域名自动变域名」是浏览器的 origin 决定的，
 *    服务端不需要知道自己的域名 —— 也就不需要任何配置项来同步维护。
 *    反过来说，若这里拼 `${req.host}/vault/`，反向代理、多域名、内网穿透每种
 *    部署形态都会出错，且改域名要改代码。
 *
 * 🔴 判定顺序同 `buildConsoleEntry`：先「声不声明」，再「产物在不在」，
 *    最后才是「挂载表里有没有」。三道门缺一不可，因为挂载表只反映**配置**，
 *    它不知道 `webapps/<dir>/index.html` 是否真的被构建出来（漏了 `build-web.mjs`
 *    的 `WEB` 数组、构建失败、目录名写错都会让前缀登记着、点进去 404）。
 *
 * `reason` 词汇（前端只用来做排障提示，不参与渲染逻辑）：
 *   - `''`             —— 可用
 *   - `'uninstalled'`  —— 应用已卸载
 *   - `'no-web'`       —— 应用没声明 `web.enabled`
 *   - `'missing-entry'`—— 声明了但 `webapps/<dir>/index.html` 不存在
 *   - `'no-mount'`     —— 配置齐全但挂载表里没有该应用的主挂载点
 *                         （前缀为空 / 被别的应用以同前缀抢占后丢弃）
 *
 * @param {string} appId 应用标识
 * @param {object|undefined} web 应用配置的 `web` 段
 * @param {object} state 生命周期状态
 * @param {Array<{appId:string, prefix:string, dir:string, spa:boolean, console?:boolean}>} [mounts]
 *        挂载表（`listWebMounts()`）；批量装配时由调用方在循环外算一次传入
 * @returns {{available:boolean, prefix:string, url:string, dir:string, spa:boolean, reason:string}} 前端入口
 */
function buildWebEntry(appId, web, state, mounts = listWebMounts()) {
  /* 主挂载点：console !== true 的那一条（一个应用的主挂载点最多一个） */
  const mount = (mounts || []).find(item => item.console !== true && item.appId === appId) || null;
  const uninstalled = state?.status === 'uninstalled';
  const declared = typeof web === 'object' && web !== null && web.enabled === true;
  /* 目录名与挂载表同源：挂载表用的是 `web.dir || appId`，这里不能另算一套 */
  const dir = mount ? mount.dir : String(web?.dir || appId);
  const hasEntry = declared && !uninstalled && fs.existsSync(path.join(WEBAPPS_ROOT, dir, 'index.html'));
  const prefix = hasEntry && mount ? mount.prefix : '';
  const reason = uninstalled
    ? 'uninstalled'
    : !declared
      ? 'no-web'
      : !fs.existsSync(path.join(WEBAPPS_ROOT, dir, 'index.html'))
        ? 'missing-entry'
        : !mount
          ? 'no-mount'
          : '';
  return {
    available: Boolean(prefix),
    prefix,
    /* 尾斜杠不可省：SPA 的相对资源与 `<base href>` 以带斜杠的目录为基准 */
    url: prefix ? `${prefix.replace(/\/+$/, '')}/` : '',
    dir,
    spa: mount ? mount.spa === true : web?.spa !== false,
    reason
  };
}

/**
 * 装配单行的生命周期字段
 *
 * @param {object} params 参数
 * @param {object|null} params.config 启动期配置
 * @param {object|null} params.manifest 磁盘清单
 * @param {object} params.state 生命周期状态
 * @param {Map} params.roleCounts 角色数
 * @param {Map} params.menuCounts 菜单数
 * @param {Map} params.codeCounts 权限码数
 * @param {Set} params.clientIds OAuth 客户端 id
 * @param {object} params.actor 操作者
 * @param {Array} [params.mounts] 前端挂载表（`listWebMounts()`）；批量装配时由调用方在循环外算一次
 * @returns {object} 应用总览行
 */
function assembleApp({ config, manifest, state, roleCounts, menuCounts, codeCounts, clientIds, actor, mounts }) {
  const appId = String(config?.app_id || manifest?.appId || state.appId);
  /* 覆盖只作用于展示字段；准入/角色仍由原始配置决定 */
  const effective = config ? getEffectiveAppConfig(appId) : null;
  const namespace = config ? String(resolvePermissionAppId(appId)) : appId;
  const builtin = manifest?.builtin ?? (config?.builtin === true || state.builtin === true);
  /* 准入策略算一次两处用：既作为行字段下发，也作为控制台入口的 reachable 判据 */
  const access = normalizeAccess(effective?.access ?? config?.access);
  return {
    appId,
    name: effective?.name || manifest?.name || appId,
    description: effective?.description ?? manifest?.description ?? config?.description ?? '',
    builtin,
    permissionAppId: namespace,
    defaultRole: effective?.default_role || '',
    access,
    hosts: Array.isArray(effective?.hosts) ? effective.hosts : [],
    counts: {
      roles: roleCounts.get(namespace) || 0,
      menus: menuCounts.get(namespace) || 0,
      permissionCodes: codeCounts.get(namespace) || 0,
      oauthClients: clientIds.has(appId) ? 1 : 0
    },
    /** 生命周期（状态层是事实源，config/manifest 只提供展示信息） */
    status: state.status,
    desiredStatus: state.desiredStatus,
    effectiveStatus: state.effectiveStatus,
    pendingRestart: state.pendingRestart === true,
    installedAt: state.installedAt,
    updatedAt: state.updatedAt,
    updatedBy: state.updatedBy,
    lastOperation: state.lastOperation,
    /** 生命周期状态机的 CAS 版本（≠ 业务版本，勿用于展示） */
    version: state.version,
    /** 业务版本：状态层优先，缺省回落磁盘 manifest 声明 */
    appVersion: state.appVersion ?? manifest?.version ?? null,
    overrides: state.overrides,
    hasManifest: Boolean(manifest),
    apiSystems: manifest?.apiSystems || [],
    /* 控制台入口：优先用叠加覆盖后的 config（含 web 段），无 config 时退化为「无控制台」 */
    console: buildConsoleEntry(appId, effective?.web || config?.web, state, actor, mounts, access),
    /*
     * 前端入口（应用自己的用户页面）。与控制台**并列**下发，前端各自渲染：
     * 只声明了前端没有控制台的应用（如 vault）靠它才能在详情页点得进去。
     * `url` 是站内绝对路径，主机由浏览器的 origin 决定（见函数头注释）。
     */
    web: buildWebEntry(appId, effective?.web || config?.web, state, mounts),
    dependsOn: manifest?.dependsOn || [],
    actions: buildActions(appId, actor, state, builtin)
  };
}

/**
 * 取统计数据与全部已知应用（配置 + 清单）
 *
 * @param {object} [actor] 操作者
 * @returns {Promise<{apps: object[], configs: object[], manifests: object[]}>} 数据集合
 */
async function collect(actor) {
  const [roleCounts, menuCounts, clientIds] = await Promise.all([
    appOverviewDao.roleCounts(),
    appOverviewDao.menuCounts(),
    appOverviewDao.oauthClientIds()
  ]);
  const codeCounts = permissionCodeCounts();
  const configs = listAppConfigs();
  const manifests = listAppManifests();
  const hidden = namespaceOnlyAppIds(configs);
  const manifestByApp = new Map(manifests.map(manifest => [manifest.appId, manifest]));
  const configIds = new Set(configs.map(config => String(config.app_id)));
  const states = new Map(
    listAppStates([...configIds, ...manifests.map(manifest => manifest.appId)]).map(state => [state.appId, state])
  );
  /* 挂载表只算一次：assembleApp 在下面两个循环里被逐个调用，逐次重算就是 O(n²) */
  const mounts = listWebMounts();
  const shared = { roleCounts, menuCounts, codeCounts, clientIds, actor, mounts };

  const apps = configs
    .filter(config => !hidden.has(String(config.app_id)))
    .map(config => {
      const appId = String(config.app_id);
      const state = states.get(appId) || getAppState(appId);
      return {
        ...assembleApp({ config, manifest: manifestByApp.get(appId) || null, state, ...shared }),
        installed: state.status !== 'uninstalled'
      };
    });

  for (const manifest of manifests) {
    const appId = manifest.appId;
    if (configIds.has(appId) || hidden.has(appId)) continue;
    const state = states.get(appId) || getAppState(appId);
    apps.push({
      ...assembleApp({ config: null, manifest, state, ...shared }),
      installed: state.status !== 'uninstalled'
    });
  }

  return { apps, configs, manifests };
}

/**
 * 列出全部**已安装**应用及其授权数据规模
 *
 * @param {object} [actor] 操作者（`request.state.user`；缺省视为不受限）
 * @returns {Promise<object[]>} 应用清单（按 appId 升序）
 */
async function listAppsOverview(actor) {
  const { apps } = await collect(actor);
  return apps
    .filter(app => app.installed !== false && canManageApp(actor, app.appId))
    .sort((a, b) => a.appId.localeCompare(b.appId));
}

/**
 * 磁盘上有 manifest 但尚未注册（或被卸载）的应用
 *
 * @param {object} [actor] 操作者
 * @returns {Promise<object[]>} 可安装候选
 */
async function listAppCandidates(actor) {
  const [roleCounts, menuCounts, clientIds] = await Promise.all([
    appOverviewDao.roleCounts(),
    appOverviewDao.menuCounts(),
    appOverviewDao.oauthClientIds()
  ]);
  const codeCounts = permissionCodeCounts();
  const registered = new Set(listAppConfigs().map(config => String(config.app_id)));
  const manifests = listAppManifests();
  const states = new Map(listAppStates(manifests.map(manifest => manifest.appId)).map(state => [state.appId, state]));
  /* 同上：循环外算一次挂载表，避免每个 manifest 都重扫一遍配置 */
  const mounts = listWebMounts();

  return manifests
    .filter(manifest => !registered.has(manifest.appId) || states.get(manifest.appId)?.status === 'uninstalled')
    .map(manifest => {
      const state = states.get(manifest.appId) || getAppState(manifest.appId);
      return {
        ...assembleApp({
          config: null,
          manifest,
          state,
          roleCounts,
          menuCounts,
          codeCounts,
          clientIds,
          actor,
          mounts
        }),
        installed: false
      };
    })
    .filter(app => canManageApp(actor, app.appId))
    .sort((a, b) => a.appId.localeCompare(b.appId));
}

/**
 * 取单个应用详情（含卸载状态，供详情页"重新启用/安装"按钮使用）
 *
 * @param {string} appId 应用标识
 * @param {object} [actor] 操作者
 * @returns {Promise<object|null>} 不存在时 null（路由据此回 404）
 */
async function getAppDetail(appId, actor) {
  const id = String(appId || '');
  const { apps } = await collect(actor);
  return apps.find(app => app.appId === id && canManageApp(actor, app.appId)) || null;
}

export {
  ADMIN_APP_ID,
  buildActions,
  buildConsoleEntry,
  buildWebEntry,
  canEnterApp,
  actorCovers,
  normalizeSections,
  normalizeConsoleActions,
  canManageLifecycle,
  listAppsOverview,
  listAppCandidates,
  getAppDetail,
  normalizeAccess,
  permissionCodeCounts,
  namespaceOnlyAppIds,
  appManageCode,
  canManageApp
};

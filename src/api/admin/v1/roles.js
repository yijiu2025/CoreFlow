/**
 * 角色与权限接口
 *
 * GET    /admin/v1/roles                 —— 角色分页（含成员数 / 已授权菜单）
 * POST   /admin/v1/roles                 —— 新建角色（编码 + 职级 + 权限码）
 * PUT    /admin/v1/roles/:id             —— 编辑角色
 * DELETE /admin/v1/roles/:id             —— 删除角色（内置角色拒绝）
 * GET    /admin/v1/roles/:id/menus       —— 角色已授权菜单
 * PUT    /admin/v1/roles/:id/menus       —— 覆盖式保存菜单授权
 * GET    /admin/v1/permissions/graph     —— 用户 → 角色 → 菜单关系图
 * GET    /admin/v1/permissions/catalog   —— 权限码目录（角色表单勾选）
 *
 * 🔴 职级压制：不能创建 / 提升到高于自己的职级，否则可自我提权。
 *
 * 🔴 **授予上限**：非超管只能写入自己持有（含通配覆盖）的权限码，见
 *    `access-scope.service.js` 的 `assertCanGrantCodes`。职级闸只挡"改多高的角色"，
 *    挡不住"往自己能改的角色里塞 admin:*，再授给自己"—— 那一步就是靠这条拦的。
 *
 * 🔴 **权限变更必须留痕**：policy 从 3 个码变成 `admin:*` 这种动作，事后必须能回答
 *    "谁在什么时候加的"。`PERMISSION_CHANGE` 记 added / removed 两个差集。
 *
 * @author yijiu2025
 * @since 2026-11-09
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { ADMIN_PERMISSIONS } from '../../../app/admin/permission/index.js';
import roleDao, {
  MENU_LOCKED_CODE,
  isProtectedRoleCode,
  isRankLockedRole,
  extractPermissions
} from '../../../app/admin/dao/role.dao.js';
import menuDao from '../../../app/admin/dao/menu.dao.js';
import { selfServiceMenuIds } from '../../../app/admin/services/menu-visibility.service.js';
import { logAuditEvent } from '../../../framework/security/auth/index.js';
import { withFail } from '../../../app/admin/utils/respond.js';
import { hasPermissionLike } from '../../../app/admin/utils/permissions.js';
import { assertScopeConfigurable } from '../../../app/admin/services/data-scope.service.js';
import {
  appLabel,
  canWriteApp,
  getActorScope,
  assertCanManageRole,
  roleManageBlock,
  assertRankBelowActor,
  assertRankChangeAllowed,
  assertCanGrantCodes
} from '../../../app/admin/services/access-scope.service.js';
import { invalidateButtonGrants } from '../../../app/admin/services/button-grant.service.js';
import { listAppIds } from '../../../framework/config/app-registry.js';

/*
 * 「受保护角色」的判据在 `role.dao.js` 的 `isProtectedRoleCode`（单一来源）。
 * 这里曾经自己拼过一份 `BUILTIN_CODES`，而列表返回的 `builtin` 用的是另一份 ——
 * 两套判据对不上，前端就把超管当成了可删/可改权限码的普通角色。
 */

/**
 * 写一条角色审计
 *
 * 失败不影响业务（`logAuditEvent` 内部已吞异常）：审计缺失是可接受的降级，
 * 而"因为写不了审计就不让改角色"会把后台卡死。
 *
 * @param {import('fastify').FastifyRequest} request 请求
 * @param {string} type 事件类型
 * @param {object} details 详情
 * @returns {Promise<void>}
 */
async function audit(request, type, details) {
  await logAuditEvent({
    type,
    userId: request.state.user?.userId ? Number(request.state.user.userId) : null,
    ip: request.ip,
    userAgent: request.headers['user-agent'] || '',
    appId: 'admin',
    details
  });
}

async function registerRoleRoutes(fastify) {
  registerGroupMetadata({
    name: 'adminRole',
    alias: '管理后台角色',
    description: '角色维护、菜单授权、权限关系图',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'adminRoleList',
    alias: '角色列表',
    method: 'GET',
    url: '/roles',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.ROLE.READ,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          pageNum: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 200, default: 20 },
          keyword: { type: 'string', maxLength: 100 },
          appId: { type: 'string', maxLength: 64 }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const { pageNum = 1, pageSize = 20, keyword = '', appId = '' } = request.query;
      /*
       * 应用可见性（2026-11-21）：角色天生按应用分家，而 `iam_role` 里会留着
       * **已卸载应用**的历史行（应用目录删掉后，它的权限码 / 路由 / 页面都不存在了）。
       * 这些角色不该再出现在管理界面上，也不该被继续分配 —— 但**不删库**：
       * 白名单由 `listAppIds()` 按当前注册的应用现算，应用重新装回来时角色会自动复现。
       *
       * `GLOBAL` 不是业务应用（只有全局角色的账号），永远放行。
       */
      const allowedAppIds = ['GLOBAL', ...listAppIds()];
      if (appId && !allowedAppIds.includes(appId)) {
        return reply.result.success('获取成功', { rows: [], total: 0, pageNum, pageSize });
      }

      const { rows, total } = await roleDao.page({ pageNum, pageSize, keyword, appId, appIds: allowedAppIds });
      /*
       * 逐行标 `manageable`：前端据此把编辑/删除按钮置灰，而不是让人填完表单再吃 403。
       * 判据与写接口完全一致（`roleManageBlock`）：超管角色固定不可改、自己所属的角色不可改，
       * 再叠加应用域与职级 —— 界面上灰掉的按钮，接口也确实调不通。
       */
      const actor = await getActorScope(request.state.user?.userId);
      /*
       * `manageable` 与写接口同一份判据（`roleManageBlock`）：
       * 超管角色谁都不可编辑、自己所属的角色不可编辑，再叠加应用域与职级。
       * `manage_reason` 直接给前端做 tooltip，避免"按钮灰了但不知道为什么"。
       */
      const marked = rows.map(role => {
        const block = roleManageBlock(actor, {
          id: role.id,
          isSuper: isRankLockedRole(role.code),
          appId: role.app_id,
          rank: Number(role.rank_level)
        });
        return {
          ...role,
          app_label: appLabel(role.app_id),
          manageable: block === '',
          manage_reason: block
        };
      });
      return reply.result.success('获取成功', { rows: marked, total, pageNum, pageSize });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminRoleCreate',
    alias: '新建角色',
    method: 'POST',
    url: '/roles',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.ROLE.CREATE,
    schema: {
      body: {
        type: 'object',
        required: ['code', 'name'],
        properties: {
          code: { type: 'string', minLength: 2, maxLength: 50 },
          name: { type: 'string', minLength: 1, maxLength: 50 },
          appId: { type: 'string', maxLength: 64, default: 'GLOBAL' },
          rankLevel: { type: 'integer', minimum: 0, maximum: 99, default: 1 },
          description: { type: 'string', maxLength: 255 },
          permissions: { type: 'array', items: { type: 'string' }, default: [] },
          /*
           * 这里**故意不写 `default: []`**：缺省与"显式传空数组"要能区分开 ——
           * 前者落「个人设置」默认授权，后者表示调用方明确要求"这个角色什么都没有"。
           * 补了 default 就再也分不出来（schema 默认值会把两者压成同一个 `[]`）。
           */
          menuIds: { type: 'array', items: { type: 'integer', minimum: 1 } },
          /**
           * 数据范围：1 全部 / 2 自定义 / 3 本部门 / 4 本部门及以下 / 5 仅本人
           *
           * 默认「仅本人」而不是「全部」：建角色时没人主动选范围，默认给全量是最危险的方向。
           * 且只有管理员 / 审核员 / 观察者能选非本人档位（见 assertScopeConfigurable）。
           */
          dataScope: { type: 'integer', enum: [1, 2, 3, 4, 5], default: 5 },
          /** 自定义数据范围时的部门集合（其它档位忽略） */
          deptIds: { type: 'array', items: { type: 'integer', minimum: 1 }, default: [] },
          /**
           * 数据范围的**应用维度**：只准看这些应用的账号。
           *
           * 与部门维度并列（取交集），且不依附于 dataScope 档位 ——
           * "全部数据、但只看 posecraft" 是合法配置。空数组 = 不限应用。
           */
          dataAppIds: { type: 'array', items: { type: 'string', maxLength: 64 }, default: [] }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      /* `menuIds` 不参与 payload：它要区分"没传"与"传了空数组"，不能先兜成 `[]` */
      const { menuIds, ...payload } = request.body;
      const actor = await getActorScope(request.state.user?.userId);
      /*
       * 新职级必须**严格低于**自己。
       *
       * 判据就一句话：同级角色在列表里是 `manageable: false`、在授予侧也被
       * `rank >= maxRank` 拒掉 —— 如果建角色时允许"等于自己"，就能造出一个
       * 自己管不到、别人也管不到的角色，只有超管能收拾。判据集中在
       * `assertRankBelowActor`，路由里不再手写比较。
       */
      assertRankBelowActor(payload.rankLevel ?? 1, actor, '设置');
      // 只能在自己管辖的应用下建角色：否则防火墙管理员可以造一个 admin 角色的同名副本
      if (!canWriteApp(actor, payload.appId || 'GLOBAL')) {
        throw new Error(`FORBIDDEN:不能创建${appLabel(payload.appId)}应用的角色`);
      }
      if (await roleDao.isCodeTaken(payload.code, payload.appId || 'GLOBAL')) {
        throw new Error('DUPLICATE:角色编码已存在');
      }
      /*
       * 授予上限：新建时提交的码**全部**是新增的，整份判。
       * 这是"建一个 rank 低于我的角色、塞 admin:*、再授给自己"那条路的入口，
       * 只靠职级闸挡不住（职级闸只管 rank）。
       */
      assertCanGrantCodes(request.state.user, payload.permissions, { action: '创建' });
      // 数据范围的档位限制：非管理员 / 审核员 / 观察者只能「仅本人」
      assertScopeConfigurable(payload.code, payload.dataScope);
      const role = await roleDao.create(payload);

      /*
       * 初始菜单授权：调用方没指定就是「个人设置」那一组。
       *
       * 为什么默认给这一组：个人设置（个人资料 / 通知偏好 / 外观与主题 / 账号与安全 /
       * 消息中心 / 我的操作日志）是每个后台账号的基础能力，不该让"新建角色时忘了勾"
       * 变成"这个人进来什么也没有"。同时它**仍然是一个开关** —— 在角色管理的
       * 「菜单授权」里取消勾选并保存，这个角色下次登录就看不到入口了。
       *
       * 只在不传 `menuIds` 时兜底：显式传了一组（哪怕为空数组）就按调用方说的来，
       * 后台脚本批量建角色时不会被偷偷塞进额外授权。
       *
       * 判据用 `undefined` 而不是"长度为 0"：空数组同样是调用方的明确表态
       * （schema 里因此没有 `default: []`，见上方注释）。
       */
      const initialMenuIds =
        menuIds === undefined ? selfServiceMenuIds(await menuDao.tree({ onlyEnabled: true, appId: 'admin' })) : menuIds;

      if (initialMenuIds.length > 0) {
        await menuDao.setRoleMenus(role.id, initialMenuIds);
        invalidateButtonGrants();
      }
      await audit(request, 'ROLE_CREATE', {
        targetId: role.id,
        targetName: payload.name,
        roleCode: payload.code,
        appId: payload.appId || 'GLOBAL',
        rankLevel: payload.rankLevel ?? 1,
        dataScope: payload.dataScope ?? 5,
        permissionCount: (payload.permissions || []).length,
        menuCount: initialMenuIds.length
      });
      return reply.result.success('创建成功', { id: role.id });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminRoleUpdate',
    alias: '编辑角色',
    method: 'PUT',
    url: '/roles/:id',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.ROLE.UPDATE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 50 },
          rankLevel: { type: 'integer', minimum: 0, maximum: 99 },
          description: { type: 'string', maxLength: 255 },
          permissions: { type: 'array', items: { type: 'string' } },
          menuIds: { type: 'array', items: { type: 'integer', minimum: 1 } },
          dataScope: { type: 'integer', enum: [1, 2, 3, 4, 5] },
          deptIds: { type: 'array', items: { type: 'integer', minimum: 1 } },
          dataAppIds: { type: 'array', items: { type: 'string', maxLength: 64 } }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const role = await roleDao.findById(request.params.id);
      if (!role) throw new Error('NOT_FOUND:角色不存在');

      /**
       * 内置角色的 **权限码不可改**（编码不可改由 schema 保证：body 里没有 code）。
       *
       * 为什么不只是「提示一下」：内置角色的 policy 是代码里 `defineRoles` 声明的，
       * 运行时改库会与代码漂移（下次启动也不会回滚）；更要紧的是把 superadmin 的
       * `admin:*` 删掉，保存瞬间自己就失去全部权限，**没有任何其他账号能救**，
       * 只能直连数据库改 policy。name / description / rankLevel 仍可改。
       */
      if (isProtectedRoleCode(role.code) && request.body.permissions !== undefined) {
        throw new Error('BUILTIN_PROTECTED:内置角色的权限码不可修改');
      }

      /*
       * 超管的**职级**同样锁死，理由与上面那条同源：防自锁。
       *
       * 职级是「能不能动这个角色」的闸（下方 `> myRank`、列表里的 `manageable`）。
       * 把 superadmin 从 99 降下来，它立刻失去编辑所有高职级角色的资格 ——
       * 而它往往就是唯一持有 `admin:role:update` 的账号，等于把自己关在门外，
       * 只能直连数据库改回来。名称 / 描述 / 数据范围仍可维护，锁的只是这一个数。
       *
       * 只判「值真的变了」：表单回传原值不该被拒（编辑弹窗会连未改字段一起提交）。
       */
      if (
        isRankLockedRole(role.code) &&
        request.body.rankLevel !== undefined &&
        Number(request.body.rankLevel) !== Number(role.rank_level)
      ) {
        throw new Error('BUILTIN_PROTECTED:超级管理员的职级不可修改');
      }

      /*
       * 三个前置判据合成一处（应用域 + 职级 + 超管角色），与列表里的 `manageable` 同源。
       *
       * 🔴 职级判据是**严格低于**（`rank >= maxRank` 就拒）：同级角色不该互相编辑。
       *    原来这里手写 `> myRank`，比列表的 `manageable`（`<`）松一档 ——
       *    界面已经置灰的按钮，接口其实还能调通。
       */
      const actor = await getActorScope(request.state.user?.userId);
      assertCanManageRole(
        actor,
        { id: role.id, isSuper: isRankLockedRole(role.code), appId: role.app_id, rank: Number(role.rank_level) },
        '编辑'
      );
      /*
       * 新职级同样必须严格低于自己。只判「值真的变了」—— 编辑弹窗会连未改字段一起回传，
       * 回传原值不该被拒（否则连改个名字都做不到）。豁免逻辑在 `assertRankChangeAllowed` 里，
       * 路由只调用、不自己写比较。
       */
      assertRankChangeAllowed(request.body.rankLevel, role.rank_level, actor);

      const { menuIds, ...payload } = request.body;
      // 档位限制同样作用于编辑：管理员可以把一个普通角色的范围改成全部，这里必须拦住
      assertScopeConfigurable(role.code, payload.dataScope);

      /*
       * 权限码的「前 / 后 / 差」只算一次：授予上限要 added，审计要 added + removed。
       *
       * 🔴 上限只判 added。表单保存时会连**原有码一起提交**，如果对整份清单判，
       *    一个只持有部分码的操作员连"给角色改名"都会被拒（角色里本来就有他够不着的码），
       *    护栏就成了路障。删码不设上限：那不会提权，且受职级闸与本条审计约束。
       */
      const beforeCodes = extractPermissions(role.policy);
      const afterCodes = Array.isArray(payload.permissions) ? Array.from(new Set(payload.permissions)) : null;
      const addedCodes = afterCodes ? afterCodes.filter(code => !beforeCodes.includes(code)) : [];
      const removedCodes = afterCodes ? beforeCodes.filter(code => !afterCodes.includes(code)) : [];

      assertCanGrantCodes(request.state.user, addedCodes);

      await roleDao.update(role.id, payload);
      if (Array.isArray(menuIds)) {
        await menuDao.setRoleMenus(role.id, menuIds);
        // 菜单授权变了 → 按钮闸的缓存必须立刻失效，否则"刚取消勾选却还能调接口"最多持续 TTL
        invalidateButtonGrants();
      }

      /*
       * 审计：**只记真实变化**。每次保存都写一条会把日志淹掉（表单会全量回传），
       * 而"授权被扩到 admin:*"这种事故恰恰要在成百条"保存成功"里被一眼找到。
       */
      if (addedCodes.length > 0 || removedCodes.length > 0) {
        await audit(request, 'PERMISSION_CHANGE', {
          roleId: role.id,
          roleCode: role.code,
          roleName: role.name,
          appId: role.app_id,
          added: addedCodes,
          removed: removedCodes
        });
      }
      /*
       * 资料变更留痕
       *
       * 权限码变化有 PERMISSION_CHANGE 兜着，但「改名」「调职级」原来一条不记 ——
       * 而职级决定这个人能管谁，本身就是授权效果的一部分。
       */
      const roleChanges = [];
      if (payload.name !== undefined && String(payload.name) !== String(role.name)) {
        roleChanges.push({ field: 'name', from: role.name, to: payload.name });
      }
      if (payload.rankLevel !== undefined && Number(payload.rankLevel) !== Number(role.rank_level)) {
        roleChanges.push({ field: 'rankLevel', from: role.rank_level, to: payload.rankLevel });
      }
      if (roleChanges.length > 0) {
        await audit(request, 'ROLE_UPDATE', {
          targetId: role.id,
          targetName: role.name,
          roleCode: role.code,
          appId: role.app_id,
          changes: roleChanges
        });
      }
      return reply.result.success('保存成功', null);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminRoleRemove',
    alias: '删除角色',
    method: 'DELETE',
    url: '/roles/:id',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.ROLE.DELETE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: withFail(async (request, reply) => {
      const role = await roleDao.findById(request.params.id);
      if (!role) throw new Error('NOT_FOUND:角色不存在');
      if (isProtectedRoleCode(role.code)) throw new Error('BUILTIN_PROTECTED:内置角色不可删除');

      // 与编辑同一套判据（应用域 + 职级严格低于自己 + 超管角色只有超管能动）
      const actor = await getActorScope(request.state.user?.userId);
      assertCanManageRole(
        actor,
        { id: role.id, isSuper: isRankLockedRole(role.code), appId: role.app_id, rank: Number(role.rank_level) },
        '删除'
      );

      await roleDao.remove(role.id);
      /*
       * 删除角色留痕
       *
       * 角色一删，它授出去的所有权限同时消失 —— 受影响的人是谁、原本有哪些码，
       * 事后只能从这条日志里重建。原来这里什么都没记。
       */
      await audit(request, 'ROLE_DELETE', {
        targetId: role.id,
        targetName: role.name,
        roleCode: role.code,
        appId: role.app_id,
        rankLevel: role.rank_level
      });
      // 角色没了，它授出去的按钮也一并失效 —— 缓存里可能还留着"该角色曾授权"快照
      invalidateButtonGrants();
      return reply.result.success('删除成功', null);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminRoleMenus',
    alias: '角色菜单授权',
    method: 'GET',
    url: '/roles/:id/menus',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.ROLE.READ,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: withFail(async (request, reply) => {
      const menuIds = await menuDao.getRoleMenuIds(request.params.id);
      return reply.result.success('获取成功', { menuIds });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminRoleSetMenus',
    alias: '保存角色菜单授权',
    method: 'PUT',
    url: '/roles/:id/menus',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.ROLE.UPDATE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: {
        type: 'object',
        required: ['menuIds'],
        properties: { menuIds: { type: 'array', items: { type: 'integer', minimum: 1 } } }
      }
    },
    handler: withFail(async (request, reply) => {
      const role = await roleDao.findById(request.params.id);
      if (!role) throw new Error('NOT_FOUND:角色不存在');
      /*
       * 只有超管锁菜单，**不能**用 `isProtectedRoleCode`：
       * 那个判据覆盖了全部"由代码声明"的角色（本仓几乎每个角色都是），拿它锁菜单
       * 等于矩阵里一列都点不动 —— 菜单可见性是运行期数据，声明过角色 ≠ 菜单不能调。
       * 超管必须锁：policy 是 `admin:*` 全量，勾掉菜单它自己就没后台入口了。
       */
      if (role.code === MENU_LOCKED_CODE) {
        throw new Error('BUILTIN_PROTECTED:超级管理员的菜单固定为全部，不可修改');
      }
      // 菜单授权同样是"改这个角色"：自己所属的角色不可改（与编辑同一判据）
      const actor = await getActorScope(request.state.user?.userId);
      const block = roleManageBlock(actor, {
        id: role.id,
        isSuper: false, // 超管在上面已被 MENU_LOCKED_CODE 拦下，这里只看自身/应用域/职级
        appId: role.app_id,
        rank: Number(role.rank_level)
      });
      if (block) throw new Error(`FORBIDDEN:不能修改该角色的菜单授权 —— ${block}`);
      const count = await menuDao.setRoleMenus(role.id, request.body.menuIds);
      /*
       * 🔴 必须立刻失效按钮授权缓存：这条保存正是"关掉某个按钮"的动作，而守卫每次判定
       * 都会问一次缓存过的授权 —— 不清就要等 TTL 到期，期间"已经取消勾选却还能调接口"。
       */
      invalidateButtonGrants();
      return reply.result.success('授权已保存', { count });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminPermissionGraph',
    alias: '权限关系图',
    method: 'GET',
    url: '/permissions/graph',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.ROLE.READ,
    handler: withFail(async (request, reply) => {
      const permissions = request.state.user?.permissions;
      const canSeeUsers = hasPermissionLike(permissions, 'admin:user:read');
      // 关系图/矩阵同列表口径：只画当前已注册应用的角色，已卸载应用不再出现
      const data = await roleDao.graph(canSeeUsers, ['GLOBAL', ...listAppIds()]);
      return reply.result.success('获取成功', data);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminPermissionCatalog',
    alias: '权限码目录',
    method: 'GET',
    url: '/permissions/catalog',
    requireLogin: true,
    requirePermission: ADMIN_PERMISSIONS.ROLE.READ,
    handler: withFail(async (request, reply) => {
      return reply.result.success('获取成功', roleDao.permissionCatalog());
    })
  });
}

export default registerRoleRoutes;

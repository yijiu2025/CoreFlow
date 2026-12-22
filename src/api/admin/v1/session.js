/**
 * Console 会话与路由接口
 *
 * GET  /admin/v1/session/me        —— 当前用户 + 角色 + 权限码 + 部门
 * GET  /admin/v1/session/routes    —— 当前用户可见菜单树
 * PUT  /admin/v1/session/password  —— 修改本人密码
 * POST /admin/v1/session/logout    —— 退出登录（销毁会话 + 清 Cookie）
 *
 * 登录本身不在这里：走 oauth21 `/mini-login` iframe → `/api/auth/v1/bind-session` 换 Cookie，
 * 本模块只消费已建立的会话（`request.state.user`）。
 *
 * @author yijiu2025
 * @since 2026-11-09
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import {
  clearAuthCookies,
  destroySession,
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  logAuditEvent
} from '../../../framework/security/auth/index.js';
import { emailDao } from '../../../framework/security/verify/email/index.js';
import { clientContext, sessionIdFromRequest } from '../../../framework/security/verify/context.js';
import { getStore } from '../../../framework/persistence/redis/index.js';
import menuDao from '../../../app/admin/dao/menu.dao.js';
import userDao from '../../../app/admin/dao/user.dao.js';
import roleDao from '../../../app/admin/dao/role.dao.js';
import deptDao from '../../../app/admin/dao/dept.dao.js';
import profileDao from '../../../app/admin/dao/profile.dao.js';
import { effectiveCodes } from '../../../app/admin/services/button-grant.service.js';
import { getAccessPolicy, matchesAccessPolicy } from '../../../framework/security/auth/permission/app-access.js';
import { withFail } from '../../../app/admin/utils/respond.js';
import avatarService from '../../../app/admin/services/avatar.service.js';
import { hasPermissionLike } from '../../../app/admin/utils/permissions.js';
import { isSelfServicePage, isSelfServiceDir } from '../../../app/admin/services/menu-visibility.service.js';

/*
 * 两套判据，**不要混用**（混用就是 2026-11-22 那次"超管也看不到菜单"的成因）：
 *   · 能不能进后台 → `getAccessPolicy('admin')` + `matchesAccessPolicy`，与登录闸门同源；
 *   · 菜单可见不可见 → 角色→菜单显式授权（`isMenuExempt` 只认 `superadmin` / `*`）。
 * `admin:*` 属于第二套里的**非**豁免项：它代表接口与按钮全放行，不代表菜单全可见。
 */

async function registerSessionRoutes(fastify) {
  registerGroupMetadata({
    name: 'adminSession',
    alias: '管理后台会话',
    description: '当前用户信息、可见菜单、修改密码、退出登录',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  /**
   * 归一化偏好对象
   *
   * 🔴 踩过的坑：`raw: true` 读 JSON 列时拿到的是**字符串**，直接 `{ ...value }`
   *    会把字符摊成 `{0:'{',1:'"',…}` 写回库里 —— 一个坏掉的偏好就这么产生了。
   *    这里把三种历史形态都收敛成纯对象：字符串 / 数字键对象（脏数据）/ 正常对象。
   *
   * @param {unknown} value 原始值
   * @returns {Record<string, unknown>} 干净的偏好对象
   */
  function normalizePrefs(value) {
    let doc = value;
    if (typeof doc === 'string') {
      try {
        doc = JSON.parse(doc);
      } catch {
        return {};
      }
    }
    /*
     * 数字键 = 字符串被展开后的脏数据（`{ ...'{"accent":"teal"}' }`）。
     * 拼回去再解析；这种坏死可能叠了不止一层，所以最多剥三层，
     * 仍剥不干净就丢弃 —— 返回 `{0:'{',…}` 这种对象比返回空对象更糟。
     */
    for (let depth = 0; depth < 3; depth += 1) {
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return {};
      const keys = Object.keys(doc);
      if (keys.length === 0) return doc;
      if (!keys.every(key => /^\d+$/.test(key))) return doc;
      try {
        doc = JSON.parse(Object.values(doc).join(''));
      } catch {
        return {};
      }
    }
    return {};
  }

  /**
   * 读取某用户在后台管理里的个人资料（昵称 / 头像 / 偏好）
   *
   * 这张表**只属于 admin 后台**（`admin_user_profile`）。全局身份仍在 `user_user`，
   * 这里的字段为空时由调用方回落到全局值。
   *
   * @param {number} userId 用户内部 ID
   * @returns {Promise<{nickname: string, avatar: string, preferences: object}>} 个人资料
   */
  async function readConsoleProfile(userId) {
    const empty = { nickname: '', avatar: '', preferences: {} };
    if (!userId) return empty;
    const row = await profileDao.find(userId);
    return {
      nickname: row?.nickname || '',
      avatar: row?.avatar || '',
      preferences: normalizePrefs(row?.preferences)
    };
  }

  registerSecureRoute(fastify, {
    name: 'adminMe',
    alias: '当前用户',
    method: 'GET',
    url: '/session/me',
    requireLogin: true,
    /* 保护性接口：会话与菜单关掉后后台整页不可用 */
    critical: true,
    handler: withFail(async (request, reply) => {
      const user = request.state.user || {};

      /*
       * 🔴 兜底闸门：登录时已由 `bind-session` 判过准入（`app/admin/config.js` 的
       *    `access`），但会话建立之后角色仍可能被撤销 —— 权限每请求实时解析，
       *    这里再判一次，撤销后下一次刷新就进不来，而不是看到一片 403 的空壳。
       *
       * 🔴 判据必须读**同一份配置**（`getAccessPolicy`），不能在这里写死 `admin:*`：
       *    曾经两处各写一份，于是"只授了 `notice:*` 的通知管理员"能登录、却被这里
       *    判成无权限，通知中心对他们等于不存在。规则只有一份才不会分叉。
       */
      const permissionCodes = await effectiveCodes(user);
      const accessPolicy = getAccessPolicy('admin');
      const verdict = matchesAccessPolicy(accessPolicy, {
        codes: permissionCodes,
        roles: user.roles || [],
        /*
         * `requireLogin: true` 已经挡住匿名请求，能走到这里是"确实登录了"。
         * 把它显式传下去，`access.selfService` 才有判据 —— 少传这一项的表现是
         * "配置开了自助区、登录仍然 403"，而且只在没有管理角色的账号上复现。
         */
        authenticated: Boolean(user.sub)
      });
      if (!verdict.allowed) return reply.result.forbidden(accessPolicy.denyMessage);

      const row = await userDao.findByUid(user.uid, ['id', 'uid', 'username', 'email', 'avatar', 'status', 'dept_id']);
      // 部门名单独查：不给 User 模型挂 console 域的关联，避免两个 app 的模型耦合
      const dept = row?.dept_id ? await deptDao.findById(row.dept_id) : null;
      // 是否已有密码凭证：前端据此决定是否展示「当前密码」输入框（验证码账号首次设密码）
      const passwordIdentity = await userDao.findPasswordIdentity(row?.id || user.userId);

      /*
       * 权限码：**只下发一份"最终生效"的清单**，不在前端拼语义
       *
       * 早先这里发三个东西（policy 的 allows + 全站按钮码 + 该用户被授的按钮码），
       * 让前端自己算"按钮码还要被菜单授权命中"。问题是同一套判定写了两遍（前端 / 守卫），
       * 一旦有一边改动就会分叉：按钮看得见、点了 403，或者按钮没了、接口其实通着。
       *
       * 现在减法在**下发前**做完（`effectiveCodes`：把"角色有码但按钮没授权/停用"的码摘掉），
       * 前端只拿到一份码表，`hasPermission` 就是一次匹配。守卫那边读的是同一份口径
       * （`resolveButtonGate`），所以两边永远同进同退。
       */
      const consoleProfile = await readConsoleProfile(row?.id);

      return reply.result.success('获取成功', {
        id: row?.id || user.userId || null,
        uid: user.uid,
        username: row?.username || user.username || '',
        email: row?.email || user.email || '',
        avatar: row?.avatar || user.avatar || '',
        status: row?.status ?? user.status ?? 1,
        deptId: row?.dept_id || null,
        deptName: dept?.name || '',
        /** 是否已设置密码（false = 验证码注册/登录账号，改密页只需邮箱验证码设置新密码） */
        hasPassword: Boolean(passwordIdentity?.credential),
        roles: user.roles || [],
        permissions: permissionCodes,
        /** 本应用的界面偏好（登录后由前端读取以恢复主题色等） */
        preferences: consoleProfile.preferences,
        /** 后台内的展示身份：昵称为空回落到全局 username，头像同理 */
        profile: {
          nickname: consoleProfile.nickname || user.username,
          avatar: consoleProfile.avatar || user.avatar || ''
        }
      });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminRoutes',
    alias: '可见菜单',
    method: 'GET',
    url: '/session/routes',
    requireLogin: true,
    /* 保护性接口：会话与菜单关掉后后台整页不可用 */
    critical: true,
    handler: withFail(async (request, reply) => {
      const user = request.state.user || {};
      /*
       * 已下架的节点不下发。
       *
       * `visible=0` 的语义是"从导航里撤掉"，**优先于授权**：关了显示之后，
       * 有权限的人也不该再看到它 —— 否则这个开关就是假的。
       * 必须在下面两个分支之前做：超管拿的是整棵树，同样要过这一刀。
       */
      const stripHidden = nodes =>
        nodes
          .filter(node => Number(node.visible) !== 0)
          .map(node => ({ ...node, children: stripHidden(node.children || []) }));

      /*
       * 只取 admin 应用的菜单：同一张 `sys_menu` 现在也承载其它应用（firewall 等）的
       * 页面与按钮 —— 全量下发会让管理后台的侧栏里冒出防火墙的导航项，点了还是 404。
       * 别的应用的菜单由它们自己的界面消费。
       */
      const tree = stripHidden(await menuDao.tree({ onlyEnabled: true, appId: 'admin' }));

      /*
       * 🔴 菜单可见性 = 默认拒绝（default deny）
       *
       * 两档判据，按顺序：
       * 1. **豁免账号**：`superadmin` 角色 / 持有 `*` 通配 —— 拿整棵树。只有这两类。
       *    `admin:*` **不算豁免**：它表达的是"接口与按钮全放行"，不是"菜单全可见"。
       *    把菜单当成权限码的副产品，就等于给"新加的页面"默认发一张全员可见的门票 ——
       *    2026-11-22 实际发生：`应用管理`（menu 54）在 `sys_role_menu` 里 0 条授权，
       *    持有 `admin:*` 的账号（admin_admin）却能看见它，测试账号因此以为权限配错了。
       * 2. **其余账号**：只认「角色 → 菜单」显式授权。没授权就没有节点 —— 新建菜单默认
       *    对所有人不可见（包括各应用管理员），必须由超管在角色管理里显式勾选。
       *
       * 「个人设置」不在这条规则之外：它同样由角色授权决定，默认值是"已授权"
       * （迁移 `20261122000010` 给所有角色补了这组，新建角色也会带上），
       * 所以角色管理里那个勾选框**是真的开关** —— 取消后该角色就看不到入口。
       * 唯一的保底是"一条授权都没有的账号"（半开部署的自助准入用户），见
       * 下方 `selfServiceFallback`：不这样的话他们进来会是一片空白。
       */
      const isMenuExempt = user =>
        (user?.roles || []).includes('superadmin') || hasPermissionLike(user?.permissions, '*');

      if (isMenuExempt(user)) {
        return reply.result.success('获取成功', tree);
      }

      const allowed = new Set();
      for (const roleId of await roleDao.findIdsByCodes(user.roles)) {
        for (const id of await menuDao.getRoleMenuIds(roleId)) allowed.add(id);
      }

      /**
       * 是否走自助区**保底**
       *
       * `sys_role_menu` 是白名单，正常情况下它说了算：超级管理员之外的账号，
       * 角色没勾「个人设置」就看不到它 —— 这正是角色管理里那个勾选框应有的效果。
       *
       * 但有一种账号身上**一条授权都没有**：半开部署（`access.selfService`）下
       * 走自助准入进来的用户，他们没有角色、也没有菜单授权，全部按白名单裁完
       * 就是一片空白 —— 那等于"能进来，但什么也点不了"，比拒绝准入更难解释。
       *
       * 所以保底只在这种**极端形态**下生效：一条授权都没有时，至少把自助区还给
       * 他（改自己的密码、看自己的日志）。一旦有了任何授权，一切按授权走。
       *
       * 🔴 不要把它放宽成"没有个人设置授权就补上"：那样勾选框又会变成假的。
       */
      const selfServiceFallback = allowed.size === 0;

      /**
       * 递归裁剪：**没被显式授权就丢弃**，父节点未授权则整枝丢弃
       *
       * 默认拒绝，只有三类例外：
       *   1. 豁免账号（前面已 return：`superadmin` / 持 `*`）；
       *   2. 角色显式授权（`allowed.has(id)`）—— 主路径；
       *   3. 一条授权都没有的账号 → 自助区保底（见 `selfServiceFallback`）。
       *
       * `allowed` 只来自用户**实际持有**的角色，角色编码匹配不上时是空集
       * （`findIdsByCodes` 不会退化成查全部）。
       *
       * 最后一步还要**丢掉空目录**：只授了目录、没授任何子页面时，前端拿到的会是一个
       * 点开后什么都没有的分组（`admin_operator` 的"系统管理"就是这样 —— 授权 16 条里
       * 目录在内、子页面一个没有）。空分组不是"权限不足"的提示，它更像渲染出错了；
       * 目录本身也没有路由，留着没有任何用处。
       *
       * @param {Array<object>} nodes 菜单节点
       * @param {number} [depth=0] 当前层级（0 = 顶级）
       * @returns {Array<object>} 裁剪后的菜单
       */
      const prune = (nodes, depth = 0) =>
        nodes
          .filter(
            node =>
              allowed.has(Number(node.id)) ||
              (selfServiceFallback && (isSelfServicePage(node) || isSelfServiceDir(node, depth)))
          )
          .map(node => ({ ...node, children: prune(node.children || [], depth + 1) }))
          .filter(node => node.type !== 'dir' || node.children.length > 0);

      return reply.result.success('获取成功', prune(tree));
    })
  });

  /*
   * 保存个人偏好（目前只有主题色）
   *
   * 为什么单独开一个 self-service 接口而不是复用 `PUT /users/:id`：
   * 那个接口要 `admin:user:update` 权限、走职级校验 —— 改自己的界面颜色不该要求
   * 管理员权限，也不该被"不能改同级"的规则挡住。这里只认当前会话的 uid。
   *
   * 合并语义（不是覆盖）：只传 `accent` 时不能把将来新增的偏好键抹掉。
   */
  registerSecureRoute(fastify, {
    name: 'adminSavePreferences',
    alias: '保存个人偏好',
    method: 'PUT',
    url: '/session/preferences',
    requireLogin: true,
    /* 保护性接口：会话与菜单关掉后后台整页不可用 */
    critical: true,
    schema: {
      body: {
        type: 'object',
        properties: {
          accent: { type: 'string', minLength: 1, maxLength: 32 },
          /* 外观另四维：配色 / 明暗 / 版式（包）/ 背景。都跟账号走，换设备也一致 */
          theme: { type: 'string', minLength: 1, maxLength: 32 },
          mode: { type: 'string', enum: ['system', 'light', 'dark'] },
          view: { type: 'string', minLength: 1, maxLength: 32 },
          bg: { type: 'string', minLength: 1, maxLength: 32 },
          density: { type: 'string', enum: ['comfy', 'regular', 'compact'] },
          /*
           * 自定义模式的逐令牌覆盖。**对象**而不是扁平键：令牌有 60+ 个，
           * 每个都开一个 schema 属性既写不完也改不动。
           * 值只做长度与类型约束，合法性由前端按令牌清单校验（服务端不认识令牌）。
           */
          overrides: {
            type: 'object',
            maxProperties: 80,
            additionalProperties: { type: 'string', maxLength: 64 }
          }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      const row = await userDao.findByUid(request.state.user?.uid, ['id']);
      if (!row) throw new Error('NOT_FOUND:账号不存在');

      const record = await profileDao.find(row.id);
      // 合并而不是覆盖：只传 accent 时不该把将来新增的偏好键抹掉
      const next = { ...normalizePrefs(record?.preferences) };
      // 逐键合并：只写这次传上来的，其余保持不动（自动保存一次只改一个维度）
      for (const key of ['accent', 'theme', 'mode', 'view', 'bg', 'density']) {
        if (typeof request.body?.[key] === 'string') next[key] = request.body[key];
      }
      /*
       * `overrides` 是**覆盖式**而不是合并式：用户清空某一项后，别的设备必须能跟着还原。
       * 合并的话"删掉的项"永远删不掉 —— 换台电脑又回来了。
       */
      if (
        request.body?.overrides &&
        typeof request.body.overrides === 'object' &&
        !Array.isArray(request.body.overrides)
      ) {
        next.overrides = { ...request.body.overrides };
      }
      await profileDao.patch(row.id, { preferences: next });
      return reply.result.success('已保存', next);
    })
  });

  /*
   * 保存后台内的展示身份（昵称 / 头像）
   *
   * 只影响 console：全局 username / avatar 不动 —— 那是所有应用共享的身份，
   * 用户在这里改的只是"后台里显示成什么"。
   *
   * 传空串 = 清除该字段（回落到全局值）。用 `undefined` 区分"没传"和"清空"，
   * 否则自动保存会每次把未修改的字段也写一遍。
   */
  registerSecureRoute(fastify, {
    name: 'adminSaveProfile',
    alias: '保存后台个人资料',
    method: 'PUT',
    url: '/session/profile',
    requireLogin: true,
    /* 保护性接口：会话与菜单关掉后后台整页不可用 */
    critical: true,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: {
      body: {
        type: 'object',
        properties: {
          nickname: { type: 'string', maxLength: 64 },
          avatar: { type: 'string', maxLength: 255 }
        },
        additionalProperties: false
      }
    },
    handler: withFail(async (request, reply) => {
      const user = await userDao.findByUid(request.state.user?.uid, ['id']);
      if (!user) throw new Error('NOT_FOUND:账号不存在');

      // 「传了才写」：undefined = 没传（自动保存只改一个维度），空串 = 清除
      const fields = {};
      if (typeof request.body?.nickname === 'string') fields.nickname = request.body.nickname.trim() || null;
      if (typeof request.body?.avatar === 'string') fields.avatar = request.body.avatar.trim() || null;
      const record = await profileDao.patch(user.id, fields);

      return reply.result.success('已保存', {
        nickname: record?.nickname || '',
        avatar: record?.avatar || ''
      });
    })
  });

  /*
   * 上传头像（multipart）
   *
   * 走上传而不是"填外链"：外链会随对方站点失效/防盗链变成裂图。
   * 文件落 `public/admin/u/<userId>/`，由静态资源服务直出；文件名由服务端生成，
   * 类型按 MIME 白名单 + 文件头魔数双重校验（见 avatar.service）。
   */
  registerSecureRoute(fastify, {
    name: 'adminUploadAvatar',
    alias: '上传头像',
    method: 'POST',
    url: '/session/avatar',
    requireLogin: true,
    /* 保护性接口：会话与菜单关掉后后台整页不可用 */
    critical: true,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    handler: withFail(async (request, reply) => {
      const file = await request.file();
      if (!file) throw new Error('INVALID_PARAM:没有收到文件');

      const user = await userDao.findByUid(request.state.user?.uid, ['id']);
      if (!user) throw new Error('NOT_FOUND:账号不存在');

      const buffer = await file.toBuffer();
      const { url } = await avatarService.saveAvatar({ userId: user.id, buffer, mimetype: file.mimetype });

      // 上传即生效：省掉"再点一次保存头像"的一步
      await profileDao.patch(user.id, { avatar: url });

      return reply.result.success('已上传', { avatar: url });
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminChangePassword',
    alias: '修改本人密码',
    method: 'PUT',
    url: '/session/password',
    requireLogin: true,
    /* 保护性接口：会话与菜单关掉后后台整页不可用 */
    critical: true,
    schema: {
      body: {
        type: 'object',
        required: ['newPassword'],
        properties: {
          /*
           * 有密码账号必传；验证码注册/从未设过密码的账号可不传（服务端按是否已有
           * 密码凭证判定，仍强制邮箱验证码）。
           */
          oldPassword: { type: 'string', maxLength: 128 },
          newPassword: { type: 'string', minLength: 8, maxLength: 128 },
          /*
           * 邮箱验证码：账号绑了邮箱时**必须**带，否则改密只凭"当前密码"就能完成 ——
           * 密码泄露的场景下那等于没有第二道闸。没绑邮箱的账号由服务端放行（见 handler）。
           */
          emailCode: { type: 'string', maxLength: 12 },
          /** 发码时的图形码标识：邮箱码与它是绑定的（防 A 流程的码被 B 流程复用） */
          captchaKey: { type: 'string', maxLength: 64 }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const user = request.state.user || {};
      const { oldPassword, newPassword, emailCode = '', captchaKey = '' } = request.body;

      const identity = await userDao.findPasswordIdentity(user.userId);
      const hasPassword = Boolean(identity?.credential);

      const row = await userDao.findByUid(user.uid, ['id', 'username', 'email']);
      const boundEmail = row?.email || '';

      /*
       * 两种情况：
       *   · 已有密码 → 必须验旧密码（防会话被借用后直接改密）；
       *   · 从未设过密码（验证码注册/登录的账号）→ 跳过旧密码，但必须有绑定邮箱
       *     并验邮箱码，验证本人后才能首次设置密码。
       */
      if (hasPassword) {
        if (!oldPassword) throw new Error('INVALID_PARAM:请输入当前密码');
        const ok = await verifyPassword(oldPassword, identity.credential);
        if (!ok) throw new Error('INVALID_PARAM:原密码不正确');
      } else if (!boundEmail) {
        throw new Error('INVALID_PARAM:当前账号未设置密码且未绑定邮箱，无法自助设置密码');
      }

      /*
       * 邮箱二次确认
       *
       * 为什么先校邮箱码、再校验强度：强度规则要读 `newPassword`，而"改密成功但没有
       * 第二因子"是更严重的问题 —— 顺序反了会把最强的拒绝理由排在最后，用户按提示
       * 改完密码强度才被通知"验证码错了"，前面那次输入白费。
       *
       * 没绑邮箱的账号（邮箱登录是另开的）不强制：否则这类账号永远改不了密码。
       * 这一点必须由**服务端**读库判断，不能信任前端"我不发 emailCode"就放过。
       */
      if (boundEmail) {
        if (!emailCode) throw new Error('INVALID_PARAM:请输入邮箱验证码');
        try {
          await emailDao.verifyCode(boundEmail, emailCode, getStore('email_code'), {
            ...clientContext(request),
            sessionId: captchaKey || sessionIdFromRequest(request)
          });
        } catch (err) {
          /* 统一成 400 业务错误：VerificationError 的 message 已是中文，直接透传 */
          throw new Error(`INVALID_PARAM:${err.message}`, { cause: err });
        }
      }

      const validation = validatePasswordStrength(newPassword);
      if (!validation.valid) throw new Error(`INVALID_PARAM:${validation.errors[0]}`);

      const hashed = await hashPassword(newPassword);
      if (identity) {
        await userDao.updatePasswordIdentity(identity.id, hashed);
      } else {
        await userDao.createPasswordIdentity(Number(user.userId), boundEmail, hashed);
      }

      /*
       * 改密留痕
       *
       * `details` 里**不放**任何密码字段（不必、也不该落库）。写 `via` 是为了事后能回答
       * "这次改密有没有过第二因子"，而不是只说"某人某时改了密码"。
       */
      await logAuditEvent({
        type: 'PASSWORD_CHANGE',
        userId: Number(user.userId) || null,
        ip: request.ip,
        /* 测试夹具与 M2M 调用可能没有 headers；审计是附属动作，不能因为它把改密打挂 */
        userAgent: request.headers?.['user-agent'] || '',
        appId: 'admin',
        details: {
          via: !hasPassword ? 'email-code-initial' : boundEmail ? 'email-code' : 'password-only',
          emailBound: Boolean(boundEmail),
          initial: !hasPassword
        }
      });

      return reply.result.success(hasPassword ? '密码已更新' : '密码已设置', null);
    })
  });

  registerSecureRoute(fastify, {
    name: 'adminLogout',
    alias: '退出登录',
    method: 'POST',
    url: '/session/logout',
    requireLogin: true,
    /* 保护性接口：会话与菜单关掉后后台整页不可用 */
    critical: true,
    handler: withFail(async (request, reply) => {
      /*
       * 🔴 必须 `destroySession`，不能只 `clearAuthCookies`。
       *
       * 旧实现只清浏览器 cookie，Redis 会话与 `user_sessions` 逆索引原封不动 ——
       * 后果是「点了退出，后台刷新一下又进去了」，而且这台机器在「设备」页一直显示
       * 活跃、并发名额一直被它占着（`checkMaxSessions` 数的就是这个逆索引）。
       * 用户的原话是「退出登录都没完成」，指的就是这件事。
       *
       * 清完会话再清一次 cookie：`destroySession` 只认裸名 `sid` / `sid_r`，
       * 而后台走的是 `cookieScopedByApp` ⇒ 浏览器里只有 `sid_admin`。
       * 两处都调，才能把裸名与分名一并抹掉。
       */
      const user = request.state?.user;
      await destroySession({
        sessionId: user?.sessionId,
        userId: user?.userId,
        appId: user?.appId,
        ip: request.ip,
        reply
      });
      clearAuthCookies(reply, request.cookies);
      return reply.result.success('已退出登录', null);
    })
  });

  /**
   * PUT /session/username —— 修改本人账号名
   *
   * 为什么自助改名要谨慎：账号名是**登录凭据**（用户名登录、找回密码都按它找人），
   * 改错了轻则登不进，重则被人抢注旧名冒充。所以这里三条底线：
   *   1. 字符集收紧（字母/数字开头，可带 . _ -），不给"看起来像别人"的名字留口子；
   *   2. 重名检查在**服务端**做（排除自己后全库唯一）—— 前端的提示只是体验；
   *   3. 改动留痕（from → to），账号名变化必须能被审计回答。
   */
  registerSecureRoute(fastify, {
    name: 'adminChangeUsername',
    alias: '修改本人账号名',
    method: 'PUT',
    url: '/session/username',
    requireLogin: true,
    schema: {
      body: {
        type: 'object',
        required: ['username'],
        properties: {
          username: { type: 'string', minLength: 2, maxLength: 50 }
        }
      }
    },
    handler: withFail(async (request, reply) => {
      const user = request.state.user || {};
      const username = String(request.body.username || '').trim();

      /*
       * 字符集用 Unicode 字母/数字（`\p{L}\p{N}`）而不是 ASCII：库里已存在中文账号名
       * （如「管理员」），注册侧也没禁过 —— 自助改名沿用同一口径，只挡空白与符号。
       */
      if (!/^[\p{L}\p{N}][\p{L}\p{N}._-]{1,49}$/u.test(username)) {
        throw new Error('INVALID_PARAM:账号名 2-50 位，以字母、数字或汉字开头，可带 . _ -');
      }

      const row = await userDao.findByUid(user.uid, ['id', 'username']);
      if (!row) throw new Error('NOT_FOUND:当前会话没有对应用户');

      /* 原值没变就不折腾：幂等，也不产生一条"从 A 改到 A"的日志噪音 */
      if (row.username === username) {
        return reply.result.success('账号名未变化', { username });
      }

      if (await userDao.isUsernameTaken(username, row.id)) {
        throw new Error('DUPLICATE:账号名已被占用');
      }

      await userDao.updateUsername(row.id, username);

      await logAuditEvent({
        type: 'USERNAME_CHANGE',
        userId: Number(user.userId) || null,
        ip: request.ip,
        userAgent: request.headers?.['user-agent'] || '',
        appId: 'admin',
        details: { from: row.username, to: username }
      });

      return reply.result.success('账号名已更新', { username });
    })
  });
}

export default registerSessionRoutes;

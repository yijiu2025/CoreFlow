/**
 * 用户应用数据访问层
 *
 * 提供用户注册、登录认证、信息查询等数据操作能力。
 * 使用 RSA 解密前端传输的密码，通过 scrypt 进行密码哈希存储与验证
 * （历史 bcrypt 哈希继续可校验，并在登录成功时透明升级，见 password-hash.js）。
 * 登录成功后通过 PBAC 计算用户策略并签发 JWT Token。
 *
 * @author yijiu2025
 * @since 2026-07-13
 */
import sequelize from '../../../framework/persistence/db/index.js';
import { getModel } from '../../../framework/persistence/db/index.js';
import { decrypt } from '../../../framework/security/keys/encryption.js';
import { hashPassword } from '../../../framework/security/auth/index.js';
import { log } from '../../../framework/support/log/index.js';
import { validatePasswordStrength } from '../../../framework/security/auth/index.js';
import { maskPhone } from '../../../utils/index.js';
import { kickAllSessions } from '../../../framework/security/auth/index.js';
import TokenDao from '../../oauth21/dao/token.dao.js';

class UserDao {
  /**
   * 检查用户名是否已存在
   * @param {string} username - 用户名
   * @returns {Promise<boolean>} 是否存在
   */
  async checkUsernameExist(username) {
    const isExist = await getModel('User').findOne({
      where: { username }
    });
    return !!isExist;
  }

  /**
   * 检查邮箱是否已存在
   * @param {string} email - 邮箱地址
   * @returns {Promise<boolean>} 是否存在
   */
  async checkEmailExist(email) {
    const isExist = await getModel('User').findOne({ where: { email } });
    return !!isExist;
  }

  /**
   * 创建新用户（公开注册）
   *
   * 校验用户名/邮箱唯一性后，调用 registerUser 完成注册。
   * 公开注册始终使用服务端默认普通角色，忽略客户端提交的角色。
   *
   * @param {import('fastify').FastifyRequest} request - Fastify 请求对象
   * @returns {Promise<object>} 新创建的 User 模型实例
   * @throws {Error} 用户名或邮箱为空、邮箱已存在、默认角色不存在时抛出
   */
  async createUser(request) {
    let { username, email } = request.body;
    if (!username) username = email;
    if (!username) throw new Error('REGISTER_FAILED:用户名或邮箱不能为空');

    if (email && email.trim() !== '') {
      let user = await getModel('User').findOne({ where: { email } });
      if (user) throw new Error('REGISTER_FAILED:邮箱已存在');
    }

    const publicRequest = { ...request, body: { ...request.body, role_ids: [] } };
    return await this.registerUser(publicRequest);
  }

  // 🔴 已删除 getTokens()（2026-11-07 全量审查）：全仓零调用的死代码，且内部引用了
  // 从未定义的 `global.xToken` 与无人配置的 `JWT_SECRET` —— 谁哪天调用它会直接崩，
  // 或签出绕过现行 RS256 密钥体系（framework/keys）的 HS256 token。真实的登录
  // 签发链路在 app/oauth21/services/{login.service,token-issuer.service}.js。

  /**
   * 根据 UID 获取用户详细信息（含关联角色）
   * @param {object} ctx - Fastify 请求上下文（ctx.state.user.uid）
   * @returns {Promise<object|null>} User 模型实例（包含 roles 关联）
   */
  async getInformation(ctx) {
    const { uid } = ctx.state.user;
    return await getModel('User').findOne({
      where: { uid },
      include: [
        {
          model: getModel('Role'),
          as: 'roles',
          through: { attributes: [] }
        }
      ]
    });
  }

  /**
   * 用户注册（事务操作）
   *
   * 在单个数据库事务中完成：
   * 1. 创建 User 基础信息
   * 2. 创建 UserIdentity 密码凭证
   * 3. 分配指定角色或默认 user_normal 普通角色
   *
   * @param {import('fastify').FastifyRequest} request - Fastify 请求对象（需包含 body.email, body.password, body.username?, body.role_ids?）
   * @returns {Promise<object>} 新创建的 User 模型实例
   * @throws {Error} 密码复杂度不足时抛出 REGISTER_FAILED
   */
  async registerUser(request) {
    const { email, password: encryptedPassword, role_ids, kid } = request.body;
    let { username } = request.body;
    if (!username) username = email;

    const password = await decrypt(encryptedPassword, kid);

    // 密码复杂度校验
    const validation = validatePasswordStrength(password);
    if (!validation.valid) {
      throw new Error(`REGISTER_FAILED:${validation.errors[0]}`);
    }

    // ⚠️ 哈希必须在事务**之前**算完：scrypt 是 CPU/内存密集型操作，
    // 放进事务里会白占数据库连接。换线程池后不再阻塞事件循环，但"不长占连接"这点不变。
    const hashedPassword = await hashPassword(password);

    try {
      return await sequelize.transaction(async t => {
        const user = await getModel('User').create({ username, email }, { transaction: t });

        await getModel('UserIdentity').create(
          {
            user_id: user.id,
            identity_type: 'password',
            identifier: email,
            credential: hashedPassword
          },
          { transaction: t }
        );

        const roleIds = role_ids || [];
        if (roleIds.length > 0) {
          // 批量写入：单条 INSERT ... VALUES (...),(...) 取代循环单条 create（原为 N 次往返）
          // UserRole 的软删除钩子只挂在 destroy/restore/update 上，不含 create 类钩子，
          // 故 bulkCreate 与逐条 create 的行为一致（delete_version 走 defaultValue）
          await getModel('UserRole').bulkCreate(
            roleIds.map(rid => ({
              user_id: user.id,
              role_id: rid,
              app_id: 'GLOBAL'
            })),
            { transaction: t }
          );
        } else {
          // 默认普通角色必须按固定编码查询；rank_level=1 对应 user_banned，不能用于注册。
          // 找不到则抛错回滚，避免注册出"有用户无角色"的脏数据（权限为空无法正常使用）。
          const normalRole = await getModel('Role').findOne({
            where: { code: 'user_normal', app_id: 'GLOBAL' },
            transaction: t
          });
          if (!normalRole) {
            throw new Error('REGISTER_FAILED:默认角色未初始化，请联系管理员运行角色同步');
          }
          await getModel('UserRole').create(
            {
              user_id: user.id,
              role_id: normalRole.id,
              app_id: 'GLOBAL'
            },
            { transaction: t }
          );
        }

        return user;
      });
    } catch (err) {
      // L4：并发注册同 email，预检过了但事务内 create 撞唯一索引
      // 转 400 业务错误，避免抛 500 + 暴露 DB 错误细节
      const isUniqueViolation = err?.name === 'SequelizeUniqueConstraintError' || err?.parent?.code === 'ER_DUP_ENTRY';
      if (isUniqueViolation) {
        // 保留原始错误为 cause：对外只暴露业务语义（不把 DB 错误细节透给调用方），
        // 但日志里仍需能看到真实的唯一索引冲突细节
        throw new Error('REGISTER_FAILED:邮箱已存在', { cause: err });
      }
      throw err;
    }
  }

  /**
   * 重置用户密码（忘记密码/找回密码）
   *
   * 流程：
   * 1. 按 email 查 UserIdentity（identity_type=password）
   * 2. RSA 解密新密码 + 复杂度校验
   * 3. scrypt 重新哈希 + 更新 credential
   * 4. 【安全】撤销该用户所有既有凭证（Session/Refresh/OAuth），防止旧凭证继续可用
   *
   * @param {string} email 邮箱
   * @param {string} encryptedPassword RSA 加密的新密码密文
   * @param {string} [kid] 密钥 ID
   * @returns {Promise<boolean>} 是否重置成功
   * @throws {Error} 用户不存在/复杂度不足时抛 RESET_FAILED
   */
  async updatePassword(email, encryptedPassword, kid) {
    if (!email || !encryptedPassword) {
      throw new Error('RESET_FAILED:邮箱和新密码不能为空');
    }

    // 先按邮箱找账号本身：验证码注册/从未设过密码的账号没有 password 凭证行，
    // 找回/首次设置密码应当允许补建凭证，而不是把它当成「未注册」。
    const user = await getModel('User').findOne({ where: { email } });
    if (!user) {
      throw new Error('RESET_FAILED:该邮箱未注册或不可重置');
    }
    if (user.status === 0 || user.status === '0') {
      throw new Error('RESET_FAILED:账号已被禁用，不可重置密码');
    }

    const identity = await getModel('UserIdentity').findOne({
      where: { identifier: email, identity_type: 'password' }
    });

    const password = await decrypt(encryptedPassword, kid);
    const validation = validatePasswordStrength(password);
    if (!validation.valid) {
      throw new Error(`RESET_FAILED:${validation.errors[0]}`);
    }

    const hashed = await hashPassword(password);
    if (identity) {
      identity.credential = hashed;
      await identity.save();
    } else {
      await getModel('UserIdentity').create({
        user_id: user.id,
        identity_type: 'password',
        identifier: email,
        credential: hashed
      });
    }

    // 【安全】密码更新成功后，撤销该用户所有既有凭证
    // 防止攻击者使用旧 Session/Refresh/OAuth Token 继续访问
    const userId = user.id;
    const uid = user.uid;

    const revocationErrors = [];

    try {
      await kickAllSessions(userId);
      log.info(`[UserDao] 密码重置后已撤销用户所有 Session: userId=${userId}`);
    } catch (err) {
      revocationErrors.push(err);
      log.error(`[UserDao] 密码重置后撤销 Session 失败: userId=${userId}, error=${err.message}`, err);
    }

    try {
      await TokenDao.revokeAllForUser(uid);
      log.info(`[UserDao] 密码重置后已撤销用户所有 OAuth Token: uid=${uid}`);
    } catch (err) {
      revocationErrors.push(err);
      log.error(`[UserDao] 密码重置后撤销 OAuth Token 失败: uid=${uid}, error=${err.message}`, err);
    }

    if (revocationErrors.length > 0) {
      throw new Error('RESET_FAILED:密码已更新，但旧凭证撤销未完成，请重试或联系管理员');
    }

    return true;
  }

  /**
   * 根据用户 UID 查找用户（适配后返回）
   * 形状契约与 oauth21/user.dao.js 一致：id = 数字主键、uid = UUID
   * （历史 id: user.uid 劫持已修正，见 user-dao-shape.test.js）
   * @param {string} uid 用户唯一标识 (UUID)
   * @returns {Promise<object|null>} 适配后的用户数据或 null
   */
  async findById(uid) {
    const User = getModel('User');
    if (!User) return null;
    const user = await User.findOne({ where: { uid } });
    return user
      ? {
          id: user.id,
          uid: user.uid,
          username: user.username,
          email: user.email,
          name: user.username,
          avatar: user.avatar,
          status: user.status
        }
      : null;
  }

  /**
   * 按数字主键查找认证所需的账号快照
   *
   * 与 `findById(uid)` 的区别：那个按 UUID 查（对外入口都拿 uid），本方法按主键查 ——
   * 个人访问令牌表里存的是数字 `user_id`，再绕一层 uid 只是多一次转换的机会。
   *
   * 只取认证要用的列：密码哈希、手机号之类的字段不该出现在"每个请求都会走"的路径上。
   *
   * @param {number} id 用户数字主键
   * @returns {Promise<object|null>} `{ id, uid, username, email, avatar, status }`
   */
  async findAuthById(id) {
    const userId = Number(id);
    if (!Number.isInteger(userId) || userId <= 0) return null;
    const User = getModel('User');
    if (!User) return null;
    const user = await User.findByPk(userId, { attributes: ['id', 'uid', 'username', 'email', 'avatar', 'status'] });
    return user
      ? {
          id: Number(user.id),
          uid: user.uid,
          username: user.username,
          email: user.email,
          name: user.username,
          avatar: user.avatar,
          status: user.status
        }
      : null;
  }

  /**
   * 按数字主键只取用户名
   *
   * 用途：注销通知等「只要一个展示名」的场景。`findAuthById` 也能拿到 username，
   * 但它连 email / avatar / status 一起取 —— 那些列在这种路径上没有意义，
   * 且它的注释明确写着「供认证用」，语义被复用到别处会让后来的人不敢动它。
   *
   * @param {number} id 用户数字主键
   * @returns {Promise<string>} 用户名，用户不存在返回空串
   */
  async findUsername(id) {
    const userId = Number(id);
    if (!Number.isInteger(userId) || userId <= 0) return '';
    const User = getModel('User');
    if (!User) return '';
    const user = await User.findByPk(userId, { attributes: ['username'] });
    return user?.username || '';
  }

  /**
   * 生成唯一的 personal_id（格式 pose_craft_ + 8位字母数字）
   *
   * 碰撞时递归重试，最多 10 次，极端情况用时间戳后缀兜底。
   * @param {number} [attempt=0] - 当前重试次数
   * @returns {Promise<string>} 唯一的 personal_id
   */
  async generateUniquePersonalId(attempt = 0) {
    if (attempt >= 10) {
      return `pose_craft_${Date.now().toString(36)}`;
    }
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let suffix = '';
    for (let i = 0; i < 8; i++) {
      suffix += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const candidate = `pose_craft_${suffix}`;
    const existing = await getModel('User').findOne({
      where: { personal_id: candidate },
      attributes: ['id']
    });
    if (existing) {
      return this.generateUniquePersonalId(attempt + 1);
    }
    return candidate;
  }

  /**
   * 获取用户基础资料（含全新用户默认资料初始化 + 手机号脱敏）
   *
   * 全新用户（无 bio 且无 personal_id）在此初始化个人中心基础资料。
   * 手机号仅返回掩码格式，明文不暴露。
   * @param {number} userId - 用户内部 id
   * @returns {Promise<object|null>} 资料对象或 null（用户不存在）
   */
  async getProfile(userId) {
    const User = getModel('User');
    let user = await User.findOne({ where: { id: userId } });
    if (!user) return null;

    // 全新用户初始化默认资料
    if (!user.bio && !user.personal_id) {
      await user.update({
        gender: 1,
        age: 27,
        city: '甘肃 · 庆阳',
        bio: '✈️已飞0个国家❗️\n梦想是环游世界🌍\n中国留子👧\n个人存款0.000000千万💵\n人生是干饭💤\n梦游国家40+ | 我命由我不由天🌚\n火锅品鉴师🍪 | 5G冲浪达人🏄\npdd资深买手🛍️ | 草莓🍓狂热粉丝\n雅思托福没考📚 清华北大没考📖\n国家级证件持有者(身份证)💳',
        personal_id: await this.generateUniquePersonalId()
      });
      user = await User.findOne({ where: { id: userId } });
    }

    return {
      uid: user.uid,
      username: user.username,
      avatar: user.avatar,
      email: user.email,
      phone: user.phone ? maskPhone(user.phone) : null,
      gender: user.gender,
      age: user.age,
      city: user.city,
      bio: user.bio,
      personal_id: user.personal_id
    };
  }

  /**
   * 更新用户头像，返回旧头像 URL（供调用方清理旧文件）
   * @param {number} userId - 用户内部 id
   * @param {string} newUrl - 新头像 URL
   * @returns {Promise<string|null>} 旧头像 URL 或 null（用户不存在）
   */
  async updateAvatar(userId, newUrl) {
    const User = getModel('User');
    const user = await User.findOne({ where: { id: userId } });
    if (!user) return null;
    const oldAvatar = user.avatar;
    user.avatar = newUrl;
    await user.save();
    return oldAvatar;
  }

  /**
   * 更新用户基础资料（仅允许指定字段，防注入）
   * @param {number} userId - 用户内部 id
   * @param {object} data - 待更新字段（username/avatar/gender/age/city/bio/personal_id）
   * @returns {Promise<object|null>} 更新后资料或 null（用户不存在）
   */
  async updateProfile(userId, data) {
    const User = getModel('User');
    const user = await User.findOne({ where: { id: userId } });
    if (!user) return null;

    // username 是展示昵称（user_user.username 非唯一列），但 OAuth 登录支持按
    // username 查找 —— 只做类型与长度约束（对齐 DB 列 STRING(50)），不放开任意长度。
    if (data.username !== undefined) {
      const username = String(data.username ?? '').trim();
      if (!username || username.length > 50) {
        const err = new Error('用户名需为 1-50 个字符');
        err.statusCode = 400;
        throw err;
      }
      data = { ...data, username };
    }

    const allowedFields = ['username', 'avatar', 'gender', 'age', 'city', 'bio', 'personal_id'];
    const updateData = {};
    for (const k of allowedFields) {
      if (data[k] !== undefined) updateData[k] = data[k];
    }
    await user.update(updateData);

    return {
      id: user.id,
      username: user.username,
      avatar: user.avatar,
      gender: user.gender,
      age: user.age,
      city: user.city,
      bio: user.bio,
      personal_id: user.personal_id
    };
  }
}

const userDao = new UserDao();

export default userDao;

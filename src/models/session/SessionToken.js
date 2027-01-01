const defineSessionToken = (sequelize, DataTypes) => {
  const SessionToken = sequelize.define(
    'SessionToken',
    {
      id: {
        type: DataTypes.BIGINT,
        primaryKey: true,
        autoIncrement: true
      },
      user_id: {
        type: DataTypes.BIGINT,
        allowNull: false,
        comment: '用户内部ID'
      },
      app_id: {
        type: DataTypes.STRING(64),
        allowNull: false,
        comment: '所属应用ID'
      },
      device_id: {
        type: DataTypes.STRING(100),
        comment: '设备唯一标识 (cookie 里的稳定设备码，跨账号共用)'
      },
      device_id_original: {
        type: DataTypes.STRING(100),
        allowNull: true,
        comment: '设备链首次登录的原始设备 ID（写入后永不更新，审计/恢复兜底用）'
      },
      family_id: {
        type: DataTypes.STRING(64),
        allowNull: true,
        comment: '登录链（family）标识：同一次登录轮转产生的所有凭证同族，盗用后整链吊销'
      },
      device_fingerprint: {
        type: DataTypes.STRING(128),
        allowNull: true,
        comment: '复合设备指纹（device_id + UA + uid 等计算，访问时比对检测风险）'
      },
      /**
       * 凭证唯一标识符 (jti / SHA-256 哈希值)
       * 安全加固：不存储明文的无状态 JWT，防止数据库泄露导致免检令牌直接曝光。
       * 存储 JWT 的唯一标识符 (jti) 或其 SHA-256 哈希值，用于吊销、黑名单比对或单端单点登录拦截。
       */
      token: {
        type: DataTypes.STRING(64),
        allowNull: false,
        comment: '凭证唯一标识符 (存储 JWT 的 jti 或 SHA-256 签名值，防明文泄露)'
      },
      ip: {
        type: DataTypes.STRING(50)
      },
      location: {
        type: DataTypes.STRING(255)
      },
      user_agent: {
        type: DataTypes.TEXT
      },
      last_active: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
      },
      revoked: {
        type: DataTypes.BOOLEAN,
        defaultValue: false,
        comment: '是否已吊销'
      },
      /** 是否记住我（长期登录）：true=30d 长期会话，false=30min 短期会话 */
      remember_me: {
        type: DataTypes.BOOLEAN,
        defaultValue: false,
        allowNull: false,
        comment: '是否记住我（长期登录）：true=30d 长期会话，false=30min 短期会话'
      },
      /** 最近一次写入该设备行的登录来源：web / model-service / model-admin（旧行为 NULL，读侧按 web） */
      login_client: {
        type: DataTypes.STRING(32),
        allowNull: true,
        comment: '最近一次登录来源：web / model-service / model-admin'
      }
    },
    {
      tableName: 'session_tokens',
      timestamps: true,
      indexes: [
        { fields: ['user_id'] },
        { fields: ['app_id'] },
        { fields: ['device_id'] },
        { fields: ['token'], name: 'idx_session_token_identifier' }, // 增加索引，以便黑名单/吊销查询时实现 O(1) 速度
        { fields: ['family_id'], name: 'idx_session_token_family' }, // 登录链整链吊销（revokeFamily DB 兜底）
        // 高频：多端互踢查询；同时是 findOrCreate 的幂等锚点。
        // unique 保证「一台设备在一个应用下只有一行」——没有它 findOrCreate 会退化成
        // 「find → 查不到就 create」，并发时会插出同 key 多行。
        // device_id 为 NULL（无设备会话）不参与唯一性：MySQL 唯一索引允许多个 NULL。
        { fields: ['user_id', 'app_id', 'device_id'], unique: true, name: 'uk_user_app_device' }
      ]
    }
  );

  SessionToken.associate = models => {
    SessionToken.belongsTo(models.UserSession, {
      foreignKey: 'user_id',
      targetKey: 'user_id',
      as: 'globalSession',
      onDelete: 'CASCADE',
      onUpdate: 'CASCADE'
    });

    // 关联 User 表，用于 session 回退查询时加载用户信息
    SessionToken.belongsTo(models.User, {
      foreignKey: 'user_id',
      targetKey: 'id',
      as: 'user',
      onDelete: 'CASCADE',
      onUpdate: 'CASCADE'
    });
  };

  return SessionToken;
};

export default defineSessionToken;

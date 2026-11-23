/**
 * 通知模板模型
 *
 * 一行 = 一个「模板编码 × 语言」的模板，可绑多个渠道（channel 存 JSON 数组）。
 * 约定 `code` 直接复用事件 code（如 `user.created`）。唯一键是 (code, language)：
 * 同一模板编码+语言只有一行，多渠道靠 channel 数组表达 —— 审批/版本/回滚因此
 * 都能按单行 id 操作，不会出现"部分渠道已发布、部分还是草稿"的不一致。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
/**
 * variables 列归一：JSON 列在 ORM 读出层是**字符串**（本项目已知行为，见
 * user-profile.service 对 preferences 的同款处理），历史行里还存过双编码的 '"[]"'
 * （2026-11-22 实测：面板模板页签因此整页白屏 —— 字符串没有 .join）。
 * 这里统一收敛成 string[]，写入路径不受影响（Sequelize JSON 序列化照常）。
 */
function normalizeVariables(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      /* 不是 JSON：按逗号/空白拆 */
      return typeof cur === 'string' ? cur.split(/[,，\s]+/).filter(Boolean) : [];
    }
  }
  return Array.isArray(cur) ? cur.filter(item => typeof item === 'string') : [];
}

/**
 * channel 列归一：列存 JSON 数组字符串（如 `["email","inapp"]`），读出层统一成 string[]，
 * 兼容存量单值（`"email"`）与双编码。与 variableDefs 同款做法：不改列类型，靠 getter/setter。
 * 空/脏值回落到空数组，避免一条脏数据让模板列表白屏。
 */
function normalizeChannels(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    // 存量单值 `email` 不是 JSON：包成数组
    const first = cur.trimStart().charAt(0);
    if (first !== '[' && first !== '{') return cur.trim() ? [cur.trim()] : [];
    try {
      cur = JSON.parse(cur);
    } catch {
      return String(cur).trim() ? [String(cur).trim()] : [];
    }
  }
  if (Array.isArray(cur)) return cur.filter(item => typeof item === 'string' && item.trim());
  if (typeof cur === 'string' && cur.trim()) return [cur.trim()];
  return [];
}

/**
 * variableDefs 列归一：TEXT 列读出是字符串，历史行可能双编码或部分损坏。
 * 读出层只做收敛不抛错 —— 一条脏数据不能让整个模板列表白屏。
 *
 * @param {unknown} value 原始值
 * @returns {Array<{key:string,label:string,description:string,defaultValue:string,required:boolean,example:string}>}
 */
function normalizeVariableDefs(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(cur)) return [];
  const seen = new Set();
  const result = [];
  for (const item of cur) {
    if (!item || typeof item !== 'object') continue;
    const key = String(item.key || '').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push({
      key,
      label: String(item.label || key),
      description: String(item.description || ''),
      defaultValue: String(item.defaultValue ?? ''),
      required: Boolean(item.required),
      example: String(item.example || '')
    });
  }
  return result;
}

const defineNoticeTemplate = (sequelize, DataTypes) => {
  const NoticeTemplate = sequelize.define(
    'NoticeTemplate',
    {
      id: {
        type: DataTypes.BIGINT,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键自增 ID'
      },
      code: {
        type: DataTypes.STRING(64),
        allowNull: false,
        comment: '模板编码（约定与事件 code 一致）'
      },
      name: {
        type: DataTypes.STRING(64),
        allowNull: false,
        comment: '模板名称（管理页展示）'
      },
      channel: {
        type: DataTypes.STRING(255),
        allowNull: false,
        comment: '渠道 id 数组（JSON 字符串）；取值见 app/notice/constants.js',
        get() {
          return normalizeChannels(this.getDataValue('channel'));
        },
        set(value) {
          this.setDataValue('channel', JSON.stringify(normalizeChannels(value)));
        }
      },
      subject: {
        type: DataTypes.STRING(200),
        allowNull: true,
        comment: '标题（邮件主题；其他渠道可留空）'
      },
      body: {
        type: DataTypes.TEXT,
        allowNull: false,
        comment: '正文模板，变量写作 {{name}}'
      },
      format: {
        type: DataTypes.STRING(8),
        allowNull: false,
        defaultValue: 'text',
        comment: '正文格式：text（纯文本/HTML 转义） | markdown（邮件正文安全渲染）'
      },
      variableDefs: {
        type: DataTypes.TEXT,
        allowNull: true,
        comment: '变量定义（JSON 文本）；variables 列保留为 key 数组以兼容存量',
        get() {
          return normalizeVariableDefs(this.getDataValue('variableDefs'));
        },
        set(value) {
          this.setDataValue('variableDefs', JSON.stringify(normalizeVariableDefs(value)));
        }
      },
      variables: {
        type: DataTypes.JSON,
        allowNull: true,
        comment: '声明过的变量名数组（由 variableDefs 的 key 派生，兼容存量）',
        get() {
          // 🔴 读出层归一（见上方 normalizeVariables 注释）：面板列表 .join、
          //    模板更新时的变量校验（analyzeTemplate）都依赖这里是数组。
          //    新行以 variableDefs 为准，旧行只有 variables 时继续走旧解析。
          const defs = normalizeVariableDefs(this.getDataValue('variableDefs'));
          return defs.length ? defs.map(def => def.key) : normalizeVariables(this.getDataValue('variables'));
        }
      },
      enabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        comment: '是否启用（停用后投递会回落到兜底正文）'
      },
      status: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'draft',
        comment: 'draft / pending / published / rejected；只有 published 参与自动匹配'
      },
      language: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'zh-CN',
        comment: '模板语言；同一 code 可有多种语言，每种语言一行、可绑多渠道'
      },
      version: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
        comment: '当前版本号，每次保存自增并写版本快照'
      },
      publishedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'published_at',
        comment: '发布时间'
      },
      submittedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'submitted_at',
        comment: '提交审批时间'
      },
      reviewedBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
        field: 'reviewed_by',
        comment: '审批人用户 id'
      },
      reviewNote: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'review_note',
        comment: '审批意见'
      }
    },
    {
      tableName: 'notice_templates',
      timestamps: true,
      underscored: true,
      indexes: [
        { fields: ['code', 'language'], unique: true, name: 'uk_notice_templates_code_lang' },
        { fields: ['channel'], name: 'idx_notice_templates_channel' }
      ]
    }
  );

  return NoticeTemplate;
};

export default defineNoticeTemplate;

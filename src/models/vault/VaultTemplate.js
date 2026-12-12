/**
 * 藏宝阁内容模板模型（vault_templates）
 *
 * 与 `vault_items.kind` 的关系：`kind`（9 个闭集）决定存储校验与渲染内核；
 * `template`（开放可扩展）是落在该内核之上的输入框架配置（槽位、默认 meta、动态表单、AI 提示词）。
 *
 * JSON 列均在 get/set 归一，防止历史/驱动返回字符串时上层拆包崩掉。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */

/**
 * JSON 数组列归一
 * @param {unknown} value 原始值
 * @returns {Array} 规范化后的数组
 */
function normalizeJsonArray(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return [];
    }
  }
  return Array.isArray(cur) ? cur : [];
}

/**
 * JSON 对象列归一
 * @param {unknown} value 原始值
 * @returns {object} 规范化后的普通对象
 */
function normalizeJsonObject(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return {};
    }
  }
  return cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : {};
}

const defineVaultTemplate = (sequelize, DataTypes) => {
  const VaultTemplate = sequelize.define(
    'VaultTemplate',
    {
      id: {
        type: DataTypes.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键自增 ID'
      },
      code: {
        type: DataTypes.STRING(64),
        allowNull: false,
        comment: '模板唯一编码（小写字母/数字/短横线）'
      },
      kind: {
        type: DataTypes.STRING(24),
        allowNull: false,
        comment: '模板品类标签（开放输入，不再限制 9 类闭集）'
      },
      name: {
        type: DataTypes.STRING(80),
        allowNull: false,
        comment: '模板名称'
      },
      description: {
        type: DataTypes.STRING(500),
        allowNull: true,
        defaultValue: '',
        comment: '模板说明'
      },
      slots: {
        type: DataTypes.JSON,
        allowNull: false,
        comment: '文件与专属字段槽位定义数组',
        get() {
          return normalizeJsonArray(this.getDataValue('slots'));
        },
        set(value) {
          this.setDataValue('slots', normalizeJsonArray(value));
        }
      },
      metaFields: {
        type: DataTypes.JSON,
        allowNull: true,
        field: 'meta_fields',
        comment: '结构化表单字段定义数组',
        get() {
          return normalizeJsonArray(this.getDataValue('metaFields'));
        },
        set(value) {
          this.setDataValue('metaFields', normalizeJsonArray(value));
        }
      },
      defaults: {
        type: DataTypes.JSON,
        allowNull: true,
        comment: '新建内容时的默认预填（tags/visibility/meta）',
        get() {
          return normalizeJsonObject(this.getDataValue('defaults'));
        },
        set(value) {
          this.setDataValue('defaults', normalizeJsonObject(value));
        }
      },
      detailSections: {
        type: DataTypes.JSON,
        allowNull: true,
        field: 'detail_sections',
        comment: '详情页启用的区块清单',
        get() {
          return normalizeJsonArray(this.getDataValue('detailSections'));
        },
        set(value) {
          this.setDataValue('detailSections', normalizeJsonArray(value));
        }
      },
      aiPrompt: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'ai_prompt',
        comment: '给 AI 的生成提示词'
      },
      /**
       * 模板积木编排：固定封面之外的 6 块积木。
       * 缺省 null = 老模板走 slots/detailSections 旧渲染。
       */
      blocks: {
        type: DataTypes.JSON,
        allowNull: true,
        comment: '模板积木编排（6 块积木的开关与配置）',
        get() {
          const value = normalizeJsonArray(this.getDataValue('blocks'));
          return value.length ? value : null;
        },
        set(value) {
          const list = normalizeJsonArray(value);
          this.setDataValue('blocks', list.length ? list : null);
        }
      },
      /** 编辑新增内容的 UI 声明（一个模板带两套 UI） */
      editorUi: {
        type: DataTypes.JSON,
        allowNull: true,
        field: 'editor_ui',
        comment: '编辑新增内容的 UI 声明（layout / codeHtml / options）',
        get() {
          return normalizeJsonObject(this.getDataValue('editorUi'));
        },
        set(value) {
          this.setDataValue('editorUi', normalizeJsonObject(value));
        }
      },
      /** 内容显示的 UI 声明（一个模板带两套 UI） */
      displayUi: {
        type: DataTypes.JSON,
        allowNull: true,
        field: 'display_ui',
        comment: '内容显示的 UI 声明（layout / codeHtml / options）',
        get() {
          return normalizeJsonObject(this.getDataValue('displayUi'));
        },
        set(value) {
          this.setDataValue('displayUi', normalizeJsonObject(value));
        }
      },
      enabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        comment: '是否启用'
      },
      sortOrder: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'sort_order',
        comment: '排序权重（小的在前）'
      },
      createdBy: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'created_by',
        comment: '创建人 user.id'
      },
      updatedBy: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'updated_by',
        comment: '最后修改人 user.id'
      }
    },
    {
      tableName: 'vault_templates',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁内容模板（声明式入库框架与表单配置）',
      indexes: [
        {
          fields: ['code'],
          unique: true,
          name: 'uk_vault_templates_code'
        },
        {
          fields: ['enabled', 'sortOrder'],
          name: 'idx_vault_templates_enabled_sort'
        }
      ]
    }
  );

  return VaultTemplate;
};

export default defineVaultTemplate;

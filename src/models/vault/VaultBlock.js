/**
 * 藏宝阁积木模型（vault_blocks）
 *
 * 积木 = 可独立开发/安装/编辑的内容组件：名字、分组、格式白名单、编辑控件、显示渲染器、
 * 声明式 editor/display 配置、可选代码片段。模板槽位按 block 编码引用，新增展示方式
 * 不再需要改前端代码。
 *
 * JSON 列在 get/set 归一（历史/驱动可能返回字符串）。
 *
 * @author yijiu2025
 * @since 2026-12-11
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

const defineVaultBlock = (sequelize, DataTypes) => {
  const VaultBlock = sequelize.define(
    'VaultBlock',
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
        comment: '积木唯一编码'
      },
      name: {
        type: DataTypes.STRING(80),
        allowNull: false,
        comment: '积木中文名'
      },
      description: {
        type: DataTypes.STRING(500),
        allowNull: true,
        defaultValue: '',
        comment: '积木介绍'
      },
      groupId: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'other',
        field: 'group_id',
        comment: '分组 id'
      },
      accept: {
        type: DataTypes.STRING(500),
        allowNull: true,
        defaultValue: '',
        comment: '文件格式白名单'
      },
      ui: {
        type: DataTypes.STRING(24),
        allowNull: false,
        defaultValue: 'any',
        comment: '编辑控件 id'
      },
      renderer: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'gallery',
        comment: '显示渲染器 id'
      },
      editor: {
        type: DataTypes.JSON,
        allowNull: true,
        comment: '声明式编辑配置',
        get() {
          return normalizeJsonObject(this.getDataValue('editor'));
        },
        set(value) {
          this.setDataValue('editor', normalizeJsonObject(value));
        }
      },
      display: {
        type: DataTypes.JSON,
        allowNull: true,
        comment: '声明式显示配置',
        get() {
          return normalizeJsonObject(this.getDataValue('display'));
        },
        set(value) {
          this.setDataValue('display', normalizeJsonObject(value));
        }
      },
      codeHtml: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'code_html',
        comment: '高级：自定义显示片段'
      },
      version: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
        comment: '积木版本（manifest 声明）'
      },
      protocol: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
        comment: '沙箱消息协议版本'
      },
      source: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'custom',
        comment: '来源：builtin / custom'
      },
      installed: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        comment: '内置积木是否已安装'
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
        comment: '排序权重'
      },
      createdBy: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'created_by',
        comment: '创建人'
      },
      updatedBy: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'updated_by',
        comment: '最后修改人'
      }
    },
    {
      tableName: 'vault_blocks',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁积木注册表',
      indexes: [
        {
          fields: ['code'],
          unique: true,
          name: 'uk_vault_blocks_code'
        },
        {
          fields: ['enabled', 'sortOrder'],
          name: 'idx_vault_blocks_enabled_sort'
        }
      ]
    }
  );

  return VaultBlock;
};

export default defineVaultBlock;

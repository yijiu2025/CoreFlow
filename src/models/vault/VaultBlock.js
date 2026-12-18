/**
 * 藏宝阁积木模型（vault_blocks）—— 定义层
 *
 * 一行 = 一个积木的**数据契约**（不存任何前端展示内容）：
 *   field_schema  = other 的唯一结构真相源（校验 + 前端自动生成表单）
 *   sample_values = 符合 field_schema 的格式参考（AI few-shot + 用户预填）
 *   spec_prompt   = 生成规范·语义段（只写语义，禁内嵌字段/JSON 示例）
 *   file_slots    = 文件槽位声明（不含真实文件）
 *
 * 🔴 前端展示层（Editor/Renderer/display 默认值/codeHtml）不在本表，
 *    在前端积木注册表按 code 对应，见 createDocs/vault-template-block-db-design.md §1.6。
 *
 * JSON 列在 get/set 归一（历史/驱动可能返回字符串）。
 *
 * @author yijiu2025
 * @since 2026-12-13（重构）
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
        comment: '积木编码（小写字母/数字/短横线）'
      },
      name: {
        type: DataTypes.STRING(80),
        allowNull: false,
        comment: '显示名'
      },
      description: {
        type: DataTypes.STRING(500),
        allowNull: true,
        defaultValue: '',
        comment: '说明'
      },
      groupId: {
        type: DataTypes.STRING(32),
        allowNull: true,
        field: 'group_id',
        comment: '分组 id'
      },
      fieldSchema: {
        type: DataTypes.JSON,
        allowNull: false,
        field: 'field_schema',
        comment: 'other 的字段契约（类型/必填/长度/枚举/数组上限）',
        get() {
          return normalizeJsonArray(this.getDataValue('fieldSchema'));
        },
        set(value) {
          this.setDataValue('fieldSchema', normalizeJsonArray(value));
        }
      },
      sampleValues: {
        type: DataTypes.JSON,
        allowNull: true,
        field: 'sample_values',
        comment: '格式参考：符合 field_schema 的示例值',
        get() {
          const v = this.getDataValue('sampleValues');
          if (v == null) return null;
          return normalizeJsonObject(v);
        },
        set(value) {
          this.setDataValue('sampleValues', value == null ? null : normalizeJsonObject(value));
        }
      },
      fileSlots: {
        type: DataTypes.JSON,
        allowNull: false,
        field: 'file_slots',
        comment:
          '文件槽位声明 [{slot,role,label,mimes,accept,multiple,required}]；role 是文件角色/寻址键、mimes 是 MIME 白名单（DB 唯一真相源），不含真实文件',
        get() {
          return normalizeJsonArray(this.getDataValue('fileSlots'));
        },
        set(value) {
          this.setDataValue('fileSlots', normalizeJsonArray(value));
        }
      },
      specPrompt: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'spec_prompt',
        comment: '生成规范·语义段（只写语义，禁内嵌字段清单或 JSON 示例）'
      },
      version: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
        comment: 'schema 版本，结构变更时递增'
      },
      protocol: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
        comment: '沙箱通信协议版本'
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
        defaultValue: 100,
        field: 'sort_order',
        comment: '排序'
      },
      source: {
        type: DataTypes.STRING(16),
        allowNull: true,
        comment: 'builtin / custom'
      },
      seedHash: {
        type: DataTypes.STRING(64),
        allowNull: true,
        field: 'seed_hash',
        comment: '种子内容哈希，判断管理员是否改过'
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
      },
      deletedBy: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'deleted_by',
        comment: '删除人 user.id'
      },
      deletedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'deleted_at',
        comment: '软删时间；null=未删除。不启用 paranoid，避免覆盖既有查询语义'
      }
    },
    {
      tableName: 'vault_blocks',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁积木定义（数据契约）',
      indexes: [
        { fields: ['code'], unique: true, name: 'uk_vault_blocks_code' },
        { fields: ['enabled', 'sortOrder'], name: 'idx_vault_blocks_enabled_sort' },
        { fields: ['deletedAt'], name: 'idx_vault_blocks_deleted' }
      ]
    }
  );

  return VaultBlock;
};

export default defineVaultBlock;

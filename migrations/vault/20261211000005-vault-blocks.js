/**
 * 迁移：新建 vault_blocks（积木注册表）
 *
 * 积木是「一个可独立开发、安装、编辑的内容组件」：名字 + 文件格式 + 编辑控件 +
 * 显示渲染器 + 声明式 display/editor 配置 + 可选代码片段。模板槽位通过 block 编码引用它，
 * 于是「加一种展示方式」= 装一个积木 + 在模板里加一个槽位，不用改前端代码。
 *
 * 🔴 内置积木不自动落库：list 返回内置清单并带 installed 标记，用户点「安装」才写一行，
 *    之后这行可编辑、可停用、可还原。自定义积木 source='custom'。
 * 幂等：表存在则跳过。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */

export async function up({ queryInterface, Sequelize }) {
  const exists = await queryInterface.showAllTables().then(list => list.includes('vault_blocks'));
  if (exists) return;

  await queryInterface.createTable('vault_blocks', {
    id: {
      type: Sequelize.BIGINT.UNSIGNED,
      primaryKey: true,
      autoIncrement: true,
      comment: '主键自增 ID'
    },
    code: {
      type: Sequelize.STRING(64),
      allowNull: false,
      comment: '积木唯一编码（小写字母/数字/短横线）'
    },
    name: {
      type: Sequelize.STRING(80),
      allowNull: false,
      comment: '积木中文名（也是界面上显示的积木名字）'
    },
    description: {
      type: Sequelize.STRING(500),
      allowNull: true,
      defaultValue: '',
      comment: '积木介绍（编辑弹窗里显示）'
    },
    group_id: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'other',
      comment: '分组 id（visual/code/media/model3d/doc/other）'
    },
    accept: {
      type: Sequelize.STRING(500),
      allowNull: true,
      defaultValue: '',
      comment: '文件格式白名单（浏览器 accept 串）'
    },
    ui: {
      type: Sequelize.STRING(24),
      allowNull: false,
      defaultValue: 'any',
      comment: '编辑控件 id（image/code/video/audio/model3d/document/any/markdown）'
    },
    renderer: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'gallery',
      comment: '显示渲染器 id（gallery/iframe/video/audio/model3d/document/markdown/files/custom）'
    },
    editor: {
      type: Sequelize.JSON,
      allowNull: true,
      comment: '声明式编辑配置（layout/multiple/placeholder…）'
    },
    display: {
      type: Sequelize.JSON,
      allowNull: true,
      comment: '声明式显示配置（layout/ratio/maxItems…）'
    },
    code_html: {
      type: Sequelize.TEXT,
      allowNull: true,
      comment: '高级：自定义显示片段（HTML/CSS/JS，前端 sandbox iframe 渲染）'
    },
    source: {
      type: Sequelize.STRING(16),
      allowNull: false,
      defaultValue: 'custom',
      comment: '来源：builtin 内置 / custom 自定义'
    },
    installed: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      comment: '内置积木是否已安装到数据库（安装后才可编辑）'
    },
    enabled: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      comment: '是否启用'
    },
    sort_order: {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 0,
      comment: '排序权重（小的在前）'
    },
    created_by: {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: true,
      comment: '创建人 user.id'
    },
    updated_by: {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: true,
      comment: '最后修改人 user.id'
    },
    created_at: {
      type: Sequelize.DATE,
      allowNull: false,
      comment: '创建时间'
    },
    updated_at: {
      type: Sequelize.DATE,
      allowNull: false,
      comment: '更新时间'
    }
  });

  await queryInterface.addIndex('vault_blocks', ['code'], {
    unique: true,
    name: 'uk_vault_blocks_code'
  });
  await queryInterface.addIndex('vault_blocks', ['enabled', 'sort_order'], {
    name: 'idx_vault_blocks_enabled_sort'
  });
}

export async function down({ queryInterface }) {
  const exists = await queryInterface.showAllTables().then(list => list.includes('vault_blocks'));
  if (exists) await queryInterface.dropTable('vault_blocks');
}

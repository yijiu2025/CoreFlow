/**
 * 注册欢迎模板种子（幂等）
 *
 * 背景：路由表里 `user.created|email|zh-CN` 长期指向 template_id=2，
 * 但模板表可能被清空/重建，于是注册成功却"没有模板就不发"——用户完全收不到欢迎邮件。
 * 这份迁移把欢迎模板固化为种子：新环境部署后自动存在，已有同名模板则不动内容
 * （管理员在后台改过的文案不会被一次部署回滚），只确保路由指到它。
 *
 * @author yijiu2025
 * @since 2026-11-24
 */

const TEMPLATE_NAME = '用户注册欢迎邮件（中文）';
const SUBJECT = '欢迎加入 {{app}}，{{username}}！';
const BODY = `# 欢迎加入 {{app}}，{{username}}！

你好，{{username}}：

恭喜你完成注册！账号已成功创建，现在就可以开始使用 {{app}} 的全部功能。

## 你的账号信息

- **用户名**：{{username}}
- **注册邮箱**：{{email}}
- **用户 UID**：{{uid}}
- **注册来源**：{{app}}（{{appId}}）
- **注册时间**：{{createdAt}}

## 接下来可以做什么

1. **完善个人资料** — 补充头像与联系方式，让协作更顺畅
2. **熟悉工作台** — 查看消息中心、通知偏好与应用入口
3. **设置通知方式** — 在「个人设置 → 通知偏好」里选择接收渠道与免打扰时段

> 如果你没有在 {{app}} 注册过账号，请忽略这封邮件；如有疑问，直接回复本邮件即可联系我们。

—— {{app}} 团队`;

const VARIABLE_DEFS = [
  { key: 'username', label: '用户名', description: '新注册用户的用户名', example: '张三', required: true, defaultValue: '', source: 'user', autoFilled: true },
  { key: 'email', label: '注册邮箱', description: '新注册用户的邮箱地址', example: 'zhangsan@example.com', required: true, defaultValue: '', source: 'user', autoFilled: true },
  { key: 'uid', label: '用户 UID', description: '业务侧用户标识', example: 'u_8f3a1b', required: false, defaultValue: '', source: 'user', autoFilled: true },
  { key: 'app', label: '应用名称', description: '注册来源应用的展示名', example: '全局', required: false, defaultValue: '', source: 'user', autoFilled: true },
  { key: 'appId', label: '应用 ID', description: '注册来源应用 ID（当前统一为 GLOBAL）', example: 'GLOBAL', required: false, defaultValue: '', source: 'user', autoFilled: true },
  { key: 'createdAt', label: '注册时间', description: '账号创建时间', example: '2026-11-24 23:00:00', required: false, defaultValue: '', source: 'user', autoFilled: true }
];

export async function up({ queryInterface }) {
  const sql = queryInterface.sequelize;

  // 同名模板已存在就复用：不覆盖管理员改过的正文/审批状态
  const [existing] = await sql.query('SELECT id FROM notice_templates WHERE name = ? LIMIT 1', {
    replacements: [TEMPLATE_NAME]
  });
  let templateId = Number(existing?.[0]?.id || 0);

  if (!templateId) {
    const [inserted] = await sql.query(
      `INSERT INTO notice_templates
        (name, subject, body, format, variable_defs, variables, enabled, status, language, version, published_at, created_at, updated_at)
       VALUES (?, ?, ?, 'markdown', ?, ?, 1, 'published', 'zh-CN', 1, NOW(), NOW(), NOW())`,
      {
        replacements: [
          TEMPLATE_NAME,
          SUBJECT,
          BODY,
          JSON.stringify(VARIABLE_DEFS),
          JSON.stringify(VARIABLE_DEFS.map(item => item.key))
        ]
      }
    );
    templateId = Number(inserted?.insertId || 0);
    if (!templateId) throw new Error('欢迎模板写入失败：未拿到自增 id');

    // 版本快照表 name 非空，必须带上；审批状态与模板保持一致
    await sql.query(
      `INSERT INTO notice_template_versions
        (template_id, version, name, language, subject, body, format, variable_defs, status, created_at, updated_at)
       VALUES (?, 1, ?, 'zh-CN', ?, ?, 'markdown', ?, 'published', NOW(), NOW())`,
      { replacements: [templateId, TEMPLATE_NAME, SUBJECT, BODY, JSON.stringify(VARIABLE_DEFS)] }
    );
  }

  // 路由：已存在则改绑到该模板并 reopen 自动执行；不存在则新建
  await sql.query(
    `INSERT INTO notice_event_subscriptions
      (event_code, channel, template_id, language, enabled, auto_execute, priority, created_at, updated_at)
     VALUES ('user.created', 'email', ?, 'zh-CN', 1, 1, 0, NOW(), NOW())
     ON DUPLICATE KEY UPDATE template_id = VALUES(template_id), enabled = 1, auto_execute = 1, updated_at = NOW()`,
    { replacements: [templateId] }
  );
}

export async function down({ queryInterface }) {
  // 只清路由引用，不删模板与版本：部署回滚不该抹掉用户可见的文案与审计历史
  await queryInterface.sequelize.query(
    "UPDATE notice_event_subscriptions SET template_id = NULL WHERE event_code = 'user.created' AND channel = 'email'"
  );
}

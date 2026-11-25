/**
 * 注册欢迎与应用授权欢迎拆成两套模板（幂等）
 *
 * 背景（2026-11-25）：此前只有 user.created 一封"欢迎加入 {{app}}"模板。用户注册到
 * 系统本身时没有具体 app，{{app}} 只能兜底成「全局」，于是"注册系统"却收到一封
 * 看起来在欢迎某个应用的邮件；而用户真正授权具体 app 时反而没有对应邮件。
 *
 * 本迁移把两件事彻底分开：
 *   · user.created        → 系统注册欢迎（不含 {{app}}）
 *   · user.app_authorized → 具体应用欢迎（必须带 {{app}}/{{appId}}）
 *
 * 已有模板的处理策略：
 *   - 注册模板：按新文案覆盖并升版本（这是明确的内容纠错），写版本快照留审计；
 *   - 应用模板：已存在则不动正文，避免把管理员改过的文案回滚掉。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */

const GLOBAL_NAME = '用户注册欢迎邮件（中文）';
const GLOBAL_SUBJECT = '欢迎注册，{{username}}！';
const GLOBAL_BODY = `# 欢迎注册，{{username}}！

你好，{{username}}：

恭喜你完成注册！账号已经创建成功，现在就可以开始使用系统了。

## 你的账号信息

- **用户名**：{{username}}
- **注册邮箱**：{{email}}
- **用户 UID**：{{uid}}
- **注册时间**：{{createdAt}}

## 接下来可以做什么

1. **完善个人资料** — 补充头像与联系方式，让协作更顺畅
2. **熟悉工作台** — 查看消息中心、通知偏好与应用入口
3. **设置通知方式** — 在「个人设置 → 通知偏好」里选择接收渠道与免打扰时段

> 如果你没有在本系统注册过账号，请忽略这封邮件；如有疑问，直接回复本邮件即可联系我们。

—— 系统团队`;

const GLOBAL_VAR_DEFS = [
  { key: 'username', label: '用户名', description: '新注册用户的用户名', example: '张三', required: true, defaultValue: '', source: 'user', autoFilled: true },
  { key: 'email', label: '注册邮箱', description: '新注册用户的邮箱地址', example: 'zhangsan@example.com', required: true, defaultValue: '', source: 'user', autoFilled: true },
  { key: 'uid', label: '用户 UID', description: '业务侧用户标识', example: 'u_8f3a1b', required: false, defaultValue: '', source: 'user', autoFilled: true },
  { key: 'createdAt', label: '注册时间', description: '账号创建时间', example: '2026-11-24 23:00:00', required: false, defaultValue: '', source: 'user', autoFilled: true }
];

const APP_NAME = '用户授权应用欢迎邮件（中文）';
const APP_SUBJECT = '欢迎使用 {{app}}，{{username}}！';
const APP_BODY = `# 欢迎使用 {{app}}，{{username}}！

你好，{{username}}：

你已成功授权 **{{app}}**，现在可以直接登录使用该应用了。

## 授权信息

- **应用名称**：{{app}}
- **应用 ID**：{{appId}}
- **用户**：{{username}}
- **邮箱**：{{email}}

## 接下来可以做什么

1. 从应用入口直接登录，无需重复授权
2. 在「个人设置 → 通知偏好」里选择你希望的接收方式
3. 如需撤销授权，可在账号安全设置中随时操作

> 如果这不是你本人操作，请立即修改密码并联系我们。

—— {{app}} 团队`;

const APP_VAR_DEFS = [
  { key: 'username', label: '用户名', description: '完成授权的用户名', example: '张三', required: true, defaultValue: '', source: 'user', autoFilled: true },
  { key: 'app', label: '应用名称', description: '被授权应用的展示名', example: '管理后台', required: true, defaultValue: '', source: 'event', autoFilled: false },
  { key: 'appId', label: '应用 ID', description: '被授权应用的 client_id', example: 'admin', required: true, defaultValue: '', source: 'event', autoFilled: false },
  { key: 'email', label: '邮箱', description: '用户的邮箱地址', example: 'zhangsan@example.com', required: false, defaultValue: '', source: 'user', autoFilled: true }
];

/**
 * MySQL2 的 INSERT 结果在本仓驱动下直接返回自增 id 数字（不是 { insertId }），
 * 但别的驱动/配置可能返回 ResultSetHeader —— 两种都认，避免"模板写进去了、
 * 迁移却报失败"的半应用状态（2026-11-25 实际踩到）。
 */
function extractInsertId(result) {
  const id = result && typeof result === 'object' ? result.insertId : result;
  return Number(id || 0);
}

/** 写一条版本快照；(template_id, version) 唯一，INSERT IGNORE 保证重跑幂等 */
async function writeVersion(sql, { templateId, version, name, subject, body, defs }) {
  await sql.query(
    `INSERT IGNORE INTO notice_template_versions
      (template_id, version, name, language, subject, body, format, variable_defs, status, created_at, updated_at)
     VALUES (?, ?, ?, 'zh-CN', ?, ?, 'markdown', ?, 'published', NOW(), NOW())`,
    { replacements: [templateId, version, name, subject, body, JSON.stringify(defs)] }
  );
}

/** 确保事件路由指向给定模板并开启自动执行 */
async function upsertRoute(sql, eventCode, templateId) {
  await sql.query(
    `INSERT INTO notice_event_subscriptions
      (event_code, channel, template_id, language, enabled, auto_execute, priority, created_at, updated_at)
     VALUES (?, 'email', ?, 'zh-CN', 1, 1, 0, NOW(), NOW())
     ON DUPLICATE KEY UPDATE template_id = VALUES(template_id), enabled = 1, auto_execute = 1, updated_at = NOW()`,
    { replacements: [eventCode, templateId] }
  );
}

export async function up({ queryInterface }) {
  const sql = queryInterface.sequelize;

  // ---- 1. 系统注册欢迎：覆盖旧文案并升版本 ----
  const [globalRows] = await sql.query('SELECT id, version FROM notice_templates WHERE name = ? LIMIT 1', {
    replacements: [GLOBAL_NAME]
  });
  let globalId = Number(globalRows?.[0]?.id || 0);
  let globalVersion = 1;

  if (globalId) {
    globalVersion = Number(globalRows[0].version || 1) + 1;
    await sql.query(
      `UPDATE notice_templates
         SET subject = ?, body = ?, variable_defs = ?, variables = ?, version = ?, status = 'published', updated_at = NOW()
       WHERE id = ?`,
      {
        replacements: [
          GLOBAL_SUBJECT,
          GLOBAL_BODY,
          JSON.stringify(GLOBAL_VAR_DEFS),
          JSON.stringify(GLOBAL_VAR_DEFS.map(item => item.key)),
          globalVersion,
          globalId
        ]
      }
    );
  } else {
    const [inserted] = await sql.query(
      `INSERT INTO notice_templates
        (name, subject, body, format, variable_defs, variables, enabled, status, language, version, published_at, created_at, updated_at)
       VALUES (?, ?, ?, 'markdown', ?, ?, 1, 'published', 'zh-CN', 1, NOW(), NOW(), NOW())`,
      {
        replacements: [
          GLOBAL_NAME,
          GLOBAL_SUBJECT,
          GLOBAL_BODY,
          JSON.stringify(GLOBAL_VAR_DEFS),
          JSON.stringify(GLOBAL_VAR_DEFS.map(item => item.key))
        ]
      }
    );
    globalId = extractInsertId(inserted);
    if (!globalId) throw new Error('系统注册欢迎模板写入失败：未拿到自增 id');
  }
  await writeVersion(sql, {
    templateId: globalId,
    version: globalVersion,
    name: GLOBAL_NAME,
    subject: GLOBAL_SUBJECT,
    body: GLOBAL_BODY,
    defs: GLOBAL_VAR_DEFS
  });

  // ---- 2. 应用授权欢迎：已存在则保留管理员改过的正文 ----
  const [appRows] = await sql.query('SELECT id FROM notice_templates WHERE name = ? LIMIT 1', {
    replacements: [APP_NAME]
  });
  let appId = Number(appRows?.[0]?.id || 0);
  let appCreated = false;

  if (!appId) {
    const [inserted] = await sql.query(
      `INSERT INTO notice_templates
        (name, subject, body, format, variable_defs, variables, enabled, status, language, version, published_at, created_at, updated_at)
       VALUES (?, ?, ?, 'markdown', ?, ?, 1, 'published', 'zh-CN', 1, NOW(), NOW(), NOW())`,
      {
        replacements: [
          APP_NAME,
          APP_SUBJECT,
          APP_BODY,
          JSON.stringify(APP_VAR_DEFS),
          JSON.stringify(APP_VAR_DEFS.map(item => item.key))
        ]
      }
    );
    appId = extractInsertId(inserted);
    if (!appId) throw new Error('应用授权欢迎模板写入失败：未拿到自增 id');
    appCreated = true;
  }

  // 正常首次写入要有 v1 快照；若上一次迁移在插入后中断，快照可能缺失，这里补上。
  // 已有快照时不覆盖，保留管理员改过的历史版本。
  const [versionRows] = await sql.query('SELECT version FROM notice_templates WHERE id = ? LIMIT 1', {
    replacements: [appId]
  });
  const appVersion = Number(versionRows?.[0]?.version || 1);
  const [snapshotRows] = await sql.query('SELECT COUNT(*) AS n FROM notice_template_versions WHERE template_id = ?', {
    replacements: [appId]
  });
  if (appCreated || !Number(snapshotRows?.[0]?.n || 0)) {
    await writeVersion(sql, {
      templateId: appId,
      version: appVersion,
      name: APP_NAME,
      subject: APP_SUBJECT,
      body: APP_BODY,
      defs: APP_VAR_DEFS
    });
  }

  // ---- 3. 两条路由各自绑定，互不干扰 ----
  await upsertRoute(sql, 'user.created', globalId);
  await upsertRoute(sql, 'user.app_authorized', appId);
}

export async function down({ queryInterface }) {
  // 只清路由引用，不删模板与版本：回滚部署不该抹掉用户可见文案与审计历史
  await queryInterface.sequelize.query(
    "UPDATE notice_event_subscriptions SET template_id = NULL WHERE channel = 'email' AND event_code IN ('user.created', 'user.app_authorized')"
  );
}

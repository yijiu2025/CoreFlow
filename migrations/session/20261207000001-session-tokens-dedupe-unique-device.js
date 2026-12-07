/**
 * 迁移：session_tokens 去重 + 给 (user_id, app_id, device_id) 建唯一索引
 * 包含：session_tokens 重复行合并（标 revoked 并把 device_id 腾空到 device_id_original）、
 *       索引 idx_user_app_device → uk_user_app_device
 * 幂等设计：重复组查询为空时跳过合并；DROP 旧索引的错误被吞掉；唯一索引已存在时吞掉 Duplicate key name
 *
 * === 为什么需要这个迁移 ===
 * `session_tokens` 的行粒度是「用户 × 应用 × 设备」，由
 * `src/framework/security/auth/session/session.js` 里的
 * `SessionToken.findOrCreate({ where: { user_id, app_id, device_id } })` 保证幂等复用。
 * 但支撑它的索引 `idx_user_app_device` **不是唯一索引**（模型与
 * `20260527000005-create-session-tables.js` 都只声明了普通索引），于是
 * `findOrCreate` 退化成「find → 查不到就 create」：并发请求、以及历史数据改号，
 * 都能塞出同 key 的多行。
 *
 * 已发生的真实案例：`20261122000002-session-app-console-to-admin` 执行
 * `UPDATE session_tokens SET app_id='admin' WHERE app_id='console'`。改名当天（11-21）
 * 新登录按 `app_id='admin'` 查不到那条 `console` 旧行 → 建了新行；迁移随后把旧行也
 * 改成 `admin` → 同 key 两行（`user_id=1, app_id='admin', device_id='WEB-...'` 出现
 * id 87 / id 118 两条且都是 `revoked=0`），管理端设备列表显示成两台一模一样的设备。
 *
 * === 三步，顺序不可颠倒 ===
 *   ① 找出所有重复组（只处理 device_id 非空的行）；
 *   ② 每组只留一行，其余**标成 revoked=1 并把 device_id 腾空**（不 DELETE：
 *      这些行是审计线索，界面上归到「已下线」即可）；
 *   ③ 删掉非唯一索引 `idx_user_app_device`，建唯一索引 `uk_user_app_device`。
 * 🔴 **必须先合并重复再建唯一索引**，否则 addIndex 会直接因数据冲突失败。
 *
 * === 🔴 为什么第 ② 步必须把 device_id 置 NULL（这条曾经踩过） ===
 * 第一版只写了 `SET revoked = 1`，结果 addIndex 直接报
 * `ER_DUP_ENTRY: Duplicate entry '1-admin-WEB-...' for key 'uk_user_app_device'`。
 * 原因：**唯一索引不看 revoked**，它只认列值。两行都还在表里、三列值一样，
 * 冲突就成立 —— 「标 revoked 保留行」与「建三列唯一索引」在字面上就是互斥的。
 * 唯一能同时满足两者的办法是让被撤销行的 key 不再是那个 key：把 device_id 置 NULL。
 * MySQL 唯一索引把多个 NULL 视为互不相同，所以多行 NULL 可以共存。
 *
 * 审计链不会断：原设备 ID 先落进 `device_id_original`（该列语义本就是
 * "首次登录原始设备 ID，审计/恢复兜底用"），再清空 `device_id`。ip / user_agent /
 * last_active / token / created_at 全部原样保留。
 * 而且 `session-governance` 本来就有「revoked 行超过 STALE_TOKEN_RETENTION 天才物理删」
 * 的治理逻辑 —— 保留但不可见，正是这张表既有的策略。
 *
 * 同理，所有**判定活跃**的地方都带 `revoked: false`（`pruneActiveDevices`、
 * `session-refresh`、`user-danger.service`、`anomaly-detector`），NULL 的 device_id
 * 不会被任何一处误当成活跃设备。
 *
 * === 🔴 前端有一个依赖：`mergeSameDeviceRows` 的合并键 ===
 * 「个人资料 → 登录设备」与「设备管理」**会**渲染 revoked 行（标「已下线」），
 * 它们的查询不带 `revoked: false`。合并键必须写成 `device_id || device_id_original`，
 * 否则被本迁移清空 `device_id` 的那行会掉进「无设备」分支单独成条 ——
 * 表现就是"两台一样的设备"变成"一台真设备 + 一条空白设备"，比不合并更糟。
 * 改本迁移的置空逻辑时，务必同步检查 `session-view.js` 的合并键。
 *
 * === 保留哪一行：未撤销优先 → 最近活跃 → id 最大 ===
 * 被保留的那行很可能就是浏览器当前持有的会话（cookie 里的 sid 对应
 * `token = sha256(sid)`）。若把活跃行标成 revoked，用户会被无故踢下线；
 * 而把重复的僵尸行标 revoked，只是让界面少一条幽灵设备。
 *
 * === device_id 允许 NULL —— 不是漏洞 ===
 * MySQL 唯一索引把多个 NULL 视为互不相等，所以 `session.js` 里无 device_id 的
 * `else` 分支（直接 `create`，不传 device_id）可以照常插入多行，不会互相冲突。
 * 这正是想要的语义：唯一性只约束「有设备的会话」，同一用户同应用的多台无设备客户端
 * 本就不该被合并。
 *
 * === 被撤销的重复行不恢复 ===
 * `down` 只把索引换回非唯一，**不会**把被撤销的行改回 `revoked=0`，也不会把
 * `device_id` 从 `device_id_original` 填回去。
 * 恢复它们等于「复活一批不该存在的会话」，比不恢复危险得多，故明确不做。
 * 需要原设备 ID 时读 `device_id_original`（这一列就是为此存在的）。
 */

export async function up({ queryInterface }) {
  // ① 找出所有重复组（device_id 为空的行不参与：那是「无设备会话」，本就允许多条）
  const [groups] = await queryInterface.sequelize.query(
    `SELECT user_id, app_id, device_id, COUNT(*) AS n
       FROM session_tokens
      WHERE device_id IS NOT NULL AND device_id <> ''
      GROUP BY user_id, app_id, device_id
     HAVING COUNT(*) > 1`
  );

  // ② 每组只留一行，其余标成已撤销
  const revokeIds = [];
  for (const group of groups) {
    const [rows] = await queryInterface.sequelize.query(
      `SELECT id, revoked, last_active
         FROM session_tokens
        WHERE user_id = ? AND app_id = ? AND device_id = ?
        ORDER BY (COALESCE(revoked, 0) = 0) DESC, last_active DESC, id DESC`,
      { replacements: [group.user_id, group.app_id, group.device_id] }
    );
    // rows[0] 保留（未撤销优先 → 最近活跃 → id 最大），其余是重复的僵尸行
    // 🔴 排序键必须 COALESCE：revoked 列 allowNull 为真（模型只给了 default，没写
    //    allowNull:false），历史行可能是 NULL。裸写 `(revoked = 0)` 会得到 NULL，
    //    MySQL 在 DESC 里把 NULL 排到最后 —— 比已撤销行还低，于是可能「留一条死行、
    //    撤掉唯一那条活行」，把正在用的人踢下线。
    for (const row of rows.slice(1)) revokeIds.push(row.id);
  }

  let revoked = 0;
  if (revokeIds.length > 0) {
    const placeholders = revokeIds.map(() => '?').join(', ');
    // 先数「本次真正被撤销的」（已被上一次执行标过的行不重复计入），供脚本侧核对。
    // 这一步必须单独做：下面的 UPDATE 不能带 `revoked = 0` 过滤 ——
    // 上一次失败可能已经把行标成 revoked 但没来得及清 device_id，那种行仍然占着 key。
    const [before] = await queryInterface.sequelize.query(
      `SELECT COUNT(*) AS n FROM session_tokens WHERE id IN (${placeholders}) AND COALESCE(revoked, 0) = 0`,
      { replacements: revokeIds }
    );
    // 🔴 SET 子句顺序有意义：MySQL 单表 UPDATE 从左到右求值，
    //    `device_id_original` 先拿到旧的 `device_id`，最后才把它置 NULL。
    //    顺序反了会得到 `device_id_original = NULL`，设备 ID 就真丢了。
    // 不带 `COALESCE(revoked, 0) = 0` 过滤：见上方注释，已撤销但 key 未腾空的行也要清。
    await queryInterface.sequelize.query(
      `UPDATE session_tokens
          SET revoked = 1,
              device_id_original = COALESCE(device_id_original, device_id),
              device_id = NULL
        WHERE id IN (${placeholders})`,
      { replacements: revokeIds }
    );
    revoked = Number(before?.[0]?.n || 0);
  }

  // ③ 换索引：先删非唯一，再加唯一（必须先合并再建，顺序反了建索引必失败）
  await dropIndexIfExists(queryInterface, 'session_tokens', 'idx_user_app_device');
  await addIndexIfNotExists(queryInterface, 'session_tokens', ['user_id', 'app_id', 'device_id'], {
    unique: true,
    name: 'uk_user_app_device'
  });

  // Umzug 不打印自定义日志，这里返回统计供脚本侧核对（`--verbose` 时可见）
  return { groups: groups.length, revoked };
}

export async function down({ queryInterface }) {
  // 只回滚结构，被撤销的重复行不恢复（恢复 = 复活不该存在的会话，风险高于不恢复）
  await dropIndexIfExists(queryInterface, 'session_tokens', 'uk_user_app_device');
  await addIndexIfNotExists(queryInterface, 'session_tokens', ['user_id', 'app_id', 'device_id'], {
    name: 'idx_user_app_device'
  });
}

// ============== 幂等工具函数（每个迁移文件内联定义） ==============

/**
 * 幂等加索引：索引已存在时跳过
 */
async function addIndexIfNotExists(queryInterface, tableName, columns, options = {}) {
  try {
    await queryInterface.addIndex(tableName, columns, options);
  } catch (err) {
    if (!String(err?.message || '').includes('Duplicate key name')) throw err;
  }
}

/**
 * 幂等删索引：索引不存在时跳过（MySQL 1091 / "Can't DROP ..."）
 */
async function dropIndexIfExists(queryInterface, tableName, indexName) {
  try {
    await queryInterface.sequelize.query(`ALTER TABLE \`${tableName}\` DROP INDEX \`${indexName}\``);
  } catch (err) {
    if (!/Can't DROP|1091/i.test(String(err?.message || ''))) throw err;
  }
}

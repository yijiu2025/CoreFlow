/**
 * 审计事件的「人话描述」
 *
 * 日志表里只有 `event = ROLE_ASSIGNED` 这种代码 —— 对排查的人是线索，对使用者
 * 就是天书。这一层把 `event + details` 合成一句话，直接用在中台/自助两处日志页。
 *
 * === 为什么放前端而不是让后端加字段 ===
 * 1. 同一份 `details` 已经被后端原样返回（`log.dao` 里 `JSON_EXTRACT` 出的结构化字段
 *    也来自它），再加一个 `description` 就是把同一批数据算两遍；
 * 2. 描述是**展示**，措辞会改（"新建"还是"创建"），改文案不该触发一次后端发版；
 * 3. 兜底代价很小：认不出来就返回空串，单元格显示 `—`，不会把整行弄脏。
 *
 * === 兜底策略 ===
 * 认不出的事件码一律返回空串（而不是回显代码）—— 表格里已经有一列是原始动作码了，
 * 描述列再重复一遍，等于这列白加。新事件要在这里补一条映射，见 `describeAudit`。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */

/** 后端 `details` 里可能出现的字段（按事件码取用，全部可选） */
interface AuditDetail {
  /** 目标名称（部门名 / 岗位名 / 角色名 / 菜单名） */
  targetName?: string;
  /** 目标用户的登录名 */
  targetUsername?: string;
  /** 部门事件用的是 `name`，不是 `targetName` */
  name?: string;
  /** 角色编码 */
  roleCode?: string;
  /** 岗位编码 */
  postCode?: string;
  /** 菜单类型：dir / menu / btn */
  menuType?: string;
  /** 权限码（菜单事件） */
  permission?: string | null;
  /** 字段级差集 */
  changes?: Array<{ field?: string; label?: string; from?: unknown; to?: unknown }>;
  /** 角色变化（名字版），`ROLE_ASSIGNED` 用 */
  addedNames?: string[];
  removedNames?: string[];
  /** 导出的条数 / 批量影响的条数 */
  count?: number;
  /** 改密时走的验证方式 */
  via?: string;
}

/** 菜单类型 → 中文 */
const MENU_TYPE_TEXT: Record<string, string> = {
  dir: '目录',
  menu: '页面',
  btn: '按钮'
};

/**
 * 值转成可读文本
 *
 * `null` / `undefined` 写成"空"而不是空字符串：`负责人：空 → 张三` 读得通，
 * `负责人： → 张三` 会让人以为这里渲染坏了。
 *
 * @param value 原始值
 * @returns 展示文本
 */
function text(value: unknown): string {
  if (value === null || value === undefined || value === '') return '空';
  if (typeof value === 'boolean') return value ? '是' : '否';
  return String(value);
}

/**
 * 字段差集 → 「字段 A → B；字段 C → D」
 *
 * 最多列两项：三处以上的改动写成一句话会占满整行，剩下的用"等 N 项"收口 ——
 * 想看全的人点开详情（`detail` 原文）比在一格里挤着读更清楚。
 *
 * @param changes 差集
 * @returns 描述片段（空串表示没有可读的改动）
 */
function changesText(changes: AuditDetail['changes']): string {
  const list = (changes || []).filter(item => item && (item.field || item.label));
  if (!list.length) return '';
  const shown = list
    .slice(0, 2)
    .map(item => `${item.label || item.field}：${text(item.from)} → ${text(item.to)}`)
    .join('；');
  return list.length > 2 ? `${shown} 等 ${list.length} 项` : shown;
}

/** 角色变化 → 「+ 管理员、运营 - 观察者」 */
function roleDeltaText(detail: AuditDetail): string {
  const added = detail.addedNames?.length ? `+ ${detail.addedNames.join('、')}` : '';
  const removed = detail.removedNames?.length ? `- ${detail.removedNames.join('、')}` : '';
  return [added, removed].filter(Boolean).join(' ');
}

/**
 * 一句话描述一条审计事件
 *
 * @param action 事件码（`event` 列）
 * @param detail details 的 JSON 原文（后端已保证是合法 JSON，解析失败按空对象处理）
 * @returns 中文描述；认不出的事件码返回空串
 */
export function describeAudit(action: string, detail: string): string {
  let data: AuditDetail = {};
  if (detail) {
    try {
      const parsed = JSON.parse(detail);
      if (parsed && typeof parsed === 'object') data = parsed as AuditDetail;
    } catch {
      /* 脏数据：当成"没有详情"，描述退化成动作本身的语义 */
    }
  }

  const name = data.targetName || data.name || '';
  const quoted = name ? `「${name}」` : '';
  const diff = changesText(data.changes);
  const tail = diff ? `：${diff}` : '';

  switch (action) {
    case 'DEPT_CREATE':
      return `新建部门${quoted}`;
    case 'DEPT_UPDATE':
      return `修改部门${quoted}${tail}`;
    case 'DEPT_DELETE':
      return `删除部门${quoted}`;

    case 'POST_CREATE':
      return `新建岗位${quoted}${data.postCode ? `（编码 ${data.postCode}）` : ''}`;
    case 'POST_UPDATE':
      return `修改岗位${quoted}${tail}`;
    case 'POST_DELETE':
      return `删除岗位${quoted}`;

    case 'MENU_CREATE':
      return `新建${MENU_TYPE_TEXT[data.menuType || ''] || '菜单'}${quoted}${
        data.permission ? `，权限码 ${data.permission}` : ''
      }`;
    case 'MENU_UPDATE':
      return `修改菜单${quoted}${tail}`;
    case 'MENU_DELETE':
      return `删除菜单${quoted}`;

    case 'ROLE_CREATE':
      return `新建角色${quoted}${data.roleCode ? `（编码 ${data.roleCode}）` : ''}`;
    case 'ROLE_UPDATE':
      return `修改角色${quoted}${tail}`;
    case 'ROLE_DELETE':
      return `删除角色${quoted}`;
    case 'ROLE_ASSIGNED': {
      const who = data.targetUsername ? `用户「${data.targetUsername}」` : '用户';
      const delta = roleDeltaText(data);
      return delta ? `调整${who}的角色：${delta}` : `调整${who}的角色（无变化）`;
    }

    case 'USER_CREATE':
      return `新建用户${data.targetUsername ? `「${data.targetUsername}」` : ''}`;
    case 'USER_UPDATE':
      return `修改用户${data.targetUsername ? `「${data.targetUsername}」` : ''}${tail}`;
    case 'USER_STATUS':
      return `变更用户${data.targetUsername ? `「${data.targetUsername}」` : ''}状态${tail}`;
    case 'USER_EXPORT':
      return `导出用户数据${data.count ? ` ${data.count} 条` : ''}`;
    case 'USER_BATCH_GRANT':
      return `批量授权${data.count ? ` ${data.count} 个账号` : ''}`;

    case 'PERMISSION_CHANGE':
      return '变更权限策略（系统 / 分组 / 接口的放行与收紧）';

    /*
     * 改密：只写"过没过第二因子"。写清楚这一点是为了回答"这次改密有没有被邮箱确认"，
     * 而不是再复述一遍"改了密码"——动作列已经写着 PASSWORD_CHANGE。
     */
    case 'PASSWORD_CHANGE':
      return data.via === 'email-code' ? '修改登录密码（已通过邮箱验证）' : '修改登录密码（未绑邮箱，仅当前密码）';

    case 'LOGIN_SUCCESS':
      return '登录成功';
    case 'LOGIN_FAILED':
      return '登录失败';

    default:
      return '';
  }
}

/**
 * 权限码的可读元信息
 *
 * 权限码（`admin:dashboard:read`）是给机器看的，给用户看必须翻译成人话。
 * 这里不维护一份"全量权限字典" —— 权限码会随业务增加，一份手工字典必然过期，
 * 最后变成"有的能翻译、有的裸码"的割裂体验。方案是**分段词典 + 原样兜底**：
 * 认识的词翻译，不认识的原样保留，至少不会把码改错。
 *
 * 口径与后端权限码一致：`应用:模块:动作`，个别老码只有两段。
 */

/** 常见分段 → 中文；未收录的分段保持原样，避免猜错语义 */
const SEGMENTS: Record<string, string> = {
  admin: '管理后台',
  dashboard: '工作台',
  user: '用户',
  users: '用户',
  role: '角色',
  roles: '角色',
  permission: '权限',
  permissions: '权限',
  policy: '策略',
  grant: '授权',
  grants: '授权',
  menu: '菜单',
  menus: '菜单',
  dept: '部门',
  depts: '部门',
  post: '岗位',
  posts: '岗位',
  dict: '字典',
  log: '日志',
  logs: '日志',
  audit: '审计',
  oper: '操作',
  session: '会话',
  sessions: '会话',
  device: '设备',
  devices: '设备',
  app: '应用',
  apps: '应用',
  firewall: '防火墙',
  guard: '守卫',
  data: '数据',
  system: '系统',
  settings: '设置',
  notice: '通知',
  message: '消息',
  messages: '消息',
  read: '查看',
  list: '列表',
  write: '编辑',
  create: '新建',
  add: '新增',
  update: '更新',
  edit: '修改',
  delete: '删除',
  remove: '移除',
  export: '导出',
  import: '导入',
  assign: '分配',
  revoke: '撤销',
  approve: '审批',
  kick: '下线',
  view: '查看',
  manage: '管理',
  config: '配置',
  debug: '调试'
};

/** 动作词 → 一句人话的动词短语 */
const ACTIONS: Record<string, string> = {
  read: '查看',
  list: '查看列表',
  view: '查看',
  write: '编辑',
  create: '新建',
  add: '新增',
  update: '更新',
  edit: '修改',
  delete: '删除',
  remove: '删除',
  export: '导出数据',
  import: '导入数据',
  assign: '分配',
  revoke: '撤销',
  approve: '审批',
  kick: '强制下线',
  manage: '管理',
  config: '配置',
  debug: '调试'
};

/** 临时占位：把整段码转成可读标签 */
export function permissionLabel(code: string): string {
  const parts = String(code || '')
    .split(':')
    .map(part => part.trim())
    .filter(Boolean);
  if (!parts.length) return '未命名权限';
  return parts.map(part => SEGMENTS[part] || part).join(' · ');
}

/**
 * 权限说明：只解释码本身的语义，不承诺实际生效范围
 *
 * 🔴 必须带最后那句限定：用户看到"允许编辑用户"容易以为自己一定能改所有人，
 *    实际上还要叠职级、数据范围与 Deny 优先。把这件事写进说明里，才不会
 *    把"权限码释义"误读成"我一定有权"。
 */
export function permissionDescription(code: string): string {
  const parts = String(code || '')
    .split(':')
    .map(part => part.trim())
    .filter(Boolean);
  if (!parts.length) return '这个权限码没有可解析的内容。';

  const action = parts[parts.length - 1];
  const scope = parts.slice(1, -1).map(part => SEGMENTS[part] || part).join(' / ');
  const actionText = ACTIONS[action] || SEGMENTS[action] || action;
  const app = parts[0] === 'admin' ? '管理后台' : SEGMENTS[parts[0]] || parts[0];

  if (!scope) return `在「${app}」中允许${actionText}。`;
  return `在「${app}」中允许对「${scope}」执行${actionText}。实际是否生效还取决于角色叠加、职级、数据范围与 Deny 优先规则。`;
}

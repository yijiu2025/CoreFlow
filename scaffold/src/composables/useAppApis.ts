/**
 * 应用接口开关 —— 数据与交互层（一级页 / 二级页共用）
 *
 * === 为什么抽成 composable 而不是一个组件 ===
 * 这一页现在是**两级**：一级页是「模块列表」（按系统分节），二级页是「某模块的接口列表」。
 * 两级必须共用**同一份**接口树 —— 否则点一次模块就要重拉一次 101 条接口，还会闪一下
 * loading、丢掉「只看已关闭」这类筛选状态。所以数据层收在这里：一级页（`AppApis.vue`）
 * 调用一次并 `provide`，二级页（`AppApiModule.vue`）`inject` 取用。
 *
 * === 这里只有逻辑，没有任何 DOM ===
 * 版式差异（桌面左栏常驻 / 手机二级页整屏）由两个页面用 `device !== 'mobile'` 决定，
 * 与这里无关；这里只保证「一份树、一套写操作、一套二次验证」。
 *
 * === 为什么关一下也要二次认证 ===
 * 误把模块关掉，和越权放宽在结果上没有区别（都是服务不可用或防线被拆）。所以后端
 * （`app/guard/services/config.service.js`）对**收紧与放宽都要求票据**，票据还绑定
 * `path + patchHash`：为 A 路由通过的验证不能拿去关 B。
 *
 * 于是流程是三段，缺一不可：
 *   点击开关 → 409/428（缺票据）→ 内联发码 → 输码换票 → 带 `x-stepup-token` 重试。
 * 🔴 重试时的 patch 由**服务端**按当前状态算（挑战接口返回 `patch` 原样带回），
 *    前端自己 `!enabled` 会在"期间被别人改过"时失配，表现成"认证过了却保存失败"。
 *
 * @author yijiu2025
 * @since 2026-11-21
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { InjectionKey } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  appApiStepUpChallenge,
  appApiStepUpVerify,
  getAppSwitchPolicy,
  listAppApis,
  setAppSwitchPolicy,
  toggleAppApi,
  updateAppApi
} from '@/api/system';
import type { AppApiGroup, AppApiNode, AppApiSystem } from '@/api/system';
import { useToastStore } from '@/stores/toast';

/**
 * 应用接口开关的数据与交互
 *
 * @param appId 应用标识（传函数而不是值：路由参数变了要跟着变，而 composable 只调用一次）
 * @param onChanged 任一写操作成功后的回调（父页用来刷新应用清单/缓存）
 * @returns 接口树、筛选状态、写操作与编辑弹窗状态（供两级页面共同使用）
 */
export function useAppApis(appId: () => string, onChanged?: () => void) {
  const { t } = useI18n();

  const toast = useToastStore();

  /** 接口树 */
  const systems = ref<AppApiSystem[]>([]);
  const loading = ref(false);
  const error = ref('');
  /** 展开中的系统 key（默认全展开：应用下通常只有一两个系统） */
  const expanded = ref<Set<string>>(new Set());
  /** 展开中的模块 key（`system|group`）。默认收起：先看到"有哪些模块" */
  const expandedGroups = ref<Set<string>>(new Set());
  /** 正在切换的节点（`system|group|api`），用于行内禁用与转圈 */
  const busyKey = ref('');

  /** 过滤：关键词（名称 / 路径 / 权限码）与"只看已关闭" */
  const keyword = ref('');
  const onlyDisabled = ref(false);

  /** 二次验证策略（后端设置，只有超管能改） */
  const policy = ref<{ requireStepUp: boolean; canEdit: boolean }>({ requireStepUp: true, canEdit: false });
  const policyBusy = ref(false);

  /** 等待二次认证的上下文（`challengeId` 为空 = 还没发码） */
  const stepup = ref<{
    systemKey: string;
    groupKey?: string;
    apiKey?: string;
    challengeId: string;
    maskedTarget: string;
    /** 变更原因：审计与票据都绑定它（后端要求 4-200 字） */
    reason: string;
  } | null>(null);
  const code = ref('');
  const sending = ref(false);
  const verifying = ref(false);

  /** 节点唯一键 */
  function nodeKey(systemKey: string, groupKey?: string, apiKey?: string): string {
    return [systemKey, groupKey || '', apiKey || ''].join('|');
  }

  /** 模块展开键 */
  function groupKeyOf(systemKey: string, groupKey: string): string {
    return `${systemKey}|${groupKey}`;
  }

  /** 是否命中当前过滤（关键词 + 只看已关闭） */
  function hit(node: { name?: string; key?: string; requirePermission?: string | null; enabled: boolean }): boolean {
    if (onlyDisabled.value && node.enabled) return false;
    const k = keyword.value.trim().toLowerCase();
    if (!k) return true;
    return [node.name, node.key, node.requirePermission].some(v =>
      String(v || '')
        .toLowerCase()
        .includes(k)
    );
  }

  /** 是否处于过滤状态（过滤时强制展开命中项） */
  const filtering = computed(() => Boolean(keyword.value.trim()) || onlyDisabled.value);

  /**
   * 过滤后的视图（不改原树）
   *
   * 只保留"至少有一个接口命中"的模块，以及"至少有一个模块"的系统 ——
   * 否则搜一个词会出现一堆空分组，滚动距离反而更长。
   */
  const view = computed<AppApiSystem[]>(() => {
    const on = filtering.value;
    const out: AppApiSystem[] = [];
    for (const system of systems.value) {
      const groups = system.groups
        .map(group => ({ ...group, apis: on ? group.apis.filter(hit) : group.apis }))
        .filter(group => (on ? group.apis.length > 0 : true));
      if (on && groups.length === 0) continue;
      out.push({ ...system, groups });
    }
    return out;
  });

  /** 过滤中命中的接口数（工具条"匹配 M"） */
  const matchedCount = computed(() =>
    view.value.reduce((n, s) => n + s.groups.reduce((m, g) => m + g.apis.length, 0), 0)
  );

  /** 全部接口数（不吃过滤） */
  const totalCount = computed(() =>
    systems.value.reduce((n, s) => n + s.groups.reduce((m, g) => m + g.apis.length, 0), 0)
  );

  /** 系统是否展开（过滤时全展开，否则听话于用户） */
  function systemOpen(systemKey: string): boolean {
    return filtering.value || expanded.value.has(systemKey);
  }

  /** 模块是否展开（过滤时全展开） */
  function groupOpen(systemKey: string, groupKey: string): boolean {
    return filtering.value || expandedGroups.value.has(groupKeyOf(systemKey, groupKey));
  }

  /** 折叠/展开系统 */
  function toggleExpand(systemKey: string): void {
    const next = new Set(expanded.value);
    if (next.has(systemKey)) next.delete(systemKey);
    else next.add(systemKey);
    expanded.value = next;
  }

  /** 折叠/展开模块 */
  function toggleGroup(systemKey: string, groupKey: string): void {
    const key = groupKeyOf(systemKey, groupKey);
    const next = new Set(expandedGroups.value);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    expandedGroups.value = next;
  }

  /**
   * 一组接口"共同的权限码"
   *
   * 同一模块下几十行往往都是 `admin:dept:read`，逐行重复会把真正的差异淹掉。
   * 组头显示共同值，行内只在**与组头不同**时才显示自己的码。
   *
   * @param group 模块
   * @returns 共同权限码；不一致时返回空串
   */
  function commonPermission(group: AppApiGroup): string {
    const list = group.apis.map(a => a.requirePermission).filter(Boolean) as string[];
    if (list.length === 0) return '';
    const uniq = [...new Set(list)];
    return uniq.length === 1 && uniq[0] ? uniq[0] : '';
  }

  /** 该组权限码种类数（组头显示"N 种"） */
  function permissionKinds(group: AppApiGroup): number {
    return new Set(group.apis.map(a => a.requirePermission || '').filter(Boolean)).size;
  }

  /** 某个模块的启用计数（组头显示 `3/5`） */
  /**
   * 被祖先挂空时的提示文案
   *
   * @param node 接口节点
   * @returns {string} 提示
   */
  function blockedTitle(node: AppApiNode): string {
    if (!node.blockedBy) return '';
    return node.blockedBy === 'system' ? t('所属系统的总开关已关闭，先开启系统') : t('所属模块的开关已关闭，先开启模块');
  }

  /**
   * 系统行右侧的规模摘要：`3 组 / 42 个 · 5 关`
   *
   * 系统行是"要不要展开"的决策点 —— 只写应用名的话，运维得逐个展开才知道哪块有问题。
   *
   * @param system 系统节点
   * @returns {string} 摘要文案
   */
  function systemScale(system: AppApiSystem): string {
    let total = 0;
    let off = 0;
    for (const g of system.groups) {
      for (const a of g.apis) {
        total += 1;
        if (!a.enabled) off += 1;
      }
    }
    const base = `${system.groups.length} 组 / ${total} 个`;
    return off > 0 ? `${base} · ${off} 关` : base;
  }

  /**
   * 模块行的开关摘要
   *
   * 全开时只说"8 个"（"8/8"要让人在心里做一次除法才知道是全开）；
   * 有缺口时才写"6/8 开" —— 数字的用途是**提示异常**，正常状态不该占注意力。
   *
   * @param group 模块节点
   * @returns {string} 摘要
   */
  function enabledText(group: AppApiGroup): string {
    const total = group.apis.length;
    const on = group.apis.filter(a => a.enabled).length;
    return on === total ? `${total} 个` : `${on}/${total} 开`;
  }

  /**
   * 写操作识别
   *
   * 关闭一个模块时，"影响 12 个接口"和"影响 3 个会删数据的接口"是两件事。
   * 用路径里的动词判断，不强依赖权限码（有些接口的码是 `*:*` 通配，看不出动作）。
   */
  const DANGER_RE = /(purge|delete|remove|reset|revoke|block|kick|disable|export|import)/i;

  /**
   * 是否写操作
   *
   * @param key 接口路径（如 `/api/admin/admin/v1/users/:id`）
   * @returns 是否属于高影响动作
   */
  function isDangerous(key: string): boolean {
    return DANGER_RE.test(String(key || ''));
  }

  /** 待确认的关闭动作（`null` = 没有待确认项） */
  const pendingOff = ref<{ systemKey: string; groupKey?: string; label: string; total: number; writes: number } | null>(
    null
  );

  /**
   * 统计关闭某个节点的波及面
   *
   * @param systemKey 系统标识
   * @param groupKey 模块标识（空 = 系统级）
   * @returns 受影响接口数与其中写操作数
   */
  function impactOf(systemKey: string, groupKey?: string): { total: number; writes: number } {
    const system = systems.value.find(s => s.key === systemKey);
    if (!system) return { total: 0, writes: 0 };
    const groups = groupKey ? system.groups.filter(g => g.key === groupKey) : system.groups;
    let total = 0;
    let writes = 0;
    for (const g of groups) {
      for (const a of g.apis) {
        if (!a.enabled) continue;
        total += 1;
        if (isDangerous(a.key)) writes += 1;
      }
    }
    return { total, writes };
  }

  /**
   * 节点开关变更（系统级 / 模块级）
   *
   * 开启直接生效；**关闭先确认**——一次误点会让整块接口全部 403，而恢复要再来一遍二次验证。
   * 取消时把 checkbox 视觉状态推回去（`:checked` 是单向绑定，DOM 已经被用户改过）。
   *
   * @param event 变更事件
   * @param systemKey 系统标识
   * @param groupKey 模块标识（空 = 系统级）
   */
  function onNodeChange(event: Event, systemKey: string, groupKey?: string): void {
    const input = event.target as HTMLInputElement;
    if (input.checked) {
      void doToggle(systemKey, groupKey);
      return;
    }
    const { total, writes } = impactOf(systemKey, groupKey);
    if (total === 0) {
      void doToggle(systemKey, groupKey);
      return;
    }
    const system = systems.value.find(s => s.key === systemKey);
    const group = groupKey ? system?.groups.find(g => g.key === groupKey) : null;
    pendingOff.value = {
      systemKey,
      groupKey,
      label: group?.name || group?.key || system?.name || systemKey,
      total,
      writes
    };
    /* 还没确认，先把开关拨回去：否则界面显示"已关闭"但后端没变 */
    input.checked = true;
  }

  /** 确认关闭 */
  function confirmOff(): void {
    const p = pendingOff.value;
    if (!p) return;
    pendingOff.value = null;
    void doToggle(p.systemKey, p.groupKey);
  }

  /** 拉取接口树 */
  async function load(): Promise<void> {
    loading.value = true;
    error.value = '';
    try {
      const res = await listAppApis(appId());
      systems.value = res.systems;
      expanded.value = new Set(res.systems.map(s => s.key));
    } catch (err) {
      error.value = err instanceof Error ? err.message : t('加载失败');
    } finally {
      loading.value = false;
    }
  }

  /**
   * 切换一个节点的启用状态
   *
   * @param systemKey 系统标识
   * @param groupKey 模块标识（空 = 系统级）
   * @param apiKey 接口标识（空 = 模块级）
   */
  async function doToggle(systemKey: string, groupKey?: string, apiKey?: string): Promise<void> {
    const key = nodeKey(systemKey, groupKey, apiKey);
    busyKey.value = key;
    try {
      const res = await toggleAppApi(appId(), { systemKey, groupKey, apiKey });
      applyEnabled(systemKey, groupKey, apiKey, res.enabled);
      toast.push(res.enabled ? t('已开启') : t('已关闭'));
      onChanged?.();
    } catch (err) {
      const e = err as { code?: number; message?: string };
      /* 428/409 = 缺二次认证票据：就地发起认证，认证完自动重试同一个节点 */
      if (e?.code === 428 || e?.code === 409) {
        await requestChallenge(systemKey, groupKey, apiKey);
      } else {
        toast.pushError(e, '切换失败');
      }
    } finally {
      busyKey.value = '';
    }
  }

  /**
   * 申请二次认证
   *
   * @param systemKey 系统标识
   * @param groupKey 模块标识
   * @param apiKey 接口标识
   */
  function requestChallenge(systemKey: string, groupKey?: string, apiKey?: string): void {
    /* 只展开表单：原因必须由人填（4-200 字），拿到之后才发码 */
    stepup.value = { systemKey, groupKey, apiKey, challengeId: '', maskedTarget: '', reason: '' };
    code.value = '';
  }

  /** 发码（带变更原因） */
  async function sendChallengeCode(): Promise<void> {
    const ctx = stepup.value;
    if (!ctx) return;
    const reason = ctx.reason.trim();
    if (reason.length < 4) {
      toast.push('变更原因至少 4 个字', 'info');
      return;
    }
    sending.value = true;
    try {
      const res = await appApiStepUpChallenge(appId(), {
        systemKey: ctx.systemKey,
        groupKey: ctx.groupKey,
        apiKey: ctx.apiKey,
        action: 'toggle',
        reason
      });
      stepup.value = { ...ctx, challengeId: res.challengeId, maskedTarget: res.maskedTarget };
      toast.push(`验证码已发送至 ${res.maskedTarget}`, 'info');
    } catch (err) {
      toast.pushError(err, '发起认证失败');
    } finally {
      sending.value = false;
    }
  }

  /** 核验并重试 */
  async function confirmStepUp(): Promise<void> {
    const ctx = stepup.value;
    if (!ctx || !ctx.challengeId || !code.value.trim()) return;
    verifying.value = true;
    try {
      const { ticket } = await appApiStepUpVerify(appId(), { challengeId: ctx.challengeId, code: code.value.trim() });
      const res = await toggleAppApi(appId(), {
        systemKey: ctx.systemKey,
        groupKey: ctx.groupKey,
        apiKey: ctx.apiKey,
        stepupToken: ticket
      });
      applyEnabled(ctx.systemKey, ctx.groupKey, ctx.apiKey, res.enabled);
      toast.push(res.enabled ? t('已开启') : t('已关闭'));
      stepup.value = null;
      onChanged?.();
    } catch (err) {
      toast.pushError(err, '认证失败');
    } finally {
      verifying.value = false;
    }
  }

  /**
   * 把切换结果写回本地树（不整树重拉：重拉会丢掉展开状态，也会闪一下）
   *
   * @param systemKey 系统标识
   * @param groupKey 模块标识
   * @param apiKey 接口标识
   * @param enabled 新状态
   */
  function applyEnabled(
    systemKey: string,
    groupKey: string | undefined,
    apiKey: string | undefined,
    enabled: boolean
  ): void {
    const system = systems.value.find(s => s.key === systemKey);
    if (!system) return;
    if (!groupKey) {
      system.enabled = enabled;
      return;
    }
    const group = system.groups.find(g => g.key === groupKey);
    if (!group) return;
    if (!apiKey) {
      group.enabled = enabled;
      return;
    }
    const api = group.apis.find(a => a.key === apiKey);
    if (api) api.enabled = enabled;
  }

  /** 已关闭的接口总数（页脚汇总用） */
  const disabledCount = computed(() => {
    let n = 0;
    for (const s of systems.value) {
      if (!s.enabled) n += 1;
      for (const g of s.groups) {
        if (!g.enabled) n += 1;
        for (const a of g.apis) if (!a.enabled) n += 1;
      }
    }
    return n;
  });

  /**
   * 正在编辑的节点（`null` = 关闭）
   *
   * 编辑与开关走**同一套二次验证**：都是运行时字段变更，都绑 `path + patchHash`。
   * 只是编辑的 patch 由这里构造（只提交改过的字段），而开关的 patch 由服务端算。
   */
  const editing = ref<{
    systemKey: string;
    groupKey?: string;
    apiKey?: string;
    /** 当前编辑的是哪一层（决定提示文案与提交参数） */
    level: 'system' | 'group' | 'api';
    /** 该层之下有多少接口（系统/模块级编辑时提示影响面） */
    scopeCount: number;
    name: string;
    /** 只读上下文：让人确认自己改的是哪一条 */
    path: string;
    perm: string;
    /** 初始值快照：用来判断"有没有改动"（没改动就别让点保存） */
    initial: string;
    description: string;
    requireLogin: boolean;
    ips: string;
    roles: string;
    reason: string;
    challengeId: string;
    maskedTarget: string;
    code: string;
    busy: boolean;
  } | null>(null);

  /**
   * 打开编辑（三层同构：接口 / 模块 / 系统）
   *
   * 「总开关」与「权限设定」都在这里改：系统行或模块行右侧的铅笔按钮打开的是**该层**的
   * 配置（描述 / 要求登录 / IP 白名单 / 角色白名单）。三层用的是同一套字段与同一套二次验证，
   * 只是影响面不同 —— 改系统级等于给整个域设默认门槛。
   *
   * ⚠️ `requirePermission`（权限码）不在这里改：它是**代码级授权声明**，允许页面改写
   * 等于"谁都能把自己的接口门槛清空"，所以只读展示。
   *
   * @param system 系统节点
   * @param group 模块节点（缺省 = 编辑系统级）
   * @param api 接口节点（缺省 = 编辑模块级 / 系统级）
   */
  function openEdit(system: AppApiSystem, group?: AppApiGroup, api?: AppApiNode): void {
    /* 三层同构：接口 → 模块 → 系统，缺省哪个就编辑哪一层 */
    const node = (api || group || system) as AppApiNode;
    const level: 'system' | 'group' | 'api' = api ? 'api' : group ? 'group' : 'system';
    const scopeApis = api ? [] : group ? group.apis : system.groups.flatMap(g => g.apis);

    editing.value = {
      systemKey: system.key,
      groupKey: group?.key,
      apiKey: api ? String(api.key) : undefined,
      level,
      scopeCount: scopeApis.length,
      name: String(node.name || node.key),
      path: String(api ? api.key : group ? group.key : system.prefix || system.key),
      perm: level === 'api' ? String(api?.requirePermission || '—') : level === 'group' ? t('模块级') : t('系统级（整域）'),
      initial: JSON.stringify({
        description: String(node.description || ''),
        requireLogin: Boolean(node.requireLogin),
        ips: (Array.isArray(node.allowIps) ? node.allowIps : []).join(', '),
        roles: (Array.isArray(node.allowRoles) ? node.allowRoles : []).join(', ')
      }),
      description: String(node.description || ''),
      requireLogin: Boolean(node.requireLogin),
      ips: (Array.isArray(node.allowIps) ? node.allowIps : []).join(', '),
      roles: (Array.isArray(node.allowRoles) ? node.allowRoles : []).join(', '),
      reason: '',
      challengeId: '',
      maskedTarget: '',
      code: '',
      busy: false
    };
  }

  /** 表单当前值串（与 `initial` 同结构，用于比较） */
  const editDirty = computed(() => {
    const e = editing.value;
    if (!e) return false;
    return (
      JSON.stringify({
        description: e.description,
        requireLogin: e.requireLogin,
        ips: e.ips,
        roles: e.roles
      }) !== e.initial
    );
  });

  /** 从表单构造 patch（只带改过的字段；白名单按逗号/空白切分） */
  function buildEditPatch(): {
    patch: Record<string, unknown>;
    description: string;
    requireLogin: boolean;
    ips: string[];
    roles: string[];
  } {
    const e = editing.value;
    const split = (text: string): string[] =>
      text
        .split(/[,，\s]+/)
        .map(x => x.trim())
        .filter(Boolean);
    return {
      patch: {},
      description: e ? e.description.trim() : '',
      requireLogin: e ? e.requireLogin : false,
      ips: e ? split(e.ips) : [],
      roles: e ? split(e.roles) : []
    };
  }

  /** 保存编辑：先直连，遇到 428/409 再走"发码 → 输码 → 重试" */
  async function saveEdit(): Promise<void> {
    const e = editing.value;
    if (!e) return;
    const built = buildEditPatch();

    /* 描述变化才提交：避免把没动过的字段一起写（PATCH 语义） */
    const patch: Record<string, unknown> = {
      requireLogin: built.requireLogin,
      allowIps: built.ips,
      allowRoles: built.roles
    };
    if (built.description) patch.description = built.description;

    e.busy = true;
    try {
      const res = await updateAppApi(appId(), {
        systemKey: e.systemKey,
        groupKey: e.groupKey,
        apiKey: e.apiKey,
        patch
      });
      applyEdited(e, res.node);
      toast.push('已保存');
      editing.value = null;
    } catch (err) {
      const code = (err as { code?: number }).code;
      if (code === 428 || code === 409) {
        await issueEditChallenge(patch);
      } else {
        toast.pushError(err, '保存失败');
      }
    } finally {
      e.busy = false;
    }
  }

  /** 发起编辑的二次认证（原因 4-200 字） */
  async function issueEditChallenge(patch: Record<string, unknown>): Promise<void> {
    const e = editing.value;
    if (!e) return;
    if (e.reason.trim().length < 4) {
      toast.push('请先填写变更原因（至少 4 个字）', 'info');
      return;
    }
    try {
      const res = await appApiStepUpChallenge(appId(), {
        systemKey: e.systemKey,
        groupKey: e.groupKey,
        apiKey: e.apiKey,
        action: 'patch',
        patch,
        reason: e.reason.trim()
      });
      e.challengeId = res.challengeId;
      e.maskedTarget = res.maskedTarget;
      toast.push(`验证码已发送至 ${res.maskedTarget}`, 'info');
    } catch (err) {
      toast.pushError(err, '发起认证失败');
    }
  }

  /** 核验并重试保存 */
  async function confirmEditStepUp(): Promise<void> {
    const e = editing.value;
    if (!e || !e.challengeId || !e.code.trim()) return;
    const built = buildEditPatch();
    const patch: Record<string, unknown> = {
      requireLogin: built.requireLogin,
      allowIps: built.ips,
      allowRoles: built.roles
    };
    if (built.description) patch.description = built.description;

    e.busy = true;
    try {
      const { ticket } = await appApiStepUpVerify(appId(), { challengeId: e.challengeId, code: e.code.trim() });
      const res = await updateAppApi(appId(), {
        systemKey: e.systemKey,
        groupKey: e.groupKey,
        apiKey: e.apiKey,
        patch,
        stepupToken: ticket
      });
      applyEdited(e, res.node);
      toast.push('已保存');
      editing.value = null;
    } catch (err) {
      toast.pushError(err, '保存失败');
    } finally {
      e.busy = false;
    }
  }

  /** 保存成功后把结果写回本地树（不整树重拉，避免丢展开状态） */
  function applyEdited(
    e: { systemKey: string; groupKey?: string; apiKey?: string; level: 'system' | 'group' | 'api' },
    node: AppApiNode | null
  ): void {
    if (!node) return;
    const system = systems.value.find(s => s.key === e.systemKey);
    if (!system) return;
    const target =
      e.level === 'system'
        ? system
        : e.level === 'group'
          ? system.groups.find(g => g.key === e.groupKey)
          : system.groups.find(g => g.key === e.groupKey)?.apis.find(a => a.key === e.apiKey);
    if (!target) return;
    Object.assign(target, {
      description: node.description,
      requireLogin: node.requireLogin,
      allowIps: node.allowIps,
      allowRoles: node.allowRoles
    });
  }

  /** 清空筛选：搜索词与"只看已关闭"一起复位 */
  function clearFilters(): void {
    keyword.value = '';
    onlyDisabled.value = false;
  }

  /** 读策略（失败不阻断面板：默认按"要二次验证"渲染） */
  async function loadPolicy(): Promise<void> {
    try {
      policy.value = await getAppSwitchPolicy();
    } catch {
      /* 忽略：拿不到就按默认严格处理 */
    }
  }

  /** 超管切换策略 */
  async function togglePolicy(): Promise<void> {
    const next = !policy.value.requireStepUp;
    policyBusy.value = true;
    try {
      const res = await setAppSwitchPolicy(next);
      policy.value = { ...policy.value, requireStepUp: res.requireStepUp };
      toast.push(res.requireStepUp ? t('已开启二次验证') : t('已关闭二次验证（仅超管可改）'));
      onChanged?.();
    } catch (err) {
      toast.pushError(err, '调整失败');
    } finally {
      policyBusy.value = false;
    }
  }

  /**
   * 弹窗交互：ESC 关闭 + 打开期间锁背景滚动
   *
   * 锁滚动是为了避免"弹窗后面的表格跟着滚"——弹窗是 Teleport 到 body 的，
   * 不锁的话滚轮事件会落在底下的列表上，视觉像弹窗在漂移。
   */
  /** 弹窗期间挂的 ESC 监听（用 AbortController 统一摘除，避免"关了又开"堆叠监听） */
  let escController: AbortController | null = null;

  watch(editing, open => {
    document.body.style.overflow = open ? 'hidden' : '';
    escController?.abort();
    escController = null;
    if (!open) return;
    escController = new AbortController();
    window.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key === 'Escape') editing.value = null;
      },
      { signal: escController.signal }
    );
  });

  onMounted(() => {
    void load();
    void loadPolicy();
  });

  onBeforeUnmount(() => {
    document.body.style.overflow = '';
    escController?.abort();
    escController = null;
  });
  /* 全部导出：一级页与二级页各取所需，多导无害（`expanded` 系列二级页可能要用） */
  return {
    systems,
    loading,
    error,
    keyword,
    onlyDisabled,
    filtering,
    view,
    matchedCount,
    totalCount,
    disabledCount,
    policy,
    policyBusy,
    busyKey,
    stepup,
    code,
    sending,
    verifying,
    pendingOff,
    editing,
    editDirty,
    expanded,
    expandedGroups,
    nodeKey,
    groupKeyOf,
    systemOpen,
    groupOpen,
    toggleExpand,
    toggleGroup,
    commonPermission,
    permissionKinds,
    blockedTitle,
    systemScale,
    enabledText,
    isDangerous,
    impactOf,
    hit,
    load,
    loadPolicy,
    doToggle,
    onNodeChange,
    confirmOff,
    requestChallenge,
    sendChallengeCode,
    confirmStepUp,
    openEdit,
    saveEdit,
    confirmEditStepUp,
    togglePolicy,
    clearFilters
  };
}

/** 一级页 provide、二级页 inject：两页共用同一份接口树，避免二级页重复拉一次 */
export type AppApisContext = ReturnType<typeof useAppApis>;
export const APP_APIS_KEY: InjectionKey<AppApisContext> = Symbol('appApis');

<script setup lang="ts">
/**
 * 通知中心（管理页）
 *
 * 四个页签是同一份配置的四个切面，不拆成四个路由：渠道 → 模板 → 事件订阅 → 记录
 * 是一条"配好之后怎么发、发没发出去"的直线，拆开会让运维在菜单里来回跳。
 *
 * 页面不写死宽度，交给外层 `.page`；表格列的宽度用 `<colgroup>` 钉住，
 * 内容长了省略号收口（与 `views/system/Apps.vue` 同一套规则）。
 *
 * 渠道清单与字段全部来自 `/notice/v1/channels`（后端常量）：这里只负责把
 * `field.type` 映射成控件，不维护第二份渠道名单。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { computed, onMounted, reactive, ref, watch } from 'vue';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Info,
  MailCheck,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Undo2,
  Users,
  X
} from 'lucide-vue-next';
import AppSwitch from '@/components/ui/AppSwitch.vue';
import NoticeTemplateEditor from '@/components/notice/NoticeTemplateEditor.vue';
import { useToastStore } from '@/stores/toast';
import type { NoticeVariableDef } from '@/utils/notice-markdown';
import { useConfirmStore } from '@/stores/confirm';
import { deptTree, listRoles } from '@/api/system';
import type { DeptNode, RoleRow } from '@/api/types';
import {
  approveNoticeBatch,
  getNoticeStats,
  listBatchReceipts,
  listNoticeBatches,
  recallNoticeBatch,
  retryNoticeBatch,
  saveNoticeDraft,
  scheduleNoticeSend,
  sendDraftBatch
} from '@/api/notice-batches';
import type {
  NoticeBatchRow,
  NoticeBatchStatus,
  NoticeReceiptRow,
  NoticeSendConfig,
  NoticeStats
} from '@/api/notice-batches';
import {
  createNoticeTemplate,
  getNoticeChannelConfig,
  getNoticeChannels,
  getNoticeEvents,
  getNoticeVariables,
  createNoticeEventDef,
  listNoticeEventDefs,
  removeNoticeEventDef,
  restoreNoticeEventDef,
  updateNoticeEventDef,
  listNoticeLogs,
  listNoticeSendRecipients,
  sendNotice,
  listNoticeTemplates,
  removeNoticeTemplate,
  saveNoticeChannelConfig,
  saveNoticeEventSubscriptions,
  testNoticeEmail,
  updateNoticeTemplate,
  uploadNoticeImage,
  NOTICE_TIER_LABELS,
  reviewNoticeTemplate
} from '@/api/notice-center';
import {
  listNoticeAudiences,
  listNoticeRateRules,
  removeNoticeAudience,
  removeNoticeRateRule,
  resolveNoticeAudience,
  saveNoticeAudience,
  saveNoticeRateRule
} from '@/api/notice-governance';
import type { AudienceFilter, NoticeAudience, NoticeRateRule } from '@/api/notice-governance';
import type {
  NoticeChannel,
  NoticeEvent,
  NoticeEventDef,
  NoticeEventDefInput,
  NoticeEventRoute,
  NoticeLogRow,
  NoticeRecipient,
  NoticeTier,
  NoticeTemplate,
  NoticeTemplateFormat,
  NoticeTemplateInput,
  NoticeVariableCatalog
} from '@/api/notice-center';

type TabKey = 'channels' | 'notices' | 'events' | 'approvals' | 'logs';

/** 编辑台提交的数据：格式与变量表必带（接口里是可选项） */
type TemplateSavePayload = NoticeTemplateInput & {
  format: NoticeTemplateFormat;
  variableDefs: NoticeVariableDef[];
};

const toast = useToastStore();
const confirm = useConfirmStore();

/** 页签：顺序即配置顺序 */
const tabs: Array<{ key: TabKey; label: string }> = [
  { key: 'channels', label: '渠道配置' },
  { key: 'notices', label: '通知管理' },
  { key: 'events', label: '事件与治理' },
  { key: 'approvals', label: '审批中心' },
  { key: 'logs', label: '发送记录' }
];
const tab = ref<TabKey>('channels');
/** 通知管理二级导航：模板 / 草稿箱 / 新建通知 */
const noticeSubTab = ref<'templates' | 'drafts' | 'send'>('templates');
/** 事件与治理二级导航：事件路由 / 发送治理 */
const eventSubTab = ref<'routes' | 'governance'>('routes');
const refreshing = ref(false);

/* ── 渠道 ─────────────────────────────────────────────────── */

const channels = ref<NoticeChannel[]>([]);
const activeChannel = ref('email');
const configForm = reactive<Record<string, string | number | boolean | null>>({});
const configLoading = ref(false);
const savingConfig = ref(false);
const testTarget = ref('');
const testing = ref(false);

/** 当前渠道定义（未加载完时为 null，模板里据此渲染空态） */
const activeChannelMeta = computed(() => channels.value.find(channel => channel.id === activeChannel.value) || null);

/** 字段值 → 输入框可用的字符串 */
function fieldValue(key: string): string {
  const value = configForm[key];
  return value === null || value === undefined ? '' : String(value);
}

/** 写入字段（数字也先存字符串，由后端按字段声明还原） */
function setField(key: string, value: string | boolean): void {
  configForm[key] = value;
}

/** 渠道名（模板 / 记录里显示中文） */
function channelLabel(id: string): string {
  return channels.value.find(channel => channel.id === id)?.label || id;
}

/** 多渠道名：策略 A 下一封模板可绑多个渠道，展示时拼成一串 */
function channelLabels(ids: string[]): string {
  return (ids || []).map(channelLabel).join('、') || '—';
}

/* ── 模板 ─────────────────────────────────────────────────── */

/** 可用变量字典：模板编辑器参考区与发送页变量说明共用，后端常量单一来源 */
const variableCatalog = ref<NoticeVariableCatalog | null>(null);

const templates = ref<NoticeTemplate[]>([]);
const templateFilter = ref('');
const templateStatusFilter = ref('');
const templateLanguageFilter = ref('');
/** 语言筛选项：常见语言打底，再并入当前列表里出现过的语言 */
const templateLanguageOptions = computed(() => {
  const set = new Set(['zh-CN', 'en-US']);
  for (const item of templates.value) if (item.language) set.add(item.language);
  return [...set].sort();
});
/** 模板审批状态展示（与 NoticeTemplateEditor 的状态文案同源） */
const TEMPLATE_STATUS_META: Record<string, { label: string; tag: string }> = {
  draft: { label: '草稿', tag: 'tag--off' },
  pending: { label: '待审批', tag: 'tag--info' },
  published: { label: '已发布', tag: 'tag--ok' },
  rejected: { label: '已驳回', tag: '' }
};
const templateDialog = ref(false);
/** 编辑台拿整封模板做初值；null = 新建 */
const editingTemplate = ref<NoticeTemplate | null>(null);

/* ── 事件订阅 ─────────────────────────────────────────────── */

const events = ref<NoticeEvent[]>([]);
/** 后端下发的当前分类：管理员新增分类后自动出现在分组与下拉里 */
const eventCategories = ref<string[]>([]);
/** 路由表格的模板下拉源：只含已发布且启用的模板（由 /events 一并返回） */
const routeTemplates = ref<Array<{ id: number; name: string; language: string; format: string }>>([]);
/** 路由语言：常见语种打底，行里已有的自定义语言会自动并入 */
const ROUTE_LANGUAGES = ['zh-CN', 'zh-TW', 'en-US', 'ja-JP', 'ko-KR'];
function routeLanguageOptions(current: string): string[] {
  const set = new Set(ROUTE_LANGUAGES);
  if (current) set.add(current);
  return [...set];
}
/**
 * 折叠分组（不是合并数据）：同一性质的个人通知仍是一条条独立记录、独立订阅，
 * 只是在矩阵里收进同一个分组。默认收起"用户个人类"——管理员日常关注手动发送的事件。
 */
const collapsedGroups = ref<Set<string>>(new Set(['用户个人类']));

/** 分类顺序（内置优先，自定义分类排后） */
const CATEGORY_ORDER = ['用户个人类', '系统类', '管理员公告'];

/** 按「分类 → 事件」两级分组，分类头可折叠 */
const groupedEvents = computed(() => {
  const groups = new Map<string, NoticeEvent[]>();
  for (const event of events.value) {
    const key = event.category || '其他';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(event);
  }
  const order = [...CATEGORY_ORDER, ...eventCategories.value, ...groups.keys()];
  const unique = order.filter((key, index) => groups.has(key) && order.indexOf(key) === index);
  return unique.map(category => ({
    category,
    events: groups.get(category)!,
    collapsed: collapsedGroups.value.has(category)
  }));
});

/** 切换分类折叠（只改 UI，不动数据） */
function toggleEventGroup(category: string): void {
  const next = new Set(collapsedGroups.value);
  if (next.has(category)) next.delete(category);
  else next.add(category);
  collapsedGroups.value = next;
}

/**
 * 发送页下拉只列「管理员手动下发」的事件。
 * auto 事件（用户创建、登录失败告警等）由业务代码触发，模板编码约定把它们绑在一起；
 * 混进手选场景会让「编码到底按约定还是按人」变成二义性，也从下拉里消失不了那一堆用不上的项。
 */
const manualEventGroups = computed(() =>
  groupedEvents.value
    .map(group => ({ category: group.category, events: group.events.filter(event => event.trigger === 'manual') }))
    .filter(group => group.events.length > 0)
);

/* ── 发送治理：人群包 / 频率规则 / 审批 ───────────────────── */

const audiences = ref<NoticeAudience[]>([]);
const rateRules = ref<NoticeRateRule[]>([]);
const governanceLoading = ref(false);
const audienceDialog = ref(false);
const editingAudienceId = ref<number | null>(null);
const audienceForm = reactive<{ name: string; description: string; filter: AudienceFilter }>({
  name: '',
  description: '',
  filter: { keyword: '', deptId: null, roleId: null, allUsers: false }
});
/** 频率规则草稿：事件码 → 每天上限；未保存的输入不会误落库 */
const rateRuleDraft = reactive<Record<string, number>>({});
/** 人群包解析后带入发送页的收件人（与手选用户合并去重） */
const audienceUserIds = ref<number[]>([]);

/** 人群包筛选条件的中文摘要 */
function describeAudienceFilter(audience: NoticeAudience): string {
  const filter = audience.filter || {};
  if (filter.allUsers) return '全员';
  if (filter.userIds?.length) return `指定 ${filter.userIds.length} 人`;
  const parts: string[] = [];
  if (filter.deptId) parts.push('部门筛选');
  if (filter.roleId) parts.push('角色筛选');
  if (filter.keyword) parts.push(`关键词「${filter.keyword}」`);
  return parts.join(' / ') || '未设置';
}

/** 治理页数据 */
async function loadGovernance(): Promise<void> {
  governanceLoading.value = true;
  try {
    const [audienceRes, ruleRes] = await Promise.all([listNoticeAudiences(), listNoticeRateRules()]);
    audiences.value = audienceRes.rows;
    rateRules.value = ruleRes.rows;
    for (const rule of ruleRes.rows) rateRuleDraft[rule.eventCode] = rule.maxPerDay;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '治理配置加载失败');
  } finally {
    governanceLoading.value = false;
  }
}

/** 新建/编辑人群包 */
function openAudienceDialog(row?: NoticeAudience): void {
  editingAudienceId.value = row?.id ?? null;
  audienceForm.name = row?.name || '';
  audienceForm.description = row?.description || '';
  audienceForm.filter = row?.filter
    ? { ...row.filter }
    : { keyword: '', deptId: null, roleId: null, allUsers: false };
  audienceDialog.value = true;
}

async function saveAudience(): Promise<void> {
  if (!audienceForm.name.trim()) {
    toast.push('请填写人群包名称', 'danger');
    return;
  }
  try {
    await saveNoticeAudience({
      id: editingAudienceId.value ?? undefined,
      name: audienceForm.name.trim(),
      description: audienceForm.description,
      filter: audienceForm.filter
    });
    audienceDialog.value = false;
    toast.push('人群包已保存');
    await loadGovernance();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '保存失败', 'danger');
  }
}

async function deleteAudience(row: NoticeAudience): Promise<void> {
  const ok = await confirm.ask({ title: '删除人群包', message: `确定删除「${row.name}」？` });
  if (!ok) return;
  try {
    await removeNoticeAudience(row.id);
    toast.push('已删除');
    await loadGovernance();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '删除失败', 'danger');
  }
}

/** 把人群包解析成当前用户列表，带入发送页 */
async function applyAudience(row: NoticeAudience): Promise<void> {
  try {
    const res = await resolveNoticeAudience(row.id);
    audienceUserIds.value = res.userIds;
    tab.value = 'notices';
    noticeSubTab.value = 'send';
    toast.push(`「${row.name}」已解析出 ${res.total} 人，已带入发送页`);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '解析失败', 'danger');
  }
}

async function saveRateRule(eventCode: string): Promise<void> {
  try {
    await saveNoticeRateRule({ eventCode, maxPerDay: Number(rateRuleDraft[eventCode]) || 0 });
    toast.push('频率规则已保存');
    await loadGovernance();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '保存失败', 'danger');
  }
}

async function deleteRateRule(eventCode: string): Promise<void> {
  try {
    await removeNoticeRateRule(eventCode);
    delete rateRuleDraft[eventCode];
    toast.push('已删除规则（恢复不限）');
    await loadGovernance();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '删除失败', 'danger');
  }
}

/** 启用 / 停用频率规则：不改动已填的上限，只切开关 */
async function toggleRateRule(eventCode: string): Promise<void> {
  const rule = rateRules.value.find(item => item.eventCode === eventCode);
  const isEnabled = rule ? rule.enabled !== false : false;
  try {
    await saveNoticeRateRule({
      eventCode,
      maxPerDay: Number(rateRuleDraft[eventCode]) || rule?.maxPerDay || 0,
      enabled: !isEnabled
    });
    toast.push(isEnabled ? '已停用' : '已启用');
    await loadGovernance();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '操作失败', 'danger');
  }
}

/** 审批中心：模板发布 / 驳回 */
async function reviewTemplateRow(tpl: NoticeTemplate, action: 'publish' | 'reject'): Promise<void> {
  const ok = await confirm.ask({
    title: action === 'publish' ? '发布模板' : '驳回模板',
    message: `确认${action === 'publish' ? '发布' : '驳回'}模板「${tpl.name}」？`,
    confirmText: action === 'publish' ? '发布' : '驳回',
    danger: action === 'reject'
  });
  if (!ok) return;
  try {
    await reviewNoticeTemplate(tpl.id, action);
    toast.push(action === 'publish' ? '模板已发布' : '模板已驳回');
    await loadTemplates();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '审批失败', 'danger');
  }
}

/** 记录页的批次审批 */
async function approveBatchRow(batch: NoticeBatchRow, approved: boolean): Promise<void> {
  try {
    await approveNoticeBatch(batch.id, approved);
    toast.push(approved ? '已审批通过，可继续发送或等待定时执行' : '已驳回');
    await Promise.all([loadBatches(), loadLogs()]);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '审批失败', 'danger');
  }
}

/* ── 手动发送 ─────────────────────────────────────────────── */
const sendEventCode = ref('');
/** 接收人范围：all = 全员（状态正常用户）/ pick = 指定用户 */
const sendScope = ref<'all' | 'pick'>('pick');
const sendPayloadText = ref('{}');
const sendForcePopup = ref(false);
const sending = ref(false);
/** 指定模板：'' = 自动按事件码 + 渠道匹配；数字 = 手选任一启用模板（编码无硬性要求） */
const sendTemplateId = ref<number | ''>('');
/** 模板选择方式：auto = 由事件码匹配；specific = 从卡片列表手选 */
const sendTemplateMode = ref<'auto' | 'specific'>('auto');
/** 显式发送渠道：空 = 不限制（自动按订阅 / 手选模板的渠道）；非空 = 只发这些渠道 */
const sendChannels = ref<string[]>([]);
/** 变量填写方式：form = 按模板声明的变量逐项填；json = 高级原始 JSON */
const payloadMode = ref<'form' | 'json'>('form');
/** 随通知发送的图片（上传后得到的站内 URL），最多 6 张 */
const sendImages = ref<string[]>([]);
/** 站内消息卡片按钮：只有站内渠道会渲染，邮件/飞书仍按模板正文投递 */
const sendCardActions = ref<Array<{ label: string; action: string; url: string }>>([]);
const uploadingImage = ref(false);
const imageInput = ref<HTMLInputElement | null>(null);
const payloadFields = reactive<Record<string, string>>({});
/** 本次会话里最近一次投递结果；带批次号时可直达该批回执 */
const lastSendResult = ref<{ tone: 'ok' | 'danger'; text: string; batchId?: number } | null>(null);
/** 「定时发送」的输入展开态与选定时间（datetime-local 的本地时间串） */
const scheduleOpen = ref(false);
const scheduleAt = ref('');
const scheduling = ref(false);
const savingDraft = ref(false);

/* ── 用户选择器（对接用户列表，支持搜索、部门/角色筛选、翻页、多选） ── */
const recipientKeyword = ref('');
/** 搜索框的镜像：回车/点查询才真正触发搜索，避免边打边刷 */
const recipientKeywordApplied = ref('');
const recipientRows = ref<NoticeRecipient[]>([]);
const recipientTotal = ref(0);
const recipientPage = ref(1);
const RECIPIENT_PAGE_SIZE = 10;
const recipientLoading = ref(false);
/** 已选用户（id → user）：跨页保持选中 */
const selectedUsers = ref<NoticeRecipient[]>([]);
/** 部门 / 角色筛选（空字符串 = 不限） */
const recipientDeptId = ref<number | ''>('');
const recipientRoleId = ref<number | ''>('');
const deptOptions = ref<Array<{ id: number; name: string }>>([]);
const roleOptions = ref<Array<{ id: number; name: string }>>([]);
/** 不受筛选影响的全量正常用户数，用于「全员」提示与确认文案 */
const normalUserTotal = ref(0);

async function loadRecipients(): Promise<void> {
  recipientLoading.value = true;
  try {
    const res = await listNoticeSendRecipients({
      keyword: recipientKeywordApplied.value,
      deptId: recipientDeptId.value === '' ? undefined : recipientDeptId.value,
      roleId: recipientRoleId.value === '' ? undefined : recipientRoleId.value,
      pageNum: recipientPage.value,
      pageSize: RECIPIENT_PAGE_SIZE
    });
    recipientRows.value = res.rows;
    recipientTotal.value = res.total;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '用户列表加载失败', 'danger');
  } finally {
    recipientLoading.value = false;
  }
}

/** 部门树摊平成下拉项：用全角空格呈现层级，选中的仍是最底下那一级部门 */
async function loadRecipientFilters(): Promise<void> {
  try {
    const [tree, roles] = await Promise.all([deptTree(), listRoles({ pageNum: 1, pageSize: 200 })]);
    const flat: Array<{ id: number; name: string }> = [];
    const walk = (nodes: DeptNode[], depth: number): void => {
      for (const node of nodes) {
        flat.push({ id: node.id, name: `${'　'.repeat(depth)}${node.name}` });
        walk(node.children || [], depth + 1);
      }
    };
    walk(tree, 0);
    deptOptions.value = flat;
    roleOptions.value = roles.rows.map((role: RoleRow) => ({ id: role.id, name: role.name }));
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '部门与角色列表加载失败', 'danger');
  }
}

/** 全员模式文案里的「当前正常用户总数」，单独取一次，不受部门/角色筛选影响 */
async function loadNormalUserTotal(): Promise<void> {
  try {
    const res = await listNoticeSendRecipients({ pageNum: 1, pageSize: 1 });
    normalUserTotal.value = res.total;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '用户总数加载失败', 'danger');
  }
}

function searchRecipients(): void {
  recipientKeywordApplied.value = recipientKeyword.value.trim();
  recipientPage.value = 1;
  void loadRecipients();
}

/** 部门 / 角色下拉变化：沿用已输入的关键词，回到第一页重新查 */
function resetRecipientQuery(): void {
  recipientPage.value = 1;
  void loadRecipients();
}

function gotoRecipientPage(target: number): void {
  if (target < 1 || target > Math.max(1, Math.ceil(recipientTotal.value / RECIPIENT_PAGE_SIZE))) return;
  recipientPage.value = target;
  void loadRecipients();
}

function isSelected(user: NoticeRecipient): boolean {
  return selectedUsers.value.some(item => item.id === user.id);
}

function toggleUser(user: NoticeRecipient, checked: boolean): void {
  selectedUsers.value = checked
    ? [...selectedUsers.value.filter(item => item.id !== user.id), user]
    : selectedUsers.value.filter(item => item.id !== user.id);
}

function removeSelected(user: NoticeRecipient): void {
  selectedUsers.value = selectedUsers.value.filter(item => item.id !== user.id);
}

function clearSelected(): void {
  selectedUsers.value = [];
}

/** 全选/取消当前页（跨页已选的保持不变） */
function toggleCurrentPage(checked: boolean): void {
  const pageIds = new Set(recipientRows.value.map(user => user.id));
  selectedUsers.value = checked
    ? [...selectedUsers.value.filter(user => !pageIds.has(user.id)), ...recipientRows.value.filter(user => !isSelected(user))]
    : selectedUsers.value.filter(user => !pageIds.has(user.id));
}

/** 当前页是否全被勾选（用于表头复选框的半选/全选态） */
const currentPageAllSelected = computed(
  () => recipientRows.value.length > 0 && recipientRows.value.every(user => isSelected(user))
);

/** 清空搜索关键词 */
function clearRecipientKeyword(): void {
  recipientKeyword.value = '';
  searchRecipients();
}

const recipientPages = computed(() => Math.max(1, Math.ceil(recipientTotal.value / RECIPIENT_PAGE_SIZE)));
const sendEvent = computed(() => events.value.find(event => event.code === sendEventCode.value) || null);
const sendForceAllowed = computed(() => Boolean(sendEvent.value?.forcePopup));

/** 当前事件路由表里启用的模板 id：路由表决定「哪个事件的哪一路用哪封模板」 */
const recommendedTemplateIds = computed<Set<number>>(() => {
  const ids = (sendEvent.value?.routes || [])
    .filter(route => route.enabled && route.autoExecute && route.templateId)
    .map(route => route.templateId as number);
  return new Set(ids);
});

/** 被当前事件路由引用的模板排在候选前面；模板本身不绑定事件，仅由路由决定推荐关系 */
function isRecommendedTemplate(template: NoticeTemplate): boolean {
  return recommendedTemplateIds.value.has(template.id);
}

/** 可选渠道：只列已接入的，未接入渠道选了也只会记 failed，没必要让人误选 */
const selectableChannels = computed(() => channels.value.filter(channel => channel.implemented));

/** 「发哪一封」候选：全部启用模板（模板只决定内容，渠道由路由/显式选择决定），被当前事件路由引用的排前面 */
const sendTemplates = computed(() =>
  templates.value
    .filter(template => template.enabled)
    .slice()
    .sort((a, b) => Number(isRecommendedTemplate(b)) - Number(isRecommendedTemplate(a)))
);
const recommendedTemplates = computed(() => sendTemplates.value.filter(isRecommendedTemplate));
const otherTemplates = computed(() => sendTemplates.value.filter(template => !isRecommendedTemplate(template)));

const sendTemplateChosen = computed(() =>
  typeof sendTemplateId.value === 'number'
    ? templates.value.find(template => template.id === sendTemplateId.value) || null
    : null
);

/** 已选渠道的中文摘要（确认弹窗与投递摘要共用） */
const sendChannelText = computed(() =>
  sendChannels.value.length ? sendChannels.value.map(channelLabel).join('、') : '自动（按事件路由 / 偏好）'
);

/**
 * 渠道与模板正交：渠道决定"发到哪"，模板决定"发哪一封内容"。
 * 选了站内模板也可以同时勾邮件 —— 两路都收到这封模板的内容。
 * 因此改渠道不清模板、选模板也不改渠道，二者互不干涉。
 */
function toggleSendChannel(id: string): void {
  sendChannels.value = sendChannels.value.includes(id)
    ? sendChannels.value.filter(channel => channel !== id)
    : [...sendChannels.value, id];
}

function clearSendChannels(): void {
  sendChannels.value = [];
}

function chooseSendTemplate(template: NoticeTemplate): void {
  sendTemplateMode.value = 'specific';
  sendTemplateId.value = template.id;
}

/**
 * 强弹写入的是站内消息，判据按「本次实际投递有没有站内那一路」来定：
 *   · 显式渠道 → 必须包含站内，否则后端明确拒绝；
 *   · 未选渠道 → 看事件默认渠道与路由表里启用的渠道，都没有站内就没有载体。
 * 模板只决定内容、不决定渠道，手选模板不再影响这个判断。
 */
const effectiveRouteChannels = computed<string[]>(() => {
  const routes = (sendEvent.value?.routes || [])
    .filter(route => route.enabled && route.autoExecute)
    .map(route => route.channel);
  return [...new Set([...(sendEvent.value?.defaultChannels || []), ...routes])];
});

const popupBlockedByTemplate = computed(() => {
  if (sendChannels.value.length > 0) return !sendChannels.value.includes('inapp');
  return !effectiveRouteChannels.value.includes('inapp');
});

/* ── 发送预览与摘要 ───────────────────────────────────────── */

/** 模板变量可能是字符串 / 双编码 JSON（历史数据），统一归一成字符串数组 */
function normalizeTemplateVars(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(item => String(item)).filter(Boolean);
  if (typeof value !== 'string' || !value.trim()) return [];
  let text = value.trim();
  for (let depth = 0; depth < 3 && text.startsWith('"'); depth += 1) {
    try {
      const inner = JSON.parse(text);
      if (typeof inner !== 'string') break;
      text = inner.trim();
    } catch {
      break;
    }
  }
  if (text.startsWith('[')) {
    try {
      const arr = JSON.parse(text);
      if (Array.isArray(arr)) return arr.map(item => String(item)).filter(Boolean);
    } catch {
      /* 落到按逗号拆 */
    }
  }
  return text
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

/** 用 payload 渲染模板里的 {{变量}}；未提供的保留占位，让管理员一眼看到还缺什么 */
function renderTemplateText(text: string, data: Record<string, unknown>): string {
  return String(text || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key: string) => {
    const value = data[key];
    return value === undefined || value === null || value === '' ? match : String(value);
  });
}

/** 正文可能是 HTML，预览只取可读文本（不 v-html，避免模板内容注入） */
function toPreviewText(text: string): string {
  return String(text || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 预览取「手选模板」；自动模式取第一封推荐模板，没有则展示兜底说明 */
const previewTemplate = computed(
  () => sendTemplateChosen.value || recommendedTemplates.value[0] || sendTemplates.value[0] || null
);

/** 发送页变量输入框 */
interface SendVarField {
  key: string;
  label: string;
  description: string;
  example: string;
}

/**
 * 变量声明来自模板（手选用手选模板，自动模式用推荐模板）。
 * 有 defs 时用中文名 / 说明 / 示例，老模板只有变量名时按 key 兜底。
 */
const sendVarFields = computed<SendVarField[]>(() => {
  const defs = previewTemplate.value?.variableDefs;
  if (Array.isArray(defs) && defs.length) {
    return defs
      .map(def => ({
        key: String(def.key || '').trim(),
        label: String(def.label || '').trim(),
        description: String(def.description || '').trim(),
        example: String(def.example || '').trim()
      }))
      .filter(item => item.key);
  }
  return normalizeTemplateVars(previewTemplate.value?.variables).map(key => ({
    key,
    label: key,
    description: '',
    example: ''
  }));
});
const sendVariables = computed(() => sendVarFields.value.map(item => item.key));

/** 明确告诉管理员：用户资料类变量系统会自动补，不用在这里手填 */
const autoVariableHint = computed(() => {
  const all = variableCatalog.value?.global || [];
  const auto = all.filter(item => item.autoFilled);
  if (!auto.length) return '';
  const keys = auto.slice(0, 5).map(item => item.key).join(' / ');
  return `${keys} 等 ${auto.length} 个用户资料变量由系统按收件人自动补齐，不用手填；这里只填事件参数。`;
});

/** 已填写的变量（供预览替换）；payload 非法时不渲染成脏数据 */
const parsedPayload = computed<Record<string, unknown>>(() => {
  try {
    const value = JSON.parse(sendPayloadText.value || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
});

const previewSubject = computed(() =>
  renderTemplateText(previewTemplate.value?.subject || sendEvent.value?.label || '通知', parsedPayload.value) || '通知'
);
const previewBody = computed(() => {
  if (!previewTemplate.value) {
    return '当前事件还没有匹配的模板，会只用标题发出。在「模板」页签新建对应模板后，这里会实时展示效果。';
  }
  return toPreviewText(renderTemplateText(previewTemplate.value.body, parsedPayload.value)) || '（正文为空）';
});
const previewChannel = computed(
  () => sendChannels.value[0] || effectiveRouteChannels.value[0] || 'inapp'
);
/** 多选渠道时预览顶部出现切换标签；内容共用一份，只换渠道名 */
const previewChannels = computed<string[]>(() =>
  sendChannels.value.length > 1 ? [...sendChannels.value] : [previewChannel.value]
);
const previewTab = ref('');
const activePreviewChannel = computed(() => {
  const list = previewChannels.value;
  if (list.includes(previewTab.value)) return previewTab.value;
  if (list.includes(previewChannel.value)) return previewChannel.value;
  return list[0] || previewChannel.value;
});

/** 图片提示按实际会投递的渠道生成：提到哪些渠道由渠道本身决定 */
const imageChannelIds = computed(() =>
  sendChannels.value.length ? sendChannels.value : effectiveRouteChannels.value
);
const imageHint = computed(() => {
  const ids = imageChannelIds.value;
  const inapp = ids.includes('inapp');
  const email = ids.includes('email');
  const where = inapp && email
    ? '站内消息和邮件都会带上图片'
    : inapp
      ? '站内消息会带上图片'
      : email
        ? '邮件会带上图片'
        : '当前所选渠道暂不展示图片';
  return `${where}；单张不超过 5MB，最多 6 张`;
});
const recipientSummary = computed(() =>
  sendScope.value === 'all'
    ? normalUserTotal.value > 0
      ? `全员 · ${normalUserTotal.value} 位正常用户`
      : '全员 · 所有正常用户'
    : `指定用户 · 手选 ${selectedUsers.value.length} 人${audienceUserIds.value.length ? ` + 人群包 ${audienceUserIds.value.length} 人` : ''}`
);
const missingVariables = computed(() => sendVariables.value.filter(key => {
  const value = parsedPayload.value[key];
  return value === undefined || value === null || value === '';
}));
/** 指定用户模式下的接收人总数：手选用户 + 人群包解析结果（与 buildSendConfig 的 explicitIds 同源） */
const explicitRecipientCount = computed(() =>
  new Set([...selectedUsers.value.map(user => user.id), ...audienceUserIds.value]).size
);
const sendWarnings = computed<string[]>(() => {
  const list: string[] = [];
  if (!sendEventCode.value) list.push('还没选事件');
  if (sendScope.value === 'pick' && explicitRecipientCount.value === 0) list.push('还没选接收人：手选用户或带入人群包');
  if (missingVariables.value.length) list.push(`变量未填：${missingVariables.value.join('、')}`);
  if (sendForcePopup.value && popupBlockedByTemplate.value) list.push('强弹需要站内渠道，已自动取消');
  return list;
});

/** 只有「没事件 / 没接收人 / 正在发送」才禁用按钮；变量未填只提醒，不拦着发 */
const sendBlocked = computed(
  () => sending.value || !sendEventCode.value || (sendScope.value === 'pick' && explicitRecipientCount.value === 0)
);

/** 切换模板选择方式；回到「自动」时清掉手选 id，避免状态残留 */
function selectTemplateMode(mode: 'auto' | 'specific'): void {
  sendTemplateMode.value = mode;
  if (mode === 'auto') {
    sendTemplateId.value = '';
  } else if (sendTemplateId.value === '' && sendTemplates.value.length) {
    sendTemplateId.value = sendTemplates.value[0].id;
  }
}

/** 渠道/模板变化导致强弹没有站内载体时，自动取消勾选 */
watch(popupBlockedByTemplate, blocked => {
  if (blocked) sendForcePopup.value = false;
});

/** 变量声明变化时补齐 / 清掉表单字段，保留已填内容 */
watch(sendVariables, variables => {
  for (const key of Object.keys(payloadFields)) {
    if (!variables.includes(key)) delete payloadFields[key];
  }
  for (const key of variables) {
    if (!(key in payloadFields)) payloadFields[key] = '';
  }
}, { immediate: true });

/** 表单填写 → 同步回 sendPayloadText（接口仍只收 JSON，保持单一出口） */
watch(payloadFields, fields => {
  if (payloadMode.value !== 'form') return;
  const payload: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (String(value).trim()) payload[key] = String(value);
  }
  sendPayloadText.value = JSON.stringify(payload);
}, { deep: true });

/** 切换填写方式：JSON → 表单时把已写的值回填，避免"内容消失"的错觉 */
function setPayloadMode(mode: 'form' | 'json'): void {
  if (mode === 'form') {
    try {
      const parsed = JSON.parse(sendPayloadText.value || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
          if (key in payloadFields) payloadFields[key] = value === undefined || value === null ? '' : String(value);
        }
      }
    } catch {
      /* JSON 非法时不回填，保留表单现有内容；提交时仍会给出明确报错 */
    }
  }
  payloadMode.value = mode;
}

/** 选图上传：成功后把 URL 加入待发列表；失败只提示，不打断正在填的表单 */
async function onPickImages(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files || []);
  input.value = '';
  if (!files.length) return;
  if (sendImages.value.length + files.length > 6) {
    toast.push('一次最多带 6 张图片');
    return;
  }
  uploadingImage.value = true;
  try {
    for (const file of files) {
      const result = await uploadNoticeImage(file);
      if (!sendImages.value.includes(result.url)) sendImages.value.push(result.url);
    }
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '图片上传失败');
  } finally {
    uploadingImage.value = false;
  }
}

function removeImage(url: string): void {
  sendImages.value = sendImages.value.filter(item => item !== url);
}

/** 卡片按钮编辑：最多 8 个，新增时给个可改的占位而不是空行 */
function addCardAction(): void {
  if (sendCardActions.value.length >= 8) {
    toast.push('一张卡片最多 8 个按钮');
    return;
  }
  // 默认「仅跳转」：管理员填了链接就是跳转按钮；若默认 read，会和 url 一起投递，
  // 前端渲染时动作反而被链接盖掉，配置意图和用户看到的对不上。
  sendCardActions.value.push({ label: '', action: '', url: '' });
}

function removeCardAction(index: number): void {
  sendCardActions.value.splice(index, 1);
}

/** 只有填了文案且给了安全链接或动作的行才投递；其余静默丢弃，避免脏数据进库 */
function validCardActions(): Array<{ label: string; action?: string; url?: string }> {
  return sendCardActions.value.flatMap(item => {
    const label = item.label.trim().slice(0, 24);
    const rawUrl = item.url.trim();
    const action = item.action.trim();
    const url = /^https?:\/\//i.test(rawUrl) ? rawUrl.slice(0, 500) : '';
    if (!label || (!action && !url)) return [];
    return [{ label, ...(action ? { action } : {}), ...(url ? { url } : {}) }];
  }).slice(0, 8);
}

/** 订阅矩阵只列已接入渠道：待接入渠道显示开关也无法投递，只会误导 */
const eventChannels = ref<Array<{ id: string; label: string; implemented: boolean }>>([]);
const dirtyEvents = ref<Set<string>>(new Set());
const savingEvents = ref(false);

/* ── 事件类型管理（增删改 / 自定义发送码） ─────────────────── */

/** 事件定义弹窗表格列数：常量化，避免空态行手写 colspan 与表头对不上 */
const EVENT_DEF_COLUMNS = 7;
const EVENT_VAR_COLUMNS = 5;
const AUDIENCE_COLUMNS = 4;
const RATE_RULE_COLUMNS = 5;

const eventDefs = ref<NoticeEventDef[]>([]);
/** 事件类型管理列表弹窗（与新建/编辑表单分开，避免关掉表单就退出管理页） */
const eventDefListDialog = ref(false);
const eventDefDialog = ref(false);
const eventDefsLoading = ref(false);
const savingEventDef = ref(false);
/** null = 新建；否则编辑已有事件（code 不可改） */
const editingEventDefCode = ref<string | null>(null);
const eventDefForm = reactive<NoticeEventDefInput>({
  code: '',
  label: '',
  description: '',
  trigger: 'manual',
  category: '系统类',
  tier: 'normal',
  defaultChannels: ['inapp'],
  userConfigurable: true,
  personalChannelsAllowed: true,
  variables: [],
  enabled: true,
  sortOrder: 0
});

/** 事件定义表单里的变量行，直接复用编辑台的变量定义形状 */
const eventDefVariables = ref<NoticeVariableDef[]>([]);

/** 打开事件类型管理列表 */
async function openEventDefList(): Promise<void> {
  await loadEventDefs();
  eventDefListDialog.value = true;
}

/** 新增事件类型 */
function openEventDefDialog(def?: NoticeEventDef): void {
  editingEventDefCode.value = def?.code ?? null;
  const source: NoticeEventDefInput = def ?? {
    code: '',
    label: '',
    description: '',
    trigger: 'manual',
    category: '系统类',
    tier: 'normal',
    defaultChannels: ['inapp'],
    userConfigurable: true,
    personalChannelsAllowed: true,
    variables: [],
    enabled: true,
    sortOrder: 0
  };
  Object.assign(eventDefForm, {
    ...source,
    code: def ? def.code : '',
    variables: Array.isArray(source.variables) ? source.variables : []
  });
  eventDefVariables.value = Array.isArray(source.variables)
    ? source.variables.map(item => ({ ...item }))
    : [];
  eventDefDialog.value = true;
}

/** 事件类型清单（含被删除的内置事件，提供恢复入口） */
async function loadEventDefs(): Promise<void> {
  eventDefsLoading.value = true;
  try {
    const res = await listNoticeEventDefs();
    eventDefs.value = res.definitions;
    eventCategories.value = res.categories;
    if (res.channels?.length) eventChannels.value = res.channels.filter(channel => channel.implemented);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '事件类型加载失败');
  } finally {
    eventDefsLoading.value = false;
  }
}

/** 保存事件类型（新建或编辑） */
async function saveEventDef(): Promise<void> {
  const code = eventDefForm.code.trim();
  if (!code) {
    toast.push('请填写事件码', 'danger');
    return;
  }
  if (!eventDefForm.label?.trim()) {
    toast.push('请填写事件名称', 'danger');
    return;
  }
  savingEventDef.value = true;
  try {
    const payload: NoticeEventDefInput = {
      ...eventDefForm,
      code,
      label: eventDefForm.label.trim(),
      category: (eventDefForm.category || '其他').trim(),
      variables: eventDefVariables.value.filter(item => item.key?.trim())
    };
    if (editingEventDefCode.value) await updateNoticeEventDef(editingEventDefCode.value, payload);
    else await createNoticeEventDef(payload);
    eventDefDialog.value = false;
    toast.push('事件类型已保存');
    await Promise.all([loadEventDefs(), loadEvents()]);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '保存失败', 'danger');
  } finally {
    savingEventDef.value = false;
  }
}

/** 删除事件类型（内置事件只从清单移除，业务触发仍保留） */
async function deleteEventDef(def: NoticeEventDef): Promise<void> {
  const ok = await confirm.ask({
    title: '删除事件类型',
    message: def.builtin
      ? `「${def.label}」是内置事件：将从清单移除，但业务代码仍会按原规则触发。确定吗？`
      : `确定删除「${def.label}」？历史消息仍可查看，之后不再出现在发送与订阅清单里。`
  });
  if (!ok) return;
  try {
    await removeNoticeEventDef(def.code);
    toast.push('已删除');
    await Promise.all([loadEventDefs(), loadEvents()]);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '删除失败', 'danger');
  }
}

/** 恢复被删除的事件类型 */
async function restoreEventDef(def: NoticeEventDef): Promise<void> {
  try {
    await restoreNoticeEventDef(def.code);
    toast.push('已恢复');
    await Promise.all([loadEventDefs(), loadEvents()]);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '恢复失败', 'danger');
  }
}

/** 变量行操作（与模板编辑台同一形状，便于复制粘贴） */
function addEventDefVariable(): void {
  eventDefVariables.value.push({ key: '', label: '', description: '', defaultValue: '', required: false, example: '' });
}
function removeEventDefVariable(index: number): void {
  eventDefVariables.value.splice(index, 1);
}

/* ── 发送记录 ─────────────────────────────────────────────── */

/** 投递日志在后端带 batch_id；老数据可能没有，这里按可选处理 */
type LogRowWithBatch = NoticeLogRow & { batchId?: number | null };

const logs = ref<LogRowWithBatch[]>([]);
const logTotal = ref(0);
const logStatus = ref<'' | 'sent' | 'failed'>('');
/** 发送记录来源筛选：手动（默认）/ 自动 / 相关模块 / 全部 */
const logSource = ref<'' | 'manual' | 'auto' | 'module'>('manual');
/** 列筛选：渠道 / 事件；排序：白名单列 + 方向 */
const logChannel = ref('');
const logEventCode = ref('');
const logSortBy = ref<'createdAt' | 'eventCode' | 'channel' | 'status'>('createdAt');
const logSortOrder = ref<'asc' | 'desc'>('desc');
const logPage = ref(1);
const LOG_PAGE_SIZE = 20;
const logsLoading = ref(false);
/** 日志表列数（含批次列），空态跨列用 */
const logColumns = 7;

/** 日志总页数（空集时仍是 1，避免"第 0 / 0 页"） */
const logPages = computed(() => Math.max(1, Math.ceil(logTotal.value / LOG_PAGE_SIZE)));

/** 时间显示（后端给 ISO，转本地格式；解析失败原样返回） */
function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', { hour12: false });
}

/* ── 批次与统计 ───────────────────────────────────────────── */
const batches = ref<NoticeBatchRow[]>([]);
const batchTotal = ref(0);
const batchPage = ref(1);
const batchStatus = ref<'' | NoticeBatchStatus>('');
const batchSortBy = ref<'createdAt' | 'id' | 'status' | 'scheduledAt'>('createdAt');
const batchSortOrder = ref<'asc' | 'desc'>('desc');
const BATCH_PAGE_SIZE = 10;
const batchesLoading = ref(false);
const batchPages = computed(() => Math.max(1, Math.ceil(batchTotal.value / BATCH_PAGE_SIZE)));

/** 统计时间窗：近 7 / 30 天 */
const statsDays = ref<7 | 30>(30);
const stats = ref<NoticeStats | null>(null);
const statsLoading = ref(false);
const readRateText = computed(() =>
  stats.value ? `${(stats.value.readRate * 100).toFixed(1)}%` : '—'
);
const openRateText = computed(() =>
  stats.value?.openRate == null ? '—' : `${(stats.value.openRate * 100).toFixed(1)}%`
);
const clickRateText = computed(() =>
  stats.value?.clickRate == null ? '—' : `${(stats.value.clickRate * 100).toFixed(1)}%`
);

const BATCH_STATUS_META: Record<NoticeBatchStatus, { label: string; tag: string }> = {
  draft: { label: '草稿', tag: '' },
  pending_approval: { label: '待审批', tag: 'tag--info' },
  scheduled: { label: '待发送', tag: 'tag--info' },
  processing: { label: '发送中', tag: 'tag--info' },
  sent: { label: '已发送', tag: 'tag--ok' },
  failed: { label: '失败', tag: 'tag--off' },
  cancelled: { label: '已取消', tag: '' },
  recalled: { label: '已撤回', tag: '' },
  rejected: { label: '已驳回', tag: 'tag--off' }
};

/** 后端新增状态但前端还没同步时按原值显示，不让整张表因为一个未知枚举崩掉 */
function batchStatusMeta(status: string): { label: string; tag: string } {
  return BATCH_STATUS_META[status as NoticeBatchStatus] || { label: status || '未知状态', tag: '' };
}

/** 回执弹窗状态（单份，按批次重填） */
const receipt = reactive<{
  open: boolean;
  loading: boolean;
  batchId: number | null;
  rows: NoticeReceiptRow[];
  total: number;
  readCount: number;
}>({ open: false, loading: false, batchId: null, rows: [], total: 0, readCount: 0 });

function eventLabel(code: string): string {
  return events.value.find(event => event.code === code)?.label || code;
}

/* ── 加载 ─────────────────────────────────────────────────── */

let channelsLoaded = false;

/** 渠道清单（只拉一次；刷新按钮会强制重拉） */
async function loadChannels(force = false): Promise<void> {
  if (channelsLoaded && !force) return;
  channels.value = await getNoticeChannels();
  channelsLoaded = true;
  if (!channels.value.some(channel => channel.id === activeChannel.value) && channels.value[0]) {
    activeChannel.value = channels.value[0].id;
  }
}

/** 某渠道的配置 */
async function loadConfig(type: string): Promise<void> {
  configLoading.value = true;
  try {
    const config = await getNoticeChannelConfig(type);
    for (const key of Object.keys(configForm)) delete configForm[key];
    Object.assign(configForm, config);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '配置加载失败');
  } finally {
    configLoading.value = false;
  }
}

/**
 * 模板列表：不传 channel = 全部（发送页用）；传 channel = 模板页签的筛选结果。
 * 发送页不能用带筛选的列表，否则模板页筛成「邮件」后站内模板就从发送页消失了。
 */
async function loadTemplates(channel?: string): Promise<void> {
  try {
    const query: { channel?: string; status?: NoticeTemplate['status']; language?: string } = {};
    if (channel) query.channel = channel;
    // 只有模板子页签用筛选；新建通知页拉模板是为了预览，不能被这里的筛选状态影响
    if (tab.value === 'notices' && noticeSubTab.value === 'templates') {
      if (templateStatusFilter.value) query.status = templateStatusFilter.value as NoticeTemplate['status'];
      if (templateLanguageFilter.value) query.language = templateLanguageFilter.value;
    }
    const res = await listNoticeTemplates(query);
    templates.value = res.rows;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '模板加载失败');
  }
}

/** 可用变量表：失败不影响主流程，编辑器退回「本模板声明的变量」 */
async function loadVariables(): Promise<void> {
  try {
    variableCatalog.value = await getNoticeVariables();
  } catch {
    /* 字典只是辅助信息，加载失败不打断通知配置 */
  }
}

/** 事件清单 + 全局订阅 */
async function loadEvents(): Promise<void> {
  try {
    const res = await getNoticeEvents();
    events.value = res.events;
    eventCategories.value = res.categories || [];
    eventChannels.value = (res.channels || []).filter(channel => channel.implemented);
    routeTemplates.value = res.templates || [];
    dirtyEvents.value = new Set();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '事件加载失败');
  }
}

/** 发送记录 */
async function loadLogs(): Promise<void> {
  logsLoading.value = true;
  try {
    const now = new Date();
    const from = new Date(now.getTime() - statsDays.value * 24 * 60 * 60 * 1000);
    const res = await listNoticeLogs({
      status: logStatus.value === '' ? undefined : logStatus.value,
      source: logSource.value || undefined,
      channel: logChannel.value || undefined,
      eventCode: logEventCode.value || undefined,
      // 统计卡说"近 N 天"，明细就必须同窗，否则点进去的条数和统计对不上
      dateFrom: from.toISOString(),
      dateTo: now.toISOString(),
      sortBy: logSortBy.value,
      sortOrder: logSortOrder.value,
      pageNum: logPage.value,
      pageSize: LOG_PAGE_SIZE
    });
    logs.value = res.rows;
    logTotal.value = res.total;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '记录加载失败');
  } finally {
    logsLoading.value = false;
  }
}

/** 批次列表 */
async function loadBatches(): Promise<void> {
  batchesLoading.value = true;
  try {
    const res = await listNoticeBatches({
      status: batchStatus.value || undefined,
      sortBy: batchSortBy.value,
      sortOrder: batchSortOrder.value,
      pageNum: batchPage.value,
      pageSize: BATCH_PAGE_SIZE
    });
    batches.value = res.rows;
    batchTotal.value = res.total;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '批次列表加载失败', 'danger');
  } finally {
    batchesLoading.value = false;
  }
}

/** 统计卡片：近 7 / 30 天，时间窗由前端算好后传给后端 */
async function loadStats(): Promise<void> {
  statsLoading.value = true;
  try {
    const now = new Date();
    const from = new Date(now.getTime() - statsDays.value * 24 * 60 * 60 * 1000);
    stats.value = await getNoticeStats(from.toISOString(), now.toISOString());
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '统计加载失败', 'danger');
  } finally {
    statsLoading.value = false;
  }
}

function setStatsDays(days: 7 | 30): void {
  if (statsDays.value === days) return;
  statsDays.value = days;
  void loadStats();
  // 统计卡切换 7/30 天后，明细列表必须跟着换窗并回到第一页，否则条数对不上
  if (tab.value === 'logs') {
    logPage.value = 1;
    void loadLogs();
  }
}

function gotoBatchPage(page: number): void {
  const target = Math.min(Math.max(page, 1), batchPages.value);
  if (target === batchPage.value) return;
  batchPage.value = target;
  void loadBatches();
}

/** 打开某批次回执：用户 / 已读时间 / 强弹确认时间 */
async function openReceipt(batchId: number): Promise<void> {
  receipt.open = true;
  receipt.batchId = batchId;
  receipt.rows = [];
  receipt.total = 0;
  receipt.readCount = 0;
  receipt.loading = true;
  try {
    const res = await listBatchReceipts(batchId);
    receipt.rows = res.rows;
    receipt.total = res.total;
    receipt.readCount = res.readCount;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '回执加载失败', 'danger');
  } finally {
    receipt.loading = false;
  }
}

function closeReceipt(): void {
  receipt.open = false;
}

/** 批次操作成功后三张表一起刷新，避免状态与日志对不上 */
async function reloadRecordViews(): Promise<void> {
  await Promise.all([loadBatches(), loadLogs(), loadStats()]);
}

async function doSendDraftBatch(batch: NoticeBatchRow): Promise<void> {
  const ok = await confirm.ask({
    title: '立即发送草稿',
    message: `确认现在发出批次 ${batch.id}（${eventLabel(batch.eventCode)}）？发出后会立即开始投递。`,
    confirmText: '立即发送',
    danger: true
  });
  if (!ok) return;
  try {
    await sendDraftBatch(batch.id);
    toast.push(`批次 ${batch.id} 已开始发送`);
    await reloadRecordViews();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '发送失败', 'danger');
  }
}

async function doRetryBatch(batch: NoticeBatchRow): Promise<void> {
  const ok = await confirm.ask({
    title: '重发失败投递',
    message: `确认只重发批次 ${batch.id} 中失败的接收人？已经成功的不会重复收到。`,
    confirmText: '重发',
    danger: true
  });
  if (!ok) return;
  try {
    const { batch: updated } = await retryNoticeBatch(batch.id);
    toast.push(updated?.retried ? `已重发 ${updated.retried} 条` : '该批次没有可重发的失败投递');
    await reloadRecordViews();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '重发失败', 'danger');
  }
}

async function doRecallBatch(batch: NoticeBatchRow): Promise<void> {
  const ok = await confirm.ask({
    title: '撤回批次',
    message: `确认撤回批次 ${batch.id}？该批次尚未查看的站内消息会被收起，收件人将无法再打开。`,
    confirmText: '撤回',
    danger: true
  });
  if (!ok) return;
  try {
    await recallNoticeBatch(batch.id);
    toast.push(`批次 ${batch.id} 已撤回`);
    await reloadRecordViews();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '撤回失败', 'danger');
  }
}

/**
 * 立刻发 / 存草稿 / 定时发三种方式共用的校验与配置：
 * 事件、接收人、200 上限、变量对象都在这里拦一次，确认文案只描述各自后果。
 */
function buildSendConfig(): { config: NoticeSendConfig; event: NoticeEvent; useAllUsers: boolean } | null {
  if (!sendEventCode.value) {
    toast.push('请选择事件', 'danger');
    return null;
  }
  const useAllUsers = sendScope.value === 'all';
  // 手选用户与人群包解析结果合并去重：两者都是"指定收件人"，不能互相覆盖
  const explicitIds = [...new Set([...selectedUsers.value.map(user => user.id), ...audienceUserIds.value])];
  if (!useAllUsers && explicitIds.length === 0) {
    toast.push('请选择接收人：手选用户、带入人群包，或切换为「全员」', 'danger');
    return null;
  }
  if (!useAllUsers && explicitIds.length > 200) {
    toast.push('指定用户单次最多 200 人；再多请改用「全员」或分批发送', 'danger');
    return null;
  }

  let payload: Record<string, unknown> = {};
  const raw = sendPayloadText.value.trim();
  if (raw) {
    try {
      payload = JSON.parse(raw);
    } catch {
      toast.push('变量内容不是合法 JSON', 'danger');
      return null;
    }
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      toast.push('变量内容必须是键值对象', 'danger');
      return null;
    }
  }

  return {
    event: sendEvent.value!,
    useAllUsers,
    config: {
      eventCode: sendEventCode.value,
      userIds: useAllUsers ? [] : explicitIds,
      payload,
      forcePopup: sendForceAllowed.value && sendForcePopup.value,
      allUsers: useAllUsers,
      // 自动模式不提交 templateId：后端 schema 要求 integer≥1，传 null 会在鉴权前 400。
      // 手选模式才带该字段；axios 序列化会忽略 undefined。
      templateId: typeof sendTemplateId.value === 'number' ? sendTemplateId.value : undefined,
      channels: sendChannels.value.length ? [...sendChannels.value] : undefined,
      images: [...sendImages.value],
      cardActions: validCardActions()
    }
  };
}

/** 确认框正文：发给谁、发哪封、走哪些渠道，一次摊开 */
function describeSend(event: NoticeEvent): string {
  const templateText = sendTemplateChosen.value
    ? `指定模板「${sendTemplateChosen.value.name}」（#${sendTemplateChosen.value.id} · ${sendTemplateChosen.value.language || 'zh-CN'}）`
    : '按事件路由自动匹配模板';
  return (
    `事件：${event.label}（${event.code}）；接收人：${recipientSummary.value}；` +
    `渠道：${sendChannelText.value}；内容：${templateText}；图片：${sendImages.value.length} 张；` +
    `卡片按钮：${validCardActions().length} 个；` +
    `送达策略：${NOTICE_TIER_LABELS[event.tier || 'normal']}` +
    (sendForceAllowed.value && sendForcePopup.value && event.tier !== 'popup' ? ' + 强制弹窗' : '')
  );
}

async function submitSend(): Promise<void> {
  const prepared = buildSendConfig();
  if (!prepared) return;
  const { config, event, useAllUsers } = prepared;
  const ok = await confirm.ask({
    title: '确认发送通知',
    message: `${describeSend(event)}。发送后不可撤回，请核对后再继续。`,
    confirmText: '确认发送',
    danger: useAllUsers || (sendForceAllowed.value && sendForcePopup.value)
  });
  if (!ok) return;

  sending.value = true;
  try {
    const summary = await sendNotice(config);
    const text = summary.error
      ? `发送失败：${summary.error}`
      : `已受理 ${summary.total} 人 · 成功 ${summary.sent} · 失败 ${summary.failed} · 跳过 ${summary.skipped}` +
        (summary.batchId ? ` · 批次 ${summary.batchId}` : '');
    lastSendResult.value = { tone: summary.error ? 'danger' : 'ok', text, batchId: summary.batchId };
    toast.push(text, summary.error ? 'danger' : 'ok');
    await reloadRecordViews();
  } catch (err) {
    const text = err instanceof Error ? err.message : '发送失败';
    lastSendResult.value = { tone: 'danger', text };
    toast.push(text, 'danger');
  } finally {
    sending.value = false;
  }
}

/** 存为草稿：配置留到服务端，强调不会发出去 */
async function submitDraft(): Promise<void> {
  const prepared = buildSendConfig();
  if (!prepared) return;
  const { config, event } = prepared;
  const ok = await confirm.ask({
    title: '确认保存草稿',
    message: `${describeSend(event)}。保存草稿不会发送，之后可以在发送记录里继续发送。`,
    confirmText: '确认保存'
  });
  if (!ok) return;

  savingDraft.value = true;
  try {
    const { batch } = await saveNoticeDraft(config);
    const text = `草稿已保存，批次 ${batch.id}；保存草稿不会发送`;
    lastSendResult.value = { tone: 'ok', text, batchId: batch.id };
    toast.push(text);
    await loadBatches();
  } catch (err) {
    const text = err instanceof Error ? err.message : '保存草稿失败';
    lastSendResult.value = { tone: 'danger', text };
    toast.push(text, 'danger');
  } finally {
    savingDraft.value = false;
  }
}

/** 定时发送：datetime-local 转 ISO，强调按指定时间发送 */
async function submitSchedule(): Promise<void> {
  if (!scheduleAt.value) {
    toast.push('请选择发送时间', 'danger');
    return;
  }
  const when = new Date(scheduleAt.value);
  if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
    toast.push('请选择未来的发送时间', 'danger');
    return;
  }
  const prepared = buildSendConfig();
  if (!prepared) return;
  const { config, event, useAllUsers } = prepared;
  const ok = await confirm.ask({
    title: '确认定时发送',
    message: `${describeSend(event)}。将按指定时间发送（${formatTime(when.toISOString())}）；到点前可以在发送记录里撤回。`,
    confirmText: '确认定时',
    danger: useAllUsers || (sendForceAllowed.value && sendForcePopup.value)
  });
  if (!ok) return;

  scheduling.value = true;
  try {
    const { batch } = await scheduleNoticeSend(config, when.toISOString());
    const text = `已安排定时发送，批次 ${batch.id}，时间 ${formatTime(batch.scheduledAt || when.toISOString())}`;
    lastSendResult.value = { tone: 'ok', text, batchId: batch.id };
    toast.push(text);
    scheduleOpen.value = false;
    scheduleAt.value = '';
    await loadBatches();
  } catch (err) {
    const text = err instanceof Error ? err.message : '定时发送失败';
    lastSendResult.value = { tone: 'danger', text };
    toast.push(text, 'danger');
  } finally {
    scheduling.value = false;
  }
}

/** 从发送页跳到记录页核对本次投递结果 */
function goSendLogs(): void {
  tab.value = 'logs';
  void loadLogs();
}

/** 结果条直达本次批次的回执 */
function viewLastReceipt(): void {
  const id = lastSendResult.value?.batchId;
  if (!id) return;
  tab.value = 'logs';
  void loadLogs();
  void openReceipt(id);
}

/** 当前页签刷新 */
async function refreshCurrent(): Promise<void> {
  refreshing.value = true;
  try {
    if (tab.value === 'channels') await Promise.all([loadChannels(true), loadConfig(activeChannel.value)]);
    else if (tab.value === 'notices') {
      await loadTemplates(templateFilter.value);
      await Promise.all([loadEvents(), loadBatches(), loadRecipients(), loadRecipientFilters(), loadNormalUserTotal()]);
    } else if (tab.value === 'events') await Promise.all([loadEvents(), loadGovernance()]);
    else if (tab.value === 'approvals') await Promise.all([loadBatches(), loadTemplates()]);
    else await Promise.all([loadLogs(), loadBatches(), loadStats()]);
  } finally {
    refreshing.value = false;
  }
}

/* ── 渠道操作 ─────────────────────────────────────────────── */

/** 切换渠道：先清空旧表单再拉新配置，避免上一个渠道的字段串进来 */
async function selectChannel(id: string): Promise<void> {
  if (activeChannel.value === id) return;
  activeChannel.value = id;
  for (const key of Object.keys(configForm)) delete configForm[key];
  await loadConfig(id);
}

/** 保存渠道配置 */
async function saveConfig(): Promise<void> {
  savingConfig.value = true;
  try {
    await saveNoticeChannelConfig(activeChannel.value, { ...configForm });
    toast.push('配置已保存');
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '保存失败');
  } finally {
    savingConfig.value = false;
  }
}

/** 发送测试邮件 */
async function sendTest(): Promise<void> {
  const email = testTarget.value.trim();
  if (!email) {
    toast.push('请填写接收测试邮件的邮箱');
    return;
  }
  testing.value = true;
  try {
    await testNoticeEmail(email);
    toast.push('测试邮件已发出，请查收');
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '发送失败');
  } finally {
    testing.value = false;
  }
}

/* ── 模板操作 ─────────────────────────────────────────────── */

/** 老模板没有格式字段，一律按纯文本展示 */
function templateFormat(template: NoticeTemplate): NoticeTemplateFormat {
  return template.format === 'markdown' ? 'markdown' : 'text';
}

/** 打开新建 */
function openCreateTemplate(): void {
  if (events.value.length === 0) void loadEvents();
  editingTemplate.value = null;
  templateDialog.value = true;
}

/** 打开编辑（历史模板只有变量列表，由编辑台补齐成变量表） */
function openEditTemplate(template: NoticeTemplate): void {
  editingTemplate.value = template;
  templateDialog.value = true;
}

/** 编辑台校验通过后提交；后端仍可能返回错误，沿用原来的中文提示 */
async function onTemplateSaved(payload: TemplateSavePayload): Promise<void> {
  const id = editingTemplate.value?.id;
  try {
    if (id) {
      await updateNoticeTemplate(id, payload);
      toast.push('模板已保存');
    } else {
      await createNoticeTemplate(payload);
      toast.push('模板已创建');
    }
    templateDialog.value = false;
    await loadTemplates(templateFilter.value);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '保存失败');
  }
}

/** 删除模板 */
async function removeTemplate(template: NoticeTemplate): Promise<void> {
  const ok = await confirm.ask({
    title: '删除模板',
    message: `确认删除模板「${template.name}」？删除后该事件会回落到兜底正文。`,
    confirmText: '删除',
    danger: true
  });
  if (!ok) return;
  try {
    await removeNoticeTemplate(template.id);
    toast.push('已删除');
    await loadTemplates(templateFilter.value);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '删除失败');
  }
}

/* ── 事件订阅 ─────────────────────────────────────────────── */

/** 只标脏，点保存才落库 */
function markEventDirty(code: string): void {
  const next = new Set(dirtyEvents.value);
  next.add(code);
  dirtyEvents.value = next;
}

/** 新增一条路由：默认挑一个还没用过的渠道，锁定事件固定 email */
function addRoute(event: NoticeEvent): void {
  if (!event.routes) event.routes = [];
  if (event.routes.length >= 50) {
    toast.push('单个事件最多 50 条路由', 'danger');
    return;
  }
  const locked = isEmailOnlyEvent(event);
  const used = new Set(event.routes.map(route => route.channel));
  const channel = locked
    ? 'email'
    : eventChannels.value.find(item => !used.has(item.id))?.id || eventChannels.value[0]?.id;
  if (!channel) {
    toast.push('还没有可用渠道，请先在「渠道配置」里接入', 'danger');
    return;
  }
  const route: NoticeEventRoute = {
    eventCode: event.code,
    channel,
    templateId: null,
    language: 'zh-CN',
    enabled: true,
    autoExecute: true,
    priority: 0,
    conditions: null
  };
  event.routes.push(route);
  markEventDirty(event.code);
}

function removeRoute(event: NoticeEvent, index: number): void {
  if (!event.routes) return;
  event.routes.splice(index, 1);
  markEventDirty(event.code);
}

function updateRoute(event: NoticeEvent, index: number, patch: Partial<NoticeEventRoute>): void {
  if (!event.routes || !event.routes[index]) return;
  event.routes[index] = { ...event.routes[index], ...patch };
  markEventDirty(event.code);
}

/** 模板下拉的 value 是字符串，空串代表「不选模板、走兜底正文」 */
function onRouteTemplate(event: NoticeEvent, index: number, raw: Event): void {
  const value = (raw.target as HTMLSelectElement).value;
  updateRoute(event, index, { templateId: value ? Number(value) : null });
}

function onRoutePriority(event: NoticeEvent, index: number, raw: Event): void {
  const value = Number((raw.target as HTMLInputElement).value);
  updateRoute(event, index, { priority: Number.isFinite(value) ? value : 0 });
}

/**
 * 锁定事件（userConfigurable=false）由系统统一按 defaultChannels 投递，个人无法改渠道：
 * 用户个人类（注册/停用/登录失败）都是 ['email'] 仅邮件必达。这些事件在订阅表里
 * 只有邮件开关有意义，其余渠道给无效开关会误导管理员以为配了会生效，故渲染成占位说明。
 * 判据与后端 isEventLocked(event) 一致，避免前后端不一致。
 */
function isEmailOnlyEvent(event: NoticeEvent): boolean {
  return event.userConfigurable === false;
}

/** 是否已有未保存的订阅修改 */
const hasDirtyEvents = computed(() => dirtyEvents.value.size > 0);

/** 保存全部变更的事件（逐事件提交，任一失败即停止并保留未保存标记） */
async function saveEvents(): Promise<void> {
  const codes = [...dirtyEvents.value];
  if (codes.length === 0) return;
  savingEvents.value = true;
  try {
    for (const code of codes) {
      const event = events.value.find(item => item.code === code);
      if (!event) continue;
      const updated = await saveNoticeEventSubscriptions(code, { routes: event.routes || [] });
      const index = events.value.findIndex(item => item.code === code);
      if (index >= 0) {
        events.value[index] = {
          ...events.value[index],
          routes: updated.routes || [],
          subscriptions: updated.subscriptions
        };
      }
      dirtyEvents.value.delete(code);
    }
    dirtyEvents.value = new Set(dirtyEvents.value);
    toast.push('订阅已保存');
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '保存失败');
  } finally {
    savingEvents.value = false;
  }
}

/* ── 日志操作 ─────────────────────────────────────────────── */

/** 状态 / 列筛选变化：回到第一页再查 */
function resetLogPage(): void {
  logPage.value = 1;
  void loadLogs();
}

/** 排序走后端：翻页后仍是全局有序，而不是"当前页重排一遍" */
function toggleLogSort(column: 'createdAt' | 'eventCode' | 'channel' | 'status'): void {
  if (logSortBy.value === column) {
    logSortOrder.value = logSortOrder.value === 'desc' ? 'asc' : 'desc';
  } else {
    logSortBy.value = column;
    logSortOrder.value = 'desc';
  }
  resetLogPage();
}

function toggleBatchSort(column: 'createdAt' | 'id' | 'status' | 'scheduledAt'): void {
  if (batchSortBy.value === column) {
    batchSortOrder.value = batchSortOrder.value === 'desc' ? 'asc' : 'desc';
  } else {
    batchSortBy.value = column;
    batchSortOrder.value = 'desc';
  }
  batchPage.value = 1;
  void loadBatches();
}

function resetBatchPage(): void {
  batchPage.value = 1;
  void loadBatches();
}

/** 翻页 */
function gotoLogPage(page: number): void {
  const target = Math.min(Math.max(page, 1), logPages.value);
  if (target === logPage.value) return;
  logPage.value = target;
  void loadLogs();
}

/** 当前页导出 CSV：带 BOM，Excel 直接打开不乱码 */
function exportLogsCsv(): void {
  if (logs.value.length === 0) {
    toast.push('当前页没有可导出的记录', 'danger');
    return;
  }
  /**
   * CSV 单元格转义：
   * 1. 双引号加倍，避免破坏 CSV 结构；
   * 2. 以 = + - @ 或制表符/回车开头的值加单引号前缀 —— Excel/WPS 会把这些当公式执行，
   *    事件名/邮箱/错误文案来自外部输入，可能被构造成公式注入（数据外带/执行命令）。
   *    前置单引号在 Excel 里显示为普通文本，不影响阅读。
   */
  const quote = (value: unknown): string => {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows = [
    ['时间', '事件', '渠道', '接收人', '批次', '状态', '错误'].map(quote).join(','),
    ...logs.value.map(log =>
      [
        formatTime(log.createdAt),
        `${log.eventLabel}（${log.eventCode}）`,
        log.channelLabel,
        log.target || '',
        log.batchId ? String(log.batchId) : '',
        log.status === 'sent' ? '成功' : '失败',
        log.error || ''
      ]
        .map(quote)
        .join(',')
    )
  ];
  const blob = new Blob([`\ufeff${rows.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `notice-logs-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  toast.push(`已导出当前页 ${logs.value.length} 条记录`);
}

/* ── 生命周期 ─────────────────────────────────────────────── */

watch(tab, key => {
  if (key === 'notices') {
    void loadTemplates(templateFilter.value);
    void loadBatches();
    if (events.value.length === 0) void loadEvents();
    if (recipientRows.value.length === 0) void loadRecipients();
    if (deptOptions.value.length === 0) void loadRecipientFilters();
    if (normalUserTotal.value === 0) void loadNormalUserTotal();
  } else if (key === 'events') {
    if (events.value.length === 0) void loadEvents();
    void loadGovernance();
  } else if (key === 'approvals') {
    if (events.value.length === 0) void loadEvents();
    void loadBatches();
    void loadTemplates();
  } else if (key === 'logs') {
    if (events.value.length === 0) void loadEvents();
    void loadLogs();
    void loadBatches();
    void loadStats();
  } else void loadConfig(activeChannel.value);
});

/* 换事件 = 换一封全新的通知：模板、变量值、图片、卡片按钮、渠道全部重置 */
watch(sendEventCode, code => {
  sendTemplateId.value = '';
  sendTemplateMode.value = 'auto';
  sendImages.value = [];
  sendCardActions.value = [];
  sendChannels.value = [];
  // 删掉旧 key 让 watch(sendVariables) 按新事件的变量声明重建；上个事件的值不能混进来
  for (const key of Object.keys(payloadFields)) delete payloadFields[key];
  sendPayloadText.value = '{}';
  payloadMode.value = 'form';
  if (!events.value.find(event => event.code === code)?.forcePopup) sendForcePopup.value = false;
});

onMounted(async () => {
  try {
    await loadVariables();
    await loadChannels();
    await loadConfig(activeChannel.value);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '通知配置加载失败');
  }
});
</script>

<template>
  <div>
    <div class="page__head">
      <h2 class="page__title">通知中心</h2>
      <span class="page__sub">渠道、模板、事件订阅与发送记录</span>
    </div>

    <div class="filterbar">
      <div class="tabbar">
        <button
          v-for="item in tabs"
          :key="item.key"
          class="tab"
          :class="{ 'is-on': tab === item.key }"
          type="button"
          @click="tab = item.key"
        >
          {{ item.label }}
        </button>
      </div>
      <div class="filterbar__actions">
        <button class="btn btn--sm" type="button" :disabled="refreshing" @click="refreshCurrent">
          <RefreshCw :size="15" :class="{ 'is-spinning': refreshing }" /> 刷新
        </button>
      </div>
    </div>

    <!-- 渠道配置 -->
    <section v-if="tab === 'channels'" class="panel notice-split">
      <aside class="notice-channels">
        <button
          v-for="channel in channels"
          :key="channel.id"
          class="notice-channel"
          :class="{ 'is-on': channel.id === activeChannel }"
          type="button"
          @click="selectChannel(channel.id)"
        >
          <span class="notice-channel__name">{{ channel.label }}</span>
          <span :class="['tag', channel.implemented ? 'tag--ok' : 'tag--off']">
            {{ channel.implemented ? '已接入' : '待接入' }}
          </span>
        </button>
        <p v-if="channels.length === 0" class="notice-channels__empty">正在加载渠道…</p>
      </aside>

      <div class="notice-detail">
        <header class="panel__head">
          <span class="panel__title">{{ activeChannelMeta?.label || '渠道配置' }}</span>
          <span class="notice-note">{{ activeChannelMeta?.description }}</span>
        </header>

        <div class="panel__body">
          <p v-if="configLoading" class="notice-state">正在加载配置…</p>

          <div v-else-if="!activeChannelMeta || (activeChannelMeta.fields || []).length === 0" class="notice-channel-empty">
            <div class="table-empty">
              <Info :size="26" aria-hidden="true" />
              <p class="table-empty__title">这个渠道无需配置</p>
              <span class="table-empty__sub">
                {{ activeChannel === 'inapp'
                  ? '站内消息直接写入用户的消息中心，不依赖外部账号或密钥，开箱即用。'
                  : '该渠道目前没有可填写的配置项。' }}
              </span>
            </div>
          </div>

          <form v-else class="notice-form" @submit.prevent="saveConfig">
            <div v-for="field in activeChannelMeta?.fields || []" :key="field.key" class="field">
              <span class="field__label">
                {{ field.label }}<span v-if="field.required" class="field__required">*</span>
              </span>

              <AppSwitch
                v-if="field.type === 'boolean'"
                :model-value="Boolean(configForm[field.key])"
                :label="field.label"
                @update:model-value="value => setField(field.key, value)"
              />

              <select
                v-else-if="field.type === 'select'"
                class="select"
                :value="fieldValue(field.key)"
                :aria-label="field.label"
                @change="setField(field.key, ($event.target as HTMLSelectElement).value)"
              >
                <option value="">请选择</option>
                <option v-for="option in field.options || []" :key="option.value" :value="option.value">
                  {{ option.label }}
                </option>
              </select>

              <input
                v-else
                class="input"
                :type="field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text'"
                :value="fieldValue(field.key)"
                :placeholder="field.placeholder || ''"
                :aria-label="field.label"
                @input="setField(field.key, ($event.target as HTMLInputElement).value)"
              />

              <span v-if="field.hint" class="field__hint">{{ field.hint }}</span>
            </div>

            <div class="notice-form__actions">
              <button class="btn btn--primary" type="submit" :disabled="savingConfig">保存配置</button>
              <span v-if="activeChannelMeta && !activeChannelMeta.implemented" class="notice-warn">
                该渠道尚未接入：配置会保存，但发送时按「通道未接入」记失败
              </span>
            </div>
          </form>

          <div v-if="activeChannel === 'email'" class="notice-test">
            <span class="notice-test__title">发送测试邮件</span>
            <div class="notice-test__row">
              <input v-model="testTarget" class="input" type="email" placeholder="接收测试邮件的邮箱" />
              <button class="btn btn--sm" type="button" :disabled="testing" @click="sendTest">
                <MailCheck :size="15" /> 发送
              </button>
            </div>
            <span class="field__hint">使用当前已保存的 SMTP 配置；先保存再测试。</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 通知管理：模板 / 草稿箱 / 新建通知 -->
    <nav v-if="tab === 'notices'" class="subtabbar" aria-label="通知管理子导航">
      <button type="button" :class="{ 'is-on': noticeSubTab === 'templates' }" @click="noticeSubTab = 'templates'">模板管理</button>
      <button type="button" :class="{ 'is-on': noticeSubTab === 'drafts' }" @click="noticeSubTab = 'drafts'">草稿箱</button>
      <button type="button" :class="{ 'is-on': noticeSubTab === 'send' }" @click="noticeSubTab = 'send'">新建通知</button>
    </nav>

    <!-- 模板 -->
    <section v-if="tab === 'notices' && noticeSubTab === 'templates'" class="panel">
      <header class="panel__head">
        <span class="panel__title">模板</span>
        <span class="notice-note">
          编码用于自动发送时匹配事件；手动发送可以直接选任意模板，不要求命名一致
        </span>
        <div class="filterbar__actions">
          <select v-model="templateFilter" class="select notice-filter" @change="loadTemplates(templateFilter)">
            <option value="">全部渠道</option>
            <option v-for="channel in channels" :key="channel.id" :value="channel.id">{{ channel.label }}</option>
          </select>
          <select v-model="templateStatusFilter" class="select notice-filter" aria-label="按审批状态筛选" @change="loadTemplates(templateFilter)">
            <option value="">全部状态</option>
            <option value="draft">草稿</option>
            <option value="pending">待审批</option>
            <option value="published">已发布</option>
            <option value="rejected">已驳回</option>
          </select>
          <select v-model="templateLanguageFilter" class="select notice-filter" aria-label="按语言筛选" @change="loadTemplates(templateFilter)">
            <option value="">全部语言</option>
            <option v-for="lang in templateLanguageOptions" :key="lang" :value="lang">{{ lang }}</option>
          </select>
          <button class="btn btn--primary btn--sm" type="button" @click="openCreateTemplate">
            <Plus :size="15" /> 新建模板
          </button>
        </div>
      </header>

      <div class="table-wrap">
        <table class="table table--plain-head">
          <colgroup>
            <col style="width: 30%" />
            <col style="width: 10%" />
            <col style="width: 14%" />
            <col style="width: 10%" />
            <col style="width: 20%" />
            <col style="width: 16%" />
          </colgroup>
          <thead>
            <tr>
              <th>名称</th>
              <th>语言</th>
              <th>状态</th>
              <th>版本</th>
              <th>变量</th>
              <th class="col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="template in templates" :key="template.id">
              <td :title="template.name">
                <span class="notice-tpl-name">{{ template.name }}</span>
                <span :class="['tag', templateFormat(template) === 'markdown' ? 'tag--info' : 'tag--off', 'notice-tpl-format']">
                  {{ templateFormat(template) === 'markdown' ? 'Markdown' : '纯文本' }}
                </span>
              </td>
              <td><span class="tag tag--off notice-tpl-lang">{{ template.language || 'zh-CN' }}</span></td>
              <td>
                <span :class="['tag', TEMPLATE_STATUS_META[template.status || 'draft'].tag]">
                  {{ TEMPLATE_STATUS_META[template.status || 'draft'].label }}
                </span>
                <span :class="['tag', template.enabled ? 'tag--ok' : 'tag--off']">
                  {{ template.enabled ? '启用' : '停用' }}
                </span>
              </td>
              <td class="mono notice-tpl-version">v{{ template.version || 1 }}</td>
              <td :title="(template.variables || []).join(', ')">
                {{ (template.variables || []).length ? `${(template.variables || []).length} 个` : '—' }}
              </td>
              <td class="col-actions">
                <button
                  class="btn btn--ghost btn--sm btn--icon"
                  type="button"
                  title="编辑模板"
                  aria-label="编辑模板"
                  @click="openEditTemplate(template)"
                >
                  <Pencil :size="15" />
                </button>
                <button
                  class="btn btn--ghost btn--sm btn--icon notice-danger"
                  type="button"
                  title="删除模板"
                  aria-label="删除模板"
                  @click="removeTemplate(template)"
                >
                  <Trash2 :size="15" />
                </button>
              </td>
            </tr>
            <tr v-if="templates.length === 0">
              <td colspan="6" class="table-empty-cell">
                <div class="table-empty">
                  <FileText :size="24" aria-hidden="true" />
                  <p class="table-empty__title">还没有模板</p>
                  <span class="table-empty__sub">自动发送按事件路由匹配模板；手动发送可以直接选任意已启用的模板</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 事件与治理：事件路由 / 发送治理 -->
    <nav v-if="tab === 'events'" class="subtabbar" aria-label="事件与治理子导航">
      <button type="button" :class="{ 'is-on': eventSubTab === 'routes' }" @click="eventSubTab = 'routes'">事件订阅</button>
      <button type="button" :class="{ 'is-on': eventSubTab === 'governance' }" @click="eventSubTab = 'governance'">发送治理</button>
    </nav>

    <!-- 事件订阅 -->
    <section v-if="tab === 'events' && eventSubTab === 'routes'" class="panel">
      <header class="panel__head">
        <span class="panel__title">事件默认订阅</span>
        <span class="notice-note">这里是「用户没设置过」时的默认值；同类通知按分类折叠，但每条仍各自独立配置</span>
        <div class="filterbar__actions">
          <button class="btn btn--sm" type="button" @click="openEventDefList">
            <Pencil :size="14" aria-hidden="true" /> 管理事件类型
          </button>
          <button
            class="btn btn--primary btn--sm"
            type="button"
            :disabled="!hasDirtyEvents || savingEvents"
            @click="saveEvents"
          >
            保存订阅
          </button>
        </div>
      </header>

      <div class="table-wrap">
        <table class="table table--plain-head">
          <colgroup>
            <col style="width: 16%" />
            <col style="width: 13%" />
            <col style="width: 11%" />
            <col style="width: 28%" />
            <col style="width: 20%" />
            <col style="width: 12%" />
          </colgroup>
          <thead>
            <tr>
              <th>事件</th>
              <th>渠道</th>
              <th>语言</th>
              <th>模板</th>
              <th>执行</th>
              <th class="col-actions">优先级 / 操作</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="group in groupedEvents" :key="group.category">
              <!-- 分类头只折叠显示；每个事件、每条路由仍是独立行，不合并数据 -->
              <tr class="notice-category notice-category--toggle" @click="toggleEventGroup(group.category)">
                <td colspan="6">
                  <ChevronDown v-if="!group.collapsed" :size="14" aria-hidden="true" />
                  <ChevronRight v-else :size="14" aria-hidden="true" />
                  {{ group.category }}
                  <span class="notice-category__count">{{ group.events.length }}</span>
                  <span class="notice-category__hint">{{ group.collapsed ? '展开' : '收起' }}</span>
                </td>
              </tr>
              <template v-if="!group.collapsed">
                <template v-for="event in group.events" :key="event.code">
                  <tr class="notice-route-event">
                    <td colspan="6">
                      <span class="notice-event__label">{{ event.label }}</span>
                      <span class="mono notice-event__code">{{ event.code }}</span>
                      <span v-if="event.tier && event.tier !== 'normal'" class="tag notice-tier" :class="`notice-tier--${event.tier}`">
                        {{ NOTICE_TIER_LABELS[event.tier] }}
                      </span>
                      <span class="notice-event__desc" :title="event.description">{{ event.description }}</span>
                      <button class="btn btn--ghost btn--sm" type="button" @click="addRoute(event)">
                        <Plus :size="13" aria-hidden="true" /> 新增路由
                      </button>
                    </td>
                  </tr>
                  <tr
                    v-for="(route, index) in event.routes || []"
                    :key="`${route.channel}|${route.language}|${index}`"
                    class="notice-route-row"
                  >
                    <td class="mono notice-route-event-cell">{{ event.code }}</td>
                    <td>
                      <select
                        v-model="route.channel"
                        class="input"
                        :disabled="isEmailOnlyEvent(event)"
                        @change="markEventDirty(event.code)"
                      >
                        <option
                          v-for="channel in (isEmailOnlyEvent(event) ? eventChannels.filter(item => item.id === 'email') : eventChannels)"
                          :key="channel.id"
                          :value="channel.id"
                        >{{ channel.label }}</option>
                      </select>
                    </td>
                    <td>
                      <select v-model="route.language" class="input" @change="markEventDirty(event.code)">
                        <option v-for="language in routeLanguageOptions(route.language)" :key="language" :value="language">{{ language }}</option>
                      </select>
                    </td>
                    <td>
                      <select class="input" :value="route.templateId ?? ''" @change="onRouteTemplate(event, index, $event)">
                        <option value="">按内容兜底（不选模板）</option>
                        <option v-for="tpl in routeTemplates.filter(item => item.language === route.language)" :key="tpl.id" :value="tpl.id">
                          #{{ tpl.id }} {{ tpl.name }}
                        </option>
                        <option v-for="tpl in routeTemplates.filter(item => item.language !== route.language)" :key="tpl.id" :value="tpl.id">
                          #{{ tpl.id }} {{ tpl.name }}（{{ tpl.language }}）
                        </option>
                      </select>
                    </td>
                    <td>
                      <div class="notice-route-flags">
                        <AppSwitch
                          :model-value="route.autoExecute !== false"
                          label="自动执行"
                          @update:model-value="value => updateRoute(event, index, { autoExecute: value })"
                        />
                        <AppSwitch
                          :model-value="route.enabled !== false"
                          label="启用"
                          @update:model-value="value => updateRoute(event, index, { enabled: value })"
                        />
                      </div>
                    </td>
                    <td class="notice-route-ops">
                      <input
                        class="input"
                        type="number"
                        :value="route.priority"
                        title="优先级，数值大者优先"
                        @change="onRoutePriority(event, index, $event)"
                      />
                      <button
                        class="btn btn--ghost btn--sm btn--icon"
                        type="button"
                        title="删除路由"
                        aria-label="删除路由"
                        @click="removeRoute(event, index)"
                      >
                        <Trash2 :size="14" />
                      </button>
                    </td>
                  </tr>
                  <tr v-if="!(event.routes || []).length" class="notice-route-empty">
                    <td colspan="6">该事件还没有路由行；不配置时自动发送只用兜底正文。点「新增路由」开始配置。</td>
                  </tr>
                </template>
              </template>
            </template>
            <tr v-if="events.length === 0">
              <td colspan="6" class="table-empty-cell">
                <div class="table-empty">
                  <FileText :size="24" aria-hidden="true" />
                  <p class="table-empty__title">事件清单为空</p>
                  <span class="table-empty__sub">点「管理事件类型」新建事件，或检查后端服务是否正常</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 发送治理：人群包 / 频率上限 / 审批说明 -->
    <section v-if="tab === 'events' && eventSubTab === 'governance'" class="panel">
      <header class="panel__head">
        <span class="panel__title">发送治理</span>
        <span class="notice-note">人群包保存筛选条件而非名单快照；全员与强弹发送需先存草稿再审批</span>
      </header>

      <div class="panel__body">
        <div class="notice-subhead">
          人群包
          <button class="btn btn--primary btn--sm" type="button" @click="openAudienceDialog()">
            <Plus :size="13" aria-hidden="true" /> 新建人群包
          </button>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>名称</th><th>筛选条件</th><th>说明</th><th>操作</th></tr></thead>
            <tbody>
              <tr v-for="audience in audiences" :key="audience.id">
                <td>{{ audience.name }}</td>
                <td class="notice-event__desc">{{ describeAudienceFilter(audience) }}</td>
                <td class="notice-event__desc">{{ audience.description }}</td>
                <td>
                  <div class="notice-row__actions">
                    <button class="btn btn--sm" type="button" @click="applyAudience(audience)">带入发送页</button>
                    <button class="btn btn--sm" type="button" @click="openAudienceDialog(audience)">编辑</button>
                    <button class="btn btn--sm" type="button" @click="deleteAudience(audience)">删除</button>
                  </div>
                </td>
              </tr>
              <tr v-if="audiences.length === 0">
                <td :colspan="AUDIENCE_COLUMNS" class="table-empty-cell">还没有人群包；先按部门/角色筛出一批用户，再保存复用</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="notice-subhead">频率上限</div>
        <p class="notice-note">按事件设置每人每日最多收到几条；0 表示不限。超限的那条会记为跳过并留下原因。</p>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>事件</th><th>分类</th><th>每日上限</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              <tr v-for="event in events" :key="event.code">
                <td>
                  <span class="notice-event__label">{{ event.label }}</span>
                  <span class="mono notice-event__code">{{ event.code }}</span>
                </td>
                <td>{{ event.category }}</td>
                <td>
                  <input
                    v-model.number="rateRuleDraft[event.code]"
                    class="input"
                    type="number"
                    min="0"
                    max="10000"
                    :placeholder="`默认不限（0）`"
                  />
                </td>
                <td>
                  {{ rateRules.find(rule => rule.eventCode === event.code)?.enabled === false ? '已停用' :
                     (rateRuleDraft[event.code] || 0) > 0 ? '已限制' : '不限' }}
                </td>
                <td>
                  <div class="notice-row__actions">
                    <button class="btn btn--sm" type="button" @click="saveRateRule(event.code)">保存</button>
                    <button class="btn btn--sm" type="button" @click="toggleRateRule(event.code)">
                      {{ rateRules.find(rule => rule.eventCode === event.code)?.enabled === false ? '启用' : '停用' }}
                    </button>
                    <button class="btn btn--sm" type="button" @click="deleteRateRule(event.code)">删除规则</button>
                  </div>
                </td>
              </tr>
              <tr v-if="events.length === 0">
                <td :colspan="RATE_RULE_COLUMNS" class="table-empty-cell">暂无事件</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- 草稿箱 -->
    <section v-if="tab === 'notices' && noticeSubTab === 'drafts'" class="panel">
      <header class="panel__head">
        <span class="panel__title">草稿箱</span>
        <span class="notice-note">存为草稿的通知，确认后点「立即发送」</span>
        <div class="filterbar__actions">
          <button class="btn btn--primary btn--sm" type="button" @click="noticeSubTab = 'send'">
            <Plus :size="14" /> 新建通知
          </button>
        </div>
      </header>
      <div class="table-wrap">
        <table class="table table--plain-head">
          <colgroup>
            <col style="width: 10%" />
            <col style="width: 20%" />
            <col style="width: 18%" />
            <col style="width: 18%" />
            <col style="width: 16%" />
            <col style="width: 18%" />
          </colgroup>
          <thead>
            <tr>
              <th>批次</th>
              <th>事件</th>
              <th>计划时间</th>
              <th>成功 / 失败 / 跳过</th>
              <th>创建人</th>
              <th class="col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="batch in batches.filter(item => item.status === 'draft')" :key="batch.id">
              <td class="mono">#{{ batch.id }}</td>
              <td>{{ eventLabel(batch.eventCode) }}</td>
              <td class="mono">{{ batch.scheduledAt ? formatTime(batch.scheduledAt) : '—' }}</td>
              <td>{{ batch.summary.sent }} / {{ batch.summary.failed }} / {{ batch.summary.skipped }}</td>
              <td>{{ batch.createdBy || '—' }}</td>
              <td class="col-actions">
                <button class="btn btn--primary btn--sm" type="button" @click="doSendDraftBatch(batch)">立即发送</button>
              </td>
            </tr>
            <tr v-if="!batchesLoading && batches.filter(item => item.status === 'draft').length === 0">
              <td colspan="6" class="table-empty-cell">
                <div class="table-empty">
                  <FileText :size="24" aria-hidden="true" />
                  <p class="table-empty__title">草稿箱是空的</p>
                  <span class="table-empty__sub">在「新建通知」里选好接收人与模板，点「存为草稿」即可保存</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 手动发送 / 新建通知 -->
    <section v-if="tab === 'notices' && noticeSubTab === 'send'" class="panel notice-send">
      <header class="panel__head">
        <div class="send-heading">
          <span class="panel__title">发送通知</span>
          <span class="notice-note">选事件与接收人 → 看右侧预览 → 确认发送；结果可在「发送记录」核对</span>
        </div>
        <div class="filterbar__actions">
          <span class="tag tag--info">事件定策略 · 模板定内容</span>
        </div>
      </header>

      <div class="send-layout">
        <!-- 左：分三步配置 -->
        <div class="send-config">
          <!-- ① 发送内容 -->
          <section class="send-card">
            <header class="send-card__head">
              <span class="send-card__step">1</span>
              <div>
                <h3>发送内容</h3>
                <p>事件决定送达策略，模板决定正文与渠道</p>
              </div>
            </header>
            <div class="send-card__body">
              <div class="field">
                <label class="field__label">事件<span class="field__required">*</span></label>
                <select v-model="sendEventCode" class="input">
                  <option value="" disabled>请选择要触发的事件</option>
                  <optgroup v-for="group in manualEventGroups" :key="group.category" :label="group.category">
                    <option v-for="event in group.events" :key="event.code" :value="event.code">
                      {{ event.label }}
                    </option>
                  </optgroup>
                </select>
              </div>

              <div class="field">
                <div class="send-field-head">
                  <span class="field__label">发送渠道</span>
                  <button v-if="sendChannels.length" type="button" class="linkbtn" @click="clearSendChannels">
                    恢复自动
                  </button>
                </div>
                <div class="send-channels" role="group" aria-label="发送渠道">
                  <button
                    type="button"
                    class="send-channel"
                    :class="{ 'is-on': sendChannels.length === 0 }"
                    :aria-pressed="sendChannels.length === 0"
                    @click="clearSendChannels"
                  >
                    自动
                  </button>
                  <button
                    v-for="channel in selectableChannels"
                    :key="channel.id"
                    type="button"
                    class="send-channel"
                    :class="{ 'is-on': sendChannels.includes(channel.id) }"
                    :aria-pressed="sendChannels.includes(channel.id)"
                    @click="toggleSendChannel(channel.id)"
                  >
                    {{ channel.label }}
                  </button>
                </div>
                <p v-if="sendChannels.length" class="send-hint">已勾选的渠道会直接收到，不受个人设置影响。</p>
              </div>

              <div class="field">
                <span class="field__label">模板（发哪一封）</span>
                <div class="send-segment" role="group" aria-label="模板选择方式">
                  <button
                    type="button"
                    :class="{ 'is-on': sendTemplateMode === 'auto' }"
                    :aria-pressed="sendTemplateMode === 'auto'"
                    @click="selectTemplateMode('auto')"
                  >
                    自动匹配
                  </button>
                  <button
                    type="button"
                    :class="{ 'is-on': sendTemplateMode === 'specific' }"
                    :aria-pressed="sendTemplateMode === 'specific'"
                    @click="selectTemplateMode('specific')"
                  >
                    指定模板
                  </button>
                </div>
                <p v-if="sendTemplateMode === 'auto'" class="send-hint">
                  {{
                    sendChannels.length
                      ? '按所选渠道从事件路由里挑模板，没有匹配路由就用统一正文。'
                      : '按事件路由（渠道 + 语言）挑选模板，没有匹配路由就用统一正文。'
                  }}
                </p>
                <div v-else class="send-tpl-list">
                  <button
                    v-for="tpl in sendTemplates"
                    :key="tpl.id"
                    type="button"
                    class="send-tpl"
                    :class="{ 'is-on': sendTemplateId === tpl.id }"
                    :aria-pressed="sendTemplateId === tpl.id"
                    @click="chooseSendTemplate(tpl)"
                  >
                    <span class="send-tpl__check"><Check v-if="sendTemplateId === tpl.id" :size="13" /></span>
                    <span class="send-tpl__main">
                      <span class="send-tpl__top">
                        <span class="send-tpl__name">{{ tpl.name }}</span>
                        <span v-if="isRecommendedTemplate(tpl)" class="tag tag--info">推荐</span>
                      </span>
                      <span class="send-tpl__meta mono">#{{ tpl.id }} · {{ tpl.language || 'zh-CN' }}</span>
                      <span v-if="tpl.subject" class="send-tpl__subject">{{ tpl.subject }}</span>
                    </span>
                  </button>
                  <p v-if="sendTemplates.length === 0" class="send-picker__empty">
                    {{ sendChannels.length ? '所选渠道下还没有启用中的模板；保持「自动」会用兜底正文，或先去「模板」页签新建' : '还没有启用中的模板；保持「自动」会用兜底正文，或先去「模板」页签新建' }}
                  </p>
                </div>
              </div>
            </div>
          </section>

          <!-- ② 接收人 -->
          <section class="send-card">
            <header class="send-card__head">
              <span class="send-card__step">2</span>
              <div>
                <h3>接收人</h3>
                <p>{{ recipientSummary }} · 跨页勾选会保留</p>
              </div>
              <button
                v-if="audienceUserIds.length"
                class="btn btn--sm"
                type="button"
                title="清除从人群包带入的收件人"
                @click="audienceUserIds = []"
              >
                清除人群包（{{ audienceUserIds.length }}）
              </button>
            </header>
            <div class="send-card__body">
              <div class="send-segment send-segment--wide" role="group" aria-label="接收范围">
                <button
                  type="button"
                  :class="{ 'is-on': sendScope === 'pick' }"
                  :aria-pressed="sendScope === 'pick'"
                  @click="sendScope = 'pick'"
                >
                  <Users :size="14" /> 指定用户
                </button>
                <button
                  type="button"
                  :class="{ 'is-on': sendScope === 'all' }"
                  :aria-pressed="sendScope === 'all'"
                  @click="sendScope = 'all'"
                >
                  全员
                </button>
              </div>

              <p v-if="sendScope === 'all'" class="send-hint">
                发给所有状态正常的用户{{ normalUserTotal > 0 ? `，当前共 ${normalUserTotal} 位` : '' }}，不受 200 人上限限制。
              </p>

              <template v-else>
                <div class="send-picker__bar">
                  <div class="send-search">
                    <Search :size="14" aria-hidden="true" />
                    <input
                      v-model="recipientKeyword"
                      class="input send-picker__search"
                      type="text"
                      placeholder="搜索用户名或邮箱后回车"
                      @keydown.enter="searchRecipients"
                    />
                    <button
                      v-if="recipientKeyword"
                      type="button"
                      class="send-search__clear"
                      aria-label="清空搜索"
                      @click="clearRecipientKeyword"
                    >
                      <X :size="13" />
                    </button>
                  </div>
                  <select
                    v-model="recipientDeptId"
                    class="select send-picker__filter"
                    aria-label="按部门筛选"
                    @change="resetRecipientQuery"
                  >
                    <option value="">全部部门</option>
                    <option v-for="dept in deptOptions" :key="dept.id" :value="dept.id">{{ dept.name }}</option>
                  </select>
                  <select
                    v-model="recipientRoleId"
                    class="select send-picker__filter"
                    aria-label="按角色筛选"
                    @change="resetRecipientQuery"
                  >
                    <option value="">全部角色</option>
                    <option v-for="role in roleOptions" :key="role.id" :value="role.id">{{ role.name }}</option>
                  </select>
                  <button class="btn btn--ghost btn--sm" type="button" @click="searchRecipients">查询</button>
                  <label class="send-check send-check--compact">
                    <input
                      type="checkbox"
                      :checked="currentPageAllSelected"
                      @change="toggleCurrentPage(($event.target as HTMLInputElement).checked)"
                    />
                    本页全选
                  </label>
                </div>

                <div v-if="selectedUsers.length" class="send-chips">
                  <span v-for="user in selectedUsers" :key="user.id" class="send-chip">
                    {{ user.username }}（{{ user.id }}）
                    <button type="button" class="send-chip__x" aria-label="移除" @click="removeSelected(user)">×</button>
                  </span>
                  <button v-if="selectedUsers.length > 1" type="button" class="linkbtn" @click="clearSelected">清空</button>
                </div>

                <div class="table-wrap send-picker__table">
                  <table class="table table--plain-head">
                    <colgroup>
                      <col style="width: 44px" />
                      <col style="width: 14%" />
                      <col style="width: 26%" />
                      <col />
                    </colgroup>
                    <thead>
                      <tr>
                        <th></th>
                        <th>ID</th>
                        <th>用户名</th>
                        <th>邮箱</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="user in recipientRows" :key="user.id" :class="{ 'is-picked': isSelected(user) }">
                        <td>
                          <input
                            type="checkbox"
                            :checked="isSelected(user)"
                            :aria-label="`选择 ${user.username}`"
                            @change="toggleUser(user, ($event.target as HTMLInputElement).checked)"
                          />
                        </td>
                        <td class="mono">{{ user.id }}</td>
                        <td>{{ user.username }}</td>
                        <td class="mono">{{ user.email }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p v-if="!recipientLoading && recipientRows.length === 0" class="send-picker__empty">
                  没有匹配的用户：换个关键词，或清空搜索条件后查询
                </p>

                <footer class="send-picker__foot">
                  <span class="prefs-note">
                    共 {{ recipientTotal }} 位用户 · 第 {{ recipientPage }} / {{ recipientPages }} 页 · 已选 {{ selectedUsers.length }} / 200
                  </span>
                  <div class="send-picker__pager">
                    <button
                      class="btn btn--ghost btn--sm"
                      type="button"
                      :disabled="recipientPage <= 1"
                      @click="gotoRecipientPage(recipientPage - 1)"
                    >
                      上一页
                    </button>
                    <button
                      class="btn btn--ghost btn--sm"
                      type="button"
                      :disabled="recipientPage >= recipientPages"
                      @click="gotoRecipientPage(recipientPage + 1)"
                    >
                      下一页
                    </button>
                  </div>
                </footer>
              </template>
            </div>
          </section>

          <!-- ③ 变量与送达策略 -->
          <section class="send-card">
            <header class="send-card__head">
              <span class="send-card__step">3</span>
              <div>
                <h3>变量与送达策略</h3>
                <p>变量用于替换正文中的占位；强弹只有站内消息支持</p>
              </div>
            </header>
            <div class="send-card__body">
              <div class="field">
                <div class="send-field-head">
                  <span class="field__label">模板变量</span>
                  <div class="send-segment send-segment--mini" role="group" aria-label="变量填写方式">
                    <button
                      type="button"
                      :class="{ 'is-on': payloadMode === 'form' }"
                      :aria-pressed="payloadMode === 'form'"
                      @click="setPayloadMode('form')"
                    >
                      表单
                    </button>
                    <button
                      type="button"
                      :class="{ 'is-on': payloadMode === 'json' }"
                      :aria-pressed="payloadMode === 'json'"
                      @click="setPayloadMode('json')"
                    >
                      JSON 高级
                    </button>
                  </div>
                </div>
                <p v-if="autoVariableHint" class="send-hint send-hint--auto">{{ autoVariableHint }}</p>
                <div v-if="payloadMode === 'form'" class="send-vars">
                  <div v-for="field in sendVarFields" :key="field.key" class="field send-var">
                    <span class="field__label send-var__label">
                      <span>{{ field.label || field.key }}</span>
                      <code
                        v-if="field.label && field.label !== field.key"
                        class="send-var__key mono"
                        :title="field.key"
                      >{{ field.key }}</code>
                    </span>
                    <input
                      v-model="payloadFields[field.key]"
                      class="input"
                      type="text"
                      :placeholder="field.example ? `例如：${field.example}` : `填写 ${field.label || field.key}`"
                    />
                    <span v-if="field.description" class="field__hint">{{ field.description }}</span>
                  </div>
                  <p v-if="sendVariables.length === 0" class="send-hint">
                    {{ previewTemplate ? '这封模板没有变量，不用填。' : '当前没有匹配模板；可切到 JSON 高级模式手动填写。' }}
                  </p>
                </div>
                <div v-else class="field">
                  <textarea
                    v-model="sendPayloadText"
                    class="input mono"
                    rows="4"
                    placeholder='例如：{ "username": "张三", "reason": "系统维护" }'
                  ></textarea>
                  <span class="field__hint">用变量名作键、实际内容作值；表单里填的内容会自动写到这里，也可以直接改。</span>
                </div>
              </div>

              <div class="field">
                <span class="field__label">图片（可选）</span>
                <div class="send-images">
                  <div v-for="(url, i) in sendImages" :key="url" class="send-image">
                    <img :src="url" :alt="`图片 ${i + 1}`" />
                    <button type="button" class="send-image__remove" :aria-label="`移除图片 ${i + 1}`" @click="removeImage(url)">
                      ×
                    </button>
                  </div>
                  <button
                    v-if="sendImages.length < 6"
                    type="button"
                    class="send-image__add"
                    :disabled="uploadingImage"
                    @click="imageInput?.click()"
                  >
                    {{ uploadingImage ? '上传中…' : '+ 添加图片' }}
                  </button>
                  <input
                    ref="imageInput"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    class="send-image__file"
                    @change="onPickImages"
                  />
                </div>
                <span class="field__hint">{{ imageHint }}</span>
              </div>

              <div class="field">
                <span class="field__label">卡片按钮（可选）</span>
                <div v-for="(item, i) in sendCardActions" :key="i" class="send-card-action">
                  <input v-model="item.label" class="input" type="text" maxlength="24" placeholder="按钮文字，例如：去处理" />
                  <input
                    v-model="item.url"
                    class="input"
                    type="url"
                    placeholder="跳转链接（选填，只支持 http/https）"
                  />
                  <select v-model="item.action" class="select" aria-label="按钮动作">
                    <option value="">仅跳转</option>
                    <option value="read">标为已读</option>
                    <option value="confirm">确认强弹</option>
                    <option value="snooze">稍后提醒</option>
                  </select>
                  <button type="button" class="btn btn--sm btn--danger" :aria-label="`删除按钮 ${i + 1}`" @click="removeCardAction(i)">
                    删除
                  </button>
                </div>
                <button
                  class="btn btn--sm"
                  type="button"
                  :disabled="sendCardActions.length >= 8"
                  @click="addCardAction"
                >
                  + 添加按钮
                </button>
                <span class="field__hint">只在站内消息的卡片里显示；链接必须是 http 或 https，其余会被引擎丢弃。</span>
              </div>

              <div v-if="sendForceAllowed" class="field">
                <span class="field__label">送达策略</span>
                <div class="send-policy" :class="{ 'is-off': popupBlockedByTemplate }">
                  <Bell :size="17" aria-hidden="true" />
                  <div class="send-policy__body">
                    <div class="send-policy__title">强制弹窗</div>
                    <p>接收人下次回到页面时全屏弹出，必须点「我知道了」才能继续</p>
                  </div>
                  <AppSwitch
                    :model-value="!popupBlockedByTemplate && sendForcePopup"
                    :disabled="popupBlockedByTemplate"
                    label="强制弹窗"
                    @update:model-value="value => (sendForcePopup = value)"
                  />
                </div>
                <p v-if="popupBlockedByTemplate" class="field__hint notice-warn">
                  {{
                    sendChannels.length
                      ? '强弹只写站内消息；当前所选渠道未包含站内，已自动取消勾选。'
                      : '强弹只写站内消息；当前事件的默认渠道与路由都没有站内，已自动取消勾选。'
                  }}
                </p>
              </div>
              <p v-else class="field__hint">当前事件不支持强制弹窗；需要强弹请改用支持强弹的事件。</p>
            </div>
          </section>
        </div>

        <!-- 右：实时预览 + 投递摘要 -->
        <aside class="send-aside">
          <section class="send-preview">
            <header class="send-preview__head">
              <span><Eye :size="15" /> 效果预览</span>
              <span class="tag tag--info">{{ channelLabel(activePreviewChannel) }}</span>
            </header>
            <div v-if="previewChannels.length > 1" class="send-preview__tabs" role="tablist" aria-label="预览渠道">
              <button
                v-for="channel in previewChannels"
                :key="channel"
                type="button"
                role="tab"
                :aria-selected="activePreviewChannel === channel"
                :class="{ 'is-on': activePreviewChannel === channel }"
                @click="previewTab = channel"
              >
                {{ channelLabel(channel) }}
              </button>
            </div>
            <div class="send-preview__phone">
              <div class="send-preview__bar">管理后台 · 通知</div>
              <div class="send-preview__card">
                <div class="send-preview__icon"><Bell :size="18" /></div>
                <div class="send-preview__content">
                  <strong>{{ previewSubject }}</strong>
                  <p>{{ previewBody }}</p>
                  <div v-if="sendImages.length" class="send-preview__images">
                    <img v-for="(url, i) in sendImages" :key="i" :src="url" :alt="`预览图片 ${i + 1}`" />
                  </div>
                  <small>刚刚 · {{ NOTICE_TIER_LABELS[sendEvent?.tier || 'normal'] }}</small>
                </div>
              </div>
            </div>
            <p class="send-preview__note">
              {{
                sendTemplateChosen
                  ? '这是按所选模板渲染的效果，变量已换成上面填写的内容。'
                  : sendTemplateMode === 'auto'
                    ? '这里用一封推荐模板示意；实际发送时，每个人会收到适用于自己的内容。'
                    : '选好模板后，这里会显示实际效果。'
              }}
            </p>
          </section>

          <section class="send-summary">
            <header class="send-summary__head"><Info :size="15" /> 投递摘要</header>
            <dl class="send-summary__list">
              <div>
                <dt>事件</dt>
                <dd>{{ sendEvent ? `${sendEvent.label}（${sendEvent.code}）` : '未选择' }}</dd>
              </div>
              <div>
                <dt>接收人</dt>
                <dd>{{ recipientSummary }}</dd>
              </div>
              <div>
                <dt>模板</dt>
                <dd>{{ sendTemplateChosen ? sendTemplateChosen.name : '自动匹配' }}</dd>
              </div>
              <div>
                <dt>渠道</dt>
                <dd>
                  {{
                    sendChannels.length
                      ? sendChannelText
                      : sendEvent
                        ? effectiveRouteChannels.map(channelLabel).join(' / ') || '—'
                        : '—'
                  }}
                </dd>
              </div>
              <div>
                <dt>等级</dt>
                <dd>{{ sendEvent ? NOTICE_TIER_LABELS[sendEvent.tier || 'normal'] : '—' }}</dd>
              </div>
              <div>
                <dt>免打扰</dt>
                <dd>{{ sendEvent && sendEvent.tier !== 'normal' ? '不受限制' : '受个人设置限制' }}</dd>
              </div>
            </dl>
            <div v-if="sendWarnings.length" class="send-summary__warn">
              <AlertTriangle :size="14" aria-hidden="true" />
              <ul>
                <li v-for="(warning, index) in sendWarnings" :key="index">{{ warning }}</li>
              </ul>
            </div>
          </section>
        </aside>
      </div>

      <div v-if="scheduleOpen" class="send-schedule">
        <label class="field__label" for="notice-schedule-at">发送时间</label>
        <input id="notice-schedule-at" v-model="scheduleAt" class="input send-schedule__input" type="datetime-local" />
        <button class="btn btn--primary btn--sm" type="button" :disabled="sendBlocked || scheduling" @click="submitSchedule">
          {{ scheduling ? '安排中…' : '确认定时' }}
        </button>
        <button class="btn btn--ghost btn--sm" type="button" @click="scheduleOpen = false">取消</button>
      </div>

      <footer class="send-footer">
        <div class="send-footer__left">
          <span v-if="lastSendResult" :class="['send-result', `send-result--${lastSendResult.tone}`]">
            <Check v-if="lastSendResult.tone === 'ok'" :size="14" />
            <AlertTriangle v-else :size="14" />
            {{ lastSendResult.text }}
            <button type="button" class="linkbtn" @click="goSendLogs">查看记录</button>
            <button v-if="lastSendResult.batchId" type="button" class="linkbtn" @click="viewLastReceipt">查看回执</button>
          </span>
          <span v-else class="field__hint">发送前会再确认一次</span>
        </div>
        <div class="send-footer__right">
          <span class="send-footer__count">{{ recipientSummary }}</span>
          <button class="btn" type="button" :disabled="sendBlocked || savingDraft" @click="submitDraft">存为草稿</button>
          <button class="btn" type="button" :disabled="sendBlocked" @click="scheduleOpen = !scheduleOpen">
            <CalendarClock :size="15" /> 定时发送
          </button>
          <button
            class="btn btn--primary"
            type="button"
            :disabled="sendBlocked || scheduling || savingDraft"
            @click="submitSend"
          >
            <Send :size="15" /> {{ sending ? '发送中…' : '发送通知' }}
          </button>
        </div>
      </footer>
    </section>

    <!-- 审批中心 -->
    <section v-if="tab === 'approvals'" class="panel">
      <header class="panel__head">
        <span class="panel__title">审批中心</span>
        <span class="notice-note">全员与强弹发送、模板发布都需审批；审批与发送权限已分离</span>
      </header>
      <div class="panel__head notice-batch__head">
        <span class="panel__title">待审批批次</span>
      </div>
      <div class="table-wrap">
        <table class="table table--plain-head">
          <colgroup>
            <col style="width: 10%" />
            <col style="width: 20%" />
            <col style="width: 18%" />
            <col style="width: 18%" />
            <col style="width: 16%" />
            <col style="width: 18%" />
          </colgroup>
          <thead>
            <tr>
              <th>批次</th>
              <th>事件</th>
              <th>计划时间</th>
              <th>成功 / 失败 / 跳过</th>
              <th>接收人数</th>
              <th class="col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="batch in batches.filter(item => item.status === 'pending_approval')" :key="batch.id">
              <td class="mono">#{{ batch.id }}</td>
              <td>{{ eventLabel(batch.eventCode) }}</td>
              <td class="mono">{{ batch.scheduledAt ? formatTime(batch.scheduledAt) : '—' }}</td>
              <td>{{ batch.summary.sent }} / {{ batch.summary.failed }} / {{ batch.summary.skipped }}</td>
              <td>{{ batch.summary.total }}</td>
              <td class="col-actions">
                <button class="btn btn--primary btn--sm" type="button" @click="approveBatchRow(batch, true)">通过</button>
                <button class="btn btn--sm" type="button" @click="approveBatchRow(batch, false)">驳回</button>
              </td>
            </tr>
            <tr v-if="!batchesLoading && batches.filter(item => item.status === 'pending_approval').length === 0">
              <td colspan="6" class="table-empty-cell">
                <div class="table-empty">
                  <FileText :size="24" aria-hidden="true" />
                  <p class="table-empty__title">没有待审批的批次</p>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="panel__head notice-batch__head">
        <span class="panel__title">待审批模板</span>
      </div>
      <div class="table-wrap">
        <table class="table table--plain-head">
          <colgroup>
            <col style="width: 12%" />
            <col style="width: 28%" />
            <col style="width: 14%" />
            <col style="width: 12%" />
            <col style="width: 16%" />
            <col style="width: 18%" />
          </colgroup>
          <thead>
            <tr>
              <th>ID</th>
              <th>名称</th>
              <th>语言</th>
              <th>版本</th>
              <th>状态</th>
              <th class="col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="tpl in templates.filter(item => item.status === 'pending')" :key="tpl.id">
              <td class="mono">#{{ tpl.id }}</td>
              <td>{{ tpl.name }}</td>
              <td>{{ tpl.language }}</td>
              <td>v{{ tpl.version }}</td>
              <td><span class="tag tag--info">待审批</span></td>
              <td class="col-actions">
                <button class="btn btn--primary btn--sm" type="button" @click="reviewTemplateRow(tpl, 'publish')">发布</button>
                <button class="btn btn--sm" type="button" @click="reviewTemplateRow(tpl, 'reject')">驳回</button>
              </td>
            </tr>
            <tr v-if="templates.filter(item => item.status === 'pending').length === 0">
              <td colspan="6" class="table-empty-cell">
                <div class="table-empty">
                  <FileText :size="24" aria-hidden="true" />
                  <p class="table-empty__title">没有待审批的模板</p>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 发送记录 -->
    <section v-if="tab === 'logs'" class="panel">
      <header class="panel__head">
        <span class="panel__title">发送记录</span>
        <span class="notice-note">共 {{ logTotal }} 条；失败原因见「错误」列</span>
        <div class="filterbar__actions">
          <select v-model="logStatus" class="select notice-filter" @change="resetLogPage">
            <option value="">全部状态</option>
            <option value="sent">成功</option>
            <option value="failed">失败</option>
          </select>
          <select v-model="logSource" class="select notice-filter" aria-label="按来源筛选" @change="resetLogPage">
            <option value="manual">手动发送（默认）</option>
            <option value="auto">自动发送</option>
            <option value="module">相关模块</option>
            <option value="">全部</option>
          </select>
          <select v-model="logChannel" class="select notice-filter" aria-label="按渠道筛选" @change="resetLogPage">
            <option value="">全部渠道</option>
            <option v-for="item in channels" :key="item.id" :value="item.id">{{ item.label }}</option>
          </select>
          <select v-model="logEventCode" class="select notice-filter" aria-label="按事件筛选" @change="resetLogPage">
            <option value="">全部事件</option>
            <option v-for="item in events" :key="item.code" :value="item.code">{{ item.label }}</option>
          </select>
          <button class="btn btn--sm" type="button" @click="exportLogsCsv">
            <Download :size="15" /> 导出 CSV
          </button>
        </div>
      </header>

      <div class="notice-stats">
        <div class="notice-stat">
          <span>总投递</span>
          <strong>{{ stats?.total ?? '—' }}</strong>
        </div>
        <div class="notice-stat">
          <span>成功</span>
          <strong>{{ stats?.sent ?? '—' }}</strong>
        </div>
        <div class="notice-stat">
          <span>失败</span>
          <strong>{{ stats?.failed ?? '—' }}</strong>
        </div>
        <div class="notice-stat">
          <span>已读率</span>
          <strong>{{ readRateText }}</strong>
        </div>
        <div class="notice-stat">
          <span>邮件打开率</span>
          <strong>{{ openRateText }}</strong>
        </div>
        <div class="notice-stat">
          <span>邮件点击率</span>
          <strong>{{ clickRateText }}</strong>
        </div>
        <div class="notice-stats__range" role="group" aria-label="统计时间范围">
          <button type="button" :class="{ 'is-on': statsDays === 7 }" @click="setStatsDays(7)">近 7 天</button>
          <button type="button" :class="{ 'is-on': statsDays === 30 }" @click="setStatsDays(30)">近 30 天</button>
        </div>
      </div>

      <div class="panel__head notice-batch__head">
        <span class="panel__title">发送批次</span>
        <span class="notice-note">共 {{ batchTotal }} 个批次</span>
        <div class="filterbar__actions">
          <select v-model="batchStatus" class="select notice-filter" aria-label="按批次状态筛选" @change="resetBatchPage">
            <option value="">全部状态</option>
            <option v-for="(meta, key) in BATCH_STATUS_META" :key="key" :value="key">{{ meta.label }}</option>
          </select>
        </div>
      </div>
      <div class="table-wrap">
        <table class="table table--plain-head">
          <colgroup>
            <col style="width: 10%" />
            <col style="width: 12%" />
            <col style="width: 20%" />
            <col style="width: 20%" />
            <col style="width: 18%" />
            <col style="width: 20%" />
          </colgroup>
          <thead>
            <tr>
              <th>
                <button class="th-sort" type="button" @click="toggleBatchSort('id')">
                  批次{{ batchSortBy === 'id' ? (batchSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}
                </button>
              </th>
              <th>
                <button class="th-sort" type="button" @click="toggleBatchSort('status')">
                  状态{{ batchSortBy === 'status' ? (batchSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}
                </button>
              </th>
              <th>事件</th>
              <th>
                <button class="th-sort" type="button" @click="toggleBatchSort('scheduledAt')">
                  计划时间{{ batchSortBy === 'scheduledAt' ? (batchSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}
                </button>
              </th>
              <th>成功 / 失败 / 跳过</th>
              <th class="col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="batch in batches" :key="batch.id">
              <td class="mono">#{{ batch.id }}</td>
              <td>
                <span :class="['tag', batchStatusMeta(batch.status).tag]">
                  {{ batchStatusMeta(batch.status).label }}
                </span>
              </td>
              <td>{{ eventLabel(batch.eventCode) }}</td>
              <td class="mono">{{ batch.scheduledAt ? formatTime(batch.scheduledAt) : '—' }}</td>
              <td>{{ batch.summary.sent }} / {{ batch.summary.failed }} / {{ batch.summary.skipped }}</td>
              <td class="col-actions">
                <button
                  v-if="batch.status === 'draft'"
                  class="btn btn--ghost btn--sm"
                  type="button"
                  @click="doSendDraftBatch(batch)"
                >
                  立即发送
                </button>
                <button
                  v-if="batch.status === 'failed' || batch.summary.failed > 0"
                  class="btn btn--ghost btn--sm"
                  type="button"
                  @click="doRetryBatch(batch)"
                >
                  <RotateCcw :size="14" /> 重发
                </button>
                <template v-if="batch.status === 'pending_approval'">
                  <button class="btn btn--primary btn--sm" type="button" @click="approveBatchRow(batch, true)">
                    通过
                  </button>
                  <button class="btn btn--sm" type="button" @click="approveBatchRow(batch, false)">驳回</button>
                </template>
                <button
                  v-if="!['cancelled', 'recalled'].includes(batch.status)"
                  class="btn btn--ghost btn--sm notice-danger"
                  type="button"
                  @click="doRecallBatch(batch)"
                >
                  <Undo2 :size="14" /> 撤回
                </button>
                <button class="btn btn--ghost btn--sm" type="button" @click="openReceipt(batch.id)">回执</button>
              </td>
            </tr>
            <tr v-if="!batchesLoading && batches.length === 0">
              <td colspan="6" class="table-empty-cell">
                <div class="table-empty">
                  <FileText :size="24" aria-hidden="true" />
                  <p class="table-empty__title">还没有发送批次</p>
                  <span class="table-empty__sub">立即发送、存草稿或定时发送都会在这里留下批次</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <footer class="notice-pager">
        <span class="notice-note">第 {{ batchPage }} / {{ batchPages }} 页</span>
        <div class="notice-pager__actions">
          <button
            class="btn btn--sm"
            type="button"
            :disabled="batchPage <= 1 || batchesLoading"
            @click="gotoBatchPage(batchPage - 1)"
          >
            上一页
          </button>
          <button
            class="btn btn--sm"
            type="button"
            :disabled="batchPage >= batchPages || batchesLoading"
            @click="gotoBatchPage(batchPage + 1)"
          >
            下一页
          </button>
        </div>
      </footer>

      <div class="panel__head notice-batch__head">
        <span class="panel__title">投递明细</span>
      </div>
      <div class="table-wrap">
        <table class="table table--plain-head">
          <colgroup>
            <col style="width: 14%" />
            <col style="width: 14%" />
            <col style="width: 10%" />
            <col style="width: 18%" />
            <col style="width: 8%" />
            <col style="width: 10%" />
            <col style="width: 26%" />
          </colgroup>
          <thead>
            <tr>
              <th>
                <button class="th-sort" type="button" @click="toggleLogSort('createdAt')">
                  时间{{ logSortBy === 'createdAt' ? (logSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}
                </button>
              </th>
              <th>
                <button class="th-sort" type="button" @click="toggleLogSort('eventCode')">
                  事件{{ logSortBy === 'eventCode' ? (logSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}
                </button>
              </th>
              <th>
                <button class="th-sort" type="button" @click="toggleLogSort('channel')">
                  渠道{{ logSortBy === 'channel' ? (logSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}
                </button>
              </th>
              <th>接收人</th>
              <th>批次</th>
              <th>
                <button class="th-sort" type="button" @click="toggleLogSort('status')">
                  状态{{ logSortBy === 'status' ? (logSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}
                </button>
              </th>
              <th>错误</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="log in logs" :key="log.id">
              <td class="mono">{{ formatTime(log.createdAt) }}</td>
              <td>{{ log.eventLabel }}</td>
              <td>{{ log.channelLabel }}</td>
              <td :title="log.target || ''">{{ log.target || '—' }}</td>
              <td :title="log.batchId ? `批次 ${log.batchId}` : ''">{{ log.batchId ? `#${log.batchId}` : '—' }}</td>
              <td>
                <span :class="['tag', log.status === 'sent' ? 'tag--ok' : 'tag--off']">
                  {{ log.status === 'sent' ? '成功' : '失败' }}
                </span>
              </td>
              <td class="notice-log__error" :title="log.error || ''">{{ log.error || '—' }}</td>
            </tr>
            <tr v-if="!logsLoading && logs.length === 0">
              <td :colspan="logColumns" class="table-empty-cell">
                <div class="table-empty">
                  <FileText :size="24" aria-hidden="true" />
                  <p class="table-empty__title">没有发送记录</p>
                  <span class="table-empty__sub">投递成功或失败都会在这里留痕；切换筛选条件试试</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <footer class="notice-pager">
        <span class="notice-note">第 {{ logPage }} / {{ logPages }} 页</span>
        <div class="notice-pager__actions">
          <button
            class="btn btn--sm"
            type="button"
            :disabled="logPage <= 1 || logsLoading"
            @click="gotoLogPage(logPage - 1)"
          >
            上一页
          </button>
          <button
            class="btn btn--sm"
            type="button"
            :disabled="logPage >= logPages || logsLoading"
            @click="gotoLogPage(logPage + 1)"
          >
            下一页
          </button>
        </div>
      </footer>
    </section>

    <!-- 事件类型管理：折叠只影响展示，每条事件仍可独立增删改 -->
    <div v-if="eventDefListDialog" class="modal-mask" v-mask-close="eventDefListDialog = false">
      <div class="modal modal--lg" role="dialog" aria-modal="true" aria-label="事件类型管理">
        <header class="modal__head">
          <span class="modal__title">事件类型管理</span>
          <span class="notice-note">触发方式为「手动发送」的事件才会出现在发送页；事件码创建后不可改</span>
        </header>
        <div class="modal__body">
          <div class="filterbar__actions notice-def-toolbar">
            <button class="btn btn--primary btn--sm" type="button" @click="openEventDefDialog()">
              <Plus :size="14" aria-hidden="true" /> 新建事件类型
            </button>
            <button class="btn btn--sm" type="button" :disabled="eventDefsLoading" @click="loadEventDefs">
              <RefreshCw :size="13" aria-hidden="true" /> 刷新
            </button>
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr><th>事件</th><th>分类</th><th>触发</th><th>等级</th><th>默认渠道</th><th>状态</th><th>操作</th></tr>
              </thead>
              <tbody>
                <tr v-for="def in eventDefs" :key="def.code">
                  <td>
                    <div>{{ def.label }}</div>
                    <span class="mono notice-event__code">{{ def.code }}</span>
                    <span v-if="def.builtin" class="tag tag--off notice-tag-inline">内置</span>
                  </td>
                  <td>{{ def.category }}</td>
                  <td>{{ def.trigger === 'manual' ? '手动发送' : '自动触发' }}</td>
                  <td>{{ NOTICE_TIER_LABELS[def.tier] }}</td>
                  <td>{{ def.defaultChannels.map(channelLabel).join('、') || '—' }}</td>
                  <td>{{ def.enabled ? '启用' : '已从清单移除' }}</td>
                  <td>
                    <div class="notice-row__actions">
                      <button class="btn btn--sm" type="button" @click="openEventDefDialog(def)">编辑</button>
                      <button v-if="def.enabled" class="btn btn--sm" type="button" @click="deleteEventDef(def)">删除</button>
                      <button v-else class="btn btn--sm" type="button" @click="restoreEventDef(def)">恢复</button>
                    </div>
                  </td>
                </tr>
                <tr v-if="eventDefs.length === 0">
                  <td :colspan="EVENT_DEF_COLUMNS" class="table-empty-cell">暂无事件定义</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <footer class="modal__foot">
          <button class="btn" type="button" @click="eventDefListDialog = false">关闭</button>
        </footer>
      </div>
    </div>

    <!-- 新建/编辑事件类型：个人类事件关掉「个人可修改」即为仅邮件必达 -->
    <div v-if="eventDefDialog" class="modal-mask" v-mask-close="eventDefDialog = false">
      <div class="modal modal--lg" role="dialog" aria-modal="true" aria-label="编辑事件类型">
        <header class="modal__head">
          <span class="modal__title">{{ editingEventDefCode ? '编辑事件类型' : '新建事件类型' }}</span>
          <span class="notice-note">事件码创建后不可改；变量会同步到模板编辑台的「可用变量」</span>
        </header>
        <div class="modal__body">
          <div class="notice-event-def-form">
            <div class="field">
              <label class="field__label">事件码<span class="field__required">*</span></label>
              <input v-model="eventDefForm.code" class="input" type="text" :disabled="!!editingEventDefCode" placeholder="例如 user.banned" />
            </div>
            <div class="field">
              <label class="field__label">事件名称<span class="field__required">*</span></label>
              <input v-model="eventDefForm.label" class="input" type="text" placeholder="例如 自动封禁通知" />
            </div>
            <div class="field">
              <label class="field__label">分类</label>
              <input v-model="eventDefForm.category" class="input" type="text" list="notice-event-category-options" placeholder="用户个人类" />
              <datalist id="notice-event-category-options">
                <option v-for="category in eventCategories" :key="category" :value="category" />
              </datalist>
            </div>
            <div class="field">
              <label class="field__label">触发方式</label>
              <select v-model="eventDefForm.trigger" class="input">
                <option value="manual">手动发送（可作为发送码）</option>
                <option value="auto">业务自动触发</option>
              </select>
            </div>
            <div class="field">
              <label class="field__label">送达等级</label>
              <select v-model="eventDefForm.tier" class="input">
                <option v-for="(label, value) in NOTICE_TIER_LABELS" :key="value" :value="value">{{ label }}</option>
              </select>
            </div>
            <div class="field">
              <label class="field__label">排序</label>
              <input v-model.number="eventDefForm.sortOrder" class="input" type="number" />
            </div>
            <div class="field notice-field--full">
              <label class="field__label">说明</label>
              <input v-model="eventDefForm.description" class="input" type="text" />
            </div>
          </div>

          <div class="notice-subhead">默认渠道</div>
          <div class="notice-channel-checks">
            <label v-for="channel in channels.filter(item => item.implemented)" :key="channel.id" class="notice-check">
              <input v-model="eventDefForm.defaultChannels" type="checkbox" :value="channel.id" />
              {{ channel.label }}
            </label>
          </div>

          <div class="notice-subhead">
            变量契约
            <button class="btn btn--sm" type="button" @click="addEventDefVariable">
              <Plus :size="13" aria-hidden="true" /> 添加变量
            </button>
          </div>
          <p class="notice-note">模板里写作 <code v-text="'{{key}}'" /> 即可引用；这里登记后自动出现在编辑台的可用变量里</p>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr><th>变量名</th><th>显示名</th><th>说明</th><th>示例</th><th></th></tr>
              </thead>
              <tbody>
                <tr v-for="(variable, index) in eventDefVariables" :key="index">
                  <td><input v-model="variable.key" class="input" type="text" placeholder="username" /></td>
                  <td><input v-model="variable.label" class="input" type="text" placeholder="用户名" /></td>
                  <td><input v-model="variable.description" class="input" type="text" /></td>
                  <td><input v-model="variable.example" class="input" type="text" /></td>
                  <td>
                    <button class="btn btn--sm" type="button" title="移除变量" @click="removeEventDefVariable(index)">
                      <Trash2 :size="13" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
                <tr v-if="eventDefVariables.length === 0">
                  <td :colspan="EVENT_VAR_COLUMNS" class="table-empty-cell">暂无变量；手动发送的事件可以不声明</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="notice-channel-checks">
            <label class="notice-check">
              <input v-model="eventDefForm.userConfigurable" type="checkbox" />
              个人可在偏好里修改（个人类必达事件请取消勾选）
            </label>
            <label class="notice-check">
              <input v-model="eventDefForm.personalChannelsAllowed" type="checkbox" />
              允许个人渠道替换默认投递
            </label>
          </div>
        </div>
        <footer class="modal__foot">
          <button class="btn" type="button" @click="eventDefDialog = false">取消</button>
          <button class="btn btn--primary" type="button" :disabled="savingEventDef" @click="saveEventDef">
            {{ savingEventDef ? '保存中…' : '保存' }}
          </button>
        </footer>
      </div>
    </div>

    <!-- 人群包：保存筛选条件，不保存名单快照 -->
    <div v-if="audienceDialog" class="modal-mask" v-mask-close="audienceDialog = false">
      <div class="modal modal--md" role="dialog" aria-modal="true" aria-label="编辑人群包">
        <header class="modal__head">
          <span class="modal__title">{{ editingAudienceId ? '编辑人群包' : '新建人群包' }}</span>
          <span class="notice-note">保存的是筛选条件；每次使用按当前用户状态重新解析</span>
        </header>
        <div class="modal__body">
          <div class="notice-event-def-form">
            <div class="field">
              <label class="field__label">名称<span class="field__required">*</span></label>
              <input v-model="audienceForm.name" class="input" type="text" placeholder="例如 华东区运营" />
            </div>
            <div class="field">
              <label class="field__label">说明</label>
              <input v-model="audienceForm.description" class="input" type="text" />
            </div>
            <div class="field">
              <label class="field__label">用户名 / 邮箱关键词</label>
              <input v-model="audienceForm.filter.keyword" class="input" type="text" />
            </div>
            <div class="field">
              <label class="field__label">部门 ID</label>
              <input v-model.number="audienceForm.filter.deptId" class="input" type="number" min="1" />
            </div>
            <div class="field">
              <label class="field__label">角色 ID</label>
              <input v-model.number="audienceForm.filter.roleId" class="input" type="number" min="1" />
            </div>
          </div>
          <div class="notice-channel-checks">
            <label class="notice-check">
              <input v-model="audienceForm.filter.allUsers" type="checkbox" />
              全员（状态正常的所有用户）
            </label>
          </div>
          <p class="notice-note">这里保存的是可复用的筛选条件（部门 / 角色 / 关键词），不是固定名单；固定几个具体用户请在发送页直接勾选。</p>
        </div>
        <footer class="modal__foot">
          <button class="btn" type="button" @click="audienceDialog = false">取消</button>
          <button class="btn btn--primary" type="button" @click="saveAudience">保存</button>
        </footer>
      </div>
    </div>

    <!-- 批次回执：谁读了、什么时候读到、强弹有没有确认 -->
    <div v-if="receipt.open" class="modal-mask" v-mask-close="closeReceipt">
      <div class="modal modal--lg receipt-modal" role="dialog" aria-modal="true" aria-label="批次回执">
        <header class="modal__head">
          <span class="modal__title">批次 {{ receipt.batchId }} · 送达回执</span>
          <span class="notice-note">共 {{ receipt.total }} 人 · 已读 {{ receipt.readCount }} 人</span>
        </header>
        <div class="modal__body">
          <p v-if="receipt.loading" class="notice-state">正在加载回执…</p>
          <template v-else>
            <p v-if="receipt.rows.length === 0" class="send-picker__empty">该批次还没有站内消息回执</p>
            <div v-else class="table-wrap">
              <table class="table table--plain-head">
                <thead>
                  <tr>
                    <th>用户</th>
                    <th>已读时间</th>
                    <th>强弹确认时间</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in receipt.rows" :key="row.userId">
                    <td>{{ row.username || `用户 ${row.userId}` }}</td>
                    <td class="mono">{{ row.readAt ? formatTime(row.readAt) : '未读' }}</td>
                    <td class="mono">
                      {{ row.popupConfirmedAt ? formatTime(row.popupConfirmedAt) : row.forcePopup ? '待确认' : '—' }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </div>
        <footer class="modal__foot">
          <button class="btn" type="button" @click="closeReceipt">关闭</button>
        </footer>
      </div>
    </div>

    <!-- 模板编辑台：左写右看，变量就地登记与校验 -->
    <NoticeTemplateEditor
      v-if="templateDialog"
      :template="editingTemplate"
      :channels="channels"
      :events="events"
      :event-catalog="events"
      :variable-catalog="variableCatalog"
      :default-channel="activeChannel"
      @close="templateDialog = false"
      @saved="onTemplateSaved"
      @refreshed="loadTemplates(templateFilter)"
    />
  </div>
</template>

<style scoped>
/* ── 事件类型管理 / 折叠分组 ─────────────────────────────── */
.notice-category--toggle {
  cursor: pointer;
  user-select: none;
}
.notice-category--toggle:hover {
  background: color-mix(in srgb, var(--mauth-accent) 8%, transparent);
}
.notice-category__count {
  margin-left: 8px;
  padding: 0 6px;
  border-radius: 9px;
  background: var(--mauth-surface-2);
  font-size: 11px;
}
.notice-category__hint {
  float: right;
  color: var(--mauth-text-soft);
  font-size: 11px;
}
.notice-def-toolbar {
  margin-bottom: 10px;
}
.notice-row__actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.notice-event-def-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
}
.notice-field--full {
  grid-column: 1 / -1;
}
.notice-subhead {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 14px 0 8px;
  font-weight: 600;
}
.notice-channel-checks {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 18px;
}
.notice-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  cursor: pointer;
}

/* ── 渠道：左列表 + 右表单 ───────────────────────────────── */
.notice-split {
  display: grid;
  grid-template-columns: 210px minmax(0, 1fr);
}

.notice-channels {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px;
  border-right: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-surface-2) 42%, var(--mauth-surface));
}

.notice-channels__empty {
  margin: 8px 6px;
  color: var(--mauth-text-soft);
  font-size: 12px;
}

.notice-channel-empty {
  min-height: 220px;
  display: grid;
  place-items: center;
}

.notice-channel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border: 0;
  border-radius: var(--mauth-radius-sm);
  background: none;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s var(--ease);
}

.notice-channel:hover {
  background: var(--mauth-hover);
}

.notice-channel.is-on {
  background: var(--mauth-surface);
  color: var(--mauth-primary);
  font-weight: 600;
  box-shadow: inset 0 0 0 1px var(--mauth-border);
}

.notice-channel__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.notice-detail {
  min-width: 0;
}

.notice-detail > .panel__head {
  border-top: 0;
}

/* 表单两列：字段少时一屏看完；窄屏收成一列 */
.notice-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 18px;
}

.notice-form > .field {
  margin: 0;
}

.notice-form__actions {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding-top: 4px;
}

.notice-state {
  margin: 0;
  padding: 28px 0;
  color: var(--mauth-text-soft);
  font-size: 12.5px;
  text-align: center;
}

.notice-warn {
  color: var(--mauth-danger);
  font-size: 12px;
  line-height: 1.5;
}

.notice-category td {
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.04));
  font-size: 12px;
  font-weight: 650;
  color: var(--mauth-text-soft);
  letter-spacing: 0.04em;
}

.notice-tier {
  margin-left: 6px;
}

.notice-tier--critical {
  color: #b45309;
  background: rgba(245, 158, 11, 0.14);
}

.notice-tier--popup {
  color: #be123c;
  background: rgba(244, 63, 94, 0.14);
}

.notice-note {
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.5;
}

.notice-filter {
  width: 140px;
}

.th-sort {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.th-sort:hover {
  color: var(--mauth-primary);
}

/* 模板列表：名称与格式标签同一行，格式一眼可见 */
.notice-tpl-name {
  display: inline-block;
  max-width: calc(100% - 72px);
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: middle;
  white-space: nowrap;
}

.notice-tpl-format {
  margin-left: 6px;
  vertical-align: middle;
}

/* 测试邮件：与配置表单拉开距离，避免误点保存 */
.notice-test {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 22px;
  padding-top: 16px;
  border-top: 1px solid var(--mauth-border);
}

.notice-test__title {
  font-size: 13px;
  font-weight: 600;
}

.notice-test__row {
  display: flex;
  gap: 8px;
  max-width: 560px;
}

/* 按钮不参与压缩：图标 + 两个汉字被 flex 一挤就会竖排 */
.notice-test__row .btn {
  flex: none;
  white-space: nowrap;
}

.notice-test__row .input {
  flex: 1 1 auto;
}

/* 事件路由表：一个事件下挂多条「渠道 × 语言 × 模板」路由 */
.notice-route-event .notice-event__label,
.notice-route-event .notice-event__code {
  display: inline;
}
.notice-route-event .notice-event__code {
  margin-left: 6px;
}
.notice-route-event .notice-event__desc {
  margin-left: 8px;
}
.notice-route-event .btn {
  float: right;
}
.notice-route-event-cell {
  color: var(--mauth-text-faint);
  font-size: 10.5px;
}
.notice-route-row .input {
  width: 100%;
  min-width: 0;
  padding: 4px 6px;
  font-size: 12px;
}
.notice-route-flags,
.notice-route-ops {
  display: flex;
  align-items: center;
  gap: 6px;
}
.notice-route-ops .input {
  width: 52px;
  flex: 0 0 52px;
}
.notice-route-empty > td {
  padding-left: 26px;
  color: var(--mauth-text-faint);
  font-size: 12px;
}

/* 表格里的次要信息：事件名 + 编码两行 */
.notice-event__label {
  display: block;
  font-size: 13px;
}

.notice-event__code {
  display: block;
  margin-top: 1px;
  color: var(--mauth-text-faint);
  font-size: 10.5px;
}

.notice-event__desc {
  color: var(--mauth-text-soft);
  font-size: 12px;
}

/* 仅邮件必达的锁定事件：渠道由系统锁定，显示不可切换的说明占位，避免误导 */
.notice-event__locked {
  display: inline-flex;
  align-items: center;
  min-height: 20px;
  color: var(--mauth-text-faint);
  font-size: 11px;
  white-space: nowrap;
}

.notice-tag-inline {
  margin-left: 4px;
  height: 18px;
  padding: 0 5px;
  font-size: 10px;
}

.notice-log__error {
  color: var(--mauth-danger);
  font-size: 12px;
}

.notice-danger {
  color: var(--mauth-danger);
}

.notice-pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 16px 12px;
  border-top: 1px solid var(--mauth-border);
}

.notice-pager__actions {
  display: flex;
  gap: 6px;
}

.is-spinning {
  animation: notice-spin 0.9s linear infinite;
}

@keyframes notice-spin {
  to {
    transform: rotate(360deg);
  }
}

/* 表格空态：与 UserProfileDrawer 的 .table-empty 同构（scoped，故在此复制） */
.table-empty-cell {
  padding: 0 !important;
  background: color-mix(in srgb, var(--mauth-surface-2) 42%, var(--mauth-surface));
}

.table-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 32px 16px;
  color: var(--mauth-text-faint);
  text-align: center;
}

.table-empty__title {
  margin: 6px 0 0;
  color: var(--mauth-text-mid);
  font-size: 13px;
  font-weight: 600;
}

.table-empty__sub {
  max-width: 46ch;
  color: var(--mauth-text-soft);
  font-size: 11.5px;
  line-height: 1.5;
}

@media (max-width: 860px) {
  .notice-split {
    grid-template-columns: 1fr;
  }

  .notice-channels {
    flex-direction: row;
    flex-wrap: wrap;
    border-right: 0;
    border-bottom: 1px solid var(--mauth-border);
  }

  .notice-form {
    grid-template-columns: 1fr;
  }

  .notice-filter {
    width: 100%;
  }
}

/* ── 手动发送：左配置 / 右预览（大厂后台通用的「配置 + 实时反馈」结构） ── */
.notice-send > .panel__head {
  align-items: center;
}

.send-heading {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.send-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(290px, 0.85fr);
  gap: 18px;
  align-items: start;
  padding: 16px 18px 4px;
}

.send-config {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.send-card {
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: color-mix(in srgb, var(--mauth-surface-2) 22%, var(--mauth-surface));
  overflow: hidden;
}

.send-card__head {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 11px 15px;
  border-bottom: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-surface-2) 55%, var(--mauth-surface));
}

.send-card__step {
  flex: none;
  display: grid;
  place-items: center;
  width: 23px;
  height: 23px;
  border-radius: 50%;
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
  font-size: 12px;
  font-weight: 700;
}

.send-card__head h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
  color: var(--mauth-text);
}

.send-card__head p {
  margin: 2px 0 0;
  font-size: 11.5px;
  color: var(--mauth-text-soft);
}

.send-card__body {
  display: grid;
  gap: 14px;
  padding: 14px 15px 16px;
}

.send-field-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

/* 分段选择：比原生 radio 信息密度高，且选中态明确 */
.send-segment {
  display: inline-flex;
  width: fit-content;
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.04));
}

.send-segment--wide {
  display: flex;
  width: 100%;
}

.send-segment--wide button {
  flex: 1;
}

.send-segment button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px 14px;
  border: 0;
  border-radius: calc(var(--mauth-radius-sm) - 2px);
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  transition: background 0.15s var(--ease), color 0.15s var(--ease);
}

.send-segment button:hover {
  background: var(--mauth-hover);
}

.send-segment button.is-on {
  background: var(--mauth-surface);
  color: var(--mauth-primary);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  font-weight: 600;
}

.send-segment--mini button {
  padding: 3px 10px;
  font-size: 11.5px;
}

/* 渠道卡片：多选，「自动」是互斥的默认态 */
.send-channels {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.send-channel {
  display: grid;
  gap: 2px;
  min-width: 86px;
  padding: 7px 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s var(--ease), background 0.15s var(--ease);
}

.send-channel:hover {
  border-color: var(--mauth-primary);
}

.send-channel.is-on {
  border-color: var(--mauth-primary);
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
  font-weight: 600;
}

.send-channel small {
  font-size: 10.5px;
  font-weight: 400;
  color: var(--mauth-text-soft);
}

.send-channel.is-on small {
  color: var(--mauth-primary);
  opacity: 0.75;
}

/* 模板卡片：全部启用模板都可见，推荐只是标记而不是准入条件 */
.send-tpl-list {
  display: grid;
  gap: 6px;
  max-height: 208px;
  overflow: auto;
  padding-right: 2px;
}

.send-tpl {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 8px 11px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
  color: var(--mauth-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s var(--ease), background 0.15s var(--ease);
}

.send-tpl:hover {
  border-color: var(--mauth-primary);
}

.send-tpl.is-on {
  border-color: var(--mauth-primary);
  background: var(--mauth-primary-soft);
}

.send-tpl__check {
  flex: none;
  display: grid;
  place-items: center;
  width: 17px;
  height: 17px;
  margin-top: 1px;
  border: 1px solid var(--mauth-border);
  border-radius: 50%;
  color: var(--mauth-primary);
}

.send-tpl.is-on .send-tpl__check {
  border-color: var(--mauth-primary);
  background: var(--mauth-surface);
}

.send-tpl__main {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.send-tpl__top {
  display: flex;
  align-items: center;
  gap: 7px;
}

.send-tpl__name {
  overflow: hidden;
  font-size: 12.5px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.send-tpl__meta {
  font-size: 11px;
  color: var(--mauth-text-soft);
}

.send-tpl__subject {
  overflow: hidden;
  font-size: 11.5px;
  color: var(--mauth-text-mid);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.send-search {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 190px;
  max-width: 300px;
}

.send-search > svg {
  position: absolute;
  left: 9px;
  color: var(--mauth-text-soft);
  pointer-events: none;
}

.send-picker__search {
  width: 100%;
  padding-left: 29px;
  padding-right: 28px;
}

.send-search__clear {
  position: absolute;
  right: 6px;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--mauth-text-soft);
  cursor: pointer;
}

.send-search__clear:hover {
  background: var(--mauth-hover);
  color: var(--mauth-text);
}

.send-picker__bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.send-check {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: var(--mauth-text-soft);
  cursor: pointer;
}

.send-check--compact {
  font-size: 12px;
  white-space: nowrap;
}

.send-check.is-disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.send-hint {
  margin: 0;
  padding: 8px 11px;
  border-radius: 8px;
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.04));
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
}

.send-picker__table {
  max-height: 232px;
  overflow: auto;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
}

.send-picker__table tr.is-picked td {
  background: var(--mauth-primary-soft);
}

.send-picker__empty {
  margin: 0;
  padding: 16px;
  text-align: center;
  font-size: 12px;
  color: var(--mauth-text-soft);
}

.send-picker__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.send-picker__pager {
  display: flex;
  gap: 7px;
}

.send-chips {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 84px;
  overflow: auto;
}

.send-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px 2px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: 999px;
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.05));
  font-size: 12px;
  color: var(--mauth-text);
}

.send-chip__x {
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--mauth-text-soft);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}

.send-chip__x:hover {
  color: var(--mauth-danger);
}

.linkbtn {
  padding: 0;
  border: 0;
  background: none;
  color: var(--mauth-primary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.linkbtn:hover {
  text-decoration: underline;
}

.send-card-action {
  display: grid;
  grid-template-columns: minmax(110px, 1fr) minmax(160px, 1.6fr) 110px auto;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
}

@media (max-width: 720px) {
  .send-card-action {
    grid-template-columns: 1fr;
  }
}

.send-images {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.send-image {
  position: relative;
  width: 92px;
  height: 72px;
  border-radius: var(--mauth-radius-sm);
  overflow: hidden;
  border: 1px solid var(--mauth-border);
}

.send-image img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.send-image__remove {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 18px;
  height: 18px;
  border: 0;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}

.send-image__add {
  width: 92px;
  height: 72px;
  border: 1px dashed var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-soft);
  font-size: 12px;
  cursor: pointer;
}

.send-image__add:disabled {
  opacity: 0.55;
  cursor: default;
}

.send-image__file {
  display: none;
}

.send-vars {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
}

.send-var {
  gap: 4px;
}

.send-var .field__label {
  font-size: 11.5px;
  color: var(--mauth-text-soft);
}

.send-var__label {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.send-var__key {
  font-size: 10.5px;
  font-weight: 400;
  color: var(--mauth-text-faint);
}

.send-policy {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 12px;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  background: var(--mauth-surface);
}

.send-policy.is-off {
  opacity: 0.62;
}

.send-policy > svg {
  flex: none;
  color: var(--mauth-primary);
}

.send-policy__body {
  flex: 1;
  min-width: 0;
}

.send-policy__title {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--mauth-text);
}

.send-policy__body p {
  margin: 3px 0 0;
  font-size: 11.5px;
  color: var(--mauth-text-soft);
}

/* 右侧预览：把"发出去长什么样"放在配置旁边，而不是靠想象 */
.send-aside {
  position: sticky;
  top: 12px;
  display: grid;
  gap: 14px;
  min-width: 0;
}

.send-preview,
.send-summary {
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
  overflow: hidden;
}

.send-preview__head,
.send-summary__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 11px 14px;
  border-bottom: 1px solid var(--mauth-border);
  font-size: 12.5px;
  font-weight: 600;
  color: var(--mauth-text);
}

.send-preview__head > span:first-child,
.send-summary__head {
  display: flex;
  align-items: center;
  gap: 7px;
}

.send-preview__head svg,
.send-summary__head svg {
  color: var(--mauth-primary);
}

.send-preview__phone {
  margin: 12px 12px 8px;
  border: 1px solid var(--mauth-border);
  border-radius: 10px;
  background: color-mix(in srgb, var(--mauth-surface-2) 50%, var(--mauth-surface));
  overflow: hidden;
}

.send-preview__bar {
  padding: 8px 12px;
  border-bottom: 1px solid var(--mauth-border);
  font-size: 11px;
  color: var(--mauth-text-soft);
}

.send-preview__card {
  display: flex;
  gap: 10px;
  margin: 10px;
  padding: 11px;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  background: var(--mauth-surface);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
}

.send-preview__icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
}

.send-preview__content {
  min-width: 0;
}

.send-preview__content strong {
  display: block;
  font-size: 12.5px;
  color: var(--mauth-text);
}

.send-preview__content p {
  max-height: 132px;
  margin: 6px 0;
  overflow: auto;
  font-size: 12px;
  line-height: 1.7;
  color: var(--mauth-text-mid);
  white-space: pre-wrap;
  word-break: break-word;
}

.send-preview__images {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 6px 0;
}

.send-preview__images img {
  width: 56px;
  height: 48px;
  border-radius: var(--mauth-radius-xs);
  object-fit: cover;
}

.send-preview__content small {
  font-size: 10.5px;
  color: var(--mauth-text-soft);
}

.send-preview__note {
  margin: 0 12px 12px;
  font-size: 11px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
}

.send-summary__list {
  display: grid;
  gap: 9px;
  margin: 0;
  padding: 12px 14px;
}

.send-summary__list > div {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr);
  gap: 8px;
  font-size: 12px;
}

.send-summary__list dt {
  color: var(--mauth-text-soft);
}

.send-summary__list dd {
  margin: 0;
  color: var(--mauth-text);
  text-align: right;
  word-break: break-all;
}

.send-summary__warn {
  display: flex;
  gap: 7px;
  margin: 0 12px 12px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--mauth-warning-soft, var(--mauth-primary-soft));
  color: var(--mauth-warning, var(--mauth-text-mid));
  font-size: 11.5px;
  line-height: 1.6;
}

.send-summary__warn svg {
  flex: none;
  margin-top: 2px;
}

.send-summary__warn ul {
  margin: 0;
  padding-left: 14px;
}

.send-footer {
  position: sticky;
  bottom: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 18px;
  border-top: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-surface-2) 35%, var(--mauth-surface));
}

.send-footer__left,
.send-footer__right {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.send-footer__right {
  margin-left: auto;
}

.send-footer__count {
  font-size: 11.5px;
  color: var(--mauth-text-soft);
}

.send-result {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.send-result--ok {
  color: var(--mauth-success);
}

.send-result--danger {
  color: var(--mauth-danger);
}

/* 部门 / 角色下拉：与查询按钮同一行，窄屏自动换行 */
.send-picker__filter {
  width: 130px;
  height: 32px;
}

/* 多渠道预览：顶部标签只换渠道名，正文保持同一份 */
.send-preview__tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 8px 12px 0;
}

.send-preview__tabs button {
  padding: 4px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: 999px;
  background: none;
  color: var(--mauth-text-soft);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}

.send-preview__tabs button.is-on {
  border-color: var(--mauth-primary);
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
  font-weight: 600;
}

/* 定时发送：输入条贴着底栏上方，展开即用 */
.send-schedule {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 18px;
  border-top: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-surface-2) 35%, var(--mauth-surface));
}

.send-schedule__input {
  width: 220px;
}

/* 送达统计：四项数据 + 时间窗切换 */
.notice-stats {
  display: flex;
  align-items: stretch;
  gap: 10px;
  flex-wrap: wrap;
  padding: 14px 16px;
  border-bottom: 1px solid var(--mauth-border);
}

.notice-stat {
  display: flex;
  flex: 1 1 120px;
  flex-direction: column;
  gap: 4px;
  padding: 10px 14px;
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-surface-2) 42%, var(--mauth-surface));
}

.notice-stat span {
  color: var(--mauth-text-soft);
  font-size: 12px;
}

.notice-stat strong {
  font-size: 20px;
  font-weight: 650;
  line-height: 1.2;
}

.notice-stats__range {
  display: flex;
  align-items: center;
  gap: 4px;
}

.notice-stats__range button {
  padding: 5px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: none;
  color: var(--mauth-text-soft);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.notice-stats__range button.is-on {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
  font-weight: 600;
}

.notice-batch__head {
  border-top: 0;
}

@media (max-width: 1180px) {
  .send-layout {
    grid-template-columns: 1fr;
  }

  .send-aside {
    position: static;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .send-layout {
    padding: 12px;
  }

  .send-aside,
  .send-vars {
    grid-template-columns: 1fr;
  }

  .send-footer {
    flex-direction: column;
    align-items: stretch;
  }

  .send-footer__right {
    justify-content: flex-end;
  }
}

/* 页签内二级导航：通知管理 / 事件治理 */
.subtabbar {
  display: flex;
  gap: 4px;
  margin-bottom: 14px;
  border-bottom: 1px solid var(--mauth-border);
}
.subtabbar button {
  padding: 9px 16px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--mauth-text-soft);
  font-size: 13px;
  cursor: pointer;
}
.subtabbar button:hover {
  color: var(--mauth-text-mid);
}
.subtabbar button.is-on {
  color: var(--mauth-primary);
  border-bottom-color: var(--mauth-primary);
  font-weight: 600;
}
</style>

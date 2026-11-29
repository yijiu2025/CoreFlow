<script setup lang="ts">
/**
 * 通知中心（管理页）
 *
 * 通知工作台负责渠道、模板、事件订阅、草稿和发送记录；审批由独立的审批工作台负责。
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
import { computed, nextTick, onMounted, reactive, ref, watch, type Component } from 'vue';
import { useRouter } from 'vue-router';
import {
  AlertTriangle,
  ArrowRight,
  Activity,
  Bell,
  Bot,
  CalendarClock,
  Check,
  ClipboardCheck,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Info,
  MailCheck,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Smartphone,
  Trash2,
  Users,
  Webhook,
  X
} from 'lucide-vue-next';
import AppSwitch from '@/components/ui/AppSwitch.vue';
import ChannelConfig from '@/components/notice/ChannelConfig.vue';
import TemplateManager from '@/components/notice/TemplateManager.vue';
import NoticeTemplateEditor from '@/components/notice/NoticeTemplateEditor.vue';
import { useToastStore } from '@/stores/toast';
import { useAuthStore } from '@/stores/auth';
import { renderNoticeMarkdown, renderNoticePlainText, substituteNoticeVariables, type NoticeVariableDef } from '@/utils/notice-markdown';
import { useConfirmStore } from '@/stores/confirm';
import { deptTree, listRoles } from '@/api/system';
import type { DeptNode, RoleRow } from '@/api/types';
import {
  getNoticeStats,
  listBatchReceipts,
  listNoticeBatches,
  listNoticeApprovals,
  recallNoticeBatch,
  retryNoticeBatch,
  saveNoticeDraft,
  updateNoticeDraft,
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
  createNoticeTemplate,
  saveNoticeChannelConfig,
  saveNoticeEventSubscriptions,
  testNoticeEmail,
  uploadNoticeImage,
  NOTICE_TIER_LABELS,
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
  NoticeTemplateInput,
  NoticeVariableCatalog
} from '@/api/notice-center';

type TabKey = 'overview' | 'create' | 'management' | 'templates' | 'settings';

const toast = useToastStore();
const confirm = useConfirmStore();
const auth = useAuthStore();
const router = useRouter();

const canConfigRead = computed(() => auth.hasPermission('notice:config:read'));
const canConfigUpdate = computed(() => auth.hasPermission('notice:config:update'));
const canManageConfig = computed(() => canConfigRead.value || canConfigUpdate.value);
const canTemplateRead = computed(() => auth.hasPermission('notice:template:read'));
const canTemplateWrite = computed(() => auth.hasPermission('notice:template:write'));
const canSend = computed(() => auth.hasPermission('notice:send'));
const isSuperadmin = computed(() => auth.me?.roles?.includes('superadmin') === true);
const canApprove = computed(() => auth.hasPermission('notice:approve') || isSuperadmin.value);
const approvalCount = ref(0);

/** 发送管理分两层：任务表是一级，投递明细是独立二级视图，批次详情走右侧抽屉 */
type ManagementView = 'tasks' | 'logs';
const managementView = ref<ManagementView>('tasks');
const selectedBatch = ref<NoticeBatchRow | null>(null);
const BATCH_SOURCE_LABELS: Record<string, string> = {
  direct: '直接发送',
  draft: '草稿发送',
  schedule: '定时发送'
};

/** 主导航按用户任务组织；审批仍在独立审批页面。 */
const tabs = computed(() => [
  ...(canSend.value || canConfigRead.value || canApprove.value ? [{ key: 'overview' as const, label: '工作台' }] : []),
  ...(canSend.value ? [{ key: 'create' as const, label: '新建通知' }] : []),
  ...(canSend.value || canConfigRead.value ? [{ key: 'management' as const, label: '发送管理' }] : []),
  ...(canTemplateRead.value || canTemplateWrite.value || canSend.value ? [{ key: 'templates' as const, label: '模板管理' }] : []),
  ...(canManageConfig.value ? [{ key: 'settings' as const, label: '设置' }] : [])
]);
const tab = ref<TabKey>('overview');
const channelConfigRef = ref<InstanceType<typeof ChannelConfig> | null>(null);
const templateManagerRef = ref<InstanceType<typeof TemplateManager> | null>(null);
const pageMeta = computed(() => ({
  overview: ['通知工作台', '先看待处理事项，再进入发送、模板或设置任务。'],
  create: ['新建通知', '按步骤确定内容、受众和发送方式；高影响通知会进入审批队列。'],
  management: ['发送管理', '统一处理草稿、待审批、定时任务、发送结果和失败重试。'],
  templates: ['模板管理', '维护版本与审批状态；模板提交和审批发布分别处理。'],
  settings: ['通知设置', '渠道、事件路由、人群包和频率规则等低频配置。']
}[tab.value]));
/** 低频设置分组：渠道、事件路由、人群与频率规则。 */
const settingsSubTab = ref<'channels' | 'routes' | 'governance'>('channels');
const refreshing = ref(false);

watch(tabs, available => {
  if (!available.some(item => item.key === tab.value)) tab.value = available[0]?.key || 'overview';
}, { immediate: true });

watch(canSend, allowed => {
  if (!allowed && tab.value === 'create') tab.value = 'overview';
}, { immediate: true });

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

/** 多渠道名：一条路由可选多个渠道，展示时拼成一串 */
function channelLabels(ids: string[]): string {
  return (ids || []).map(channelLabel).join('、') || '—';
}

/** 路由行的渠道 / 语言：后端统一返回数组，这里仍兼容存量单值（JSON 串 / 字符串） */
function asRouteList(value: string[] | string | null | undefined): string[] {
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  if (!value) return [];
  const raw = String(value).trim();
  if (!raw) return [];
  if (raw.startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch {
      /* 非法 JSON 按单值处理 */
    }
  }
  return [raw];
}

/** 表格渠道列只放图标：文字太宽会把整张路由表挤变形 */
const CHANNEL_ICONS: Record<string, Component> = {
  inapp: Bell,
  email: MailCheck,
  feishu: Bot,
  wecom: MessageSquare,
  dingtalk: MessageSquare,
  webhook: Webhook,
  sms: Smartphone
};
function channelIcon(id: string): Component {
  return CHANNEL_ICONS[id] || Bell;
}

/**
 * 编码列悬浮：一次给出这个事件的全部关键信息
 *
 * 事件定义和路由是两层概念，管理员常在表格里只看到一串 code 就得来回开弹窗确认。
 * 这里把「定义（分类/等级/触发/默认渠道/变量）」和「路由（条数）」压进一个 tooltip，
 * 悬浮即可判断该去改事件类型还是改路由。
 */
function eventTooltip(event: NoticeEvent): string {
  const variables = event.variables || [];
  return [
    `${event.label}（${event.code}）`,
    `分类：${event.category || '其他'} · 等级：${NOTICE_TIER_LABELS[event.tier || 'normal'] || '普通'} · 触发：${
      event.trigger === 'auto' ? '业务自动触发' : '管理员手动发送'
    }`,
    `事件说明：${event.description || '无'}`,
    `默认渠道（无路由时兜底）：${(event.defaultChannels || []).map(channelLabel).join('、') || '无'}`,
    `已配路由：${(event.routes || []).length} 条`,
    ...(variables.length ? [`变量契约：${variables.map(v => `{{${v.key}}}${v.label ? ` · ${v.label}` : ''}`).join('、')}`] : [])
  ].join('\n');
}

/** 事件类型管理列表的编码悬浮：展示定义层全部字段 */
function eventDefTooltip(def: NoticeEventDef): string {
  return [
    `${def.label}（${def.code}）`,
    `分类：${def.category || '其他'} · 触发：${def.trigger === 'manual' ? '手动发送' : '自动触发'} · 等级：${
      NOTICE_TIER_LABELS[def.tier || 'normal'] || '普通'
    }`,
    `事件说明：${def.description || '无'}`,
    `默认渠道（无路由时兜底）：${(def.defaultChannels || []).map(channelLabel).join('、') || '无'}`,
    `变量契约：${(def.variables || []).map(v => `{{${v.key}}}`).join('、') || '无'}`
  ].join('\n');
}

/* ── 模板 ─────────────────────────────────────────────────── */

/** 可用变量字典：模板编辑器参考区与发送页变量说明共用，后端常量单一来源 */
const variableCatalog = ref<NoticeVariableCatalog | null>(null);

const templates = ref<NoticeTemplate[]>([]);

/* ── 事件订阅 ─────────────────────────────────────────────── */

const events = ref<NoticeEvent[]>([]);
/** 后端下发的当前分类：管理员新增分类后自动出现在分组与下拉里 */
const eventCategories = ref<string[]>([]);
/** 路由弹窗可选模板：只含已发布且启用的模板，并带安全预览所需内容 */
const routeTemplates = ref<Array<{ id: number; name: string; language: string; format: string; subject: string | null; body: string; variables: NoticeVariableDef[] }>>([]);
const routeDialogOpen = ref(false);
const routeEditing = ref<{ eventCode: string; index: number } | null>(null);
const routeForm = reactive({
  eventCode: '',
  channels: [] as string[],
  languages: [] as string[],
  description: '',
  templateId: '' as string | number,
  enabled: true,
  autoExecute: true,
  priority: 0
});
const routeDialogEvent = computed(() => events.value.find(event => event.code === routeForm.eventCode) || null);
const routeDialogChannels = computed(() => {
  const options = eventChannels.value.filter(channel => channel.implemented);
  return routeDialogEvent.value?.userConfigurable === false ? options.filter(channel => channel.id === 'email') : options;
});
/** 模板搜索框：输入即过滤，点选即写入 templateId；不选则按内容兜底 */
const templateQuery = ref('');
const templatePickerOpen = ref(false);
const routeDialogTemplates = computed(() => {
  const preferred = routeForm.languages;
  return [...routeTemplates.value].sort((a, b) => {
    const aMatch = preferred.includes(a.language) ? 0 : 1;
    const bMatch = preferred.includes(b.language) ? 0 : 1;
    return aMatch - bMatch || a.id - b.id;
  });
});
const routeDialogTemplateMatches = computed(() => {
  const query = templateQuery.value.trim().toLowerCase();
  return routeDialogTemplates.value.filter(template => {
    if (!query) return true;
    const haystack = `${template.name} #${template.id} ${template.language} ${template.subject || ''}`.toLowerCase();
    return haystack.includes(query);
  });
});
const routeDialogTemplate = computed(() => routeTemplates.value.find(template => template.id === Number(routeForm.templateId)) || null);
const routeDialogTemplateHtml = computed(() => {
  if (!routeDialogTemplate.value) return '';
  const body = substituteNoticeVariables(routeDialogTemplate.value.body, routeDialogTemplate.value.variables);
  return routeDialogTemplate.value.format === 'markdown' ? renderNoticeMarkdown(body) : renderNoticePlainText(body);
});
/** 路由语言：常见语种打底，行里已有的自定义语言会自动并入 */
const ROUTE_LANGUAGES = ['zh-CN', 'zh-TW', 'en-US', 'ja-JP', 'ko-KR'];
/** 常见语种打底，路由行里已有的自定义语言自动并入，避免编辑时选项消失 */
const routeLanguageChoices = computed(() => {
  const set = new Set(ROUTE_LANGUAGES);
  for (const language of routeForm.languages) if (language) set.add(language);
  return [...set];
});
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
const defaultManualEvent = computed(() => {
  const manualEvents = manualEventGroups.value.flatMap(group => group.events);
  return manualEvents.find(event => event.code === 'admin.announcement') || manualEvents[0] || null;
});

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
    tab.value = 'create';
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

/* ── 手动发送 ─────────────────────────────────────────────── */
const sendEventCode = ref('');
/** 接收人范围：all = 全员（状态正常用户）/ pick = 指定用户 */
const sendScope = ref<'all' | 'pick'>('pick');
const sendStep = ref<1 | 2 | 3>(1);
const sendPayloadText = ref('{}');
const sendForcePopup = ref(false);
const sending = ref(false);
/** 指定模板：'' = 自动按事件码 + 渠道匹配；数字 = 手选任一启用模板（编码无硬性要求） */
const sendTemplateId = ref<number | ''>('');
/** 模板选择方式：auto = 由事件码匹配；specific = 从卡片列表手选 */
const sendTemplateMode = ref<'auto' | 'specific'>('specific');
const inlineTemplateEditorOpen = ref(false);
const advancedEventOpen = ref(false);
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
const draftBatchId = ref<number | null>(null);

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

/** 手动发送可选已发布模板，也可由模板管理员临时使用草稿；草稿始终不进入自动路由。 */
const sendTemplates = computed(() =>
  templates.value
    .filter(template => template.enabled && (template.status === 'published' || (canTemplateWrite.value && template.status === 'draft')))
    .slice()
    .sort((a, b) => Number(isRecommendedTemplate(b)) - Number(isRecommendedTemplate(a)))
);
const sendTemplateKeyword = ref('');
const visibleSendTemplates = computed(() => {
  const keyword = sendTemplateKeyword.value.trim().toLocaleLowerCase();
  if (!keyword) return sendTemplates.value;
  return sendTemplates.value.filter(template =>
    [template.name, template.subject, template.language, String(template.id)]
      .some(value => String(value || '').toLocaleLowerCase().includes(keyword))
  );
});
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
    .map(route => route.channel)
    .flatMap(channels => asRouteList(channels));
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
  required: boolean;
}

/**
 * 变量声明来自模板（手选用手选模板，自动模式用推荐模板）。
 * 有 defs 时用中文名 / 说明 / 示例，老模板只有变量名时按 key 兜底。
 */
const sendVarFields = computed<SendVarField[]>(() => {
  const autoFilledKeys = new Set((variableCatalog.value?.global || []).filter(item => item.autoFilled).map(item => item.key));
  const eventVariables = variableCatalog.value?.events.find(item => item.code === sendEventCode.value)?.variables || [];
  const eventByKey = new Map(eventVariables.map(item => [item.key, item]));
  const defs = previewTemplate.value?.variableDefs;
  let fields: SendVarField[];
  if (Array.isArray(defs) && defs.length) {
    fields = defs
      .map(def => ({
        key: String(def.key || '').trim(),
        label: String(def.label || eventByKey.get(def.key)?.label || '').trim(),
        description: String(def.description || eventByKey.get(def.key)?.description || '').trim(),
        example: String(def.example || eventByKey.get(def.key)?.example || '').trim(),
        required: Boolean(def.required || eventByKey.get(def.key)?.required)
      }))
      .filter(item => item.key);
  } else {
    fields = normalizeTemplateVars(previewTemplate.value?.variables).map(key => {
      const eventVariable = eventByKey.get(key);
      return {
        key,
        label: eventVariable?.label || key,
        description: eventVariable?.description || '',
        example: eventVariable?.example || '',
        required: Boolean(eventVariable?.required)
      };
    });
  }
  // 用户资料由投递服务按每个收件人自动注入，不进入手填表单或缺失校验。
  return fields.filter(item => !autoFilledKeys.has(item.key));
});
const sendVariables = computed(() => sendVarFields.value.map(item => item.key));
const systemAutoVariables = computed(() => {
  const usedKeys = new Set([
    ...(previewTemplate.value?.variableDefs || []).map(item => item.key),
    ...normalizeTemplateVars(previewTemplate.value?.variables)
  ]);
  return (variableCatalog.value?.global || []).filter(item => item.autoFilled && usedKeys.has(item.key));
});

/** 明确告诉管理员：用户资料类变量系统会自动补，不用在这里手填 */
const autoVariableHint = computed(() => {
  const auto = systemAutoVariables.value;
  if (!auto.length) return '';
  const labels = auto.slice(0, 4).map(item => item.label || item.key).join('、');
  return `${labels}${auto.length > 4 ? `等 ${auto.length} 项` : ''}由系统按每位接收人自动填充，无需填写。`;
});

/** 已填写的变量（供预览替换）；payload 非法时不渲染成脏数据 */
const parsedPayload = computed<Record<string, unknown>>(() => {
  try {
    const value = JSON.parse(sendPayloadText.value || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const safePayload = { ...(value as Record<string, unknown>) };
    for (const variable of systemAutoVariables.value) delete safePayload[variable.key];
    return safePayload;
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
const isHighImpactNotice = computed(() => sendScope.value === 'all' || sendForcePopup.value);
const requiresApproval = computed(() => isHighImpactNotice.value && !isSuperadmin.value);
const missingVariables = computed(() => sendVarFields.value.filter(field => field.required).map(field => field.key).filter(key => {
  const value = parsedPayload.value[key];
  return value === undefined || value === null || value === '';
}));
/** 指定用户模式下的接收人总数：手选用户 + 人群包解析结果（与 buildSendConfig 的 explicitIds 同源） */
const explicitRecipientCount = computed(() =>
  new Set([...selectedUsers.value.map(user => user.id), ...audienceUserIds.value]).size
);
const estimatedReach = computed(() => sendScope.value === 'all' ? normalUserTotal.value : explicitRecipientCount.value);
const sendWarnings = computed<string[]>(() => {
  const list: string[] = [];
  if (!sendEventCode.value) list.push('还没选通知场景');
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

watch(manualEventGroups, () => {
  if (!sendEventCode.value && defaultManualEvent.value) sendEventCode.value = defaultManualEvent.value.code;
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
/** 发送批次表列数：与 check-table-columns 的「首表列数」解耦，避免首表加列误伤 */
const MG_TASK_COLUMNS = 6;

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
  eventDefListDialog.value = true;
  await loadEventDefs();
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
/** 批次下钻：从发送任务行点进来只看该批次的投递明细 */
const logBatchId = ref<number | null>(null);
const logSortBy = ref<'createdAt' | 'eventCode' | 'channel' | 'status'>('createdAt');
const logSortOrder = ref<'asc' | 'desc'>('desc');
const logPage = ref(1);
const LOG_PAGE_SIZE = 20;
const logsLoading = ref(false);
/** 日志表列数（含批次列），空态跨列用 */
const logColumns = 7;

/** 日志总页数（空集时仍是 1，避免"第 0 / 0 页"） */
const logPages = computed(() => Math.max(1, Math.ceil(logTotal.value / LOG_PAGE_SIZE)));

const LOG_SOURCE_LABELS: Record<string, string> = {
  manual: '手动发送',
  auto: '自动发送',
  module: '相关模块'
};

/** 当前筛选条件摘要：让用户和导出范围看到同一份口径 */
const logFilterSummary = computed(() => {
  const parts = [
    LOG_SOURCE_LABELS[logSource.value] || '全部来源',
    logStatus.value === 'sent' ? '仅成功' : logStatus.value === 'failed' ? '仅失败' : '全部状态',
    logChannel.value ? channelLabel(logChannel.value) : '全部渠道',
    logEventCode.value ? eventLabel(logEventCode.value) : '全部事件',
    logBatchId.value ? `批次 #${logBatchId.value}` : '全部批次',
    `近 ${statsDays.value} 天`
  ];
  return parts.join(' · ');
});

const hasLogFilters = computed(() => Boolean(
  logStatus.value || logChannel.value || logEventCode.value || logBatchId.value || logSource.value === 'manual'
));

/** 一键回到默认口径（手动 · 近 7 天 · 全部渠道/事件/批次） */
function resetLogFilters(): void {
  logStatus.value = '';
  logSource.value = 'manual';
  logChannel.value = '';
  logEventCode.value = '';
  logBatchId.value = null;
  resetLogPage();
}

/** 从批次行下钻到投递明细（切到二级视图，不再混排） */
function filterLogsByBatch(batchId: number): void {
  logBatchId.value = batchId;
  logSource.value = '';
  logStatus.value = '';
  managementView.value = 'logs';
  selectedBatch.value = null;
  resetLogPage();
}

function switchManagementView(view: ManagementView): void {
  managementView.value = view;
  if (view === 'logs') void loadLogs();
}

function batchSourceLabel(source: string): string {
  return BATCH_SOURCE_LABELS[source] || source || '未知来源';
}

/** 投递成功率：只用于列表里的迷你进度条，不改变任何筛选口径 */
function batchSuccessRate(batch: NoticeBatchRow): number {
  const total = batch.summary.total || batch.summary.sent + batch.summary.failed + batch.summary.skipped;
  if (!total) return 0;
  return Math.max(0, Math.min(100, Math.round(batch.summary.sent / total * 100)));
}

function formatPayloadValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function openBatchDetail(batch: NoticeBatchRow): void {
  selectedBatch.value = batch;
}

function closeBatchDetail(): void {
  selectedBatch.value = null;
}

/** 投递明细里点批次号：若当前页恰好有该批次则直接展开详情 */
function openBatchById(batchId: number): void {
  const found = batches.value.find(item => item.id === batchId);
  if (found) openBatchDetail(found);
  else filterLogsByBatch(batchId);
}

/** 从详情抽屉跳到该批次的投递明细 */
function openBatchLogs(batchId: number): void {
  filterLogsByBatch(batchId);
  void nextTick(() => document.getElementById('notice-log-view')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
}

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
 * 发送页只加载可用模板；模板管理页由独立组件管理筛选和审批状态。
 */
async function loadTemplates(): Promise<void> {
  try {
    const query: { channel?: string; status?: NoticeTemplate['status']; language?: string } = {};
    if (!canTemplateRead.value && !canTemplateWrite.value) query.status = 'published';
    const res = await listNoticeTemplates(query);
    templates.value = res.rows;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '模板加载失败');
  }
}

function openInlineTemplateEditor(): void {
  if (!canTemplateWrite.value) return;
  if (channels.value.length === 0) void loadChannels();
  if (events.value.length === 0) void loadEvents();
  if (variableCatalog.value === null) void loadVariables();
  inlineTemplateEditorOpen.value = true;
}

async function onInlineTemplateSaved(payload: NoticeTemplateInput): Promise<void> {
  try {
    const created = await createNoticeTemplate(payload);
    await loadTemplates();
    inlineTemplateEditorOpen.value = false;
    toast.push('草稿模板已保存，可在本次手动发送中使用；如需共享或自动匹配，请提交发布审批');
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '模板创建失败', 'danger');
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
      batchId: logBatchId.value || undefined,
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

/** 工作台审批角标只对审批人显示；审批动作在独立工作台完成。 */
async function loadApprovalCount(): Promise<void> {
  if (!canApprove.value) return;
  try {
    const result = await listNoticeApprovals({ status: 'pending', templateStatus: 'pending', pageSize: 1, templatePageSize: 1 });
    approvalCount.value = result.batchApprovals.total + result.templateApprovals.total;
  } catch {
    approvalCount.value = 0;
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
  if (tab.value === 'management') {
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

/** 将草稿内容恢复到发送编辑台；用户 ID 暂以 ID 标识，继续编辑时仍保持原收件范围。 */
async function continueDraft(batch: NoticeBatchRow): Promise<void> {
  if (batch.status !== 'draft') return;
  const config = batch.config;
  draftBatchId.value = batch.id;
  tab.value = 'create';
  sendStep.value = 1;
  sendEventCode.value = config.eventCode;
  advancedEventOpen.value = config.eventCode !== 'admin.announcement';
  await nextTick();

  sendScope.value = config.allUsers ? 'all' : 'pick';
  selectedUsers.value = (config.userIds || []).map(id => ({ id, username: `用户 #${id}`, email: '' }));
  audienceUserIds.value = [];
  sendTemplateMode.value = config.templateId ? 'specific' : 'auto';
  sendTemplateId.value = config.templateId || '';
  sendChannels.value = [...(config.channels || [])];
  sendForcePopup.value = Boolean(config.forcePopup);
  sendImages.value = [...(config.images || [])];
  sendCardActions.value = (config.cardActions || []).map(action => ({
    label: action.label,
    action: action.action || '',
    url: action.url || ''
  }));
  sendPayloadText.value = JSON.stringify(config.payload || {}, null, 2);
  payloadMode.value = 'json';
  for (const key of Object.keys(payloadFields)) delete payloadFields[key];
  toast.push(`已打开草稿 #${batch.id}，保存后更新原草稿`);
}

/** 开始一份全新的通知，避免沿用正在编辑的草稿内容。 */
async function startNewNotice(): Promise<void> {
  if (draftBatchId.value) {
    const ok = await confirm.ask({
      title: '离开草稿编辑',
      message: `批次 #${draftBatchId.value} 尚未保存的修改会丢失，已保存的原草稿不受影响。`,
      confirmText: '离开编辑'
    });
    if (!ok) return;
  }
  draftBatchId.value = null;
  sendStep.value = 1;
  if (events.value.length === 0) await loadEvents();
  sendEventCode.value = defaultManualEvent.value?.code || '';
  advancedEventOpen.value = false;
  sendScope.value = 'pick';
  selectedUsers.value = [];
  audienceUserIds.value = [];
  sendTemplateMode.value = 'specific';
  sendTemplateKeyword.value = '';
  sendTemplateId.value = '';
  sendChannels.value = [];
  sendForcePopup.value = false;
  sendImages.value = [];
  sendCardActions.value = [];
  sendPayloadText.value = '{}';
  payloadMode.value = 'form';
  for (const key of Object.keys(payloadFields)) delete payloadFields[key];
  tab.value = 'create';
}

function nextSendStep(): void {
  if (sendStep.value === 1 && !sendEventCode.value) {
    toast.push('先选择一个通知场景', 'danger');
    return;
  }
  if (sendStep.value === 2 && sendScope.value === 'pick' && explicitRecipientCount.value === 0) {
    toast.push('先选择接收人或应用人群包', 'danger');
    return;
  }
  if (sendStep.value < 3) sendStep.value = (sendStep.value + 1) as 2 | 3;
}

function previousSendStep(): void {
  if (sendStep.value > 1) sendStep.value = (sendStep.value - 1) as 1 | 2;
}

function setSendStep(step: number): void {
  if (step >= 1 && step < sendStep.value) sendStep.value = step as 1 | 2 | 3;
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
  // 系统资料变量统一由后端按接收人注入；高级 JSON 也不能覆盖个人资料字段。
  const reservedAutoKeys = new Set((variableCatalog.value?.global || []).filter(item => item.autoFilled).map(item => item.key));
  for (const key of reservedAutoKeys) delete payload[key];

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
  if (requiresApproval.value) return submitDraft();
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
  const editingId = draftBatchId.value;
  const ok = await confirm.ask({
    title: editingId ? '保存草稿修改' : requiresApproval.value ? '提交审批' : '确认保存草稿',
    message: requiresApproval.value
      ? `${describeSend(event)}。此类通知需要审批；保存后不会立即发送，并会进入审批待办。`
      : `${describeSend(event)}。保存后不会发送，可回到草稿箱继续处理。`,
    confirmText: requiresApproval.value ? '提交审批' : editingId ? '保存修改' : '确认保存'
  });
  if (!ok) return;

  savingDraft.value = true;
  try {
    const { batch } = editingId
      ? await updateNoticeDraft(editingId, config)
      : await saveNoticeDraft(config);
    const text = batch.status === 'pending_approval'
      ? `已提交审批，批次 ${batch.id}；审批通过后才会发送`
      : `草稿已保存，批次 ${batch.id}；保存草稿不会发送`;
    lastSendResult.value = { tone: 'ok', text, batchId: batch.id };
    toast.push(text);
    draftBatchId.value = null;
    await loadBatches();
    if (batch.status === 'pending_approval' && canApprove.value) void router.push({ name: 'system-notice-approvals' });
    else tab.value = 'management';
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
    message: `${describeSend(event)}。${requiresApproval.value ? '该通知会先进入审批待办，审批通过后再按指定时间发送。' : `将按指定时间发送（${formatTime(when.toISOString())}）；到点前可以在发送记录里撤回。`}`,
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
  tab.value = 'management';
  managementView.value = 'logs';
  void loadLogs();
}

/** 结果条直达本次批次的回执 */
function viewLastReceipt(): void {
  const id = lastSendResult.value?.batchId;
  if (!id) return;
  tab.value = 'management';
  void loadLogs();
  void openReceipt(id);
}

/** 当前页签刷新 */
async function refreshCurrent(): Promise<void> {
  refreshing.value = true;
  try {
    if (tab.value === 'settings') {
      if (settingsSubTab.value === 'channels') await channelConfigRef.value?.refresh();
      else if (settingsSubTab.value === 'routes') await Promise.all([loadEvents(), loadEventDefs()]);
      else await loadGovernance();
    } else if (tab.value === 'create') {
      const jobs: Promise<unknown>[] = [];
      if (canSend.value) jobs.push(loadEvents(), loadBatches(), loadRecipients(), loadRecipientFilters(), loadNormalUserTotal());
      await Promise.all(jobs);
    } else if (tab.value === 'templates') await templateManagerRef.value?.refresh();
    else if (tab.value === 'management') {
      await Promise.all([...(canConfigRead.value ? [loadLogs(), loadStats()] : []), ...(canSend.value ? [loadBatches()] : [])]);
    } else {
      await Promise.all([...(canConfigRead.value ? [loadStats(), loadLogs()] : []), ...(canSend.value ? [loadBatches()] : []), ...(canManageConfig.value || canSend.value ? [loadChannels(true)] : []), ...(canApprove.value ? [loadApprovalCount()] : [])]);
    }
  } finally {
    refreshing.value = false;
  }
}

function openApprovals(): void {
  if (!canApprove.value) return;
  void router.push({ name: 'system-notice-approvals' });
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

/* ── 事件订阅 ─────────────────────────────────────────────── */

/** 只标脏，点保存才落库 */
function markEventDirty(code: string): void {
  const next = new Set(dirtyEvents.value);
  next.add(code);
  dirtyEvents.value = next;
}

/** 新路由的默认渠道：锁定事件固定邮件，其余取事件默认渠道与已接入渠道的交集 */
function defaultRouteChannels(event?: NoticeEvent | null): string[] {
  if (event?.userConfigurable === false) return ['email'];
  const implemented = eventChannels.value.filter(channel => channel.implemented).map(channel => channel.id);
  const preferred = (event?.defaultChannels || []).filter(id => implemented.includes(id));
  return preferred.length ? preferred : implemented.slice(0, 1);
}

/** 同步模板搜索框与当前选中的模板 */
function syncTemplateQuery(): void {
  const template = routeDialogTemplate.value;
  templateQuery.value = template ? `${template.name} · #${template.id}` : '';
}

function addRoute(event?: NoticeEvent): void {
  if (!eventChannels.value.some(channel => channel.implemented)) {
    toast.push('还没有已接入的渠道，请先在「渠道配置」里完成接入', 'danger');
    return;
  }
  if (event && (event.routes || []).length >= 50) {
    toast.push('单个事件最多 50 条路由', 'danger');
    return;
  }
  routeEditing.value = null;
  Object.assign(routeForm, {
    eventCode: event?.code || events.value[0]?.code || '',
    channels: defaultRouteChannels(event),
    languages: ['zh-CN'],
    description: '',
    templateId: '',
    enabled: true,
    autoExecute: true,
    priority: 0
  });
  templatePickerOpen.value = false;
  syncTemplateQuery();
  routeDialogOpen.value = true;
}

function editRoute(event: NoticeEvent, route: NoticeEventRoute, index: number): void {
  routeEditing.value = { eventCode: event.code, index };
  Object.assign(routeForm, {
    eventCode: event.code,
    channels: asRouteList(route.channel),
    languages: asRouteList(route.language),
    description: route.description || '',
    templateId: route.templateId ?? '',
    enabled: route.enabled !== false,
    autoExecute: route.autoExecute !== false,
    priority: Number(route.priority || 0)
  });
  templatePickerOpen.value = false;
  syncTemplateQuery();
  routeDialogOpen.value = true;
}

/** 用户手改搜索词后不再指向原模板，避免"框里写着 A、实际发 B" */
function onTemplateQuery(): void {
  const selected = routeDialogTemplate.value;
  if (selected && templateQuery.value !== `${selected.name} · #${selected.id}`) routeForm.templateId = '';
  templatePickerOpen.value = true;
}

function pickTemplate(template: { id: number } | null): void {
  routeForm.templateId = template ? template.id : '';
  templatePickerOpen.value = false;
  syncTemplateQuery();
}

function onTemplateBlur(): void {
  window.setTimeout(() => {
    templatePickerOpen.value = false;
  }, 160);
}

function saveRouteDialog(): void {
  const event = routeDialogEvent.value;
  if (!event) {
    toast.push('请选择事件类型', 'danger');
    return;
  }
  if (!routeForm.channels.length) {
    toast.push('请选择已接入的发送渠道', 'danger');
    return;
  }
  if (!routeForm.languages.length) {
    toast.push('请至少选择一种内容语言', 'danger');
    return;
  }
  const routes = event.routes || (event.routes = []);
  if (!routeEditing.value && routes.length >= 50) {
    toast.push('单个事件最多 50 条路由', 'danger');
    return;
  }
  const overlap = (a: string[], b: string[]) => a.some(item => b.includes(item));
  const duplicateIndex = routes.findIndex((route, index) => {
    if (routeEditing.value?.eventCode === event.code && routeEditing.value.index === index) return false;
    return (
      overlap(asRouteList(route.channel), routeForm.channels) &&
      overlap(asRouteList(route.language), routeForm.languages)
    );
  });
  if (duplicateIndex >= 0) {
    toast.push('这些渠道与语言的组合已有路由，请编辑原有路由', 'danger');
    return;
  }
  const old = routeEditing.value?.eventCode === event.code ? routes[routeEditing.value.index] : null;
  const route: NoticeEventRoute = {
    ...(old || {}),
    eventCode: event.code,
    channel: [...routeForm.channels],
    language: [...routeForm.languages],
    description: routeForm.description.trim(),
    templateId: routeForm.templateId === '' ? null : Number(routeForm.templateId),
    enabled: routeForm.enabled,
    autoExecute: routeForm.autoExecute,
    priority: Number(routeForm.priority) || 0,
    conditions: old?.conditions ?? null
  };
  if (routeEditing.value?.eventCode === event.code) routes.splice(routeEditing.value.index, 1, route);
  else routes.push(route);
  markEventDirty(event.code);
  routeDialogOpen.value = false;
}

function removeRoute(event: NoticeEvent, index: number): void {
  if (!event.routes) return;
  event.routes.splice(index, 1);
  markEventDirty(event.code);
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
  if (key === 'overview') {
    if (canConfigRead.value) { void loadStats(); void loadLogs(); }
    if (canSend.value) void loadBatches();
    if (canApprove.value) void loadApprovalCount();
    if (canManageConfig.value || canSend.value) void loadChannels();
  } else if (key === 'create') {
    if (canSend.value) {
      void loadBatches();
      if (events.value.length === 0) void loadEvents();
      if (recipientRows.value.length === 0) void loadRecipients();
      if (deptOptions.value.length === 0) void loadRecipientFilters();
      if (normalUserTotal.value === 0) void loadNormalUserTotal();
    }
  } else if (key === 'templates') {
    if (canTemplateRead.value || canTemplateWrite.value || canSend.value) void loadTemplates();
  } else if (key === 'management') {
    if (canManageConfig.value && events.value.length === 0) void loadEvents();
    if (canConfigRead.value) {
      void loadLogs();
      if (canSend.value) void loadBatches();
      void loadStats();
    }
  } else if (canManageConfig.value) {
    if (settingsSubTab.value === 'channels') { void loadChannels(); void loadConfig(activeChannel.value); }
    else if (settingsSubTab.value === 'routes') { void loadEvents(); void loadEventDefs(); }
    else { void loadEvents(); void loadGovernance(); }
  }
});

watch(settingsSubTab, key => {
  if (!canManageConfig.value) return;
  if (key === 'channels') { void loadChannels(); void loadConfig(activeChannel.value); }
  else if (key === 'routes') { void loadEvents(); void loadEventDefs(); }
  else { void loadEvents(); void loadGovernance(); }
});

/* 换事件 = 换一封全新的通知：模板、变量值、图片、卡片按钮、渠道全部重置 */
watch(sendEventCode, code => {
  sendTemplateId.value = '';
  sendTemplateMode.value = 'specific';
  sendTemplateKeyword.value = '';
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
    if (canManageConfig.value || canSend.value || canTemplateWrite.value) await loadChannels();
    if (canManageConfig.value) {
      await loadConfig(activeChannel.value);
    }
    if (canTemplateRead.value || canTemplateWrite.value || canSend.value) void loadTemplates();
    if (canSend.value) {
      void loadVariables();
      void loadEvents();
      void loadBatches();
      void loadRecipients();
      void loadRecipientFilters();
      void loadNormalUserTotal();
    }
    if (canApprove.value) void loadApprovalCount();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '通知配置加载失败');
  }
});
</script>

<template>
  <div>
    <div class="page__head notice-page-head">
      <div>
        <h2 class="page__title">{{ pageMeta[0] }}</h2>
        <span class="page__sub">{{ pageMeta[1] }}</span>
      </div>
      <div class="notice-head-actions">
        <button v-if="canApprove" class="btn" type="button" @click="openApprovals">
          <ClipboardCheck :size="15" /> 审批待办 <span v-if="approvalCount" class="notice-nav-count">{{ approvalCount }}</span>
        </button>
        <button v-if="canSend && tab === 'management'" class="btn btn--primary" type="button" @click="startNewNotice">
          <Plus :size="15" /> 新建通知
        </button>
      </div>
    </div>

    <div class="notice-task-nav" role="tablist" aria-label="通知中心任务">
        <button
          v-for="item in tabs"
          :key="item.key"
          class="notice-task-nav__item"
          :class="{ 'is-on': tab === item.key }"
          type="button"
          @click="tab = item.key"
        >
          {{ item.label }}
        </button>
        <span class="notice-task-nav__spacer"></span>
        <button class="btn btn--sm" type="button" :disabled="refreshing" @click="refreshCurrent">
          <RefreshCw :size="15" :class="{ 'is-spinning': refreshing }" /> 刷新
        </button>
    </div>

    <!-- 工作台：把待处理、失败、近期发送和渠道状态放在首屏 -->
    <section v-if="tab === 'overview'" class="notice-overview">
      <div class="notice-overview__welcome">
        <div>
          <span class="notice-overview__eyebrow"><Activity :size="14" /> 通知运营概览</span>
          <h3>把通知送到正确的人手中</h3>
          <p>从新建通知开始；发送后的草稿、定时任务和失败记录都可在发送管理中继续处理。</p>
        </div>
        <button v-if="canSend" class="btn btn--primary" type="button" @click="startNewNotice"><Plus :size="16" /> 发通知</button>
      </div>

      <div class="notice-overview__metrics">
        <button v-if="canApprove" class="notice-metric notice-metric--approval" type="button" @click="openApprovals">
          <span class="notice-metric__label">待审批</span><strong>{{ approvalCount }}</strong><span>进入审批工作台 <ArrowRight :size="14" /></span>
        </button>
        <button v-if="canConfigRead" class="notice-metric notice-metric--failed" type="button" @click="tab = 'management'; logStatus = 'failed'; resetLogPage()">
          <span class="notice-metric__label">近期发送失败</span><strong>{{ stats?.failed ?? '—' }}</strong><span>查看投递明细 <ArrowRight :size="14" /></span>
        </button>
        <button v-if="canSend || canConfigRead" class="notice-metric" type="button" @click="tab = 'management'">
          <span class="notice-metric__label">发送批次</span><strong>{{ batchTotal }}</strong><span>管理全部状态 <ArrowRight :size="14" /></span>
        </button>
        <button v-if="canConfigRead || canConfigUpdate || canSend" class="notice-metric" type="button" :disabled="!canManageConfig" @click="tab = 'settings'; settingsSubTab = 'channels'">
          <span class="notice-metric__label">渠道接入</span><strong>{{ channels.filter(channel => channel.implemented).length }} / {{ channels.length }}</strong><span>查看渠道配置 <ArrowRight :size="14" /></span>
        </button>
      </div>

      <div class="notice-overview__grid">
        <section class="notice-overview__panel">
          <header><div><h3>近期批次</h3><p>查看最近的发送任务及当前状态</p></div><button class="linkbtn" @click="tab = 'management'">全部发送管理 <ArrowRight :size="14" /></button></header>
          <div v-if="batchesLoading && !batches.length" class="notice-overview__empty">正在加载近期批次…</div>
          <div v-else-if="!batches.length" class="notice-overview__empty"><FileText :size="20" /><span>还没有发送任务</span><button v-if="canSend" class="linkbtn" @click="startNewNotice">创建第一条通知</button></div>
          <div v-else class="notice-overview__batch-list">
            <button v-for="batch in batches.slice(0, 5)" :key="batch.id" class="notice-overview__batch" @click="tab = 'management'">
              <span class="notice-overview__batch-icon"><Bell :size="16" /></span><span class="notice-overview__batch-title"><strong>{{ eventLabel(batch.eventCode) }}</strong><small>批次 #{{ batch.id }} · {{ formatTime(batch.createdAt || '') }}</small></span>
              <span :class="['tag', batchStatusMeta(batch.status).tag]">{{ batchStatusMeta(batch.status).label }}</span><ArrowRight :size="15" />
            </button>
          </div>
        </section>
        <section class="notice-overview__panel notice-overview__quick">
          <header><div><h3>常用入口</h3><p>按你的日常工作快速开始</p></div></header>
          <button v-if="canSend" @click="startNewNotice"><span><Plus :size="16" /></span><strong>新建通知</strong><small>创建、预览并安排发送</small><ArrowRight :size="15" /></button>
          <button v-if="canSend || canConfigRead" @click="tab = 'management'"><span><Send :size="16" /></span><strong>草稿与发送管理</strong><small>继续草稿、查看定时和发送结果</small><ArrowRight :size="15" /></button>
          <button v-if="canApprove" @click="openApprovals"><span><ClipboardCheck :size="16" /></span><strong>审批待办</strong><small>{{ approvalCount }} 条通知等待处理</small><ArrowRight :size="15" /></button>
          <button v-if="canTemplateRead || canTemplateWrite || canSend" @click="tab = 'templates'"><span><FileText :size="16" /></span><strong>管理模板</strong><small>维护正文、版本和审批状态</small><ArrowRight :size="15" /></button>
          <button v-if="canManageConfig" @click="tab = 'settings'"><span><Settings :size="16" /></span><strong>通知设置</strong><small>渠道、路由和频率规则</small><ArrowRight :size="15" /></button>
        </section>
      </div>
    </section>

    <nav v-if="tab === 'settings'" class="subtabbar notice-settings-nav" aria-label="通知设置分类">
      <button :class="{ 'is-on': settingsSubTab === 'channels' }" @click="settingsSubTab = 'channels'">渠道配置</button>
      <button :class="{ 'is-on': settingsSubTab === 'routes' }" @click="settingsSubTab = 'routes'">事件路由</button>
      <button :class="{ 'is-on': settingsSubTab === 'governance' }" @click="settingsSubTab = 'governance'">人群与频率</button>
    </nav>

    <!-- 设置：渠道 -->
    <ChannelConfig v-if="tab === 'settings' && settingsSubTab === 'channels' && canManageConfig" ref="channelConfigRef" />

    <TemplateManager v-if="tab === 'templates' && (canTemplateRead || canTemplateWrite || canSend)" ref="templateManagerRef" />

    <!-- 事件订阅 -->
    <section v-if="tab === 'settings' && settingsSubTab === 'routes' && canManageConfig" class="panel">
      <header class="panel__head">
        <span class="panel__title">事件默认订阅</span>
        <span class="notice-note">这里是「用户没设置过」时的默认值；同类通知按分类折叠，但每条仍各自独立配置</span>
        <div class="filterbar__actions">
          <button v-if="canConfigUpdate" class="btn btn--sm" type="button" @click="openEventDefList">
            <Pencil :size="14" aria-hidden="true" /> 管理事件类型
          </button>
          <button
            v-if="canConfigUpdate"
            class="btn btn--primary btn--sm"
            type="button"
            :disabled="!hasDirtyEvents || savingEvents"
            @click="saveEvents"
          >
            保存更改
          </button>
        </div>
      </header>

      <div class="table-wrap">
        <table class="table table--plain-head notice-route-table">
          <colgroup>
            <col style="width: 7%" />
            <col style="width: 9%" />
            <col style="width: 6%" />
            <col style="width: 14%" />
            <col style="width: 10%" />
            <col style="width: 7%" />
            <col style="width: 13%" />
            <col style="width: 6%" />
            <col style="width: 6%" />
            <col style="width: 17%" />
          </colgroup>
          <thead>
            <tr>
              <th>事件</th>
              <th>编码</th>
              <th>等级</th>
              <th>说明</th>
              <th>渠道</th>
              <th>语言</th>
              <th>模板</th>
              <th>状态</th>
              <th>执行方式</th>
              <th class="col-actions">优先级 / 操作</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="group in groupedEvents" :key="group.category">
              <!-- 分类头只折叠显示；每条路由仍是独立行，不合并数据 -->
              <tr class="notice-category notice-category--toggle" @click="toggleEventGroup(group.category)">
                <td colspan="10">
                  <ChevronDown v-if="!group.collapsed" :size="14" aria-hidden="true" />
                  <ChevronRight v-else :size="14" aria-hidden="true" />
                  {{ group.category }}
                  <span class="notice-category__count">{{ group.events.length }}</span>
                  <span class="notice-category__hint">{{ group.collapsed ? '展开' : '收起' }}</span>
                </td>
              </tr>
              <template v-if="!group.collapsed">
                <template v-for="event in group.events" :key="event.code">
                  <!-- 有路由：一条路由一行；事件名与编码分列，状态与执行方式分列 -->
                  <tr
                    v-for="(route, index) in event.routes || []"
                    :key="route.id || index"
                    class="notice-route-row"
                  >
                    <td class="notice-route-event-cell"><span class="notice-event__label">{{ event.label }}</span></td>
                    <td class="mono notice-route-code" :title="eventTooltip(event)">{{ event.code }}</td>
                    <td>
                      <span v-if="event.tier && event.tier !== 'normal'" class="tag notice-tier" :class="`notice-tier--${event.tier}`">
                        {{ NOTICE_TIER_LABELS[event.tier] }}
                      </span>
                      <span v-else class="notice-route-empty-cell">—</span>
                    </td>
                    <td
                      class="notice-route-desc"
                      :title="route.description ? `路由备注：${route.description}` : `事件说明：${event.description || '无'}`"
                    >
                      <span v-if="route.description" class="notice-route-remark">备注：</span>{{ route.description || event.description || '—' }}
                    </td>
                    <td>
                      <span class="notice-route-channels">
                        <span
                          v-for="id in asRouteList(route.channel)"
                          :key="id"
                          class="notice-route-channel"
                          :title="channelLabel(id)"
                        >
                          <component :is="channelIcon(id)" :size="13" aria-hidden="true" />
                        </span>
                      </span>
                    </td>
                    <td><span class="notice-route-language">{{ (asRouteList(route.language) || []).join('、') || '—' }}</span></td>
                    <td>
                      <span v-if="route.templateId && routeTemplates.find(item => item.id === route.templateId)" class="notice-route-template">{{ routeTemplates.find(item => item.id === route.templateId)?.name }}</span>
                      <span v-else class="notice-route-fallback">按内容兜底</span>
                    </td>
                    <td>
                      <span :class="['tag', route.enabled !== false ? 'tag--ok' : 'tag--off']">{{ route.enabled !== false ? '启用' : '停用' }}</span>
                    </td>
                    <td>
                      <span :class="['tag', route.autoExecute !== false ? 'tag--info' : 'tag--off']">{{ route.autoExecute !== false ? '自动' : '手动' }}</span>
                    </td>
                    <td class="col-actions notice-route-ops">
                      <span class="notice-route-priority">优先级 {{ route.priority || 0 }}</span>
                      <button v-if="canConfigUpdate" class="btn btn--ghost btn--sm btn--icon" type="button" title="添加路由" aria-label="添加路由" @click="addRoute(event)">
                        <Plus :size="14" />
                      </button>
                      <button v-if="canConfigUpdate" class="btn btn--ghost btn--sm" type="button" @click="editRoute(event, route, index)"><Pencil :size="13" /> 编辑</button>
                      <button
                        v-if="canConfigUpdate"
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
                  <!-- 无路由：仍是一行，事件信息 + 兜底说明 + 添加入口 -->
                  <tr v-if="!(event.routes || []).length" class="notice-route-empty">
                    <td class="notice-route-event-cell"><span class="notice-event__label">{{ event.label }}</span></td>
                    <td class="mono notice-route-code" :title="eventTooltip(event)">{{ event.code }}</td>
                    <td>
                      <span v-if="event.tier && event.tier !== 'normal'" class="tag notice-tier" :class="`notice-tier--${event.tier}`">
                        {{ NOTICE_TIER_LABELS[event.tier] }}
                      </span>
                      <span v-else class="notice-route-empty-cell">—</span>
                    </td>
                    <td class="notice-route-desc" :title="event.description">{{ event.description || '—' }}</td>
                    <td class="notice-route-empty-cell">—</td>
                    <td class="notice-route-empty-cell">—</td>
                    <td class="notice-route-fallback">按内容兜底</td>
                    <td class="notice-route-empty-cell">—</td>
                    <td class="notice-route-empty-cell">—</td>
                    <td class="col-actions notice-route-ops">
                      <button v-if="canConfigUpdate" class="btn btn--ghost btn--sm" type="button" @click="addRoute(event)">
                        <Plus :size="13" aria-hidden="true" /> 添加路由
                      </button>
                    </td>
                  </tr>
                </template>
              </template>
            </template>
            <tr v-if="events.length === 0">
              <td colspan="10" class="table-empty-cell">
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
    <section v-if="tab === 'settings' && settingsSubTab === 'governance' && canManageConfig" class="panel">
      <header class="panel__head">
        <span class="panel__title">发送治理</span>
        <span class="notice-note">人群包保存筛选条件而非名单快照；全员与强弹发送需先存草稿再审批</span>
      </header>

      <div class="panel__body">
        <div class="notice-subhead">
          人群包
          <button v-if="canConfigUpdate" class="btn btn--primary btn--sm" type="button" @click="openAudienceDialog()">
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
                  <button v-if="canSend" class="btn btn--sm" type="button" @click="applyAudience(audience)">带入发送页</button>
                  <button v-if="canConfigUpdate" class="btn btn--sm" type="button" @click="openAudienceDialog(audience)">编辑</button>
                  <button v-if="canConfigUpdate" class="btn btn--sm" type="button" @click="deleteAudience(audience)">删除</button>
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
                  <span class="mono notice-event__code" :title="eventTooltip(event)">{{ event.code }}</span>
                </td>
                <td>{{ event.category }}</td>
                <td>
                  <input
                    v-model.number="rateRuleDraft[event.code]"
                    class="input"
                    type="number"
                    min="0"
                    max="10000"
                    :disabled="!canConfigUpdate"
                    :placeholder="`默认不限（0）`"
                  />
                </td>
                <td>
                  {{ rateRules.find(rule => rule.eventCode === event.code)?.enabled === false ? '已停用' :
                     (rateRuleDraft[event.code] || 0) > 0 ? '已限制' : '不限' }}
                </td>
                <td>
                  <div class="notice-row__actions">
                  <button v-if="canConfigUpdate" class="btn btn--sm" type="button" @click="saveRateRule(event.code)">保存</button>
                  <button v-if="canConfigUpdate" class="btn btn--sm" type="button" @click="toggleRateRule(event.code)">
                      {{ rateRules.find(rule => rule.eventCode === event.code)?.enabled === false ? '启用' : '停用' }}
                    </button>
                  <button v-if="canConfigUpdate" class="btn btn--sm" type="button" @click="deleteRateRule(event.code)">删除规则</button>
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

    <!-- 手动发送 / 新建通知 -->
    <section v-if="tab === 'create' && canSend" class="panel notice-send">
      <header class="panel__head">
        <div class="send-heading">
          <span class="panel__title">创建发送任务</span>
          <span class="notice-note">按顺序完成内容、接收人和发送设置；右侧预览会持续更新</span>
        </div>
        <div class="filterbar__actions">
          <span class="tag tag--info">场景定规则 · 模板定内容</span>
        </div>
      </header>

      <div v-if="isHighImpactNotice" class="notice-approval-hint">
        <AlertTriangle :size="17" />
        <div>
          <strong>{{ isSuperadmin ? '超管可直接发送高影响通知' : '这条通知需要审批' }}</strong>
          <span v-if="isSuperadmin">当前全局超管可直接发送；已进入审批队列的本人通知也可以由超管审批。</span>
          <span v-else>提交后保持“待审批”；系统不会因暂时没有审批人而自动发送。请管理员确保有人拥有 notice:approve 权限。</span>
        </div>
        <button v-if="canApprove" class="linkbtn" type="button" @click="openApprovals">查看审批队列 <ArrowRight :size="14" /></button>
      </div>

      <nav class="notice-send-stepper" aria-label="新建通知步骤">
        <button v-for="step in [{ id: 1, title: '内容与渠道' }, { id: 2, title: '接收人' }, { id: 3, title: '变量与发送' }]" :key="step.id" type="button" :class="{ 'is-active': sendStep === step.id, 'is-done': sendStep > step.id }" :aria-current="sendStep === step.id ? 'step' : undefined" :disabled="step.id >= sendStep" @click="setSendStep(step.id)">
          <span>{{ sendStep > step.id ? '✓' : step.id }}</span>{{ step.title }}
        </button>
      </nav>

      <div class="send-layout">
        <!-- 左：分三步配置 -->
        <div class="send-config">
          <!-- ① 发送内容 -->
          <section v-if="sendStep === 1" class="send-card">
            <header class="send-card__head">
              <span class="send-card__step">1</span>
              <div>
                <h3>发送内容</h3>
                <p>先写通知内容；场景会匹配发送规则和模板</p>
              </div>
            </header>
            <div class="send-card__body">
              <div class="field send-scene">
                <div class="send-scene__head">
                  <div>
                    <span class="field__label">通知场景</span>
                    <strong>{{ sendEvent?.label || defaultManualEvent?.label || '管理员公告' }}</strong>
                  </div>
                  <button
                    class="linkbtn send-scene__advanced-toggle"
                    type="button"
                    :aria-expanded="advancedEventOpen"
                    @click="advancedEventOpen = !advancedEventOpen"
                  >
                    {{ advancedEventOpen ? '收起高级设置' : '高级设置 · 更改场景' }}
                    <ChevronDown :size="14" :class="{ 'is-rotated': advancedEventOpen }" />
                  </button>
                </div>
                <p class="send-scene__description">场景决定发送规则和模板；接收人在下一步选择。</p>
                <div v-if="advancedEventOpen" class="send-scene__advanced">
                  <label class="field__label" for="notice-send-scene">选择其他通知场景</label>
                  <select id="notice-send-scene" v-model="sendEventCode" class="input">
                    <optgroup v-for="group in manualEventGroups" :key="group.category" :label="group.category">
                      <option v-for="event in group.events" :key="event.code" :value="event.code">
                        {{ event.label }}
                      </option>
                    </optgroup>
                  </select>
                  <span v-if="sendEvent?.description" class="field__hint">{{ sendEvent.description }}</span>
                  <span class="field__hint">场景会影响渠道、模板匹配、频率限制和通知优先级。</span>
                  <div class="send-scene__manage">
                    <span>编辑路径：设置 → 事件路由 → 管理事件类型；修改需要通知配置权限。</span>
                    <button v-if="canManageConfig" class="linkbtn" type="button" @click="tab = 'settings'; settingsSubTab = 'routes'">
                      打开事件路由设置 <ArrowRight :size="13" />
                    </button>
                  </div>
                </div>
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
                <div class="send-template-heading">
                  <span class="field__label">发送模板</span>
                  <div class="send-template-heading__actions">
                    <button
                      class="linkbtn send-template-mode-link"
                      type="button"
                      @click="selectTemplateMode(sendTemplateMode === 'auto' ? 'specific' : 'auto')"
                    >
                      {{ sendTemplateMode === 'auto' ? '改为指定模板' : '按场景自动匹配' }}
                    </button>
                    <button v-if="canTemplateWrite" class="btn btn--sm send-template-create" type="button" @click="openInlineTemplateEditor">
                      <Plus :size="14" /> 新建模板
                    </button>
                  </div>
                </div>
                <p v-if="sendTemplateMode === 'auto'" class="send-hint">
                  {{
                    sendChannels.length
                      ? '按当前场景和所选渠道自动选择已发布模板；没有匹配时使用通知默认内容。'
                      : '按当前场景、渠道和接收人的语言选择已发布模板；没有匹配时使用通知默认内容。'
                  }}
                </p>
                <div v-else class="send-template-picker">
                  <div class="send-template-search">
                    <Search :size="15" aria-hidden="true" />
                    <input v-model="sendTemplateKeyword" class="input" type="search" aria-label="搜索可用于手动发送的模板" placeholder="搜索模板名称、语言或编号" :disabled="sendTemplates.length === 0" />
                    <span class="send-template-search__count">{{ visibleSendTemplates.length }} / {{ sendTemplates.length }}</span>
                    <button v-if="sendTemplateKeyword" class="send-template-search__clear" type="button" aria-label="清空模板搜索" @click="sendTemplateKeyword = ''">
                      <X :size="14" />
                    </button>
                  </div>
                  <div class="send-tpl-list">
                    <button
                      v-for="tpl in visibleSendTemplates"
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
                          <span v-if="tpl.status === 'draft'" class="tag tag--off">草稿 · 仅手动</span>
                          <span v-if="isRecommendedTemplate(tpl)" class="tag tag--info">推荐</span>
                        </span>
                        <span class="send-tpl__meta mono">#{{ tpl.id }} · {{ tpl.language || 'zh-CN' }}</span>
                        <span v-if="tpl.subject" class="send-tpl__subject">{{ tpl.subject }}</span>
                      </span>
                    </button>
                    <p v-if="sendTemplates.length > 0 && visibleSendTemplates.length === 0" class="send-picker__empty">
                      没找到匹配的模板，试试其他名称或语言。
                    </p>
                    <p v-else-if="sendTemplates.length === 0" class="send-picker__empty">
                      暂无可用于手动发送的模板。可先使用场景自动匹配，或新建草稿模板。
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- ② 接收人 -->
          <section v-if="sendStep === 2" class="send-card">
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
          <section v-if="sendStep === 3" class="send-card">
            <header class="send-card__head">
              <span class="send-card__step">3</span>
              <div>
                <h3>变量与送达策略</h3>
                <p>系统自动填每位接收人的资料；这里只处理业务参数和送达策略</p>
              </div>
            </header>
            <div class="send-card__body">
              <div class="field">
                <div class="send-field-head">
                  <span class="field__label">本次发送的业务参数</span>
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
                <p v-if="sendVarFields.length" class="field__hint">下面填写的值会用于本次发送的所有接收人；每个人各不相同的业务数据应由业务事件自动提供。</p>
                <div v-if="payloadMode === 'form'" class="send-vars">
                  <div v-for="field in sendVarFields" :key="field.key" class="field send-var">
                    <span class="field__label send-var__label">
                      <span>{{ field.label || field.key }}</span>
                      <span v-if="field.required" class="send-var__required">必填</span>
                      <span v-else class="send-var__optional">选填</span>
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
                      :required="field.required"
                      :placeholder="field.example ? `例如：${field.example}` : `填写 ${field.label || field.key}`"
                    />
                    <span v-if="field.description" class="field__hint">{{ field.description }}</span>
                  </div>
                  <p v-if="sendVariables.length === 0" class="field__hint send-variable-empty">
                    {{ previewTemplate ? '当前模板没有需要手动填写的业务参数；用户资料由系统自动注入。' : '当前没有匹配模板；如果需要发送业务参数，可切到 JSON 高级模式填写。' }}
                  </p>
                </div>
                <div v-else class="field">
                  <textarea
                    v-model="sendPayloadText"
                    class="input mono"
                    rows="4"
                    placeholder='例如：{ "reason": "系统维护" }'
                  ></textarea>
                  <span class="field__hint">只填事件/业务参数；用户资料变量由系统按接收人注入，JSON 中同名字段会被忽略。</span>
                </div>
              </div>

              <div class="send-optional-grid">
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
                <dt>场景</dt>
                <dd>
                  <span>{{ sendEvent?.label || '未选择' }}</span>
                  <small v-if="sendEvent" class="send-summary__code">{{ sendEvent.code }}</small>
                </dd>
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
          <span v-else class="field__hint">{{ sendStep < 3 ? `第 ${sendStep} 步 / 共 3 步` : '发送前会再确认一次' }}</span>
        </div>
        <div class="send-footer__right">
          <span class="send-footer__count">预计触达 <strong>{{ estimatedReach }}</strong> 人</span>
          <button v-if="sendStep > 1" class="btn" type="button" @click="previousSendStep">上一步</button>
          <button v-if="sendStep < 3" class="btn btn--primary" type="button" @click="nextSendStep">下一步 <ArrowRight :size="15" /></button>
          <template v-else>
            <button v-if="!requiresApproval" class="btn" type="button" :disabled="sendBlocked || savingDraft" @click="submitDraft">{{ draftBatchId ? '保存草稿' : '存为草稿' }}</button>
            <button class="btn" type="button" :disabled="sendBlocked" @click="scheduleOpen = !scheduleOpen"><CalendarClock :size="15" /> 定时发送</button>
            <button class="btn btn--primary" type="button" :disabled="sendBlocked || scheduling || savingDraft" @click="submitSend">
              <Send :size="15" /> {{ requiresApproval ? '提交审批' : sending ? '发送中…' : '确认发送' }}
            </button>
          </template>
        </div>
      </footer>
    </section>

    <!-- 发送管理：任务表与投递明细分层；点击批次进入二级详情 -->
    <section v-if="tab === 'management'" class="mg-workspace">
      <header class="mg-switcher">
        <div class="mg-switcher__tabs" role="tablist" aria-label="发送管理视图">
          <button type="button" role="tab" :aria-selected="managementView === 'tasks'"
            :class="{ 'is-on': managementView === 'tasks' }" @click="managementView = 'tasks'">
            <ClipboardCheck :size="15" /> 发送任务 <b>{{ batchTotal }}</b>
          </button>
          <button v-if="canConfigRead" type="button" role="tab" :aria-selected="managementView === 'logs'"
            :class="{ 'is-on': managementView === 'logs' }" @click="switchManagementView('logs')">
            <FileText :size="15" /> 投递明细 <b>{{ logTotal }}</b>
          </button>
        </div>
        <span class="mg-switcher__hint">{{ managementView === 'tasks'
          ? '点击批次查看完整详情，再决定重发、撤回或回执'
          : '按来源、渠道、事件筛选逐条投递结果' }}</span>
      </header>

      <!-- 一级视图：发送任务 -->
      <div v-if="managementView === 'tasks'" class="mg-stack">
        <section v-if="canSend" class="mg-panel">
          <header class="mg-panel__head">
            <div class="mg-panel__title">
              <span class="mg-panel__eyebrow">发送任务</span>
              <h3>批次总览</h3>
              <p>共 {{ batchTotal }} 个批次；点击任意一行展开详情</p>
            </div>
            <div class="filterbar__actions">
              <select v-model="batchStatus" class="select notice-filter" aria-label="按批次状态筛选" @change="resetBatchPage">
                <option value="">全部状态</option>
                <option v-for="(meta, key) in BATCH_STATUS_META" :key="key" :value="key">{{ meta.label }}</option>
              </select>
            </div>
          </header>
          <div class="table-wrap">
            <table class="table table--plain-head mg-table">
              <colgroup>
                <col style="width: 15%" />
                <col style="width: 12%" />
                <col style="width: 22%" />
                <col style="width: 15%" />
                <col style="width: 18%" />
                <col style="width: 18%" />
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
                  <th>事件 / 渠道</th>
                  <th>
                    <button class="th-sort" type="button" @click="toggleBatchSort('scheduledAt')">
                      计划时间{{ batchSortBy === 'scheduledAt' ? (batchSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}
                    </button>
                  </th>
                  <th>投递概况</th>
                  <th class="col-actions">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="batch in batches" :key="batch.id" class="mg-task-row" tabindex="0"
                  @click="openBatchDetail(batch)" @keydown.enter="openBatchDetail(batch)">
                  <td>
                    <span class="mg-task-id">#{{ batch.id }}</span>
                    <span class="mg-task-sub">{{ batchSourceLabel(batch.source) }} · {{ batch.createdAt ? formatTime(batch.createdAt) : '—' }}</span>
                  </td>
                  <td>
                    <span :class="['tag', batchStatusMeta(batch.status).tag]">
                      {{ batchStatusMeta(batch.status).label }}
                    </span>
                  </td>
                  <td>
                    <strong class="mg-task-event">{{ eventLabel(batch.eventCode) }}</strong>
                    <span class="mg-task-sub">{{ channelLabels(batch.config.channels || []) || '按事件路由' }}</span>
                  </td>
                  <td class="mono">{{ batch.scheduledAt ? formatTime(batch.scheduledAt) : '即时发送' }}</td>
                  <td>
                    <div class="mg-progress">
                      <span class="mg-progress__bar"><i :style="{ width: batchSuccessRate(batch) + '%' }"></i></span>
                      <span class="mg-progress__text">{{ batch.summary.sent }} 成功 · {{ batch.summary.failed }} 失败 · {{ batch.summary.skipped }} 跳过</span>
                    </div>
                  </td>
                  <td class="col-actions" @click.stop>
                    <button class="mg-row-action" type="button" @click="openBatchDetail(batch)">详情 <ChevronRight :size="14" /></button>
                  </td>
                </tr>
                <tr v-if="!batchesLoading && batches.length === 0">
                  <td :colspan="MG_TASK_COLUMNS" class="table-empty-cell">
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
              <button class="btn btn--sm" type="button" :disabled="batchPage <= 1 || batchesLoading" @click="gotoBatchPage(batchPage - 1)">上一页</button>
              <button class="btn btn--sm" type="button" :disabled="batchPage >= batchPages || batchesLoading" @click="gotoBatchPage(batchPage + 1)">下一页</button>
            </div>
          </footer>
        </section>
      </div>

      <!-- 二级视图：投递明细（独立成页，不再与任务表混排） -->
      <div v-else-if="canConfigRead" id="notice-log-view" class="mg-stack">
        <section class="mg-panel">
          <header class="mg-panel__head mg-panel__head--wrap">
            <div class="mg-panel__title">
              <span class="mg-panel__eyebrow">投递明细</span>
              <h3>逐条投递记录</h3>
              <p>当前范围：{{ logFilterSummary }}；导出仅包含当前页 {{ logs.length }} 条</p>
            </div>
            <div class="filterbar__actions">
              <button v-if="logBatchId" class="btn btn--sm mg-batch-chip" type="button" title="清除批次筛选" @click="logBatchId = null; resetLogPage()">
                批次 #{{ logBatchId }} <X :size="13" />
              </button>
              <button v-if="hasLogFilters" class="btn btn--sm" type="button" @click="resetLogFilters">重置筛选</button>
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
              <button class="btn btn--sm" type="button" title="仅导出当前页，导出范围与上方筛选一致" @click="exportLogsCsv">
                <Download :size="15" /> 导出当前页
              </button>
            </div>
          </header>

          <div class="notice-stats mg-stats">
            <div class="notice-stat"><span>总投递</span><strong>{{ stats?.total ?? '—' }}</strong></div>
            <div class="notice-stat"><span>成功</span><strong>{{ stats?.sent ?? '—' }}</strong></div>
            <div class="notice-stat"><span>失败</span><strong>{{ stats?.failed ?? '—' }}</strong></div>
            <div class="notice-stat"><span>已读率</span><strong>{{ readRateText }}</strong></div>
            <div class="notice-stat"><span>邮件打开率</span><strong>{{ openRateText }}</strong></div>
            <div class="notice-stat"><span>邮件点击率</span><strong>{{ clickRateText }}</strong></div>
            <div class="notice-stats__range" role="group" aria-label="统计时间范围">
              <button type="button" :class="{ 'is-on': statsDays === 7 }" @click="setStatsDays(7)">近 7 天</button>
              <button type="button" :class="{ 'is-on': statsDays === 30 }" @click="setStatsDays(30)">近 30 天</button>
            </div>
          </div>

          <div class="table-wrap">
            <table class="table table--plain-head mg-table">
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
                  <th><button class="th-sort" type="button" @click="toggleLogSort('createdAt')">时间{{ logSortBy === 'createdAt' ? (logSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}</button></th>
                  <th><button class="th-sort" type="button" @click="toggleLogSort('eventCode')">事件{{ logSortBy === 'eventCode' ? (logSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}</button></th>
                  <th><button class="th-sort" type="button" @click="toggleLogSort('channel')">渠道{{ logSortBy === 'channel' ? (logSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}</button></th>
                  <th>接收人</th>
                  <th>批次</th>
                  <th><button class="th-sort" type="button" @click="toggleLogSort('status')">状态{{ logSortBy === 'status' ? (logSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}</button></th>
                  <th>错误</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="log in logs" :key="log.id">
                  <td class="mono">{{ formatTime(log.createdAt) }}</td>
                  <td>{{ log.eventLabel }}</td>
                  <td>{{ log.channelLabel }}</td>
                  <td :title="log.target || ''">{{ log.target || '—' }}</td>
                  <td>
                    <button v-if="log.batchId && canSend" class="linkbtn linkbtn--cell" type="button"
                      :title="`查看批次 ${log.batchId}`" @click="openBatchById(log.batchId!)">#{{ log.batchId }}</button>
                    <span v-else>{{ log.batchId ? `#${log.batchId}` : '—' }}</span>
                  </td>
                  <td><span :class="['tag', log.status === 'sent' ? 'tag--ok' : 'tag--off']">{{ log.status === 'sent' ? '成功' : '失败' }}</span></td>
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
              <button class="btn btn--sm" type="button" :disabled="logPage <= 1 || logsLoading" @click="gotoLogPage(logPage - 1)">上一页</button>
              <button class="btn btn--sm" type="button" :disabled="logPage >= logPages || logsLoading" @click="gotoLogPage(logPage + 1)">下一页</button>
            </div>
          </footer>
        </section>
      </div>

      <!-- 批次二级详情：居中弹窗，与全局弹窗规范对齐 -->
      <div v-if="selectedBatch" class="modal-mask" v-mask-close="closeBatchDetail">
        <div class="modal modal--lg mg-batch-modal" role="dialog" aria-modal="true" :aria-label="`批次 ${selectedBatch.id} 详情`">
          <header class="modal__head">
            <div>
              <span class="modal__title">#{{ selectedBatch.id }} · {{ eventLabel(selectedBatch.eventCode) }}</span>
              <p class="mg-batch-modal__sub">{{ batchSourceLabel(selectedBatch.source) }} · 创建于 {{ selectedBatch.createdAt ? formatTime(selectedBatch.createdAt) : '—' }}</p>
            </div>
            <button class="btn btn--ghost btn--icon" type="button" aria-label="关闭详情" @click="closeBatchDetail"><X :size="18" /></button>
          </header>
          <div class="modal__body mg-batch-modal__body">
            <div class="mg-batch-modal__status">
              <span :class="['tag', batchStatusMeta(selectedBatch.status).tag]">{{ batchStatusMeta(selectedBatch.status).label }}</span>
              <span v-if="selectedBatch.config.forcePopup" class="tag tag--info">强制弹窗</span>
              <span v-if="selectedBatch.status === 'pending_approval'" class="notice-pending-label">等待审批后投递</span>
            </div>
            <div class="mg-batch-modal__facts">
              <div><span>计划时间</span><strong>{{ selectedBatch.scheduledAt ? formatTime(selectedBatch.scheduledAt) : '即时发送' }}</strong></div>
              <div><span>发送渠道</span><strong>{{ channelLabels(selectedBatch.config.channels || []) || '按事件路由' }}</strong></div>
              <div><span>接收范围</span><strong>{{ selectedBatch.config.allUsers ? '全体正常用户' : `${selectedBatch.config.userIds?.length || 0} 位指定用户` }}</strong></div>
              <div><span>内容模板</span><strong>{{ selectedBatch.config.templateId ? `模板 #${selectedBatch.config.templateId}` : '兜底正文' }}</strong></div>
              <div><span>操作人</span><strong>{{ selectedBatch.createdBy ? `#${selectedBatch.createdBy}` : '—' }}</strong></div>
              <div><span>最近更新</span><strong>{{ selectedBatch.finishedAt ? formatTime(selectedBatch.finishedAt) : '—' }}</strong></div>
            </div>
            <div class="mg-batch-modal__summary">
              <div><span>合计</span><strong>{{ selectedBatch.summary.total }}</strong></div>
              <div><span>成功</span><strong class="is-ok">{{ selectedBatch.summary.sent }}</strong></div>
              <div><span>失败</span><strong class="is-fail">{{ selectedBatch.summary.failed }}</strong></div>
              <div><span>跳过</span><strong>{{ selectedBatch.summary.skipped }}</strong></div>
            </div>
            <section class="mg-batch-modal__section">
              <header>发送变量</header>
              <div v-if="selectedBatch.config.payload && Object.keys(selectedBatch.config.payload).length" class="mg-batch-modal__payload">
                <div v-for="(value, key) in selectedBatch.config.payload" :key="key">
                  <span>{{ key }}</span><code>{{ formatPayloadValue(value) }}</code>
                </div>
              </div>
              <p v-else class="mg-batch-modal__empty">该批次没有额外变量，正文来自所选模板与事件路由。</p>
            </section>
          </div>
          <footer class="modal__foot mg-batch-modal__foot">
            <button class="btn" type="button" @click="openBatchLogs(selectedBatch.id)">查看投递明细</button>
            <button class="btn" type="button" @click="openReceipt(selectedBatch.id); closeBatchDetail()">送达回执</button>
            <span class="mg-batch-modal__spacer"></span>
            <button v-if="selectedBatch.status === 'draft'" class="btn btn--primary" type="button" @click="continueDraft(selectedBatch); closeBatchDetail()">继续编辑</button>
            <button v-if="selectedBatch.status === 'draft'" class="btn" type="button" @click="doSendDraftBatch(selectedBatch); closeBatchDetail()">立即发送</button>
            <button v-if="selectedBatch.status === 'pending_approval' && canApprove" class="btn btn--primary" type="button" @click="openApprovals(); closeBatchDetail()">去审批</button>
            <button v-if="selectedBatch.status === 'failed' || selectedBatch.summary.failed > 0" class="btn" type="button" @click="doRetryBatch(selectedBatch); closeBatchDetail()">重发失败项</button>
            <button v-if="!['cancelled', 'recalled'].includes(selectedBatch.status)" class="btn btn--danger" type="button" @click="doRecallBatch(selectedBatch); closeBatchDetail()">撤回批次</button>
          </footer>
        </div>
      </div>
    </section>

    <!-- 路由配置：集中选择事件、渠道、语言与模板；加入后由页面级保存一次提交 -->
    <div v-if="routeDialogOpen" class="modal-mask" v-mask-close="() => (routeDialogOpen = false)">
      <div class="modal modal--lg notice-route-dialog" role="dialog" aria-modal="true" aria-label="路由配置">
        <header class="modal__head">
          <div><span class="modal__title">{{ routeEditing ? '编辑发送路由' : '新增发送路由' }}</span><p class="notice-route-dialog__sub">路由决定「这个事件发给谁、发哪封内容」；事件本身的定义在「管理事件类型」里维护</p></div>
          <button class="btn btn--ghost btn--icon" type="button" aria-label="关闭" @click="routeDialogOpen = false"><X :size="17" /></button>
        </header>
        <div class="modal__body notice-route-dialog__body">
          <div class="notice-route-form-grid">
            <label class="field notice-route-field--full">
              <span class="field__label">通知场景 <b>*</b></span>
              <input class="input" :value="routeDialogEvent ? `${routeDialogEvent.category} · ${routeDialogEvent.label}（${routeForm.eventCode}）` : '未选择事件'" readonly />
              <span v-if="routeDialogEvent" class="field__hint">{{ routeDialogEvent.description || '无事件说明' }} · {{ routeDialogEvent.trigger === 'auto' ? '业务自动触发' : '管理员手动发送' }} · {{ NOTICE_TIER_LABELS[routeDialogEvent.tier] }}</span>
            </label>
            <div class="field notice-route-field--full">
              <span class="field__label">发送渠道 <b>*</b><small class="notice-route-field__tip">可多选 · 本条规则实际投递的渠道</small></span>
              <div class="notice-route-checks">
                <label
                  v-for="channel in routeDialogChannels"
                  :key="channel.id"
                  class="notice-route-check"
                  :class="{ 'is-on': routeForm.channels.includes(channel.id) }"
                >
                  <input
                    v-model="routeForm.channels"
                    type="checkbox"
                    :value="channel.id"
                    :disabled="routeDialogEvent?.userConfigurable === false && channel.id !== 'email'"
                  />
                  <component :is="channelIcon(channel.id)" :size="13" aria-hidden="true" />
                  <span>{{ channel.label }}</span>
                </label>
              </div>
              <span v-if="routeDialogEvent?.userConfigurable === false" class="field__hint">该事件由系统固定渠道投递。</span>
            </div>
            <div class="field notice-route-field--full">
              <span class="field__label">内容语言 <b>*</b><small class="notice-route-field__tip">可多选</small></span>
              <div class="notice-route-checks">
                <label
                  v-for="language in routeLanguageChoices"
                  :key="language"
                  class="notice-route-check"
                  :class="{ 'is-on': routeForm.languages.includes(language) }"
                >
                  <input v-model="routeForm.languages" type="checkbox" :value="language" />
                  <span>{{ language }}</span>
                </label>
              </div>
            </div>
            <label class="field notice-route-field--full">
              <span class="field__label">路由备注<small class="notice-route-field__tip">只描述这一条规则；事件的「事件说明」在「管理事件类型」里维护</small></span>
              <input v-model="routeForm.description" class="input" type="text" maxlength="500" placeholder="例如：仅给内部员工发站内（可留空）" />
            </label>
            <label class="field">
              <span class="field__label">路由优先级</span>
              <input v-model.number="routeForm.priority" class="input" type="number" min="0" max="999" />
              <span class="field__hint">数值越大，匹配优先级越高。</span>
            </label>
          </div>

          <section class="notice-route-dialog__section">
            <div class="notice-route-dialog__section-head"><div><strong>通知内容</strong><small>搜索并选择这条路由要使用的已发布模板；留空则按内容兜底</small></div><span class="tag tag--info">{{ channelLabels(routeForm.channels) }}</span></div>
            <div class="notice-template-picker">
              <div class="notice-template-picker__input">
                <Search :size="14" aria-hidden="true" />
                <input
                  v-model="templateQuery"
                  class="input"
                  type="text"
                  placeholder="输入模板名称 / 编号 / 语言搜索，或从下方选择"
                  @focus="templatePickerOpen = true"
                  @input="onTemplateQuery"
                  @blur="onTemplateBlur"
                />
              </div>
              <div v-if="templatePickerOpen" class="notice-template-picker__list">
                <button type="button" class="notice-template-picker__option" @mousedown.prevent="pickTemplate(null)">
                  <strong>按内容兜底（不选模板）</strong>
                  <span class="notice-template-picker__empty">不选模板时由系统兜底正文投递</span>
                </button>
                <button
                  v-for="template in routeDialogTemplateMatches"
                  :key="template.id"
                  type="button"
                  class="notice-template-picker__option"
                  :class="{ 'is-active': Number(routeForm.templateId) === template.id }"
                  @mousedown.prevent="pickTemplate(template)"
                >
                  <strong>{{ template.name }}</strong>
                  <span class="tag tag--off">#{{ template.id }}</span>
                  <span class="tag tag--info">{{ template.language }}</span>
                  <small>{{ template.format === 'markdown' ? 'Markdown' : '纯文本' }}</small>
                </button>
                <p v-if="!routeDialogTemplateMatches.length" class="notice-template-picker__empty">没有匹配的已发布模板</p>
              </div>
            </div>
            <div v-if="routeDialogTemplate" class="notice-route-content-preview">
              <div class="notice-route-content-preview__head"><strong>{{ routeDialogTemplate.subject || routeDialogTemplate.name }}</strong><span class="tag tag--off">{{ routeDialogTemplate.language }}</span></div>
              <div class="notice-route-content-preview__body" v-html="routeDialogTemplateHtml"></div>
              <div v-if="routeDialogTemplate.variables.length" class="notice-route-content-preview__vars">
                <span>模板变量</span><code v-for="variable in routeDialogTemplate.variables" :key="variable.key">{{ variable.label || variable.key }} · {{ variable.key }}</code>
              </div>
            </div>
            <p v-else class="notice-route-fallback-note">{{ routeTemplates.length ? '未选中模板时，本路由使用系统兜底内容。' : '暂无已发布模板；本路由将使用系统兜底内容。' }}</p>
          </section>

          <section v-if="routeDialogEvent?.variables?.length" class="notice-route-dialog__section notice-route-payload">
            <div class="notice-route-dialog__section-head"><div><strong>事件数据契约</strong><small>{{ routeDialogEvent.trigger === 'auto' ? '由业务钩子按实际事件注入，不在路由里填写固定值' : '手动发送时填写一次，本次接收人共用这些参数' }}</small></div></div>
            <div class="notice-route-payload__list">
              <span v-for="variable in routeDialogEvent.variables" :key="variable.key"><strong>{{ variable.label || variable.key }}</strong><code>{{ variable.key }}</code><em v-if="variable.required">必填</em><small v-if="variable.example">例如 {{ variable.example }}</small></span>
            </div>
          </section>

          <div class="notice-route-options">
            <label><input v-model="routeForm.enabled" type="checkbox" /> 启用此路由</label>
            <label><input v-model="routeForm.autoExecute" type="checkbox" /> 事件触发时自动发送</label>
          </div>
        </div>
        <footer class="modal__foot notice-route-dialog__foot">
          <span>添加后请点路由页右上角「保存更改」使配置生效。</span>
          <div><button class="btn" type="button" @click="routeDialogOpen = false">取消</button><button class="btn btn--primary" type="button" @click="saveRouteDialog">{{ routeEditing ? '保存路由' : '加入路由' }}</button></div>
        </footer>
      </div>
    </div>

    <!-- 事件类型管理：折叠只影响展示，每条事件仍可独立增删改 -->
    <div v-if="eventDefListDialog" class="modal-mask" v-mask-close="() => (eventDefListDialog = false)">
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
                    <span class="mono notice-event__code" :title="eventDefTooltip(def)">{{ def.code }}</span>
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
    <div v-if="eventDefDialog" class="modal-mask" v-mask-close="() => (eventDefDialog = false)">
      <div class="modal modal--lg" role="dialog" aria-modal="true" aria-label="编辑事件类型">
        <header class="modal__head">
          <span class="modal__title">{{ editingEventDefCode ? '编辑事件类型' : '新建事件类型' }}</span>
          <span class="notice-note">事件类型只定义「这是什么事件」；发给谁、发哪封内容在下方表格的路由里配置。事件码创建后不可改，变量会同步到模板编辑台</span>
        </header>
        <div class="modal__body">
          <div class="notice-event-def-form">
            <div class="field">
              <label class="field__label">事件码<span class="field__required">*</span></label>
              <input v-model="eventDefForm.code" class="input" type="text" :disabled="!!editingEventDefCode" placeholder="例如 user.banned" />
              <small class="notice-note">{{ editingEventDefCode ? '事件码创建后锁定，避免业务钩子、路由和历史记录失效；需要新编码请新建事件类型。' : '建议使用稳定英文命名，如 order.paid；创建后不可修改。' }}</small>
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
              <label class="field__label">事件说明<small class="notice-route-field__tip">描述这是什么事件；路由弹窗里的「路由备注」不会写到这里</small></label>
              <input v-model="eventDefForm.description" class="input" type="text" />
            </div>
          </div>

          <div class="notice-subhead">默认渠道</div>
          <p class="notice-note">仅当该事件没有任何路由时使用；下方表格里已配置的路由优先于这里的默认值。</p>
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
    <div v-if="audienceDialog" class="modal-mask" v-mask-close="() => (audienceDialog = false)">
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

    <NoticeTemplateEditor
      v-if="inlineTemplateEditorOpen"
      :template="null"
      :channels="channels"
      :events="events"
      :event-catalog="events"
      :variable-catalog="variableCatalog"
      @close="inlineTemplateEditorOpen = false"
      @saved="onInlineTemplateSaved"
      @refreshed="loadTemplates"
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

.notice-form__fieldset {
  display: contents;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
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
  background: color-mix(in srgb, var(--mauth-accent) 6%, var(--mauth-surface));
  font-size: 13px;
  font-weight: 650;
  color: var(--mauth-text-mid);
  letter-spacing: 0.02em;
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

/* 事件路由表：子行相对分类父行轻量缩进，不画引导线 */
.notice-route-row > .notice-route-event-cell,
.notice-route-empty > .notice-route-event-cell {
  padding-left: 24px !important;
}
/* 父行头收紧靠左：分类标题不再挤占子行缩进空间 */
.notice-category td {
  padding-left: 6px !important;
}

.notice-route-event-cell,
.notice-route-desc,
.notice-route-code {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: middle;
}
.notice-route-event-cell .notice-event__label { display: inline; font-weight: 400; font-size: 12.5px; color: var(--mauth-text-mid); }
.notice-route-desc { color: var(--mauth-text-soft); font-size: 13px; }
.notice-route-remark { color: var(--mauth-text-faint); font-size: 11.5px; }
.notice-route-code {
  color: var(--mauth-text-mid);
  font-size: 13px;
  cursor: help;
}
.notice-route-ops {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 5px;
}
.notice-route-ops .btn { flex: 0 0 auto; }
/* 优先级定宽：不同行的优先级位数不同，不定宽会把后面的按钮推得参差不齐 */
.notice-route-priority {
  flex: 0 0 64px;
  color: var(--mauth-text-faint);
  font-size: 12px;
  white-space: nowrap;
}
.notice-route-template { font-weight: 550; font-size: 13px; }
.notice-route-fallback { color: var(--mauth-text-soft); font-size: 12.5px; }
.notice-route-language { color: var(--mauth-text-mid); font-size: 12.5px; }
/* 渠道列只显示图标，避免渠道名把路由表撑宽 */
.notice-route-channels { display: inline-flex; align-items: center; gap: 3px; }
.notice-route-channel {
  display: inline-flex; align-items: center; justify-content: center;
  width: 21px; height: 21px; border-radius: 6px;
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface); color: var(--mauth-text-mid);
  cursor: help;
}
.notice-route-ops .btn--sm { padding-inline: 7px; }
.notice-route-empty-cell { color: var(--mauth-text-faint); }

.notice-route-dialog { max-height: 90vh; }
.notice-route-dialog__sub { margin: 4px 0 0; color: var(--mauth-text-soft); font-size: 11.5px; }
.notice-route-dialog__body { display: grid; gap: 15px; overflow-y: auto; }
.notice-route-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; }
.notice-route-form-grid .field { margin: 0; }
.notice-route-form-grid .field__label b { color: var(--mauth-danger); }
.notice-route-field--full { grid-column: 1 / -1; }
.notice-route-field__tip { margin-left: 6px; color: var(--mauth-text-soft); font-size: 10.5px; font-weight: 400; }
.notice-route-checks { display: flex; flex-wrap: wrap; gap: 6px; }
.notice-route-check {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 5px 9px; border: 1px solid var(--mauth-border); border-radius: 999px;
  background: var(--mauth-surface); color: var(--mauth-text-mid);
  font-size: 11.5px; cursor: pointer; user-select: none;
}
.notice-route-check input { width: 12px; height: 12px; margin: 0; accent-color: var(--mauth-primary); }
.notice-route-check.is-on { border-color: var(--mauth-primary); background: var(--mauth-primary-soft); color: var(--mauth-text); }
.notice-route-check:has(input:disabled) { opacity: 0.6; cursor: not-allowed; }
.notice-template-picker { position: relative; display: grid; gap: 6px; }
.notice-template-picker__input { position: relative; display: flex; align-items: center; }
.notice-template-picker__input > svg { position: absolute; left: 10px; color: var(--mauth-text-faint); pointer-events: none; }
.notice-template-picker__input .input { padding-left: 30px; }
.notice-template-picker__list {
  position: absolute; z-index: 12; top: calc(100% - 4px); left: 0; right: 0;
  display: grid; gap: 2px; max-height: 220px; overflow: auto; padding: 5px;
  border: 1px solid var(--mauth-border); border-radius: 8px;
  background: var(--mauth-surface); box-shadow: 0 10px 24px var(--mauth-shadow, rgba(15, 23, 42, 0.12));
}
.notice-template-picker__option {
  display: flex; align-items: center; gap: 7px; width: 100%;
  padding: 7px 8px; border: 0; border-radius: 6px;
  background: transparent; color: var(--mauth-text-mid);
  font-size: 11.5px; text-align: left; cursor: pointer;
}
.notice-template-picker__option:hover,
.notice-template-picker__option.is-active { background: var(--mauth-primary-soft); color: var(--mauth-text); }
.notice-template-picker__option strong { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 550; }
.notice-template-picker__option small { color: var(--mauth-text-soft); }
.notice-template-picker__empty { padding: 6px 8px; color: var(--mauth-text-soft); font-size: 11px; }
.notice-route-dialog__section { display: grid; gap: 9px; padding: 12px; border: 1px solid var(--mauth-border); border-radius: 10px; background: var(--mauth-surface-2, rgba(15, 23, 42, 0.025)); }
.notice-route-dialog__section-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.notice-route-dialog__section-head > div { display: grid; gap: 3px; }
.notice-route-dialog__section-head strong { color: var(--mauth-text); font-size: 12.5px; }
.notice-route-dialog__section-head small { color: var(--mauth-text-soft); font-size: 10.5px; }
.notice-route-content-preview { display: grid; gap: 7px; padding: 10px; border: 1px solid var(--mauth-border); border-radius: 8px; background: var(--mauth-surface); }
.notice-route-content-preview__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; }
.notice-route-content-preview__body { max-height: 150px; overflow: auto; color: var(--mauth-text-mid); font-size: 11.5px; line-height: 1.6; overflow-wrap: anywhere; }
.notice-route-content-preview__body :deep(.nmd-h) { margin: 5px 0; color: var(--mauth-text); font-size: 12px; }
.notice-route-content-preview__body :deep(.nmd-p) { margin: 4px 0; }
.notice-route-content-preview__body :deep(.nmd-list) { margin: 4px 0; padding-left: 18px; }
.notice-route-content-preview__body :deep(.nmd-quote) { margin: 5px 0; padding: 3px 8px; border-left: 2px solid var(--mauth-primary); background: var(--mauth-primary-soft); }
.notice-route-content-preview__body :deep(.nmd-pre) { margin: 5px 0; padding: 6px 8px; border-radius: 6px; background: var(--mauth-surface-2); overflow: auto; }
.notice-route-content-preview__body :deep(.nmd-code) { font: 10.5px/1.5 var(--mauth-font-mono, ui-monospace, monospace); }
.notice-route-content-preview__body :deep(.nmd-link) { color: var(--mauth-primary); text-decoration: underline; }
.notice-route-content-preview__vars, .notice-route-payload__list { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.notice-route-content-preview__vars > span { color: var(--mauth-text-soft); font-size: 10.5px; }
.notice-route-content-preview__vars code, .notice-route-payload__list code { padding: 3px 6px; border-radius: 5px; background: var(--mauth-primary-soft); color: var(--mauth-primary); font-size: 10px; }
.notice-route-fallback-note { margin: 0; padding: 9px; border-radius: 7px; background: var(--mauth-surface); color: var(--mauth-text-soft); font-size: 11px; }
.notice-route-payload__list > span { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 5px; padding: 5px 7px; border: 1px solid var(--mauth-border); border-radius: 6px; background: var(--mauth-surface); }
.notice-route-payload__list strong { font-size: 10.5px; }
.notice-route-payload__list em { color: var(--mauth-danger); font-size: 9px; font-style: normal; }
.notice-route-payload__list small { width: 100%; color: var(--mauth-text-faint); font-size: 9.5px; }
.notice-route-options { display: flex; flex-wrap: wrap; gap: 16px; }
.notice-route-options label { display: inline-flex; align-items: center; gap: 7px; color: var(--mauth-text-mid); font-size: 12px; }
.notice-route-dialog__foot { align-items: center; justify-content: space-between; gap: 12px; }
.notice-route-dialog__foot > span { color: var(--mauth-text-soft); font-size: 10.5px; }
.notice-route-dialog__foot > div { display: flex; gap: 8px; }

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
  cursor: help;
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
  gap: 5px;
  max-height: 184px;
  overflow: auto;
  padding-right: 2px;
}

.send-tpl {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 48px;
  padding: 6px 9px;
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
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-rows: auto auto;
  align-items: center;
  gap: 2px 8px;
  flex: 1;
  min-width: 0;
}

.send-tpl__top {
  display: flex;
  grid-column: 1;
  grid-row: 1;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.send-tpl__name {
  overflow: hidden;
  font-size: 12.5px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.send-tpl__meta {
  grid-column: 2;
  grid-row: 1;
  font-size: 11px;
  color: var(--mauth-text-soft);
  white-space: nowrap;
}

.send-tpl__subject {
  grid-column: 1 / -1;
  grid-row: 2;
  overflow: hidden;
  font-size: 10.5px;
  color: var(--mauth-text-soft);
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

.send-scene { gap: 8px; }
.send-scene__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.send-scene__head > div { display: grid; gap: 4px; }
.send-scene__head strong { color: var(--mauth-text); font-size: 13px; }
.send-scene__advanced-toggle { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.send-scene__advanced-toggle svg { transition: transform .15s ease; }
.send-scene__advanced-toggle svg.is-rotated { transform: rotate(180deg); }
.send-scene__description { margin: 0; color: var(--mauth-text-soft); font-size: 12px; line-height: 1.5; }
.send-scene__advanced { display: grid; gap: 7px; padding: 10px; border: 1px solid var(--mauth-border); border-radius: 9px; background: var(--mauth-surface); }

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

.linkbtn--cell { font-family: var(--mauth-font-mono, ui-monospace, monospace); }

/* 投递明细：筛选范围提示 + 批次下钻标记 */
.notice-log-scope {
  margin: -2px 18px 8px;
  color: var(--mauth-text-faint);
  font-size: 11px;
  line-height: 1.5;
}

.notice-batch-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--mauth-primary);
}

.send-card-action {
  display: grid;
  grid-template-columns: minmax(85px, 1fr) minmax(100px, 1.5fr) 100px auto;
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
.send-optional-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.send-optional-grid > .field { min-width: 0; margin: 0; }
.send-variable-empty { margin: 2px 0 0; }

.send-image {
  position: relative;
  width: 72px;
  height: 56px;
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
  display: grid;
  place-items: center;
  width: 72px;
  height: 56px;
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

.send-var__required,
.send-var__optional {
  padding: 1px 5px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 500;
}

.send-var__required { color: var(--mauth-danger, #c2413b); background: color-mix(in srgb, var(--mauth-danger, #c2413b) 9%, transparent); }
.send-var__optional { color: var(--mauth-text-faint); background: var(--mauth-surface-2); }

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
  display: grid;
  justify-items: end;
  margin: 0;
  color: var(--mauth-text);
  text-align: right;
  word-break: break-all;
}
.send-summary__code { color: var(--mauth-text-soft); font-size: 10px; font-weight: 400; }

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

.notice-page-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.notice-head-actions { display: flex; align-items: center; gap: 9px; }
.notice-nav-count { display: inline-grid; place-items: center; min-width: 19px; height: 19px; padding: 0 5px; border-radius: 10px; background: var(--mauth-primary-soft); color: var(--mauth-primary); font-size: 11px; font-weight: 700; }
.notice-task-nav { display: flex; align-items: center; gap: 5px; margin-bottom: 18px; padding: 6px; border: 1px solid var(--mauth-border); border-radius: var(--mauth-radius-md); background: var(--mauth-surface); }
.notice-task-nav__item { padding: 10px 16px; border: 0; border-radius: var(--mauth-radius-sm); background: transparent; color: var(--mauth-text-soft); font: inherit; font-size: 13px; cursor: pointer; }
.notice-task-nav__item:hover { background: var(--mauth-hover); color: var(--mauth-text); }
.notice-task-nav__item.is-on { background: var(--mauth-primary-soft); color: var(--mauth-primary); font-weight: 650; }
.notice-task-nav__spacer { flex: 1; }
.notice-overview { display: grid; gap: 16px; }
.notice-overview__welcome { display: flex; justify-content: space-between; align-items: center; gap: 20px; padding: 24px 26px; border: 1px solid var(--mauth-border); border-radius: var(--mauth-radius-lg); background: linear-gradient(118deg, var(--mauth-surface), color-mix(in srgb, var(--mauth-primary) 8%, var(--mauth-surface))); }
.notice-overview__eyebrow { display: inline-flex; align-items: center; gap: 6px; color: var(--mauth-primary); font-size: 11px; font-weight: 650; }
.notice-overview__welcome h3 { margin: 8px 0 5px; color: var(--mauth-text); font-size: 22px; letter-spacing: -.3px; }
.notice-overview__welcome p { max-width: 600px; margin: 0; color: var(--mauth-text-soft); font-size: 13px; line-height: 1.6; }
.notice-overview__metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.notice-metric { display: grid; gap: 7px; min-height: 112px; padding: 16px; border: 1px solid var(--mauth-border); border-radius: var(--mauth-radius-md); background: var(--mauth-surface); color: var(--mauth-text); text-align: left; cursor: pointer; transition: transform .15s ease, border-color .15s ease, box-shadow .15s ease; }
.notice-metric:hover:not(:disabled) { transform: translateY(-2px); border-color: var(--mauth-primary); box-shadow: 0 6px 20px color-mix(in srgb, var(--mauth-primary) 10%, transparent); }
.notice-metric:disabled { cursor: default; opacity: .85; }
.notice-metric__label { color: var(--mauth-text-soft); font-size: 12px; }
.notice-metric strong { font-size: 26px; line-height: 1; }
.notice-metric > span:last-child { display: flex; align-items: center; gap: 5px; color: var(--mauth-text-soft); font-size: 11px; }
.notice-metric--approval strong { color: var(--mauth-primary); }
.notice-metric--failed strong { color: var(--mauth-danger, #c34c4c); }
.notice-overview__grid { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(260px, .85fr); gap: 14px; }
.notice-overview__panel { min-width: 0; overflow: hidden; border: 1px solid var(--mauth-border); border-radius: var(--mauth-radius-md); background: var(--mauth-surface); }
.notice-overview__panel > header { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 16px 18px; border-bottom: 1px solid var(--mauth-border); }
.notice-overview__panel h3 { margin: 0 0 4px; color: var(--mauth-text); font-size: 14px; }
.notice-overview__panel header p { margin: 0; color: var(--mauth-text-soft); font-size: 11px; }
.notice-overview__empty { display: flex; justify-content: center; align-items: center; gap: 9px; min-height: 130px; padding: 16px; color: var(--mauth-text-soft); font-size: 12px; }
.notice-overview__batch-list { display: grid; }
.notice-overview__batch { display: flex; align-items: center; gap: 11px; width: 100%; padding: 12px 16px; border: 0; border-bottom: 1px solid var(--mauth-border); background: transparent; color: var(--mauth-text); text-align: left; cursor: pointer; }
.notice-overview__batch:last-child { border-bottom: 0; }
.notice-overview__batch:hover { background: var(--mauth-hover); }
.notice-overview__batch-icon, .notice-overview__quick > button > span:first-child { display: grid; place-items: center; width: 34px; height: 34px; flex: 0 0 auto; border-radius: 10px; background: var(--mauth-primary-soft); color: var(--mauth-primary); }
.notice-overview__batch-title { display: grid; flex: 1; min-width: 0; gap: 4px; }
.notice-overview__batch-title strong { overflow: hidden; color: var(--mauth-text); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.notice-overview__batch-title small { color: var(--mauth-text-soft); font-size: 10px; }
.notice-overview__batch > svg:last-child { color: var(--mauth-text-soft); }
.notice-overview__quick { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; gap: 8px; padding-bottom: 12px; }
.notice-overview__quick > header { grid-column: 1 / -1; }
.notice-overview__quick > button { display: grid; grid-template-columns: 30px minmax(0, 1fr) 16px; grid-template-rows: auto auto; align-items: center; gap: 3px 9px; min-width: 0; min-height: 66px; width: auto; margin: 0 10px; padding: 10px 11px; border: 1px solid var(--mauth-border); border-radius: 10px; background: transparent; color: var(--mauth-text); text-align: left; cursor: pointer; }
.notice-overview__quick > button:last-child { border-bottom: 1px solid var(--mauth-border); }
.notice-overview__quick > button:hover { background: var(--mauth-hover); }
.notice-overview__quick > button > span:first-child { grid-column: 1; grid-row: 1 / 3; width: 30px; height: 30px; border-radius: 9px; }
.notice-overview__quick > button strong { grid-column: 2; grid-row: 1; min-width: 0; overflow: hidden; font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.notice-overview__quick > button small { grid-column: 2; grid-row: 2; min-width: 0; overflow: hidden; color: var(--mauth-text-soft); font-size: 10px; line-height: 1.35; text-overflow: ellipsis; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.notice-overview__quick > button > svg { grid-column: 3; grid-row: 1 / 3; color: var(--mauth-text-soft); }
.notice-send-stepper { display: flex; align-items: center; margin: 0 18px 16px; padding: 4px 0 12px; border-bottom: 1px solid var(--mauth-border); }
.notice-send-stepper { margin-bottom: 10px; padding-top: 0; padding-bottom: 8px; }
.notice-send-stepper button { position: relative; z-index: 0; display: flex; flex: 1 1 0; justify-content: center; align-items: center; gap: 7px; min-width: 0; padding: 4px 8px; border: 0; border-radius: 0; background: transparent; color: var(--mauth-text-soft); font: inherit; font-size: 12px; white-space: nowrap; }
.notice-send-stepper button::after { position: absolute; z-index: -1; top: 50%; right: calc(-50% + 14px); width: calc(100% - 28px); height: 1px; background: var(--mauth-border); content: ''; }
.notice-send-stepper button:last-child::after { display: none; }
.notice-send-stepper button.is-done::after { background: color-mix(in srgb, var(--mauth-primary) 55%, var(--mauth-border)); }
.notice-send-stepper button:not(:disabled) { cursor: pointer; }
.notice-send-stepper button.is-active, .notice-send-stepper button.is-done { color: var(--mauth-primary); font-weight: 650; }
.notice-send-stepper button > span { position: relative; z-index: 1; display: grid; place-items: center; width: 22px; height: 22px; flex: 0 0 auto; border: 1px solid var(--mauth-border); border-radius: 50%; background: var(--mauth-surface); color: var(--mauth-text-soft); font-size: 10px; }
.notice-send-stepper button.is-active > span { border-color: var(--mauth-primary); background: var(--mauth-primary); color: white; }
.notice-send-stepper button.is-done > span { border-color: color-mix(in srgb, var(--mauth-primary) 25%, var(--mauth-border)); background: var(--mauth-primary-soft); color: var(--mauth-primary); }
.send-template-heading { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 7px; }
.send-template-heading .field__label { margin: 0; }
.send-template-heading__actions { display: flex; align-items: center; gap: 12px; }
.send-template-mode-link { font-size: 11px; }
.send-template-create { flex: 0 0 auto; }
.send-template-picker { display: grid; gap: 7px; }
.send-template-search { position: relative; display: flex; align-items: center; }
.send-template-search > svg { position: absolute; left: 10px; color: var(--mauth-text-soft); pointer-events: none; }
.send-template-search .input { width: 100%; height: 34px; padding-left: 32px; font-size: 12px; }
.notice-approval-hint { display: flex; align-items: center; gap: 9px; min-height: 40px; margin: 0 18px 6px; padding: 7px 11px; border: 1px solid color-mix(in srgb, #d6a13a 45%, var(--mauth-border)); border-radius: var(--mauth-radius-sm); background: color-mix(in srgb, #fff4d6 45%, var(--mauth-surface)); color: #86600d; }
.notice-approval-hint > svg { flex: 0 0 auto; }
.notice-approval-hint > div { display: flex; flex: 1; flex-wrap: wrap; align-items: baseline; gap: 3px 9px; }
.notice-approval-hint strong { font-size: 11px; white-space: nowrap; }
.notice-approval-hint span { color: var(--mauth-text-soft); font-size: 10.5px; line-height: 1.35; }
.send-scene__manage { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-top: 4px; padding-top: 8px; border-top: 1px solid var(--mauth-border); color: var(--mauth-text-soft); font-size: 11px; }
.send-scene__manage .linkbtn { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.send-template-search { display: flex; min-width: 0; }
.send-template-search .input { padding-right: 94px; }
.send-template-search__count { position: absolute; right: 34px; color: var(--mauth-text-soft); font-size: 10px; white-space: nowrap; pointer-events: none; }
.send-template-search__clear { position: absolute; right: 8px; display: grid; place-items: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--mauth-text-soft); cursor: pointer; }
.send-template-search__clear:hover { background: var(--mauth-hover); color: var(--mauth-text); }
.notice-settings-nav { margin-bottom: 14px; }
.notice-pending-label { color: var(--mauth-text-soft); font-size: 11px; white-space: nowrap; }

.notice-approval-detail-row > td {
  background: var(--mauth-surface-2);
}

.notice-approval-detail {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  color: var(--mauth-text-mid);
  font-size: 12px;
}

.notice-approval-detail pre {
  flex-basis: 100%;
  max-height: 180px;
  overflow: auto;
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
  color: var(--mauth-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.notice-approval-template-preview {
  flex-basis: 100%;
  padding: 10px 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
  color: var(--mauth-text);
}

.notice-approval-template-preview p {
  margin: 6px 0 0;
  color: var(--mauth-text-mid);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.notice-approval-template-content {
  max-width: 320px;
}

.notice-approval-template-content p {
  display: -webkit-box;
  overflow: hidden;
  margin: 4px 0 0;
  color: var(--mauth-text-soft);
  font-size: 12px;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

@media (max-width: 680px) {
  .notice-page-head {
    align-items: flex-start;
    flex-direction: column;
  }
  .notice-head-actions { width: 100%; }
  .notice-task-nav { overflow-x: auto; }
  .notice-task-nav__item { flex: 0 0 auto; padding-inline: 11px; }
  .notice-overview__welcome { align-items: flex-start; flex-direction: column; padding: 18px; }
  .notice-overview__metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .notice-overview__grid { grid-template-columns: 1fr; }
  .notice-overview__quick { grid-template-columns: 1fr; }
  .notice-send-stepper { align-items: stretch; flex-direction: column; gap: 2px; margin-inline: 12px; }
  .notice-send-stepper button { justify-content: flex-start; }
  .notice-send-stepper button::after { display: none; }
  .notice-approval-hint { align-items: flex-start; margin-inline: 12px; }
  .notice-approval-hint > div { align-items: flex-start; flex-direction: column; }
  .send-optional-grid { grid-template-columns: 1fr; }
  .send-scene__manage { align-items: flex-start; flex-direction: column; }
  .send-template-heading__actions { gap: 7px; }
  .send-template-mode-link { max-width: 102px; text-align: right; }
  .notice-route-form-grid { grid-template-columns: 1fr; }
  .notice-route-dialog__foot { align-items: stretch; flex-direction: column; }
  .notice-route-dialog__foot > div { justify-content: flex-end; }
  .notice-route-ops { min-width: 125px; }
}

@media (max-width: 1180px) {
  .send-optional-grid { grid-template-columns: 1fr; }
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

/* ── 发送管理：珍珠玻璃拟态工作台 ─────────────────────────────
 * 与全局 token 同源：圆角/边框/文字/阴影都走 --mauth-* 与 --e1~e3，
 * 这里只负责「半透明磨砂 + 珍珠高光 + 柔和渐变」这一层质感。
 * 深色主题下白色高光用 color-mix 压低，不会变成刺眼白条。
 * ───────────────────────────────────────────────────────────── */
.mg-workspace { display: grid; gap: 14px; }
.mg-stack { display: grid; gap: 12px; }

.mg-switcher {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 7px 9px;
  border: 1px solid color-mix(in srgb, #fff 58%, var(--mauth-border));
  border-radius: 16px;
  background:
    radial-gradient(130% 180% at 2% 0%, color-mix(in srgb, #fff 62%, transparent), transparent 58%),
    linear-gradient(115deg, color-mix(in srgb, var(--mauth-primary) 8%, transparent), transparent 46%),
    color-mix(in srgb, var(--mauth-surface) 78%, transparent);
  box-shadow: var(--e2), inset 0 1px 0 color-mix(in srgb, #fff 52%, transparent);
  backdrop-filter: blur(18px) saturate(1.15);
  -webkit-backdrop-filter: blur(18px) saturate(1.15);
}
.mg-switcher__tabs { display: flex; gap: 4px; }
.mg-switcher__tabs button {
  display: inline-flex; align-items: center; gap: 7px;
  padding: 8px 14px; border: 1px solid transparent; border-radius: 11px;
  background: transparent; color: var(--mauth-text-soft);
  font: inherit; font-size: 12.5px; cursor: pointer;
  transition: color .18s var(--ease), background .18s var(--ease), box-shadow .18s var(--ease);
}
.mg-switcher__tabs button:hover { color: var(--mauth-text); background: color-mix(in srgb, var(--mauth-surface-2) 60%, transparent); }
.mg-switcher__tabs button.is-on {
  color: var(--mauth-primary); font-weight: 650;
  border-color: color-mix(in srgb, var(--mauth-primary) 22%, transparent);
  background: color-mix(in srgb, var(--mauth-primary) 10%, var(--mauth-surface));
  box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 45%, transparent), var(--e1);
}
.mg-switcher__tabs b { min-width: 18px; padding: 1px 5px; border-radius: 8px; background: color-mix(in srgb, var(--mauth-primary) 12%, transparent); font-size: 11px; }
.mg-switcher__hint { padding-right: 8px; color: var(--mauth-text-faint); font-size: 11.5px; }

.mg-panel {
  border: 1px solid color-mix(in srgb, #fff 55%, var(--mauth-border));
  border-radius: 18px;
  background:
    radial-gradient(95% 75% at 100% 0%, color-mix(in srgb, var(--mauth-primary) 6%, transparent), transparent 68%),
    color-mix(in srgb, var(--mauth-surface) 84%, transparent);
  box-shadow: var(--e2), inset 0 1px 0 color-mix(in srgb, #fff 48%, transparent);
  backdrop-filter: blur(16px) saturate(1.12);
  -webkit-backdrop-filter: blur(16px) saturate(1.12);
  overflow: hidden;
}
.mg-panel__head {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 16px 18px 13px; border-bottom: 1px solid var(--mauth-border);
}
.mg-panel__head--wrap { flex-wrap: wrap; }
.mg-panel__title { min-width: 0; }
.mg-panel__eyebrow { color: var(--mauth-primary); font-size: 10.5px; font-weight: 700; letter-spacing: .08em; }
.mg-panel__title h3 { margin: 3px 0 2px; font-size: 16px; font-weight: 650; }
.mg-panel__title p { margin: 0; color: var(--mauth-text-soft); font-size: 11.5px; line-height: 1.5; }

.mg-table { --row-h: 56px; }
.mg-task-row { cursor: pointer; transition: background .16s var(--ease), box-shadow .16s var(--ease); }
.mg-task-row:hover { background: color-mix(in srgb, var(--mauth-primary) 5%, transparent); }
.mg-task-row:focus-visible { outline: 2px solid var(--mauth-primary); outline-offset: -2px; }
.mg-task-id { display: block; color: var(--mauth-text); font-family: var(--font-mono); font-size: 12.5px; font-weight: 650; }
.mg-task-event { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; }
.mg-task-sub {
  display: block; margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--mauth-text-faint); font-size: 10.5px;
}
.mg-progress { display: grid; gap: 5px; min-width: 90px; }
.mg-progress__bar { display: block; height: 4px; border-radius: 999px; background: color-mix(in srgb, var(--mauth-border) 70%, transparent); overflow: hidden; }
.mg-progress__bar i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--mauth-primary), color-mix(in srgb, var(--mauth-primary) 55%, #fff)); }
.mg-progress__text { color: var(--mauth-text-soft); font-size: 10.5px; white-space: nowrap; }
.mg-row-action {
  display: inline-flex; align-items: center; gap: 2px;
  padding: 0; border: 0; background: none; color: var(--mauth-primary);
  font: inherit; font-size: 12px; cursor: pointer;
}
.mg-row-action:hover { text-decoration: underline; }

.mg-stats {
  gap: 10px; margin: 0;
  background: linear-gradient(180deg, color-mix(in srgb, var(--mauth-primary) 4%, transparent), transparent);
}
.mg-stats .notice-stat {
  border: 1px solid color-mix(in srgb, #fff 52%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-surface) 76%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 42%, transparent), var(--e1);
  backdrop-filter: blur(10px);
}
.mg-batch-chip, .notice-batch-chip { color: var(--mauth-primary); }

/* 批次详情弹窗：复用全局 modal，珍珠玻璃拟态只做外观，不碰宽度/动画 */
.mg-batch-modal {
  background:
    radial-gradient(120% 55% at 100% 0%, color-mix(in srgb, var(--mauth-primary) 9%, transparent), transparent 62%),
    var(--mauth-modal-bg, var(--mauth-surface));
  box-shadow: var(--e3), inset 0 1px 0 color-mix(in srgb, #fff 48%, transparent);
}
.mg-batch-modal__sub { margin: 3px 0 0; color: var(--mauth-text-soft); font-size: 11.5px; }
.mg-batch-modal__body { padding: 18px; }
.mg-batch-modal__status { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mg-batch-modal__facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px; overflow: hidden; border: 1px solid color-mix(in srgb, #fff 55%, var(--mauth-border)); border-radius: 13px; background: color-mix(in srgb, var(--mauth-border) 55%, transparent); }
.mg-batch-modal__facts > div { display: grid; gap: 5px; min-width: 0; padding: 11px 13px; background: color-mix(in srgb, var(--mauth-surface) 88%, transparent); }
.mg-batch-modal__facts span { color: var(--mauth-text-faint); font-size: 10.5px; }
.mg-batch-modal__facts strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; font-weight: 600; }
.mg-batch-modal__summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.mg-batch-modal__summary > div { display: grid; gap: 4px; padding: 11px 10px; border: 1px solid color-mix(in srgb, #fff 50%, var(--mauth-border)); border-radius: 11px; background: color-mix(in srgb, var(--mauth-surface-2) 45%, transparent); text-align: center; }
.mg-batch-modal__summary span { color: var(--mauth-text-soft); font-size: 10.5px; }
.mg-batch-modal__summary strong { font-size: 18px; font-weight: 650; }
.mg-batch-modal__summary .is-ok { color: #1f9254; }
.mg-batch-modal__summary .is-fail { color: var(--mauth-danger); }
.mg-batch-modal__section { margin-top: 2px; }
.mg-batch-modal__section > header { margin-bottom: 8px; color: var(--mauth-text-soft); font-size: 12px; font-weight: 600; }
.mg-batch-modal__payload { display: grid; gap: 6px; padding: 10px 12px; border: 1px solid var(--mauth-border); border-radius: 11px; background: color-mix(in srgb, var(--mauth-surface-2) 38%, transparent); }
.mg-batch-modal__payload > div { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 10px; align-items: baseline; font-size: 11.5px; }
.mg-batch-modal__payload span { color: var(--mauth-text-faint); }
.mg-batch-modal__payload code { overflow-wrap: anywhere; font-family: var(--font-mono); font-size: 11px; }
.mg-batch-modal__empty { margin: 0; padding: 11px 12px; border: 1px dashed var(--mauth-border); border-radius: 11px; color: var(--mauth-text-faint); font-size: 11.5px; }
.mg-batch-modal__foot { flex-wrap: wrap; }
.mg-batch-modal__spacer { flex: 1; }

@media (max-width: 900px) {
  .mg-switcher__hint { display: none; }
  .mg-panel__head { align-items: flex-start; flex-direction: column; }
  .mg-batch-modal__facts { grid-template-columns: 1fr; }
  .mg-batch-modal__summary { grid-template-columns: repeat(2, 1fr); }
  .mg-batch-modal__foot { justify-content: flex-end; }
}
</style>

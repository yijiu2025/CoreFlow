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
  CheckCircle2,
  ClipboardCheck,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileText,
  ImagePlus,
  Info,
  MailCheck,
  MessageSquare,
  MousePointerClick,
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
import { sanitizeNoticeHtml } from '@/utils/notice-html';
import { useConfirmStore } from '@/stores/confirm';
import { deptTree, listRoles, userOptions } from '@/api/system';
import type { DeptNode, RoleRow } from '@/api/types';
import {
  approveNoticeSchedule,
  createNoticeSchedule,
  endNoticeSchedule,
  getNoticeSchedule,
  getNoticeStats,
  listBatchReceipts,
  listNoticeBatches,
  listNoticeApprovals,
  listNoticeSchedules,
  pauseNoticeSchedule,
  recallNoticeBatch,
  restartNoticeSchedule,
  resumeNoticeSchedule,
  retryNoticeBatch,
  saveNoticeDraft,
  updateNoticeDraft,
  updateNoticeSchedule,
  sendDraftBatch
} from '@/api/notice-batches';
import type {
  NoticeBatchRow,
  NoticeBatchStatus,
  NoticeReceiptRow,
  NoticeRepeatType,
  NoticeSchedule,
  NoticeScheduleInput,
  NoticeScheduleStatus,
  NoticeSendConfig,
  NoticeStats
} from '@/api/notice-batches';
import {
  getNoticeChannelConfig,
  getNoticeChannels,
  getNoticeEvents,
  getNoticeVariables,
  createNoticeEventDef,
  removeNoticeEventDef,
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

/** 发送管理三视图：发送任务 / 定时任务（循环计划）/ 投递明细；详情都走居中弹窗 */
type ManagementView = 'tasks' | 'schedules' | 'logs';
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
/** route = 已有事件加路由；event = 新建事件并带一条初始路由（同一个弹窗，字段一致） */
const routeMode = ref<'route' | 'event'>('route');
/** 编辑前的事件码：自定义事件改码时用它调用 update；新建为空 */
const routeOriginalCode = ref('');
const savingRouteDialog = ref(false);
const routeForm = reactive({
  // ── 事件定义：与路由在同一弹窗维护，不再有独立的「管理事件类型」弹窗
  code: '',
  label: '',
  category: '',
  trigger: 'manual' as 'auto' | 'manual',
  tier: 'normal' as NoticeTier,
  sortOrder: 0,
  eventDescription: '',
  eventEnabled: true,
  defaultChannels: [] as string[],
  userConfigurable: true,
  personalChannelsAllowed: false,
  variables: [] as NoticeVariableDef[],
  // ── 路由
  channels: [] as string[],
  languages: [] as string[],
  description: '',
  templateId: '' as string | number,
  routeEnabled: true,
  autoExecute: true,
  priority: 0
});
const routeDialogEvent = computed(() => events.value.find(event => event.code === routeForm.code) || null);
/** 内置事件码被改时给出风险提示；后端已放开，由这里做二次确认 */
const routeBuiltinCodeChanged = computed(
  () => routeMode.value === 'route' && routeDialogEvent.value?.builtin === true && routeForm.code !== routeOriginalCode.value
);
/** 路由弹窗发送渠道：所有已接入渠道都可选，个人类事件不再锁死邮件 */
const routeDialogChannels = computed(() => eventChannels.value.filter(channel => channel.implemented));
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
  if (routeDialogTemplate.value.format === 'markdown') return renderNoticeMarkdown(body);
  if (routeDialogTemplate.value.format === 'html') return sanitizeNoticeHtml(body);
  return renderNoticePlainText(body);
});
/**
 * 事件数据契约跟着「选的通知内容」走：选了模板就展示模板声明的变量（真正会替换的 key），
 * 没选模板才回退事件定义里的变量。来源单独展示，避免管理员以为事件变量一定生效。
 */
const routeDialogContract = computed(() => {
  const template = routeDialogTemplate.value;
  if (template) {
    return {
      source: `模板《${template.name}》`,
      fromTemplate: true,
      hint: '这些是所选通知内容实际声明的变量；发送时按 key 替换，事件变量在下方另行维护',
      variables: Array.isArray(template.variables) ? template.variables : []
    };
  }
  return {
    source: '事件定义',
    fromTemplate: false,
    hint: routeForm.trigger === 'auto' ? '由业务钩子按实际事件注入' : '手动发送时填写一次，本次接收人共用',
    variables: routeForm.variables || []
  };
});
/** 路由语言：常见语种打底，行里已有的自定义语言会自动并入 */
const ROUTE_LANGUAGES = ['zh-CN', 'zh-TW', 'en-US', 'ja-JP', 'ko-KR'];
/** 语言代码 → 短码 chip + 中文名：表格里像渠道列一样用图形化 chip，悬浮显示全称 */
const LANGUAGE_CHIPS: Record<string, { short: string; label: string }> = {
  'zh-CN': { short: 'CN', label: '简体中文' },
  'zh-TW': { short: 'TW', label: '繁体中文' },
  'en-US': { short: 'EN', label: 'English' },
  'ja-JP': { short: 'JP', label: '日本語' },
  'ko-KR': { short: 'KR', label: '한국어' }
};
function languageChip(code: string): { short: string; label: string } {
  return LANGUAGE_CHIPS[code] || { short: (code || '?').slice(0, 2).toUpperCase(), label: code || '未知语言' };
}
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

/** 新建通知页：接收人卡片内的人群包选择器 */
const audiencePickerOpen = ref(false);
const audiencePickerLoading = ref(false);
const applyingAudienceId = ref<number | null>(null);

/** 部门/角色选项：弹窗里按名称选，保存的仍是 id（用户不需要知道 id） */
const audienceOptions = ref<{
  depts: Array<{ id: number; parent_id: number; name: string }>;
  roles: Array<{ id: number; name: string }>;
}>({ depts: [], roles: [] });
const audienceOptionsLoaded = ref(false);
const audiencePreviewTotal = ref<number | null>(null);
const audiencePreviewLoading = ref(false);

/** 部门完整路径（含上级），同名部门也能分清 */
const audienceDeptOptions = computed(() => {
  const byId = new Map<number, { id: number; parent_id: number; name: string }>();
  for (const dept of audienceOptions.value.depts) byId.set(dept.id, dept);
  return audienceOptions.value.depts.map(dept => {
    const parts: string[] = [];
    const seen = new Set<number>();
    let cur: { id: number; parent_id: number; name: string } | undefined = dept;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      parts.unshift(cur.name);
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return { id: dept.id, label: parts.join(' / ') };
  });
});

/** 选项按需加载；拉不到时下拉为空但不阻塞保存（仍可用关键词筛选） */
async function loadAudienceOptions(): Promise<void> {
  if (audienceOptionsLoaded.value) return;
  try {
    const res = await userOptions();
    audienceOptions.value = {
      depts: res.depts || [],
      roles: (res.roles || []).map(role => ({ id: role.id, name: role.name }))
    };
    audienceOptionsLoaded.value = true;
  } catch {
    // 静默降级：没有部门/角色选项时，关键词与全员筛选仍可用
  }
}

function audienceDeptName(id: number | null | undefined): string {
  return audienceDeptOptions.value.find(item => item.id === Number(id))?.label || '';
}

function audienceRoleName(id: number | null | undefined): string {
  return audienceOptions.value.roles.find(item => item.id === Number(id))?.name || '';
}

/** 条件一变就清掉上次的人数预览，避免看到过期数字 */
watch(
  () => [
    audienceForm.filter.keyword,
    audienceForm.filter.deptId,
    audienceForm.filter.roleId,
    audienceForm.filter.allUsers
  ],
  () => {
    audiencePreviewTotal.value = null;
  }
);

/** 按当前草稿条件查一次命中人数（复用发送页候选接口，不落库） */
async function previewAudience(): Promise<void> {
  audiencePreviewLoading.value = true;
  audiencePreviewTotal.value = null;
  try {
    // 全员优先：后端 resolveRecipients 在 allUsers 时忽略其他条件，预览走同一口径
    const res = audienceForm.filter.allUsers
      ? await listNoticeSendRecipients({ pageNum: 1, pageSize: 1 })
      : await listNoticeSendRecipients({
          keyword: audienceForm.filter.keyword || undefined,
          deptId: audienceForm.filter.deptId || undefined,
          roleId: audienceForm.filter.roleId || undefined,
          pageNum: 1,
          pageSize: 1
        });
    audiencePreviewTotal.value = Number(res.total || 0);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '人数预览失败', 'danger');
  } finally {
    audiencePreviewLoading.value = false;
  }
}

/** 人群包筛选条件的中文摘要 */
function describeAudienceFilter(audience: NoticeAudience): string {
  const filter = audience.filter || {};
  if (filter.allUsers) return '全员';
  if (filter.userIds?.length) return `指定 ${filter.userIds.length} 人`;
  const parts: string[] = [];
  if (filter.deptId) parts.push(`部门：${audienceDeptName(filter.deptId) || '部门筛选'}`);
  if (filter.roleId) parts.push(`角色：${audienceRoleName(filter.roleId) || '角色筛选'}`);
  if (filter.keyword) parts.push(`关键词「${filter.keyword}」`);
  return parts.join(' / ') || '未设置';
}

/** 治理页数据 */
async function loadGovernance(): Promise<void> {
  governanceLoading.value = true;
  try {
    const [audienceRes, ruleRes] = await Promise.all([
      listNoticeAudiences(),
      listNoticeRateRules(),
      loadAudienceOptions()
    ]);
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
  audiencePreviewTotal.value = null;
  audiencePreviewLoading.value = false;
  void loadAudienceOptions();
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

/** 把人群包解析成当前用户 id 列表，带入发送页的收件人（手选与包解析结果合并去重） */
async function resolveAudienceIntoSend(row: NoticeAudience): Promise<number | null> {
  try {
    const res = await resolveNoticeAudience(row.id);
    audienceUserIds.value = res.userIds;
    return res.total;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '解析失败', 'danger');
    return null;
  }
}

/** 治理页「带入发送页」：解析人群包并跳到新建通知 */
async function applyAudience(row: NoticeAudience): Promise<void> {
  const total = await resolveAudienceIntoSend(row);
  if (total === null) return;
  tab.value = 'create';
  toast.push(`「${row.name}」已解析出 ${total} 人，已带入发送页`);
}

/** 新建通知页「人群包」按钮：从接收人卡片内直接选择，解析后原地带入、不跳页 */
async function pickAudience(row: NoticeAudience): Promise<void> {
  if (applyingAudienceId.value !== null) return;
  applyingAudienceId.value = row.id;
  try {
    const total = await resolveAudienceIntoSend(row);
    if (total === null) return;
    audiencePickerOpen.value = false;
    toast.push(`「${row.name}」已解析出 ${total} 人，已带入接收人`);
  } finally {
    applyingAudienceId.value = null;
  }
}

/** 打开人群包选择弹窗：按需加载人群包列表（已有列表则跳过请求） */
function openAudiencePicker(): void {
  audiencePickerOpen.value = true;
  if (audiences.value.length || audiencePickerLoading.value) return;
  audiencePickerLoading.value = true;
  void listNoticeAudiences()
    .then(res => {
      audiences.value = res.rows;
    })
    .catch(err => toast.push(err instanceof Error ? err.message : '人群包加载失败', 'danger'))
    .finally(() => {
      audiencePickerLoading.value = false;
    });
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
/** 「定时发送」展开态与重复规则（一次性 / 每天 / 每周 / 每隔 N 分钟） */
const scheduleOpen = ref(false);
const scheduleAt = ref('');
const scheduleRepeatType = ref<NoticeRepeatType>('once');
const scheduleTime = ref('09:00');
const scheduleWeekdays = ref<number[]>([new Date().getDay()]);
const scheduleEveryMinutes = ref(60);
const scheduleMaxRuns = ref<number | null>(null);
const scheduleEndAt = ref('');
const scheduleName = ref('');
const scheduling = ref(false);
const savingDraft = ref(false);
const draftBatchId = ref<number | null>(null);

/* 定时任务：计划列表 + 详情弹窗（计划与实例分离，实例仍是普通批次） */
const schedules = ref<NoticeSchedule[]>([]);
const schedulesLoading = ref(false);
const scheduleTotal = ref(0);
const scheduleStatusFilter = ref<'' | NoticeScheduleStatus>('');
const scheduleRepeatFilter = ref<'' | NoticeRepeatType>('');
const schedulePage = ref(1);
const SCHEDULE_PAGE_SIZE = 20;
const schedulePages = computed(() => Math.max(1, Math.ceil(scheduleTotal.value / SCHEDULE_PAGE_SIZE)));
const selectedSchedule = ref<NoticeSchedule | null>(null);
const scheduleDetailBatches = ref<NoticeBatchRow[]>([]);
const scheduleDetailLoading = ref(false);

/* 定时任务编辑弹窗：单独一套表单，避免复用创建态把 config 也带过去 */
const scheduleEditOpen = ref(false);
const scheduleEditingId = ref<number | null>(null);
const scheduleSaving = ref(false);
const editName = ref('');
const editRepeatType = ref<NoticeRepeatType>('daily');
const editAt = ref('');
const editTime = ref('09:00');
const editWeekdays = ref<number[]>([new Date().getDay()]);
const editEveryMinutes = ref(60);
const editMaxRuns = ref<number | null>(null);
const editEndAt = ref('');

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

/**
 * 只有填了文案且给了安全链接或动作的行才投递；其余静默丢弃，避免脏数据进库。
 * 链接与后端 normalizeCardActions 同判据：http(s) 绝对地址，或站内单 / 相对路径。
 */
function isSafeCardActionUrl(raw: string): boolean {
  const url = String(raw || '').trim();
  if (!url) return false;
  if (/^https?:\/\//i.test(url)) return true;
  return url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\') && !url.includes('\\');
}

function validCardActions(): Array<{ label: string; action?: string; url?: string }> {
  return sendCardActions.value.flatMap(item => {
    const label = item.label.trim().slice(0, 24);
    const rawUrl = item.url.trim();
    const action = item.action.trim();
    const url = isSafeCardActionUrl(rawUrl) ? rawUrl.slice(0, 500) : '';
    if (!label || (!action && !url)) return [];
    return [{ label, ...(action ? { action } : {}), ...(url ? { url } : {}) }];
  }).slice(0, 8);
}

/** 订阅矩阵只列已接入渠道：待接入渠道显示开关也无法投递，只会误导 */
const eventChannels = ref<Array<{ id: string; label: string; implemented: boolean }>>([]);
const dirtyEvents = ref<Set<string>>(new Set());
const savingEvents = ref(false);

/* ── 事件定义：已并入路由弹窗，下面只保留删除能力 ─────────── */

/** 事件变量表列数：常量化，避免空态行手写 colspan 与表头对不上 */
const EVENT_VAR_COLUMNS = 5;
const AUDIENCE_COLUMNS = 4;
const RATE_RULE_COLUMNS = 5;
/** 发送批次表列数：与 check-table-columns 的「首表列数」解耦，避免首表加列误伤 */
const MG_TASK_COLUMNS = 7;

/** 删除事件（内置事件只从清单移除，业务触发仍保留；入口在合并弹窗底部） */
async function deleteEventDef(code: string, label: string, builtin: boolean): Promise<void> {
  const ok = await confirm.ask({
    title: '删除事件',
    message: builtin
      ? `「${label}」是内置事件：将从清单移除，但业务代码仍会按原规则触发。确定吗？`
      : `确定删除「${label}」？历史消息仍可查看，之后不再出现在发送与订阅清单里。`
  });
  if (!ok) return;
  try {
    await removeNoticeEventDef(code);
    toast.push('已删除');
    routeDialogOpen.value = false;
    await loadEvents();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '删除失败', 'danger');
  }
}

/** 变量行操作（与模板编辑台同一形状，便于复制粘贴） */
function addRouteVariable(): void {
  routeForm.variables.push({ key: '', label: '', description: '', defaultValue: '', required: false, example: '' });
}
function removeRouteVariable(index: number): void {
  routeForm.variables.splice(index, 1);
}

/* ── 发送记录 ─────────────────────────────────────────────── */

/** 投递日志在后端带 batch_id；老数据可能没有，这里按可选处理 */
type LogRowWithBatch = NoticeLogRow & { batchId?: number | null };

const logs = ref<LogRowWithBatch[]>([]);
const logTotal = ref(0);
const logStatus = ref<'' | 'sent' | 'failed'>('');
/**
 * 发送记录来源筛选：默认「全部来源」，与统计卡同口径。
 * module（业务模块）当前没有生产端写入，下拉里置灰仅保留数据兼容，避免点开永远是空列表。
 */
const logSource = ref<'' | 'manual' | 'auto' | 'module'>('');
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
/** 日志表列数（含批次、发送人列），空态跨列用 */
const logColumns = 8;

/** 日志总页数（空集时仍是 1，避免"第 0 / 0 页"） */
const logPages = computed(() => Math.max(1, Math.ceil(logTotal.value / LOG_PAGE_SIZE)));

const LOG_SOURCE_LABELS: Record<string, string> = {
  manual: '手动发送',
  auto: '自动发送',
  module: '业务模块发送（暂未接入）'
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
  logStatus.value || logChannel.value || logEventCode.value || logBatchId.value || logSource.value
));

/** 一键回到默认口径（全部来源 · 当前时间窗 · 全部渠道/事件/批次） */
function resetLogFilters(): void {
  logStatus.value = '';
  logSource.value = '';
  logChannel.value = '';
  logEventCode.value = '';
  logBatchId.value = null;
  resetLogPage();
}

/* ── 定时任务（循环计划） ─────────────────────────────────── */

/** 计划列表：一次性与循环都在这里，按状态/重复类型筛选 */
async function loadSchedules(): Promise<void> {
  schedulesLoading.value = true;
  try {
    const res = await listNoticeSchedules({
      status: scheduleStatusFilter.value || undefined,
      repeatType: scheduleRepeatFilter.value || undefined,
      sortBy: 'nextRunAt',
      sortOrder: 'asc',
      pageNum: schedulePage.value,
      pageSize: SCHEDULE_PAGE_SIZE
    });
    schedules.value = res.rows;
    scheduleTotal.value = res.total;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '定时任务加载失败', 'danger');
  } finally {
    schedulesLoading.value = false;
  }
}

function gotoSchedulePage(page: number): void {
  const target = Math.min(Math.max(page, 1), schedulePages.value);
  if (target === schedulePage.value) return;
  schedulePage.value = target;
  void loadSchedules();
}

function resetSchedulePage(): void {
  schedulePage.value = 1;
  void loadSchedules();
}

/** 计划详情：同时拉该计划产生的批次作为执行历史 */
async function openScheduleDetail(id: number): Promise<void> {
  scheduleDetailLoading.value = true;
  try {
    const res = await getNoticeSchedule(id, { pageNum: 1, pageSize: SCHEDULE_PAGE_SIZE });
    selectedSchedule.value = res.schedule;
    scheduleDetailBatches.value = res.batches.rows;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '计划详情加载失败', 'danger');
  } finally {
    scheduleDetailLoading.value = false;
  }
}

function closeScheduleDetail(): void {
  selectedSchedule.value = null;
  scheduleDetailBatches.value = [];
}

/** 审批 / 暂停 / 恢复 / 结束共用一个入口，操作后刷新列表与当前详情 */
async function doScheduleAction(
  schedule: NoticeSchedule,
  action: 'approve' | 'pause' | 'resume' | 'end'
): Promise<void> {
  if (action === 'approve') {
    const ok = await confirm.ask({
      title: '审批定时任务',
      message: `确认放行定时任务「${schedule.name}」？通过后后续周期自动执行，不再逐次审批。`,
      confirmText: '通过'
    });
    if (!ok) return;
  }
  if (action === 'end') {
    const ok = await confirm.ask({
      title: '结束定时任务',
      message: `确认结束「${schedule.name}」？已产生的发送记录会保留，但不会再触发新周期。`,
      confirmText: '结束',
      danger: true
    });
    if (!ok) return;
  }
  try {
    if (action === 'approve') await approveNoticeSchedule(schedule.id, { approved: true });
    if (action === 'pause') await pauseNoticeSchedule(schedule.id);
    if (action === 'resume') await resumeNoticeSchedule(schedule.id);
    if (action === 'end') await endNoticeSchedule(schedule.id);
    toast.push({ approve: '已审批通过', pause: '已暂停', resume: '已恢复', end: '已结束' }[action]);
    await loadSchedules();
    if (selectedSchedule.value?.id === schedule.id) await openScheduleDetail(schedule.id);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '操作失败', 'danger');
  }
}

/** 驳回单独确认：明确告知该计划不会执行任何周期 */
async function rejectSchedule(schedule: NoticeSchedule): Promise<void> {
  const ok = await confirm.ask({
    title: '驳回定时任务',
    message: `确认驳回「${schedule.name}」？该计划不会执行任何周期。`,
    confirmText: '驳回',
    danger: true
  });
  if (!ok) return;
  try {
    await approveNoticeSchedule(schedule.id, { approved: false });
    toast.push('已驳回');
    await loadSchedules();
    if (selectedSchedule.value?.id === schedule.id) await openScheduleDetail(schedule.id);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '驳回失败', 'danger');
  }
}

function toggleScheduleWeekday(day: number): void {
  const set = new Set(scheduleWeekdays.value);
  if (set.has(day)) set.delete(day);
  else set.add(day);
  scheduleWeekdays.value = [...set].sort();
}

/* ── 定时任务编辑 / 再次开启 ────────────────────────────── */

/** datetime-local 需要本地时间串（不带 Z），后端按 UTC 解析 */
function toLocalInput(value?: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 16);
}

function fillEditForm(schedule: NoticeSchedule): void {
  editName.value = schedule.name;
  editRepeatType.value = schedule.repeatType;
  editAt.value = toLocalInput(schedule.nextRunAt);
  const times = schedule.repeatRule?.times || [];
  editTime.value = times[0] || '09:00';
  editWeekdays.value = schedule.repeatRule?.weekdays ? [...schedule.repeatRule.weekdays] : [new Date().getDay()];
  editEveryMinutes.value = schedule.repeatRule?.everyMinutes || 60;
  editMaxRuns.value = schedule.maxRuns;
  editEndAt.value = toLocalInput(schedule.endAt);
}

function openScheduleEdit(schedule: NoticeSchedule): void {
  scheduleEditingId.value = schedule.id;
  fillEditForm(schedule);
  scheduleEditOpen.value = true;
}

function toggleEditWeekday(day: number): void {
  const set = new Set(editWeekdays.value);
  if (set.has(day)) set.delete(day);
  else set.add(day);
  editWeekdays.value = [...set].sort();
}

async function submitScheduleEdit(): Promise<void> {
  if (scheduleEditingId.value === null || scheduleSaving.value) return;
  if (!editName.value.trim()) {
    toast.push('请填写任务名称', 'danger');
    return;
  }
  scheduleSaving.value = true;
  try {
    const repeatRule: Record<string, unknown> = { timezoneOffset: 480 };
    if (editRepeatType.value === 'daily' || editRepeatType.value === 'weekly') repeatRule.times = [editTime.value || '09:00'];
    if (editRepeatType.value === 'weekly') repeatRule.weekdays = editWeekdays.value;
    if (editRepeatType.value === 'interval') repeatRule.everyMinutes = Math.max(1, Number(editEveryMinutes.value) || 60);

    const body: Record<string, unknown> = {
      name: editName.value.trim(),
      repeatType: editRepeatType.value,
      repeatRule,
      maxRuns: editMaxRuns.value || null,
      endAt: editEndAt.value ? new Date(editEndAt.value).toISOString() : null
    };
    // 一次性任务必须给未来时间；循环任务给了也算覆盖下次执行
    if (editRepeatType.value === 'once' && editAt.value) body.scheduledAt = new Date(editAt.value).toISOString();

    await updateNoticeSchedule(scheduleEditingId.value, body as Partial<NoticeScheduleInput>);
    toast.push('已保存定时任务修改');
    scheduleEditOpen.value = false;
    await loadSchedules();
    if (selectedSchedule.value?.id === scheduleEditingId.value) await openScheduleDetail(scheduleEditingId.value);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '保存失败', 'danger');
  } finally {
    scheduleSaving.value = false;
  }
}

async function doRestartSchedule(schedule: NoticeSchedule): Promise<void> {
  const ok = await confirm.ask({
    title: '再次开启定时任务',
    message: `确认再次开启「${schedule.name}」？执行次数会清零，并按当前规则重新排期。`,
    confirmText: '再次开启'
  });
  if (!ok) return;
  try {
    await restartNoticeSchedule(schedule.id);
    toast.push('已再次开启');
    await loadSchedules();
    if (selectedSchedule.value?.id === schedule.id) await openScheduleDetail(schedule.id);
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '开启失败', 'danger');
  }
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
  if (view === 'schedules') void loadSchedules();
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

/** 从批次详情弹窗查看该批次的投递明细：弹窗展示，不跳二级视图 */
function openBatchLogs(batchId: number): void {
  batchLogs.open = true;
  batchLogs.batchId = batchId;
  batchLogs.page = 1;
  void loadBatchLogs();
}

/** 拉取当前批次的投递日志（按批次筛选，分页） */
async function loadBatchLogs(): Promise<void> {
  if (!batchLogs.batchId) return;
  batchLogs.loading = true;
  try {
    const res = await listNoticeLogs({
      batchId: batchLogs.batchId,
      pageNum: batchLogs.page,
      pageSize: BATCH_LOGS_PAGE_SIZE
    });
    batchLogs.rows = res.rows;
    batchLogs.total = res.total;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '投递明细加载失败', 'danger');
  } finally {
    batchLogs.loading = false;
  }
}

function closeBatchLogs(): void {
  batchLogs.open = false;
}

function gotoBatchLogPage(page: number): void {
  const target = Math.min(Math.max(page, 1), batchLogPages.value);
  if (target === batchLogs.page) return;
  batchLogs.page = target;
  void loadBatchLogs();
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

/** 批次投递明细弹窗：单独一份状态，按批次拉该批次的投递日志，不污染下方二级视图的筛选 */
const batchLogs = reactive<{
  open: boolean;
  loading: boolean;
  batchId: number | null;
  rows: NoticeLogRow[];
  total: number;
  page: number;
}>({ open: false, loading: false, batchId: null, rows: [], total: 0, page: 1 });
const BATCH_LOGS_PAGE_SIZE = 20;
const batchLogPages = computed(() => Math.max(1, Math.ceil(batchLogs.total / BATCH_LOGS_PAGE_SIZE)));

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
  /*
   * 全员 / 强弹是高影响动作：后端 send.js 一刀切拒绝直接发送（连超管也拒）。
   * 这里在调用前先弹确认框引导走审批，避免用户点了「确认发送」才收到硬错误；
   * 用户明确「取消」则什么都不做，「提交审批」才落草稿并强制进审批队列。
   */
  if (isHighImpactNotice.value) {
    const ok = await confirm.ask({
      title: '不能直接发送',
      message: '全员发送与强制弹窗必须先保存为草稿并通过审批，不能直接发送。是否提交审批？',
      confirmText: '提交审批'
    });
    if (!ok) return;
    return submitDraft(true);
  }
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

/** 存为草稿：配置留到服务端，强调不会发出去；forceApproval=高影响通知显式提交审批（超管也进队列） */
async function submitDraft(forceApproval = false): Promise<void> {
  const prepared = buildSendConfig();
  if (!prepared) return;
  const { config, event } = prepared;
  const editingId = draftBatchId.value;
  const ok = await confirm.ask({
    title: editingId ? '保存草稿修改' : forceApproval ? '提交审批' : '确认保存草稿',
    message: forceApproval
      ? `${describeSend(event)}。此类通知不能直接发送；保存后不会立即发送，会进入审批待办。`
      : `${describeSend(event)}。保存后不会发送，可回到草稿箱继续处理。`,
    confirmText: forceApproval ? '提交审批' : editingId ? '保存修改' : '确认保存'
  });
  if (!ok) return;

  savingDraft.value = true;
  try {
    const { batch } = editingId
      ? await updateNoticeDraft(editingId, config, { forceApproval })
      : await saveNoticeDraft(config, { forceApproval });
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

const REPEAT_LABELS: Record<NoticeRepeatType, string> = {
  once: '一次性',
  daily: '每天',
  weekly: '每周',
  interval: '每隔'
};

/** 定时任务表格列数（与模板 colgroup 一致；空态跨列用动态绑定，沿用发送任务表的写法） */
const SCHEDULE_COLUMNS = 7;

const SCHEDULE_STATUS_META: Record<NoticeScheduleStatus, { label: string; tag: string }> = {
  active: { label: '进行中', tag: 'tag--ok' },
  pending_approval: { label: '待审批', tag: 'tag--info' },
  paused: { label: '已暂停', tag: 'tag--warn' },
  ended: { label: '已结束', tag: 'tag--off' }
};

function scheduleStatusMeta(status: NoticeScheduleStatus): { label: string; tag: string } {
  return SCHEDULE_STATUS_META[status] || { label: status, tag: 'tag--off' };
}

/** 用重复规则还原成一句人话，和创建表单的口径一致 */
function scheduleRuleText(schedule: NoticeSchedule): string {
  const rule = schedule.repeatRule || {};
  if (schedule.repeatType === 'once') {
    return schedule.nextRunAt ? formatTime(schedule.nextRunAt) : '指定时间';
  }
  if (schedule.repeatType === 'daily') {
    return `每天 ${(rule.times || []).join('、') || '09:00'}`;
  }
  if (schedule.repeatType === 'weekly') {
    const days = (rule.weekdays || []).map(d => '日一二三四五六'[d]).join('、');
    return `每周 ${days || '—'} ${(rule.times || []).join('、') || '09:00'}`;
  }
  return `每 ${rule.everyMinutes || 60} 分钟`;
}

function resetScheduleForm(): void {
  scheduleOpen.value = false;
  scheduleName.value = '';
  scheduleAt.value = '';
  scheduleRepeatType.value = 'once';
  scheduleTime.value = '09:00';
  scheduleWeekdays.value = [new Date().getDay()];
  scheduleEveryMinutes.value = 60;
  scheduleMaxRuns.value = null;
  scheduleEndAt.value = '';
}

/** 定时发送：一次性与循环都创建 schedule 计划，由调度器到点生成批次实例 */
async function submitSchedule(): Promise<void> {
  const repeatType = scheduleRepeatType.value;
  let scheduledAt: string | undefined;

  if (repeatType === 'once') {
    if (!scheduleAt.value) {
      toast.push('请选择发送时间', 'danger');
      return;
    }
    const when = new Date(scheduleAt.value);
    if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
      toast.push('请选择未来的发送时间', 'danger');
      return;
    }
    scheduledAt = when.toISOString();
  } else if (scheduleAt.value) {
    // 循环任务的「首次执行日期」可选；留空则由后端按规则算下一个匹配时间
    const when = new Date(scheduleAt.value);
    if (!Number.isNaN(when.getTime()) && when.getTime() > Date.now()) scheduledAt = when.toISOString();
  }

  const prepared = buildSendConfig();
  if (!prepared) return;
  const { config, event, useAllUsers } = prepared;

  const repeatRule =
    repeatType === 'daily'
      ? { timezoneOffset: 480, times: [scheduleTime.value || '09:00'] }
      : repeatType === 'weekly'
        ? { timezoneOffset: 480, times: [scheduleTime.value || '09:00'], weekdays: scheduleWeekdays.value }
        : repeatType === 'interval'
          ? { timezoneOffset: 480, everyMinutes: Math.max(1, Number(scheduleEveryMinutes.value) || 60) }
          : { timezoneOffset: 480 };

  const name = scheduleName.value.trim() || `${REPEAT_LABELS[repeatType]} · ${event?.label || config.eventCode}`;
  const ruleText =
    repeatType === 'once'
      ? scheduledAt ? formatTime(scheduledAt) : '指定时间'
      : repeatType === 'daily'
        ? `每天 ${scheduleTime.value || '09:00'}`
        : repeatType === 'weekly'
          ? `每周 ${scheduleWeekdays.value.map(d => '日一二三四五六'[d]).join('、')} ${scheduleTime.value || '09:00'}`
          : `每 ${scheduleEveryMinutes.value || 60} 分钟`;

  const ok = await confirm.ask({
    title: '确认创建定时任务',
    message: `${describeSend(event)}。${ruleText}${scheduleMaxRuns.value ? `，最多执行 ${scheduleMaxRuns.value} 次` : ''}${scheduleEndAt.value ? `，${formatTime(new Date(scheduleEndAt.value).toISOString())} 后结束` : ''}。${requiresApproval.value ? '该计划会先进入审批待办，通过后后续周期自动执行。' : '创建后按规则自动执行。'}`,
    confirmText: '创建任务',
    danger: useAllUsers || (sendForceAllowed.value && sendForcePopup.value)
  });
  if (!ok) return;

  scheduling.value = true;
  try {
    const { schedule } = await createNoticeSchedule({
      name,
      config,
      repeatType,
      repeatRule,
      scheduledAt,
      maxRuns: scheduleMaxRuns.value || undefined,
      endAt: scheduleEndAt.value ? new Date(scheduleEndAt.value).toISOString() : undefined
    });
    const text = `已创建定时任务「${schedule.name}」${schedule.nextRunAt ? `，下次执行 ${formatTime(schedule.nextRunAt)}` : ''}`;
    lastSendResult.value = { tone: 'ok', text };
    toast.push(text);
    resetScheduleForm();
    managementView.value = 'schedules';
    await Promise.all([loadSchedules(), loadBatches()]);
  } catch (err) {
    const text = err instanceof Error ? err.message : '创建定时任务失败';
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
      else if (settingsSubTab.value === 'routes') await loadEvents();
      else await loadGovernance();
    } else if (tab.value === 'create') {
      const jobs: Promise<unknown>[] = [];
      if (canSend.value) jobs.push(loadEvents(), loadBatches(), loadRecipients(), loadRecipientFilters(), loadNormalUserTotal());
      if (canTemplateRead.value || canTemplateWrite.value || canSend.value) jobs.push(loadTemplates());
      await Promise.all(jobs);
    } else if (tab.value === 'templates') await templateManagerRef.value?.refresh();
    else if (tab.value === 'management') {
      await Promise.all([...(canConfigRead.value ? [loadLogs(), loadStats()] : []), ...(canSend.value ? [loadBatches(), loadSchedules()] : [])]);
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

/** 新路由的默认渠道：取事件默认渠道与已接入渠道的交集，没有则取第一个已接入渠道 */
function defaultRouteChannels(event?: NoticeEvent | null): string[] {
  const implemented = eventChannels.value.filter(channel => channel.implemented).map(channel => channel.id);
  const preferred = (event?.defaultChannels || []).filter(id => implemented.includes(id));
  return preferred.length ? preferred : implemented.slice(0, 1);
}

/** 同步模板搜索框与当前选中的模板 */
function syncTemplateQuery(): void {
  const template = routeDialogTemplate.value;
  templateQuery.value = template ? `${template.name} · #${template.id}` : '';
}

/** 把事件定义字段填进路由弹窗；新增事件时给一组可编辑的空白 */
function fillRouteEventFields(event?: NoticeEvent | null, category?: string): void {
  Object.assign(routeForm, {
    code: event?.code || '',
    label: event?.label || '',
    category: event?.category || category || eventCategories.value[0] || '其他',
    trigger: event?.trigger || 'manual',
    tier: event?.tier || 'normal',
    sortOrder: Number(event?.sortOrder || 0),
    eventDescription: event?.description || '',
    eventEnabled: event?.enabled !== false,
    defaultChannels: asRouteList(event?.defaultChannels),
    userConfigurable: event?.userConfigurable !== false,
    personalChannelsAllowed: event?.personalChannelsAllowed === true,
    variables: (event?.variables || []).map(item => ({ ...item }))
  });
}

function addRoute(event: NoticeEvent): void {
  if (!eventChannels.value.some(channel => channel.implemented)) {
    toast.push('还没有已接入的渠道，请先在「渠道配置」里完成接入', 'danger');
    return;
  }
  if ((event.routes || []).length >= 50) {
    toast.push('单个事件最多 50 条路由', 'danger');
    return;
  }
  routeMode.value = 'route';
  routeOriginalCode.value = event.code;
  routeEditing.value = null;
  fillRouteEventFields(event);
  Object.assign(routeForm, {
    channels: defaultRouteChannels(event),
    languages: ['zh-CN'],
    description: '',
    templateId: '',
    routeEnabled: true,
    autoExecute: true,
    priority: 0
  });
  templatePickerOpen.value = false;
  syncTemplateQuery();
  routeDialogOpen.value = true;
}

/** 新建事件：与「添加路由」共用同一个弹窗，只是没有已存在的事件可回填 */
function addEvent(category?: string): void {
  if (!eventChannels.value.some(channel => channel.implemented)) {
    toast.push('还没有已接入的渠道，请先在「渠道配置」里完成接入', 'danger');
    return;
  }
  routeMode.value = 'event';
  routeOriginalCode.value = '';
  routeEditing.value = null;
  fillRouteEventFields(null, category);
  Object.assign(routeForm, {
    channels: defaultRouteChannels(),
    languages: ['zh-CN'],
    description: '',
    templateId: '',
    routeEnabled: true,
    autoExecute: true,
    priority: 0
  });
  templatePickerOpen.value = false;
  syncTemplateQuery();
  routeDialogOpen.value = true;
}

function editRoute(event: NoticeEvent, route: NoticeEventRoute, index: number): void {
  routeMode.value = 'route';
  routeOriginalCode.value = event.code;
  routeEditing.value = { eventCode: event.code, index };
  fillRouteEventFields(event);
  Object.assign(routeForm, {
    channels: asRouteList(route.channel),
    languages: asRouteList(route.language),
    description: route.description || '',
    templateId: route.templateId ?? '',
    routeEnabled: route.enabled !== false,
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

/**
 * 合并弹窗的保存：事件定义即时落库（支持自定义事件改码），路由仍走页面级「保存更改」。
 * 弹窗底栏已写明这一点，避免管理员以为关掉弹窗路由就生效了。
 */
async function saveRouteDialog(): Promise<void> {
  const code = routeForm.code.trim();
  if (!code) {
    toast.push('请填写事件码', 'danger');
    return;
  }
  if (routeBuiltinCodeChanged.value) {
    const ok = await confirm.ask({
      title: '确认修改内置事件码',
      message:
        '内置事件码绑定在业务代码里，改码后业务触发将不再命中此事件（路由与个人偏好会跟着迁移，历史投递日志保持原码）。确定继续吗？'
    });
    if (!ok) return;
  }
  if (!routeForm.label.trim()) {
    toast.push('请填写事件名称', 'danger');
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

  const previousCode = routeOriginalCode.value;
  const index = events.value.findIndex(item => item.code === (previousCode || code));
  const previous = index >= 0 ? events.value[index] : null;
  const routes = [...(previous?.routes || [])];
  if (!routeEditing.value && routes.length >= 50) {
    toast.push('单个事件最多 50 条路由', 'danger');
    return;
  }
  const overlap = (a: string[], b: string[]) => a.some(item => b.includes(item));
  const duplicateIndex = routes.findIndex((route, i) => {
    if (routeEditing.value?.eventCode === previousCode && routeEditing.value.index === i) return false;
    return overlap(asRouteList(route.channel), routeForm.channels) && overlap(asRouteList(route.language), routeForm.languages);
  });
  if (duplicateIndex >= 0) {
    toast.push('这些渠道与语言的组合已有路由，请编辑原有路由', 'danger');
    return;
  }
  const old = routeEditing.value?.eventCode === previousCode ? routes[routeEditing.value.index] : null;
  const route: NoticeEventRoute = {
    ...(old || {}),
    eventCode: code,
    channel: [...routeForm.channels],
    language: [...routeForm.languages],
    description: routeForm.description.trim(),
    templateId: routeForm.templateId === '' ? null : Number(routeForm.templateId),
    enabled: routeForm.routeEnabled,
    autoExecute: routeForm.autoExecute,
    priority: Number(routeForm.priority) || 0,
    conditions: old?.conditions ?? null
  };
  if (routeEditing.value?.eventCode === previousCode) routes.splice(routeEditing.value.index, 1, route);
  else routes.push(route);

  const payload: NoticeEventDefInput = {
    code,
    label: routeForm.label.trim(),
    description: routeForm.eventDescription || '',
    trigger: routeForm.trigger,
    category: (routeForm.category || '其他').trim(),
    tier: routeForm.tier,
    // 默认渠道设置项已从 UI 移除（路由优先，管理员不必再配兜底）；
    // 但仍随原值提交：后端靠它兜底「锁定事件无路由时的投递渠道」并生成个人偏好只读说明，
    // 若这里不传会被后端校验清空成 []，导致锁定事件一封都发不出去。
    defaultChannels: [...routeForm.defaultChannels],
    userConfigurable: routeForm.userConfigurable,
    personalChannelsAllowed: routeForm.personalChannelsAllowed,
    variables: routeForm.variables.filter(item => item.key?.trim()),
    enabled: routeForm.eventEnabled,
    sortOrder: Number(routeForm.sortOrder) || 0
  };

  savingRouteDialog.value = true;
  try {
    const saved = previousCode ? await updateNoticeEventDef(previousCode, payload) : await createNoticeEventDef(payload);
    const nextEvent: NoticeEvent = {
      code: saved.code,
      label: saved.label,
      description: saved.description || '',
      category: saved.category || '其他',
      trigger: saved.trigger,
      tier: saved.tier,
      defaultChannels: saved.defaultChannels || [],
      subscriptions: previous?.subscriptions || {},
      variables: saved.variables || [],
      enabled: saved.enabled !== false,
      sortOrder: Number(saved.sortOrder || 0),
      builtin: previous?.builtin === true,
      forcePopup: previous?.forcePopup,
      routes
    };
    if (index >= 0) events.value.splice(index, 1, nextEvent);
    else events.value.push(nextEvent);
    if (nextEvent.category && !eventCategories.value.includes(nextEvent.category)) {
      eventCategories.value.push(nextEvent.category);
    }
    // 改码后旧码留在脏集合里只会让「保存更改」空跑，顺手清掉
    if (previousCode && previousCode !== code) {
      const next = new Set(dirtyEvents.value);
      next.delete(previousCode);
      dirtyEvents.value = next;
    }
    markEventDirty(code);
    routeDialogOpen.value = false;
    toast.push(previousCode ? '事件已更新，路由请点「保存更改」写入' : '事件已创建，路由请点「保存更改」写入');
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '保存失败', 'danger');
  } finally {
    savingRouteDialog.value = false;
  }
}

function removeRoute(event: NoticeEvent, index: number): void {
  if (!event.routes) return;
  event.routes.splice(index, 1);
  markEventDirty(event.code);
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
    // 模板管理页用的是 useNoticeConfig 的共享 templates，本页是自己的 ref：
    // 切回新建通知必须重载，否则刚在模板管理页建的模板看不到、选不了
    if (canTemplateRead.value || canTemplateWrite.value || canSend.value) void loadTemplates();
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
      void loadStats();
    }
    if (canSend.value) {
      void loadBatches();
      void loadSchedules();
    }
  } else if (canManageConfig.value) {
    if (settingsSubTab.value === 'channels') { void loadChannels(); void loadConfig(activeChannel.value); }
    else if (settingsSubTab.value === 'routes') void loadEvents();
    else { void loadEvents(); void loadGovernance(); }
  }
});

watch(settingsSubTab, key => {
  if (!canManageConfig.value) return;
  if (key === 'channels') { void loadChannels(); void loadConfig(activeChannel.value); }
  else if (key === 'routes') void loadEvents();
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
          <button v-if="canConfigUpdate" class="btn btn--primary btn--sm" type="button" @click="addEvent()">
            <Plus :size="14" aria-hidden="true" /> 增加事件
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
            <col style="width: 8%" />
            <col style="width: 9%" />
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
              <th>优先级</th>
              <th class="col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="group in groupedEvents" :key="group.category">
              <!-- 分类头只折叠显示；每条路由仍是独立行，不合并数据 -->
              <tr class="notice-category notice-category--toggle" @click="toggleEventGroup(group.category)">
                <td colspan="11">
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
                    <td>
                      <span class="notice-route-languages">
                        <span
                          v-for="lang in asRouteList(route.language)"
                          :key="lang"
                          class="notice-route-lang"
                          :title="`${languageChip(lang).label} · ${lang}`"
                        >{{ languageChip(lang).short }}</span>
                      </span>
                    </td>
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
                    <td class="notice-route-priority">{{ route.priority || 0 }}</td>
                    <td class="col-actions notice-route-ops">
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
                    <td class="notice-route-priority">—</td>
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
              <td colspan="11" class="table-empty-cell">
                <div class="table-empty">
                  <FileText :size="24" aria-hidden="true" />
                  <p class="table-empty__title">事件清单为空</p>
                  <span class="table-empty__sub">点右上角「增加事件」新建事件并配一条路由，或检查后端服务是否正常</span>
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
                    <span>编辑路径：设置 → 事件路由 → 点事件行的「编辑」；修改需要通知配置权限。</span>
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
              <div class="send-card__head-actions">
                <button
                  v-if="canConfigRead"
                  class="btn btn--sm"
                  type="button"
                  title="从人群包选择接收人"
                  @click="openAudiencePicker"
                >
                  <Users :size="13" aria-hidden="true" /> 人群包
                </button>
                <button
                  v-if="audienceUserIds.length"
                  class="btn btn--sm"
                  type="button"
                  title="清除从人群包带入的收件人"
                  @click="audienceUserIds = []"
                >
                  清除人群包（{{ audienceUserIds.length }}）
                </button>
              </div>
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
                  <div v-if="sendVarFields.length || payloadMode === 'json'" class="send-segment send-segment--mini" role="group" aria-label="变量填写方式">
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
                  <div v-if="sendVariables.length === 0" class="send-variable-empty">
                    <div class="send-variable-empty__icon"><CheckCircle2 :size="18" aria-hidden="true" /></div>
                    <div class="send-variable-empty__text">
                      <strong>无需填写业务参数</strong>
                      <span>{{ previewTemplate ? '接收人的姓名、邮箱、注册应用等资料由系统按人自动填入。' : '当前事件未匹配模板，可在 JSON 高级模式手动补充业务参数。' }}</span>
                    </div>
                    <button v-if="payloadMode === 'form'" class="send-variable-empty__link" type="button" @click="setPayloadMode('json')">
                      手动填 JSON <ArrowRight :size="13" aria-hidden="true" />
                    </button>
                  </div>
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
              <div class="send-option-tile">
                <div class="send-option-tile__head">
                  <ImagePlus :size="17" aria-hidden="true" />
                  <span class="send-option-tile__title">图片</span>
                  <span class="send-option-tile__meta">选填 · 最多 6 张</span>
                </div>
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
                <span class="send-option-tile__hint">{{ imageHint }}</span>
              </div>

              <div class="send-option-tile">
                <div class="send-option-tile__head">
                  <MousePointerClick :size="17" aria-hidden="true" />
                  <span class="send-option-tile__title">卡片按钮</span>
                  <span class="send-option-tile__meta">选填 · 最多 8 个</span>
                </div>
                <div v-for="(item, i) in sendCardActions" :key="i" class="send-card-action">
                  <input v-model="item.label" class="input" type="text" maxlength="24" placeholder="按钮文字，例如：去处理" />
                  <input
                    v-model="item.url"
                    class="input"
                    type="text"
                    placeholder="链接：https://… 或站内 /path（带登录态）"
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
                <span class="send-option-tile__hint">站内消息与强弹通知都会展示；站内 /path 跳转自动带登录态</span>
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
            <button v-if="!requiresApproval" class="btn" type="button" :disabled="sendBlocked || savingDraft" @click="submitDraft(false)">{{ draftBatchId ? '保存草稿' : '存为草稿' }}</button>
            <button class="btn" type="button" :disabled="sendBlocked" @click="scheduleOpen = !scheduleOpen"><CalendarClock :size="15" /> 定时发送</button>
            <button class="btn btn--primary" type="button" :disabled="sendBlocked || scheduling || savingDraft" @click="submitSend">
              <Send :size="15" /> {{ isHighImpactNotice ? '提交审批' : sending ? '发送中…' : '确认发送' }}
            </button>
          </template>
        </div>
      </footer>
    </section>

    <!-- 定时发送：点击「定时发送」弹窗设置（放在 section 外部，避免被 .panel 的 overflow:hidden 裁掉） -->
    <div v-if="scheduleOpen" class="modal-mask" v-mask-close="() => (scheduleOpen = false)">
      <div class="modal modal--md" role="dialog" aria-modal="true" aria-label="定时发送设置">
        <header class="modal__head">
          <div>
            <span class="modal__title">安排定时 / 循环发送</span>
            <p class="mg-batch-modal__sub">任务创建后到点自动生成发送批次，复用同一套投递与回执链路</p>
          </div>
          <button class="btn btn--ghost btn--icon" type="button" aria-label="关闭" @click="scheduleOpen = false"><X :size="18" /></button>
        </header>
        <div class="modal__body">
          <div class="send-schedule__grid">
            <label class="field">
              <span class="field__label">任务名称</span>
              <input v-model="scheduleName" class="input" type="text" maxlength="64" placeholder="留空则按事件与规则自动生成" />
            </label>
            <label class="field">
              <span class="field__label">重复方式</span>
              <select v-model="scheduleRepeatType" class="select">
                <option v-for="(label, key) in REPEAT_LABELS" :key="key" :value="key">{{ key === 'once' ? '单次发送' : label + '发送' }}</option>
              </select>
            </label>
            <label v-if="scheduleRepeatType === 'once'" class="field">
              <span class="field__label">发送时间</span>
              <input v-model="scheduleAt" class="input" type="datetime-local" />
            </label>
            <template v-else>
              <label v-if="scheduleRepeatType === 'daily' || scheduleRepeatType === 'weekly'" class="field">
                <span class="field__label">执行时间</span>
                <input v-model="scheduleTime" class="input" type="time" />
              </label>
              <div v-if="scheduleRepeatType === 'weekly'" class="field send-schedule__weekdays">
                <span class="field__label">每周星期</span>
                <div class="notice-chip-row">
                  <button v-for="(label, day) in ['日', '一', '二', '三', '四', '五', '六']" :key="day" type="button"
                    :class="['notice-chip', { 'is-on': scheduleWeekdays.includes(Number(day)) }]"
                    @click="toggleScheduleWeekday(Number(day))">{{ label }}</button>
                </div>
              </div>
              <label v-if="scheduleRepeatType === 'interval'" class="field">
                <span class="field__label">间隔（分钟）</span>
                <input v-model.number="scheduleEveryMinutes" class="input" type="number" min="1" />
              </label>
            </template>
            <label class="field">
              <span class="field__label">最多执行次数</span>
              <input v-model.number="scheduleMaxRuns" class="input" type="number" min="1" placeholder="不限" />
            </label>
            <label class="field">
              <span class="field__label">结束日期（可选）</span>
              <input v-model="scheduleEndAt" class="input" type="datetime-local" />
            </label>
          </div>
        </div>
        <footer class="modal__foot">
          <span class="field__hint">{{ requiresApproval ? '该计划先进入审批，通过后后续周期自动执行' : '创建后按规则自动执行，可在定时任务列表暂停或结束' }}</span>
          <div class="mg-modal-head__actions">
            <button class="btn" type="button" @click="scheduleOpen = false">取消</button>
            <button class="btn btn--primary" type="button" :disabled="sendBlocked || scheduling" @click="submitSchedule">
              {{ scheduling ? '创建中…' : '创建任务' }}
            </button>
          </div>
        </footer>
      </div>
    </div>

    <!-- 发送管理：任务表与投递明细分层；点击批次进入二级详情 -->
    <section v-if="tab === 'management'" class="mg-workspace">
      <header class="mg-switcher">
        <div class="mg-switcher__tabs" role="tablist" aria-label="发送管理视图">
          <button type="button" role="tab" :aria-selected="managementView === 'tasks'"
            :class="{ 'is-on': managementView === 'tasks' }" @click="managementView = 'tasks'">
            <ClipboardCheck :size="15" /> 发送任务 <b>{{ batchTotal }}</b>
          </button>
          <button v-if="canSend" type="button" role="tab" :aria-selected="managementView === 'schedules'"
            :class="{ 'is-on': managementView === 'schedules' }" @click="switchManagementView('schedules')">
            <CalendarClock :size="15" /> 定时任务 <b>{{ scheduleTotal }}</b>
          </button>
          <button v-if="canConfigRead" type="button" role="tab" :aria-selected="managementView === 'logs'"
            :class="{ 'is-on': managementView === 'logs' }" @click="switchManagementView('logs')">
            <FileText :size="15" /> 投递明细 <b>{{ logTotal }}</b>
          </button>
        </div>
        <span class="mg-switcher__hint">{{ managementView === 'tasks'
          ? '点击批次查看完整详情，再决定重发、撤回或回执'
          : managementView === 'schedules'
            ? '一次配置循环执行；点任务查看历次生成的批次'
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
                <col style="width: 13%" />
                <col style="width: 10%" />
                <col style="width: 18%" />
                <col style="width: 12%" />
                <col style="width: 13%" />
                <col style="width: 18%" />
                <col style="width: 16%" />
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
                  <th>发送人</th>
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
                  <td :title="batch.createdByEmail || batch.createdByUid || ''">
                    <strong class="mg-task-event">{{ batch.createdByEmail || batch.createdByName || '系统触发' }}</strong>
                    <span class="mg-task-sub">{{ batch.createdByEmail && batch.createdByName ? batch.createdByName : '' }}</span>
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

      <!-- 二级视图：定时任务（循环计划；首次审批通过后自动执行） -->
      <div v-else-if="managementView === 'schedules' && canSend" id="notice-schedule-view" class="mg-stack">
        <section class="mg-panel">
          <header class="mg-panel__head mg-panel__head--wrap">
            <div class="mg-panel__title">
              <span class="mg-panel__eyebrow">定时任务</span>
              <h3>循环发送计划</h3>
              <p>共 {{ scheduleTotal }} 个计划；首次审批通过后按规则自动执行，点任务查看历次生成的批次</p>
            </div>
            <div class="filterbar__actions">
              <select v-model="scheduleStatusFilter" class="select notice-filter" aria-label="按计划状态筛选" @change="resetSchedulePage">
                <option value="">全部状态</option>
                <option v-for="(meta, key) in SCHEDULE_STATUS_META" :key="key" :value="key">{{ meta.label }}</option>
              </select>
              <select v-model="scheduleRepeatFilter" class="select notice-filter" aria-label="按重复方式筛选" @change="resetSchedulePage">
                <option value="">全部重复方式</option>
                <option v-for="(label, key) in REPEAT_LABELS" :key="key" :value="key">{{ key === 'once' ? '单次发送' : label + '发送' }}</option>
              </select>
            </div>
          </header>
          <div class="table-wrap">
            <table class="table table--plain-head mg-table">
              <colgroup>
                <col style="width: 18%" />
                <col style="width: 12%" />
                <col style="width: 10%" />
                <col style="width: 16%" />
                <col style="width: 12%" />
                <col style="width: 12%" />
                <col style="width: 20%" />
              </colgroup>
              <thead>
                <tr>
                  <th>任务 / 事件</th>
                  <th>发送人</th>
                  <th>状态</th>
                  <th>重复规则</th>
                  <th>下次执行</th>
                  <th>已执行 / 最近</th>
                  <th class="col-actions">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="schedule in schedules" :key="schedule.id" class="mg-task-row">
                  <td>
                    <strong class="mg-task-event">{{ schedule.name }}</strong>
                    <span class="mg-task-sub">{{ eventLabel(schedule.eventCode) }}</span>
                  </td>
                  <td :title="schedule.createdByEmail || schedule.createdByUid || ''">
                    <strong class="mg-task-event">{{ schedule.createdByEmail || schedule.createdByName || '系统触发' }}</strong>
                    <span class="mg-task-sub">{{ schedule.createdByEmail && schedule.createdByName ? schedule.createdByName : '' }}</span>
                  </td>
                  <td>
                    <span :class="['tag', scheduleStatusMeta(schedule.status).tag]">{{ scheduleStatusMeta(schedule.status).label }}</span>
                    <span v-if="schedule.approvalStatus === 'pending'" class="mg-task-sub">待审批</span>
                  </td>
                  <td>{{ scheduleRuleText(schedule) }}</td>
                  <td class="mono">{{ schedule.nextRunAt ? formatTime(schedule.nextRunAt) : '—' }}</td>
                  <td>
                    <span class="mg-task-sub">{{ schedule.runCount }} 次 · {{ schedule.maxRuns ? `上限 ${schedule.maxRuns}` : '不限' }}</span>
                    <span class="mg-task-sub">{{ schedule.lastRunAt ? formatTime(schedule.lastRunAt) : '尚未执行' }}</span>
                  </td>
                  <td class="col-actions">
                    <button class="mg-row-action" type="button" @click="openScheduleDetail(schedule.id)">详情</button>
                    <template v-if="schedule.status === 'pending_approval' && canApprove">
                      <button class="mg-row-action" type="button" @click="doScheduleAction(schedule, 'approve')">通过</button>
                      <button class="mg-row-action" type="button" @click="rejectSchedule(schedule)">驳回</button>
                    </template>
                    <button v-if="schedule.status === 'active'" class="mg-row-action" type="button" @click="doScheduleAction(schedule, 'pause')">暂停</button>
                    <button v-if="schedule.status === 'paused'" class="mg-row-action" type="button" @click="doScheduleAction(schedule, 'resume')">恢复</button>
                    <button v-if="schedule.status === 'active' || schedule.status === 'paused'" class="mg-row-action" type="button" @click="doScheduleAction(schedule, 'end')">结束</button>
                  </td>
                </tr>
                <tr v-if="!schedulesLoading && schedules.length === 0">
                  <td :colspan="SCHEDULE_COLUMNS" class="table-empty-cell">
                    <div class="table-empty">
                      <CalendarClock :size="24" aria-hidden="true" />
                      <p class="table-empty__title">还没有定时任务</p>
                      <span class="table-empty__sub">在「新建通知」里配置定时或循环规则，计划会出现在这里</span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <footer class="notice-pager">
            <span class="notice-note">第 {{ schedulePage }} / {{ schedulePages }} 页</span>
            <div class="notice-pager__actions">
              <button class="btn btn--sm" type="button" :disabled="schedulePage <= 1 || schedulesLoading" @click="gotoSchedulePage(schedulePage - 1)">上一页</button>
              <button class="btn btn--sm" type="button" :disabled="schedulePage >= schedulePages || schedulesLoading" @click="gotoSchedulePage(schedulePage + 1)">下一页</button>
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
                <option value="">全部来源（默认）</option>
                <option value="manual">手动发送</option>
                <option value="auto">自动发送</option>
                <option value="module" disabled>业务模块（暂未接入）</option>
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

          <p class="mg-stats__note">统计口径：近 {{ statsDays }} 天 · 全部来源，不随下方筛选变化；明细按当前筛选逐条展示</p>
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

          <div v-if="logTotal > 1000" class="notice-log-warning">
            <AlertTriangle :size="15" aria-hidden="true" />
            <span>当前范围共 <strong>{{ logTotal }}</strong> 条投递记录，深翻页会明显变慢。建议缩小时间窗、按渠道/事件筛选，或从「发送任务」按批次下钻；导出只含当前页。</span>
          </div>

          <div class="table-wrap">
            <table class="table table--plain-head mg-table">
              <colgroup>
                <col style="width: 12%" />
                <col style="width: 12%" />
                <col style="width: 8%" />
                <col style="width: 15%" />
                <col style="width: 12%" />
                <col style="width: 8%" />
                <col style="width: 9%" />
                <col style="width: 24%" />
              </colgroup>
              <thead>
                <tr>
                  <th><button class="th-sort" type="button" @click="toggleLogSort('createdAt')">时间{{ logSortBy === 'createdAt' ? (logSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}</button></th>
                  <th><button class="th-sort" type="button" @click="toggleLogSort('eventCode')">事件{{ logSortBy === 'eventCode' ? (logSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}</button></th>
                  <th><button class="th-sort" type="button" @click="toggleLogSort('channel')">渠道{{ logSortBy === 'channel' ? (logSortOrder === 'asc' ? ' ↑' : ' ↓') : '' }}</button></th>
                  <th>接收人</th>
                  <th>发送人</th>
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
                  <td :title="log.senderEmail || log.senderUid || ''">
                    <strong class="mg-task-event">{{ log.senderEmail || log.senderName || '系统触发' }}</strong>
                    <span class="mg-task-sub">{{ log.senderEmail && log.senderName ? log.senderName : '' }}</span>
                  </td>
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
            <span class="notice-note">共 {{ logTotal }} 条 · 第 {{ logPage }} / {{ logPages }} 页</span>
            <div class="notice-pager__actions">
              <button class="btn btn--sm" type="button" :disabled="logPage <= 1 || logsLoading" @click="gotoLogPage(logPage - 1)">上一页</button>
              <button class="btn btn--sm" type="button" :disabled="logPage >= logPages || logsLoading" @click="gotoLogPage(logPage + 1)">下一页</button>
            </div>
          </footer>
        </section>
      </div>

      <!-- 批次二级详情：居中弹窗，与全局弹窗规范对齐 -->
      <!-- 定时任务详情：计划定义 + 该计划生成的历次批次 -->
      <div v-if="selectedSchedule" class="modal-mask" v-mask-close="closeScheduleDetail">
        <div class="modal modal--lg mg-batch-modal" role="dialog" aria-modal="true" :aria-label="`定时任务 ${selectedSchedule.name} 详情`">
          <header class="modal__head">
            <div>
              <span class="modal__title">{{ selectedSchedule.name }}</span>
              <p class="mg-batch-modal__sub">{{ eventLabel(selectedSchedule.eventCode) }} · 创建于 {{ formatTime(selectedSchedule.createdAt) }}</p>
            </div>
            <div class="mg-modal-head__actions">
              <span :class="['tag', scheduleStatusMeta(selectedSchedule.status).tag]">{{ scheduleStatusMeta(selectedSchedule.status).label }}</span>
              <button class="btn btn--ghost btn--icon" type="button" aria-label="关闭详情" @click="closeScheduleDetail"><X :size="18" /></button>
            </div>
          </header>
          <div class="modal__body">
            <p v-if="scheduleDetailLoading" class="notice-state">正在加载计划详情…</p>
            <template v-else>
              <div class="mg-batch-facts">
                <div><span>重复规则</span><strong>{{ scheduleRuleText(selectedSchedule) }}</strong></div>
                <div><span>下次执行</span><strong class="mono">{{ selectedSchedule.nextRunAt ? formatTime(selectedSchedule.nextRunAt) : '—' }}</strong></div>
                <div><span>最近执行</span><strong class="mono">{{ selectedSchedule.lastRunAt ? formatTime(selectedSchedule.lastRunAt) : '—' }}</strong></div>
                <div><span>执行次数</span><strong>{{ selectedSchedule.runCount }} / {{ selectedSchedule.maxRuns || '不限' }}</strong></div>
                <div><span>结束日期</span><strong>{{ selectedSchedule.endAt ? formatTime(selectedSchedule.endAt) : '不限' }}</strong></div>
                <div><span>审批状态</span><strong>{{ selectedSchedule.approvalStatus === 'approved' ? '已通过（后续免审）' : selectedSchedule.approvalStatus === 'pending' ? '待审批' : selectedSchedule.approvalStatus === 'rejected' ? '已驳回' : '无需审批' }}</strong></div>
                <div><span>发送渠道</span><strong>{{ channelLabels(selectedSchedule.config.channels || []) || '按事件路由' }}</strong></div>
                <div><span>接收范围</span><strong>{{ selectedSchedule.config.allUsers ? '全体正常用户' : `${selectedSchedule.config.userIds?.length || 0} 位指定用户` }}</strong></div>
              </div>
              <h4 class="mg-batch-section-title">历次生成的批次</h4>
              <p v-if="scheduleDetailBatches.length === 0" class="send-picker__empty">该计划还没有生成过批次</p>
              <div v-else class="table-wrap">
                <table class="table table--plain-head">
                  <thead>
                    <tr><th>批次</th><th>状态</th><th>计划时间</th><th>成功 / 失败</th><th></th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="batch in scheduleDetailBatches" :key="batch.id">
                      <td class="mono">#{{ batch.id }}</td>
                      <td><span :class="['tag', batchStatusMeta(batch.status).tag]">{{ batchStatusMeta(batch.status).label }}</span></td>
                      <td class="mono">{{ batch.scheduledAt ? formatTime(batch.scheduledAt) : '即时' }}</td>
                      <td>{{ batch.summary.sent }} / {{ batch.summary.failed }}</td>
                      <td><button class="linkbtn linkbtn--cell" type="button" @click="closeScheduleDetail(); tab = 'management'; managementView = 'tasks'; openBatchDetail(batch)">查看</button></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </div>
          <footer class="modal__foot">
            <template v-if="!scheduleDetailLoading">
              <button v-if="selectedSchedule.status === 'pending_approval' && canApprove" class="btn btn--primary" type="button" @click="doScheduleAction(selectedSchedule, 'approve')">通过并启用</button>
              <button v-if="selectedSchedule.status === 'pending_approval' && canApprove" class="btn" type="button" @click="rejectSchedule(selectedSchedule)">驳回</button>
              <button v-if="selectedSchedule.status === 'active'" class="btn" type="button" @click="doScheduleAction(selectedSchedule, 'pause')">暂停</button>
              <button v-if="selectedSchedule.status === 'paused'" class="btn btn--primary" type="button" @click="doScheduleAction(selectedSchedule, 'resume')">恢复</button>
              <button v-if="selectedSchedule.status === 'active' || selectedSchedule.status === 'paused'" class="btn" type="button" @click="doScheduleAction(selectedSchedule, 'end')">结束</button>
              <button v-if="selectedSchedule.status === 'ended' || selectedSchedule.status === 'paused'" class="btn btn--primary" type="button" @click="doRestartSchedule(selectedSchedule)">再次开启</button>
              <button v-if="selectedSchedule.status !== 'pending_approval'" class="btn" type="button" @click="openScheduleEdit(selectedSchedule)">编辑规则</button>
            </template>
            <button class="btn" type="button" @click="closeScheduleDetail">关闭</button>
          </footer>
        </div>
      </div>

      <!-- 定时任务编辑：只改调度规则，不动 config / 接收人 -->
      <div v-if="scheduleEditOpen" class="modal-mask" v-mask-close="() => (scheduleEditOpen = false)">
        <div class="modal modal--md" role="dialog" aria-modal="true" aria-label="编辑定时任务规则">
          <header class="modal__head">
            <div>
              <span class="modal__title">编辑定时任务</span>
              <p class="mg-batch-modal__sub">调整执行时间与上限，不改接收人和内容</p>
            </div>
            <button class="btn btn--ghost btn--icon" type="button" aria-label="关闭" @click="scheduleEditOpen = false"><X :size="18" /></button>
          </header>
          <div class="modal__body">
            <div class="send-schedule__grid">
              <label class="field">
                <span class="field__label">任务名称</span>
                <input v-model="editName" class="input" type="text" maxlength="64" />
              </label>
              <label class="field">
                <span class="field__label">重复方式</span>
                <select v-model="editRepeatType" class="select">
                  <option v-for="(label, key) in REPEAT_LABELS" :key="key" :value="key">{{ key === 'once' ? '单次发送' : label + '发送' }}</option>
                </select>
              </label>
              <label v-if="editRepeatType === 'once'" class="field">
                <span class="field__label">发送时间</span>
                <input v-model="editAt" class="input" type="datetime-local" />
              </label>
              <template v-else>
                <label v-if="editRepeatType === 'daily' || editRepeatType === 'weekly'" class="field">
                  <span class="field__label">执行时间</span>
                  <input v-model="editTime" class="input" type="time" />
                </label>
                <div v-if="editRepeatType === 'weekly'" class="field send-schedule__weekdays">
                  <span class="field__label">每周星期</span>
                  <div class="notice-chip-row">
                    <button v-for="(label, day) in ['日', '一', '二', '三', '四', '五', '六']" :key="day" type="button"
                      :class="['notice-chip', { 'is-on': editWeekdays.includes(Number(day)) }]"
                      @click="toggleEditWeekday(Number(day))">{{ label }}</button>
                  </div>
                </div>
                <label v-if="editRepeatType === 'interval'" class="field">
                  <span class="field__label">间隔（分钟）</span>
                  <input v-model.number="editEveryMinutes" class="input" type="number" min="1" />
                </label>
              </template>
              <label class="field">
                <span class="field__label">最多执行次数</span>
                <input v-model.number="editMaxRuns" class="input" type="number" min="1" placeholder="不限" />
              </label>
              <label class="field">
                <span class="field__label">结束日期（可选）</span>
                <input v-model="editEndAt" class="input" type="datetime-local" />
              </label>
            </div>
            <p class="notice-note">保存后按新规则重新排期；历史执行次数保留，点「再次开启」才会清零。</p>
          </div>
          <footer class="modal__foot">
            <button class="btn" type="button" @click="scheduleEditOpen = false">取消</button>
            <button class="btn btn--primary" type="button" :disabled="scheduleSaving" @click="submitScheduleEdit">
              {{ scheduleSaving ? '保存中…' : '保存修改' }}
            </button>
          </footer>
        </div>
      </div>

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
              <div><span>操作人</span><strong :title="selectedBatch.createdByEmail || selectedBatch.createdByUid || ''">{{ selectedBatch.createdByEmail || selectedBatch.createdByName || '系统触发' }}</strong></div>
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
          <div>
            <span class="modal__title">{{ routeMode === 'event' ? '新建事件' : (routeEditing ? '编辑事件与路由' : '新增路由') }}</span>
            <p class="notice-route-dialog__sub">同一处维护「这是什么事件」和「发给谁、发哪封内容」；事件定义支持修改</p>
          </div>
          <button class="btn btn--ghost btn--icon" type="button" aria-label="关闭" @click="routeDialogOpen = false"><X :size="17" /></button>
        </header>
        <div class="modal__body notice-route-dialog__body">
          <div class="notice-route-form-grid">
            <label class="field">
              <span class="field__label">事件码 <b>*</b></span>
              <input v-model="routeForm.code" class="input" type="text" placeholder="例如 order.paid" />
              <span v-if="routeBuiltinCodeChanged" class="field__hint" style="color: var(--mauth-danger)">
                内置事件码由业务钩子绑定，改码后业务事件将不再触发本事件；请确认已同步修改业务代码。
              </span>
              <span v-else class="field__hint">改码时路由与个人偏好会一起迁移；历史投递日志保持原码。</span>
            </label>
            <label class="field">
              <span class="field__label">事件名称 <b>*</b></span>
              <input v-model="routeForm.label" class="input" type="text" placeholder="例如 订单支付成功" />
            </label>
            <label class="field">
              <span class="field__label">分类</span>
              <input v-model="routeForm.category" class="input" type="text" list="notice-event-category-options" placeholder="系统类" />
              <datalist id="notice-event-category-options">
                <option v-for="category in eventCategories" :key="category" :value="category" />
              </datalist>
            </label>
            <label class="field">
              <span class="field__label">触发方式</span>
              <select v-model="routeForm.trigger" class="input">
                <option value="manual">手动发送（可作为发送码）</option>
                <option value="auto">业务自动触发</option>
              </select>
            </label>
            <label class="field">
              <span class="field__label">送达等级</span>
              <select v-model="routeForm.tier" class="input">
                <option v-for="(label, value) in NOTICE_TIER_LABELS" :key="value" :value="value">{{ label }}</option>
              </select>
            </label>
            <label class="field">
              <span class="field__label">排序</span>
              <input v-model.number="routeForm.sortOrder" class="input" type="number" />
            </label>
            <label class="field notice-route-field--full">
              <span class="field__label">事件说明<small class="notice-route-field__tip">描述事件本身；下方「路由备注」只描述这一条规则</small></span>
              <input v-model="routeForm.eventDescription" class="input" type="text" />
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
                  />
                  <component :is="channelIcon(channel.id)" :size="13" aria-hidden="true" />
                  <span>{{ channel.label }}</span>
                </label>
              </div>
              <span v-if="routeForm.userConfigurable === false" class="field__hint">个人不可在偏好里修改；管理员可在此配置任意已接入渠道。</span>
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
              <span class="field__label">路由备注<small class="notice-route-field__tip">只描述这一条规则；事件说明在上方维护</small></span>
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

          <section class="notice-route-dialog__section notice-route-payload">
            <div class="notice-route-dialog__section-head">
              <div><strong>事件数据契约</strong><small>{{ routeDialogContract.hint }}</small></div>
              <span class="tag tag--info">{{ routeDialogContract.source }}</span>
            </div>
            <div v-if="routeDialogContract.variables.length" class="notice-route-payload__list">
              <span v-for="variable in routeDialogContract.variables" :key="variable.key">
                <strong>{{ variable.label || variable.key }}</strong><code>{{ variable.key }}</code>
                <em v-if="variable.required">必填</em><small v-if="variable.example">例如 {{ variable.example }}</small>
              </span>
            </div>
            <p v-else class="notice-route-fallback-note">当前{{ routeDialogContract.fromTemplate ? '模板' : '事件' }}未声明变量；模板里的变量占位符不会自动替换。</p>
          </section>

          <section class="notice-route-dialog__section">
            <div class="notice-route-dialog__section-head">
              <div><strong>事件变量契约</strong><small>声明本事件可提供哪些变量（供模板引用），本身不提供值</small></div>
              <button class="btn btn--sm" type="button" @click="addRouteVariable"><Plus :size="13" aria-hidden="true" /> 添加变量</button>
            </div>
            <div class="table-wrap">
              <table class="table">
                <thead><tr><th>变量名</th><th>显示名</th><th>说明</th><th>示例</th><th></th></tr></thead>
                <tbody>
                  <tr v-for="(variable, index) in routeForm.variables" :key="index">
                    <td><input v-model="variable.key" class="input" type="text" placeholder="username" /></td>
                    <td><input v-model="variable.label" class="input" type="text" placeholder="用户名" /></td>
                    <td><input v-model="variable.description" class="input" type="text" /></td>
                    <td><input v-model="variable.example" class="input" type="text" /></td>
                    <td><button class="btn btn--sm" type="button" title="移除变量" @click="removeRouteVariable(index)"><Trash2 :size="13" aria-hidden="true" /></button></td>
                  </tr>
                  <tr v-if="!routeForm.variables.length">
                    <td :colspan="EVENT_VAR_COLUMNS" class="table-empty-cell">暂无变量；手动发送的事件可以不声明</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="notice-route-fallback-note">
              契约只声明 key，不提供值：用户资料类（username、email、createdAt 等）由系统按收件人自动补齐；
              事件参数类（如 reason、ip、app）必须由业务钩子或发送人显式传入，未传值的占位符会让模板渲染报错、整批发送失败。
            </p>
          </section>

          <div class="notice-route-options">
            <label><input v-model="routeForm.eventEnabled" type="checkbox" /> 启用此事件（关闭后从清单移除，业务触发仍保留）</label>
            <label><input v-model="routeForm.routeEnabled" type="checkbox" /> 启用此路由</label>
            <label><input v-model="routeForm.autoExecute" type="checkbox" /> 事件触发时自动发送</label>
            <label class="notice-check">
              <input v-model="routeForm.userConfigurable" type="checkbox" />
              个人可在偏好里修改（个人类必达事件请取消勾选）
            </label>
            <label class="notice-check">
              <input v-model="routeForm.personalChannelsAllowed" type="checkbox" />
              允许个人渠道替换默认投递
            </label>
          </div>
        </div>
        <footer class="modal__foot notice-route-dialog__foot">
          <span>事件定义即时保存；路由请点路由页右上角「保存更改」写入。</span>
          <div>
            <button v-if="routeMode === 'route' && routeDialogEvent" class="btn btn--danger" type="button" @click="deleteEventDef(routeForm.code, routeForm.label, routeDialogEvent.builtin === true)">删除事件</button>
            <button class="btn" type="button" @click="routeDialogOpen = false">取消</button>
            <button class="btn btn--primary" type="button" :disabled="savingRouteDialog" @click="saveRouteDialog">
              {{ savingRouteDialog ? '保存中…' : routeMode === 'event' ? '创建事件并加入路由' : routeEditing ? '保存路由' : '加入路由' }}
            </button>
          </div>
        </footer>
      </div>
    </div>

    <!-- 新建通知→接收人：人群包选择弹窗（选包后原地带入，不跳页） -->
    <div v-if="audiencePickerOpen" class="modal-mask" v-mask-close="() => (audiencePickerOpen = false)">
      <div class="modal modal--lg mg-batch-modal" role="dialog" aria-modal="true" aria-label="从人群包选择接收人">
        <header class="modal__head">
          <div>
            <span class="modal__title">从人群包选择接收人</span>
            <p class="mg-batch-modal__sub">人群包按当前用户状态实时解析；带入后与手选用户合并去重</p>
          </div>
          <button class="btn btn--ghost btn--icon" type="button" aria-label="关闭" @click="audiencePickerOpen = false"><X :size="17" /></button>
        </header>
        <div class="modal__body">
          <p v-if="audiencePickerLoading" class="notice-state">正在加载人群包…</p>
          <template v-else>
            <p v-if="!audiences.length" class="send-picker__empty">
              还没有人群包，请到「通知设置 → 发送治理」先创建一个
            </p>
            <div v-else class="table-wrap">
              <table class="table table--plain-head">
                <thead>
                  <tr><th>名称</th><th>筛选条件</th><th>说明</th><th class="col-actions">操作</th></tr>
                </thead>
                <tbody>
                  <tr v-for="audience in audiences" :key="audience.id">
                    <td class="notice-route-template">{{ audience.name }}</td>
                    <td class="notice-event__desc">{{ describeAudienceFilter(audience) }}</td>
                    <td class="notice-event__desc">{{ audience.description || '—' }}</td>
                    <td class="col-actions">
                      <button
                        class="btn btn--sm btn--primary"
                        type="button"
                        :disabled="applyingAudienceId !== null"
                        @click="pickAudience(audience)"
                      >
                        {{ applyingAudienceId === audience.id ? '解析中…' : '带入' }}
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </div>
        <footer class="modal__foot">
          <span class="notice-note">指定用户单次最多 200 人；超出请改用「全员」或分批发送</span>
          <button class="btn" type="button" @click="audiencePickerOpen = false">关闭</button>
        </footer>
      </div>
    </div>

    <!-- 人群包：保存筛选条件，不保存名单快照 -->
    <div v-if="audienceDialog" class="modal-mask" v-mask-close="() => (audienceDialog = false)">
      <div class="modal modal--md" role="dialog" aria-modal="true" aria-label="编辑人群包">
        <header class="modal__head">
          <span class="modal__title">{{ editingAudienceId ? '编辑人群包' : '新建人群包' }}</span>
          <div class="mg-modal-head__actions">
            <span class="notice-note">保存的是筛选条件；每次使用按当前用户状态重新解析</span>
            <button class="btn btn--ghost btn--icon" type="button" aria-label="关闭详情" @click="audienceDialog = false"><X :size="18" /></button>
          </div>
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
              <label class="field__label">部门</label>
              <select v-model.number="audienceForm.filter.deptId" class="input">
                <option :value="null">不限部门</option>
                <option v-for="dept in audienceDeptOptions" :key="dept.id" :value="dept.id">{{ dept.label }}</option>
              </select>
            </div>
            <div class="field">
              <label class="field__label">角色</label>
              <select v-model.number="audienceForm.filter.roleId" class="input">
                <option :value="null">不限角色</option>
                <option v-for="role in audienceOptions.roles" :key="role.id" :value="role.id">{{ role.name }}</option>
              </select>
            </div>
          </div>
          <div class="notice-channel-checks">
            <label class="notice-check">
              <input v-model="audienceForm.filter.allUsers" type="checkbox" />
              全员（状态正常的所有用户；勾选后忽略上面的部门/角色/关键词）
            </label>
          </div>
          <div class="notice-audience-preview">
            <button class="btn btn--sm" type="button" :disabled="audiencePreviewLoading" @click="previewAudience">
              {{ audiencePreviewLoading ? '预览中…' : '预览命中人数' }}
            </button>
            <span v-if="audiencePreviewTotal !== null" class="notice-audience-preview__result">
              当前条件命中 <strong>{{ audiencePreviewTotal }}</strong> 人
            </span>
            <span v-else class="notice-note">按当前条件实时查询，不会保存名单</span>
          </div>
          <p class="notice-note">这里保存的是可复用的筛选条件（部门 / 角色 / 关键词），不是固定名单；固定几个具体用户请在发送页直接勾选。</p>
        </div>
        <footer class="modal__foot">
          <button class="btn" type="button" @click="audienceDialog = false">取消</button>
          <button class="btn btn--primary" type="button" @click="saveAudience">保存</button>
        </footer>
      </div>
    </div>

      <!-- 批次投递明细：从批次弹窗点进来，展示这一条的逐路投递结果 -->
      <div v-if="batchLogs.open" class="modal-mask" v-mask-close="closeBatchLogs">
        <div class="modal modal--lg receipt-modal" role="dialog" aria-modal="true" :aria-label="`批次 ${batchLogs.batchId} 投递明细`">
          <header class="modal__head">
            <span class="modal__title">批次 #{{ batchLogs.batchId }} · 投递明细</span>
            <div class="mg-modal-head__actions">
              <span class="notice-note">共 {{ batchLogs.total }} 条记录</span>
              <button class="btn btn--ghost btn--icon" type="button" aria-label="关闭详情" @click="closeBatchLogs"><X :size="18" /></button>
            </div>
          </header>
          <div class="modal__body">
            <p v-if="batchLogs.loading" class="notice-state">正在加载投递明细…</p>
            <template v-else>
              <p v-if="batchLogs.rows.length === 0" class="send-picker__empty">该批次还没有投递记录</p>
              <div v-else class="table-wrap">
                <table class="table table--plain-head">
                  <thead>
                    <tr>
                      <th>时间</th>
                      <th>事件</th>
                      <th>渠道</th>
                      <th>接收目标</th>
                      <th>发送人</th>
                      <th>状态</th>
                      <th>错误</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in batchLogs.rows" :key="row.id">
                      <td class="mono">{{ formatTime(row.createdAt) }}</td>
                      <td>{{ row.eventLabel || eventLabel(row.eventCode) }}</td>
                      <td>{{ row.channelLabel || row.channel }}</td>
                      <td class="mono" :title="row.userUid || ''">{{ row.username || row.target || row.userUid || '—' }}</td>
                      <td :title="row.senderEmail || row.senderUid || ''">
                        <strong class="mg-task-event">{{ row.senderEmail || row.senderName || '系统触发' }}</strong>
                        <span class="mg-task-sub">{{ row.senderEmail && row.senderName ? row.senderName : '' }}</span>
                      </td>
                      <td><span :class="['tag', row.status === 'sent' ? 'tag--ok' : 'tag--off']">{{ row.status === 'sent' ? '成功' : '失败' }}</span></td>
                      <td class="notice-log__error" :title="row.error || ''">{{ row.error || '—' }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </div>
          <footer class="modal__foot notice-pager">
            <span class="notice-note">第 {{ batchLogs.page }} / {{ batchLogPages }} 页</span>
            <div class="notice-pager__actions">
              <button class="btn btn--sm" type="button" :disabled="batchLogs.page <= 1 || batchLogs.loading" @click="gotoBatchLogPage(batchLogs.page - 1)">上一页</button>
              <button class="btn btn--sm" type="button" :disabled="batchLogs.page >= batchLogPages || batchLogs.loading" @click="gotoBatchLogPage(batchLogs.page + 1)">下一页</button>
              <button class="btn btn--sm" type="button" @click="closeBatchLogs">关闭</button>
            </div>
          </footer>
        </div>
      </div>

      <!-- 批次回执：谁读了、什么时候读到、强弹有没有确认 -->
      <div v-if="receipt.open" class="modal-mask" v-mask-close="closeReceipt">
      <div class="modal modal--lg receipt-modal" role="dialog" aria-modal="true" aria-label="批次回执">
        <header class="modal__head">
          <span class="modal__title">批次 {{ receipt.batchId }} · 送达回执</span>
          <div class="mg-modal-head__actions">
            <span class="notice-note">共 {{ receipt.total }} 人 · 已读 {{ receipt.readCount }} 人</span>
            <button class="btn btn--ghost btn--icon" type="button" aria-label="关闭详情" @click="closeReceipt"><X :size="18" /></button>
          </div>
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
                  <tr v-for="row in receipt.rows" :key="row.userUid || row.username">
                    <td>{{ row.username || '未知用户' }}{{ row.userUid ? ` (${row.userUid})` : '' }}</td>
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
  justify-content: space-between;
  gap: 10px;
  margin: 14px 0 8px;
  font-weight: 600;
}
.notice-audience-preview {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}
.notice-audience-preview__result {
  font-size: 13px;
  color: var(--mauth-text-mid);
}
.notice-audience-preview__result strong {
  color: var(--mauth-accent);
  font-size: 16px;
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
/* 语言列同样只显示短码 chip，悬浮看全称；与渠道 chip 同一套视觉，避免撑宽表格 */
.notice-route-languages { display: inline-flex; align-items: center; gap: 3px; }
.notice-route-lang {
  display: inline-flex; align-items: center; justify-content: center;
  height: 21px; min-width: 21px; padding-inline: 3px; border-radius: 6px;
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface); color: var(--mauth-text-mid);
  font-size: 9.5px; font-weight: 600; letter-spacing: .2px;
  cursor: help;
}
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

/* 接收人卡片头部的操作按钮组（人群包 / 清除人群包），推到右侧并排 */
.send-card__head-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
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
.send-optional-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.send-optional-grid > .send-option-tile { min-width: 0; margin: 0; }

/* 无业务参数时的紧凑空状态：一行说明清楚，不再空出一大块 */
.send-variable-empty {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 4px;
  padding: 12px 16px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface-2, rgba(148, 163, 184, 0.08));
}
.send-variable-empty__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: rgba(16, 185, 129, 0.14);
  color: #059669;
}
.send-variable-empty__text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.send-variable-empty__text strong { font-size: 13px; font-weight: 650; color: var(--mauth-text); }
.send-variable-empty__text span { font-size: 12px; color: var(--mauth-text-muted, #64748b); line-height: 1.5; }
.send-variable-empty__link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--mauth-primary, #2563eb);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  padding: 6px 8px;
  border-radius: 6px;
}
.send-variable-empty__link:hover { background: var(--mauth-primary-soft, rgba(37, 99, 235, 0.1)); }

/* 图片 / 卡片按钮：卡片式分组，图标 + 标题 + 元信息一目了然 */
.send-option-tile {
  padding: 14px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface-2, rgba(148, 163, 184, 0.06));
}
.send-option-tile__head { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
.send-option-tile__head svg { flex: 0 0 auto; color: var(--mauth-primary, #2563eb); }
.send-option-tile__title { font-size: 13px; font-weight: 650; color: var(--mauth-text); }
.send-option-tile__meta { margin-left: auto; font-size: 11px; color: var(--mauth-text-faint, #94a3b8); }
.send-option-tile__hint { display: block; margin-top: 8px; font-size: 11.5px; color: var(--mauth-text-muted, #94a3b8); line-height: 1.5; }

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

/* 定时发送：输入面板贴着底栏上方，展开即用；一次性与循环共用一份表单 */
.send-schedule {
  display: grid;
  gap: 12px;
  padding: 14px 18px;
  border-top: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-surface-2) 35%, var(--mauth-surface));
}
.send-schedule__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.send-schedule__head > div { display: grid; gap: 3px; }
.send-schedule__title { font-size: 13px; }
.send-schedule__grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px 14px; }
.send-schedule__grid .field { display: grid; gap: 5px; min-width: 0; }
.send-schedule__grid .input, .send-schedule__grid .select { width: 100%; }
.send-schedule__weekdays { grid-column: span 2; }
.send-schedule__foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.notice-chip-row { display: flex; flex-wrap: wrap; gap: 5px; }
.notice-chip {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 26px; border: 1px solid var(--mauth-border); border-radius: 7px;
  background: var(--mauth-surface); color: var(--mauth-text-mid); font-size: 12px; cursor: pointer;
}
.notice-chip:hover { border-color: var(--mauth-primary); }
.notice-chip.is-on { border-color: var(--mauth-primary); background: color-mix(in srgb, var(--mauth-primary) 14%, var(--mauth-surface)); color: var(--mauth-primary); font-weight: 600; }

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
.mg-stats__note { margin: 0 0 7px; color: var(--mauth-text-soft); font-size: 11px; }
.notice-log-warning {
  display: flex; align-items: flex-start; gap: 7px;
  margin: 10px 0; padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--mauth-warning, #996600) 38%, var(--mauth-border));
  border-radius: 10px;
  background: color-mix(in srgb, var(--mauth-warning, #996600) 8%, var(--mauth-surface));
  color: var(--mauth-text-mid); font-size: 11.5px; line-height: 1.55;
}
.notice-log-warning svg { flex: none; margin-top: 2px; color: var(--mauth-warning, #996600); }
.notice-log-warning strong { color: var(--mauth-text-strong); font-weight: 600; }
.mg-stats .notice-stat {
  border: 1px solid color-mix(in srgb, #fff 52%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-surface) 76%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 42%, transparent), var(--e1);
  backdrop-filter: blur(10px);
}
.mg-batch-chip, .notice-batch-chip { color: var(--mauth-primary); }
/* 全局 .modal__head 没有 space-between：所有弹窗的关闭图标按钮显式推到最右 */
.modal__head > .btn--icon { margin-left: auto; }
/* 弹窗头部右侧：状态/记录数与关闭按钮成组，保证 X 始终在最右（与批次详情弹窗一致） */
.mg-modal-head__actions { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; margin-left: auto; }

/* 批次详情弹窗：复用全局 modal，珍珠玻璃拟态只做外观，不碰宽度/动画 */
.mg-batch-modal {
  background:
    radial-gradient(120% 55% at 100% 0%, color-mix(in srgb, var(--mauth-primary) 9%, transparent), transparent 62%),
    var(--mauth-modal-bg, var(--mauth-surface));
  box-shadow: var(--e3), inset 0 1px 0 color-mix(in srgb, #fff 48%, transparent);
}
.mg-batch-modal__sub { margin: 3px 0 0; color: var(--mauth-text-soft); font-size: 11.5px; }
/* 定时任务详情：复用批次事实网格视觉 */
.mg-batch-facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px; overflow: hidden; border: 1px solid color-mix(in srgb, #fff 55%, var(--mauth-border)); border-radius: 13px; background: color-mix(in srgb, var(--mauth-border) 55%, transparent); }
.mg-batch-facts > div { display: grid; gap: 5px; min-width: 0; padding: 11px 13px; background: color-mix(in srgb, var(--mauth-surface) 88%, transparent); }
.mg-batch-facts span { color: var(--mauth-text-faint); font-size: 10.5px; }
.mg-batch-facts strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; font-weight: 600; }
.mg-batch-section-title { margin: 14px 0 8px; color: var(--mauth-text-soft); font-size: 12px; font-weight: 600; }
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

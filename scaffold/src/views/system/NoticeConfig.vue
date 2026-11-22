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
import { FileText, MailCheck, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-vue-next';
import AppSwitch from '@/components/ui/AppSwitch.vue';
import { useMaskDismiss } from '@/composables/useMaskDismiss';
import { useToastStore } from '@/stores/toast';
import { useConfirmStore } from '@/stores/confirm';
import {
  createNoticeTemplate,
  getNoticeChannelConfig,
  getNoticeChannels,
  getNoticeEvents,
  listNoticeLogs,
  listNoticeSendRecipients,
  sendNotice,
  listNoticeTemplates,
  removeNoticeTemplate,
  saveNoticeChannelConfig,
  saveNoticeEventSubscriptions,
  testNoticeEmail,
  updateNoticeTemplate,
  NOTICE_TIER_LABELS
} from '@/api/notice-center';
import type {
  NoticeChannel,
  NoticeEvent,
  NoticeLogRow,
  NoticeRecipient,
  NoticeTier,
  NoticeTemplate,
  NoticeTemplateInput
} from '@/api/notice-center';

type TabKey = 'channels' | 'templates' | 'events' | 'send' | 'logs';

const toast = useToastStore();
const confirm = useConfirmStore();

/** 页签：顺序即配置顺序 */
const tabs: Array<{ key: TabKey; label: string }> = [
  { key: 'channels', label: '渠道配置' },
  { key: 'templates', label: '模板' },
  { key: 'events', label: '事件订阅' },
  { key: 'send', label: '发送' },
  { key: 'logs', label: '发送记录' }
];
const tab = ref<TabKey>('channels');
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

/* ── 模板 ─────────────────────────────────────────────────── */

const templates = ref<NoticeTemplate[]>([]);
const templateFilter = ref('');
const templateDialog = ref(false);
/* 遮罩关闭要防"按住输入框拖到弹窗外"误关（见 useMaskDismiss 注释） */
const templateMask = useMaskDismiss(() => (templateDialog.value = false));
const editingTemplateId = ref<number | null>(null);
const templateForm = reactive({
  code: '',
  name: '',
  channel: 'email',
  subject: '',
  body: '',
  variablesText: '',
  enabled: true
});

/* ── 事件订阅 ─────────────────────────────────────────────── */

const events = ref<NoticeEvent[]>([]);

/** 分类顺序（与后端常量一致；未知分类排最后） */
const CATEGORY_ORDER = ['用户个人类', '系统类', '管理员公告'];

/** 按「分类 → 事件」两级分组：矩阵加分类条，事件多起来以后不再是一条长列表 */
const groupedEvents = computed(() => {
  const groups = new Map<string, NoticeEvent[]>();
  for (const event of events.value) {
    const key = event.category || '其他';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(event);
  }
  const order = [...CATEGORY_ORDER, ...[...groups.keys()].filter(k => !CATEGORY_ORDER.includes(k))];
  return order.filter(k => groups.has(k)).map(category => ({ category, events: groups.get(category)! }));
});

/* ── 手动发送 ─────────────────────────────────────────────── */
const sendEventCode = ref('');
/** 接收人范围：all = 全员（状态正常用户）/ pick = 指定用户 */
const sendScope = ref<'all' | 'pick'>('pick');
const sendPayloadText = ref('{}');
const sendForcePopup = ref(false);
const sending = ref(false);
/** 指定模板：'' = 自动按事件码 + 渠道匹配；数字 = 手选任一启用模板（编码无硬性要求） */
const sendTemplateId = ref<number | ''>('');

/* ── 用户选择器（对接用户列表，支持搜索、翻页、多选） ── */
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

async function loadRecipients(): Promise<void> {
  recipientLoading.value = true;
  try {
    const res = await listNoticeSendRecipients({
      keyword: recipientKeywordApplied.value,
      pageNum: recipientPage.value,
      pageSize: RECIPIENT_PAGE_SIZE
    });
    recipientRows.value = res.rows;
    recipientTotal.value = res.total;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '用户列表加载失败');
  } finally {
    recipientLoading.value = false;
  }
}

function searchRecipients(): void {
  recipientKeywordApplied.value = recipientKeyword.value.trim();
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

/** 是否为本页当前过滤结果里已勾选的行 */
const recipientPages = computed(() => Math.max(1, Math.ceil(recipientTotal.value / RECIPIENT_PAGE_SIZE)));
/** 允许强制弹窗的事件（后端白名单随事件清单下发） */
const forcePopupEvents = computed(() => events.value.filter(event => event.forcePopup));
const sendEvent = computed(() => events.value.find(event => event.code === sendEventCode.value) || null);
const sendForceAllowed = computed(() => Boolean(sendEvent.value?.forcePopup));

/**
 * 编码约定只服务于「自动」投递：code = 事件码 或 事件码.渠道。
 * 手选模板时不校验编码 —— 命名成 test / user.create 的模板也必须能发出去，
 * 否则发送页会出现"有模板却选不到"的死胡同。
 */
function isRecommendedTemplate(template: NoticeTemplate): boolean {
  const code = sendEventCode.value;
  return Boolean(code) && (template.code === code || template.code === `${code}.${template.channel}`);
}

/** 「发哪一封」候选：全部启用模板，匹配当前事件的排前面（仅作推荐标记） */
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

/** 强弹写入的是站内消息；选了非站内模板就不让勾，避免"以为弹了其实没弹" */
const popupBlockedByTemplate = computed(() =>
  Boolean(sendTemplateChosen.value && sendTemplateChosen.value.channel !== 'inapp')
);

/** payload 输入的动态提示：选了模板就把变量名列出来 */
const sendPayloadHint = computed(() => {
  const chosen = sendTemplateChosen.value;
  if (chosen) {
    const vars = Array.isArray(chosen.variables) ? chosen.variables : [];
    return `模板「${chosen.name}」（${chosen.code}）的变量：${vars.length ? vars.join('、') : '无'}；只投递「${channelLabel(chosen.channel)}」渠道，不受订阅/用户开关影响（普通事件的免打扰仍生效）`;
  }
  return '自动模式：按每个接收人的有效渠道匹配模板（编码 = 事件码 或 事件码.渠道），缺失时用兜底正文';
});
const eventChannels = ref<Array<{ id: string; label: string; implemented: boolean }>>([]);
const dirtyEvents = ref<Set<string>>(new Set());
const savingEvents = ref(false);

/* ── 发送记录 ─────────────────────────────────────────────── */

const logs = ref<NoticeLogRow[]>([]);
const logTotal = ref(0);
const logStatus = ref<'' | 'sent' | 'failed'>('');
const logPage = ref(1);
const LOG_PAGE_SIZE = 20;
const logsLoading = ref(false);

/** 日志总页数（空集时仍是 1，避免"第 0 / 0 页"） */
const logPages = computed(() => Math.max(1, Math.ceil(logTotal.value / LOG_PAGE_SIZE)));

/** 时间显示（后端给 ISO，转本地格式；解析失败原样返回） */
function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', { hour12: false });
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
    const res = await listNoticeTemplates(channel || undefined);
    templates.value = res.rows;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '模板加载失败');
  }
}

/** 事件清单 + 全局订阅 */
async function loadEvents(): Promise<void> {
  try {
    const res = await getNoticeEvents();
    events.value = res.events;
    eventChannels.value = res.channels;
    dirtyEvents.value = new Set();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '事件加载失败');
  }
}

/** 发送记录 */
async function loadLogs(): Promise<void> {
  logsLoading.value = true;
  try {
    const res = await listNoticeLogs({
      status: logStatus.value === '' ? undefined : logStatus.value,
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

/** 手动发送：全员 / 指定用户两种范围，调 send 接口 */
async function submitSend(): Promise<void> {
  if (!sendEventCode.value) {
    toast.push('请选择事件');
    return;
  }
  const useAllUsers = sendScope.value === 'all';
  if (!useAllUsers && selectedUsers.value.length === 0) {
    toast.push('请从用户列表选择至少一位接收人，或切换为「全员」');
    return;
  }
  if (!useAllUsers && selectedUsers.value.length > 200) {
    toast.push('指定用户单次最多 200 人；再多请改用「全员」或分批发送');
    return;
  }

  let payload: Record<string, unknown> = {};
  const raw = sendPayloadText.value.trim();
  if (raw) {
    try {
      payload = JSON.parse(raw);
    } catch {
      toast.push('变量 payload 不是合法 JSON');
      return;
    }
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      toast.push('变量 payload 必须是 JSON 对象');
      return;
    }
  }

  sending.value = true;
  try {
    const summary = await sendNotice({
      eventCode: sendEventCode.value,
      userIds: useAllUsers ? [] : selectedUsers.value.map(user => user.id),
      payload,
      forcePopup: sendForceAllowed.value && sendForcePopup.value,
      allUsers: useAllUsers,
      templateId: typeof sendTemplateId.value === 'number' ? sendTemplateId.value : null
    });
    toast.push(
      summary.error
        ? `发送失败：${summary.error}`
        : `已受理：共 ${summary.total} 人，成功 ${summary.sent}，失败 ${summary.failed}，跳过 ${summary.skipped}`
    );
    void loadLogs();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '发送失败');
  } finally {
    sending.value = false;
  }
}

/** 当前页签刷新 */
async function refreshCurrent(): Promise<void> {
  refreshing.value = true;
  try {
    if (tab.value === 'channels') await Promise.all([loadChannels(true), loadConfig(activeChannel.value)]);
    else if (tab.value === 'templates') await loadTemplates(templateFilter.value);
    else if (tab.value === 'events') await loadEvents();
    else if (tab.value === 'send')
      await Promise.all([loadEvents(), loadTemplates(), recipientRows.value.length === 0 ? loadRecipients() : Promise.resolve()]);
    else await loadLogs();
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

/** 打开新建 */
function openCreateTemplate(): void {
  if (events.value.length === 0) void loadEvents();
  editingTemplateId.value = null;
  Object.assign(templateForm, {
    code: '',
    name: '',
    channel: activeChannel.value,
    subject: '',
    body: '',
    variablesText: '',
    enabled: true
  });
  templateDialog.value = true;
}

/** 打开编辑 */
function openEditTemplate(template: NoticeTemplate): void {
  editingTemplateId.value = template.id;
  Object.assign(templateForm, {
    code: template.code,
    name: template.name,
    channel: template.channel,
    subject: template.subject || '',
    body: template.body,
    variablesText: (template.variables || []).join(', '),
    enabled: template.enabled
  });
  templateDialog.value = true;
}

/** 变量输入（逗号/空格/中文逗号分隔） → 数组 */
function parseVariables(): string[] {
  return [
    ...new Set(
      templateForm.variablesText
        .split(/[,\s，]+/)
        .map(item => item.trim())
        .filter(Boolean)
    )
  ];
}

/** 保存模板 */
async function submitTemplate(): Promise<void> {
  if (!templateForm.code.trim() || !templateForm.name.trim()) {
    toast.push('编码与名称都要填');
    return;
  }
  if (!templateForm.body.trim()) {
    toast.push('正文不能为空');
    return;
  }

  const payload: NoticeTemplateInput = {
    code: templateForm.code.trim(),
    name: templateForm.name.trim(),
    channel: templateForm.channel,
    subject: templateForm.subject.trim() || null,
    body: templateForm.body,
    variables: parseVariables(),
    enabled: templateForm.enabled
  };

  try {
    if (editingTemplateId.value) {
      await updateNoticeTemplate(editingTemplateId.value, payload);
      toast.push('模板已保存');
    } else {
      await createNoticeTemplate(payload);
      toast.push('模板已创建');
    }
    templateDialog.value = false;
    await loadTemplates(templateFilter.value);
  } catch (err) {
    // 变量未声明等校验错误由后端给出可直接展示的中文消息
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

/** 切换某事件的渠道默认值（只标脏，点保存才落库） */
function toggleEvent(event: NoticeEvent, channel: string, value: boolean): void {
  event.subscriptions[channel] = value;
  const next = new Set(dirtyEvents.value);
  next.add(event.code);
  dirtyEvents.value = next;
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
      const updated = await saveNoticeEventSubscriptions(code, { ...event.subscriptions });
      const index = events.value.findIndex(item => item.code === code);
      if (index >= 0) events.value[index] = { ...events.value[index], subscriptions: updated.subscriptions };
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

/** 状态筛选变化：回到第一页再查 */
function resetLogPage(): void {
  logPage.value = 1;
  void loadLogs();
}

/** 翻页 */
function gotoLogPage(page: number): void {
  const target = Math.min(Math.max(page, 1), logPages.value);
  if (target === logPage.value) return;
  logPage.value = target;
  void loadLogs();
}

/* ── 生命周期 ─────────────────────────────────────────────── */

watch(tab, key => {
  if (key === 'templates') {
    void loadTemplates(templateFilter.value);
    if (events.value.length === 0) void loadEvents();
  } else if (key === 'events') void loadEvents();
  else if (key === 'send') {
    if (events.value.length === 0) void loadEvents();
    void loadTemplates();
    if (recipientRows.value.length === 0) void loadRecipients();
  } else if (key === 'logs') void loadLogs();
  else void loadConfig(activeChannel.value);
});

/* 换事件 = 换投递策略，清掉上一次手选的模板；模板仍是完整的启用列表 */
watch(sendEventCode, () => {
  sendTemplateId.value = '';
});

/* 手选了非站内模板时，强弹没有载体（只写站内消息），自动取消勾选 */
watch(popupBlockedByTemplate, blocked => {
  if (blocked) sendForcePopup.value = false;
});

onMounted(async () => {
  try {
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

    <!-- 模板 -->
    <section v-else-if="tab === 'templates'" class="panel">
      <header class="panel__head">
        <span class="panel__title">模板</span>
        <span class="notice-note">
          编码只在「自动」投递时用于匹配事件（事件码 或 事件码.渠道）；发送页可手选任意启用模板，命名不匹配也能发
        </span>
        <div class="filterbar__actions">
          <select v-model="templateFilter" class="select notice-filter" @change="loadTemplates(templateFilter)">
            <option value="">全部渠道</option>
            <option v-for="channel in channels" :key="channel.id" :value="channel.id">{{ channel.label }}</option>
          </select>
          <button class="btn btn--primary btn--sm" type="button" @click="openCreateTemplate">
            <Plus :size="15" /> 新建模板
          </button>
        </div>
      </header>

      <div class="table-wrap">
        <table class="table table--plain-head">
          <colgroup>
            <col style="width: 22%" />
            <col style="width: 18%" />
            <col style="width: 12%" />
            <col style="width: 10%" />
            <col style="width: 24%" />
            <col style="width: 14%" />
          </colgroup>
          <thead>
            <tr>
              <th>编码</th>
              <th>名称</th>
              <th>渠道</th>
              <th>状态</th>
              <th>变量</th>
              <th class="col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="template in templates" :key="template.id">
              <td class="mono" :title="template.code">{{ template.code }}</td>
              <td :title="template.name">{{ template.name }}</td>
              <td>{{ channelLabel(template.channel) }}</td>
              <td>
                <span :class="['tag', template.enabled ? 'tag--ok' : 'tag--off']">
                  {{ template.enabled ? '启用' : '停用' }}
                </span>
              </td>
              <td :title="(template.variables || []).join(', ')">
                {{ (template.variables || []).join(', ') || '—' }}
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
                  <span class="table-empty__sub">自动投递按「事件编码 + 渠道」匹配；手动发送可在发送页直接选任意启用模板</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 事件订阅 -->
    <section v-else-if="tab === 'events'" class="panel">
      <header class="panel__head">
        <span class="panel__title">事件默认订阅</span>
        <span class="notice-note">这里是「用户没设置过」时的默认值；个人设置优先。标记「必达 / 强制弹窗」的事件不受个人偏好与免打扰限制</span>
        <div class="filterbar__actions">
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
            <col style="width: 22%" />
            <col v-for="channel in eventChannels" :key="channel.id" style="width: 9%" />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th>事件</th>
              <th v-for="channel in eventChannels" :key="channel.id">
                {{ channel.label }}
                <span v-if="!channel.implemented" class="tag tag--off notice-tag-inline">待接入</span>
              </th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="group in groupedEvents" :key="group.category">
              <!-- 分类头：跨全部列的分组条 -->
              <tr class="notice-category">
                <td :colspan="eventChannels.length + 2">{{ group.category }}</td>
              </tr>
              <tr v-for="event in group.events" :key="event.code">
                <td>
                  <span class="notice-event__label">{{ event.label }}</span>
                  <span class="mono notice-event__code">{{ event.code }}</span>
                  <span v-if="event.tier && event.tier !== 'normal'" class="tag notice-tier" :class="`notice-tier--${event.tier}`">
                    {{ NOTICE_TIER_LABELS[event.tier] }}
                  </span>
                </td>
                <td v-for="channel in eventChannels" :key="channel.id">
                  <AppSwitch
                    :model-value="Boolean(event.subscriptions[channel.id])"
                    :title="event.tier !== 'normal' ? '必达 / 强制弹窗事件：这里的开关决定默认渠道，用户本人不可关闭' : undefined"
                    :label="`${event.label} / ${channel.label}`"
                    @update:model-value="value => toggleEvent(event, channel.id, value)"
                  />
                </td>
                <td class="notice-event__desc" :title="event.description">{{ event.description }}</td>
              </tr>
            </template>
            <tr v-if="events.length === 0">
              <td :colspan="eventChannels.length + 2" class="table-empty-cell">
                <div class="table-empty">
                  <FileText :size="24" aria-hidden="true" />
                  <p class="table-empty__title">事件清单为空</p>
                  <span class="table-empty__sub"
                    >事件由代码常量声明（src/app/notice/constants.js），请检查后端是否已更新</span
                  >
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 手动发送 -->
    <section v-else-if="tab === 'send'" class="panel">
      <header class="panel__head">
        <span class="panel__title">发送</span>
        <span class="panel__sub">按事件 + 接收人手动触发一次投递；投递结果在「发送记录」页签查</span>
      </header>

      <div class="send-form">
        <div class="field">
          <span class="field__label">事件</span>
          <select v-model="sendEventCode" class="input">
            <option value="" disabled>选择要触发的事件</option>
            <option v-for="event in events" :key="event.code" :value="event.code">
              {{ event.label }}（{{ event.code }}）
            </option>
          </select>
          <span v-if="sendEvent" class="field__hint">{{ sendEvent.description }}</span>
        </div>

        <div class="field">
          <span class="field__label">模板（发哪一封）</span>
          <select v-model="sendTemplateId" class="input" :disabled="!sendEvent">
            <option value="">自动（按事件码 + 渠道匹配，缺失用兜底正文）</option>
            <optgroup v-if="recommendedTemplates.length" label="推荐：编码匹配当前事件">
              <option v-for="tpl in recommendedTemplates" :key="tpl.id" :value="tpl.id">
                {{ channelLabel(tpl.channel) }} · {{ tpl.name }}（{{ tpl.code }}）
              </option>
            </optgroup>
            <optgroup v-if="otherTemplates.length" label="其他启用模板（同样可手选）">
              <option v-for="tpl in otherTemplates" :key="tpl.id" :value="tpl.id">
                {{ channelLabel(tpl.channel) }} · {{ tpl.name }}（{{ tpl.code }}）
              </option>
            </optgroup>
          </select>
          <span v-if="sendTemplates.length === 0" class="field__hint">
            还没有启用中的模板——保持「自动」会使用兜底正文；先去「模板」页签新建
          </span>
          <span v-else class="field__hint">
            手选任意模板都有效：只发该模板的渠道、用它渲染，不受订阅和用户开关影响；「推荐」只是编码约定，不是限制
          </span>
          <span v-if="popupBlockedByTemplate" class="field__hint notice-warn">
            强弹只写在站内消息上：当前模板是{{ channelLabel(sendTemplateChosen?.channel || '') }}渠道，已自动取消勾选
          </span>
        </div>

        <div class="field field--span2">
          <span class="field__label">接收人</span>
          <div class="send-scope">
            <label class="send-scope__item">
              <input v-model="sendScope" type="radio" value="pick" />
              <span>指定用户</span>
            </label>
            <label class="send-scope__item">
              <input v-model="sendScope" type="radio" value="all" />
              <span>全员</span>
            </label>
          </div>

          <!-- 全员：一次投递给全部状态正常的用户 -->
          <p v-if="sendScope === 'all'" class="send-hint">
            发给全部状态正常（未冻结、未注销）的用户；普通事件仍受接收人的个人偏好与免打扰约束，
            必达 / 强制弹窗事件例外。
          </p>

          <!-- 指定用户：搜索 + 勾选 + 已选回显 -->
          <template v-else>
            <div class="send-picker__bar">
              <input
                v-model="recipientKeyword"
                class="input send-picker__search"
                type="text"
                placeholder="搜索用户名或邮箱后回车"
                @keydown.enter="searchRecipients"
              />
              <button class="btn btn--ghost btn--sm" type="button" @click="searchRecipients">查询</button>
              <button
                v-if="selectedUsers.length"
                class="btn btn--ghost btn--sm"
                type="button"
                @click="clearSelected"
              >
                清空已选（{{ selectedUsers.length }}）
              </button>
            </div>

            <div v-if="selectedUsers.length" class="send-chips">
              <span v-for="user in selectedUsers" :key="user.id" class="send-chip">
                {{ user.username }}（{{ user.id }}）
                <button type="button" class="send-chip__x" aria-label="移除" @click="removeSelected(user)">×</button>
              </span>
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
              <p v-if="!recipientLoading && recipientRows.length === 0" class="send-picker__empty">
                没有匹配的用户：换个关键词，或清空搜索条件后查询
              </p>
            </div>

            <footer class="send-picker__foot">
              <span class="prefs-note">共 {{ recipientTotal }} 位用户 · 第 {{ recipientPage }} / {{ recipientPages }} 页 · 已选 {{ selectedUsers.length }} / 200</span>
              <div class="send-picker__pager">
                <button class="btn btn--ghost btn--sm" type="button" :disabled="recipientPage <= 1" @click="gotoRecipientPage(recipientPage - 1)">上一页</button>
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

        <div class="field">
          <span class="field__label">模板变量 payload</span>
          <textarea
            v-model="sendPayloadText"
            class="input mono"
            rows="4"
            placeholder='JSON 对象，如 { "reason": "系统维护" }；键要与此事件模板里声明的变量一致'
          ></textarea>
          <span class="field__hint">{{ sendPayloadHint }}</span>
        </div>

        <div v-if="sendEvent" class="field">
          <span class="field__label">强制弹窗</span>
          <label v-if="sendForceAllowed" class="send-check" :class="{ 'is-disabled': popupBlockedByTemplate }">
            <input v-model="sendForcePopup" type="checkbox" :disabled="popupBlockedByTemplate" />
            <span>接收人下次回到页面时全屏弹出，必须点「我知道了」才能继续</span>
          </label>
          <span v-if="!sendForceAllowed" class="field__hint">
            该事件不在强制弹窗白名单内（仅 system.alert / admin.announcement 可用）
          </span>
          <span v-else-if="popupBlockedByTemplate" class="field__hint">
            手选的模板不是站内渠道，强弹不走邮件/其他渠道；选站内模板或切回「自动」即可
          </span>
        </div>

        <div class="send-submit">
          <button class="btn btn--primary" type="button" :disabled="sending" @click="submitSend">
            {{ sending ? '发送中…' : '发送' }}
          </button>
        </div>
      </div>
    </section>

    <!-- 发送记录 -->
    <section v-else-if="tab === 'logs'" class="panel">
      <header class="panel__head">
        <span class="panel__title">发送记录</span>
        <span class="notice-note">共 {{ logTotal }} 条；失败原因见「错误」列</span>
        <div class="filterbar__actions">
          <select v-model="logStatus" class="select notice-filter" @change="resetLogPage">
            <option value="">全部状态</option>
            <option value="sent">成功</option>
            <option value="failed">失败</option>
          </select>
        </div>
      </header>

      <div class="table-wrap">
        <table class="table table--plain-head">
          <colgroup>
            <col style="width: 16%" />
            <col style="width: 16%" />
            <col style="width: 10%" />
            <col style="width: 20%" />
            <col style="width: 10%" />
            <col style="width: 28%" />
          </colgroup>
          <thead>
            <tr>
              <th>时间</th>
              <th>事件</th>
              <th>渠道</th>
              <th>接收人</th>
              <th>状态</th>
              <th>错误</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="log in logs" :key="log.id">
              <td class="mono">{{ formatTime(log.createdAt) }}</td>
              <td :title="`${log.eventLabel}（${log.eventCode}）`">{{ log.eventLabel }}</td>
              <td>{{ log.channelLabel }}</td>
              <td :title="log.target || ''">{{ log.target || '—' }}</td>
              <td>
                <span :class="['tag', log.status === 'sent' ? 'tag--ok' : 'tag--off']">
                  {{ log.status === 'sent' ? '成功' : '失败' }}
                </span>
              </td>
              <td class="notice-log__error" :title="log.error || ''">{{ log.error || '—' }}</td>
            </tr>
            <tr v-if="!logsLoading && logs.length === 0">
              <td colspan="6" class="table-empty-cell">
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

    <!-- 模板弹窗 -->
    <div v-if="templateDialog" class="modal-mask" @mousedown="templateMask.mousedown" @click="templateMask.click">
      <div class="modal modal--md" role="dialog" aria-modal="true" aria-label="模板编辑">
        <header class="modal__head">
          <span class="modal__title">{{ editingTemplateId ? '编辑模板' : '新建模板' }}</span>
        </header>

        <div class="modal__body">
          <div class="notice-form__grid">
            <div class="field">
              <span class="field__label">编码<span class="field__required">*</span></span>
              <input v-model="templateForm.code" class="input mono" type="text" placeholder="user.created" />
              <span class="field__hint">
                自动投递按此编码匹配（事件码 或 事件码.渠道）；手动发送可任意命名。快速填入：
              </span>
              <div class="notice-code-presets">
                <button
                  v-for="event in events"
                  :key="event.code"
                  class="btn btn--ghost btn--sm"
                  type="button"
                  :title="`填入事件编码 ${event.code}`"
                  @click="templateForm.code = event.code"
                >
                  {{ event.code }}
                </button>
              </div>
            </div>
            <div class="field">
              <span class="field__label">名称<span class="field__required">*</span></span>
              <input v-model="templateForm.name" class="input" type="text" placeholder="用户创建通知" />
            </div>
            <div class="field">
              <span class="field__label">渠道</span>
              <select v-model="templateForm.channel" class="select">
                <option v-for="channel in channels" :key="channel.id" :value="channel.id">
                  {{ channel.label }}{{ channel.implemented ? '' : '（待接入）' }}
                </option>
              </select>
            </div>
            <div class="field">
              <span class="field__label">状态</span>
              <div class="notice-switch-row">
                <AppSwitch v-model="templateForm.enabled" label="启用模板" />
                <span class="field__hint">停用后投递回落到兜底正文</span>
              </div>
            </div>
          </div>

          <div class="field">
            <span class="field__label">标题</span>
            <input v-model="templateForm.subject" class="input" type="text" placeholder="邮件主题；其他渠道可留空" />
          </div>

          <div class="field">
            <span class="field__label">正文<span class="field__required">*</span></span>
            <textarea
              v-model="templateForm.body"
              class="input notice-textarea"
              placeholder="支持 HTML；变量写作双花括号包裹的名称，例如 name"
            />
          </div>

          <div class="field">
            <span class="field__label">变量声明</span>
            <input v-model="templateForm.variablesText" class="input mono" type="text" placeholder="name, link, code" />
            <span class="field__hint">逗号分隔；正文里出现的每个变量都必须在这里声明，否则保存会被拒绝</span>
          </div>
        </div>

        <footer class="modal__foot">
          <button class="btn btn--ghost" type="button" @click="templateDialog = false">取消</button>
          <button class="btn btn--primary" type="button" @click="submitTemplate">保存</button>
        </footer>
      </div>
    </div>
  </div>
</template>

<style scoped>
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

.notice-form__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 18px;
}

.notice-switch-row {
  display: flex;
  align-items: center;
  gap: 10px;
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

.notice-code-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.notice-code-presets .btn {
  font-family: var(--mauth-font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  padding: 2px 6px;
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

.notice-textarea {
  height: 150px;
  padding: 8px 10px;
  line-height: 1.6;
  resize: vertical;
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

  .notice-form,
  .notice-form__grid {
    grid-template-columns: 1fr;
  }

  .notice-filter {
    width: 100%;
  }
}

/* ── 手动发送表单 ─────────────────────────────────────────── */
.send-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px 24px;
  max-width: 980px;
}

/* 接收人（选择器）独占一整行；payload 与 强弹/发送 左右并排 */
.send-form .field--span2 {
  grid-column: 1 / -1;
}

.send-form .field {
  display: grid;
  gap: 6px;
}

.send-form .field__label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--mauth-text);
}

.send-form textarea.input {
  resize: vertical;
  font-size: 12.5px;
  line-height: 1.6;
  padding: 8px 10px;
}

.send-check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--mauth-text-soft);
  cursor: pointer;
}

.send-check.is-disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.send-scope {
  display: flex;
  gap: 18px;
}

.send-scope__item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--mauth-text);
  cursor: pointer;
}

.send-hint {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.04));
  border-radius: 8px;
  padding: 8px 12px;
}

.send-picker__bar {
  display: flex;
  gap: 8px;
  align-items: center;
}

.send-picker__search {
  max-width: 280px;
}

.send-picker__table {
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  max-height: 320px;
  overflow: auto;
}

.send-picker__table tr.is-picked td {
  background: rgba(35, 109, 233, 0.06);
}

.send-picker__empty {
  margin: 0;
  padding: 18px 16px;
  text-align: center;
  font-size: 12.5px;
  color: var(--mauth-text-soft);
}

.send-picker__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.send-picker__pager {
  display: flex;
  gap: 8px;
}

.send-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.send-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.05));
  border: 1px solid var(--mauth-border);
  border-radius: 999px;
  padding: 2px 6px 2px 10px;
  color: var(--mauth-text);
}

.send-chip__x {
  appearance: none;
  border: 0;
  background: transparent;
  cursor: pointer;
  font-size: 13px;
  line-height: 1;
  color: var(--mauth-text-soft);
  padding: 0 4px;
}

.send-chip__x:hover {
  color: #be123c;
}

.send-submit {
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
}
</style>
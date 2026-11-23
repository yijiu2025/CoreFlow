<script setup lang="ts">
/**
 * 个人通知偏好（消息中心形态）
 *
 * 四个分区，按「我通过什么方式收」而不是「系统有哪些渠道」来组织：
 *   1. 免打扰时段 —— 原逻辑不变；
 *   2. 接收方式 —— 邮箱 / 站内 / 个人飞书（+ 高级 Webhook）；
 *   3. 事件通知 —— 只列用户可配置的事件，逐格开关；
 *   4. 系统必达 —— 只读说明，不画灰色禁用开关（避免让用户以为能改）。
 *
 * 用户身份由后端从会话取，前端不传 userId。地址类输入只提交不回显明文。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { computed, onMounted, onUnmounted, reactive, ref, type Ref } from 'vue';
import {
  BellOff,
  ChevronDown,
  Mail,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  ShieldCheck
} from 'lucide-vue-next';
import AppSwitch from '@/components/ui/AppSwitch.vue';
import PersonalPage from '@/components/business/PersonalPage.vue';
import PersonalChannelBinding from '@/components/notice/PersonalChannelBinding.vue';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import {
  getNoticePreferences,
  getUserChannels,
  saveNoticePreferences,
  type NoticeLockedEvent,
  type NoticePreferenceEvent,
  type UserChannelRow
} from '@/api/notice-center';

const auth = useAuthStore();
const toast = useToastStore();

/** 事件矩阵里出现的三列；Webhook 只在「高级」区做个人绑定，不占列 */
const MATRIX_COLUMNS = [
  { id: 'email', label: '邮件' },
  { id: 'inapp', label: '站内' },
  { id: 'feishu', label: '个人飞书' }
] as const;

type MatrixChannel = (typeof MATRIX_COLUMNS)[number]['id'];

/** 渠道中文名（后端给目录，前端只按 id 取，避免写死标签） */
const channels = ref<Array<{ id: string; label: string; implemented: boolean }>>([]);
/** 用户可自行配置的事件 */
const events = ref<NoticePreferenceEvent[]>([]);
/** 系统锁定事件（只读展示） */
const lockedEvents = ref<NoticeLockedEvent[]>([]);
/** 我的个人渠道绑定 */
const userChannels = ref<UserChannelRow[]>([]);

/** 分类顺序（与后端常量一致；未知分类排最后） */
const CATEGORY_ORDER = ['用户个人类', '系统类', '管理员公告'];

/** 按「分类 → 事件」两级分组，扫读时先找到自己的分类 */
const groupedEvents = computed(() => {
  const groups = new Map<string, NoticePreferenceEvent[]>();
  for (const event of events.value) {
    const key = event.category || '其他';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(event);
  }
  const order = [...CATEGORY_ORDER, ...[...groups.keys()].filter(k => !CATEGORY_ORDER.includes(k))];
  return order.filter(k => groups.has(k)).map(category => ({ category, events: groups.get(category)! }));
});

function channelLabel(id: MatrixChannel): string {
  return channels.value.find(channel => channel.id === id)?.label || MATRIX_COLUMNS.find(col => col.id === id)!.label;
}

const feishuBinding = computed(() => userChannels.value.find(row => row.channel === 'feishu') || null);
const webhookBinding = computed(() => userChannels.value.find(row => row.channel === 'webhook') || null);
/** 飞书开关可用的前提：已绑定且处于启用状态 */
const feishuReady = computed(() => Boolean(feishuBinding.value?.configured && feishuBinding.value.enabled));

/** 开关状态：`eventCode|channel` → 是否接收 */
const matrix = reactive<Record<string, boolean>>({});
/** 免打扰时段（HH:MM；空串表示不限制） */
const quietFrom = ref('');
const quietTo = ref('');

/** 已保存快照：和当前编辑值比对，给出"有未保存改动"并拦住误关页面 */
const savedSnapshot = ref('');
function currentSnapshot(): string {
  return JSON.stringify({ matrix: { ...matrix }, quietFrom: quietFrom.value, quietTo: quietTo.value });
}
const dirty = computed(() => !loading.value && savedSnapshot.value !== currentSnapshot());

/* 时 / 分下拉的选项与双向转换（跨浏览器观感一致且可精确定制） */
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTE_OPTIONS = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

function hhmmToParts(value: string): { h: string; m: string } {
  const match = /^(\d{2}):(\d{2})$/.exec(value || '');
  return match ? { h: match[1], m: match[2] } : { h: '', m: '' };
}

function partsToHhmm(h: string, m: string): string {
  return h && m ? `${h}:${m}` : '';
}

function quietPartRef(value: Ref<string>, part: 'h' | 'm') {
  return computed({
    get: () => hhmmToParts(value.value)[part],
    set: (next: string) => {
      const parts = hhmmToParts(value.value);
      value.value = partsToHhmm(part === 'h' ? next : parts.h, part === 'm' ? next : parts.m);
    }
  });
}

const quietFromHour = quietPartRef(quietFrom, 'h');
const quietFromMinute = quietPartRef(quietFrom, 'm');
const quietToHour = quietPartRef(quietTo, 'h');
const quietToMinute = quietPartRef(quietTo, 'm');
const loading = ref(false);
const saving = ref(false);
const resetting = ref(false);

/** 矩阵键 */
function keyOf(eventCode: string, channel: string): string {
  return `${eventCode}|${channel}`;
}

/** 某格当前值 */
function enabledOf(eventCode: string, channel: string): boolean {
  return Boolean(matrix[keyOf(eventCode, channel)]);
}

/** 写某格 */
function setEnabled(eventCode: string, channel: string, value: boolean): void {
  matrix[keyOf(eventCode, channel)] = value;
}

/** 某事件是否可用个人渠道：与后端同一默认（未声明 = 不允许），避免显示用户其实用不了的设置 */
function personalAllowed(event: NoticePreferenceEvent): boolean {
  return event.personalChannelsAllowed === true;
}

/** 清空免打扰时段 */
function clearQuiet(): void {
  quietFrom.value = '';
  quietTo.value = '';
}

/** 加载偏好 + 目录 + 个人渠道绑定 */
async function load(): Promise<void> {
  loading.value = true;
  try {
    const [prefRes, channelRes] = await Promise.all([getNoticePreferences(), getUserChannels()]);
    channels.value = prefRes.channels;
    events.value = (prefRes.events || []).filter(event => event.userConfigurable);
    lockedEvents.value = prefRes.lockedEvents || [];
    userChannels.value = channelRes.rows || [];

    for (const key of Object.keys(matrix)) delete matrix[key];
    for (const row of prefRes.rows) matrix[keyOf(row.eventCode, row.channel)] = row.enabled;

    // 免打扰时段是所有行共用的；取第一条有值的行，避免某些行被旧逻辑写成不同值
    const withQuiet = prefRes.rows.find(row => row.quietFrom || row.quietTo);
    quietFrom.value = withQuiet?.quietFrom || '';
    quietTo.value = withQuiet?.quietTo || '';
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '偏好加载失败');
  } finally {
    // 以这次实际读回的内容作为基线，避免把默认值误判成"未保存"
    savedSnapshot.value = currentSnapshot();
    loading.value = false;
  }
}

/** 本页真正提交的事件 × 渠道（锁定事件与个人不可用的渠道都不出现） */
function buildItems(): Array<{ eventCode: string; channel: string; enabled: boolean }> {
  const items: Array<{ eventCode: string; channel: string; enabled: boolean }> = [];
  for (const event of events.value) {
    for (const column of MATRIX_COLUMNS) {
      if (column.id === 'feishu' && !personalAllowed(event)) continue;
      items.push({
        eventCode: event.code,
        channel: column.id,
        enabled: enabledOf(event.code, column.id)
      });
    }
  }
  return items;
}

/** 保存（提交完整矩阵，后端按 (user,event,channel) upsert） */
async function save(): Promise<void> {
  if (events.value.length === 0) {
    toast.push('通知清单尚未加载，暂不能保存');
    return;
  }

  saving.value = true;
  try {
    await saveNoticePreferences({
      items: buildItems(),
      quietFrom: quietFrom.value || null,
      quietTo: quietTo.value || null
    });
    savedSnapshot.value = currentSnapshot();
    toast.push('偏好已保存');
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '保存失败');
  } finally {
    saving.value = false;
  }
}

/**
 * 恢复默认
 *
 * 后端 PUT /preferences 目前只做 upsert，没有清空语义（`{items:[], reset:true}` 会被
 * 当成"没有要保存的项"而静默什么都不做）。所以这里按契约允许的回退方案：把每个格子
 * 显式写成事件的生效默认渠道，再重新拉取。这样是真实写入，不是假装重置。
 */
async function resetPreferences(): Promise<void> {
  if (events.value.length === 0) {
    toast.push('通知清单尚未加载，暂不能恢复默认');
    return;
  }
  resetting.value = true;
  try {
    const items = events.value.flatMap(event => {
      const defaults = event.defaultChannels || [];
      return MATRIX_COLUMNS
        .filter(column => column.id !== 'feishu' || personalAllowed(event))
        .map(column => ({
          eventCode: event.code,
          channel: column.id,
          enabled: defaults.includes(column.id)
        }));
    });
    await saveNoticePreferences({
      items,
      // 恢复默认 = 连免打扰时段一起清空；写回当前值等于什么都没恢复
      quietFrom: null,
      quietTo: null
    });
    quietFrom.value = '';
    quietTo.value = '';
    toast.push('已恢复为系统默认设置');
    await load();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '恢复默认失败');
  } finally {
    resetting.value = false;
  }
}

/** 有未保存改动时拦一下误关 / 刷新，避免整页偏好白改 */
function onBeforeUnload(event: BeforeUnloadEvent): void {
  if (!dirty.value) return;
  event.preventDefault();
  event.returnValue = '';
}

onMounted(() => {
  window.addEventListener('beforeunload', onBeforeUnload);
  void load();
});

onUnmounted(() => {
  window.removeEventListener('beforeunload', onBeforeUnload);
});
</script>

<template>
  <PersonalPage title="通知偏好" sub="选择接收方式、要收到的通知，并设置免打扰时段">
    <template #actions>
      <button class="btn btn--sm" type="button" :disabled="loading" @click="load">
        <RefreshCw :size="15" :class="{ 'is-spinning': loading }" /> 刷新
      </button>
    </template>

    <p class="prefs-scope">
      邮件与站内的发送规则由管理员统一配置，这里只决定你自己收什么；系统必达通知不受个人设置影响。
    </p>

    <!-- ① 免打扰时段（逻辑保持原样） -->
    <section class="panel prefs-quiet">
      <header class="panel__head">
        <span class="panel__title">免打扰时段</span>
        <span class="prefs-note">时段对所有普通通知生效；系统必达通知不受免打扰限制。可跨天（如 22:00–08:00）；两端相同表示不限制</span>
      </header>
      <div class="panel__body prefs-quiet__body">
        <div class="field">
          <span class="field__label">开始</span>
          <div class="prefs-time">
            <select v-model="quietFromHour" class="input" aria-label="免打扰开始小时">
              <option value="" disabled>时</option>
              <option v-for="item in HOUR_OPTIONS" :key="item" :value="item">{{ item }}</option>
            </select>
            <select v-model="quietFromMinute" class="input" aria-label="免打扰开始分钟">
              <option value="" disabled>分</option>
              <option v-for="item in MINUTE_OPTIONS" :key="item" :value="item">{{ item }}</option>
            </select>
          </div>
        </div>
        <span class="prefs-quiet__sep">至</span>
        <div class="field">
          <span class="field__label">结束</span>
          <div class="prefs-time">
            <select v-model="quietToHour" class="input" aria-label="免打扰结束小时">
              <option value="" disabled>时</option>
              <option v-for="item in HOUR_OPTIONS" :key="item" :value="item">{{ item }}</option>
            </select>
            <select v-model="quietToMinute" class="input" aria-label="免打扰结束分钟">
              <option value="" disabled>分</option>
              <option v-for="item in MINUTE_OPTIONS" :key="item" :value="item">{{ item }}</option>
            </select>
          </div>
        </div>
        <button class="btn btn--ghost btn--sm" type="button" @click="clearQuiet">清除</button>
        <span class="field__hint">点击「保存偏好」后应用。</span>
      </div>
    </section>

    <!-- ② 接收方式 -->
    <section class="panel">
      <header class="panel__head">
        <span class="panel__title">接收方式</span>
        <span class="prefs-note">消息会送到哪里，由这里决定；个人渠道的绑定只对当前账号生效</span>
      </header>
      <div class="panel__body">
        <div class="channel-grid">
          <!-- 邮箱：只读，展示当前账号邮箱 -->
          <article class="channel-card">
            <div class="channel-card__head">
              <span class="channel-card__icon" aria-hidden="true"><Mail :size="18" /></span>
              <div>
                <h3 class="channel-card__title">邮箱 <span class="tag tag--ok">已绑定</span></h3>
                <p class="channel-card__desc">系统必达邮件会发到这里。</p>
              </div>
            </div>
            <div class="channel-card__value">{{ auth.me?.email || '已绑定' }}</div>
            <p class="channel-card__foot">邮箱跟随你的账号，不能在本页修改。</p>
          </article>

          <!-- 站内：常驻开启 -->
          <article class="channel-card">
            <div class="channel-card__head">
              <span class="channel-card__icon" aria-hidden="true"><MessageSquare :size="18" /></span>
              <div>
                <h3 class="channel-card__title">站内 <span class="tag tag--ok">已开启</span></h3>
                <p class="channel-card__desc">所有消息都会在这里留档。</p>
              </div>
            </div>
            <div class="channel-card__value">消息中心</div>
            <p class="channel-card__foot">站内消息常驻开启，无需设置。</p>
          </article>

          <!-- 个人飞书：未绑定给表单，已绑定给管理操作 -->
          <article class="channel-card channel-card--binding">
            <PersonalChannelBinding
              channel="feishu"
              title="个人飞书"
              description="绑定你自己的飞书群机器人后，通知也能发到飞书群。"
              :binding="feishuBinding"
              bind-button-text="绑定机器人"
              target-placeholder="https://open.feishu.cn/..."
              @changed="load"
            />
          </article>
        </div>

        <!-- Webhook 仅作为高级个人绑定，不占事件矩阵列 -->
        <details class="prefs-advanced">
          <summary class="prefs-advanced__summary">
            高级：通用 Webhook 绑定 <ChevronDown :size="15" aria-hidden="true" />
          </summary>
          <div class="prefs-advanced__body">
            <PersonalChannelBinding
              channel="webhook"
              title="通用 Webhook"
              description="把通知以 JSON 推送到你自己的服务或群聊（仅支持公网地址）。"
              :binding="webhookBinding"
              address-label="回调地址"
              bind-button-text="绑定 Webhook"
              target-placeholder="https://example.com/hooks/notice"
              compact
              @changed="load"
            />
          </div>
        </details>
      </div>
    </section>

    <!-- ③ 事件通知 -->
    <section class="panel">
      <header class="panel__head">
        <span class="panel__title">事件通知</span>
        <span class="prefs-note">按分类找到事件，再决定它走哪些接收方式；改动后点「保存偏好」</span>
      </header>

      <div v-for="group in groupedEvents" :key="group.category" class="event-group">
        <h4 class="event-group__title">{{ group.category }}</h4>
        <div
          v-for="event in group.events"
          :key="event.code"
          class="event-row"
        >
          <div class="event-row__info">
            <div class="event-row__label">{{ event.label }}</div>
            <p class="event-row__desc">{{ event.description }}</p>
          </div>
          <div class="event-row__channels">
            <div v-for="column in MATRIX_COLUMNS" :key="column.id" class="channel-toggle">
              <template v-if="column.id === 'feishu' && !personalAllowed(event)">
                <span class="channel-toggle__na">不适用</span>
              </template>
              <template v-else>
                <AppSwitch
                  :model-value="enabledOf(event.code, column.id)"
                  :disabled="column.id === 'feishu' && !feishuReady"
                  :label="`${event.label}：${channelLabel(column.id)}`"
                  @update:model-value="value => setEnabled(event.code, column.id, value)"
                />
                <span class="channel-toggle__label">{{ channelLabel(column.id) }}</span>
                <span v-if="column.id === 'feishu' && !feishuReady" class="channel-toggle__hint">
                  {{ feishuBinding ? '请先在接收方式里启用' : '请先绑定个人飞书' }}
                </span>
              </template>
            </div>
          </div>
        </div>
        <p v-if="group.events.length === 0" class="event-group__empty">该分类暂无可设置的通知</p>
      </div>

      <div v-if="!loading && events.length === 0" class="prefs-empty">
        <BellOff :size="24" aria-hidden="true" />
        <p>暂无可设置的通知</p>
        <span>通知由系统预置；如果这里是空的，请稍后再试或联系管理员</span>
      </div>

      <footer class="prefs-foot">
        <button class="btn btn--ghost btn--sm" type="button" :disabled="resetting || loading" @click="resetPreferences">
          <RotateCcw :size="14" :class="{ 'is-spinning': resetting }" /> 恢复默认
        </button>
        <span v-if="dirty" class="prefs-unsaved">有未保存的改动</span>
      <button class="btn btn--primary" type="button" :disabled="saving || loading" @click="save">保存偏好</button>
      </footer>
    </section>

    <!-- ④ 系统必达：只读，不画禁用开关 -->
    <section class="panel prefs-locked">
      <header class="panel__head">
        <span class="panel__title">系统必达</span>
        <span class="prefs-note">由系统统一发送，个人不可关闭</span>
      </header>
      <div class="panel__body">
        <p class="prefs-locked__lead">
          <ShieldCheck :size="15" aria-hidden="true" />
          以下通知关系到账号安全与身份确认，由系统按固定方式发送，不受你的偏好和免打扰时段影响。
        </p>
        <div v-if="lockedEvents.length === 0" class="prefs-locked__empty">暂无系统必达通知</div>
        <div v-for="item in lockedEvents" :key="item.code" class="locked-item" :title="item.code">
          <div class="locked-item__main">
            <div class="locked-item__title">{{ item.label }}</div>
            <p class="locked-item__desc">{{ item.description }}</p>
          </div>
          <div class="locked-item__meta">
            <div class="locked-item__channels">
              <span v-for="label in item.channelLabels" :key="label" class="tag tag--info">{{ label }}</span>
            </div>
            <p class="locked-item__reason">{{ item.reason }}</p>
          </div>
        </div>
      </div>
    </section>
  </PersonalPage>
</template>

<style scoped>
.prefs-note {
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.5;
}

.prefs-scope {
  margin: 0;
}

.prefs-quiet {
  margin-bottom: 0;
}

.prefs-quiet__body {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  flex-wrap: wrap;
}

.prefs-quiet__sep {
  padding-bottom: 9px;
  color: var(--mauth-text-soft);
  font-size: 12px;
}

.prefs-time {
  display: flex;
  gap: 8px;
  width: 150px;
}

.prefs-time .input {
  width: 76px;
}

/* ② 接收方式 */
.channel-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(248px, 1fr));
  gap: 12px;
}

.channel-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 14px;
  border: 1px solid var(--mauth-border);
  border-radius: 10px;
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.02));
}

.channel-card__head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.channel-card__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: var(--mauth-surface);
  color: var(--mauth-primary);
  box-shadow: inset 0 0 0 1px var(--mauth-border);
}

.channel-card__title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 14px;
  font-weight: 650;
}

.channel-card__title .tag {
  height: 20px;
  font-size: 11px;
}

.channel-card__desc,
.channel-card__foot {
  margin: 4px 0 0;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.5;
}

.channel-card__value {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 13px;
}

.channel-card__foot {
  margin-top: auto;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}

.channel-card--binding {
  background: var(--mauth-surface);
}

.prefs-advanced {
  margin-top: 12px;
  border: 1px solid var(--mauth-border);
  border-radius: 10px;
}

.prefs-advanced__summary {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 14px;
  color: var(--mauth-text-mid);
  font-size: 12.5px;
  cursor: pointer;
  list-style: none;
}

.prefs-advanced__summary::-webkit-details-marker {
  display: none;
}

.prefs-advanced[open] .prefs-advanced__summary svg {
  transform: rotate(180deg);
}

.prefs-advanced__body {
  padding: 0 14px 14px;
  max-width: 420px;
}

/* ③ 事件通知 */
.event-group {
  border-top: 1px solid var(--mauth-border);
}

.event-group:first-of-type {
  border-top: 0;
}

.event-group__title {
  margin: 0;
  padding: 10px 16px;
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.03));
  color: var(--mauth-text-soft);
  font-size: 12px;
  font-weight: 650;
  letter-spacing: 0.04em;
}

.event-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 16px;
  border-top: 1px solid var(--mauth-border);
}

.event-row__info {
  min-width: 0;
}

.event-row__label {
  font-size: 13px;
  font-weight: 600;
}

.event-row__desc {
  margin: 3px 0 0;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.5;
}

.event-row__channels {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  flex: none;
}

.channel-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 22px;
  font-size: 12px;
}

.channel-toggle__label {
  color: var(--mauth-text-mid);
}

.channel-toggle__hint {
  color: var(--mauth-text-faint);
  font-size: 11px;
}

.channel-toggle__na {
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}

.event-group__empty {
  margin: 0;
  padding: 12px 16px;
  color: var(--mauth-text-faint);
  font-size: 12px;
}

.prefs-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 32px 16px;
  color: var(--mauth-text-faint);
  text-align: center;
}

.prefs-empty p {
  margin: 4px 0 0;
  color: var(--mauth-text-mid);
  font-size: 13px;
  font-weight: 600;
}

.prefs-empty span {
  font-size: 11.5px;
}

.prefs-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  border-top: 1px solid var(--mauth-border);
}

.prefs-unsaved {
  margin-left: auto;
  color: var(--mauth-warning, #d97706);
  font-size: 12px;
}

/* ④ 系统必达 */
.prefs-locked__lead {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 10px;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.5;
}

.prefs-locked__lead svg {
  flex: none;
  color: var(--mauth-primary);
}

.prefs-locked__empty {
  padding: 16px 0;
  color: var(--mauth-text-faint);
  font-size: 12px;
}

.locked-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 0;
  border-top: 1px solid var(--mauth-border);
}

.locked-item__main {
  min-width: 0;
}

.locked-item__title {
  font-size: 13px;
  font-weight: 600;
}

.locked-item__desc {
  margin: 3px 0 0;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.5;
}

.locked-item__meta {
  flex: none;
  max-width: 46%;
  text-align: right;
}

.locked-item__channels {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  justify-content: flex-end;
}

.locked-item__reason {
  margin: 6px 0 0;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  line-height: 1.5;
}

.is-spinning {
  animation: prefs-spin 0.9s linear infinite;
}

@keyframes prefs-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 760px) {
  .prefs-time {
    width: 100%;
  }

  .event-row {
    flex-direction: column;
    gap: 10px;
  }

  .event-row__channels {
    width: 100%;
  }

  .locked-item {
    flex-direction: column;
    gap: 8px;
  }

  .locked-item__meta {
    max-width: 100%;
    text-align: left;
  }

  .locked-item__channels {
    justify-content: flex-start;
  }
}
</style>

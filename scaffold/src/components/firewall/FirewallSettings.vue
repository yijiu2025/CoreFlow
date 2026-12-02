<script setup lang="ts">
/**
 * 防火墙安全策略配置面板
 *
 * 后端 `config/schema.js` 的 DEFENSE_SPEC 是"什么值合法"的唯一事实源；这里用一张
 * 声明式字段表把它逐项映射到表单。分组大体跟随 defaults.js，但 `enableChallenge`
 * 收进「人机挑战」组 —— 它是挑战子系统的闸门，和 provider / 难度放一起才好找。
 * 表单只负责取值与提交，清洗与归位都在后端做 —— 前端不复制一套校验规则。
 *
 * 🔴 保存走 PATCH 语义：只提交与加载时快照不同的字段，不用整表覆盖。
 *    整表覆盖会在多人同时配置时，把别人刚改的项悄悄回滚成自己加载时的旧值。
 *
 * 🔴 不渲染说明性小字：管理后台已统一清理，字段名本身就承担说明职责。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { firewallSettings, updateFirewallSettings } from '@/api/monitor';
import { useAuthStore } from '@/stores/auth';
import { useConfirmStore } from '@/stores/confirm';

type FieldKind = 'bool' | 'int' | 'string' | 'stringArray' | 'enum';

interface FieldDef {
  /** 支持 a.b 路径，用于 geoRules / alert 两个嵌套对象 */
  key: string;
  label: string;
  kind: FieldKind;
  min?: number;
  max?: number;
  values?: string[];
  placeholder?: string;
}

interface GroupDef {
  title: string;
  fields: FieldDef[];
}

const PROVIDERS = ['pow', 'turnstile', 'hcaptcha', 'google'];

const GROUPS: GroupDef[] = [
  {
    title: '总开关',
    fields: [
      { key: 'enableFirewall', label: '启用防火墙', kind: 'bool' },
      { key: 'enableGlobalBlock', label: '启用封禁拦截', kind: 'bool' }
    ]
  },
  {
    title: '手动名单',
    fields: [
      { key: 'manualBlacklistIps', label: '黑名单 IP', kind: 'stringArray', placeholder: '每行一条' },
      { key: 'manualBlacklistUsers', label: '黑名单用户', kind: 'stringArray', placeholder: '每行一条' },
      { key: 'manualWhitelistIps', label: '白名单 IP', kind: 'stringArray', placeholder: '每行一条' }
    ]
  },
  {
    title: '扫描与豁免',
    fields: [
      { key: 'enableAutoBlacklist', label: '自动封禁扫描器', kind: 'bool' },
      { key: 'maxNotFoundAttempts', label: '404 封禁阈值', kind: 'int', min: 1 },
      { key: 'notFoundWindow', label: '404 计数窗口（秒）', kind: 'int', min: 1 },
      { key: 'blacklistDuration', label: '封禁时长（秒）', kind: 'int', min: 1 },
      { key: 'safePaths', label: '免检路径前缀', kind: 'stringArray' },
      { key: 'loopbackPrefixes', label: '回环地址前缀', kind: 'stringArray' },
      { key: 'internalIpPrefixes', label: '内网 IP 前缀', kind: 'stringArray' },
      { key: 'idcIpPrefixes', label: '机房 IP 前缀', kind: 'stringArray' },
      { key: 'probePaths', label: '探针路径', kind: 'stringArray' }
    ]
  },
  {
    title: '全局限频',
    fields: [
      { key: 'enableRateLimit', label: '启用全局限流', kind: 'bool' },
      { key: 'rateLimitRequests', label: '窗口请求数', kind: 'int', min: 1 },
      { key: 'rateLimitWindow', label: '窗口（秒）', kind: 'int', min: 1 },
      { key: 'enableEndpointRateLimit', label: '启用端点级限流', kind: 'bool' },
      { key: 'fallbackMaxKeys', label: '降级表容量', kind: 'int', min: 100, max: 5000000 }
    ]
  },
  {
    title: '暴力破解',
    fields: [
      { key: 'enableBruteForce', label: '启用暴破防护', kind: 'bool' },
      { key: 'bruteLimit', label: '账号失败阈值', kind: 'int', min: 1 },
      { key: 'bruteWindow', label: '失败窗口（秒）', kind: 'int', min: 1 },
      { key: 'accountLockTime', label: '账号锁定时长（秒）', kind: 'int', min: 1 },
      { key: 'ipBlockTime', label: 'IP 封禁时长（秒）', kind: 'int', min: 1 },
      { key: 'bruteIpLimit', label: 'IP 失败阈值', kind: 'int', min: 1 }
    ]
  },
  {
    title: '并发连接',
    fields: [
      { key: 'enableConnLimit', label: '启用连接数闸门', kind: 'bool' },
      { key: 'maxConn', label: '单 IP 最大连接', kind: 'int', min: 1 },
      { key: 'connCleanupIntervalMs', label: '清理周期（毫秒）', kind: 'int', min: 1 },
      { key: 'connStaleAfterMs', label: '静默回收阈值（毫秒）', kind: 'int', min: 1 },
      { key: 'connHighWater', label: '活跃 IP 告警线', kind: 'int', min: 1 }
    ]
  },
  {
    title: '地理围栏',
    fields: [
      { key: 'enableGeoFilter', label: '启用地理围栏', kind: 'bool' },
      { key: 'geoRules.sensitivePaths', label: '敏感路径', kind: 'stringArray' },
      { key: 'geoRules.internalPrefixes', label: '内部路径前缀', kind: 'stringArray' },
      { key: 'geoRules.overseasInternalLimit', label: '海外访问内部路径阈值', kind: 'int', min: 1 },
      { key: 'geoRules.overseasLimit', label: '海外限流阈值', kind: 'int', min: 1 },
      { key: 'geoRules.overseasWindow', label: '海外限流窗口（秒）', kind: 'int', min: 1 },
      { key: 'geoRules.overseasBlockTime', label: '海外封禁时长（秒）', kind: 'int', min: 1 }
    ]
  },
  {
    title: 'Bot 检测',
    fields: [
      { key: 'enableBotChallenge', label: '启用 Bot 检测', kind: 'bool' },
      { key: 'botPatterns', label: 'Bot UA 特征', kind: 'stringArray' },
      { key: 'browserPatterns', label: '浏览器 UA 特征', kind: 'stringArray' },
      { key: 'botChallengeNoUaLimit', label: '无 UA 挑战阈值', kind: 'int', min: 1 },
      { key: 'botChallengeBotLimit', label: 'Bot UA 挑战阈值', kind: 'int', min: 1 },
      { key: 'botChallengeBrowserLimit', label: '浏览器 UA 挑战阈值', kind: 'int', min: 1 }
    ]
  },
  {
    title: '人机挑战',
    fields: [
      { key: 'enableChallenge', label: '启用人机挑战', kind: 'bool' },
      { key: 'challengeProvider', label: '验证方式', kind: 'enum', values: PROVIDERS },
      { key: 'challengeDifficulty', label: '基准难度', kind: 'int', min: 1, max: 5 },
      { key: 'challengeReputationEnabled', label: '启用递进难度', kind: 'bool' },
      { key: 'challengeDifficultyMin', label: '难度下限', kind: 'int', min: 1, max: 5 },
      { key: 'challengeDifficultyMax', label: '难度上限', kind: 'int', min: 1, max: 5 },
      { key: 'challengeReputationHardenAfterFails', label: '答错升档次数', kind: 'int', min: 1 },
      { key: 'challengeReputationHardenStrongAfterFails', label: '答错强升档次数', kind: 'int', min: 1 },
      { key: 'challengeReputationRelaxAfterPasses', label: '通过降档次数', kind: 'int', min: 1 },
      { key: 'challengeReputationWindowSec', label: '难度计数窗口（秒）', kind: 'int', min: 30 },
      { key: 'challengePageUrl', label: '独立挑战页地址', kind: 'string', placeholder: '留空使用内置页' }
    ]
  },
  {
    title: '设备与匿名',
    fields: [
      { key: 'enableDeviceBlock', label: '启用设备维度封禁', kind: 'bool' },
      { key: 'skipDeepCheckForAnonymous', label: '匿名请求跳过深度检测', kind: 'bool' }
    ]
  },
  {
    title: '攻击告警',
    fields: [
      { key: 'alert.enabled', label: '启用告警', kind: 'bool' },
      { key: 'alert.email', label: '告警邮箱', kind: 'string', placeholder: '留空不发邮件' },
      { key: 'alert.webhookUrl', label: '告警 Webhook', kind: 'string', placeholder: '留空不调用' },
      { key: 'alert.cooldownMs', label: '告警冷却（毫秒）', kind: 'int', min: 0 }
    ]
  }
];

const auth = useAuthStore();
const confirm = useConfirmStore();

const canWrite = computed(() => auth.hasPermission('admin:firewall:write'));
const form = reactive<Record<string, any>>({});
const arrayText = reactive<Record<string, string>>({});
/** 加载时的 defense 快照：保存时据此算出真正改动的字段（PATCH 语义） */
const baseline = ref<Record<string, any>>({});
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const notice = ref('');

/** 按 a.b 路径读值 */
function getPath(obj: Record<string, any>, path: string): any {
  return path.split('.').reduce((cur: any, key: string) => (cur == null ? undefined : cur[key]), obj);
}

/** 按 a.b 路径写值（缺层自动补对象） */
function setPath(obj: Record<string, any>, path: string, value: any): void {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {};
    cur = cur[key];
  }
  cur[parts[parts.length - 1]] = value;
}

function fieldValue(field: FieldDef): any {
  return field.kind === 'stringArray' ? arrayText[field.key] || '' : getPath(form, field.key);
}

function onBool(field: FieldDef, event: Event): void {
  setPath(form, field.key, (event.target as HTMLInputElement).checked);
}

function onInput(field: FieldDef, event: Event): void {
  const target = event.target as HTMLInputElement | HTMLSelectElement;
  setPath(form, field.key, field.kind === 'int' ? Number(target.value) : target.value);
}

function onArrayInput(field: FieldDef, event: Event): void {
  arrayText[field.key] = (event.target as HTMLTextAreaElement).value;
}

/** 字段当前值：数组字段从 textarea 解析成数组，其余按路径从 form 取 */
function currentValue(field: FieldDef): any {
  if (field.kind === 'stringArray') {
    return (arrayText[field.key] || '')
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
  }
  return getPath(form, field.key);
}

/** 简单相等：本表单只有 bool / number / string / string[]，不需要深比较 */
function equal(a: any, b: any): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, index) => value === b[index]);
  }
  return false;
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  notice.value = '';
  try {
    const data = await firewallSettings();
    const defense = (data?.defense || {}) as Record<string, any>;
    baseline.value = JSON.parse(JSON.stringify(defense));
    for (const key of Object.keys(form)) delete form[key];
    for (const key of Object.keys(arrayText)) delete arrayText[key];
    Object.assign(form, JSON.parse(JSON.stringify(defense)));
    for (const group of GROUPS) {
      for (const field of group.fields) {
        if (field.kind !== 'stringArray') continue;
        const value = getPath(defense, field.key);
        arrayText[field.key] = Array.isArray(value) ? value.join('\n') : '';
      }
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

async function save(): Promise<void> {
  if (!canWrite.value || saving.value) return;

  // 先算 diff：只把真正改动的字段放进 PATCH，避免整表覆盖别人刚改的项
  const defense: Record<string, any> = {};
  const changedLabels: string[] = [];
  for (const group of GROUPS) {
    for (const field of group.fields) {
      const current = currentValue(field);
      if (equal(current, getPath(baseline.value, field.key))) continue;
      setPath(defense, field.key, current);
      changedLabels.push(field.label);
    }
  }
  if (changedLabels.length === 0) {
    notice.value = '无变更';
    return;
  }

  const ok = await confirm.ask({
    title: '保存防火墙安全策略',
    message: `将保存 ${changedLabels.length} 项：${changedLabels.join('、')}。保存后立即生效，无需重启。关闭防护开关会让对应检测不再拦截，请确认后再保存。`,
    confirmText: '保存'
  });
  if (!ok) return;

  saving.value = true;
  error.value = '';
  notice.value = '';
  try {
    const result = await updateFirewallSettings({ defense });
    const changed = result.changedKeys || [];
    notice.value = changed.length ? `已保存 ${changed.length} 项配置` : '保存成功，无变更';
    if (result.misplaced?.length) {
      notice.value += `；已归位错位的键：${result.misplaced.join('、')}`;
    }
    await load();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '保存失败';
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div>
    <div class="page__head">
      <h2 class="page__title">防火墙安全策略</h2>
      <span class="page__sub">保存后立即生效</span>
    </div>

    <div class="toolbar">
      <span class="toolbar__spacer"></span>
      <button class="btn btn--sm" type="button" :disabled="loading" @click="load">重新加载</button>
      <button
        class="btn btn--sm btn--primary"
        type="button"
        :disabled="loading || saving || !canWrite"
        @click="save"
      >
        {{ saving ? '保存中…' : '保存配置' }}
      </button>
    </div>

    <p v-if="error" class="tag tag--off">{{ error }}</p>
    <p v-if="notice" class="tag">{{ notice }}</p>
    <p v-if="!canWrite" class="tag tag--off">当前账号没有配置防火墙的权限</p>

    <div v-if="loading" class="empty">加载中…</div>

    <section v-for="group in GROUPS" :key="group.title" class="panel" style="margin-top: 14px">
      <header class="panel__head">
        <span class="panel__title">{{ group.title }}</span>
      </header>
      <div class="fw-field" v-for="field in group.fields" :key="field.key">
        <label class="fw-field__label" :for="`fw-${field.key}`">{{ field.label }}</label>
        <div class="fw-field__control">
          <input
            v-if="field.kind === 'bool'"
            :id="`fw-${field.key}`"
            type="checkbox"
            :checked="Boolean(fieldValue(field))"
            @change="onBool(field, $event)"
          />
          <input
            v-else-if="field.kind === 'int'"
            :id="`fw-${field.key}`"
            type="number"
            :value="fieldValue(field)"
            :min="field.min"
            :max="field.max"
            @input="onInput(field, $event)"
          />
          <input
            v-else-if="field.kind === 'string'"
            :id="`fw-${field.key}`"
            type="text"
            :value="fieldValue(field)"
            :placeholder="field.placeholder"
            @input="onInput(field, $event)"
          />
          <select
            v-else-if="field.kind === 'enum'"
            :id="`fw-${field.key}`"
            :value="fieldValue(field)"
            @change="onInput(field, $event)"
          >
            <option v-for="value in field.values" :key="value" :value="value">{{ value }}</option>
          </select>
          <textarea
            v-else
            :id="`fw-${field.key}`"
            :value="fieldValue(field)"
            :placeholder="field.placeholder"
            rows="2"
            @input="onArrayInput(field, $event)"
          ></textarea>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.fw-field {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  align-items: start;
  gap: 12px;
  padding: 9px 16px;
  border-bottom: 1px solid var(--mauth-border-soft, rgba(127, 127, 127, 0.18));
}

.fw-field:last-child {
  border-bottom: none;
}

.fw-field__label {
  padding-top: 5px;
  font-size: 13px;
  color: var(--mauth-text-mid);
}

.fw-field__control {
  min-width: 0;
}

.fw-field__control input[type='text'],
.fw-field__control input[type='number'],
.fw-field__control select,
.fw-field__control textarea {
  width: 100%;
  box-sizing: border-box;
  font: inherit;
  font-size: 13px;
  padding: 5px 8px;
  border-radius: var(--mauth-radius-sm, 6px);
  border: 1px solid var(--mauth-border, rgba(127, 127, 127, 0.3));
  background: var(--mauth-surface, transparent);
  color: var(--mauth-text, inherit);
}

.fw-field__control textarea {
  resize: vertical;
  line-height: 1.5;
}

.fw-field__control input[type='checkbox'] {
  width: 16px;
  height: 16px;
  margin-top: 4px;
  accent-color: var(--mauth-accent);
}

@media (max-width: 720px) {
  .fw-field {
    grid-template-columns: 1fr;
    gap: 4px;
  }
}
</style>

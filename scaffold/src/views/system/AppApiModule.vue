<script setup lang="ts">
/**
 * 应用接口开关 · 二级页（某模块的接口列表）
 *
 * === 它为什么是一个独立路由 ===
 * 桌面它渲染在父页的右栏（`<router-view>`），手机它就是整屏的二级页。
 * 两种形态**同一份模板**：差别只在父页给不给它让出整屏（父页用 `device !== 'mobile'` 判断）。
 *
 * === 数据从父页 inject，不自己拉 ===
 * 接口树由 `AppApis.vue` 建一次并 `provide`：进来就换一次模块不应该再请求一次 101 条接口，
 * 否则每次点击都要闪一下 loading，而且「只看已关闭」这类筛选状态会被重置。
 * 所以这里只做「按 `systemKey / groupKey` 从同一棵树里定位模块」这一件事。
 *
 * 🔴 `group.key` 只在系统内唯一，所以路由必须带 `:systemKey`（见 `groupKeyOf`）。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, inject } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { Loader2, Lock, Pencil } from 'lucide-vue-next';
import type { AppApiNode } from '@/api/system';
import { APP_APIS_KEY, type AppApisContext } from '@/composables/useAppApis';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();

/**
 * 取父页下发的上下文
 *
 * 拿不到就是挂错了位置（比如有人把它直接挂到别的路由上）：直接抛，别静默渲染空白页。
 */
const apis = inject(APP_APIS_KEY) as AppApisContext | undefined;
if (!apis) throw new Error('AppApiModule 必须在 AppApis 内渲染');

const {
  systems,
  loading,
  error,
  onlyDisabled,
  filtering,
  busyKey,
  nodeKey,
  commonPermission,
  permissionKinds,
  enabledText,
  blockedTitle,
  isDangerous,
  hit,
  doToggle,
  onNodeChange,
  openEdit,
  clearFilters
} = apis;

/** 路由里的模块定位（系统内唯一） */
const systemKey = computed(() => String(route.params.systemKey || ''));
const groupKey = computed(() => String(route.params.groupKey || ''));

/** 所属系统 */
const system = computed(() => systems.value.find(s => s.key === systemKey.value) || null);

/** 当前模块（找不到时渲染空态，不抛错：删掉模块后旧深链仍要能给出解释） */
const group = computed(() => system.value?.groups.find(g => g.key === groupKey.value) || null);

/** 过滤后的接口（关键词与「只看已关闭」都来自父页） */
const rows = computed(() => (group.value ? group.value.apis.filter(hit) : []));

/** 模块的权限码概况：共同值优先，否则给"N 种" */
const permSummary = computed(() => {
  const g = group.value;
  if (!g) return '';
  const common = commonPermission(g);
  if (common) return common;
  const kinds = permissionKinds(g);
  return kinds > 1 ? `${kinds}${t(' 种权限')}` : '';
});

/** 回一级页（模块被删 / 深链失效时的出口） */
function backToList(): void {
  void router.push({ name: 'system-app-apis', params: { appId: String(route.params.appId || '') } });
}

/**
 * 打开"模块级"编辑
 *
 * `group` 是从 `system.groups` 里找出来的，所以两者同生同灭；这里把「可能为空」
 * 收口成一次判断，模板里就不用写非空断言了。
 */
function editGroup(): void {
  if (system.value && group.value) openEdit(system.value, group.value);
}

/**
 * 打开"接口级"编辑
 *
 * @param api 接口节点
 */
function editApi(api: AppApiNode): void {
  if (system.value && group.value) openEdit(system.value, group.value, api);
}
</script>

<template>
  <div class="apm">
    <!-- 定位失败：树还没回来（或正在回来）时先别下"模块不存在"的结论 -->
    <div v-if="!group" class="apm-state">
      <p v-if="loading || (systems.length === 0 && !error)" class="apm-state__text">
        <Loader2 :size="14" class="is-spinning" aria-hidden="true" /> {{ t('加载中…') }}
      </p>
      <template v-else>
        <p class="apm-state__text">{{ error || t('这个模块不存在，可能已经被移除。') }}</p>
        <button class="btn btn--sm" type="button" @click="backToList">{{ t('返回模块列表') }}</button>
      </template>
    </div>

    <template v-else>
      <!-- 模块头：名称 + 路径 / 权限码 / 规模 + 模块级开关 + 编辑 -->
      <header class="apm-head">
        <div class="apm-head__text">
          <h1 class="apm-head__name">{{ group.name || group.key }}</h1>
          <p class="apm-head__sub">
            <span class="mono apm-head__path">{{ group.prefix || system?.prefix || '—' }}</span>
            <span v-if="permSummary" class="chip chip--perm mono">{{ permSummary }}</span>
            <span class="apm-head__scale">{{ enabledText(group) }}</span>
          </p>
        </div>
        <span v-if="group.critical" class="apm-lock" :title="t('保护性接口：关闭后无法登录或无法管理，不允许关闭')">
          <Lock :size="13" aria-hidden="true" />
        </span>
        <label class="switch" :title="group.enabled ? t('已启用') : t('已关闭')">
          <input
            type="checkbox"
            :checked="group.enabled"
            :disabled="group.critical || busyKey === nodeKey(systemKey, groupKey)"
            :aria-label="`${group.name || group.key} ${t('开关')}`"
            @click.stop
            @change="onNodeChange($event, systemKey, groupKey)"
          />
          <span class="switch__track" />
        </label>
        <button
          class="apm-edit"
          type="button"
          :aria-label="`${t('编辑')} ${group.name || group.key}`"
          :title="t('编辑模块级：描述 / 登录要求 / IP 与角色白名单（影响本组）')"
          @click="editGroup"
        >
          <Pencil :size="13" aria-hidden="true" />
        </button>
      </header>

      <!-- 接口行：一行两行高（徽标 + 名称 / 路径小字），右侧开关与编辑 -->
      <div v-if="rows.length > 0" class="apm-rows">
        <div
          v-for="api in rows"
          :key="api.key"
          class="apm-row"
          :class="{ 'is-off': !api.enabled, 'is-blocked': Boolean(api.blockedBy) }"
        >
          <span class="apm-row__k">
            <span class="apm-row__line">
              <span v-if="api.method" class="api-method" :class="`api-method--${String(api.method).toLowerCase()}`">
                {{ api.method }}
              </span>
              <span class="apm-row__name" :class="{ 'is-danger': isDangerous(api.key) }">{{ api.name || api.key }}</span>
              <Lock
                v-if="api.critical"
                :size="12"
                class="apm-row__lock"
                :title="t('保护性接口：关闭后无法登录或无法管理，不允许关闭')"
              />
              <Lock v-else-if="api.requireLogin" :size="11" class="apm-row__lock is-faint" :title="t('要求登录')" />
              <span
                v-if="api.requirePermission && api.requirePermission !== commonPermission(group)"
                class="chip chip--perm mono"
                >{{ api.requirePermission }}</span
              >
            </span>
            <span class="apm-row__path mono" :title="api.key">{{ api.url || api.key }}</span>
          </span>
          <label class="switch" :title="api.enabled ? t('已启用') : t('已关闭')">
            <input
              type="checkbox"
              :checked="api.enabled"
              :disabled="api.critical || Boolean(api.blockedBy) || busyKey === nodeKey(systemKey, groupKey, api.key)"
              :title="blockedTitle(api)"
              :aria-label="`${api.name || api.key} ${t('开关')}`"
              @change="doToggle(systemKey, groupKey, api.key)"
            />
            <span class="switch__track" />
          </label>
          <button
            class="apm-edit"
            type="button"
            :disabled="Boolean(api.blockedBy)"
            :aria-label="`${t('编辑')} ${api.name || api.key}`"
            :title="api.blockedBy ? blockedTitle(api) : t('编辑描述 / 登录要求 / 白名单')"
            @click.stop="editApi(api)"
          >
            <Pencil :size="13" aria-hidden="true" />
          </button>
        </div>
      </div>

      <p v-else class="apm-empty">
        <template v-if="filtering">
          {{ onlyDisabled ? t('这个模块下没有已关闭的接口') : t('没有匹配的接口') }}
          <button class="apm-empty__clear" type="button" @click="clearFilters">{{ t('清除筛选') }}</button>
        </template>
        <template v-else>{{ t('这个模块还没有声明接口。') }}</template>
      </p>

      <p v-if="system && !system.enabled" class="apm-note">{{ t('所属系统的总开关已关闭 —— 这里的接口全部被前置拦截，先开启系统。') }}</p>
      <p v-else-if="!group.enabled" class="apm-note">{{ t('模块开关已关闭 —— 其下接口全部被前置拦截。') }}</p>
    </template>
  </div>
</template>

<style scoped>
.apm {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

/* ── 模块头 ─────────────────────────────────────────────── */

.apm-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 2px;
}

.apm-head__text {
  display: grid;
  flex: 1;
  gap: 3px;
  min-width: 0;
}

.apm-head__name {
  margin: 0;
  overflow: hidden;
  color: var(--mauth-text);
  font-size: 14px;
  font-weight: 620;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.apm-head__sub {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}

.apm-head__path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.apm-head__scale {
  color: var(--mauth-text-faint);
}

.apm-lock {
  display: inline-flex;
  flex: none;
  align-items: center;
  color: var(--mauth-text-faint);
}

/* ── 接口卡：一组行 = 一张圆角卡，行间靠邻接选择器描边 ───────── */

.apm-rows {
  overflow: hidden;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
}

.apm-rows > * + * {
  border-top: 1px solid var(--mauth-border);
}

.apm-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
}

.apm-row__k {
  display: grid;
  flex: 1;
  gap: 2px;
  min-width: 0;
}

.apm-row__line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.apm-row__name {
  overflow: hidden;
  color: var(--mauth-text);
  font-size: 12.5px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 写操作接口：名称加粗但不换色 —— 换色会和"已关闭"的灰撞在一起 */
.apm-row__name.is-danger {
  font-weight: 620;
}

.apm-row__path {
  overflow: hidden;
  color: var(--mauth-text-faint);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.apm-row__lock {
  flex: none;
  color: var(--mauth-text-faint);
}

.apm-row__lock.is-faint {
  opacity: 0.6;
}

/* 被祖先挂空：整行降一档，开关自己也会 disabled（title 里写了原因） */
.apm-row.is-blocked .apm-row__name,
.apm-row.is-blocked .apm-row__path {
  opacity: 0.55;
}

/* 自己关掉：名字变灰，路径再淡一点 —— 让人一眼扫出"哪些是不通的" */
.apm-row.is-off .apm-row__name {
  color: var(--mauth-text-faint);
}

.apm-row.is-off .apm-row__path {
  opacity: 0.7;
}

/* ── 徽标（方法 / 权限码） ───────────────────────────────── */

.api-method {
  flex: none;
  min-width: 42px;
  padding: 0 5px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface);
  color: var(--mauth-text-soft);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.2px;
  line-height: 16px;
  text-align: center;
}

.api-method--post {
  border-color: color-mix(in srgb, var(--mauth-primary) 35%, transparent);
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
  color: var(--mauth-primary);
}

.api-method--put,
.api-method--patch {
  border-color: color-mix(in srgb, var(--mauth-warning) 40%, transparent);
  background: var(--mauth-warning-soft);
  color: var(--mauth-warning);
}

.api-method--delete {
  border-color: color-mix(in srgb, var(--mauth-danger) 35%, transparent);
  background: var(--mauth-danger-soft);
  color: var(--mauth-danger);
}

.chip {
  display: inline-block;
  padding: 0 6px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-soft);
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
}

.chip--perm {
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
}

/* ── 编辑铅笔 ───────────────────────────────────────────── */

.apm-edit {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--mauth-radius-xs);
  background: none;
  color: var(--mauth-text-faint);
  cursor: pointer;
  opacity: 0.55;
  transition:
    opacity 0.12s ease,
    color 0.12s ease,
    border-color 0.12s ease;
}

.apm-edit:hover,
.apm-edit:focus-visible {
  border-color: var(--mauth-border);
  color: var(--mauth-primary);
  opacity: 1;
}

.apm-edit:disabled {
  cursor: not-allowed;
  opacity: 0.3;
}

/* ── 空态 / 提示 ─────────────────────────────────────────── */

.apm-empty,
.apm-state {
  margin: 0;
  padding: 26px 12px;
  color: var(--mauth-text-faint);
  font-size: 12.5px;
  line-height: 1.7;
  text-align: center;
}

.apm-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  border: 1px dashed var(--mauth-border);
  border-radius: var(--mauth-radius-md);
}

.apm-state__text {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
}

.apm-empty__clear {
  margin-left: 6px;
  padding: 1px 9px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-xs);
  background: none;
  color: var(--mauth-primary);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}

.apm-note {
  margin: 0;
  padding: 7px 9px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-soft);
  font-size: 11.5px;
  line-height: 1.6;
}

/* ── 开关（与父页同一套像素，纯 CSS） ─────────────────────── */

.switch {
  position: relative;
  display: inline-flex;
  flex: none;
  width: 34px;
  height: 18px;
  cursor: pointer;
}

.switch input {
  position: absolute;
  opacity: 0;
}

.switch__track {
  width: 100%;
  height: 100%;
  border-radius: var(--mauth-radius-xl);
  background: color-mix(in srgb, var(--mauth-text-faint) 40%, transparent);
  transition: background 0.15s ease;
}

.switch__track::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: var(--mauth-radius-xl);
  background: var(--mauth-switch-knob, var(--mauth-surface));
  box-shadow: var(--e1);
  transition: transform 0.15s ease;
}

.switch input:checked + .switch__track {
  background: var(--mauth-primary);
}

.switch input:checked + .switch__track::after {
  transform: translateX(16px);
}

.switch input:disabled + .switch__track {
  opacity: 0.5;
}

.switch input:focus-visible + .switch__track {
  outline: 2px solid var(--mauth-focus);
  outline-offset: 2px;
}

.is-spinning {
  animation: apm-spin 0.9s linear infinite;
}

@keyframes apm-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>

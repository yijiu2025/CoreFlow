<script setup lang="ts">
/**
 * 应用接口开关（一级页：模块列表 + 二级页出口）
 *
 * === 为什么从「一页三层表格」改成两级页面 ===
 * 旧版把 系统 / 模块 / 接口 压在一张可折叠表格里：101 个接口全展开时，一屏只能看到
 * 五六个模块，滚动条长度 ≈ 三层节点的总和；折叠态又只剩系统名，"这个应用有哪些模块"
 * 反而要一层层点开才知道。现在一级页只回答一个问题「有哪些模块」，二级页只回答
 * 「这个模块下有哪些接口」—— 每一屏的信息密度都对了。
 *
 * === 为什么必须用嵌套路由（而不是一个组件里切 state） ===
 * 一级页要**常驻**：桌面左栏不能每次点模块都重拉一次树 + 闪一下 loading，手机返回一级
 * 时也不该重新请求。所以一级页是父路由（`system-app-apis`），二级页是子路由
 * （`system-app-apis-module`），`<router-view>` 只换右栏/下半屏的内容：
 *   · 数据层由父页 `useAppApis()` 建一次，`provide(APP_APIS_KEY)` 下发，子页 `inject` 取；
 *   · 两页共用一份树 —— 开关后的本地回写、筛选状态、二次验证弹块都不需要二次拉取；
 *   · 能深链到某个模块（`/system/app/admin/apis/admin/dept`），返回键行为也自然。
 * 🔴 子路由必须带 `:systemKey`：`group.key` 只在系统内唯一（`groupKeyOf(systemKey, groupKey)`
 *    就是这个原因），只带 `:groupKey` 会在两个系统同名模块时串台。
 *
 * === 为什么不走 `<ThemeView>` ===
 * 同 `views/system/Apps.vue` 与 `views/settings/Theme.vue`：这是运维侧的配置面板，
 * 左右两栏之间是数据关系（模块 → 接口），不需要每个主题包 × 设备各写一份版式。
 *
 * === 手机与桌面是同一套版式，只差断点分支 ===
 * 桌面 = 左栏模块列表（常驻 320px）+ 右栏接口列表；手机 = 一级页只显示模块列表，
 * 二级页整屏显示接口列表（返回箭头由外壳的 `meta.stack` 给出）。
 * 🔴 分支一律用 `device !== 'mobile'` + 父级 modifier class，不写 `@media`（见 `scripts/check-styles.mjs`）。
 *
 * @author yijiu2025
 * @since 2026-11-21
 */
import { computed, onMounted, provide, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import {
  ChevronRight,
  Loader2,
  Lock,
  MailCheck,
  MousePointerClick,
  Pencil,
  RefreshCw,
  Search,
  X
} from 'lucide-vue-next';
import { listApps, type AppApiGroup, type AppApiSystem, type AppOverview } from '@/api/system';
import { APP_APIS_KEY, useAppApis } from '@/composables/useAppApis';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { appVisual } from '@/utils/appVisual';
import { invalidateCache } from '@/utils/requestCache';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const device = useRenderDevice();

/** 路由里的应用标识（`/system/app/:appId/apis`） */
const appId = computed(() => String(route.params.appId || ''));

/**
 * 当前选中的模块（来自子路由）
 *
 * 父页自己不解析模块 —— 只是用它判断「现在是不是二级页」，决定左栏是否该让位。
 */
const moduleKeys = computed(() => ({
  systemKey: String(route.params.systemKey || ''),
  groupKey: String(route.params.groupKey || '')
}));
const hasModule = computed(() => Boolean(moduleKeys.value.systemKey && moduleKeys.value.groupKey));

/**
 * 接口树与全部写操作（两级页面共用这一份）
 *
 * `onChanged` 只做「让缓存失效 + 刷新应用清单」：接口开关会改变应用卡片上的
 * 「N 个接口（M 关）」，不刷新的话返回列表页会看到旧数字。
 */
const apis = useAppApis(
  () => appId.value,
  () => {
    invalidateCache('app:');
    void loadApp();
  }
);
provide(APP_APIS_KEY, apis);

/* 解构是为了模板里少写一层 `apis.`；这些都是 ref / computed，模板自动解包 */
const {
  systems,
  loading,
  error,
  keyword,
  onlyDisabled,
  filtering,
  matchedCount,
  totalCount,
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
  nodeKey,
  commonPermission,
  permissionKinds,
  systemScale,
  enabledText,
  onNodeChange,
  confirmOff,
  sendChallengeCode,
  confirmStepUp,
  openEdit,
  saveEdit,
  confirmEditStepUp,
  togglePolicy,
  clearFilters,
  load
} = apis;

/* ── 应用名与图标（只影响页头；失败不阻断主功能） ─────────────── */

const apps = ref<AppOverview[]>([]);
const app = computed<AppOverview | null>(() => apps.value.find(a => a.appId === appId.value) || null);
const appName = computed(() => app.value?.name || appId.value);
const visual = computed(() => appVisual(appId.value));

/** 拉应用清单（页头显示名 + 图标语义色） */
async function loadApp(): Promise<void> {
  try {
    const res = await listApps();
    apps.value = res.apps;
  } catch {
    /* 忽略：页头退回 appId 即可，不因为清单失败挡住主功能 */
  }
}

/** 刷新：接口树 + 应用清单一起（页头那个刷新按钮的语义） */
function refresh(): void {
  void load();
  void loadApp();
}

/* ── 一级页：模块列表 ───────────────────────────────────────── */

/**
 * 关键词是否命中（模块自身 / 它下面任一接口）
 *
 * 🔴 这里**不吃「只看已关闭」**：那个筛选的语义只在接口层成立（模块行没有"关闭"这回事），
 *    让它参与模块过滤会出现"勾上之后左栏整片消失"，而右栏还在显示这个模块。
 *
 * @param group 模块节点
 * @returns 是否命中当前关键词
 */
function moduleHit(group: AppApiGroup): boolean {
  const k = keyword.value.trim().toLowerCase();
  if (!k) return true;
  const has = (v?: string | null): boolean => String(v || '').toLowerCase().includes(k);
  if (has(group.name) || has(group.key)) return true;
  return group.apis.some(a => has(a.name) || has(a.key) || has(a.requirePermission));
}

/**
 * 过滤后的模块视图（不改原树）
 *
 * 只保留「至少有一个模块命中」的系统 —— 否则搜一个词会看到一堆只有系统名的空节。
 */
const moduleView = computed<AppApiSystem[]>(() => {
  const out: AppApiSystem[] = [];
  for (const system of systems.value) {
    const groups = system.groups.filter(moduleHit);
    if (groups.length === 0) continue;
    out.push({ ...system, groups });
  }
  return out;
});

/**
 * 首屏是否还在等树
 *
 * `loading` 要等 composable 的 `onMounted` 才会翻 true，而第一帧已经渲染了 ——
 * 只看 `loading` 会在首帧闪一下"这个应用还没有接口系统"。所以把「树是空的且没报错」
 * 也算作加载中。
 */
const booting = computed(() => loading.value || (systems.value.length === 0 && !error.value));

/** 已关闭的接口数（页头「关闭 N」：只数接口层，与「N 个接口」同一口径） */
const offCount = computed(() => {
  let n = 0;
  for (const s of systems.value) {
    for (const g of s.groups) {
      for (const a of g.apis) if (!a.enabled) n += 1;
    }
  }
  return n;
});

/** 进二级页（模块接口列表） */
function openModule(systemKey: string, groupKey: string): void {
  void router.push({
    name: 'system-app-apis-module',
    params: { appId: appId.value, systemKey, groupKey }
  });
}

/** 取消关闭确认（模板里不直接给 ref 赋值，收在一处更好读） */
function cancelOff(): void {
  apis.pendingOff.value = null;
}

/** 关闭二次验证弹块 */
function closeStepUp(): void {
  apis.stepup.value = null;
}

/** 关闭编辑弹窗 */
function closeEdit(): void {
  apis.editing.value = null;
}

/** 编辑层级的中文名（弹窗标题旁的小徽标） */
const levelLabel = computed(() => {
  const lv = editing.value?.level;
  if (lv === 'system') return t('系统级');
  if (lv === 'group') return t('模块级');
  return t('接口级');
});

onMounted(() => {
  /* 接口树与二次验证策略由 composable 自己在 onMounted 里拉，这里只补页头需要的应用清单 */
  void loadApp();
});
</script>

<template>
  <div class="apx" :class="{ 'apx--desktop': device !== 'mobile' }">
    <!--
      页头：图标 + 名称 / appId · 规模 + 刷新（与 `AppDetail.vue` 同构）
      🔴 手机二级页不渲染：那一页的「我在哪个应用」由外壳顶栏 + 模块头已经说清楚了，
         再叠一层应用页头就是三行标题挤在 640px 里，接口行会被推到屏幕外。
    -->
    <header v-if="device !== 'mobile' || !hasModule" class="apx-head">
      <span class="apx-head__ico" :style="{ '--app-tone': visual.toneVar }" aria-hidden="true">
        <component :is="visual.icon" :size="20" />
      </span>
      <div class="apx-head__text">
        <!-- 手机不写标题：外壳顶栏已经渲染 route.meta.title，再写一遍会挤掉副行 -->
        <h1 v-if="device !== 'mobile'" class="apx-head__name">{{ appName }}{{ t(' · 接口开关') }}</h1>
        <p class="apx-head__sub">
          <span class="mono">{{ appId }}</span>
          <span class="apx-head__dot" aria-hidden="true">·</span>
          <span>{{ totalCount }} {{ t('个接口') }}</span>
          <template v-if="offCount">
            <span class="apx-head__dot" aria-hidden="true">·</span>
            <span>{{ t('关闭') }} <b class="apx-head__off">{{ offCount }}</b></span>
          </template>
        </p>
      </div>
      <div class="apx-head__acts">
        <button class="btn btn--ghost btn--sm" type="button" :disabled="loading" :aria-label="t('刷新')" @click="refresh">
          <RefreshCw :size="16" :class="{ 'is-spinning': loading }" aria-hidden="true" />
        </button>
      </div>
    </header>

    <!-- 工具条：搜索（模块名 / 接口名 / 路径 / 权限码）+ 二级页的「只看已关闭」 -->
    <div class="apx-tools">
      <label class="apx-search">
        <Search class="apx-search__ico" :size="15" aria-hidden="true" />
        <input
          v-model="keyword"
          class="input apx-search__input"
          type="search"
          :placeholder="t('搜索模块 / 接口 / 路径 / 权限码')"
          :aria-label="t('搜索模块与接口')"
        />
        <button v-if="keyword" class="apx-search__clear" type="button" :aria-label="t('清除搜索')" @click="keyword = ''">
          <X :size="13" aria-hidden="true" />
        </button>
      </label>
      <button
        v-if="hasModule"
        class="apx-chip"
        :class="{ 'is-on': onlyDisabled }"
        type="button"
        :aria-pressed="onlyDisabled"
        @click="onlyDisabled = !onlyDisabled"
      >
        {{ t('只看已关闭') }}
      </button>
      <span class="apx-tools__spacer" />
      <span v-if="filtering" class="apx-tools__match">{{ t('匹配') }} {{ matchedCount }} / {{ totalCount }}</span>
    </div>

    <p v-if="error" class="apx-error" role="alert">{{ error }}</p>

    <!-- 关闭前的影响面确认：跨两级共用（状态来自同一个 context） -->
    <div v-if="pendingOff" class="apx-confirm" role="alert">
      <span class="apx-confirm__text">
        {{ t('关闭「') }}{{ pendingOff.label }}{{ t('」将影响') }}<b>{{ pendingOff.total }}</b
        >{{ t('个接口') }}<template v-if="pendingOff.writes"
          >{{ t('，其中') }}<b>{{ pendingOff.writes }}</b>{{ t('个是写操作') }}</template
        >
      </span>
      <button class="btn btn--sm" type="button" @click="cancelOff">{{ t('取消') }}</button>
      <button class="btn btn--primary btn--sm" type="button" @click="confirmOff">{{ t('确认关闭') }}</button>
    </div>

    <!-- 二次验证：内联展开，不走弹窗（弹窗会盖住"到底要关哪个接口"） -->
    <div v-if="stepup" class="apx-stepup">
      <div class="apx-stepup__head">
        <MailCheck :size="14" aria-hidden="true" />
        <span>{{ t('变更接口开关需要邮箱验证') }}</span>
        <button class="apx-stepup__cancel" type="button" @click="closeStepUp">{{ t('取消') }}</button>
      </div>
      <div class="apx-stepup__body">
        <template v-if="!stepup.challengeId">
          <input
            v-model="stepup.reason"
            class="input apx-stepup__input"
            maxlength="200"
            :placeholder="t('变更原因（至少 4 个字，会写进审计）')"
            :aria-label="t('变更原因')"
          />
          <button class="btn btn--primary btn--sm" type="button" :disabled="sending" @click="sendChallengeCode">
            <Loader2 v-if="sending" :size="14" class="is-spinning" aria-hidden="true" />
            {{ sending ? t('发送中…') : t('发送验证码') }}
          </button>
        </template>
        <template v-else>
          <input
            v-model="code"
            class="input apx-stepup__input"
            inputmode="numeric"
            maxlength="8"
            :placeholder="t('输入验证码')"
            :aria-label="t('验证码')"
          />
          <button class="btn btn--primary btn--sm" type="button" :disabled="verifying" @click="confirmStepUp">
            <Loader2 v-if="verifying" :size="14" class="is-spinning" aria-hidden="true" />
            {{ verifying ? t('核验中…') : t('核验并保存') }}
          </button>
          <span class="apx-stepup__hint">{{ t('已发送至') }} {{ stepup.maskedTarget }}</span>
        </template>
      </div>
    </div>

    <div class="apx-cols">
      <!--
        左栏：模块列表
        桌面常驻；手机只在"没有选中模块"（一级页）时出现 —— 二级页整屏交给接口列表。
      -->
      <section v-if="device !== 'mobile' || !hasModule" class="apx-col apx-col--modules" :aria-label="t('模块列表')">
        <p v-if="booting" class="apx-empty">
          <Loader2 :size="14" class="is-spinning" aria-hidden="true" /> {{ t('加载中…') }}
        </p>

        <template v-for="system in moduleView" :key="system.key">
          <header class="apx-sec">
            <span class="apx-sec__k">
              <span class="apx-sec__name">{{ system.name || system.key }}</span>
              <span class="apx-sec__sub mono">{{ system.prefix || '—' }}</span>
            </span>
            <span class="apx-sec__v">{{ systemScale(system) }}</span>
            <span v-if="system.critical" class="apx-lock" :title="t('保护性接口：关闭后无法登录或无法管理，不允许关闭')">
              <Lock :size="13" aria-hidden="true" />
            </span>
            <label class="switch" :title="system.enabled ? t('已启用') : t('已关闭')">
              <input
                type="checkbox"
                :checked="system.enabled"
                :disabled="system.critical || busyKey === nodeKey(system.key)"
                :aria-label="`${system.name || system.key} ${t('开关')}`"
                @click.stop
                @change="onNodeChange($event, system.key)"
              />
              <span class="switch__track" />
            </label>
            <button
              class="apx-edit"
              type="button"
              :aria-label="`${t('编辑')} ${system.name || system.key}`"
              :title="t('编辑系统级：描述 / 登录要求 / IP 与角色白名单（影响整域）')"
              @click="openEdit(system)"
            >
              <Pencil :size="13" aria-hidden="true" />
            </button>
          </header>

          <div class="apx-rows">
            <button
              v-for="group in system.groups"
              :key="group.key"
              class="apx-row apx-row--link"
              :class="{ 'is-active': hasModule && moduleKeys.systemKey === system.key && moduleKeys.groupKey === group.key }"
              type="button"
              @click="openModule(system.key, group.key)"
            >
              <span class="apx-row__k">
                <span class="apx-row__name">{{ group.name || group.key }}</span>
                <span v-if="commonPermission(group)" class="apx-row__sub mono">{{ commonPermission(group) }}</span>
                <span v-else-if="permissionKinds(group) > 1" class="apx-row__sub">
                  {{ permissionKinds(group) }}{{ t(' 种权限') }}
                </span>
              </span>
              <span class="apx-row__v" :class="{ 'is-warn': group.apis.some(a => !a.enabled) }">{{ enabledText(group) }}</span>
              <ChevronRight class="apx-row__chev" :size="16" aria-hidden="true" />
            </button>
          </div>
        </template>

        <p v-if="!booting && moduleView.length === 0" class="apx-empty">
          <template v-if="filtering">
            {{ t('没有匹配的模块') }}
            <button class="apx-empty__clear" type="button" @click="clearFilters">{{ t('清除筛选') }}</button>
          </template>
          <template v-else>
            {{ t('这个应用还没有声明归属的接口系统 —— 在') }}
            <code>src/api/&lt;system&gt;/system.json</code>
            {{ t('里写上 app_id 或 owner_app_id 即可接入。') }}
          </template>
        </p>
      </section>

      <!-- 右栏：子路由（桌面）/ 手机二级页。手机一级页不渲染这一栏，避免留一块空白 -->
      <section v-if="device !== 'mobile' || hasModule" class="apx-col apx-col--apis">
        <router-view v-if="hasModule" />
        <div v-else class="apx-empty apx-empty--hint">
          <MousePointerClick :size="18" aria-hidden="true" />
          <p>{{ t('从左侧选一个模块查看它的接口') }}</p>
        </div>
      </section>
    </div>

    <!-- 二次验证策略：只在"看得见模块列表"的那一屏出现（二级页整屏时让位给接口） -->
    <section v-if="device !== 'mobile' || !hasModule" class="apx-policy">
      <span class="apx-policy__label"><Lock :size="12" aria-hidden="true" /> {{ t('变更二次验证') }}</span>
      <span class="apx-policy__state" :class="{ 'is-off': !policy.requireStepUp }">
        {{ policy.requireStepUp ? t('已启用') : t('已关闭') }}
      </span>
      <label v-if="policy.canEdit" class="switch" :title="t('仅超级管理员可调整')">
        <input
          type="checkbox"
          :checked="policy.requireStepUp"
          :disabled="policyBusy"
          :aria-label="t('变更二次验证')"
          @change="togglePolicy"
        />
        <span class="switch__track" />
      </label>
      <span class="apx-policy__note">{{ t('关闭接口、改权限设定都需要邮箱验证码，并写进审计。') }}</span>
    </section>

    <!--
      编辑节点：描述 / 登录要求 / 白名单（三层同构）。
      🔴 必须 Teleport 到 body：`position: fixed` 只要祖先链上有 transform / filter，
         就会相对那个祖先定位并被 `overflow: hidden` 裁掉 —— 表现是"点编辑没反应"。
    -->
    <Teleport to="body">
      <div v-if="editing" class="modal-mask" v-mask-close="closeEdit">
        <div class="modal modal--md apx-dialog" role="dialog" aria-modal="true" aria-labelledby="apx-edit-title">
          <header class="modal__head">
            <div class="apx-dialog__titles">
              <h3 id="apx-edit-title" class="modal__title">{{ t('编辑') }}「{{ editing.name }}」</h3>
              <p class="apx-dialog__meta">
                <span class="apx-dialog__lv">{{ levelLabel }}</span>
                <span class="mono apx-dialog__path" :title="editing.path">{{ editing.path }}</span>
                <span class="mono apx-dialog__perm">{{ editing.perm }}</span>
              </p>
            </div>
            <button class="btn btn--ghost btn--sm btn--icon" type="button" :aria-label="t('关闭')" @click="closeEdit">
              <X :size="16" aria-hidden="true" />
            </button>
          </header>

          <div class="modal__body apx-dialog__body">
            <p v-if="editing.level !== 'api'" class="apx-dialog__scope">
              {{ t('这一层是整块的默认门槛：改动会影响其下') }} <b>{{ editing.scopeCount }}</b> {{ t('个接口。') }}
            </p>

            <label class="field">
              <span class="field__label">{{ t('描述') }}</span>
              <input v-model="editing.description" class="input" maxlength="200" :placeholder="t('会显示在接口列表里')" />
            </label>

            <div class="field apx-dialog__row">
              <span class="field__label">{{ t('要求登录') }}</span>
              <label class="switch">
                <input v-model="editing.requireLogin" type="checkbox" :aria-label="t('要求登录')" />
                <span class="switch__track" />
              </label>
              <span class="apx-dialog__hint" :class="{ 'is-danger': !editing.requireLogin }">
                {{ editing.requireLogin ? t('匿名请求会被拒（推荐）') : t('关掉后匿名可访问 —— 仅公开接口才这样做') }}
              </span>
            </div>

            <label class="field">
              <span class="field__label">{{ t('IP 白名单') }}</span>
              <input v-model="editing.ips" class="input" :placeholder="t('逗号分隔，如 10.0.0.1, 192.168.1.0/24；留空 = 不限制')" />
            </label>

            <label class="field">
              <span class="field__label">{{ t('角色白名单') }}</span>
              <input v-model="editing.roles" class="input" :placeholder="t('逗号分隔角色编码；留空 = 不限制')" />
            </label>

            <label class="field">
              <span class="field__label">{{ t('变更原因') }}</span>
              <input
                v-model="editing.reason"
                class="input"
                maxlength="200"
                :placeholder="t('至少 4 个字，写进审计（保存需要二次验证时必填）')"
              />
            </label>

            <label v-if="editing.challengeId" class="field">
              <span class="field__label">{{ t('验证码（已发送至') }} {{ editing.maskedTarget }}）</span>
              <input v-model="editing.code" class="input" inputmode="numeric" maxlength="8" :placeholder="t('输入验证码')" />
            </label>

            <p class="apx-dialog__note">{{ t('权限码不在这里改：它是代码级授权声明，只读展示。') }}</p>
          </div>

          <footer class="modal__foot">
            <button class="btn btn--sm" type="button" :disabled="editing.busy" @click="closeEdit">{{ t('取消') }}</button>
            <button
              v-if="!editing.challengeId"
              class="btn btn--primary btn--sm"
              type="button"
              :disabled="editing.busy || !editDirty"
              @click="saveEdit"
            >
              <Loader2 v-if="editing.busy" :size="14" class="is-spinning" aria-hidden="true" />
              {{ t('保存') }}
            </button>
            <button
              v-else
              class="btn btn--primary btn--sm"
              type="button"
              :disabled="editing.busy || !editing.code.trim()"
              @click="confirmEditStepUp"
            >
              <Loader2 v-if="editing.busy" :size="14" class="is-spinning" aria-hidden="true" />
              {{ t('核验并保存') }}
            </button>
          </footer>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
/* ── 容器 ───────────────────────────────────────────────── */

.apx {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  min-width: 0;
}

/* ── 页头（与 AppDetail 的 appd-head 同一条口径） ─────────── */

.apx-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.apx-head__ico {
  --app-tone: var(--mauth-primary);
  display: grid;
  place-items: center;
  flex: none;
  width: 42px;
  height: 42px;
  border-radius: var(--mauth-radius-md);
  background: color-mix(in srgb, var(--app-tone) 12%, var(--mauth-surface));
  color: var(--app-tone);
}

.apx-head__text {
  display: grid;
  flex: 1 1 160px;
  gap: 3px;
  min-width: 0;
}

.apx-head__name {
  margin: 0;
  font-size: 17px;
  font-weight: 650;
  letter-spacing: -0.012em;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

.apx-head__sub {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  margin: 0;
  font-size: 11.5px;
  color: var(--mauth-text-faint);
}

.apx-head__dot {
  opacity: 0.6;
}

.apx-head__off {
  color: var(--mauth-danger);
  font-weight: 600;
}

.apx-head__acts {
  display: flex;
  align-items: center;
  flex: none;
  gap: 6px;
  margin-left: auto;
}

/* ── 工具条 ─────────────────────────────────────────────── */

.apx-tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.apx-search {
  position: relative;
  display: flex;
  flex: 1 1 220px;
  max-width: 420px;
  min-width: 0;
}

.apx-search__ico {
  position: absolute;
  top: 50%;
  left: 10px;
  transform: translateY(-50%);
  color: var(--mauth-text-faint);
  pointer-events: none;
}

.apx-search__input {
  padding-right: 30px;
  padding-left: 32px;
}

.apx-search__clear {
  position: absolute;
  top: 50%;
  right: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  transform: translateY(-50%);
  border: 0;
  border-radius: var(--mauth-radius-xs);
  background: transparent;
  color: var(--mauth-text-faint);
  cursor: pointer;
}

.apx-search__clear:hover {
  background: var(--mauth-hover);
  color: var(--mauth-text);
}

.apx-chip {
  flex: none;
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
  color: var(--mauth-text-soft);
  font-size: 12px;
  cursor: pointer;
}

.apx-chip.is-on {
  border-color: var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
  color: var(--mauth-primary);
}

.apx-tools__spacer {
  margin-left: auto;
}

.apx-tools__match {
  font-size: 12px;
  color: var(--mauth-text-faint);
}

.apx-error {
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-danger-soft);
  color: var(--mauth-danger);
  font-size: 12px;
}

/* ── 关闭确认条 ─────────────────────────────────────────── */

.apx-confirm {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid color-mix(in srgb, var(--mauth-danger) 32%, transparent);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-danger-soft);
  font-size: 12px;
  color: var(--mauth-text);
}

.apx-confirm__text {
  flex: 1 1 200px;
  min-width: 0;
}

.apx-confirm__text b {
  font-weight: 600;
  color: var(--mauth-danger);
}

/* ── 二次验证（内联） ───────────────────────────────────── */

.apx-stepup {
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-primary) 6%, var(--mauth-surface));
}

.apx-stepup__head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px 0;
  font-size: 12px;
  color: var(--mauth-text-soft);
}

.apx-stepup__cancel {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: var(--mauth-text-faint);
  font-size: 12px;
  cursor: pointer;
}

.apx-stepup__body {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 12px 10px;
}

.apx-stepup__input {
  flex: 1 1 200px;
  min-width: 0;
}

.apx-stepup__hint {
  font-size: 11.5px;
  color: var(--mauth-text-faint);
}

/* ── 两栏骨架 ───────────────────────────────────────────── */

.apx-cols {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

/* 桌面：左栏 320px 常驻，右栏吃掉剩余宽度。手机保持上下堆叠（一级页只有左栏） */
.apx--desktop .apx-cols {
  display: grid;
  grid-template-columns: minmax(0, 320px) minmax(0, 1fr);
  align-items: start;
  gap: 16px;
}

.apx-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

/* ── 系统分节头 ─────────────────────────────────────────── */

.apx-sec {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 0 2px;
}

.apx-sec__k {
  display: grid;
  flex: 1;
  gap: 1px;
  min-width: 0;
}

.apx-sec__name {
  overflow: hidden;
  color: var(--mauth-text);
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.apx-sec__sub {
  overflow: hidden;
  color: var(--mauth-text-faint);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.apx-sec__v {
  flex: none;
  color: var(--mauth-text-faint);
  font-size: 11px;
  white-space: nowrap;
}

.apx-lock {
  display: inline-flex;
  flex: none;
  align-items: center;
  color: var(--mauth-text-faint);
}

/* ── 一组行 = 一张圆角卡（与 Apps.vue 的 apps-sec__rows 同一套写法） ── */

.apx-rows {
  overflow: hidden;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
}

.apx-rows > * + * {
  border-top: 1px solid var(--mauth-border);
}

.apx-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 46px;
  padding: 8px 10px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
}

.apx-row--link {
  position: relative;
  cursor: pointer;
}

.apx-row--link:hover,
.apx-row--link:focus-visible {
  background: var(--mauth-hover);
}

/* 当前选中的模块：左栏留一个"你在哪"的锚点（桌面才有意义，手机二级页左栏不渲染）
   🔴 用伪元素画竖条，不用 `box-shadow: inset`：裸长度会触发 check:styles 的 shadow 基线 */
.apx-row--link.is-active {
  background: color-mix(in srgb, var(--mauth-primary) 8%, transparent);
}

.apx-row--link.is-active::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 2px;
  background: var(--mauth-primary);
}

.apx-row__k {
  display: grid;
  flex: 1;
  gap: 2px;
  min-width: 0;
}

.apx-row__name {
  overflow: hidden;
  color: var(--mauth-text);
  font-size: 12.5px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.apx-row__sub {
  overflow: hidden;
  color: var(--mauth-text-faint);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.apx-row__v {
  flex: none;
  color: var(--mauth-text-faint);
  font-size: 11px;
  white-space: nowrap;
}

.apx-row__v.is-warn {
  color: var(--mauth-danger);
}

.apx-row__chev {
  flex: none;
  color: var(--mauth-text-faint);
}

/* ── 编辑铅笔：默认淡出，hover / 键盘聚焦时出现 ─────────────── */

.apx-edit {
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

.apx-edit:hover,
.apx-edit:focus-visible {
  border-color: var(--mauth-border);
  color: var(--mauth-primary);
  opacity: 1;
}

/* ── 空态 ───────────────────────────────────────────────── */

.apx-empty {
  margin: 0;
  padding: 26px 12px;
  color: var(--mauth-text-faint);
  font-size: 12.5px;
  line-height: 1.7;
  text-align: center;
}

.apx-empty--hint {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  border: 1px dashed var(--mauth-border);
  border-radius: var(--mauth-radius-md);
}

.apx-empty--hint p {
  margin: 0;
}

.apx-empty__clear {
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

/* ── 策略行 ─────────────────────────────────────────────── */

.apx-policy {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 2px 0;
  border-top: 1px solid var(--mauth-border);
  color: var(--mauth-text-faint);
  font-size: 12px;
}

.apx-policy__label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.apx-policy__state {
  color: var(--mauth-text-soft);
}

.apx-policy__state.is-off {
  color: var(--mauth-danger);
}

.apx-policy__note {
  flex: 1 1 200px;
  min-width: 0;
  font-size: 11.5px;
}

/* ── 开关（纯 CSS，不引组件库；与旧版逐像素一致） ─────────── */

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

/* checkbox 本体是隐藏的：焦点环必须画在轨道上，否则键盘用户看不出焦点在哪 */
.switch input:focus-visible + .switch__track {
  outline: 2px solid var(--mauth-focus);
  outline-offset: 2px;
}

/* ── 编辑弹窗（外壳由全局 .modal-mask / .modal 给，这里只补内容） ── */

.apx-dialog__titles {
  flex: 1;
  min-width: 0;
}

.apx-dialog__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin: 4px 0 0;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}

.apx-dialog__lv {
  flex: none;
  padding: 0 6px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-soft);
  font-size: 11px;
  line-height: 18px;
}

.apx-dialog__path,
.apx-dialog__perm {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.apx-dialog__body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.apx-dialog__scope {
  margin: 0;
  padding: 7px 9px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-soft);
  font-size: 11.5px;
  line-height: 1.6;
}

.apx-dialog__scope b {
  color: var(--mauth-text);
}

.apx-dialog__row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.apx-dialog__hint {
  flex: 1;
  min-width: 0;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}

.apx-dialog__hint.is-danger {
  color: var(--mauth-danger);
}

.apx-dialog__note {
  margin: 0;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}

/* ── 转圈 ───────────────────────────────────────────────── */

.is-spinning {
  animation: apx-spin 0.9s linear infinite;
}

@keyframes apx-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>

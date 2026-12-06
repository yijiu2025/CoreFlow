<script setup lang="ts">
/**
 * 我的 · 苹果玻璃版（iOS 设置风格重排）
 *
 * 布局参考 iOS「设置」：圆形头像身份卡 → 一个大圆角卡片承载全部菜单
 * （图标 + 标题 + 右值/箭头 + 细分隔线）→ 底部居中「退出登录」。
 *
 * 🔴 功能排全：个人资料 / 账号与安全 / 偏好设置 / 通知设置 / 数据管理 /
 *    隐私设置 / 帮助与反馈 / 关于后台管理 / 消息中心 / 操作日志 / 深色模式 / 语言。
 *    全部走既有路由与 store，不新增接口；版本号常量需与 package.json 同步。
 * 🔴 数据全部来自 auth.me 真实字段，不虚构业务指标。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import {
  BellRing,
  ChevronRight,
  Database,
  Inbox,
  Info,
  Languages,
  LifeBuoy,
  LockKeyhole,
  Moon,
  Palette,
  ScrollText,
  ShieldCheck,
  Sparkles,
  UserRound
} from 'lucide-vue-next';
import AppSwitch from '@/components/ui/AppSwitch.vue';
import AvatarEditor from '@/components/business/AvatarEditor.vue';
import { useLocale } from '@/composables/useLocale';
import { useAuthStore } from '@/stores/auth';
import { useMessagesStore } from '@/stores/messages';
import { useThemeStore } from '@/stores/theme';
import type { AppLocale } from '@/i18n';

const { t } = useI18n();
const auth = useAuthStore();
const router = useRouter();
const themeStore = useThemeStore();
const { locale, setLocale } = useLocale();

const APP_VERSION = '0.1.0';

const displayName = computed(() => auth.me?.profile?.nickname || auth.me?.username || t('未登录'));
const avatarUrl = computed(() => auth.me?.profile?.avatar || '');
const initial = computed(() => displayName.value.slice(0, 1).toUpperCase());
const roleCount = computed(() => auth.me?.roles?.length ?? 0);
const deptName = computed(() => auth.me?.deptName || t('未分配'));
const primaryRole = computed(() => auth.me?.roles?.[0] || t('成员'));
const email = computed(() => auth.me?.email || t('未绑定'));
const isSuperAdmin = computed(
  () => auth.me?.roles?.includes('superadmin') || auth.me?.permissions?.includes('*')
);
const isDark = computed(() => themeStore.isDark);
const localeLabel = computed(() => (locale.value === 'zh-CN' ? t('中文') : 'English'));

/** 头像编辑页开关：点头像打开全屏编辑页（不是跳资料页） */
const avatarEditorOpen = ref(false);

/** 主菜单：整行可点，跳转既有设置页 */
const menu = computed(() => [
  { key: 'profile', icon: UserRound, label: t('个人资料'), to: '/settings/profile', value: '' },
  { key: 'center', icon: ShieldCheck, label: t('账号与安全'), to: '/settings/center', value: '' },
  {
    key: 'theme',
    icon: Palette,
    label: t('偏好设置'),
    to: '/settings/theme',
    value: themeStore.packageId
  },
  { key: 'notice', icon: BellRing, label: t('通知设置'), to: '/settings/notice', value: '' },
  { key: 'data', icon: Database, label: t('数据管理'), to: '/settings/data', value: '' },
  { key: 'privacy', icon: LockKeyhole, label: t('隐私设置'), to: '/settings/privacy', value: '' },
  { key: 'help', icon: LifeBuoy, label: t('帮助与反馈'), to: '/settings/help', value: '' },
  {
    key: 'about',
    icon: Info,
    label: t('关于后台管理'),
    to: '/settings/about',
    value: `v${APP_VERSION}`
  },
  { key: 'messages', icon: Inbox, label: t('消息中心'), to: '/settings/messages', value: '' },
  { key: 'logs', icon: ScrollText, label: t('我的操作日志'), to: '/settings/logs', value: '' }
]);

function toggleLocale(): void {
  const next: AppLocale = locale.value === 'zh-CN' ? 'en-US' : 'zh-CN';
  setLocale(next);
}

async function signOut(): Promise<void> {
  await auth.logout();
  useMessagesStore().reset();
  router.replace('/login');
}
</script>

<template>
  <div class="me">
    <!-- 身份卡：头像单独可点（打开全屏头像编辑页），点文字区才进个人资料 -->
    <div class="me-hero">
      <span class="me-hero__glow"></span>
      <button
        class="me-hero__avatar"
        type="button"
        :aria-label="t('更换头像')"
        @click="avatarEditorOpen = true"
      >
        <img v-if="avatarUrl" :src="avatarUrl" alt="" />
        <template v-else>{{ initial }}</template>
      </button>
      <button class="me-hero__text" type="button" @click="router.push('/settings/profile')">
        <span class="me-hero__name">
          {{ displayName }}
          <Sparkles v-if="isSuperAdmin" :size="12" class="me-hero__crown" />
        </span>
        <span class="me-hero__sub">{{ primaryRole }} · {{ deptName }} · {{ roleCount }} {{ t('角色') }}</span>
        <span class="me-hero__email">{{ email }}</span>
      </button>
      <button class="me-hero__act" type="button" :aria-label="t('个人资料')" @click="router.push('/settings/profile')">
        <ChevronRight :size="17" />
      </button>
    </div>

    <!-- 主卡片：iOS 风格单卡片列表 -->
    <div class="gl-card me-list">
      <button
        v-for="item in menu"
        :key="item.key"
        class="me-row"
        type="button"
        @click="router.push(item.to)"
      >
        <span class="me-row__ico"><component :is="item.icon" :size="17" :stroke-width="1.9" /></span>
        <span class="me-row__title">{{ item.label }}</span>
        <span v-if="item.value" class="me-row__value mono">{{ item.value }}</span>
        <ChevronRight class="me-row__chev" :size="15" />
      </button>

      <div class="me-row">
        <span class="me-row__ico"><Moon :size="17" :stroke-width="1.9" /></span>
        <span class="me-row__title">{{ t('深色模式') }}</span>
        <AppSwitch :model-value="isDark" :label="t('深色模式')" @update:model-value="themeStore.toggleTheme()" />
      </div>

      <button class="me-row" type="button" @click="toggleLocale">
        <span class="me-row__ico"><Languages :size="17" :stroke-width="1.9" /></span>
        <span class="me-row__title">{{ t('语言') }}</span>
        <span class="me-row__value">{{ localeLabel }}</span>
        <ChevronRight class="me-row__chev" :size="15" />
      </button>
    </div>

    <!-- 底部退出登录 -->
    <button class="me-logout" type="button" @click="signOut">{{ t('退出登录') }}</button>

    <!-- 全屏头像编辑页：点头像打开，改完同步 auth.me.profile，本页头像即时更新 -->
    <AvatarEditor
      v-model:open="avatarEditorOpen"
      :avatar="avatarUrl"
      :initial="initial"
      :nickname="displayName"
    />
  </div>
</template>

<style scoped>
.me {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* ── 身份卡 ─────────────────────────────────────────────── */
.me-hero {
  position: relative;
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  overflow: hidden;
  padding: 18px 16px;
  border: 1px solid color-mix(in srgb, var(--mauth-primary) 16%, transparent);
  border-radius: var(--gl-r-lg, 22px);
  background: linear-gradient(
    118deg,
    color-mix(in srgb, var(--mauth-primary) 12%, var(--mauth-surface)),
    var(--mauth-surface) 62%
  );
  box-shadow: var(--e2);
  color: var(--mauth-text);
  font: inherit;
  text-align: left;
}
.me-hero__glow {
  position: absolute;
  top: -56px;
  right: -24px;
  width: 160px;
  height: 160px;
  border-radius: 50%;
  background: radial-gradient(circle, color-mix(in srgb, var(--mauth-primary) 20%, transparent), transparent 70%);
  pointer-events: none;
}
.me-hero__avatar {
  position: relative;
  display: inline-flex;
  flex: none;
  width: 62px;
  height: 62px;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  padding: 0;
  border: 2px solid color-mix(in srgb, var(--mauth-primary) 38%, var(--mauth-surface));
  border-radius: 50%;
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
  font: inherit;
  font-size: 24px;
  font-weight: 700;
  cursor: pointer;
}
.me-hero__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.me-hero__text {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--mauth-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.me-hero__name {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
  font-size: 18px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.me-hero__crown {
  flex: none;
  color: var(--mauth-primary);
}
.me-hero__sub {
  overflow: hidden;
  color: var(--mauth-text-soft);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.me-hero__email {
  overflow: hidden;
  color: var(--mauth-text-faint);
  font-size: 11px;
  letter-spacing: .1px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.me-hero__act {
  position: relative;
  flex: none;
  padding: 4px;
  border: 0;
  background: none;
  color: var(--mauth-text-faint);
  cursor: pointer;
}

/* ── 主卡片列表 ─────────────────────────────────────────── */
.me-list {
  overflow: hidden;
  padding: 0;
}
.me-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 52px;
  padding: 10px 14px;
  border: 0;
  background: none;
  color: var(--mauth-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.me-row + .me-row {
  border-top: 1px solid var(--mauth-border);
}
.me-row__ico {
  display: grid;
  place-items: center;
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: var(--gl-r-sm, 10px);
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
}
.me-row__title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 13.5px;
  font-weight: 550;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.me-row__value {
  flex: none;
  max-width: 45%;
  overflow: hidden;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.me-row__chev {
  flex: none;
  color: var(--mauth-text-faint);
}

/* ── 退出登录 ───────────────────────────────────────────── */
.me-logout {
  width: 100%;
  min-height: 44px;
  margin-top: 2px;
  border: 0;
  background: none;
  color: var(--mauth-danger);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
</style>

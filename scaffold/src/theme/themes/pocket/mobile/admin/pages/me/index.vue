<script setup lang="ts">
/**
 * 我的 —— 微信版 · 设置页
 *
 * 版式照微信「设置」：身份卡 → 若干「灰字组标题 + 白块 cell 列表」→ 底部红字退出登录。
 * 全部结构复用 `kit/lists.css` 的 `.wxcells` / `.wxcell` / `.wxme`，本页不新增观感样式。
 *
 * 🔴 功能排全（与珍珠玻璃版对齐，不新增接口）：
 *    个人资料 / 账号与安全 / 登录设备管理 / 深色模式 / 偏好设置 / 语言 /
 *    通知设置 / 消息中心 / 我的操作日志 / 数据管理 / 隐私设置 / 帮助与反馈 /
 *    关于后台管理 / 退出登录。
 * 🔴 「外观与主题」不再单列一组界面风格胶囊：用户要求外观统一进「偏好设置」
 *    （`/settings/theme` 里三档背景/配色/版式都在），这里只显示当前风格名做右值。
 * 🔴 点头像打开全屏头像编辑页（与珍珠玻璃版同一交互），点文字区才进个人资料。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import { computed, ref, watch } from 'vue';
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
  LogOut,
  MonitorSmartphone,
  Moon,
  Palette,
  ScrollText,
  ShieldCheck,
  UserRound
} from 'lucide-vue-next';
import AppSwitch from '@/components/ui/AppSwitch.vue';
import AvatarEditor from '@/components/business/AvatarEditor.vue';
import { useLocale } from '@/composables/useLocale';
import { themePackageOptions } from '@/composables/useThemePackage';
import { useAuthStore } from '@/stores/auth';
import { useMessagesStore } from '@/stores/messages';
import { useThemeStore } from '@/stores/theme';
import type { AppLocale } from '@/i18n';

const auth = useAuthStore();
const router = useRouter();
const themeStore = useThemeStore();

/** 语言（唯一入口：useLocale 收口了持久化与 html lang） */
const { t, locale, setLocale } = useLocale();

/** 版本号：与 package.json 保持一致，关于页同源展示 */
const APP_VERSION = '0.1.0';

/** 头像加载失败标记（换头像 / 文件被清理时回落到首字母） */
const avatarBroken = ref(false);
watch(
  () => auth.me?.profile?.avatar,
  () => {
    avatarBroken.value = false;
  }
);

/** 头像编辑页开关：点头像打开全屏编辑页（不是跳资料页） */
const avatarEditorOpen = ref(false);

const displayName = computed(() => auth.me?.profile?.nickname || auth.me?.username || t('未登录'));
const avatarUrl = computed(() => auth.me?.profile?.avatar || '');
const initial = computed(() => displayName.value.slice(0, 1).toUpperCase());
const primaryRole = computed(() => auth.me?.roles?.[0] || t('成员'));
const deptName = computed(() => auth.me?.deptName || t('未分配'));
const email = computed(() => auth.me?.email || t('未绑定邮箱'));

const isDark = computed(() => themeStore.isDark);

/** 语言右值：微信的设置页也是「当前值 + 箭头」，不是勾选列表 */
const localeLabel = computed(() => (locale.value === 'zh-CN' ? t('中文') : 'English'));

/** 当前界面风格名（换包后立刻跟着变），只做「偏好设置」的右值 */
const packageName = computed(
  () => themePackageOptions().find(item => item.id === themeStore.packageId)?.name || ''
);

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
  <div>
    <!-- 身份卡：头像单独可点（打开全屏头像编辑页），点文字区才进个人资料 -->
    <div class="wxme">
      <button
        class="wxme__avatar"
        type="button"
        :aria-label="t('更换头像')"
        @click="avatarEditorOpen = true"
      >
        <img v-if="avatarUrl && !avatarBroken" :src="avatarUrl" alt="" @error="avatarBroken = true" />
        <template v-else>{{ initial }}</template>
      </button>
      <button class="wxme__text" type="button" @click="router.push('/settings/profile')">
        <span class="wxme__name">{{ displayName }}</span>
        <span class="wxme__sub">{{ primaryRole }} · {{ deptName }}</span>
        <span class="wxme__sub">{{ email }}</span>
      </button>
      <button
        class="wxme__act"
        type="button"
        :aria-label="t('个人资料')"
        @click="router.push('/settings/profile')"
      >
        <ChevronRight :size="16" />
      </button>
    </div>

    <!-- ── 账号 ───────────────────────────────────────── -->
    <p class="wxcells__head">{{ t('账号') }}</p>
    <div class="wxcells">
      <button class="wxcell" type="button" @click="router.push('/settings/profile')">
        <span class="wxcell__ico"><UserRound :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('个人资料') }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
      <button class="wxcell" type="button" @click="router.push('/settings/center')">
        <span class="wxcell__ico"><ShieldCheck :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('账号与安全') }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
      <button class="wxcell" type="button" @click="router.push('/settings/devices')">
        <span class="wxcell__ico"><MonitorSmartphone :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('登录设备管理') }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
    </div>

    <!-- ── 通用 ───────────────────────────────────────── -->
    <p class="wxcells__head">{{ t('通用') }}</p>
    <div class="wxcells">
      <div class="wxcell wxcell--static">
        <span class="wxcell__ico"><Moon :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('深色模式') }}</span>
        <AppSwitch :model-value="isDark" :label="t('深色模式')" @update:model-value="themeStore.toggleTheme()" />
      </div>
      <button class="wxcell" type="button" @click="router.push('/settings/theme')">
        <span class="wxcell__ico"><Palette :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('偏好设置') }}</span>
        <span v-if="packageName" class="wxcell__note">{{ packageName }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
      <button class="wxcell" type="button" @click="toggleLocale">
        <span class="wxcell__ico"><Languages :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('语言') }}</span>
        <span class="wxcell__note">{{ localeLabel }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
    </div>

    <!-- ── 消息与记录 ─────────────────────────────────── -->
    <p class="wxcells__head">{{ t('消息与记录') }}</p>
    <div class="wxcells">
      <button class="wxcell" type="button" @click="router.push('/settings/notice')">
        <span class="wxcell__ico"><BellRing :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('通知设置') }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
      <button class="wxcell" type="button" @click="router.push('/settings/messages')">
        <span class="wxcell__ico"><Inbox :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('消息中心') }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
      <button class="wxcell" type="button" @click="router.push('/settings/logs')">
        <span class="wxcell__ico"><ScrollText :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('我的操作日志') }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
    </div>

    <!-- ── 数据与隐私 ─────────────────────────────────── -->
    <p class="wxcells__head">{{ t('数据与隐私') }}</p>
    <div class="wxcells">
      <button class="wxcell" type="button" @click="router.push('/settings/data')">
        <span class="wxcell__ico"><Database :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('数据管理') }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
      <button class="wxcell" type="button" @click="router.push('/settings/privacy')">
        <span class="wxcell__ico"><LockKeyhole :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('隐私设置') }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
    </div>

    <!-- ── 支持 ───────────────────────────────────────── -->
    <p class="wxcells__head">{{ t('支持') }}</p>
    <div class="wxcells">
      <button class="wxcell" type="button" @click="router.push('/settings/help')">
        <span class="wxcell__ico"><LifeBuoy :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('帮助与反馈') }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
      <button class="wxcell" type="button" @click="router.push('/settings/about')">
        <span class="wxcell__ico"><Info :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('关于后台管理') }}</span>
        <span class="wxcell__note mono">v{{ APP_VERSION }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
    </div>

    <!-- 退出登录：微信把它单独一块、居中红字 -->
    <div class="wxcells">
      <button class="wxcell wxcell--danger" type="button" @click="signOut">
        <LogOut :size="17" :stroke-width="1.9" />
        <span class="wxcell__title">{{ t('退出登录') }}</span>
      </button>
    </div>

    <!-- 全屏头像编辑页：改完同步 auth.me.profile，本页头像即时更新 -->
    <AvatarEditor
      v-model:open="avatarEditorOpen"
      :avatar="avatarUrl"
      :initial="initial"
      :nickname="displayName"
    />
  </div>
</template>

<style scoped>
/*
 * 只做「身份卡里塞了三个 button」这一处结构适配：
 * kit 的 `.wxme` 是按"整块一个 button"写的，这里头像 / 文字 / 箭头各是一个 button，
 * 需要把浏览器默认的按钮样式清掉。观感（尺寸 / 圆角 / 配色 / 字号）全部仍由 kit 负责。
 *
 * 🔴 不要在这里写 `background` / `color` / `font-size`：kit 的 `.wx .wxme__avatar`
 *    与本节选择子特异性相同（0,2,0），页面样式后注入会赢，一写就会把头像的
 *    柔色底和主色字覆盖掉。只重置 kit 没碰过的属性。
 */
.wxme__avatar {
  padding: 0;
  border: 0;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.wxme__text {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  overflow: hidden;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.wxme__act {
  display: grid;
  place-items: center;
  flex: none;
  margin-left: auto;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mauth-text-faint);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
</style>

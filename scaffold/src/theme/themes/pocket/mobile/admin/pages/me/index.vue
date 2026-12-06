<script setup lang="ts">
/**
 * 我的 —— 安卓 App 标准 · 设置页
 *
 * 按安卓 App 的设置页惯例重排：身份卡 → 语言 → 通用 → 账号 → 界面风格 → 退出。
 * 语言切换从全局浮层移进来（用户要求），与「中文/English」一起作为可勾选的分组项；
 * 持久化与 <html lang> 同步仍由 i18n/index.ts 一处负责，本页只调 useLocale。
 *
 * 🔴 不再有 `style="background:#xxxxxx"`：所有图标统一走 kit 的玻璃图标令牌。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  BellRing,
  Check,
  ChevronRight,
  Inbox,
  Languages,
  LogOut,
  Moon,
  Palette,
  ScrollText,
  ShieldCheck,
  UserRound
} from 'lucide-vue-next';
import AppSwitch from '@/components/ui/AppSwitch.vue';
import { useLocale } from '@/composables/useLocale';
import { shellPackageOptions, useThemePackage } from '@/composables/useThemePackage';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore } from '@/stores/theme';
import type { AppLocale } from '@/i18n';

const auth = useAuthStore();
const router = useRouter();
const themeStore = useThemeStore();

/** 语言（唯一入口：useLocale 收口了持久化与 html lang） */
const { t, locale, setLocale } = useLocale();
const locales = computed<Array<{ value: AppLocale; label: string }>>(() => [
  { value: 'zh-CN', label: t('中文') },
  { value: 'en-US', label: t('英文') }
]);

/** 界面风格（只留在这台设备上真能换壳的包，见 composable） */
const { current, pick } = useThemePackage();
const packages = shellPackageOptions(useRenderDevice().value);
const isDark = computed(() => themeStore.isDark);

/** 头像加载失败标记（换头像 / 文件被清理时回落到首字母） */
const avatarBroken = ref(false);
watch(
  () => auth.me?.profile?.avatar,
  () => {
    avatarBroken.value = false;
  }
);

const displayName = computed(() => auth.me?.profile?.nickname || auth.me?.username || t('未登录'));
const avatarUrl = computed(() => auth.me?.profile?.avatar || '');
const initial = computed(() => displayName.value.slice(0, 1).toUpperCase());

async function signOut(): Promise<void> {
  await auth.logout();
  router.replace('/login');
}
</script>

<template>
  <div>
    <!-- 身份卡：整块可点，进个人资料 -->
    <button class="wxme" type="button" @click="router.push('/settings/profile')">
      <span class="wxme__avatar">
        <img v-if="avatarUrl && !avatarBroken" :src="avatarUrl" alt="" @error="avatarBroken = true" />
        <template v-else>{{ initial }}</template>
      </span>
      <span class="wxme__text">
        <span class="wxme__name">{{ displayName }}</span>
        <span class="wxme__sub">{{ t('账号') }} {{ auth.me?.username || '—' }}</span>
      </span>
      <ChevronRight class="wxme__act" :size="16" />
    </button>

    <!-- 语言：从全局浮层搬进设置，按安卓 App 的可勾选列表呈现 -->
    <p class="wxcells__head"><Languages :size="13" /> {{ t('语言') }}</p>
    <div class="wxcells">
      <button
        v-for="item in locales"
        :key="item.value"
        class="wxcell"
        type="button"
        :aria-pressed="locale === item.value"
        @click="setLocale(item.value)"
      >
        <span class="wxcell__title">{{ item.label }}</span>
        <Check v-if="locale === item.value" class="wxcell__tick" :size="18" :stroke-width="2.2" />
      </button>
    </div>

    <p class="wxcells__head">{{ t('通用') }}</p>
    <div class="wxcells">
      <div class="wxcell wxcell--static">
        <span class="wxcell__ico"><Moon :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('深色模式') }}</span>
        <AppSwitch :model-value="isDark" :label="t('深色模式')" @update:model-value="themeStore.toggleTheme()" />
      </div>
      <button class="wxcell" type="button" @click="router.push('/settings/theme')">
        <span class="wxcell__ico"><Palette :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('外观与主题') }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
      <button class="wxcell" type="button" @click="router.push('/settings/profile')">
        <span class="wxcell__ico"><UserRound :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('个人资料') }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
    </div>

    <p class="wxcells__head">{{ t('账号') }}</p>
    <div class="wxcells">
      <button class="wxcell" type="button" @click="router.push('/settings/center')">
        <span class="wxcell__ico"><ShieldCheck :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('账号与安全') }}</span>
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
      <button class="wxcell" type="button" @click="router.push('/settings/notice')">
        <span class="wxcell__ico"><BellRing :size="18" :stroke-width="1.9" /></span>
        <span class="wxcell__title">{{ t('通知偏好') }}</span>
        <ChevronRight class="wxcell__chev" :size="16" />
      </button>
    </div>

    <p class="wxcells__head">{{ t('界面风格') }}</p>
    <div class="wxcells">
      <button v-for="item in packages" :key="item.id" class="wxcell" type="button" @click="pick(item.id)">
        <span class="wxcell__title">{{ item.name }}</span>
        <Check v-if="current === item.id" class="wxcell__tick" :size="18" :stroke-width="2.2" />
      </button>
    </div>

    <div class="wxcells">
      <button class="wxcell wxcell--danger" type="button" @click="signOut">
        <LogOut :size="17" :stroke-width="1.9" />
        <span class="wxcell__title">{{ t('退出登录') }}</span>
      </button>
    </div>
  </div>
</template>

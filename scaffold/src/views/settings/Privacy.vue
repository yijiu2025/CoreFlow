<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import PersonalPage from '@/components/business/PersonalPage.vue';
import { useAuthStore } from '@/stores/auth';
import { Fingerprint, ShieldCheck, ChevronRight, EyeOff } from 'lucide-vue-next';

const { t } = useI18n();
const router = useRouter();
const auth = useAuthStore();

/** 当前登录身份（只展示已登录会话里的真实字段） */
const account = computed(() => auth.me?.username || '—');
const email = computed(() => auth.me?.email || t('未绑定'));
const roleCount = computed(() => auth.me?.roles?.length ?? 0);
</script>

<template>
  <PersonalPage :title="t('隐私设置')" :sub="t('查看账号授权范围，管理本机登录痕迹')">
    <section class="panel">
      <header class="panel__head"><span class="panel__title">{{ t('账号授权') }}</span></header>
      <div class="panel__body">
        <div class="kv"><span>{{ t('当前账号') }}</span><b>{{ account }}</b></div>
        <div class="kv"><span>{{ t('邮箱') }}</span><b>{{ email }}</b></div>
        <div class="kv"><span>{{ t('角色数量') }}</span><b class="mono">{{ roleCount }}</b></div>
      </div>
      <button class="ios-row" type="button" @click="router.push('/settings/center')">
        <span class="ios-row__ico"><ShieldCheck :size="17" /></span>
        <span class="ios-row__text">
          <b>{{ t('管理登录设备与令牌') }}</b>
          <small>{{ t('访问令牌、修改密码与第三方绑定') }}</small>
        </span>
        <ChevronRight class="ios-row__chev" :size="15" />
      </button>
    </section>

    <section class="panel">
      <header class="panel__head"><span class="panel__title">{{ t('本机痕迹') }}</span></header>
      <p class="ios-note">{{ t('主题、语言等界面偏好只保存在本机，不会自动上传。需要彻底清理请到「数据管理」。') }}</p>
      <button class="ios-row" type="button" @click="router.push('/settings/data')">
        <span class="ios-row__ico"><Fingerprint :size="17" /></span>
        <span class="ios-row__text">
          <b>{{ t('前往数据管理') }}</b>
          <small>{{ t('导出、导入或清理本机偏好') }}</small>
        </span>
        <ChevronRight class="ios-row__chev" :size="15" />
      </button>
    </section>

    <section class="panel">
      <header class="panel__head"><span class="panel__title">{{ t('隐私说明') }}</span></header>
      <p class="ios-note">{{ t('本系统仅收集运行所必需的账号、角色与操作日志信息；通知偏好决定是否接收消息，你可以在「通知设置」中随时调整。') }}</p>
      <button class="ios-row" type="button" @click="router.push('/settings/notice')">
        <span class="ios-row__ico"><EyeOff :size="17" /></span>
        <span class="ios-row__text">
          <b>{{ t('查看通知偏好') }}</b>
          <small>{{ t('决定接收哪些消息与免打扰时段') }}</small>
        </span>
        <ChevronRight class="ios-row__chev" :size="15" />
      </button>
    </section>
  </PersonalPage>
</template>

<style scoped>
.hint {
  margin: 4px 0 10px;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.6;
}
.kv {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 0;
  border-bottom: 1px solid var(--mauth-border);
  font-size: 13px;
}
.kv span {
  color: var(--mauth-text-soft);
}
.kv b {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tip {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}
</style>

<script setup lang="ts">
/**
 * 发现 —— 安卓 App 标准 · 监控与审计入口
 *
 * 只放运维类只读页；个人偏好统一收在「我」，一处功能一个入口。
 * 补齐旧版缺的「防火墙安全策略」；所有入口按路由 meta.permission 过滤。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import { useRouter } from 'vue-router';
import { ChevronRight, LogIn, ScrollText, ShieldAlert, SlidersHorizontal } from 'lucide-vue-next';
import { useAuthStore } from '@/stores/auth';
import { filterByRoutePermission } from '@/utils/permission';

const auth = useAuthStore();
const router = useRouter();

interface Entry {
  path: string;
  title: string;
  note?: string;
  icon: typeof LogIn;
}

const GROUPS: Array<{ title: string; items: Entry[] }> = [
  {
    title: t('监控与审计'),
    items: [
      { path: '/monitor/oper-log', title: t('操作日志'), note: t('谁改了什么'), icon: ScrollText },
      { path: '/monitor/login-log', title: t('登录日志'), note: t('登录与失败'), icon: LogIn },
      { path: '/monitor/firewall', title: t('防火墙'), note: t('拦截记录'), icon: ShieldAlert },
      { path: '/monitor/firewall/settings', title: t('防火墙安全策略'), icon: SlidersHorizontal }
    ]
  }
];

/** 过滤后的分组（空组整组消失） */
const groups = computed(() =>
  GROUPS.map(group => ({
    title: group.title,
    items: filterByRoutePermission(group.items, router, auth.hasPermission)
  })).filter(group => group.items.length > 0)
);

/** 只有一组时不写组标题（写了等于把页面名又说一遍） */
const showGroupTitle = computed(() => groups.value.length > 1);
</script>

<template>
  <div>
    <template v-for="group in groups" :key="group.title">
      <p v-if="showGroupTitle" class="wxcells__head">{{ group.title }}</p>
      <div class="wxcells">
        <button
          v-for="item in group.items"
          :key="item.path"
          class="wxcell"
          type="button"
          @click="router.push(item.path)"
        >
          <span class="wxcell__ico"><component :is="item.icon" :size="19" :stroke-width="1.9" /></span>
          <span class="wxcell__title">{{ item.title }}</span>
          <span v-if="item.note" class="wxcell__note">{{ item.note }}</span>
          <ChevronRight class="wxcell__chev" :size="16" />
        </button>
      </div>
    </template>

    <div v-if="groups.length === 0" class="wxcells">
      <div class="wxcells__empty">{{ t('当前账号没有可查看的内容') }}</div>
    </div>
  </div>
</template>

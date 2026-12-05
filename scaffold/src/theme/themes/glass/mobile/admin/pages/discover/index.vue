<script setup lang="ts">
/**
 * 发现 · 苹果玻璃版（对应 pocket 的「发现」）
 *
 * 监控与审计入口，功能与口袋版一致，统一玻璃列表视觉。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { ChevronRight, LogIn, ScrollText, ShieldAlert, SlidersHorizontal } from 'lucide-vue-next';
import { useAuthStore } from '@/stores/auth';
import { filterByRoutePermission } from '@/utils/permission';

const { t } = useI18n();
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

const groups = computed(() =>
  GROUPS.map(group => ({
    title: group.title,
    items: filterByRoutePermission(group.items, router, auth.hasPermission)
  })).filter(group => group.items.length > 0)
);
</script>

<template>
  <div>
    <template v-for="group in groups" :key="group.title">
      <div class="gl-card gl-list">
        <button
          v-for="item in group.items"
          :key="item.path"
          class="gl-row"
          type="button"
          @click="router.push(item.path)"
        >
          <span class="gl-row__ico"><component :is="item.icon" :size="19" :stroke-width="1.9" /></span>
          <span class="gl-row__body">
            <span class="gl-row__title">{{ item.title }}</span>
            <span v-if="item.note" class="gl-row__sub">{{ item.note }}</span>
          </span>
          <ChevronRight class="gl-row__tail" :size="16" />
        </button>
      </div>
    </template>

    <div v-if="groups.length === 0" class="gl-card gl-empty">{{ t('当前账号没有可查看的内容') }}</div>
  </div>
</template>

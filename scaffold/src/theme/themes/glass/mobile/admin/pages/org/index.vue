<script setup lang="ts">
/**
 * 通讯录 · 苹果玻璃版（对应 pocket 的「通讯录」）
 *
 * 功能与口袋版完全一致（i18n / 权限过滤 / 入口集合），只换视觉类：
 * 分组标题 + 玻璃列表行（.gl-card / .gl-row），与全站统一组件层对齐。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { BellRing, Briefcase, ChevronRight, ListTree, Network, Package, ShieldCheck, Stamp, Users } from 'lucide-vue-next';
import { useAuthStore } from '@/stores/auth';
import { filterByRoutePermission } from '@/utils/permission';

const { t } = useI18n();
const auth = useAuthStore();
const router = useRouter();

interface Entry {
  path: string;
  title: string;
  note?: string;
  icon: typeof Users;
}

const GROUPS: Array<{ title: string; items: Entry[] }> = [
  {
    title: t('组织架构'),
    items: [
      { path: '/system/user', title: t('用户'), note: t('账号与状态'), icon: Users },
      { path: '/system/dept', title: t('部门'), note: t('层级与负责人'), icon: Network },
      { path: '/system/post', title: t('岗位'), note: t('职务名称'), icon: Briefcase }
    ]
  },
  {
    title: t('权限与导航'),
    items: [
      { path: '/system/role', title: t('角色'), note: t('谁能看什么'), icon: ShieldCheck },
      { path: '/system/menu', title: t('菜单'), note: t('导航与页面'), icon: ListTree },
      { path: '/system/app', title: t('应用管理'), icon: Package }
    ]
  },
  {
    title: t('通知中心'),
    items: [
      { path: '/system/notice', title: t('通知中心'), icon: BellRing },
      { path: '/system/notice-approvals', title: t('通知审批'), icon: Stamp }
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
      <p class="gl-group">{{ group.title }}</p>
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

<style scoped>
.gl-group {
  margin: 16px 2px 8px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--mauth-text-soft);
}
</style>

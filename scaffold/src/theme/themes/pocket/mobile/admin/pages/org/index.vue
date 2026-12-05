<script setup lang="ts">
/**
 * 通讯录 —— 安卓 App 标准 · 组织与权限入口
 *
 * 与旧微信版的区别：
 *   · 图标不再靠彩色方块（每个入口一个 hex），统一走玻璃质感单色图标；
 *   · 补齐「应用管理 / 通知中心 / 通知审批」三个原本只在桌面侧栏出现的入口；
 *   · 全部文案走 i18n；入口按路由 meta.permission 过滤，与守卫同一判据。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import { useRouter } from 'vue-router';
import { BellRing, Briefcase, ChevronRight, ListTree, Network, Package, ShieldCheck, Stamp, Users } from 'lucide-vue-next';
import { useAuthStore } from '@/stores/auth';
import { filterByRoutePermission } from '@/utils/permission';

const auth = useAuthStore();
const router = useRouter();

interface Entry {
  path: string;
  title: string;
  /** 右侧短说明（省略则不渲染，避免凑字） */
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

/** 过滤后的分组（空组整组消失 —— 只剩标题比没有更让人困惑） */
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
      <p class="wxcells__head">{{ group.title }}</p>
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

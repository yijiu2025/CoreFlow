<script setup lang="ts">
/**
 * 应用外壳 · 设置弹窗（左侧分类 + 右侧功能清单 / 二级面板）
 *
 * 从 `standard/shell/index.vue` 拆出。只持有「当前分类 / 二级面板」这两个
 * 本弹窗自己的展示状态；分类清单按 `ctx.hasPermission` 生成，动作全部交回
 * 宿主（`ctx.account` / `ctx.navigate` / `ctx.goCreate` / `ctx.setMode`）。
 *
 * 二级面板（个人资料 / 登录设备）拆在 `ProfilePanel.vue` / `DevicesPanel.vue`，
 * 只接收 `ctx.account`。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, ref, watch } from 'vue';
import type { ShellViewContext } from '@/theme/views/shell';
import ProfilePanel from './ProfilePanel.vue';
import DevicesPanel from './DevicesPanel.vue';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = defineProps<{ ctx: ShellViewContext }>();

const emit = defineEmits<{
  /** 关闭弹窗（遮罩 / × / 跳转前） */
  (e: 'close'): void;
  /** 退出登录：交回外壳统一处理（收浮层 + 销毁会话跳登录） */
  (e: 'logout'): void;
}>();

const ctx = computed(() => props.ctx);

/* ── 1.1 头像裂图回落 ─────────────────────────────────────────────────── */

/** 身份卡头像是否加载失败过（地址变化即重置） */
const avatarBroken = ref(false);

watch(
  () => props.ctx.avatar,
  () => {
    avatarBroken.value = false;
  }
);

/* ── 2. 常量 ─────────────────────────────────────────────────────────── */

/** 权限码字面量（与 hasPermission 判据同口径，主题版式不 import 业务常量） */
const PERM = {
  itemWrite: 'vault:item:write',
  templateWrite: 'vault:template:write',
  collectionWrite: 'vault:collection:write'
} as const;

/** 集合管理 / 模板管理对管理员、对应写码持有者与创作者（item:write）可见 */
const COLLECTION_CODES = [PERM.collectionWrite, PERM.itemWrite] as const;
const TEMPLATE_CODES = [PERM.templateWrite, PERM.itemWrite] as const;

/** 左侧分类定义 */
const SECTION_DEFS = [
  {
    key: 'account',
    label: '账号',
    icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4 0-7 2-7 5v1h14v-1c0-3-3-5-7-5z'
  },
  {
    key: 'member',
    label: '会员与权益',
    icon: 'm12 2 2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2z'
  },
  { key: 'create', label: '创作工具', icon: 'M12 5v14M5 12h14' },
  {
    key: 'display',
    label: '外观',
    icon: 'M12 3a9 9 0 1 0 9 9c0-.5-.05-1-.13-1.47A7 7 0 0 1 12.47 3.13C12 3.05 11.5 3 12 3z'
  }
] as const;

type SectionKey = (typeof SECTION_DEFS)[number]['key'];

interface SettingItem {
  key: string;
  label: string;
  desc: string;
  icon: string;
  /** 所需权限码；不填=所有登录用户可用 */
  permission?: string;
  /** 多个权限码任一命中即可（OR）；与 permission 同时声明时任一命中即通过 */
  permissions?: readonly string[];
  /** 点击动作；展示型条目可省略 */
  run?: () => void;
}

/* ── 3. 本地状态 ─────────────────────────────────────────────────────── */

/** 左侧选中分类 */
const activeSection = ref<SectionKey>('account');
/** 二级面板：null=功能清单；'profile'=个人资料；'devices'=登录设备 */
const detailView = ref<null | 'profile' | 'devices'>(null);

/* ── 4. 分类清单 ─────────────────────────────────────────────────────── */

const sections = computed<{ key: SectionKey; label: string; icon: string; items: SettingItem[] }[]>(() => [
  {
    key: 'account',
    label: '账号',
    icon: SECTION_DEFS[0].icon,
    items: [
      {
        key: 'profile',
        label: '个人中心',
        desc: '查看资料、昵称与账号信息',
        icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4 0-7 2-7 5v1h14v-1c0-3-3-5-7-5z',
        run: () => openDetail('profile')
      },
      {
        key: 'devices',
        label: '登录设备',
        desc: '查看并管理已登录的设备会话',
        icon: 'M4 6h16v12H4zM2 9h20M9 20h6',
        run: () => openDetail('devices')
      },
      {
        key: 'logout',
        label: '退出登录',
        desc: '结束当前会话',
        icon: 'M10 4H5v16h5M14 8l4 4-4 4M9 12h9',
        run: () => {
          emit('close');
          emit('logout');
        }
      }
    ]
  },
  {
    key: 'member',
    label: '会员与权益',
    icon: SECTION_DEFS[1].icon,
    items: [
      {
        key: 'level',
        label: ctx.value.memberLevelName || '普通会员',
        desc:
          ctx.value.memberDaysLeft == null ? '当前等级 · 长期有效' : `当前等级 · 还剩 ${ctx.value.memberDaysLeft} 天`,
        icon: 'm12 2 2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2z'
      },
      {
        key: 'creator',
        label: '创作者身份',
        desc: ctx.value.isCreator ? '已开通 · 可上传与维护自己的条目' : '未开通 · 需管理员授予条目写权限',
        icon: 'M12 3l1.9 4.1L18.5 8l-3.4 3.1.9 4.4L12 13.6 8 15.5l.9-4.4L5.5 8l4.6-.9L12 3z'
      }
    ]
  },
  {
    key: 'create',
    label: '创作工具',
    icon: SECTION_DEFS[2].icon,
    items: [
      {
        key: 'create-item',
        label: '新建入库',
        desc: '上传条目、填写积木内容',
        icon: 'M12 5v14M5 12h14',
        permission: PERM.itemWrite,
        run: () => {
          emit('close');
          ctx.value.goCreate();
        }
      },
      {
        key: 'collections',
        label: '集合管理',
        desc: '整理目录结构与归类',
        icon: 'M4 6h16v4H4zM4 14h16v4H4z',
        permissions: COLLECTION_CODES,
        run: () => {
          emit('close');
          ctx.value.navigate('/collections');
        }
      },
      {
        key: 'templates',
        label: '模板管理',
        desc: '配置模板与积木定义',
        icon: 'M4 4h16v16H4zM8 8h8M8 12h8M8 16h5',
        permissions: TEMPLATE_CODES,
        run: () => {
          emit('close');
          ctx.value.navigate('/templates');
        }
      }
    ]
  },
  {
    key: 'display',
    label: '外观',
    icon: SECTION_DEFS[3].icon,
    items: [
      {
        key: 'mode',
        label: '明暗模式',
        desc: '跟随系统 / 浅色 / 深色',
        icon: 'M12 3a9 9 0 1 0 9 9c0-.5-.05-1-.13-1.47A7 7 0 0 1 12.47 3.13C12 3.05 11.5 3 12 3z'
      }
    ]
  }
]);

/** 当前分类的条目清单 */
const activeItems = computed(() => sections.value.find(s => s.key === activeSection.value)?.items ?? []);

/** 权限是否满足（无要求或已持有；权限码/多码任一命中） */
function itemEnabled(item: SettingItem): boolean {
  if (item.permission && !ctx.value.hasPermission(item.permission)) return false;
  if (item.permissions && !ctx.value.hasAnyPermission(item.permissions)) return false;
  return true;
}

/** 锁定提示文案：单码给码，多码用「/」连接 */
function itemPermissionText(item: SettingItem): string {
  const codes = [...(item.permission ? [item.permission] : []), ...(item.permissions ?? [])];
  return codes.join(' / ');
}

/** 是否是可点击的动作项：权限满足且有 run（mode 有专门的就地切换区，不当作列表动作） */
function itemActionable(item: SettingItem): boolean {
  return itemEnabled(item) && !!item.run && item.key !== 'mode';
}

/**
 * 命中一项：可用才执行；明暗模式在弹窗里就地切换
 *
 * @param item 被点击的菜单项
 * @returns 无
 */
function runItem(item: SettingItem): void {
  if (!itemEnabled(item)) return;
  if (item.key === 'mode') {
    const idx = ctx.value.modes.findIndex(m => m.value === ctx.value.mode);
    const next = ctx.value.modes[(idx + 1) % ctx.value.modes.length];
    if (next) ctx.value.setMode(next.value);
    return;
  }
  item.run?.();
}

/* ── 5. 二级面板与切换 ───────────────────────────────────────────────── */

/**
 * 进入二级面板：按需加载数据（宿主内部幂等去重），并清掉上一次的提示
 *
 * @param view 'profile' 个人资料 / 'devices' 登录设备
 * @returns 无
 */
function openDetail(view: 'profile' | 'devices'): void {
  detailView.value = view;
  ctx.value.account.clearNotice();
  if (view === 'profile') void ctx.value.account.loadProfile();
  else void ctx.value.account.loadDevices();
}

/** 返回功能清单 */
function closeDetail(): void {
  detailView.value = null;
}

/**
 * 切换左侧分类：退出二级面板，回到功能清单
 *
 * @param key 分类键
 * @returns 无
 */
function selectSection(key: SectionKey): void {
  activeSection.value = key;
  detailView.value = null;
}
</script>

<template>
  <div class="settings" role="dialog" aria-modal="true" aria-label="设置">
    <div class="settings__mask" @click="emit('close')"></div>
    <div class="settings__panel">
      <header class="settings__head">
        <div class="settings__title">
          <strong>设置</strong>
          <span>查看你在藏宝阁可以使用的功能</span>
        </div>
        <button class="settings__close" type="button" aria-label="关闭" @click="emit('close')">×</button>
      </header>

      <div class="settings__body">
        <!-- 左：分类导航（参考账号中心布局） -->
        <nav class="settings__nav" aria-label="设置分类">
          <button
            v-for="section in SECTION_DEFS"
            :key="section.key"
            class="settings__nav-item"
            :class="{ 'settings__nav-item--on': activeSection === section.key }"
            type="button"
            @click="selectSection(section.key)"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                :d="section.icon"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span>{{ section.label }}</span>
          </button>
        </nav>

        <!-- 右：二级详情面板（个人中心 / 登录设备） -->
        <div v-if="detailView" class="settings__content settings__content--detail">
          <header class="detail__head">
            <button class="detail__back" type="button" aria-label="返回" @click="closeDetail">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path
                  d="M15 18l-6-6 6-6"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
            <strong>{{ detailView === 'profile' ? '个人资料' : '登录设备管理' }}</strong>
            <button class="detail__close" type="button" aria-label="关闭" @click="emit('close')">×</button>
          </header>

          <ProfilePanel v-if="detailView === 'profile'" :account="ctx.account" />
          <DevicesPanel v-else :account="ctx.account" />
        </div>

        <!-- 右：当前分类的功能清单 -->
        <div v-else class="settings__content">
          <!-- 账号档顶部放一张身份卡（头像 / 名称 / 等级 / 到期） -->
          <div v-if="activeSection === 'account'" class="settings__identity">
            <span class="settings__identity-avatar">
              <img v-if="ctx.avatar && !avatarBroken" :src="ctx.avatar" alt="" @error="avatarBroken = true" />
              <template v-else>{{ ctx.initial }}</template>
            </span>
            <div class="settings__identity-info">
              <strong>{{ ctx.displayName }}</strong>
              <span>{{ ctx.email || ctx.accountName || ctx.ownerLabel }}</span>
            </div>
            <span class="settings__identity-level" :data-tone="ctx.memberBadgeTone">
              {{ ctx.memberLevelName }}
            </span>
          </div>

          <p class="settings__hint">
            {{
              activeSection === 'create'
                ? '灰色的功能需要额外权限，联系管理员开通后即可使用。'
                : '以下是你当前可以使用的功能。'
            }}
          </p>

          <div class="settings__list">
            <component
              :is="itemActionable(item) ? 'button' : 'div'"
              v-for="item in activeItems"
              :key="item.key"
              class="settings__item"
              :class="{
                'settings__item--locked': !itemEnabled(item),
                'settings__item--static': !itemActionable(item) && itemEnabled(item)
              }"
              :type="itemActionable(item) ? 'button' : undefined"
              @click="itemActionable(item) && runItem(item)"
            >
              <span class="settings__item-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path
                    :d="item.icon"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </span>
              <span class="settings__item-text">
                <strong>{{ item.label }}</strong>
                <small>{{ item.desc }}</small>
                <small
                  v-if="(item.permission || item.permissions?.length) && !itemEnabled(item)"
                  class="settings__item-req"
                >
                  需要权限：{{ itemPermissionText(item) }}
                </small>
              </span>
              <span v-if="itemActionable(item)" class="settings__item-chev" aria-hidden="true">›</span>
              <span v-else-if="!itemEnabled(item)" class="settings__item-lock" aria-hidden="true">锁定</span>
            </component>
          </div>

          <!-- 外观档就地展示明暗分段，避免只靠点击循环看不见当前值 -->
          <div v-if="activeSection === 'display'" class="settings__mode">
            <button
              v-for="m in ctx.modes"
              :key="m.value"
              class="settings__mode-btn"
              :class="{ 'settings__mode-btn--on': ctx.mode === m.value }"
              type="button"
              @click="ctx.setMode(m.value)"
            >
              {{ m.label }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped src="./SettingsDialog.css"></style>

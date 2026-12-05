<script setup lang="ts">
/**
 * 账号帮助中心 —— 照参考图（小米账号帮助中心）做的半屏 sheet：
 * 自助服务 2×3 彩色图标 + 帮助中心分类胶囊 + FAQ 手风琴。
 * Teleport 到 body，不进 .gl-stage，所有层级/圆角令牌都带 fallback。
 */
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { useI18n } from 'vue-i18n';
import {
  KeyRound, Smartphone, Snowflake, Droplet, LockOpen, Power, X, ChevronRight
} from 'lucide-vue-next';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ 'update:open': [value: boolean] }>();
const { t } = useI18n();
const router = useRouter();
/** 桌面形态由宿主的统一设备判定给出，不在本文件里再写一个 821px 断点 */
const device = useRenderDevice();

function close(): void {
  emit('update:open', false);
}
function go(path: string): void {
  close();
  void router.push(path);
}

const notice = ref('');
function toast(message: string): void {
  notice.value = message;
  window.setTimeout(() => {
    if (notice.value === message) notice.value = '';
  }, 2600);
}

/** 自助服务：能落到本项目真实功能的就跳转，其余给明确提示 */
const services = [
  { label: '重置密码', icon: KeyRound, color: 'var(--mauth-danger)', run: () => go('/settings/center') },
  { label: '账号申诉', icon: Smartphone, color: 'var(--mauth-primary)', run: () => go('/settings/help') },
  { label: '冻结账号', icon: Snowflake, color: 'var(--mauth-primary)', run: () => toast('账号冻结请联系系统管理员处理') },
  { label: '解冻账号', icon: Droplet, color: 'var(--mauth-warning)', run: () => toast('账号解冻请联系系统管理员处理') },
  { label: '解封账号', icon: LockOpen, color: 'var(--mauth-success)', run: () => toast('账号解封请联系系统管理员处理') },
  { label: '注销账号', icon: Power, color: 'var(--mauth-danger)', run: () => toast('账号注销请联系系统管理员处理') }
];

const categories = ['常见问题', '登录', '修改信息', '账号安全'];
const activeCategory = ref('常见问题');
const expanded = ref<number | null>(null);

interface Faq {
  q: string;
  a: string;
  cats: string[];
}
const faqs: Faq[] = [
  { q: '忘记登录账号，该如何找回？', a: '账号名可在「个人资料 → 账号名」查看；仍无法确认时，请联系系统管理员协助查询。', cats: ['常见问题', '登录'] },
  { q: '忘记密码，如何重置密码？', a: '进入「账号与安全」修改密码；绑定邮箱不可用时，请联系管理员重置。', cats: ['常见问题', '登录'] },
  { q: '手机号停用了，如何登录或换绑？', a: '换绑手机号需管理员在用户管理中更新，个人页无法自助修改。', cats: ['常见问题', '修改信息'] },
  { q: '申诉不通过怎么办？', a: '请核对提交的信息后重新发起申诉，或联系管理员人工处理。', cats: ['常见问题'] },
  { q: '账号被盗了，怎么办？', a: '请立即修改密码并「退出其他所有设备」，同时联系管理员冻结账号。', cats: ['常见问题', '账号安全'] },
  { q: '如何退出登录？', a: '在「设置」页底部点击「退出登录」即可；其他设备可在「登录设备管理」中下线。', cats: ['常见问题', '账号安全'] }
];
const visibleFaqs = computed(() => faqs.filter((f) => f.cats.includes(activeCategory.value)));

watch(() => props.open, (open) => {
  if (open) {
    activeCategory.value = '常见问题';
    expanded.value = null;
    notice.value = '';
  }
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="help-sheet"
      :class="{ 'is-desktop': device === 'standard' }"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-sheet-title"
    >
      <div class="help-sheet__mask" @click="close"></div>
      <div class="help-sheet__panel">
        <header class="help-sheet__head modal__head">
          <button class="help-sheet__close" type="button" :aria-label="t('关闭')" @click="close">
            <X :size="21" :stroke-width="2" />
          </button>
          <h2 id="help-sheet-title" class="help-sheet__title">{{ t('账号帮助中心') }}</h2>
          <span class="help-sheet__spacer"></span>
        </header>

        <div class="help-sheet__body modal__body">
          <p v-if="notice" class="help-sheet__notice">{{ notice }}</p>

          <h3 class="help-sheet__label">{{ t('自助服务') }}</h3>
          <div class="help-sheet__card help-sheet__grid">
            <button
              v-for="item in services"
              :key="item.label"
              class="help-sheet__svc"
              type="button"
              @click="item.run"
            >
              <span
                class="help-sheet__svc-ico"
                :style="{ color: item.color, background: `color-mix(in srgb, ${item.color} 12%, transparent)` }"
              >
                <component :is="item.icon" :size="23" :stroke-width="2" />
              </span>
              <small>{{ item.label }}</small>
            </button>
          </div>

          <h3 class="help-sheet__label help-sheet__label--row">
            <span>{{ t('帮助中心') }}</span>
            <ChevronRight :size="16" />
          </h3>
          <div class="help-sheet__tabs">
            <button
              v-for="cat in categories"
              :key="cat"
              class="help-sheet__tab"
              :class="{ 'is-on': activeCategory === cat }"
              type="button"
              @click="activeCategory = cat; expanded = null"
            >
              {{ cat }}
            </button>
          </div>
          <div class="help-sheet__card">
            <div v-for="(faq, index) in visibleFaqs" :key="faq.q" class="help-sheet__faq">
              <button class="help-sheet__faq-q" type="button" @click="expanded = expanded === index ? null : index">
                <span>{{ faq.q }}</span>
                <ChevronRight :size="16" :class="{ 'is-open': expanded === index }" />
              </button>
              <p v-if="expanded === index" class="help-sheet__faq-a">{{ faq.a }}</p>
            </div>
          </div>
        </div>
        <footer class="help-sheet__foot modal__foot">
          <button class="btn" type="button" @click="close">{{ t('取消') }}</button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.help-sheet {
  position: fixed;
  inset: 0;
  z-index: var(--gl-z-avatar-editor, 1500);
  display: flex;
  align-items: flex-end;
}
.help-sheet__mask {
  position: absolute;
  inset: 0;
  background: color-mix(in srgb, var(--mauth-plate-bg) 74%, transparent);
}
.help-sheet__panel {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: calc(100% - 44px);
  overflow: hidden;
  border-top: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg) var(--mauth-radius-lg) 0 0;
  background: var(--mauth-surface);
  box-shadow: var(--e3);
}
.help-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  height: 56px;
  padding: 0 16px;
  border-bottom: 1px solid var(--mauth-border);
}
.help-sheet__close,
.help-sheet__spacer {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
}
.help-sheet__close {
  padding: 0;
  border: 0;
  background: none;
  color: var(--mauth-text);
  cursor: pointer;
}
.help-sheet__title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}
.help-sheet__body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 14px calc(30px + env(safe-area-inset-bottom, 0px));
}
.help-sheet__notice {
  margin: 0 0 14px;
  padding: 9px 12px;
  border-radius: var(--gl-r-sm, 10px);
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
  font-size: 12px;
  line-height: 1.5;
}
.help-sheet__label {
  margin: 0 4px 10px;
  color: var(--mauth-text-faint);
  font-size: 12px;
  font-weight: 500;
}
.help-sheet__label--row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 22px;
  padding-right: 4px;
}
.help-sheet__label--row svg {
  color: var(--mauth-primary);
}
.help-sheet__card {
  overflow: hidden;
  border: 1px solid var(--mauth-border);
  border-radius: var(--gl-r-lg, 22px);
  background: var(--mauth-surface);
  box-shadow: var(--e2);
}
.help-sheet__grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 18px 6px;
  padding: 20px 8px;
}
.help-sheet__svc {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 9px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--mauth-text);
  cursor: pointer;
  font: inherit;
}
.help-sheet__svc-ico {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: var(--gl-r-md, 16px);
}
.help-sheet__svc small {
  font-size: 12px;
}
.help-sheet__tabs {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
  overflow-x: auto;
  padding: 0 2px 2px;
  scrollbar-width: none;
}
.help-sheet__tabs::-webkit-scrollbar {
  display: none;
}
.help-sheet__tab {
  flex: none;
  min-height: 32px;
  padding: 0 14px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--gl-pill, 999px);
  background: var(--mauth-surface);
  color: var(--mauth-text-soft);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
}
.help-sheet__tab.is-on {
  border-color: var(--mauth-primary);
  background: var(--mauth-primary);
  color: var(--mauth-surface);
}
.help-sheet__faq + .help-sheet__faq {
  border-top: 1px solid var(--mauth-border);
}
.help-sheet__faq-q {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-height: 56px;
  padding: 12px 16px;
  border: 0;
  background: none;
  color: var(--mauth-text);
  cursor: pointer;
  font: inherit;
  font-size: 13.5px;
  text-align: left;
}
.help-sheet__faq-q svg {
  flex: none;
  color: var(--mauth-text-faint);
  transition: transform .18s ease;
}
.help-sheet__faq-q svg.is-open {
  transform: rotate(90deg);
}
.help-sheet__faq-a {
  margin: 0;
  padding: 0 16px 14px;
  color: var(--mauth-text-soft);
  font-size: 12px;
  line-height: 1.6;
}
.help-sheet__foot {
  flex: none;
  display: flex;
  justify-content: center;
  padding: 12px 14px calc(12px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
}

/* 桌面禁抽屉：560 宽居中弹窗，标题不滚、内容自滚、取消常驻 */
.help-sheet.is-desktop {
  align-items: center;
  justify-content: center;
  padding: 20px;
}
.help-sheet.is-desktop .help-sheet__panel {
  width: min(var(--modal-w-sm), 100%);
  height: auto;
  max-height: 86vh;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg);
}
.help-sheet.is-desktop .help-sheet__body {
  flex: 1 1 auto;
  min-height: 0;
  overscroll-behavior: contain;
  padding-bottom: 18px;
}
.help-sheet.is-desktop .help-sheet__foot {
  padding-bottom: 12px;
}
</style>

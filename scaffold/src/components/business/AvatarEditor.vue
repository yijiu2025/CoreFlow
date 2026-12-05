<script setup lang="ts">
/**
 * 头像编辑页（全屏沉浸 · 1:1 复刻抖音点头像进入的大图预览页）
 *
 * 版式（照参考图）：顶部 X → 通栏大图（图上叠「更换头像 / 查看原图 / …」
 * 三个半透明胶囊）→ 下方横条卡 + 三宫格卡。🔴 没有「移除」「完成」按钮：
 * 关闭就是左上 X，换图点图上「更换头像」。
 *
 * 参考图下半是抖音 AI 分身能力，本后台没有对应接口 —— 保留完全相同的卡片
 * 结构与视觉，入口换成后台真实页面（个人资料 / 外观主题 / 账号安全），不做假功能。
 *
 * 🔴 换图走 `uploadAvatar` 落库，成功后同步 `auth.me.profile` 并 emit `changed`；
 *    Teleport 到 body，层级 `--gl-z-avatar-editor`（1500），高于 UserPicker 1200、
 *    低于全局确认框 2000。focus trap + Esc 关闭，不能只写 role="dialog"。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  Check,
  ImagePlus,
  Link2,
  Maximize2,
  MoreHorizontal,
  Palette,
  ShieldCheck,
  UserRound,
  X
} from 'lucide-vue-next';
import { useI18n } from 'vue-i18n';
import { uploadAvatar } from '@/api/session';
import { useAuthStore } from '@/stores/auth';
import { createFocusTrap } from '@/composables/useFocusTrap';

const { t } = useI18n();
const auth = useAuthStore();
const router = useRouter();

const props = defineProps<{
  open: boolean;
  avatar: string;
  initial: string;
  nickname: string;
}>();

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void;
  (e: 'changed', url: string): void;
}>();

const fileInput = ref<HTMLInputElement | null>(null);
const uploading = ref(false);
const error = ref('');
const notice = ref('');
const zoomed = ref(false);
const showMenu = ref(false);
const preview = ref(props.avatar);
watch(
  () => props.avatar,
  v => {
    preview.value = v;
  }
);
const hasAvatar = computed(() => !!preview.value);

function close(): void {
  showMenu.value = false;
  emit('update:open', false);
}
function go(path: string): void {
  close();
  router.push(path);
}

async function onPick(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  error.value = '';
  notice.value = '';
  uploading.value = true;
  try {
    const saved = await uploadAvatar(file);
    preview.value = saved.avatar;
    zoomed.value = false;
    if (auth.me) auth.me.profile = { nickname: props.nickname || auth.me.username, avatar: saved.avatar };
    emit('changed', saved.avatar);
    notice.value = t('头像已更新');
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('上传失败');
  } finally {
    uploading.value = false;
  }
}

function toggleZoom(): void {
  zoomed.value = !zoomed.value;
}
function downloadAvatar(): void {
  if (!preview.value) return;
  const a = document.createElement('a');
  a.href = preview.value;
  a.download = 'avatar';
  a.target = '_blank';
  a.click();
  showMenu.value = false;
}
async function copyLink(): Promise<void> {
  if (!preview.value) return;
  try {
    await navigator.clipboard.writeText(preview.value);
    notice.value = t('图片链接已复制');
    error.value = '';
  } catch {
    error.value = t('复制失败');
  }
  showMenu.value = false;
}

/* ── 焦点圈定 & Esc 关闭 ─────────────────────────────────────────── */
const root = ref<HTMLElement | null>(null);
const trap = createFocusTrap();
watch(
  () => props.open,
  async value => {
    if (value) {
      await nextTick();
      trap.activate(root.value);
    } else {
      trap.deactivate();
      notice.value = '';
      error.value = '';
      zoomed.value = false;
      showMenu.value = false;
    }
  }
);
function onKey(e: KeyboardEvent): void {
  if (props.open && e.key === 'Escape') close();
}
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => {
  window.removeEventListener('keydown', onKey);
  trap.deactivate();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="avatar-fade">
      <div v-if="open" ref="root" class="avatar-editor" role="dialog" aria-modal="true" :aria-label="t('头像')">
        <!-- 顶部：左上 X -->
        <header class="avatar-editor__bar">
          <button class="avatar-editor__close" type="button" :aria-label="t('关闭')" @click="close">
            <X :size="28" :stroke-width="1.8" />
          </button>
        </header>

        <!-- 通栏大图 -->
        <div class="avatar-editor__stage">
          <img
            v-if="hasAvatar"
            class="avatar-editor__img"
            :class="{ 'is-zoomed': zoomed }"
            :src="preview"
            alt=""
          />
          <div v-else class="avatar-editor__fallback">{{ initial }}</div>
          <p v-if="uploading" class="avatar-editor__busy">{{ t('上传中…') }}</p>

          <div class="avatar-editor__tools">
            <button class="avatar-editor__chip" type="button" :disabled="uploading" @click="fileInput?.click()">
              <ImagePlus :size="16" />{{ t('更换头像') }}
            </button>
            <button class="avatar-editor__chip" type="button" @click="toggleZoom">
              <Maximize2 :size="16" />{{ zoomed ? t('适应') : t('查看原图') }}
            </button>
            <button
              class="avatar-editor__chip avatar-editor__chip--icon"
              type="button"
              :aria-label="t('更多')"
              @click="showMenu = !showMenu"
            >
              <MoreHorizontal :size="20" />
            </button>
          </div>
          <div v-if="showMenu" class="avatar-editor__menu">
            <button type="button" @click="downloadAvatar"><Link2 :size="15" />{{ t('保存头像') }}</button>
            <button type="button" @click="copyLink"><Link2 :size="15" />{{ t('复制图片链接') }}</button>
          </div>
        </div>

        <p v-if="error" class="avatar-editor__toast avatar-editor__toast--err">{{ error }}</p>
        <p v-else-if="notice" class="avatar-editor__toast"><Check :size="13" />{{ notice }}</p>

        <!-- 下方卡片区：结构与参考图一致，入口换成后台真实页面 -->
        <div class="avatar-editor__sections">
          <button class="avatar-editor__feature" type="button" @click="go('/settings/profile')">
            <span class="avatar-editor__feature-ico"><UserRound :size="22" /></span>
            <span class="avatar-editor__feature-text">
              <b>{{ t('个人资料') }}</b>
              <small>{{ t('查看和编辑你的账号资料') }}</small>
            </span>
            <span class="avatar-editor__feature-btn">{{ t('查看') }}</span>
          </button>

          <div class="avatar-editor__grid">
            <button class="avatar-editor__tile" type="button" @click="go('/settings/profile')">
              <span class="avatar-editor__tile-thumb">
                <img v-if="hasAvatar" :src="preview" alt="" />
                <span v-else>{{ initial }}</span>
              </span>
              <b>{{ t('当前头像') }}</b>
              <small>{{ t('你的头像形象') }}</small>
            </button>
            <button class="avatar-editor__tile" type="button" @click="go('/settings/theme')">
              <span class="avatar-editor__tile-thumb avatar-editor__tile-thumb--ico"><Palette :size="30" /></span>
              <b>{{ t('外观主题') }}</b>
              <span class="avatar-editor__tile-btn">{{ t('设置') }}</span>
            </button>
            <button class="avatar-editor__tile" type="button" @click="go('/settings/center')">
              <span class="avatar-editor__tile-thumb avatar-editor__tile-thumb--ico"><ShieldCheck :size="30" /></span>
              <b>{{ t('账号安全') }}</b>
              <span class="avatar-editor__tile-btn">{{ t('查看') }}</span>
            </button>
          </div>
        </div>

        <input
          ref="fileInput"
          class="avatar-editor__file"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          @change="onPick"
        />
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.avatar-editor {
  position: fixed;
  inset: 0;
  z-index: var(--gl-z-avatar-editor, 1500);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  background-color: var(--mauth-plate-bg);
  background-image: linear-gradient(var(--mauth-plate-bg), var(--mauth-plate-bg));
}
.avatar-editor__bar {
  position: relative;
  z-index: calc(var(--gl-z-avatar-editor, 1500) + 2);
  display: flex;
  align-items: center;
  flex: none;
  height: 64px;
  padding: calc(14px + env(safe-area-inset-top, 0px)) 18px 0;
}
.avatar-editor__close {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--mauth-plate-ink);
  cursor: pointer;
}

/* ── 通栏大图 ───────────────────────────────────────────────────── */
.avatar-editor__stage {
  position: relative;
  display: grid;
  place-items: center;
  flex: none;
  height: 61vh;
  min-height: 380px;
  max-height: 600px;
  overflow: hidden;
  background: color-mix(in srgb, var(--mauth-plate-ink) 8%, transparent);
}
.avatar-editor__img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: object-fit .18s var(--ease);
}
.avatar-editor__img.is-zoomed {
  object-fit: contain;
}
.avatar-editor__fallback {
  color: var(--mauth-plate-ink);
  font-size: 120px;
  font-weight: 650;
}
.avatar-editor__busy {
  position: absolute;
  top: 14px;
  left: 50%;
  z-index: calc(var(--gl-z-avatar-editor, 1500) + 2);
  padding: 6px 14px;
  margin: 0;
  transform: translateX(-50%);
  border-radius: var(--gl-pill, 999px);
  background: color-mix(in srgb, var(--mauth-plate-bg) 78%, transparent);
  color: var(--mauth-plate-ink);
  font-size: 12px;
}

/* 图上三胶囊（半透明灰 + 白字，照参考图） */
.avatar-editor__tools {
  position: absolute;
  right: 0;
  bottom: 16px;
  left: 0;
  z-index: calc(var(--gl-z-avatar-editor, 1500) + 2);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
.avatar-editor__chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--gl-pill, 999px);
  background: color-mix(in srgb, var(--mauth-plate-ink) 26%, transparent);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
  color: var(--mauth-plate-ink);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}
.avatar-editor__chip:disabled {
  opacity: .6;
}
.avatar-editor__chip--icon {
  width: 36px;
  padding: 0;
}
.avatar-editor__menu {
  position: absolute;
  right: 16px;
  bottom: 60px;
  z-index: calc(var(--gl-z-avatar-editor, 1500) + 3);
  display: flex;
  flex-direction: column;
  min-width: 140px;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--mauth-plate-ink) 14%, transparent);
  border-radius: var(--gl-r-md, 16px);
  background: color-mix(in srgb, var(--mauth-plate-bg) 94%, transparent);
}
.avatar-editor__menu button {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 42px;
  padding: 0 14px;
  border: 0;
  background: none;
  color: var(--mauth-plate-ink);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.avatar-editor__menu button + button {
  border-top: 1px solid color-mix(in srgb, var(--mauth-plate-ink) 12%, transparent);
}

/* ── 提示条 ─────────────────────────────────────────────────────── */
.avatar-editor__toast {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  flex: none;
  margin: 10px 16px 0;
  color: var(--mauth-success);
  font-size: 12px;
}
.avatar-editor__toast--err {
  color: var(--mauth-danger);
}

/* ── 下方卡片区（照参考图结构） ─────────────────────────────────── */
.avatar-editor__sections {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 14px calc(28px + env(safe-area-inset-bottom, 0px));
}
.avatar-editor__feature {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 76px;
  padding: 12px 14px;
  border: 1px solid color-mix(in srgb, var(--mauth-plate-ink) 12%, transparent);
  border-radius: var(--gl-r-md, 16px);
  background: color-mix(in srgb, var(--mauth-plate-ink) 6%, transparent);
  color: var(--mauth-plate-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.avatar-editor__feature-ico {
  display: grid;
  place-items: center;
  flex: none;
  width: 46px;
  height: 46px;
  border: 1px solid color-mix(in srgb, var(--mauth-plate-ink) 18%, transparent);
  border-radius: 50%;
  background: color-mix(in srgb, var(--mauth-plate-ink) 10%, transparent);
}
.avatar-editor__feature-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.avatar-editor__feature-text b {
  font-size: 14px;
  font-weight: 600;
}
.avatar-editor__feature-text small {
  color: color-mix(in srgb, var(--mauth-plate-ink) 58%, transparent);
  font-size: 11.5px;
}
.avatar-editor__feature-btn {
  flex: none;
  padding: 7px 15px;
  border-radius: var(--gl-pill, 999px);
  background: color-mix(in srgb, var(--mauth-plate-ink) 16%, transparent);
  font-size: 12px;
  font-weight: 550;
}

.avatar-editor__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.avatar-editor__tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  min-height: 168px;
  padding: 14px 8px;
  border: 1px solid color-mix(in srgb, var(--mauth-plate-ink) 12%, transparent);
  border-radius: var(--gl-r-md, 16px);
  background: color-mix(in srgb, var(--mauth-plate-ink) 5%, transparent);
  color: var(--mauth-plate-ink);
  font: inherit;
  cursor: pointer;
}
.avatar-editor__tile-thumb {
  display: grid;
  place-items: center;
  width: 76px;
  height: 76px;
  overflow: hidden;
  border: 1px dashed color-mix(in srgb, var(--mauth-plate-ink) 24%, transparent);
  border-radius: 50%;
  background: color-mix(in srgb, var(--mauth-plate-ink) 10%, transparent);
  font-size: 26px;
  font-weight: 650;
}
.avatar-editor__tile-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.avatar-editor__tile-thumb--ico {
  color: color-mix(in srgb, var(--mauth-plate-ink) 72%, transparent);
}
.avatar-editor__tile b {
  font-size: 13px;
  font-weight: 600;
}
.avatar-editor__tile small {
  color: color-mix(in srgb, var(--mauth-plate-ink) 55%, transparent);
  font-size: 10.5px;
  text-align: center;
}
.avatar-editor__tile-btn {
  padding: 5px 14px;
  border-radius: var(--gl-pill, 999px);
  background: color-mix(in srgb, var(--mauth-plate-ink) 16%, transparent);
  font-size: 11.5px;
}

.avatar-editor__file {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}
.avatar-fade-enter-active,
.avatar-fade-leave-active {
  transition: opacity .18s var(--ease);
}
.avatar-fade-enter-from,
.avatar-fade-leave-to {
  opacity: 0;
}
</style>

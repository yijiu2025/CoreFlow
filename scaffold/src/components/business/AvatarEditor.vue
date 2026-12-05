<script setup lang="ts">
/**
 * 头像编辑页（全屏沉浸式 · 参考抖音点头像进入的大图预览页）
 *
 * 交互：点「我」页 / 个人资料页的头像 → 打开本页。黑底沉浸、大图预览、
 * 顶部 X 关闭、底部「更换头像 / 移除 / 完成」。点击大图本身也能换图。
 *
 * 🔴 这是**编辑页**不是查看器：更换走 `uploadAvatar` 落库、移除走
 *    `saveProfile({avatar:''})` 清库，成功后同步 `auth.me.profile`，
 *    关闭后「我」页与顶栏头像立即更新。不新增接口。
 * 🔴 层级：Teleport 到 body，全屏遮罩 z-index 用 `--gl-z-avatar-editor`（1500），
 *    高于业务弹窗（UserPicker 1200）、低于全局确认框（2000）—— 换图失败时
 *    若触发 confirm 仍能盖在上面。
 * 🔴 弹窗节点必须放 `.panel/.modal/overflow` 容器**外部**（Teleport body 满足）。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { Camera, Check, ImagePlus, Trash2, X } from 'lucide-vue-next';
import { useI18n } from 'vue-i18n';
import { saveProfile, uploadAvatar } from '@/api/session';
import { useAuthStore } from '@/stores/auth';
import { createFocusTrap } from '@/composables/useFocusTrap';

const { t } = useI18n();
const auth = useAuthStore();

const props = defineProps<{
  open: boolean;
  /** 当前头像 URL（来自 me.profile 或 ctx.avatar） */
  avatar: string;
  /** 名字首字母兜底 */
  initial: string;
  /** 昵称（清库时要保留） */
  nickname: string;
}>();

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void;
  (e: 'changed', url: string): void;
}>();

const fileInput = ref<HTMLInputElement | null>(null);
const uploading = ref(false);
const busy = ref(false);
const error = ref('');
const notice = ref('');
/** 本地预览地址：上传成功后先显示本地，关闭时由 emit 的 changed 同步父页 */
const preview = ref(props.avatar);
watch(
  () => props.avatar,
  v => {
    preview.value = v;
  }
);

const hasAvatar = computed(() => !!preview.value);

function close(): void {
  emit('update:open', false);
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
    if (auth.me) auth.me.profile = { nickname: props.nickname || auth.me.username, avatar: saved.avatar };
    emit('changed', saved.avatar);
    notice.value = t('头像已更新');
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('上传失败');
  } finally {
    uploading.value = false;
  }
}

async function remove(): Promise<void> {
  error.value = '';
  notice.value = '';
  busy.value = true;
  try {
    await saveProfile({ avatar: '' });
    preview.value = '';
    if (auth.me) auth.me.profile = { nickname: props.nickname || auth.me.username, avatar: '' };
    emit('changed', '');
    notice.value = t('已移除头像，将显示默认头像');
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('移除失败');
  } finally {
    busy.value = false;
  }
}

/* ── 焦点圈定 & Esc 关闭（无障碍契约，不能只写 role="dialog"） ────── */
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
      <div v-if="open" ref="root" class="avatar-editor" role="dialog" aria-modal="true" :aria-label="t('头像编辑')">
        <div class="avatar-editor__scrim" @click="close"></div>

        <!-- 顶部：关闭 + 标题 -->
        <header class="avatar-editor__bar">
          <button class="avatar-editor__icon-btn" type="button" :aria-label="t('关闭')" @click="close">
            <X :size="22" />
          </button>
          <b>{{ t('头像') }}</b>
          <span class="avatar-editor__bar-gap"></span>
        </header>

        <!-- 大图预览：点图也能换 -->
        <div class="avatar-editor__stage">
          <button
            class="avatar-editor__photo"
            type="button"
            :disabled="uploading"
            :aria-label="t('更换头像')"
            @click="fileInput?.click()"
          >
            <img v-if="hasAvatar" :src="preview" alt="" />
            <span v-else class="avatar-editor__fallback">{{ initial }}</span>
            <span class="avatar-editor__cam"><Camera :size="20" :stroke-width="2" /></span>
            <span v-if="uploading" class="avatar-editor__busy">{{ t('上传中…') }}</span>
          </button>
        </div>

        <!-- 底部操作区 -->
        <footer class="avatar-editor__dock">
          <p v-if="error" class="avatar-editor__err">{{ error }}</p>
          <p v-else-if="notice" class="avatar-editor__notice"><Check :size="13" /> {{ notice }}</p>

          <div class="avatar-editor__actions">
            <button class="avatar-editor__pill avatar-editor__pill--primary" type="button" :disabled="uploading" @click="fileInput?.click()">
              <ImagePlus :size="16" /> {{ uploading ? t('上传中…') : t('更换头像') }}
            </button>
            <button v-if="hasAvatar" class="avatar-editor__pill" type="button" :disabled="busy || uploading" @click="remove">
              <Trash2 :size="16" /> {{ busy ? t('处理中…') : t('移除') }}
            </button>
          </div>
          <button class="avatar-editor__done" type="button" @click="close">{{ t('完成') }}</button>
          <small class="avatar-editor__hint">JPG / PNG / WebP · ≤ 2MB</small>
        </footer>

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
}
.avatar-editor__scrim {
  position: absolute;
  inset: 0;
  /* 黑底沉浸：plate-bg 在明/暗两套主题下都是深色面（rgba(21,24,26,.9)）。
     background-color + 同色 linear-gradient 叠两层，有效不透明度 ≈.99，
     彻底盖住底层页面文字 / TabBar，且全程纯令牌、不引入硬编码色值。 */
  background-color: var(--mauth-plate-bg);
  background-image: linear-gradient(var(--mauth-plate-bg), var(--mauth-plate-bg));
}
.avatar-editor__bar,
.avatar-editor__stage,
.avatar-editor__dock {
  position: relative;
  z-index: calc(var(--gl-z-avatar-editor, 1500) + 1);
}
.avatar-editor__bar {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 56px;
  padding: calc(8px + env(safe-area-inset-top, 0px)) 14px 8px;
  color: var(--mauth-plate-ink);
}
.avatar-editor__bar b {
  font-size: 15px;
  font-weight: 550;
}
.avatar-editor__bar-gap {
  flex: 1;
}
.avatar-editor__icon-btn {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mauth-plate-ink) 14%, transparent);
  color: var(--mauth-plate-ink);
  cursor: pointer;
}
.avatar-editor__stage {
  display: grid;
  place-items: center;
  flex: 1;
  min-height: 0;
  padding: 12px 20px;
}
.avatar-editor__photo {
  position: relative;
  display: grid;
  place-items: center;
  width: min(78vw, 340px);
  height: min(78vw, 340px);
  overflow: hidden;
  padding: 0;
  border: 0;
  border-radius: var(--gl-r-lg, 22px);
  background: color-mix(in srgb, var(--mauth-plate-ink) 8%, transparent);
  color: var(--mauth-plate-ink);
  cursor: pointer;
}
.avatar-editor__photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.avatar-editor__fallback {
  font-size: 96px;
  font-weight: 650;
}
.avatar-editor__cam {
  position: absolute;
  right: 12px;
  bottom: 12px;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mauth-plate-ink) 86%, transparent);
  color: var(--mauth-plate-bg);
}
.avatar-editor__busy {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--mauth-plate-bg) 75%, transparent);
  font-size: 13px;
}
.avatar-editor__dock {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 20px calc(24px + env(safe-area-inset-bottom, 0px));
}
.avatar-editor__err,
.avatar-editor__notice {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 0;
  font-size: 12px;
  line-height: 1.4;
}
.avatar-editor__err {
  color: var(--mauth-danger);
}
.avatar-editor__notice {
  color: var(--mauth-success);
}
.avatar-editor__actions {
  display: flex;
  gap: 10px;
}
.avatar-editor__pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex: 1;
  min-height: 44px;
  border: 1px solid color-mix(in srgb, var(--mauth-plate-ink) 24%, transparent);
  border-radius: var(--gl-pill, 999px);
  background: color-mix(in srgb, var(--mauth-plate-ink) 12%, transparent);
  color: var(--mauth-plate-ink);
  font: inherit;
  font-size: 13px;
  font-weight: 550;
  cursor: pointer;
}
.avatar-editor__pill--primary {
  background: var(--mauth-primary);
  border-color: var(--mauth-primary);
  color: var(--mauth-plate-ink);
}
.avatar-editor__pill:disabled {
  opacity: .5;
}
.avatar-editor__done {
  min-height: 46px;
  border: 0;
  border-radius: var(--gl-pill, 999px);
  background: color-mix(in srgb, var(--mauth-plate-ink) 92%, transparent);
  color: var(--mauth-plate-bg);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.avatar-editor__hint {
  color: color-mix(in srgb, var(--mauth-plate-ink) 60%, transparent);
  font-size: 11px;
  text-align: center;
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

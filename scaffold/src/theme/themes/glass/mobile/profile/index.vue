<script setup lang="ts">
/**
 * 个人资料 · 苹果玻璃版（1:1 复刻抖音「个人资料编辑页」）
 *
 * 版式（照用户参考图）：主题渐变封面 → **居中**大头像（半透明遮罩 + 相机 +
 * 「更换头像」）+ 右侧「资料完成度」→ 白底行式字段卡（左标签 + 右值 + 箭头）。
 * 🔴 没有「移除」按钮、没有头像旁的小相机角标、没有夹在中间的「站长 @管理员」
 * 身份摘要 —— 这三点正是上一版被用户圈出来否掉的。
 *
 * 参考图的「简介 / 性别 / 生日 / 所在地 / 抖音号」在本后台无对应字段，
 * 用真实字段对齐（名字 / 邮箱 / 角色 / 部门 / 账号名），不虚构数据。
 *
 * 头像点头像 → 打开全屏 AvatarEditor（与「我」页同一组件），本页只接收 changed。
 * 所有数据 / 回调来自 ctx（契约见 theme/views/profile.ts）；readonly 身份字段只展示。
 * 🔴 圆角 / 阴影 / 层级只走令牌：--gl-r-* / --e1|e2 / --gl-z-*；不写裸值。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { Camera, Check, ChevronLeft, ChevronRight, Layers, LogOut, MonitorSmartphone, PowerOff } from 'lucide-vue-next';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '@/stores/auth';
import AvatarEditor from '@/components/business/AvatarEditor.vue';
import type { ProfileViewContext } from '@/theme/views/profile';

const { t } = useI18n();
const auth = useAuthStore();
const router = useRouter();
const props = defineProps<{ ctx: ProfileViewContext }>();

/* 解构出的都是同一个 Ref（非快照），模板里自动解包，响应性不变 */
const {
  userName,
  usernameDraft,
  usernameError,
  usernameSaved,
  usernameDirty,
  savingUsername,
  submitUsername,
  nickname,
  avatar,
  avatarBroken,
  profileState,
  profileError,
  fileInput,
  uploading,
  avatarError,
  devices,
  devicesLoading,
  devicesError,
  deviceNotice,
  kicking,
  kickingAll,
  showRevoked,
  pruning,
  activeDevices,
  revokedDevices,
  visibleDevices,
  onPickAvatar,
  isRevoked,
  deviceKind,
  uaSummary,
  when,
  kickDevice,
  kickOthers,
  pruneRevoked
} = props.ctx;

/** 头像首字母兜底（裂图 / 未设置时用） */
const initial = () => (nickname.value || userName || 'U').slice(0, 1).toUpperCase();

/** 只读身份字段（来自 auth.me，不落库、不判权限） */
const email = computed(() => auth.me?.email || '');
const primaryRole = computed(() => auth.me?.roles?.[0] || '');
const deptName = computed(() => auth.me?.deptName || '');

/** 资料完成度：有头像 / 昵称 / 账号名 / 邮箱即 100% */
const completion = computed(() => {
  const checks = [!!avatar.value, !!nickname.value, !!userName, !!email.value];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
});

/* ── 封面背景图（照参考图右上角「更换封面」）───────────────────────
   后端 profile 没有 cover 字段，也不新增接口：选图后本地压成封面尺寸的
   JPEG data URL 存 localStorage（按账号隔离，跟 mauth:* 偏好同一套）。
   🔴 不复用 uploadAvatar —— 那条接口走 /session/avatar，会把用户头像一起换掉。
   代价是只在本机保持，换设备不跟着走；等后端有 cover 字段再迁。 */
const coverKey = computed(() => `mauth:profile-cover:${userName || 'me'}`);
const coverUrl = ref(localStorage.getItem(coverKey.value) || '');
const coverInput = ref<HTMLInputElement | null>(null);
const coverBusy = ref(false);
const coverError = ref('');

/** 本地压成封面尺寸 data URL：控制体积，避免 localStorage 配额爆掉 */
function fileToCoverDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      try {
        const scale = Math.min(1, 900 / img.naturalWidth);
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error(t('当前浏览器不支持图片处理'));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(t('图片读取失败')));
    };
    img.src = objectUrl;
  });
}

async function onCoverPick(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  coverError.value = '';
  coverBusy.value = true;
  try {
    const dataUrl = await fileToCoverDataUrl(file);
    coverUrl.value = dataUrl;
    try {
      localStorage.setItem(coverKey.value, dataUrl);
    } catch {
      coverError.value = t('本机空间不足，本次更换刷新后不保留');
    }
  } catch (err) {
    coverError.value = err instanceof Error ? err.message : t('更换失败');
  } finally {
    coverBusy.value = false;
  }
}
/** 通顶返回：有历史退一步，没有则回「我」页 */
function goBack(): void {
  if (window.history.length > 1) router.back();
  else router.push('/me');
}

/** 点头像打开全屏编辑页（与「我」页共用同一组件） */
const avatarEditorOpen = ref(false);
function onAvatarChanged(url: string): void {
  avatar.value = url;
  avatarBroken.value = false;
}
</script>

<template>
  <div class="pf">
    <!-- ══ 封面（通顶：直接顶到状态栏，返回键悬浮其上） ═════════════════ -->
    <header class="pf-cover" :class="{ 'pf-cover--has-img': coverUrl }">
      <img v-if="coverUrl" class="pf-cover__img" :src="coverUrl" alt="" />
      <span class="pf-cover__glow" aria-hidden="true"></span>
      <span class="pf-cover__grid" aria-hidden="true"></span>
      <!-- 悬浮返回键：替代被隐藏的全局顶栏（照参考图圆形半透明按钮） -->
      <button class="pf-cover__back" type="button" :aria-label="t('返回上一页')" @click="goBack">
        <ChevronLeft :size="22" :stroke-width="2" />
      </button>
      <!-- 更换封面：照参考图右上角胶囊按钮 -->
      <button
        class="pf-cover__change"
        type="button"
        :disabled="coverBusy"
        @click="coverInput?.click()"
      >
        <Camera :size="15" :stroke-width="2" />
        {{ coverBusy ? t('上传中…') : t('更换封面') }}
      </button>
      <small v-if="coverError || avatarError" class="pf-cover__err">{{ coverError || avatarError }}</small>
    </header>

    <!-- 封面图文件选择框（隐藏） -->
    <input
      ref="coverInput"
      class="pf-file"
      type="file"
      accept="image/jpeg,image/png,image/webp"
      @change="onCoverPick"
    />

    <!-- ══ 居中大头像 + 资料完成度 ═════════════════════════════════════ -->
    <div class="pf-profile">
      <button
        class="pf-avatar"
        type="button"
        :disabled="uploading"
        :aria-label="t('更换头像')"
        @click="avatarEditorOpen = true"
      >
        <img v-if="avatar && !avatarBroken" :src="avatar" alt="" @error="avatarBroken = true" />
        <span v-else>{{ initial() }}</span>
        <!-- 半透明遮罩 + 相机 + 更换头像（照参考图，不是小角标） -->
        <span class="pf-avatar__cam">
          <Camera :size="18" :stroke-width="1.9" />
          <small>{{ uploading ? t('上传中…') : t('更换头像') }}</small>
        </span>
      </button>
      <span class="pf-completion"><Check :size="13" :stroke-width="2.4" />{{ t('资料完成度') }} {{ completion }}%</span>
    </div>

    <!-- 隐藏 fileInput：保留 ctx 契约（版式本身不再直接触发选图） -->
    <input
      ref="fileInput"
      class="pf-file"
      type="file"
      accept="image/jpeg,image/png,image/webp"
      @change="onPickAvatar"
    />

    <!-- ══ 字段卡：左标签 + 右值 + 箭头（1:1 抖音行式） ═════════════════ -->
    <section class="pf-card">
      <label class="pf-row">
        <span class="pf-row__label">{{ t('名字') }}</span>
        <input
          v-model="nickname"
          class="pf-row__value"
          maxlength="64"
          :placeholder="t('输入显示名')"
        />
        <Check v-if="profileState === 'saved'" class="pf-row__chev pf-row__chev--ok" :size="16" />
        <span v-else-if="profileState === 'saving'" class="pf-row__hint">{{ t('保存中…') }}</span>
        <ChevronRight v-else class="pf-row__chev" :size="16" />
      </label>
      <span v-if="profileState === 'error'" class="pf-row__err">{{ t('保存失败') }}：{{ profileError }}</span>

      <div class="pf-row">
        <span class="pf-row__label">{{ t('邮箱') }}</span>
        <span class="pf-row__text mono">{{ email || '—' }}</span>
        <ChevronRight class="pf-row__chev" :size="16" />
      </div>
      <div class="pf-row">
        <span class="pf-row__label">{{ t('角色') }}</span>
        <span class="pf-row__text">{{ primaryRole || '—' }}</span>
        <ChevronRight class="pf-row__chev" :size="16" />
      </div>
      <div class="pf-row">
        <span class="pf-row__label">{{ t('部门') }}</span>
        <span class="pf-row__text">{{ deptName || '—' }}</span>
        <ChevronRight class="pf-row__chev" :size="16" />
      </div>

      <!-- 账号名：显式保存 -->
      <div class="pf-row">
        <span class="pf-row__label">{{ t('账号名') }}</span>
        <input
          v-model="usernameDraft"
          class="pf-row__value"
          maxlength="50"
          autocomplete="username"
          :placeholder="t('登录用账号名')"
        />
        <button
          class="pf-row__save"
          type="button"
          :disabled="!usernameDirty || savingUsername"
          @click="submitUsername"
        >
          {{ savingUsername ? t('保存中…') : t('保存') }}
        </button>
      </div>
      <span v-if="usernameSaved" class="pf-row__ok-text">
        <Check :size="12" /> {{ t('已保存，下次登录请用新账号名') }}
      </span>
      <span v-else-if="usernameError" class="pf-row__err">{{ usernameError }}</span>
    </section>

    <!-- ══ 外观入口 ═══════════════════════════════════════════════════ -->
    <router-link class="pf-card pf-link" to="/settings/theme">
      <span class="pf-link__ico"><Layers :size="18" :stroke-width="1.9" /></span>
      <span class="pf-link__text">
        <b>{{ t('外观与主题') }}</b>
        <small>{{ t('背景、颜色、版式，选完即记住') }}</small>
      </span>
      <ChevronRight class="pf-link__chev" :size="16" />
    </router-link>

    <!-- ══ 登录设备 ═══════════════════════════════════════════════════ -->
    <section class="pf-card">
      <header class="pf-group__head pf-group__head--row">
        <span>{{ t('登录设备') }}</span>
        <small class="pf-group__count">{{ t('在线') }} {{ activeDevices.length }} {{ t('台') }}</small>
      </header>

      <div class="pf-device-tools">
        <button
          class="pf-device-tools__btn"
          type="button"
          :disabled="kickingAll || devicesLoading"
          @click="kickOthers"
        >
          <LogOut :size="15" /> {{ kickingAll ? t('处理中…') : t('退出其他所有设备') }}
        </button>
      </div>

      <div v-if="devicesLoading && devices.length === 0" class="pf-empty">{{ t('设备列表加载中…') }}</div>
      <p v-else-if="devicesError" class="pf-empty pf-empty--err">{{ devicesError }}</p>
      <p v-else-if="!devices.length" class="pf-empty">{{ t('还没有任何设备会话记录。') }}</p>
      <p v-else-if="!visibleDevices.length" class="pf-empty">
        {{ t('当前没有在线设备。') }}{{ revokedDevices.length ? t('可展开查看已下线记录。') : '' }}
      </p>

      <ul v-if="visibleDevices.length" class="pf-dev-list">
        <li v-for="row in visibleDevices" :key="row.id" class="pf-dev" :class="{ 'is-current': row.isCurrent }">
          <span class="pf-dev__ico"><MonitorSmartphone :size="17" :stroke-width="1.8" /></span>
          <span class="pf-dev__body">
            <span class="pf-dev__head">
              <b>{{ deviceKind(row) }}</b>
              <span v-if="row.isCurrent" class="pf-tag pf-tag--on">{{ t('当前设备') }}</span>
              <span v-else :class="['pf-tag', isRevoked(row) ? 'pf-tag--off' : row.stale ? 'pf-tag--idle' : 'pf-tag--on']">
                {{ isRevoked(row) ? t('已下线') : row.stale ? t('已过期') : t('活跃') }}
              </span>
            </span>
            <span class="pf-dev__code mono">{{ row.deviceId || t('无设备码') }}</span>
            <span class="pf-dev__meta">
              <span>{{ t('最后活跃') }} {{ when(row.lastActive) }}</span>
              <span class="mono">{{ row.ip || '—' }} · {{ uaSummary(row.userAgent) }}</span>
            </span>
          </span>
          <button
            v-if="!isRevoked(row)"
            class="pf-dev__kick"
            type="button"
            :disabled="kicking !== null"
            :title="row.isCurrent ? t('当前设备：下线会立即退出登录') : ''"
            @click="kickDevice(row)"
          >
            <PowerOff :size="14" />
            {{ kicking === row.id ? t('处理中…') : row.isCurrent ? t('退出本机') : t('下线') }}
          </button>
        </li>
      </ul>

      <div v-if="revokedDevices.length" class="pf-history">
        <button class="pf-history__link" type="button" @click="showRevoked = !showRevoked">
          {{ showRevoked ? t('只看在线设备') : t('显示已下线记录') }}（{{ revokedDevices.length }}）
        </button>
        <button class="pf-history__link pf-history__link--danger" type="button" :disabled="pruning" @click="pruneRevoked">
          {{ pruning ? t('清理中…') : t('清理记录') }}
        </button>
      </div>

      <p v-if="deviceNotice" class="pf-notice">{{ deviceNotice }}</p>
    </section>

    <!-- 全屏头像编辑页：点头像打开，改完同步 auth.me.profile，本页头像即时更新 -->
    <AvatarEditor
      v-model:open="avatarEditorOpen"
      :avatar="avatar || ''"
      :initial="initial()"
      :nickname="nickname || ''"
      @changed="onAvatarChanged"
    />
  </div>
</template>

<style scoped>
.pf {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  /* 通顶页：.gl-body padding 归零，由本页自己控制两侧留白（封面自己通栏） */
  padding: 0 14px calc(24px + env(safe-area-inset-bottom, 0px));
}

/* ══ 封面 ═════════════════════════════════════════════════════════ */
.pf-cover {
  position: relative;
  /* 通顶：顶栏已隐藏、.gl-body padding 归零，封面直接顶到状态栏；
     padding-top 吃安全区，让刘海机的内容不被状态栏压住。 */
  height: calc(230px + env(safe-area-inset-top, 0px));
  /* 抵消 .pf 的左右 14px padding，让封面通栏（top 不抵消：本来就顶到状态栏）。 */
  margin: 0 -14px;
  padding-top: env(safe-area-inset-top, 0px);
  overflow: hidden;
  background: linear-gradient(
    158deg,
    color-mix(in srgb, var(--mauth-primary) 26%, var(--mauth-bg)),
    var(--mauth-bg) 76%
  );
}
/* 悬浮返回键：圆形半透明，叠在封面上（替代被隐藏的全局顶栏返回） */
.pf-cover__back {
  position: absolute;
  top: calc(12px + env(safe-area-inset-top, 0px));
  left: 14px;
  z-index: calc(var(--gl-z-nav, 40) - 3);
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mauth-plate-bg) 42%, transparent);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  color: var(--mauth-plate-ink);
  cursor: pointer;
}
.pf-cover__glow {
  position: absolute;
  top: -90px;
  right: -60px;
  width: 320px;
  height: 320px;
  border-radius: 50%;
  background: radial-gradient(circle, color-mix(in srgb, var(--mauth-primary) 28%, transparent), transparent 68%);
  pointer-events: none;
}
.pf-cover__grid {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(color-mix(in srgb, var(--mauth-primary) 9%, transparent) 1px, transparent 1px),
    linear-gradient(90deg, color-mix(in srgb, var(--mauth-primary) 9%, transparent) 1px, transparent 1px);
  background-size: 22px 22px;
  mask-image: linear-gradient(to bottom, transparent 8%, #000 100%);
  pointer-events: none;
}
.pf-cover__err {
  position: absolute;
  right: 12px;
  bottom: 10px;
  z-index: 1;
  margin: 0;
  color: var(--mauth-danger);
  font-size: 11px;
}

/* ── 更换封面后：用户图铺满，收掉默认光斑/网格，底部压渐变衔接头像 ── */
.pf-cover__img {
  position: absolute;
  inset: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.pf-cover--has-img .pf-cover__glow,
.pf-cover--has-img .pf-cover__grid {
  opacity: 0;
}
.pf-cover--has-img::after {
  position: absolute;
  inset: auto 0 0 0;
  height: 34%;
  background: linear-gradient(to top, var(--mauth-bg), transparent);
  content: '';
  pointer-events: none;
}

/* 更换封面：右上角半透明胶囊（与返回键同款材质，深浅主题自适应） */
.pf-cover__change {
  position: absolute;
  top: calc(12px + env(safe-area-inset-top, 0px));
  right: 14px;
  z-index: calc(var(--gl-z-nav, 40) - 3);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 34px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--gl-pill, 999px);
  background: color-mix(in srgb, var(--mauth-plate-bg) 42%, transparent);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  color: var(--mauth-plate-ink);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  font-weight: 550;
}
.pf-cover__change:disabled {
  opacity: .6;
  cursor: default;
}
.pf-cover__change:active {
  opacity: .75;
}

/* ══ 居中大头像 + 完成度（头像在封面外，负 margin 悬浮，不被裁切） ══ */
.pf-profile {
  position: relative;
  z-index: calc(var(--gl-z-nav, 40) - 5);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  margin-top: -56px;
  padding: 0 16px;
}
.pf-avatar {
  position: relative;
  display: grid;
  place-items: center;
  flex: none;
  width: 112px;
  height: 112px;
  overflow: hidden;
  padding: 0;
  border: 3px solid var(--mauth-surface);
  border-radius: 50%;
  background: var(--mauth-primary-soft);
  box-shadow: var(--e2);
  color: var(--mauth-primary);
  font: inherit;
  font-size: 36px;
  font-weight: 650;
  cursor: pointer;
}
.pf-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.pf-avatar__cam {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  background: color-mix(in srgb, var(--mauth-plate-bg) 48%, transparent);
  color: var(--mauth-plate-ink);
}
.pf-avatar__cam small {
  font-size: 11px;
  font-weight: 550;
}
.pf-completion {
  position: absolute;
  right: 16px;
  bottom: 18px;
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  white-space: nowrap;
}
.pf-completion svg {
  color: var(--mauth-success);
}

/* ══ 卡片 ═════════════════════════════════════════════════════════ */
.pf-card {
  overflow: hidden;
  border: 1px solid var(--mauth-border);
  border-radius: var(--gl-r-lg, 22px);
  background: var(--mauth-surface);
}
.pf-group__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px 10px;
  color: var(--mauth-text-soft);
  font-size: 12px;
  font-weight: 550;
  letter-spacing: .02em;
}
.pf-group__head--row {
  padding-bottom: 6px;
}
.pf-group__count {
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  font-weight: 400;
}

/* ── 行式字段 ───────────────────────────────────────────────────── */
.pf-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 54px;
  padding: 10px 16px;
}
.pf-row + .pf-row,
.pf-row + .pf-row__err,
.pf-row__err + .pf-row,
.pf-row__ok-text + .pf-row {
  border-top: 1px solid var(--mauth-border);
}
.pf-row__label {
  flex: none;
  width: 72px;
  color: var(--mauth-text-soft);
  font-size: 13.5px;
}
.pf-row__value {
  flex: 1;
  min-width: 0;
  min-height: 34px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--mauth-text);
  font: inherit;
  font-size: 14px;
  text-align: right;
}
.pf-row__value::placeholder {
  color: var(--mauth-text-faint);
}
.pf-row__value:focus {
  outline: none;
}
.pf-row__text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--mauth-text);
  font-size: 14px;
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pf-row__chev {
  flex: none;
  color: var(--mauth-text-faint);
}
.pf-row__chev--ok {
  color: var(--mauth-success);
}
.pf-row__hint {
  flex: none;
  color: var(--mauth-text-faint);
  font-size: 11px;
}
.pf-row__save {
  flex: none;
  min-height: 30px;
  padding: 0 11px;
  border: 1px solid transparent;
  border-radius: var(--gl-r-sm, 10px);
  background: var(--mauth-primary);
  color: var(--mauth-surface);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.pf-row__save:disabled {
  border-color: var(--mauth-border);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-faint);
  cursor: default;
}
.pf-row__err,
.pf-row__ok-text {
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 6px 16px 12px 100px;
  font-size: 11.5px;
}
.pf-row__err {
  color: var(--mauth-danger);
}
.pf-row__ok-text {
  color: var(--mauth-success);
}

/* ── 外观入口 ───────────────────────────────────────────────────── */
.pf-link {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  color: inherit;
  text-decoration: none;
}
.pf-link__ico {
  display: grid;
  place-items: center;
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: var(--gl-r-sm, 10px);
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
}
.pf-link__text {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.pf-link__text b {
  font-size: 13.5px;
  font-weight: 550;
}
.pf-link__text small {
  color: var(--mauth-text-soft);
  font-size: 11.5px;
}
.pf-link__chev {
  flex: none;
  color: var(--mauth-text-faint);
}

/* ── 登录设备 ───────────────────────────────────────────────────── */
.pf-device-tools {
  padding: 0 16px 12px;
}
/* 破坏性操作：iOS 用红色文字行，不用主色填充按钮 */
.pf-device-tools__btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 36px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--mauth-danger);
  font: inherit;
  font-size: 12.5px;
  font-weight: 550;
  cursor: pointer;
}
.pf-device-tools__btn:disabled {
  color: var(--mauth-text-faint);
  cursor: default;
}
.pf-device-tools__btn:active {
  opacity: .7;
}
.pf-empty {
  margin: 0;
  padding: 0 16px 16px;
  color: var(--mauth-text-faint);
  font-size: 12px;
  line-height: 1.6;
}
.pf-empty--err {
  color: var(--mauth-danger);
}

.pf-dev-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0 16px 12px;
  list-style: none;
}
.pf-dev {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--gl-r-md, 16px);
}
.pf-dev.is-current {
  border-color: color-mix(in srgb, var(--mauth-primary) 45%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-primary) 4%, transparent);
}
.pf-dev__ico {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: var(--gl-r-sm, 10px);
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
  color: var(--mauth-primary);
}
.pf-dev__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.pf-dev__head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.pf-dev__head b {
  font-size: 13px;
  font-weight: 600;
}
.pf-tag {
  padding: 2px 7px;
  border-radius: var(--gl-pill, 999px);
  font-size: 10.5px;
  font-weight: 550;
}
.pf-tag--on {
  background: color-mix(in srgb, var(--mauth-success) 14%, transparent);
  color: var(--mauth-success);
}
.pf-tag--off {
  background: color-mix(in srgb, var(--mauth-text-faint) 16%, transparent);
  color: var(--mauth-text-faint);
}
.pf-tag--idle {
  background: color-mix(in srgb, var(--mauth-warning) 14%, transparent);
  color: var(--mauth-warning);
}
.pf-dev__code {
  overflow: hidden;
  color: var(--mauth-text-soft);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pf-dev__meta {
  display: flex;
  align-items: center;
  flex-flow: row wrap;
  gap: 2px 6px;
  color: var(--mauth-text-faint);
  font-size: 10.5px;
  line-height: 1.45;
}
.pf-dev__kick {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
  min-height: 30px;
  padding: 0 9px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--gl-r-sm, 10px);
  background: var(--mauth-surface);
  color: var(--mauth-text-soft);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.pf-dev__kick:disabled {
  opacity: .5;
}

.pf-history {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 0 16px 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--mauth-border);
}
.pf-history__link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--mauth-primary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.pf-history__link--danger {
  margin-left: auto;
  color: var(--mauth-text-soft);
}
.pf-history__link:disabled {
  opacity: .5;
}
.pf-history__link:active {
  opacity: .7;
}
.pf-notice {
  margin: 0 16px 14px;
  padding: 9px 11px;
  border-radius: var(--gl-r-sm, 10px);
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
  font-size: 11.5px;
  line-height: 1.5;
}

.pf-file {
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
.mono {
  font-family: var(--font-mono, ui-monospace, monospace);
}
</style>

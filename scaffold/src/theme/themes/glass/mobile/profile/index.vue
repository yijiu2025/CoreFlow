<script setup lang="ts">
/**
 * 个人资料 · 苹果玻璃版（抖音式封面 + 悬浮头像 + iOS 行式分组）
 *
 * 版式选型（三张参考图对比）：
 *   · 抖音式：顶部封面 + 悬浮大头像 + 行式分组 —— 有身份感，头像编辑入口
 *     与头像物理合一（点头像即换图），信息密度与 iOS 设置一致。选它。
 *   · 微信式：纯行式、密度最高但太工具化，没有个人表达空间。
 *   · 居中式：头像编辑清晰，但头像上方大片留白浪费。
 *
 * 封面不引入用户图片（没有封面数据也不新增接口）：用主题 primary + 光斑
 * 做一层装饰性封面，换配色 / 深色自动跟随，与整站玻璃语言一致。
 *
 * 🔴 头像编辑的唯一入口就是「点头像」：头像本身是 button，带相机角标；
 *   移除头像作为角标旁的小按钮（有头像时才出现）。不再有单独的「更换头像」
 *   大按钮在旁边 —— 那是上一版被用户否掉的布局。
 *
 * 所有数据 / 回调来自 ctx（契约见 theme/views/profile.ts），本版式不落库、不判权限。
 * 🔴 圆角 / 阴影 / 层级只走令牌：--gl-r-* / --e1|e2 / --gl-z-*；不写裸值。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import { ref } from 'vue';
import { Camera, Check, ChevronRight, Layers, LogOut, MonitorSmartphone, PowerOff, Trash2 } from 'lucide-vue-next';
import { useI18n } from 'vue-i18n';
import AvatarEditor from '@/components/business/AvatarEditor.vue';
import type { ProfileViewContext } from '@/theme/views/profile';

const { t } = useI18n();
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
  clearAvatar,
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

/** 点头像打开全屏编辑页（与「我」页共用同一组件，避免两处行为不一致） */
const avatarEditorOpen = ref(false);
function onAvatarChanged(url: string): void {
  avatar.value = url;
  avatarBroken.value = false;
}
</script>

<template>
  <div class="pf">
    <!-- ══ 头部：封面 + 悬浮头像 ═══════════════════════════════════ -->
    <header class="pf-cover">
      <span class="pf-cover__glow" aria-hidden="true"></span>
      <span class="pf-cover__grid" aria-hidden="true"></span>
      <small v-if="avatarError" class="pf-cover__err">{{ avatarError }}</small>
    </header>

    <!-- 头像放在封面**外面**，用负 margin 悬浮 —— 放进封面里会被 overflow:hidden
         裁掉下半截（相机角标和「更换头像」遮罩都看不见）。 -->
    <div class="pf-avatar-wrap">
      <button
        class="pf-avatar"
        type="button"
        :disabled="uploading"
        :aria-label="t('更换头像')"
        @click="avatarEditorOpen = true"
      >
        <img v-if="avatar && !avatarBroken" :src="avatar" alt="" @error="avatarBroken = true" />
        <span v-else>{{ initial() }}</span>
        <span class="pf-avatar__cam"><Camera :size="14" :stroke-width="2.2" /></span>
        <span class="pf-avatar__mask">{{ uploading ? t('上传中…') : t('更换头像') }}</span>
      </button>
      <button v-if="avatar" class="pf-avatar__remove" type="button" @click="clearAvatar">{{ t('移除') }}</button>
    </div>

    <input
      ref="fileInput"
      class="pf-file"
      type="file"
      accept="image/jpeg,image/png,image/webp"
      @change="onPickAvatar"
    />

    <!-- 身份摘要：名字 + 账号名，居中，抖音式 -->
    <div class="pf-identity">
      <b>{{ nickname || userName }}</b>
      <span>@{{ userName }}</span>
    </div>

    <!-- ══ 卡片一：资料行式列表（抖音 / 微信共有的语言） ════════════ -->
    <section class="gl-card pf-group">
      <!-- 昵称：自动保存 -->
      <label class="pf-row">
        <span class="pf-row__label">{{ t('昵称') }}</span>
        <input
          v-model="nickname"
          class="pf-row__input"
          maxlength="64"
          :placeholder="t('输入显示名')"
        />
        <Check v-if="profileState === 'saved'" class="pf-row__ok" :size="15" />
        <span v-else-if="profileState === 'saving'" class="pf-row__hint">{{ t('保存中…') }}</span>
        <ChevronRight v-else class="pf-row__chev" :size="15" />
      </label>
      <span v-if="profileState === 'error'" class="pf-row__err">{{ t('保存失败') }}：{{ profileError }}</span>

      <!-- 账号名：显式保存，改了才亮保存按钮 -->
      <div class="pf-row">
        <span class="pf-row__label">{{ t('账号名') }}</span>
        <input
          v-model="usernameDraft"
          class="pf-row__input"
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

    <!-- ══ 卡片二：外观入口 ════════════════════════════════════════ -->
    <router-link class="gl-card pf-link" to="/settings/theme">
      <span class="pf-link__ico"><Layers :size="18" :stroke-width="1.9" /></span>
      <span class="pf-link__text">
        <b>{{ t('外观与主题') }}</b>
        <small>{{ t('背景、颜色、版式，选完即记住') }}</small>
      </span>
      <ChevronRight class="pf-link__chev" :size="16" />
    </router-link>

    <!-- ══ 卡片三：登录设备 ════════════════════════════════════════ -->
    <section class="gl-card pf-group">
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
          <Trash2 :size="13" /> {{ pruning ? t('清理中…') : t('清理记录') }}
        </button>
      </div>

      <p v-if="deviceNotice" class="pf-notice">{{ deviceNotice }}</p>
    </section>

    <!-- 全屏头像编辑页：点头像打开，与「我」页共用同一组件 -->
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
}

/* ══ 封面 ═════════════════════════════════════════════════════════ */
.pf-cover {
  position: relative;
  height: 168px;
  margin: -18px -14px 0; /* 抵消 .gl-body 的 padding-top 18px / 左右 14px，封面通栏 */
  overflow: hidden;
  background: linear-gradient(
    135deg,
    color-mix(in srgb, var(--mauth-primary) 22%, var(--mauth-bg)),
    var(--mauth-bg) 70%
  );
}
.pf-cover__glow {
  position: absolute;
  top: -80px;
  right: -60px;
  width: 280px;
  height: 280px;
  border-radius: 50%;
  background: radial-gradient(circle, color-mix(in srgb, var(--mauth-primary) 26%, transparent), transparent 68%);
  pointer-events: none;
}
.pf-cover__grid {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(color-mix(in srgb, var(--mauth-primary) 9%, transparent) 1px, transparent 1px),
    linear-gradient(90deg, color-mix(in srgb, var(--mauth-primary) 9%, transparent) 1px, transparent 1px);
  background-size: 22px 22px;
  mask-image: linear-gradient(to bottom, transparent 10%, #000 100%);
  pointer-events: none;
}
/* 头像悬浮在封面下沿（封面外，不被 overflow:hidden 裁切）：圆形 + 相机角标
   + 悬停「更换头像」遮罩，点击即换图。 */
.pf-avatar-wrap {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  margin: -42px 0 0 20px; /* 上移到封面下沿，悬浮效果 */
  position: relative;
  z-index: calc(var(--gl-z-nav, 40) - 5);
  width: fit-content;
}
.pf-avatar {
  position: relative;
  display: grid;
  place-items: center;
  width: 88px;
  height: 88px;
  overflow: hidden;
  padding: 0;
  border: 3px solid var(--mauth-surface);
  border-radius: 50%;
  background: var(--mauth-primary-soft);
  box-shadow: var(--e2);
  color: var(--mauth-primary);
  font: inherit;
  font-size: 30px;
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
  right: 0;
  bottom: 1px;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 2px solid var(--mauth-surface);
  border-radius: 50%;
  background: var(--mauth-primary);
  color: var(--mauth-surface);
}
.pf-avatar__mask {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--mauth-text) 46%, transparent);
  color: var(--mauth-surface);
  font-size: 11px;
  font-weight: 550;
  opacity: 0;
  transition: opacity .16s var(--ease);
}
.pf-avatar:active .pf-avatar__mask,
.pf-avatar:hover .pf-avatar__mask {
  opacity: 1;
}
.pf-avatar__remove {
  margin-bottom: 6px;
  padding: 4px 8px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--gl-pill, 999px);
  background: var(--mauth-surface);
  color: var(--mauth-text-soft);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.pf-cover__err {
  position: absolute;
  right: 12px;
  bottom: 10px;
  margin: 0;
  color: var(--mauth-danger);
  font-size: 11px;
}

/* 身份摘要：名字 + @账号，居中；给悬浮头像让出下方空间 */
.pf-identity {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 4px 16px 2px;
}
.pf-identity b {
  max-width: 100%;
  overflow: hidden;
  font-size: 18px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pf-identity span {
  color: var(--mauth-text-faint);
  font-size: 12px;
}

/* ── 分组卡片 ─────────────────────────────────────────────────── */
.pf-group {
  padding: 0;
  overflow: hidden;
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

/* ── 行式字段（抖音/微信的共有语言：左标签 + 右值/输入 + 箭头） ──── */
.pf-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 54px;
  padding: 8px 16px;
}
.pf-row + .pf-row,
.pf-row + .pf-row__err,
.pf-row__err + .pf-row,
.pf-row__ok-text + .pf-row {
  border-top: 1px solid var(--mauth-border);
}
.pf-row__label {
  flex: none;
  width: 62px;
  color: var(--mauth-text-soft);
  font-size: 13.5px;
}
.pf-row__input {
  flex: 1;
  min-width: 0;
  min-height: 38px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: var(--gl-r-sm, 10px);
  background: color-mix(in srgb, var(--mauth-surface) 70%, transparent);
  color: var(--mauth-text);
  font: inherit;
  font-size: 14px;
  text-align: right;
}
.pf-row__input::placeholder {
  color: var(--mauth-text-faint);
}
.pf-row__input:focus {
  border-color: var(--mauth-primary);
  outline: none;
  text-align: left;
}
.pf-row__chev {
  flex: none;
  color: var(--mauth-text-faint);
}
.pf-row__ok {
  flex: none;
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
  padding: 6px 16px 12px 90px;
  font-size: 11.5px;
}
.pf-row__err {
  color: var(--mauth-danger);
}
.pf-row__ok-text {
  color: var(--mauth-success);
}

/* ── 外观入口 ─────────────────────────────────────────────────── */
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

/* ── 登录设备 ─────────────────────────────────────────────────── */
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

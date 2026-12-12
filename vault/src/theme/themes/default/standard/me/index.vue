<script setup lang="ts">
/**
 * 个人中心 · 版式（桌面端）
 *
 * 左边是"我是谁"，右边是"我在哪些设备上登录着"。两块高度不等，
 * 所以用 `align-items: start` 而不是拉伸等高 —— 把设备卡撑到和资料卡一样高，
 * 只会在列表下方留一片空白。
 *
 * 退出登录不单独开一块：它是账号操作的终点，放在账号卡的末尾，
 * 离开的那一下就在"我是谁"旁边，符合位置语义。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import { ref, watch } from 'vue';
import type { MeViewContext } from '@/theme/views/me';

const props = defineProps<{ ctx: MeViewContext }>();

const {
  loading,
  busy,
  error,
  notice,
  avatarUrl,
  avatarInitial,
  email,
  memberLevelName,
  name,
  bio,
  dirty,
  devices,
  devicesLoading,
  leadWithDevices,
  saveProfile,
  pickAvatar,
  kick,
  kickOthers,
  refresh,
  signOut
} = props.ctx;

/** 头像加载失败过：破了就退回首字母，不再显示裂图 */
const avatarBroken = ref(false);
watch(avatarUrl, () => {
  avatarBroken.value = false;
});

/**
 * 选完文件就上传
 *
 * `input.value = ''` 不能省：清空后同一个文件再次选择仍会触发 `change`，
 * 否则用户"想再传一次同一张图"时会觉得选择器坏了。
 *
 * @param event 文件输入框的 change 事件
 * @returns 无
 */
function onAvatarChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) void pickAvatar(file);
}
</script>

<template>
  <div class="me" data-mauth-view="default">
    <div class="page-head">
      <div>
        <h1>个人中心</h1>
      </div>
      <div class="me__head-actions">
        <button class="btn btn--ghost btn--sm" type="button" :disabled="loading" @click="refresh">刷新</button>
      </div>
    </div>

    <p v-if="error" class="error-line">{{ error }}</p>
    <p v-if="notice" class="notice-line">{{ notice }}</p>

    <div class="me__grid">
      <!-- 账号 -->
      <section class="panel me__card">
        <div class="me__id">
          <label class="me__avatar" :title="'更换头像'">
            <img v-if="avatarUrl && !avatarBroken" :src="avatarUrl" alt="" @error="avatarBroken = true" />
            <template v-else>{{ avatarInitial }}</template>
            <input class="me__avatar-input" type="file" accept="image/*" @change="onAvatarChange" />
          </label>

          <div class="me__idtext">
            <strong class="me__name">{{ name || '我的库' }}</strong>
            <span v-if="email" class="me__email">{{ email }}</span>
            <span class="me__badges">
              <span v-if="memberLevelName" class="chip chip--on">{{ memberLevelName }}</span>
            </span>
          </div>
        </div>

        <!-- 资料还没读到就先别画表单：两个空输入框看起来像"资料被清空了"，
             用户会去重新填一遍。`loading` 期间只给一句状态。 -->
        <p v-if="loading && !name" class="empty">正在读取资料…</p>

        <template v-else>
          <label class="field">
            <span class="label">昵称</span>
            <input v-model="name" class="input" maxlength="50" :disabled="busy" />
          </label>

          <label class="field">
            <span class="label">简介</span>
            <textarea v-model="bio" class="textarea" rows="5" maxlength="500" :disabled="busy"></textarea>
          </label>

          <div class="me__foot">
            <button class="btn btn--primary btn--sm" type="button" :disabled="busy || !dirty" @click="saveProfile">
              保存
            </button>
            <button class="btn btn--danger btn--sm me__out" type="button" :disabled="busy" @click="signOut">
              退出登录
            </button>
          </div>
        </template>
      </section>

      <!-- 登录设备。
           `--lead` 只在窄屏生效（单列时把它提到最前）：从顶栏浮层的「登录设备」
           进来时，人要的是这台列表，不是先看一遍自己的简介。 -->
      <section class="panel me__card me__card--devices" :class="{ 'me__card--lead': leadWithDevices }">
        <div class="me__cardhead">
          <h2>登录设备</h2>
          <button class="btn btn--ghost btn--sm" type="button" :disabled="busy" @click="kickOthers">
            下线其他设备
          </button>
        </div>

        <p v-if="devicesLoading && !devices.length" class="empty">正在读取…</p>
        <div v-else-if="!devices.length" class="empty"><strong>没有在线设备</strong></div>

        <ul v-else class="dev">
          <li v-for="row in devices" :key="row.id" class="dev__row">
            <div class="dev__main">
              <span class="dev__app">{{ row.appLabel }}</span>
              <span v-if="row.isCurrent" class="badge badge--public">本机</span>
              <code class="dev__code">{{ row.deviceId }}</code>
            </div>
            <div class="dev__meta">
              <span>{{ row.ip }}</span>
              <span class="faint">{{ row.lastActive }}</span>
            </div>
            <button
              v-if="!row.isCurrent"
              class="btn btn--ghost btn--sm"
              type="button"
              :disabled="busy"
              @click="kick(row)"
            >
              下线
            </button>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>

<style scoped>
.me {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.me__head-actions {
  display: flex;
  gap: 6px;
}

/* 两块不等高：资料卡内容多、设备卡行数不定，拉伸等高只会在矮的一侧留白 */
.me__grid {
  display: grid;
  grid-template-columns: minmax(0, 380px) minmax(0, 1fr);
  gap: 12px;
  align-items: start;
}

.me__card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
}

.me__id {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

/* 头像本身就是"更换头像"的入口：盖一层半透明主色，hover 才显形 */
.me__avatar {
  position: relative;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 56px;
  height: 56px;
  border-radius: 16px;
  overflow: hidden;
  cursor: pointer;
  background: linear-gradient(150deg, var(--mauth-primary), var(--mauth-primary-2, var(--mauth-primary)));
  color: var(--mauth-primary-fg);
  font-size: 22px;
  font-weight: 700;
}

.me__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.me__avatar::after {
  content: '换';
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-primary-fg);
  background: color-mix(in srgb, var(--mauth-text) 34%, transparent);
  opacity: 0;
  transition: opacity 0.15s;
}

.me__avatar:hover::after,
.me__avatar:focus-within::after {
  opacity: 1;
}

.me__avatar-input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

/* 没有 hover 的设备（手机、平板、触控本）等不到 `:hover`，那层「换」永远是透明的 ——
   头像看上去就是一张图，等于「头像不能单独设置」。这类设备直接常显，底色放淡一档
   免得把头像糊住。用 capability 查询而不是宽度断点：宽屏触控本同样点不到 hover。 */
@media (hover: none), (pointer: coarse) {
  .me__avatar::after {
    opacity: 1;
    background: color-mix(in srgb, var(--mauth-text) 24%, transparent);
  }
}

.me__idtext {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.me__name {
  font-size: 15px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.me__email {
  font-size: 12px;
  color: var(--mauth-text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.me__badges {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.me__foot {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--mauth-border);
}

/* 退出放在最右：它是一条操作链的末端，不该和"保存"挤在一起 */
.me__out {
  margin-left: auto;
}

.me__cardhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.me__cardhead h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.dev {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.dev__row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
  border-top: 1px solid var(--mauth-border);
  font-size: 12.5px;
}

.dev__row:first-child {
  border-top: 0;
}

.dev__main {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dev__app {
  font-weight: 600;
  white-space: nowrap;
}

.dev__code {
  font-size: 11px;
  color: var(--mauth-text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dev__meta {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
  font-size: 11.5px;
  color: var(--mauth-text-mid);
  white-space: nowrap;
}

@media (max-width: 820px) {
  .me__grid {
    grid-template-columns: minmax(0, 1fr);
  }

  /* 单列时才允许重排：宽屏是「窄资料 + 宽设备」两列，倒序会把设备塞进 380px 那一格 */
  .me__card--lead {
    order: -1;
  }

  .dev__row {
    flex-wrap: wrap;
    row-gap: 6px;
  }

  .dev__main {
    flex-basis: 100%;
  }

  .dev__meta {
    margin-left: 0;
  }

  .dev__row .btn {
    margin-left: auto;
  }
}
</style>

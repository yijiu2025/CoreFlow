<script setup lang="ts">
/**
 * 业务外壳：品牌头 + 导航 + 主题锚点
 *
 * 只做四件事：
 *   ① 顶栏（品牌 / 三视图导航 / 新建入库 / 账号）；
 *   ② `<ThemeScope page="library">` 锚定配色作用域 —— 藏宝阁的配色只声明在 `library`
 *      页下（壳页），登录页与其余内容页用 `<ThemeView scope="inherit">` 沿用这套 token。
 *      内容页若各自锚定 page，而主题包里没有对应的 colors 目录，token 会被清空、
 *      整页变成"没样式"（这是 skinsuite 的已知形态，见 ThemeView 的 scope 注释）。
 *   ③ 承载 `<router-view>`；
 *   ④ 登录页（`meta.bare`）时**不画顶栏**：登录是全屏承台，套一层导航会把
 *      100dvh 的版面切碎，而且未登录时点导航只会再撞一次 401。
 *
 * === 这一版顶栏按设计稿重做（相对上一版）===
 *   ① **导航从「分段控件 + 实心胶囊」改成「纯文字 + 主色字」**：设计稿里三个视图
 *      是同一层级的平级入口，实心胶囊会把"当前位置"和"主操作"混成同一个视觉重量。
 *      现在整条顶栏只有一个实心块 —— 「+ 新建入库」，唯一的主操作。
 *   ② **「上传 / 新建」从导航挪成 CTA 按钮**：它不是一个"视图"，是一个动作。
 *      上一版把它塞在导航中间（注释还写着"新建放中间是因为它最高频"），结果
 *      三个导航项里混进一个会跳走页面的动作，位置语义是错的。
 *   ③ **账号从「头像 + 名字」胶囊改成「等级卡」**：设计稿要的是
 *      `头像 / 会员等级 + Lv.N / sid_vault · 已绑定` 三段。名字反而没地方了 ——
 *      名字在浮层里（那里有整行可以放），顶栏这一格留给"我是谁家的什么等级"。
 *   ④ **明暗切换从顶栏挪进浮层**：顶栏已经有 品牌 + 3 导航 + CTA + 账号卡，
 *      再塞一个「跟随系统」按钮会挤掉品牌副标题。它也不是高频动作。
 *
 * [!] 内容区**不设 max-width**。此前的 `max-width: 1320px` 在 2K 屏上把库浏览
 *    压成中间一条窄栏、两侧各留几百像素空白 —— 而藏宝阁的主体就是"多列卡片"，
 *    限制宽度等于主动浪费屏幕。现在改成满宽 + 随视口收放的左右留白
 *    （`clamp(16px, 2.2vw, 40px)`），卡片列数由网格自己决定。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import { ThemeScope } from 'skinsuite/vue';
import { useThemeStore } from '@/stores/theme';
import { useSessionStore } from '@/stores/session';
import { useRenderDevice } from '@/views/device/useRenderDevice';

const theme = useThemeStore();
const session = useSessionStore();
const route = useRoute();
const router = useRouter();
const device = useRenderDevice();

/** 个人信息浮层是否展开 */
const popOpen = ref(false);
/** 头像加载失败过（浮层与账号卡共用同一份判断，避免两处一个裂图一个首字） */
const avatarBroken = ref(false);

/**
 * 头像地址一变，就把"裂图"标记清掉
 *
 * [!] 不清的话，`avatarBroken` 就是一次性的死开关：只要旧地址 404 过一次，之后哪怕
 *    拿到了新地址也继续显示首字母 —— 而"旧地址 404"最常见的场景恰恰就是**换头像**
 *    （`POST /user/v1/avatar` 会删掉旧图）。用户那边看到的就是"换了头像，顶栏不动"。
 *    失败标记要绑定到**失败的那个地址**，不能是一个一直为真的布尔。
 */
watch(
  () => session.avatar,
  () => {
    avatarBroken.value = false;
  }
);
const whoWrap = ref<HTMLElement | null>(null);

/**
 * 点浮层外部关闭
 *
 * 用 `pointerdown` 而不是 `click`：拖选文字时 mouseup 落在别处，click 不会触发，
 * 但 pointerdown 已经先关掉了 —— 这正是想要的行为（一碰外部就收）。
 * 点在账号卡自己身上时要放过，否则 pointerdown 先关、紧接着 click 又开，闪一下。
 */
function onDocPointerDown(event: PointerEvent): void {
  if (!popOpen.value) return;
  const el = whoWrap.value;
  if (el && event.target instanceof Node && el.contains(event.target)) return;
  popOpen.value = false;
}

/** Esc 关闭（键盘用户没有"点外部"这个动作） */
function onDocKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') popOpen.value = false;
}

/**
 * 三个视图（顺序按设计稿：库浏览 → 集合树 → 入库规范）
 *
 * `spec` 是「AI 入库规范」：kind 闭集 + 每类的必需 role 与专属 meta 字段。
 * 它是给"准备入库的人/AI"看的一页说明书，不是管理后台。
 */
const NAV = [
  { name: 'library', label: '库浏览', to: '/' },
  { name: 'collections', label: '集合树', to: '/collections' },
  { name: 'templates', label: '模板管理', to: '/templates' },
  { name: 'spec', label: 'AI 入库规范', to: '/spec' }
] as const;

/** 当前路由归属的导航项（详情页归到库浏览；上传页不属于任何视图，不点亮） */
const activeName = computed(() => (route.name === 'item' ? 'library' : String(route.name ?? '')));

/** 是否"裸版式"（登录页）：不画顶栏，内容区铺满 */
const isBare = computed(() => route.meta.bare === true);

/** 明暗意图 → 分段控件里的标签 */
const MODES = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '明' },
  { value: 'dark', label: '暗' }
] as const;

/** 库归属文案：正常是 `vault`；不是的话直接把原值显出来，便于发现"拿错了 cookie" */
const ownerLabel = computed(() => (session.appId === 'vault' ? '藏宝阁' : session.appId));

/** 去上传页（顶栏唯一的主操作） */
function goCreate(): void {
  void router.push({ name: 'new' });
}

/**
 * 去个人中心
 *
 * @param tab 传 `devices` 时带 `?tab=devices`，窄屏版式据此把设备卡提到第一块
 * @returns 无
 */
function goMe(tab?: 'devices'): void {
  popOpen.value = false;
  void router.push(tab ? { name: 'me', query: { tab } } : { name: 'me' });
}

/**
 * 退出登录
 *
 * [!] `await` 不能省：`session.logout()` 里先打 `/api/auth/v1/logout`（销毁 Redis 会话、
 *    清 `user_sessions` 逆索引、写 `SessionLog(LOGOUT)`），回来才清本地缓存。
 *    不等就跳页的话，请求还在飞，用户看到的"已退出"是假的 —— 下次打开又带着
 *    `sid_vault` 进来。这正是"退出登录没完成"的形态。
 *
 * 接口失败也照样跳登录页（`logout()` 内部已 `reset()`）：服务端都查不到这个会话了，
 * 还留在库浏览页只会让人以为自己是登录状态。
 */
async function goLogout(): Promise<void> {
  await session.logout();
  popOpen.value = false;
  await router.replace({ name: 'login' });
}

/** 路由一切换就收起浮层（否则跳页后它还浮在新页面上） */
watch(
  () => route.fullPath,
  () => {
    popOpen.value = false;
  }
);

onMounted(() => {
  // 登录页自己会拉账号（它需要"拿到才跳转"这个结论），外壳不再插一手
  if (!isBare.value) void session.load();
  document.addEventListener('pointerdown', onDocPointerDown);
  document.addEventListener('keydown', onDocKeydown);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown);
  document.removeEventListener('keydown', onDocKeydown);
});
</script>

<template>
  <div class="shell" :class="{ 'shell--bare': isBare }">
    <header v-if="!isBare" class="shell__bar">
      <RouterLink to="/" class="brand">
        <span class="brand__mark" aria-hidden="true">藏</span>
        <span class="brand__text">
          <strong>藏宝阁</strong>
          <small>AI 读得懂的资源库</small>
        </span>
      </RouterLink>

      <!-- 三个视图：平级入口，靠字色区分当前项（实心块留给下面的主操作） -->
      <nav class="nav" aria-label="主导航">
        <RouterLink
          v-for="item in NAV"
          :key="item.name"
          :to="item.to"
          class="nav__link"
          :class="{ 'nav__link--on': activeName === item.name }"
        >
          {{ item.label }}
        </RouterLink>
      </nav>

      <div class="shell__side">
        <!-- 顶栏唯一的主操作 -->
        <button class="cta" type="button" @click="goCreate">
          <span class="cta__plus" aria-hidden="true">+</span>
          新建入库
        </button>

        <!-- 账号卡 → 个人信息浮层。浮层用 absolute 挂在卡片下方：
             `.shell__bar` 及其祖先都没有 overflow:hidden（sticky 不算裁剪），
             所以不需要 Teleport 到 body，少一层挂载也少一处定位漂移。 -->
        <div ref="whoWrap" class="who-wrap">
          <button
            class="who"
            :class="{ 'who--on': popOpen }"
            type="button"
            :title="`${session.displayName} · ${session.appId}`"
            aria-haspopup="dialog"
            :aria-expanded="popOpen"
            @click="popOpen = !popOpen"
          >
            <span class="who__avatar" aria-hidden="true">
              <img v-if="session.avatar && !avatarBroken" :src="session.avatar" alt="" @error="avatarBroken = true" />
              <template v-else>{{ session.initial }}</template>
            </span>
            <span class="who__text">
              <span class="who__row">
                <strong class="who__level">{{ session.memberLevelName || '未分级' }}</strong>
              </span>
              <!-- 这里曾经挂着一行 `sid_vault · 已绑定`（会话归属）。
                   那是排查 401 时看的东西，用户在每一屏都要看一眼一个 cookie 名，
                   却依然不知道自己是谁。删掉，账号卡只留等级；排查看 Network。 -->
            </span>
          </button>

          <div v-if="popOpen" class="profile-pop" role="dialog" aria-label="个人信息">
            <div class="profile-pop__head">
              <span class="profile-pop__avatar">
                <img v-if="session.avatar && !avatarBroken" :src="session.avatar" alt="" @error="avatarBroken = true" />
                <template v-else>{{ session.initial }}</template>
              </span>
              <div class="profile-pop__id">
                <strong class="profile-pop__name">{{ session.displayName }}</strong>
                <!-- 没设昵称时 displayName 就是账号名，再挂一行 `@同名` 纯属噪音 -->
                <span
                  v-if="session.accountName && session.accountName !== session.displayName"
                  class="profile-pop__account"
                  >@{{ session.accountName }}</span
                >
              </div>
            </div>

            <!-- 会员等级：**本应用**角色里 rank 最高的那个（不是平台全局角色）。
                 没有就不渲染这一块，不摆「暂无等级」这种空状态 —— 那是把"没数据"当成了信息。 -->
            <div v-if="session.memberLevelName" class="profile-pop__badges">
              <span class="profile-pop__level">{{ session.memberLevelName }}</span>
            </div>
            <p v-if="session.otherRoleNames.length" class="profile-pop__roles">
              {{ session.otherRoleNames.join(' · ') }}
            </p>

            <dl class="profile-pop__meta">
              <div v-if="session.email">
                <dt>邮箱</dt>
                <dd>{{ session.email }}</dd>
              </div>
              <div>
                <dt>库归属</dt>
                <dd>{{ ownerLabel }}</dd>
              </div>
            </dl>

            <!-- 两个入口。
                 浮层只放"摘要"，改资料与管设备是两件要动手的事，得有地方去。
                 「登录设备」带 `?tab=devices`：窄屏版式据此把设备卡提到第一块，
                 否则点进来还要先跨过整张资料卡 —— 入口等于没生效。 -->
            <div class="profile-pop__links">
              <button class="profile-pop__link" type="button" @click="goMe()">
                <span>个人中心</span>
                <span class="profile-pop__chev" aria-hidden="true">›</span>
              </button>
              <button class="profile-pop__link" type="button" @click="goMe('devices')">
                <span>登录设备</span>
                <span class="profile-pop__chev" aria-hidden="true">›</span>
              </button>
            </div>

            <!-- 明暗切换：从顶栏挪进来的。它属于"我的偏好"，不属于"我在哪一页" -->
            <div class="profile-pop__mode">
              <span class="profile-pop__mode-label">外观</span>
              <div class="seg" role="group" aria-label="明暗模式">
                <button
                  v-for="item in MODES"
                  :key="item.value"
                  class="seg__item"
                  :class="{ 'seg__item--on': theme.mode === item.value }"
                  type="button"
                  @click="theme.setMode(item.value)"
                >
                  {{ item.label }}
                </button>
              </div>
            </div>

            <!-- 退出登录。
                 [!] 点它必须**结束服务端会话**（`/api/auth/v1/logout` → destroySession），
                 不能只清 cookie —— 只清 cookie 的话刷新一下 `sid_vault` 还在，
                 人又回来了，设备页也一直显示这台机器在线。
                 这是浮层里唯一的"离开"动作，所以单独一行、单独一条分隔线，
                 视觉上与其他"查看/切换"类条目分开。 -->
            <button class="profile-pop__out" type="button" :disabled="session.loggingOut" @click="goLogout">
              {{ session.loggingOut ? '正在退出…' : '退出登录' }}
            </button>
          </div>
        </div>
      </div>
    </header>

    <!-- 配色作用域锚点：页面自己的版式只换 DOM，不再各自开一套配色 -->
    <ThemeScope page="library" :device="device">
      <main class="shell__main">
        <RouterView />
      </main>
    </ThemeScope>
  </div>
</template>

<style scoped>
.shell {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background: var(--mauth-bg);
  color: var(--mauth-text);
}

/*
 * 环境光：两团极淡的主色/次色，给满宽页面一点纵深。
 * `position: fixed` + `pointer-events: none`：不参与布局、不挡点击；
 * 强度刻意压得很低（12% / 8%），深色配色下才不会变成两块脏斑。
 */
.shell::before {
  content: '';
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background:
    radial-gradient(60% 44% at 8% -6%, color-mix(in srgb, var(--mauth-primary) 12%, transparent), transparent 70%),
    radial-gradient(52% 40% at 96% 4%, color-mix(in srgb, var(--mauth-primary-2, var(--mauth-primary)) 8%, transparent), transparent 72%);
}

.shell > * {
  position: relative;
  z-index: 1;
}

.shell__bar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 22px;
  height: 62px;
  padding: 0 max(16px, env(safe-area-inset-right)) 0 max(16px, env(safe-area-inset-left));
  background: color-mix(in srgb, var(--mauth-surface) 86%, transparent);
  border-bottom: 1px solid var(--mauth-border);
  backdrop-filter: blur(14px) saturate(140%);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  color: inherit;
  text-decoration: none;
  flex: 0 0 auto;
}

.brand__mark {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  /* 与登录页的 `.lg__mark` 同一套渐变：主色 → `primary-2`。
     原来这里是 `color-mix(..., #000)`（混黑压暗），深色主题下标记会往背景里沉；
     `primary-2` 在 black 配色里是提亮档，两套主题都朝"更亮/更艳"的方向走。 */
  background: linear-gradient(150deg, var(--mauth-primary), var(--mauth-primary-2));
  color: var(--mauth-primary-fg);
  font-weight: 700;
  font-size: 16px;
  letter-spacing: 0.04em;
  box-shadow: 0 8px 18px -9px color-mix(in srgb, var(--mauth-primary) 76%, transparent);
}

.brand__text {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.brand__text strong {
  font-size: 15px;
  letter-spacing: 0.04em;
}

.brand__text small {
  color: var(--mauth-text-faint);
  font-size: 11px;
}

/*
 * 导航：**纯文字**，选中项只换字色 + 加一条下划线短横。
 *
 * 上一版是「分段控件 + 实心主色胶囊」。改成文字的理由见文件头第 ① 条：
 * 整条顶栏只能有一个实心块（主操作），否则用户分不清哪个是"我现在在这"
 * 哪个是"点我做事"。
 */
.nav {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 0 1 auto;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.nav::-webkit-scrollbar {
  display: none;
}

.nav__link {
  position: relative;
  padding: 8px 12px;
  border-radius: 9px;
  color: var(--mauth-text-mid);
  text-decoration: none;
  font-size: 13.5px;
  white-space: nowrap;
  transition: color 0.15s, background-color 0.15s;
}

.nav__link:hover {
  color: var(--mauth-text);
  background: color-mix(in srgb, var(--mauth-text) 5%, transparent);
}

.nav__link--on {
  color: var(--mauth-primary);
  font-weight: 600;
}

/* 选中项脚下一道短横：字色之外再加一个非颜色的信号（色盲用户也能定位） */
.nav__link--on::after {
  content: '';
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 2px;
  height: 2px;
  border-radius: 2px;
  background: var(--mauth-primary);
}

.shell__side {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
  margin-left: auto;
}

/* 主操作：全条顶栏唯一的实心块 */
.cta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 36px;
  padding: 0 16px;
  border: 0;
  border-radius: 999px;
  background: var(--mauth-primary);
  color: var(--mauth-primary-fg);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 8px 18px -10px color-mix(in srgb, var(--mauth-primary) 90%, transparent);
  transition: transform 0.15s, box-shadow 0.15s, filter 0.15s;
}

.cta:hover {
  transform: translateY(-1px);
  filter: brightness(1.05);
  box-shadow: 0 12px 22px -10px color-mix(in srgb, var(--mauth-primary) 90%, transparent);
}

.cta:active {
  transform: translateY(0);
}

.cta__plus {
  font-size: 15px;
  line-height: 1;
  font-weight: 400;
  opacity: 0.9;
}

/* ── 账号卡：头像 / 等级 + Lv.N / 会话归属 ─────────────────────────────── */

.who-wrap {
  position: relative;
  flex: 0 0 auto;
}

.who {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 12px 4px 4px;
  border-radius: 12px;
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  font: inherit;
  cursor: pointer;
  transition: border-color 0.15s, box-shadow 0.15s;
}

.who:hover,
.who--on {
  border-color: color-mix(in srgb, var(--mauth-primary) 34%, var(--mauth-border));
  box-shadow: 0 6px 16px -12px color-mix(in srgb, var(--mauth-primary) 80%, transparent);
}

.who:focus-visible {
  outline: 2px solid var(--mauth-primary);
  outline-offset: 2px;
}

/* 圆角方块而不是圆形：设计稿里它是"等级卡"的一部分，圆牌会读成社交头像 */
.who__avatar {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  overflow: hidden;
  background: linear-gradient(150deg, var(--mauth-primary), var(--mauth-primary-2, var(--mauth-primary)));
  color: var(--mauth-primary-fg);
  font-size: 13px;
  font-weight: 700;
}

.who__text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  text-align: left;
}

.who__row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.who__level {
  color: var(--mauth-text);
  font-size: 12.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── 个人信息浮层 ─────────────────────────────────────────────────────── */

.profile-pop {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  z-index: 3000;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 300px;
  max-width: calc(100vw - 32px);
  padding: 14px;
  border-radius: var(--mauth-radius);
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
  box-shadow: 0 18px 40px -12px var(--mauth-shadow-color);
}

.profile-pop__head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.profile-pop__avatar {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  border-radius: 13px;
  overflow: hidden;
  background: linear-gradient(150deg, var(--mauth-primary), var(--mauth-primary-2, var(--mauth-primary)));
  color: var(--mauth-primary-fg);
  font-size: 18px;
  font-weight: 700;
}

.who__avatar img,
.profile-pop__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.profile-pop__id {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.profile-pop__name {
  color: var(--mauth-text);
  font-size: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-pop__account {
  color: var(--mauth-text-faint);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-pop__badges {
  display: flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
}

/* 会员等级徽章：主色淡底 + 主色字 */
.profile-pop__level {
  padding: 3px 10px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-primary) 14%, transparent);
  color: var(--mauth-primary);
  font-size: 12px;
  font-weight: 600;
}

.profile-pop__roles {
  margin: -4px 0 0;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}

.profile-pop__meta {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding-top: 10px;
  border-top: 1px solid var(--mauth-border);
  font-size: 12px;
}

.profile-pop__meta > div {
  display: flex;
  gap: 8px;
  justify-content: space-between;
  min-width: 0;
}

.profile-pop__meta dt {
  flex: 0 0 auto;
  color: var(--mauth-text-faint);
}

.profile-pop__meta dd {
  margin: 0;
  color: var(--mauth-text-mid);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── 浮层里的入口列表 ─────────────────────────────────────────────────── */

.profile-pop__links {
  display: flex;
  flex-direction: column;
  padding-top: 6px;
  border-top: 1px solid var(--mauth-border);
}

/*
 * 整行可点（不是只有文字可点）：浮层窄，行高才够手指点。
 * 默认是"内容"的样式，hover 才上底色 —— 它不该比「退出登录」更抢眼。
 */
.profile-pop__link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 8px 6px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  transition:
    background 0.15s,
    color 0.15s;
}

.profile-pop__link:hover {
  background: color-mix(in srgb, var(--mauth-primary) 8%, transparent);
  color: var(--mauth-text);
}

.profile-pop__link:focus-visible {
  outline: 2px solid var(--mauth-primary);
  outline-offset: -2px;
}

.profile-pop__chev {
  color: var(--mauth-text-faint);
  font-size: 14px;
  line-height: 1;
}

/* ── 浮层里的外观分段控件 ─────────────────────────────────────────────── */

.profile-pop__mode {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--mauth-border);
}

.profile-pop__mode-label {
  color: var(--mauth-text-faint);
  font-size: 12px;
}

/*
 * 退出登录
 *
 * 独立一条分隔线：上面几条都是"看/切"（读资料、换外观），只有它是"离开"。
 * 颜色用 danger 而不是主色 —— 主色在这套版式里代表"往前做一件事"（新建入库），
 * 退出是往回走，用主色会让人误以为是推荐动作。
 * 默认只是普通字色，hover 才上 danger 底色：避免浮层底部常年挂一块红。
 */
.profile-pop__out {
  margin-top: 2px;
  padding: 9px 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm, 10px);
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12.5px;
  text-align: center;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s, background-color 0.15s;
}

.profile-pop__out:hover:not(:disabled) {
  color: var(--mauth-danger);
  border-color: color-mix(in srgb, var(--mauth-danger) 40%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-danger) 8%, transparent);
}

.profile-pop__out:disabled {
  cursor: progress;
  color: var(--mauth-text-faint);
}

.seg {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 999px;
  background: var(--mauth-surface-3);
  border: 1px solid var(--mauth-border);
}

.seg__item {
  padding: 3px 9px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s, color 0.15s;
}

.seg__item:hover {
  color: var(--mauth-text);
}

.seg__item--on {
  background: var(--mauth-primary);
  color: var(--mauth-primary-fg);
  font-weight: 600;
}

/* 满宽内容区：左右留白随视口收放，不设 max-width（见文件头最后一段） */
.shell__main {
  flex: 1 1 auto;
  width: 100%;
  padding: 18px clamp(16px, 2.2vw, 40px) calc(26px + env(safe-area-inset-bottom));
}

/* 裸版式（登录页）：内容自己撑满 100dvh，外壳不再加内边距 */
.shell--bare .shell__main {
  padding: 0;
  display: flex;
  flex-direction: column;
}

@media (max-width: 1080px) {
  .brand__text small {
    display: none;
  }
}

@media (max-width: 820px) {
  .shell__bar {
    height: auto;
    flex-wrap: wrap;
    gap: 8px 10px;
    padding-top: 8px;
    padding-bottom: 8px;
  }

  .nav {
    order: 3;
    flex-basis: 100%;
    justify-content: flex-start;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .nav__link {
    padding: 6px 9px;
    font-size: 12.5px;
    white-space: nowrap;
  }

  .nav__link--on::after {
    left: 9px;
    right: 9px;
  }

  /* 窄屏只留「+」，文案让给导航 —— 三个视图名 + 全称按钮会挤成两行半 */
  .cta {
    height: 32px;
    padding: 0 11px;
    font-size: 0;
    gap: 0;
  }

  .cta__plus {
    font-size: 17px;
  }

  .who__text {
    display: none;
  }

  .who {
    padding: 4px;
    border-radius: 10px;
  }

  .shell__main {
    padding-top: 12px;
  }

  /* 登录页在手机端也不该被外壳切碎 */
  .shell--bare .shell__main {
    padding: 0;
  }
}
</style>

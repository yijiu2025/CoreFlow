<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 应用状态胶囊（四态统一映射）
 *
 * 四态 = 三个运行状态 + 一个分类属性：
 *   · enabled    已启用     CircleCheck   + tag--ok    绿
 *   · disabled   已禁用     Ban           + tag--off   红
 *   · uninstalled 未安装    CircleDashed  + 默认 .tag  中性
 *   · builtin    平台内置   Layers3       + tag--info  主色
 *
 * 🔴 内置是**分类属性**，与启停正交：内置应用同样有 enabled/disabled 运行态，
 *    所以这个组件允许同时渲染两枚胶囊（运行态 + builtin），而不是把 builtin
 *    当成"第四种运行态"。旧代码把内置画成 tag--off（红）是 bug —— 红色语义是"已禁用"，
 *    内置项往往是可用的，红色会让人误以为它被关了。
 *
 * 🔴 三通道编码：图标 + 文字 + 颜色同时表达，禁止只靠颜色区分（色觉障碍 / 灰度打印）。
 *    图标 aria-hidden，文字始终可见，读屏读的是文字不是颜色。
 *
 * 🔴 pendingRestart 的"待重启"圆点是状态右侧的独立小圆点，带 title="重启后生效"；
 *    它表达的是**记录态已改、运行时态未变**，与四态本身解耦。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import { computed } from 'vue';
import { Ban, CircleCheck, CircleDashed, Layers3 } from 'lucide-vue-next';
import type { AppStatus } from '@/api/system';

type State = AppStatus | 'builtin';

const props = withDefaults(
  defineProps<{
    /** 运行状态；builtin 为分类标签 */
    state: State;
    /** 有变更待重启生效（仅运行态胶囊用） */
    pending?: boolean;
    /** 行内图标尺寸，默认 15 */
    size?: number;
    /** 自定义 title（覆盖默认语义提示） */
    hint?: string;
  }>(),
  { pending: false, size: 15, hint: '' }
);

interface Meta {
  icon: typeof CircleCheck;
  cls: string;
  label: string;
  hint: string;
}

const meta = computed<Meta>(() => {
  switch (props.state) {
    case 'enabled':
      return { icon: CircleCheck, cls: 'tag--ok', label: t('已启用'), hint: t('运行时已加载，接口可访问') };
    case 'disabled':
      return { icon: Ban, cls: 'tag--off', label: t('已禁用'), hint: t('app/ 与 api/ 不再加载进内存，接口不可访问') };
    case 'uninstalled':
      return { icon: CircleDashed, cls: '', label: t('未安装'), hint: t('不在运行时注册表中，可在详情里重装') };
    case 'builtin':
      return { icon: Layers3, cls: 'tag--info', label: t('内置'), hint: t('平台内置：基础设施入口，不可停用/卸载') };
  }
});
</script>

<template>
  <span class="tag app-state" :class="meta.cls" :title="hint || meta.hint">
    <component :is="meta.icon" :size="size" aria-hidden="true" />
    <span>{{ meta.label }}</span>
    <!-- 待重启圆点：记录态 ≠ 运行时态。带 title，读屏读到"重启后生效"文字 -->
    <span v-if="pending" class="app-state__pending" :title="t('重启后生效')">
      <span class="sr-only">{{ t('重启后生效') }}</span>
    </span>
  </span>
</template>

<style scoped>
/* 待重启圆点：贴在胶囊右侧的小点，用主色，与状态点同语言；不额外增大行高 */
.app-state__pending {
  display: inline-grid;
  place-items: center;
  width: 8px;
  height: 8px;
  margin-left: 1px;
  /* 50% 是"圆"这个形状本身（8×8 成为正圆），不是绕过 --mauth-radius-* 的圆角样式 */
  border-radius: 50%;
  background: var(--mauth-primary);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>

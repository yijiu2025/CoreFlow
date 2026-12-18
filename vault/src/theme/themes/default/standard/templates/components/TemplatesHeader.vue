<script setup lang="ts">
/**
 * 模板管理 · 页头（标题 + 概览计数 + 视图相关操作区 + 浮动 toast）
 *
 * 从 `standard/templates/index.vue` 拆出：模板视图显示「允许覆盖 / 导入 / 新建」，
 * 积木视图显示启用统计胶囊。数据由父级页面传入，动作向上抛出；本组件只持有
 * 导入文件选择与「允许覆盖」勾选这两个页头局部状态。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { ref } from 'vue';

/* ── 1. Props & Emits ────────────────────────────────────────────────── */

defineProps<{
  /** 当前工作台视图：决定右侧操作区形态 */
  workbenchTab: 'templates' | 'blocks';
  /** 模板总数（分页 total 优先） */
  statTemplates: number;
  /** 积木总数（全库含停用） */
  statBlocks: number;
  /** 模板上已绑定的积木处数 */
  statBindings: number;
  /** 启用中的积木数 */
  blockEnabledCount: number;
  /** 内置积木数 */
  builtinBlockCount: number;
  /** 自定义积木数 */
  customBlockCount: number;
  /** 是否可以管理模板（决定是否显示导入 / 新建） */
  canManage: boolean;
  /** 操作反馈文案（notice 或 error） */
  notice: string;
  error: string;
}>();

const emit = defineEmits<{
  /** 新建模板 */
  (e: 'create'): void;
  /** 导入 .template.json：文本内容与是否允许覆盖同名 */
  (e: 'import', text: string, allowOverwrite: boolean): void;
}>();

/* ── 2. 导入局部状态 ─────────────────────────────────────────────────── */

const importInput = ref<HTMLInputElement | null>(null);
/** 勾选后导入同编码模板时自动更新而不是报错（不动启用状态） */
const allowOverwrite = ref(true);

/** 触发隐藏文件选择框 */
function triggerImport(): void {
  importInput.value?.click();
}

/**
 * 读取所选 JSON 文件并交给父级导入
 *
 * @param event 文件选择 change 事件
 * @returns 无
 */
async function onImportFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const text = await file.text();
  emit('import', text, allowOverwrite.value);
}
</script>

<template>
  <!-- 页头：标题 / 说明 / 概览计数 + 视图操作区 -->
  <header class="tw-head">
    <div class="tw-head__copy">
      <p class="tw-eyebrow">CONTENT WORKBENCH</p>
      <h1 class="tw-title">模板与积木</h1>
      <p class="tw-lead">模板决定一条内容用哪些积木，积木决定这条内容展示什么。二者分开维护、按 code 配对。</p>
      <p class="tw-meta">
        <span
          ><b>{{ statTemplates }}</b> 个模板</span
        >
        <i aria-hidden="true"></i>
        <span
          ><b>{{ statBlocks }}</b> 块积木</span
        >
        <i aria-hidden="true"></i>
        <span
          ><b>{{ statBindings }}</b> 处绑定</span
        >
      </p>
    </div>

    <div v-if="workbenchTab === 'templates' && canManage" class="tw-head__actions">
      <label class="tw-cover" title="勾选后导入同编码模板时自动更新而不是报错，不会改动模板启用状态">
        <input v-model="allowOverwrite" type="checkbox" />
        <span>允许覆盖同名</span>
      </label>
      <button class="btn" type="button" @click="triggerImport">导入 .template.json</button>
      <button class="btn btn--primary" type="button" @click="emit('create')">+ 新建模板</button>
      <input
        ref="importInput"
        class="tw-sr"
        tabindex="-1"
        type="file"
        accept=".json,.template.json"
        @change="onImportFile"
      />
    </div>

    <div
      v-else-if="workbenchTab === 'blocks'"
      class="tw-head__stats"
      role="status"
      :aria-label="`积木启用情况：共 ${statBlocks} 块，已启用 ${blockEnabledCount} 块；内置 ${builtinBlockCount} 块，自定义 ${customBlockCount} 块`"
    >
      <span class="tw-statpill" :class="{ 'tw-statpill--zero': blockEnabledCount === 0 && statBlocks > 0 }">
        <span class="tw-statpill__dot" aria-hidden="true"></span>
        <b>{{ blockEnabledCount }}</b
        ><span class="tw-statpill__slash">/</span>{{ statBlocks }} 启用
      </span>
      <span class="tw-statpill tw-statpill--muted">
        内置 <b>{{ builtinBlockCount }}</b>
        <i aria-hidden="true"></i>
        自定义 <b>{{ customBlockCount }}</b>
      </span>
    </div>
  </header>

  <!-- 操作反馈：浮动 toast，不占文档流 -->
  <Transition name="tw-toast">
    <div
      v-if="notice || error"
      class="tw-toast"
      :class="{ 'tw-toast--error': !!error }"
      role="status"
      aria-live="polite"
    >
      <span class="tw-toast__dot" aria-hidden="true"></span>
      <span class="tw-toast__text">{{ error || notice }}</span>
    </div>
  </Transition>
</template>

<style scoped src="../styles/header.css"></style>

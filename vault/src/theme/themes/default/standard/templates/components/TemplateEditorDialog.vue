<script setup lang="ts">
/**
 * 模板管理 · 模板编辑弹窗（可视化表单 / 单文件 JSON 双模 + 积木编排）
 *
 * 从 `standard/templates/index.vue` 拆出：草稿字段映射（tags 文本 ↔ tags 数组、
 * 积木编排增删 / 上下移 / 拖拽排序 / 添加候选项）与展示页预览入口都在这里，
 * 保存与关闭仍由宿主上下文的 `saveEditor` / `closeEditor` 决定。
 *
 * 纯展示派生（积木名单 / 候选状态）由 props 传入或本地计算，组件不请求。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, ref } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import type { VaultBlock, VaultTemplate, VaultTemplateBlock } from '@/api/types';
import { VISIBILITY_OPTIONS } from '@/utils/visibility';
import { onMaskClick, onMaskPointerDown } from '@/utils/useTemplateDialogs';

/* ── 1. Props & Emits ────────────────────────────────────────────────── */

const props = defineProps<{
  /** 新建 / 编辑模式：决定标题与 code 提示 */
  mode: 'create' | 'edit';
  /** 模板草稿（宿主直接修改其字段） */
  draft: VaultTemplate;
  /** JSON 源码编辑态文本 */
  json: string;
  /** 当前编辑页签 */
  tab: 'visual' | 'json';
  /** 保存中（禁用按钮） */
  saving: boolean;
  /** 保存错误文案 */
  error: string;
  /** 全部已装 / 内置积木（用于名称回填与候选编排） */
  allBlocks: VaultBlock[];
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'save'): void;
  (e: 'switch-tab', tab: 'visual' | 'json'): void;
  (e: 'update:json', value: string): void;
  /** 预览展示页（宿主打开 TemplatePreviewDialog） */
  (e: 'preview'): void;
  /** 预览某块积木（宿主打开 BlockPreviewDialog） */
  (e: 'preview-block', block: VaultBlock): void;
}>();

/* ── 2. 派生辅助 ─────────────────────────────────────────────────────── */

const editorBlocks = computed(() => props.draft.blocks ?? []);

/** 积木库（全部已装 / 内置积木）按编码索引，供编排行显示真实名字与说明 */
const blockByCode = computed(() => {
  const map = new Map<string, VaultBlock>();
  for (const block of props.allBlocks ?? []) map.set(block.code, block);
  return map;
});

/** 编排行显示名：积木库里的名字与说明（按 code 查全库，未命中回退 code） */
function rowBlockName(code: string): string {
  return blockByCode.value.get(code)?.name || code;
}
function rowBlockDesc(code: string): string {
  return blockByCode.value.get(code)?.description || '';
}
function rowBlockIcon(code: string): string {
  const block = blockByCode.value.get(code) as (VaultBlock & { icon?: string }) | undefined;
  return block?.icon || 'puzzle';
}

/** 写回积木编排并重排 order（1-based） */
function setBlocks(list: VaultTemplateBlock[]): void {
  props.draft.blocks = list.map((item, i) => ({ ...item, order: i + 1 }));
}

function addTemplateBlock(code: string): void {
  const clean = String(code || '').trim();
  if (!clean) return;
  if (editorBlocks.value.some(item => item.code === clean)) return;
  const target = (props.allBlocks ?? []).find(block => block.code === clean);
  // 候选列表已禁用不可用项；这里再做一次防御，避免停用/已卸载积木被写入编排
  if (!target || target.enabled === false) return;
  if (target.source === 'builtin' && target.installed === false) return;
  const next = { code: clean, enabled: true, order: editorBlocks.value.length + 1 } as unknown as VaultTemplateBlock;
  setBlocks([...editorBlocks.value, next]);
}

/** 移除一块积木（只影响本模板的编排，不动积木库） */
function removeTemplateBlock(idx: number): void {
  const list = [...editorBlocks.value];
  if (idx < 0 || idx >= list.length) return;
  list.splice(idx, 1);
  setBlocks(list);
}

function moveTemplateBlock(idx: number, dir: number): void {
  const list = [...editorBlocks.value];
  const to = idx + dir;
  if (to < 0 || to >= list.length) return;
  [list[idx], list[to]] = [list[to], list[idx]];
  setBlocks(list);
}

/* 拖拽排序状态 */

const blockDragFrom = ref<number | null>(null);
const blockDragOver = ref<number | null>(null);

function onBlockDragStart(idx: number, event: DragEvent): void {
  blockDragFrom.value = idx;
  event.dataTransfer?.setData('text/plain', String(idx));
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
}

function onBlockDragOver(idx: number, event: DragEvent): void {
  event.preventDefault();
  blockDragOver.value = idx;
}

function onBlockDrop(idx: number): void {
  const from = blockDragFrom.value;
  if (from === null || from === idx) {
    blockDragFrom.value = null;
    blockDragOver.value = null;
    return;
  }
  const list = [...editorBlocks.value];
  const [moved] = list.splice(from, 1);
  list.splice(idx, 0, moved);
  setBlocks(list);
  blockDragFrom.value = null;
  blockDragOver.value = null;
}

function onBlockDragEnd(): void {
  blockDragFrom.value = null;
  blockDragOver.value = null;
}

/**
 * 积木候选：取全库 `allBlocks`，把停用 / 已卸载 / 已加入都列出来并明确标注，
 * 只有可用状态能选（其余 `disabled`，按钮也禁用），避免保存时才被后端拒绝。
 * 这里不再受「显示已停用」筛选影响 —— 候选列表始终给出完整状态，但禁止选择不可用项。
 */
const addableBlocks = computed(() => {
  const used = new Set(editorBlocks.value.map(item => String(item.code || item.blockCode || '')));
  return (props.allBlocks ?? []).map(block => {
    const uninstalled = block.source === 'builtin' && block.installed === false;
    const disabled = block.enabled === false;
    const state = uninstalled ? 'uninstalled' : disabled ? 'disabled' : used.has(block.code) ? 'used' : 'available';
    return { ...block, used: used.has(block.code), state };
  });
});

const blockAddPick = ref('');
const pickedAddable = computed(() => addableBlocks.value.find(block => block.code === blockAddPick.value) ?? null);

function confirmAddBlock(): void {
  addTemplateBlock(blockAddPick.value);
  blockAddPick.value = '';
}

/** 预览某块已编排积木的渲染效果（复用宿主积木预览弹窗） */
function previewTemplateBlock(code: string): void {
  const block = (props.allBlocks ?? []).find(b => b.code === code);
  if (block) emit('preview-block', block);
}

/** 模板标签文本 ↔ draft.tags（逗号/顿号分隔，保存时去空去重；≤20 个，每个 ≤40 字） */
const tagsText = computed({
  get: () => (props.draft.tags ?? []).join('，'),
  set: (val: string) => {
    const out: string[] = [];
    for (const raw of String(val ?? '').split(/[,，、\s]+/)) {
      const tag = raw.trim().slice(0, 40);
      if (!tag || out.includes(tag)) continue;
      out.push(tag);
      if (out.length >= 20) break;
    }
    props.draft.tags = out;
  }
});

/** 事件包装：模板里 v-model 直接绑 draft 字段会变异 props，改用 computed/事件 */
function setField(field: 'code' | 'name' | 'category' | 'version' | 'description' | 'aiPrompt', value: string): void {
  props.draft[field] = value;
}
function setSortOrder(value: number): void {
  props.draft.sortOrder = value;
}
function setVisibility(value: string): void {
  props.draft.visibility = value as VaultTemplate['visibility'];
}
</script>

<template>
  <Teleport to="body">
    <div class="tpl-mask" @pointerdown="onMaskPointerDown" @click="onMaskClick($event, () => emit('close'))">
      <section class="panel tpl-dialog" role="dialog" aria-modal="true" aria-label="编辑模板">
        <header class="tpl-dialog__head">
          <div>
            <h2>{{ mode === 'create' ? '新建模板' : `编辑模板 · ${draft.code}` }}</h2>
            <p class="faint">支持可视化配置或直接编辑 `.template.json` 单文件源码</p>
          </div>
          <div class="tpl-dialog__head-actions">
            <div class="tpl-dialog__tabs">
              <button
                type="button"
                class="tpl-tab"
                :class="{ 'tpl-tab--on': tab === 'visual' }"
                @click="emit('switch-tab', 'visual')"
              >
                可视化表单
              </button>
              <button
                type="button"
                class="tpl-tab"
                :class="{ 'tpl-tab--on': tab === 'json' }"
                @click="emit('switch-tab', 'json')"
              >
                单文件 JSON
              </button>
            </div>
            <button
              type="button"
              class="btn btn--primary btn--sm"
              title="按当前草稿填入假数据，预览条目的展示页效果"
              @click="emit('preview')"
            >
              预览展示页
            </button>
          </div>
        </header>

        <div class="tpl-dialog__body">
          <p v-if="error" class="tpl-error">{{ error }}</p>

          <div v-if="tab === 'json'" class="tpl-json-wrap">
            <textarea
              :value="json"
              class="textarea tpl-json"
              spellcheck="false"
              @input="emit('update:json', ($event.target as HTMLTextAreaElement).value)"
            ></textarea>
          </div>

          <div v-else class="tpl-form">
            <!-- 固定头部：名字与介绍必填 -->
            <section class="tpl-fixed">
              <div class="tpl-fixed__label">
                <strong>基础信息</strong>
                <em>名字与介绍必填，固定在最上面</em>
              </div>
              <div class="tpl-form__grid">
                <label class="field">
                  <span>模板编码（code，唯一英文短标识）</span>
                  <input
                    :value="draft.code"
                    class="input"
                    placeholder="如 landing-page / shader-card"
                    @input="setField('code', ($event.target as HTMLInputElement).value)"
                  />
                  <em v-if="mode === 'edit'" class="tpl-code-tip"
                    >改编码 = 新建新编码模板并删除旧模板，已有内容不自动迁移</em
                  >
                </label>
                <label class="field">
                  <span>模板名称 <b class="tpl-req">*</b></span>
                  <input
                    :value="draft.name"
                    class="input"
                    placeholder="如：落地页版式"
                    @input="setField('name', ($event.target as HTMLInputElement).value)"
                  />
                </label>
                <label class="field">
                  <span>类别（category，必填）</span>
                  <input
                    :value="draft.category"
                    class="input"
                    placeholder="如：网页复刻 / 提示词 / 数据集"
                    @input="setField('category', ($event.target as HTMLInputElement).value)"
                  />
                </label>
                <label class="field">
                  <span>版本号（version）</span>
                  <input
                    :value="draft.version"
                    class="input"
                    placeholder="1.0"
                    @input="setField('version', ($event.target as HTMLInputElement).value)"
                  />
                </label>
                <label class="field">
                  <span>排序权重（数字越小越靠前）</span>
                  <input
                    :value.number="draft.sortOrder"
                    class="input"
                    type="number"
                    @input="setSortOrder(Number(($event.target as HTMLInputElement).value))"
                  />
                </label>
                <label class="field">
                  <span>默认可见性（新建条目时的初始值）</span>
                  <select
                    :value="draft.visibility"
                    class="input"
                    @change="setVisibility(($event.target as HTMLSelectElement).value)"
                  >
                    <option v-for="opt in VISIBILITY_OPTIONS" :key="opt.value" :value="opt.value">
                      {{ opt.label }}
                    </option>
                  </select>
                </label>
                <label class="field">
                  <span>模板标签（逗号分隔，最多 20 个）</span>
                  <input v-model="tagsText" class="input" placeholder="如：网页复刻，落地页" />
                </label>
              </div>
              <label class="field">
                <span>简介 <b class="tpl-req">*</b></span>
                <input
                  :value="draft.description"
                  class="input"
                  placeholder="这个模板收录什么内容、给谁用"
                  @input="setField('description', ($event.target as HTMLInputElement).value)"
                />
              </label>
            </section>

            <!-- 积木编排：按顺序渲染的积木，可增删、拖拽排序 -->
            <section class="tpl-subsec tpl-blocks-edit">
              <div class="tpl-subsec__head">
                <strong>积木编排</strong>
                <em
                  >开关决定收集 /
                  展示，顺序决定新建、编辑、详情的呈现次序；字段与文件槽位由积木契约声明，模板不单独配槽位</em
                >
              </div>
              <div
                v-for="(blk, idx) in editorBlocks"
                :key="blk.code"
                class="tpl-blockitem"
                :class="{ 'tpl-blockitem--off': !blk.enabled }"
              >
                <div
                  class="tpl-blockrow"
                  :class="{
                    'tpl-blockrow--dragging': blockDragFrom === idx,
                    'tpl-blockrow--over': blockDragOver === idx && blockDragFrom !== idx,
                    'tpl-blockrow--off': !blk.enabled
                  }"
                  draggable="true"
                  @dragstart="onBlockDragStart(idx, $event)"
                  @dragover="onBlockDragOver(idx, $event)"
                  @drop.prevent="onBlockDrop(idx)"
                  @dragend="onBlockDragEnd"
                >
                  <span class="tpl-blockrow__drag" title="拖拽排序">⠿</span>
                  <span class="tpl-blockrow__no">{{ idx + 1 }}</span>
                  <label class="tpl-check tpl-blockrow__toggle" :title="rowBlockDesc(blk.code)">
                    <input v-model="blk.enabled" type="checkbox" />
                    <span><BlockIcon :name="rowBlockIcon(blk.code)" /> {{ rowBlockName(blk.code) }}</span>
                  </label>
                  <span class="tpl-blockrow__spacer"></span>
                  <button
                    class="btn btn--ghost btn--sm tpl-blockrow__preview"
                    type="button"
                    title="预览这块积木渲染出来的样子"
                    @click="previewTemplateBlock(blk.code)"
                  >
                    <BlockIcon name="eye" /> 预览
                  </button>
                  <button
                    class="btn btn--ghost btn--sm"
                    type="button"
                    :disabled="idx === 0"
                    title="上移"
                    @click="moveTemplateBlock(idx, -1)"
                  >
                    ↑
                  </button>
                  <button
                    class="btn btn--ghost btn--sm"
                    type="button"
                    :disabled="idx === editorBlocks.length - 1"
                    title="下移"
                    @click="moveTemplateBlock(idx, 1)"
                  >
                    ↓
                  </button>
                  <button
                    class="btn btn--ghost btn--sm tpl-blockrow__remove"
                    type="button"
                    title="从本模板移除这块积木"
                    @click="removeTemplateBlock(idx)"
                  >
                    <BlockIcon name="x" />
                  </button>
                </div>
              </div>
              <div class="tpl-blockrow-add">
                <select v-model="blockAddPick" class="input">
                  <option value="" disabled>选一块积木加入编排…</option>
                  <option
                    v-for="block in addableBlocks"
                    :key="block.code"
                    :value="block.code"
                    :disabled="block.state !== 'available'"
                  >
                    {{ block.name }}（{{ block.code }}）
                    <template v-if="block.state === 'uninstalled'"> · 已卸载（需先在积木库安装）</template>
                    <template v-else-if="block.state === 'disabled'"> · 已停用（需先在积木库启用）</template>
                    <template v-else-if="block.state === 'used'"> · 已加入</template>
                  </option>
                </select>
                <button
                  class="btn btn--sm"
                  type="button"
                  :disabled="!pickedAddable || pickedAddable.state !== 'available'"
                  @click="confirmAddBlock"
                >
                  + 添加积木
                </button>
              </div>
              <p v-if="!editorBlocks.length" class="tpl-subsec__tip">还没有积木编排，从上方添加一块开始。</p>
            </section>

            <div class="tpl-subsec">
              <div class="tpl-subsec__head"><strong>给其他 AI 的提示词（aiPrompt）</strong></div>
              <p class="tpl-subsec__tip">
                别的 AI 通过 <code>GET /api/vault/v1/templates/{code}</code> 取到它，据此生成同款资源。
              </p>
              <textarea
                :value="draft.aiPrompt"
                class="textarea tpl-prompt"
                rows="6"
                placeholder="写清要生成什么、格式限制、字段含义、写入顺序…"
                @input="setField('aiPrompt', ($event.target as HTMLTextAreaElement).value)"
              ></textarea>
            </div>
          </div>
        </div>

        <footer class="tpl-dialog__foot">
          <button class="btn" type="button" :disabled="saving" @click="emit('close')">取消</button>
          <button class="btn btn--primary" type="button" :disabled="saving" @click="emit('save')">
            {{ saving ? '保存中…' : '保存模板' }}
          </button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="../styles/dialog-base.css"></style>
<style scoped src="../styles/form-fields.css"></style>
<style scoped src="../styles/block-rows.css"></style>

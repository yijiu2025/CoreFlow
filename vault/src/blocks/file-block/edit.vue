<script setup lang="ts">
/**
 * 文件积木 · 编辑组件（新建页 / 条目编辑页共用）
 *
 * 按模板绑定的积木渲染编辑区：本组件负责文件积木自己的上传界面 ——
 *   ① 先填 role（槽位声明 `allowCustomRoles` 时如填「左视图」，否则用默认 role）；
 *   ② 再选择 / 拖放文件；
 *   ③ 自动展示识别出来的名称 / 类型 / 大小 / 修改时间。
 *
 * 只做界面交互，不请求接口、不持有文件对象：文件状态与动作全部来自 `ctx`
 * （新建页、条目编辑页都是先暂存，点提交 / 保存时才上传）。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { computed, ref } from 'vue';
import type { BlockEditContext, BlockEditSlot, BlockGroup } from '@/theme/views/block-edit';

const props = defineProps<{
  /** 新建 / 编辑页共用的积木编辑上下文（槽位文件状态 + 选择动作） */
  ctx: BlockEditContext;
  /** 当前积木分组（按模板编排产生，含本积木的槽位） */
  group: BlockGroup;
}>();

/** 每个槽位各自的隐藏 file input（避免一个公共 input 抢 role） */
const slotInputs = ref<Record<string, HTMLInputElement | null>>({});

/**
 * 记录某个槽位的隐藏 file input 元素
 *
 * @param key 槽位 key
 * @param el  `:ref` 回调传入的元素
 * @returns 无
 */
function setSlotInput(key: string, el: unknown): void {
  slotInputs.value[key] = el instanceof HTMLInputElement ? el : null;
}

/**
 * 触发某个槽位的文件选择框
 *
 * @param key 槽位 key
 * @returns 无
 */
function triggerSlot(key: string): void {
  slotInputs.value[key]?.click();
}

/**
 * 槽位当前 role 的错误文案（空串 = 可继续选择）
 *
 * @param slot 槽位视图
 * @returns 错误文案
 */
function slotRoleError(slot: BlockEditSlot): string {
  return props.ctx.roleError(slot.role);
}

/**
 * 按槽位的单/多文件设置，把选中的文件交给 ctx（role 取槽位当前输入值）
 *
 * @param slot  槽位视图
 * @param files 原始文件列表
 * @returns 无
 */
function acceptFiles(slot: BlockEditSlot, files: File[]): void {
  if (slotRoleError(slot)) return;
  const list = slot.multiple ? files : files.slice(0, 1);
  if (!list.length) return;
  void props.ctx.pickFiles(slot.key, list);
}

/**
 * 槽位 input 选完文件
 *
 * @param slot  槽位视图
 * @param event change 事件
 * @returns 无
 */
function onSlotChange(slot: BlockEditSlot, event: Event): void {
  const input = event.target as HTMLInputElement;
  acceptFiles(slot, Array.from(input.files ?? []));
  input.value = '';
}

/**
 * 拖文件到槽位上
 *
 * @param slot  槽位视图
 * @param event drop 事件
 * @returns 无
 */
function onSlotDrop(slot: BlockEditSlot, event: DragEvent): void {
  acceptFiles(slot, Array.from(event.dataTransfer?.files ?? []));
}

/** 文件行状态文案 */
function statusText(status: BlockEditSlot['files'][number]['status']): string {
  if (status === 'ready') return '待上传';
  if (status === 'uploading') return '上传中';
  if (status === 'done') return '已上传';
  if (status === 'error') return '失败';
  return '';
}

/** 槽位选择按钮文案 */
function pickLabel(slot: BlockEditSlot): string {
  if (!slot.files.length) return '选择文件';
  return slot.multiple ? '继续添加文件' : '重新选择';
}

/** 当前输入框提示 */
function rolePlaceholder(slot: BlockEditSlot): string {
  if (slot.allowCustomRoles) return `如：${slot.defaultRole} / 左视图`;
  return slot.defaultRole;
}

const hasFiles = computed(() => props.group.slots.some(slot => slot.files.length > 0));
</script>

<template>
  <div class="fe">
    <div
      v-for="slot in group.slots"
      :key="slot.key"
      class="fe__slot"
      :class="{ 'fe__slot--ready': slot.files.length > 0, 'fe__slot--error': Boolean(slotRoleError(slot)) }"
      @dragover.prevent
      @drop.prevent="onSlotDrop(slot, $event)"
    >
      <div class="fe__slot-head">
        <span class="fe__slot-label">{{ slot.label }}</span>
        <span v-if="slot.required" class="fe__slot-req">必填</span>
        <span v-else class="fe__slot-opt">选填</span>
        <span class="fe__slot-hint"> {{ slot.multiple ? '可一次多选' : '单文件' }} · 任意格式，单文件 ≤ 100MB </span>
      </div>

      <!-- ① 先填 role -->
      <div class="fe__role">
        <label class="fe__role-label" :for="`fe-role-${slot.key}`">role</label>
        <input
          :id="`fe-role-${slot.key}`"
          class="input fe__role-input"
          :class="{ 'is-bad': Boolean(slotRoleError(slot)) }"
          type="text"
          maxlength="32"
          :value="slot.role"
          :placeholder="rolePlaceholder(slot)"
          :aria-invalid="Boolean(slotRoleError(slot))"
          :disabled="ctx.busy.value"
          @input="ctx.setSlotRole(slot.key, ($event.target as HTMLInputElement).value)"
        />
        <span class="fe__role-tip">
          {{ slot.allowCustomRoles ? '可自填归属（如：左视图 / 正视图 / 封面）' : '由槽位固定，无需修改' }}
        </span>
      </div>
      <p v-if="slotRoleError(slot)" class="fe__err">{{ slotRoleError(slot) }}（填好 role 后再选文件）</p>

      <!-- ② 再选文件 -->
      <div class="fe__drop">
        <button
          class="btn btn--sm"
          type="button"
          :disabled="ctx.busy.value || Boolean(slotRoleError(slot))"
          @click="triggerSlot(slot.key)"
        >
          {{ pickLabel(slot) }}
        </button>
        <span v-if="!slot.files.length" class="fe__drop-tip">拖文件到这里，或点左侧按钮选择</span>
        <span v-else class="fe__drop-tip">文件信息已自动识别</span>
      </div>

      <!-- ③ 自动识别出的信息 -->
      <div v-if="slot.files.length" class="fe__rows">
        <div v-for="row in slot.files" :key="row.key" class="fe__row">
          <div class="fe__row-main">
            <span class="fe__row-name" :title="row.name">{{ row.name }}</span>
            <span class="fe__row-meta">
              <span class="fe__chip fe__chip--role">{{ row.role }}</span>
              <span class="fe__chip fe__chip--type">{{ row.typeText }}</span>
              <span class="fe__chip fe__chip--size">{{ row.sizeText }}</span>
              <span class="fe__chip fe__chip--time">{{ row.modifiedText }}</span>
            </span>
          </div>
          <div class="fe__row-side">
            <span class="fe__status" :class="`fe__status--${row.status}`">{{ statusText(row.status) }}</span>
            <button
              class="fe__row-x"
              type="button"
              :disabled="ctx.busy.value"
              :aria-label="`移除 ${row.name}`"
              :title="`移除 ${row.name}`"
              @click="ctx.removeFile(slot.key, row.key)"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          <div v-if="row.status === 'uploading' || row.status === 'error'" class="fe__bar">
            <div class="bar">
              <div
                class="bar__fill"
                :class="{ 'bar__fill--error': row.status === 'error' }"
                :style="{ width: row.status === 'error' ? '100%' : `${Math.max(2, row.progress)}%` }"
              ></div>
            </div>
            <span class="fe__bar-text">{{ row.status === 'error' ? '失败' : `${row.progress}%` }}</span>
          </div>
          <p v-if="row.error" class="fe__err">{{ row.error }}</p>
        </div>
      </div>

      <input
        :ref="el => setSlotInput(slot.key, el)"
        class="fe__input"
        type="file"
        :accept="slot.accept || '*/*'"
        :multiple="slot.multiple"
        @change="onSlotChange(slot, $event)"
      />
    </div>

    <p v-if="!hasFiles" class="fe__empty-tip">
      先填 role（如「左视图」）→ 选择文件 → 名称、类型、大小与修改时间会自动识别。
    </p>
  </div>
</template>

<style scoped>
/* 文件积木编辑区：颜色一律走主题令牌 --mauth-*，浅色 / 深色自适应 */
.fe {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.fe__slot {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm, 9px);
  background: var(--mauth-surface-2);
  transition:
    border-color 0.15s,
    background-color 0.15s;
}

.fe__slot--ready {
  border-color: color-mix(in srgb, var(--mauth-primary) 40%, var(--mauth-border));
}

.fe__slot--error {
  border-color: var(--mauth-danger);
}

.fe__slot-head {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.fe__slot-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-text);
}

.fe__slot-req,
.fe__slot-opt {
  padding: 1px 6px;
  border-radius: 5px;
  font-size: 10.5px;
  line-height: 1.5;
}

.fe__slot-req {
  background: color-mix(in srgb, var(--mauth-warn) 18%, transparent);
  color: var(--mauth-warn);
}

.fe__slot-opt {
  background: var(--mauth-surface);
  color: var(--mauth-text-faint);
}

.fe__slot-hint {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--mauth-text-faint);
}

.fe__role {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.fe__role-label {
  flex: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--mauth-text-mid);
}

.fe__role-input {
  flex: 0 1 200px;
  min-width: 120px;
  font-size: 12.5px;
}

.fe__role-input.is-bad {
  border-color: var(--mauth-danger);
}

.fe__role-tip {
  flex: 1 1 180px;
  min-width: 0;
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.fe__drop {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.fe__drop-tip {
  font-size: 12px;
  color: var(--mauth-text-faint);
}

.fe__rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.fe__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  padding: 8px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  background: var(--mauth-surface);
}

.fe__row-main {
  flex: 1 1 220px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  line-height: 20px;
}

.fe__row-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  line-height: 20px;
  color: var(--mauth-text);
}

.fe__row-meta {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 4px;
  min-width: 0;
  font-size: 10.5px;
  line-height: 1.6;
}

.fe__chip {
  display: inline-block;
  max-width: 132px;
  padding: 1px 7px;
  border: 1px solid var(--mauth-border);
  border-radius: 999px;
  background: var(--mauth-surface-2);
  color: var(--mauth-text-mid);
  font-size: inherit;
  line-height: inherit;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.fe__chip--role {
  border-color: color-mix(in srgb, var(--mauth-primary) 35%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-primary) 12%, transparent);
  color: var(--mauth-primary);
}

.fe__chip--type {
  border-color: color-mix(in srgb, var(--mauth-accent) 35%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-accent) 12%, transparent);
  color: var(--mauth-accent);
}

.fe__chip--size {
  border-color: color-mix(in srgb, var(--mauth-ok, #16a34a) 35%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-ok, #16a34a) 12%, transparent);
  color: var(--mauth-ok, #16a34a);
}

.fe__chip--time {
  border-color: color-mix(in srgb, var(--mauth-warn, #f59e0b) 35%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-warn, #f59e0b) 12%, transparent);
  color: var(--mauth-warn, #f59e0b);
}

.fe__row-side {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: none;
  align-self: center;
  height: 20px;
  margin-left: auto;
}

.fe__status {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--mauth-primary) 12%, transparent);
  color: var(--mauth-primary);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
}

.fe__status--done {
  background: color-mix(in srgb, var(--mauth-ok, #16a34a) 14%, transparent);
  color: var(--mauth-ok, #16a34a);
}

.fe__status--error {
  background: color-mix(in srgb, var(--mauth-danger) 14%, transparent);
  color: var(--mauth-danger);
}

.fe__row-x {
  flex: none;
  width: 20px;
  height: 20px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mauth-danger) 12%, transparent);
  color: var(--mauth-danger);
  cursor: pointer;
  transition:
    background-color 0.15s,
    color 0.15s;
}

.fe__row-x svg {
  width: 11px;
  height: 11px;
  display: block;
  pointer-events: none;
}

.fe__row-x:hover:not(:disabled) {
  background: var(--mauth-danger);
  color: #fff;
}

.fe__row-x:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.fe__bar {
  flex: 1 0 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.fe__bar .bar {
  flex: 1 1 auto;
}

.fe__bar-text {
  flex: none;
  font-variant-numeric: tabular-nums;
}

.fe__err {
  margin: 0;
  font-size: 11.5px;
  color: var(--mauth-danger);
}

.fe__empty-tip {
  margin: 0;
  font-size: 11.5px;
  color: var(--mauth-text-faint);
}

.fe__input {
  display: none;
}

@media (max-width: 820px) {
  .fe__slot-hint {
    margin-left: 0;
    flex-basis: 100%;
  }
}
</style>

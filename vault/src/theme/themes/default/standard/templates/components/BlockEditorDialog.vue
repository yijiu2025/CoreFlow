<script setup lang="ts">
/**
 * 模板管理 · 积木编辑弹窗（启停 + 基础信息 + 字段契约 / 生成规范）
 *
 * 从 `standard/templates/index.vue` 拆出：`blockDraft` 是宿主的可编辑草稿，
 * 本组件直接改它的字段；字段契约 / 样例值用 JSON 文本双向映射，录入中语法
 * 未闭合时保留上次解析结果，不打断编辑。只声明字段契约的字段区按 fieldSchema 是否非空显示；
 * 仅声明 fileSlots 的积木不显示字段契约区。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, watch, ref } from 'vue';
import { createLogger } from 'wb-logkit';
import type { VaultBlock, VaultFieldSchema } from '@/api/types';
import { parseJsonObject } from '@/utils/template-display-utils';
import { onMaskClick, onMaskPointerDown } from '@/utils/useTemplateDialogs';

const log = createLogger('vault:templates-block-editor');

/* ── 1. Props & Emits ────────────────────────────────────────────────── */

const props = defineProps<{
  mode: 'create' | 'edit';
  /** 积木编辑草稿（宿主提供并直接修改） */
  draft: VaultBlock;
  saving: boolean;
  error: string;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'save'): void;
  /** 预览当前草稿的渲染效果 */
  (e: 'preview', block: VaultBlock): void;
}>();

/* ── 2. 契约派生与 JSON 文本映射 ─────────────────────────────────────── */

/**
 * 只有带结构化字段的积木（fieldSchema 非空）才展示自己的字段契约配置区。
 * 文件槽位（fileSlots）由积木组件包声明，不在这个弹窗里编辑。
 */
const hasContract = computed(() => {
  const d = props.draft;
  return Array.isArray(d?.fieldSchema) && d.fieldSchema.length > 0;
});

/** 弹窗副标题：据实说明当前能否在此配置契约 */
const hint = computed(() => {
  if (hasContract.value) return 'UI 由前端组件包提供，这里配置该积木的数据契约';
  const slots = Array.isArray(props.draft?.fileSlots) ? props.draft.fileSlots.length : 0;
  return slots
    ? `文件槽位由积木组件包声明（${slots} 个），无需在这里配置`
    : 'UI 与展示逻辑均由前端组件包提供，纯展示积木无需数据契约';
});

/** 字段契约 JSON 文本：与 draft.fieldSchema 同步；解析失败时保留输入态不覆盖 */
const fieldSchemaText = ref(JSON.stringify(props.draft.fieldSchema ?? [], null, 2));

watch(
  () => props.draft.fieldSchema,
  val => {
    fieldSchemaText.value = JSON.stringify(val ?? [], null, 2);
  }
);

/**
 * 把字段契约文本写回草稿：解析成功且是数组才更新草稿，
 * 录入中的非法 JSON 只留在 textarea 里，不覆盖草稿、不打断编辑。
 *
 * @param val textarea 当前文本
 * @returns 无
 */
function onFieldSchemaInput(val: string): void {
  fieldSchemaText.value = val;
  try {
    const parsed = JSON.parse(val) as unknown;
    if (Array.isArray(parsed)) props.draft.fieldSchema = parsed as VaultFieldSchema[];
  } catch (err) {
    log.warn('字段契约 JSON 解析失败（录入中），保留输入态', { err });
  }
}

/** 样例值文本：与 draft.sampleValues 同步；解析失败保留上次对象 */
const sampleValuesText = ref(JSON.stringify(props.draft.sampleValues ?? {}, null, 2));

watch(
  () => props.draft.sampleValues,
  val => {
    sampleValuesText.value = JSON.stringify(val ?? {}, null, 2);
  }
);

function onSampleValuesInput(val: string): void {
  sampleValuesText.value = val;
  props.draft.sampleValues = parseJsonObject(val, props.draft.sampleValues ?? {});
}

/** 基础字段写入：v-model 直接变更 props 对象字段，模板里统一走事件 */
function setField(field: 'code' | 'name' | 'groupId' | 'description' | 'specPrompt', value: string): void {
  props.draft[field] = value;
}
function setSortOrder(value: number): void {
  props.draft.sortOrder = value;
}
function setEnabled(value: boolean): void {
  props.draft.enabled = value;
}
</script>

<template>
  <Teleport to="body">
    <div class="tpl-mask" @pointerdown="onMaskPointerDown" @click="onMaskClick($event, () => emit('close'))">
      <section class="panel tpl-dialog tpl-blockdialog" role="dialog" aria-modal="true" aria-label="编辑积木">
        <header class="tpl-dialog__head">
          <div>
            <h2>编辑积木 · {{ draft.code }}</h2>
            <p class="faint">{{ hint }}</p>
          </div>
          <label class="tpl-check">
            <input
              :checked="draft.enabled"
              type="checkbox"
              @change="setEnabled(($event.target as HTMLInputElement).checked)"
            />
            <span>启用</span>
          </label>
        </header>
        <div class="tpl-dialog__body">
          <p v-if="error" class="tpl-error">{{ error }}</p>
          <div class="tpl-form__grid">
            <label class="field">
              <span>积木编码（code，英文短标识）</span>
              <input
                :value="draft.code"
                class="input"
                :disabled="mode === 'edit'"
                placeholder="如 image-carousel"
                @input="setField('code', ($event.target as HTMLInputElement).value)"
              />
            </label>
            <label class="field">
              <span>积木名字 <b class="tpl-req">*</b></span>
              <input
                :value="draft.name"
                class="input"
                placeholder="如：横向卡片流"
                @input="setField('name', ($event.target as HTMLInputElement).value)"
              />
            </label>
            <label class="field">
              <span>分组（选填，留空=默认）</span>
              <input
                :value="draft.groupId"
                class="input"
                placeholder="手输分组 id，如 visual / doc"
                @input="setField('groupId', ($event.target as HTMLInputElement).value)"
              />
              <em class="tpl-field-tip">只是给积木归类方便查找，留空即默认分组</em>
            </label>
            <label class="field">
              <span>排序权重</span>
              <input
                :value.number="draft.sortOrder"
                class="input"
                type="number"
                @input="setSortOrder(Number(($event.target as HTMLInputElement).value))"
              />
            </label>
          </div>
          <label class="field">
            <span>积木介绍 <b class="tpl-req">*</b></span>
            <textarea
              :value="draft.description"
              class="textarea"
              rows="2"
              placeholder="一句话说明这块积木收什么、怎么排版"
              @input="setField('description', ($event.target as HTMLTextAreaElement).value)"
            ></textarea>
          </label>

          <!-- 数据契约：仅字段型积木（fieldSchema 非空）需要；纯展示积木无契约，整块不显示 -->
          <template v-if="hasContract">
            <section class="tpl-contract-sec">
              <div class="tpl-contract-sec__head">
                <div>
                  <strong>字段契约</strong>
                  <em
                    >定义这块积木收哪些结构化字段；type 支持
                    string/text/number/boolean/color/enum/array/object/json/markdown/file</em
                  >
                </div>
              </div>
              <textarea
                :value="fieldSchemaText"
                class="textarea tpl-mono"
                rows="6"
                spellcheck="false"
                placeholder='[{"key":"title","type":"string","label":"标题","required":true}]'
                @input="onFieldSchemaInput(($event.target as HTMLTextAreaElement).value)"
              ></textarea>
              <p class="tpl-subsec__tip">
                数组结构，逐项声明 key / type / label / required / hint 等；保存时服务端校验。
              </p>
            </section>

            <section class="tpl-contract-sec">
              <div class="tpl-contract-sec__head">
                <div>
                  <strong>生成规范与样例</strong>
                  <em>specPrompt 告诉 AI 这块积木的语义；sampleValues 给 AI 参考格式</em>
                </div>
              </div>
              <label class="field">
                <span>生成规范（specPrompt）</span>
                <textarea
                  :value="draft.specPrompt"
                  class="textarea"
                  rows="4"
                  placeholder="用自然语言描述这块积木适合展示什么内容、字段含义与排版意图…"
                  @input="setField('specPrompt', ($event.target as HTMLTextAreaElement).value)"
                ></textarea>
              </label>
              <label class="field">
                <span>参考样例（sampleValues JSON）</span>
                <textarea
                  :value="sampleValuesText"
                  class="textarea tpl-mono"
                  rows="4"
                  spellcheck="false"
                  @input="onSampleValuesInput(($event.target as HTMLTextAreaElement).value)"
                ></textarea>
              </label>
            </section>
          </template>
        </div>
        <footer class="tpl-dialog__foot">
          <button class="btn" type="button" :disabled="saving" @click="emit('close')">取消</button>
          <button
            class="btn btn--ghost"
            type="button"
            title="用假数据预览当前草稿的渲染效果"
            @click="emit('preview', draft)"
          >
            预览草稿
          </button>
          <button class="btn btn--primary" type="button" :disabled="saving" @click="emit('save')">
            {{ saving ? '保存中…' : '保存积木' }}
          </button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="../styles/dialog-base.css"></style>
<style scoped src="../styles/form-fields.css"></style>

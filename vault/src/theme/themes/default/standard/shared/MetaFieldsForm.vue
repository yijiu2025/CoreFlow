<script setup lang="ts">
/**
 * 公用 · 积木动态字段表单（按模板积木 fieldSchema 派生）
 *
 * 新建页与条目编辑弹窗共用：string / text / color / number / boolean / enum /
 * array / object 统一渲染。array 字段两种子形态：
 *   · itemType=object → 对象列表手风琴编辑器（默认每条只显示序号+缩略内容，
 *     点哪条展开哪条，展开新的自动收起旧的；行内按元素结构出输入框）；
 *   · 其余 → 逗号分隔单行输入（沿用旧行为）。
 * object 的文本 ↔ 值转换只留在本组件。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { computed, ref } from 'vue';
import { createLogger } from 'wb-logkit';
import type { VaultTemplateMetaField } from '@/api/types';

const log = createLogger('vault:meta-fields');

const props = defineProps<{
  /** 动态字段声明（模板绑定积木的 fieldSchema 派生） */
  fields: VaultTemplateMetaField[];
  /** 当前字段值；直接传 Ref 也行（模板里自动解包） */
  values: Record<string, unknown>;
  /** 写回一个字段 */
  update: (key: string, value: unknown) => void;
}>();

/** 当前字段值：兼容父级传 Ref 或纯对象（编辑弹窗里从 ctx 取值） */
const vals = computed<Record<string, unknown>>(() => {
  const raw = props.values as unknown as { value?: Record<string, unknown> };
  return raw && typeof raw === 'object' && 'value' in raw && raw.value && typeof raw.value === 'object'
    ? raw.value
    : (props.values as Record<string, unknown>);
});

/* ── 动态 array / object 字段的文本映射 ──────────────────────────────── */

/**
 * array 字段值 → 输入框文本（用逗号拼）
 *
 * @param val 原始字段值
 * @returns 逗号分隔文本
 */
function arrayFieldText(val: unknown): string {
  return Array.isArray(val) ? val.join(', ') : val ? String(val) : '';
}

/**
 * array 字段输入：按中英文逗号切分并去空
 *
 * @param key 字段 key
 * @param raw 输入框原文
 * @returns 无
 */
function onArrayFieldInput(key: string, raw: string): void {
  const list = raw
    .split(/[,，]/)
    .map(item => item.trim())
    .filter(Boolean);
  props.update(key, list);
}

/**
 * object 字段值 → 输入框文本（JSON 美化）
 *
 * @param val 原始字段值
 * @returns JSON 文本；序列化失败返回空串
 */
function objectFieldText(val: unknown): string {
  if (val == null) return '';
  if (typeof val === 'string') return val;
  try {
    return JSON.stringify(val, null, 2);
  } catch (err) {
    log.warn('meta 值序列化失败，返回空串', { err });
    return '';
  }
}

/**
 * object 字段输入：空串清值；JSON 合法才写回，录入中语法未闭合时保留原值
 *
 * @param key 字段 key
 * @param raw 输入框原文
 * @returns 无
 */
function onObjectFieldInput(key: string, raw: string): void {
  if (!raw.trim()) {
    props.update(key, undefined);
    return;
  }
  try {
    props.update(key, JSON.parse(raw));
  } catch (err) {
    log.warn('meta 字段 JSON 解析失败（录入中），保留原值', { err });
  }
}

/* ── 对象列表编辑器（array + itemType=object） ──────────────────────── */

/** 元素结构声明：从 fieldSchema 的 fields 描述派生（无声明时回落到 prompt-block 惯例） */
interface ObjListCol {
  key: string;
  label: string;
  multiline?: boolean;
}

/**
 * 解析对象列表的列结构：field.fields 数组（[{key,label,multiline}]），
 * 缺省回落 [{title},{prompt 多行},{hint}]
 *
 * @param field 字段声明
 * @returns 列结构
 */
function objectListCols(field: VaultTemplateMetaField): ObjListCol[] {
  const raw = (field as unknown as { fields?: Array<{ key?: string; label?: string; multiline?: boolean }> }).fields;
  if (Array.isArray(raw) && raw.length) {
    return raw
      .filter(col => col && typeof col.key === 'string' && col.key)
      .map(col => ({ key: col.key as string, label: col.label || (col.key as string), multiline: col.multiline }));
  }
  return [
    { key: 'title', label: '标题' },
    { key: 'prompt', label: '内容', multiline: true },
    { key: 'hint', label: '说明' }
  ];
}

/**
 * 对象列表当前行数据（非数组/脏数据归一为对象数组）
 *
 * @param val 原始字段值
 * @returns 行对象数组
 */
function objectListRows(val: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(val)) return [];
  return val.map(row => (row && typeof row === 'object' && !Array.isArray(row) ? row : {}));
}

/**
 * 加一行：按列结构派生空对象追加
 *
 * @param field 字段声明
 * @param key 字段 key
 * @returns 无
 */
function addObjectRow(field: VaultTemplateMetaField, key: string): void {
  const rows = objectListRows(vals.value[key]);
  const blank: Record<string, unknown> = {};
  for (const col of objectListCols(field)) blank[col.key] = '';
  props.update(key, [...rows, blank]);
  expandedRow.value = `${key}:${rows.length}`; // 新行自动展开
}

/**
 * 删一行
 *
 * @param key 字段 key
 * @param index 行下标
 * @returns 无
 */
function removeObjectRow(key: string, index: number): void {
  const rows = objectListRows(vals.value[key]);
  props.update(
    key,
    rows.filter((_, i) => i !== index)
  );
}

/**
 * 改一行某列
 *
 * @param key 字段 key
 * @param index 行下标
 * @param colKey 列 key
 * @param value 新值
 * @returns 无
 */
function updateObjectRow(key: string, index: number, colKey: string, value: unknown): void {
  const rows = objectListRows(vals.value[key]);
  if (!rows[index]) return;
  props.update(
    key,
    rows.map((row, i) => (i === index ? { ...row, [colKey]: value } : row))
  );
}

/* ── 对象列表手风琴：默认收起（序号 + 缩略内容），点哪条展开哪条 ────── */

/** 展开的行：`字段key:行下标`；同一时刻全局只展开一条 */
const expandedRow = ref<string | null>(null);

/**
 * 切换某条展开/收起（展开新的自动收起旧的）
 *
 * @param key 字段 key
 * @param index 行下标
 * @returns 无
 */
function toggleObjectRow(key: string, index: number): void {
  const id = `${key}:${index}`;
  expandedRow.value = expandedRow.value === id ? null : id;
}

/**
 * 某条是否处于展开态
 *
 * @param key 字段 key
 * @param index 行下标
 * @returns 是否展开
 */
function isRowExpanded(key: string, index: number): boolean {
  return expandedRow.value === `${key}:${index}`;
}

/**
 * 收起态缩略摘要：按列结构取第一条有值的列，超长截断
 *
 * @param field 字段声明
 * @param row 行数据
 * @returns 单行摘要文本
 */
function rowSummary(field: VaultTemplateMetaField, row: Record<string, unknown>): string {
  for (const col of objectListCols(field)) {
    const raw = row[col.key];
    const text = typeof raw === 'string' ? raw.trim() : raw != null ? String(raw) : '';
    if (text) {
      return text.length > 60 ? `${text.slice(0, 60)}…` : text;
    }
  }
  return '（空）';
}
</script>

<template>
  <div v-if="fields.length" class="mf">
    <div v-for="field in fields" :key="field.key" class="field">
      <label :for="`vault-dyn-${field.key}`">
        {{ field.label }} <code class="mf__key">{{ field.key }}</code>
        <span v-if="field.required" class="mf__req">必填</span>
      </label>
      <input
        v-if="field.type === 'string' || field.type === 'color'"
        :id="`vault-dyn-${field.key}`"
        :type="field.type === 'color' ? 'color' : 'text'"
        class="input"
        :value="String(vals[field.key] ?? '')"
        :placeholder="field.placeholder || ''"
        @input="update(field.key, ($event.target as HTMLInputElement).value)"
      />
      <input
        v-else-if="field.type === 'number'"
        :id="`vault-dyn-${field.key}`"
        type="number"
        class="input"
        :value="vals[field.key] ?? ''"
        :placeholder="field.placeholder || ''"
        @input="
          update(
            field.key,
            ($event.target as HTMLInputElement).value === ''
              ? undefined
              : Number(($event.target as HTMLInputElement).value)
          )
        "
      />
      <label v-else-if="field.type === 'boolean'" class="mf__check">
        <input
          :id="`vault-dyn-${field.key}`"
          type="checkbox"
          :checked="Boolean(vals[field.key])"
          @change="update(field.key, ($event.target as HTMLInputElement).checked)"
        />
        <span>{{ field.hint || '启用' }}</span>
      </label>
      <select
        v-else-if="field.type === 'enum'"
        :id="`vault-dyn-${field.key}`"
        class="input"
        :value="String(vals[field.key] ?? '')"
        @change="update(field.key, ($event.target as HTMLSelectElement).value)"
      >
        <option value="">请选择</option>
        <option v-for="opt in field.values ?? []" :key="opt" :value="opt">{{ opt }}</option>
      </select>
      <div v-else-if="field.type === 'array' && field.itemType === 'object'" class="mf__objlist">
        <div
          v-for="(row, ri) in objectListRows(vals[field.key])"
          :key="ri"
          class="mf__objrow"
          :class="{ 'is-open': isRowExpanded(field.key, ri) }"
        >
          <!-- 收起态：序号 + 缩略内容，点哪条展开哪条 -->
          <button
            type="button"
            class="mf__objrow-toggle"
            :aria-expanded="isRowExpanded(field.key, ri)"
            @click="toggleObjectRow(field.key, ri)"
          >
            <span class="mf__objrow-no">{{ ri + 1 }}</span>
            <span class="mf__objrow-sum">{{ rowSummary(field, row) }}</span>
            <span class="mf__objrow-caret" aria-hidden="true"></span>
          </button>
          <template v-if="isRowExpanded(field.key, ri)">
            <div class="mf__objrow-head">
              <span class="mf__objrow-hint">第 {{ ri + 1 }} 条</span>
              <button
                type="button"
                class="mf__objrow-del"
                :aria-label="`删除第 ${ri + 1} 条`"
                @click.stop="removeObjectRow(field.key, ri)"
              >
                删除
              </button>
            </div>
            <div v-for="col in objectListCols(field)" :key="col.key" class="mf__objrow-field">
              <label :for="`vault-dyn-${field.key}-${ri}-${col.key}`">{{ col.label }}</label>
              <textarea
                v-if="col.multiline"
                :id="`vault-dyn-${field.key}-${ri}-${col.key}`"
                class="textarea"
                rows="4"
                :value="String(row[col.key] ?? '')"
                :placeholder="field.placeholder || ''"
                @input="updateObjectRow(field.key, ri, col.key, ($event.target as HTMLTextAreaElement).value)"
              ></textarea>
              <input
                v-else
                :id="`vault-dyn-${field.key}-${ri}-${col.key}`"
                type="text"
                class="input"
                :value="String(row[col.key] ?? '')"
                @input="updateObjectRow(field.key, ri, col.key, ($event.target as HTMLInputElement).value)"
              />
            </div>
          </template>
        </div>
        <button type="button" class="mf__objadd" @click="addObjectRow(field, field.key)">+ 添加一条</button>
      </div>
      <input
        v-else-if="field.type === 'array'"
        :id="`vault-dyn-${field.key}`"
        type="text"
        class="input"
        :value="arrayFieldText(vals[field.key])"
        :placeholder="field.placeholder || '用逗号分隔多个值'"
        @input="onArrayFieldInput(field.key, ($event.target as HTMLInputElement).value)"
      />
      <textarea
        v-else-if="field.type === 'text'"
        :id="`vault-dyn-${field.key}`"
        class="textarea"
        rows="6"
        :value="String(vals[field.key] ?? '')"
        :placeholder="field.placeholder || ''"
        @input="update(field.key, ($event.target as HTMLTextAreaElement).value)"
      ></textarea>
      <textarea
        v-else
        :id="`vault-dyn-${field.key}`"
        class="textarea"
        rows="3"
        :value="objectFieldText(vals[field.key])"
        :placeholder="field.placeholder || '合法 JSON'"
        @input="onObjectFieldInput(field.key, ($event.target as HTMLTextAreaElement).value)"
      ></textarea>
      <span v-if="field.hint && field.type !== 'boolean'" class="mf__hint">{{ field.hint }}</span>
    </div>
  </div>
</template>

<style scoped src="./meta-fields-form.css"></style>

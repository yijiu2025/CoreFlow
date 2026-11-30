<script setup lang="ts">
/**
 * 通用代码编辑器（CodeMirror 6）
 *
 * 只负责"写代码"这一件事：语法高亮 / 行号 / 折叠 / 光标操作。
 * 正文的安全渲染、变量替换、预览都在调用方，组件不碰 v-html。
 *
 * 🔴 vue-codemirror 的默认 extensions 只有 basicSetup，而传入的 extensions
 *    会整体替换默认值（组件内部 reconfigure）。所以这里必须显式带上 basicSetup，
 *    否则行号、选中行、括号匹配等基础能力全部消失。
 */
import { computed, shallowRef } from 'vue';
import { Codemirror } from 'vue-codemirror';
import { basicSetup } from 'codemirror';
import type { Extension } from '@codemirror/state';
import { html } from '@codemirror/lang-html';
import { markdown } from '@codemirror/lang-markdown';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { EditorView } from '@codemirror/view';
import { checkHtmlStructure } from '@/utils/notice-html-check';

type EditorFormat = 'text' | 'markdown' | 'html';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    format?: EditorFormat;
    placeholder?: string;
    height?: string;
  }>(),
  {
    format: 'text',
    placeholder: '',
    height: '240px'
  }
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();

const view = shallowRef<EditorView | null>(null);

/** 主题全部走项目 token，自动跟随明暗主题，不硬编码颜色 */
const noticeTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--mauth-surface)',
    color: 'var(--mauth-text)',
    fontSize: '13px'
  },
  '.cm-scroller': {
    fontFamily: 'var(--mauth-font-mono, ui-monospace, monospace)',
    lineHeight: '1.6'
  },
  '.cm-content': {
    caretColor: 'var(--mauth-primary)',
    padding: '8px 0'
  },
  '.cm-gutters': {
    backgroundColor: 'var(--mauth-surface-2, rgba(15, 23, 42, 0.04))',
    color: 'var(--mauth-text-soft)',
    border: 'none'
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in srgb, var(--mauth-primary) 6%, transparent)'
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'color-mix(in srgb, var(--mauth-primary) 8%, transparent)'
  },
  '.cm-cursor': {
    borderLeftColor: 'var(--mauth-primary)'
  },
  '.cm-lintRange-error': {
    backgroundImage: 'none',
    borderBottom: '2px wavy var(--mauth-danger)'
  },
  '.cm-lintRange-warning': {
    backgroundImage: 'none',
    borderBottom: '2px wavy var(--mauth-warning)'
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--mauth-surface)',
    border: '1px solid var(--mauth-border)',
    color: 'var(--mauth-text)'
  }
});

const htmlLint = linter((editor: EditorView): Diagnostic[] => {
  if (props.format !== 'html') return [];
  return checkHtmlStructure(editor.state.doc.toString()).map(issue => ({
    from: issue.from,
    to: issue.to,
    severity: issue.severity,
    message: issue.message
  }));
});

const extensions = computed<Extension[]>(() => {
  const list: Extension[] = [basicSetup, EditorView.lineWrapping, noticeTheme];
  if (props.format === 'html') {
    list.push(html(), lintGutter(), htmlLint);
  } else if (props.format === 'markdown') {
    list.push(markdown());
  }
  return list;
});

function onReady(payload: { view: EditorView }): void {
  view.value = payload.view;
}

function getSelection(): { start: number; end: number; text: string } | null {
  const editor = view.value;
  if (!editor) return null;
  const range = editor.state.selection.main;
  return {
    start: range.from,
    end: range.to,
    text: editor.state.sliceDoc(range.from, range.to)
  };
}

/** 在指定区间替换文本，并把选区落到 selectStart~selectEnd（便于工具栏"替换占位文字"） */
function replaceRange(
  from: number,
  to: number,
  text: string,
  selectStart?: number,
  selectEnd?: number
): void {
  const editor = view.value;
  if (!editor) return;
  const max = editor.state.doc.length;
  const safeFrom = Math.max(0, Math.min(from, max));
  const safeTo = Math.max(safeFrom, Math.min(to, max));
  const end = safeFrom + text.length;
  const anchor = selectStart == null ? end : Math.max(safeFrom, Math.min(selectStart, end));
  const head = selectEnd == null ? anchor : Math.max(anchor, Math.min(selectEnd, end));
  editor.dispatch({
    changes: { from: safeFrom, to: safeTo, insert: text },
    selection: { anchor, head },
    scrollIntoView: true
  });
  editor.focus();
}

/** 在光标处插入；selectLength 控制插入后选中多少字符（默认全选新插入内容） */
function insertAtCursor(text: string, selectLength = text.length): void {
  const selection = getSelection();
  if (!selection) return;
  replaceRange(
    selection.start,
    selection.end,
    text,
    selection.start,
    selection.start + Math.max(0, selectLength)
  );
}

function focus(): void {
  view.value?.focus();
}

/** 把光标移到指定字符位置并滚动到可视区域（错误提示点击跳转用） */
function revealPosition(pos: number): void {
  const editor = view.value;
  if (!editor) return;
  const safePos = Math.max(0, Math.min(pos, editor.state.doc.length));
  editor.dispatch({
    selection: { anchor: safePos },
    effects: EditorView.scrollIntoView(safePos, { y: 'center' })
  });
  editor.focus();
}

defineExpose({ getSelection, replaceRange, insertAtCursor, focus, revealPosition });
</script>

<template>
  <div class="code-editor" :style="{ height: props.height }">
    <Codemirror
      :model-value="props.modelValue"
      :extensions="extensions"
      :placeholder="props.placeholder"
      :style="{ height: '100%' }"
      @update:model-value="emit('update:modelValue', $event)"
      @ready="onReady"
    />
  </div>
</template>

<style scoped>
.code-editor {
  overflow: hidden;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
}

.code-editor :deep(.cm-editor) {
  height: 100%;
}

.code-editor :deep(.cm-focused) {
  outline: none;
}
</style>

/**
 * 条目详情页 · Markdown 文档板块
 *
 * 从 ItemDetail.vue 拆出：文档板块的启用判定、编辑态与保存（回读再合 meta）。
 * 依赖的响应式状态与 API 由 options 注入。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, ref, type Ref } from 'vue';
import type { VaultItem, VaultTemplate } from '@/api/types';
import { renderMarkdown } from '@/utils/markdown';
import { fetchItemEnvelope, updateItem } from '@/api/vault';

export interface ItemDocOptions {
  item: Ref<VaultItem | null>;
  itemTemplate: Ref<VaultTemplate | null>;
  hasDetailSection: (key: string) => boolean;
  publicId: Ref<string>;
  reload: () => Promise<void>;
}

export function useItemDoc(opts: ItemDocOptions) {
  const { item, itemTemplate, hasDetailSection, publicId } = opts;

  const docEnabled = computed(() => itemTemplate.value != null && hasDetailSection('doc'));
  /** 文档原文（从 meta.docMd 读；非空字符串才算有内容） */
  const docMd = computed<string>(() => {
    if (!docEnabled.value) return '';
    const raw = (item.value?.meta as Record<string, unknown> | null)?.docMd;
    return typeof raw === 'string' ? raw : '';
  });
  /** 阅读态：把 md 渲染成安全 HTML（markdown.ts 先转义再解析 + 链接白名单） */
  const docHtml = computed(() => (docMd.value.trim() ? renderMarkdown(docMd.value) : ''));
  /** 编辑态 */
  const docEditing = ref(false);
  /** 编辑草稿 */
  const docDraft = ref('');
  /** 编辑态右栏实时渲染 */
  const docDraftHtml = computed(() => (docDraft.value.trim() ? renderMarkdown(docDraft.value) : ''));
  /** 保存中 */
  const docSaving = ref(false);
  /** 编辑/保存错误（只在文档板块内显示，不污染页面顶部 error） */
  const docError = ref('');

  function startDocEdit(): void {
    docDraft.value = docMd.value;
    docError.value = '';
    docEditing.value = true;
  }

  function cancelDocEdit(): void {
    if (docSaving.value) return;
    docEditing.value = false;
    docError.value = '';
  }

  async function saveDoc(): Promise<void> {
    if (docSaving.value) return;
    docSaving.value = true;
    docError.value = '';
    try {
      // 回读最新详情：meta 可能被编辑弹窗/上传 onPick 改过，拿旧 item.value.meta 会互相覆盖。
      const fresh = await fetchItemEnvelope(publicId.value);
      const raw = fresh.item?.meta;
      const meta: Record<string, unknown> =
        raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {};
      const text = docDraft.value;
      if (text.trim()) meta.docMd = text;
      else delete meta.docMd;
      await updateItem(publicId.value, { meta });
      docEditing.value = false;
      await opts.reload();
    } catch (err) {
      docError.value = err instanceof Error ? err.message : '文档保存失败';
    } finally {
      docSaving.value = false;
    }
  }

  return {
    docEnabled,
    docMd,
    docHtml,
    docEditing,
    docDraft,
    docDraftHtml,
    docSaving,
    docError,
    startDocEdit,
    cancelDocEdit,
    saveDoc
  };
}

/**
 * 条目详情页 · 编辑弹窗槽位
 *
 * 从 ItemDetail.vue 拆出：模板槽位派生、Markdown 槽位展示、编辑态文件处理。
 * 依赖的响应式状态由 options 注入。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, ref, type Ref } from 'vue';
import type { VaultItem, VaultTemplate } from '@/api/types';
import type { ItemEditSlot } from '@/theme/views/item';
import { roleBlock } from '@/constants/vault';
import { renderMarkdown } from '@/utils/markdown';
import { formatBytes } from '@/utils/format';
import { getFileVersion } from '@/utils/cover';
import { fileUrl } from '@/api/vault';
import { blockOther, findBlockKey } from '@/utils/item-blocks';
import type { VaultBlockData } from '@/api/types';

export interface ItemEditSlotsOptions {
  item: Ref<VaultItem | null>;
  itemTemplate: Ref<VaultTemplate | null>;
  publicId: Ref<string>;
  uploadFileTo: (role: string, file: File) => Promise<void>;
  removeFile: (key: string) => Promise<void>;
}

export function useItemEditSlots(opts: ItemEditSlotsOptions) {
  const { item, itemTemplate, publicId } = opts;

  /** 读某个文本槽位的已保存原文（新契约：`item.blocks[].other[slot.key]`） */
  function slotText(slot: { key: string; block?: string }): string {
    const blocks = item.value?.blocks ?? [];
    if (slot.block) {
      const raw = blockOther(blocks, slot.block)[slot.key];
      if (typeof raw === 'string') return raw;
    }
    const hit = findBlockKey(blocks as VaultBlockData[], slot.key);
    return typeof hit?.value === 'string' ? hit.value : '';
  }

  const mdSlotSections = computed(() => {
    const slots = itemTemplate.value?.slots ?? [];
    return slots
      .filter(slot => slot.type === 'markdown')
      .map(slot => {
        const text = slotText(slot);
        return {
          key: slot.key,
          label: slot.label || slot.key,
          text,
          html: text.trim() ? renderMarkdown(text) : ''
        };
      })
      .filter(section => section.html);
  });

  /* ── 编辑弹窗：按模板槽位编辑 ─────────────────────────────────────────────
   *
   * [!] 编辑弹窗的文件槽位不是「选 role 上传」的通用表单，而是跟着模板 slots 走：
   *    slots 由积木 Manifest（editor.fields / accept / display）自动派生，
   *    模板作者不再手配；role 由槽位给定，用户不需要（也不应该）再手填。
   * [!] Markdown 槽位原文走对应积木的 `item.blocks[].other[slot.key]`；
   *    保存时按 `blocks` 局部更新写回该积木位。
   */

  /** 展示控件中文名（与新建页同一套映射，模板里的 ui 是英文 id） */
  const EDIT_SLOT_UI_LABELS: Record<string, string> = {
    image: '图片',
    code: '源码',
    video: '视频',
    audio: '音频',
    model3d: '3D 模型',
    document: '文档',
    any: '任意文件',
    markdown: 'Markdown 文本',
    spec: '规格图'
  };

  /**
   * 当前条目的模板槽位（按模板顺序）
   *
   * 每个文件槽位把自己 role 下已挂的文件带出来：同一个 role 可挂多张（按 index），
   * 所以这里是数组而不是单个文件。删除用 `role#index`，与图集/文件区同一把键。
   */
  const editSlots = computed<ItemEditSlot[]>(() => {
    const tpl = itemTemplate.value;
    if (!tpl) return [];
    const files = item.value?.files ?? [];
    return (tpl.slots ?? []).map(slot => {
      const type: 'file' | 'markdown' = slot.type === 'markdown' ? 'markdown' : 'file';
      const ui = slot.ui || (type === 'markdown' ? 'markdown' : 'image');
      const blockLabel =
        type === 'markdown' ? 'Markdown 原文' : slot.role === 'meta' ? '专属字段' : roleBlock(slot.role).name;
      const matched = type === 'file' && slot.role !== 'meta' ? files.filter(file => file.role === slot.role) : [];
      return {
        key: slot.key,
        label: slot.label || slot.key,
        type,
        role: slot.role,
        block: slot.block || '',
        ui,
        accept: slot.accept || '',
        hint: slot.hint || '',
        required: Boolean(slot.required),
        blockLabel,
        uiLabel: EDIT_SLOT_UI_LABELS[ui] || ui || '图片',
        files: matched.map(file => {
          const index = file.index ?? 0;
          return {
            key: `${file.role}#${index}`,
            role: file.role,
            name: file.name,
            sizeText: formatBytes(file.size),
            url: fileUrl(publicId.value, file.role, index, getFileVersion(publicId.value, file.role))
          };
        })
      };
    });
  });

  /** Markdown 槽位编辑草稿（slot.key → 原文），保存时写回对应积木的 `other` */
  const editSlotContents = ref<Record<string, string>>({});

  function patchEditSlotContent(key: string, text: string): void {
    editSlotContents.value = { ...editSlotContents.value, [key]: text };
  }

  /** 进编辑态时，从已保存的积木数据填草稿；只认模板声明的 Markdown 槽位 */
  function resetEditSlotContents(): void {
    const next: Record<string, string> = {};
    for (const slot of editSlots.value) {
      if (slot.type !== 'markdown') continue;
      next[slot.key] = slotText(slot);
    }
    editSlotContents.value = next;
  }

  /** 往模板文件槽位传文件：role 由槽位给定，不经过用户选择 */
  async function uploadEditSlotFile(slot: ItemEditSlot, file: File): Promise<void> {
    await opts.uploadFileTo(slot.role, file);
  }

  /** 删掉槽位下某个已挂文件（键已是 `role#index`，复用文件区同一套删除） */
  async function removeEditSlotFile(key: string): Promise<void> {
    await opts.removeFile(key);
  }

  return {
    mdSlotSections,
    EDIT_SLOT_UI_LABELS,
    editSlots,
    editSlotContents,
    patchEditSlotContent,
    resetEditSlotContents,
    uploadEditSlotFile,
    removeEditSlotFile
  };
}

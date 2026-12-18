/**
 * 模板 / 积木视图适配层（DB 记录 ↔ 版式视图模型）
 *
 * 后端 2026-12-13 新契约只下发配置：模板 = code/category/… + blocks（绑定积木位），
 * 积木 = fieldSchema/fileSlots/specPrompt/sampleValues。旧版式依赖的
 * slots / metaFields / editorUi / accept / renderer 等字段从这里派生：
 *
 *   · UI 元数据 → `blocks/index.ts`（积木子目录自动发现，不落 DB）
 *   · 文件槽位 → 由积木 fileSlots 展开成版式槽位，role 由积木语义兜底
 *   · 数据字段 → 由积木 fieldSchema 展开成动态表单字段
 *
 * 反向 `fromTemplateView()` 把版式草稿压回新契约的 blocks 绑定，API 层直接提交。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { getBlockUi } from '@/blocks';
import type {
  UpsertBlockPayload,
  UpsertTemplatePayload,
  VaultBlock,
  VaultBlockRecord,
  VaultFieldSchema,
  VaultTemplate,
  VaultTemplateBlock,
  VaultTemplateMetaField,
  VaultTemplateRecord,
  VaultTemplateSlot
} from '@/api/types';

/** 积木 code → 上传 role（fileSlots 只声明 slot/accept，role 由积木语义兜底） */
const BLOCK_ROLE: Record<string, string> = {
  'layout-overview': 'cover',
  'image-preview': 'preview',
  'card-flow': 'preview',
  video: 'video',
  audio: 'audio',
  model3d: 'model',
  document: 'doc',
  'code-snippet': 'source',
  markdown: 'doc',
  'any-file': 'attachment',
  'layout-files': 'attachment'
};

/** fieldSchema.type → 版式动态字段 type（版式只认 7 种，json/markdown 收敛到 object/string） */
function fieldType(type: string): VaultTemplateMetaField['type'] {
  if (type === 'json' || type === 'file') return 'object';
  if (type === 'markdown' || type === 'text') return 'string';
  const allowed: VaultTemplateMetaField['type'][] = ['string', 'number', 'boolean', 'color', 'enum', 'array', 'object'];
  return allowed.includes(type as VaultTemplateMetaField['type']) ? (type as VaultTemplateMetaField['type']) : 'string';
}

/** 模板积木位 → 版式槽位（文件槽展开；同一 slot 出现多次时加积木前缀避免撞 key） */
export function deriveSlots(blocks: VaultTemplateBlock[] = []): VaultTemplateSlot[] {
  const seen = new Set<string>();
  const usedKeys = new Set<string>();
  const slots: VaultTemplateSlot[] = [];
  for (const tb of blocks) {
    if (tb.enabled === false) continue;
    const code = tb.blockCode;
    const ui = getBlockUi(code);
    for (const fs of tb.fileSlots ?? []) {
      const base = String(fs.slot || 'files');
      const role = BLOCK_ROLE[code] || (base === 'files' ? 'attachment' : base);
      const key = seen.has(base) ? `${code}:${base}` : base;
      seen.add(base);
      usedKeys.add(key);
      slots.push({
        key,
        label: fs.slot || '文件',
        role,
        type: 'file',
        ui: ui.ui === 'files' ? 'any' : ui.ui,
        block: code,
        editor: { ...(ui.editor || {}), multiple: Boolean(fs.multiple) },
        accept: fs.accept || ui.accept || '',
        required: Boolean(fs.required),
        hint: tb.name || code
      });
    }
    // 无文件槽但有文本字段的积木（markdown / code-snippet）：给版式一个文本槽
    const textField = (tb.fieldSchema ?? []).find(f => f.type === 'markdown' || f.type === 'text');
    if (textField && !usedKeys.has(textField.key)) {
      usedKeys.add(textField.key);
      slots.push({
        key: textField.key,
        label: textField.label || textField.key,
        role: 'doc',
        type: 'markdown',
        ui: textField.type === 'text' && code === 'code-snippet' ? 'code' : 'markdown',
        block: code,
        editor: { ...(ui.editor || {}) },
        accept: '',
        required: Boolean(textField.required),
        hint: textField.hint || ''
      });
    }
  }
  return slots;
}

/** 模板积木位 → 动态表单字段（按 fieldSchema 声明，去重保留首次） */
export function deriveMetaFields(blocks: VaultTemplateBlock[] = []): VaultTemplateMetaField[] {
  const seen = new Set<string>();
  const out: VaultTemplateMetaField[] = [];
  for (const tb of blocks) {
    if (tb.enabled === false) continue;
    for (const f of tb.fieldSchema ?? []) {
      if (!f?.key || seen.has(f.key)) continue;
      // 文本型字段已由版式文本槽承载，不重复出现在动态表单
      if (f.type === 'markdown' || f.type === 'text') continue;
      seen.add(f.key);
      out.push({
        key: f.key,
        label: f.label || f.key,
        type: fieldType(f.type),
        required: Boolean(f.required),
        hint: f.hint,
        values: f.values,
        default: (tb.config as Record<string, unknown> | undefined)?.[f.key]
      });
    }
  }
  return out;
}

/** 模板记录 → 版式视图（派生字段全部标注为只读语义，不回写 DB） */
export function toTemplateView(record: VaultTemplateRecord): VaultTemplate {
  const blocks = Array.isArray(record.blocks) ? record.blocks : [];
  const meta: Record<string, unknown> = {};
  for (const tb of blocks) {
    const values = tb.sampleValues ?? (tb.config as Record<string, unknown> | undefined)?.sampleValues;
    if (values && typeof values === 'object' && !Array.isArray(values)) Object.assign(meta, values);
  }
  const tags = Array.isArray(record.tags) ? [...record.tags] : [];
  const visibility = record.visibility || 'private';
  return {
    ...record,
    blocks,
    slots: deriveSlots(blocks),
    metaFields: deriveMetaFields(blocks),
    defaults: { tags, visibility, meta },
    detailSections: blocks
      .filter(b => b.enabled !== false)
      .map(b => b.blockCode)
      .filter(code => !['layout-overview', 'layout-files'].includes(code)),
    editorUi: getBlockUi('layout-overview').codeHtml ? { codeHtml: getBlockUi('layout-overview').codeHtml } : null,
    displayUi: null
  };
}

/** 版式视图 → 后端模板写入体（只提交后端认识的字段） */
export function fromTemplateView(view: Partial<VaultTemplate> & { code: string }): UpsertTemplatePayload {
  const blocks = (view.blocks ?? []).map((raw, idx) => {
    const item = raw as unknown as Record<string, unknown>;
    const blockCode = String(item.blockCode || item.code || '').trim();
    const order = Number(item.sortOrder ?? item.order ?? idx + 1) || idx + 1;
    const config =
      item.config && typeof item.config === 'object' && !Array.isArray(item.config)
        ? (item.config as Record<string, unknown>)
        : {};
    return { blockCode, sortOrder: order, enabled: item.enabled !== false, config };
  });
  return {
    code: view.code,
    category: String(view.category || '').trim() || String(view.name || view.code || '未分类'),
    name: String(view.name || view.code || '').trim(),
    description: String(view.description || ''),
    tags: Array.isArray(view.tags) ? view.tags : [],
    version: String(view.version || '1.0'),
    visibility: view.visibility || 'private',
    aiPrompt: String(view.aiPrompt || ''),
    enabled: view.enabled !== false,
    sortOrder: Number(view.sortOrder) || 100,
    blocks
  };
}

/** 积木记录 → 带 UI 的视图（UI 由前端注册表提供） */
export function toBlockView(record: VaultBlockRecord): VaultBlock {
  const ui = getBlockUi(record.code);
  const fileSlots = Array.isArray(record.fileSlots) ? record.fileSlots : [];
  return {
    ...record,
    fileSlots,
    fieldSchema: Array.isArray(record.fieldSchema) ? record.fieldSchema : [],
    prompt: record.specPrompt || '',
    accept:
      fileSlots
        .map(s => s.accept)
        .filter(Boolean)
        .join(',') || ui.accept,
    ui: ui.ui,
    renderer: ui.renderer,
    editor: ui.editor,
    display: ui.display,
    codeHtml: ui.codeHtml,
    displayHtml: ui.displayHtml,
    installed: record.installed ?? record.deletedAt == null
  };
}

/** 积木视图 → 后端写入体（UI 字段一律不提交） */
export function fromBlockView(view: Partial<VaultBlock> & { code: string }): UpsertBlockPayload {
  const payload: UpsertBlockPayload = {
    code: view.code,
    name: view.name,
    description: view.description,
    groupId: view.groupId,
    fieldSchema: (view.fieldSchema ?? []) as VaultFieldSchema[],
    fileSlots: view.fileSlots ?? [],
    specPrompt: view.specPrompt ?? view.prompt ?? '',
    enabled: view.enabled,
    sortOrder: view.sortOrder
  };
  if (view.sampleValues !== undefined) payload.sampleValues = view.sampleValues;
  if (view.version !== undefined) payload.version = view.version;
  if (view.protocol !== undefined) payload.protocol = view.protocol;
  return payload;
}

/** 模板绑定的积木是否可用（库里禁用 / 删除后整块隐藏） */
export function blockAlive(code: string, blocks: VaultBlock[] | null): boolean {
  if (!blocks) return true;
  return blocks.some(b => b.code === code && b.enabled !== false);
}

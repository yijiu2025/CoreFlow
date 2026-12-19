/**
 * 模板 / 积木视图适配层（DB 记录 ↔ 版式视图模型）
 *
 * 后端 2026-12-13 新契约只下发配置：模板 = code/category/… + blocks（绑定积木位），
 * 积木 = fieldSchema/fileSlots/specPrompt/sampleValues。视图层需要的
 * slots / metaFields / defaults / accept / renderer 等字段从这里派生：
 *
 *   · UI 元数据 → `blocks/index.ts`（积木子目录自动发现，不落 DB）
 *   · 文件槽位 → 只由积木 fileSlots 展开成版式槽位，role 取 fileSlot 声明或槽名兜底
 *   · 数据字段 → 由积木 fieldSchema 展开成动态表单字段（markdown/text 也是普通文本字段）
 *
 * 反向 `fromTemplateView()` 把版式草稿压回新契约的 blocks 绑定，API 层直接提交。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { getBlockUi } from '@/blocks';
import type {
  TemplateVisibility,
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

/** fieldSchema.type → 版式动态字段 type（json/file 收敛到 object；text 保留多行语义） */
function fieldType(type: string): VaultTemplateMetaField['type'] {
  if (type === 'json' || type === 'file') return 'object';
  if (type === 'markdown') return 'string';
  if (type === 'text') return 'text';
  const allowed: VaultTemplateMetaField['type'][] = [
    'string',
    'text',
    'number',
    'boolean',
    'color',
    'enum',
    'array',
    'object'
  ];
  return allowed.includes(type as VaultTemplateMetaField['type']) ? (type as VaultTemplateMetaField['type']) : 'string';
}

/** 模板积木位 → 版式槽位（只展开 fileSlots；同一 slot 出现多次时加积木前缀避免撞 key） */
export function deriveSlots(blocks: VaultTemplateBlock[] = []): VaultTemplateSlot[] {
  const seen = new Set<string>();
  const slots: VaultTemplateSlot[] = [];
  for (const tb of blocks) {
    if (tb.enabled === false) continue;
    const code = tb.blockCode;
    const ui = getBlockUi(code);
    for (const fs of tb.fileSlots ?? []) {
      const base = String(fs.slot || 'files');
      const role = fs.role || fs.slot || 'attachment';
      const key = seen.has(base) ? `${code}:${base}` : base;
      seen.add(base);
      slots.push({
        key,
        label: fs.label || fs.slot || '文件',
        role,
        type: 'file',
        ui: ui.ui === 'files' ? 'any' : ui.ui,
        block: code,
        editor: { ...(ui.editor || {}), multiple: Boolean(fs.multiple) },
        accept: fs.accept || ui.accept || '',
        required: Boolean(fs.required),
        hint: tb.name || code,
        allowCustomRoles: Boolean(fs.allowCustomRoles)
      });
    }
  }
  return slots;
}

/** 模板积木位 → 动态表单字段（按 fieldSchema 声明，去重保留首次；文本字段同样走动态表单） */
export function deriveMetaFields(blocks: VaultTemplateBlock[] = []): VaultTemplateMetaField[] {
  const seen = new Set<string>();
  const out: VaultTemplateMetaField[] = [];
  for (const tb of blocks) {
    if (tb.enabled === false) continue;
    for (const f of tb.fieldSchema ?? []) {
      if (!f?.key || seen.has(f.key)) continue;
      seen.add(f.key);
      out.push({
        key: f.key,
        label: f.label || f.key,
        type: fieldType(f.type),
        required: Boolean(f.required),
        hint: f.hint,
        values: f.values,
        // array 字段的结构化信息：itemType=object 时表单渲染为对象列表编辑器
        itemType: f.itemType,
        maxItems: f.maxItems,
        fields: f.fields,
        placeholder: f.placeholder,
        default: (tb.config as Record<string, unknown> | undefined)?.[f.key]
      });
    }
  }
  return out;
}

/** 归一模板可见性：空值默认 public；旧值/未知值保守收敛到 admin_only */
function normalizeTemplateVisibility(value: unknown): TemplateVisibility {
  const raw = String(value ?? '').trim();
  if (!raw) return 'public';
  if (raw === 'public' || raw === 'vip_only' || raw === 'admin_only') return raw;
  return 'admin_only';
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
  const visibility = normalizeTemplateVisibility(record.visibility);
  return {
    ...record,
    blocks,
    slots: deriveSlots(blocks),
    metaFields: deriveMetaFields(blocks),
    defaults: { tags, visibility, meta }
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
    visibility: normalizeTemplateVisibility(view.visibility),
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
    installed: record.installed ?? true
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

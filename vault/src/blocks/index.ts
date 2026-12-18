/**
 * 积木组件目录 · 自动发现入口
 *
 * 取代已删除的 `registry.ts`：每个积木是 `src/blocks/<code>/` 一个自包含子目录，
 * 目录内 `manifest.json` 声明该积木的 UI 元数据 + 数据契约 + Vue 组件路径。
 * 本入口在构建期用 import.meta.glob 扫描所有子目录，合并成一张 Map，
 * 对外保持 `getBlockUi(code)` 契约。
 *
 * 设计要点：
 *   · UI 元数据只来自子目录 manifest —— 想让某积木有 UI，就必须提供它的组件包；
 *   · 未登记 code 统一走 FALLBACK（不做任何内置兼容兜底）；
 *   · dataContract（fieldSchema/fileSlots/specPrompt/sampleValues）供安装接口写入 DB；
 *   · component 是 Vue 展示组件的相对路径，供详情页按 code 动态嵌入渲染。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */
import type { VaultBlockRenderer, VaultSlotUi } from '@/api/types';

export interface BlockUiMeta {
  ui: VaultSlotUi;
  renderer: VaultBlockRenderer;
  accept: string;
  editor: Record<string, unknown>;
  display: Record<string, unknown>;
}

/** 积木数据契约（安装时写入 vault_blocks 的部分） */
export interface BlockDataContract {
  fieldSchema: Record<string, unknown>[];
  fileSlots: Record<string, unknown>[];
  specPrompt: string;
  sampleValues: Record<string, unknown>;
}

/** 一个积木子目录的完整清单 */
export interface BlockManifest extends Partial<BlockUiMeta> {
  code: string;
  name?: string;
  description?: string;
  groupId?: string;
  /** 数据契约版本（种子同步参与 hash） */
  version?: number;
  /** 沙箱通信协议版本 */
  protocol?: number;
  /** 积木库排序权重（越小越靠前） */
  sortOrder?: number;
  enabled?: boolean;
  /** Vue 展示组件相对本目录的路径（如 './index.vue'） */
  component?: string;
  dataContract?: BlockDataContract;
}

const FALLBACK: BlockUiMeta = {
  ui: 'any',
  renderer: 'files',
  accept: '',
  editor: { multiple: true, fields: [{ key: 'files', type: 'file', multiple: true, label: '文件' }] },
  display: { renderer: 'files', layout: 'list' }
};

/** 构建期扫描所有积木子目录的 manifest.json */
const manifestModules = import.meta.glob('./*/manifest.json', { eager: true }) as Record<
  string,
  { default?: BlockManifest } & BlockManifest
>;

/** 构建期扫描所有积木子目录的 Vue 展示组件 */
const componentLoaders = import.meta.glob('./*/index.vue') as Record<string, () => Promise<unknown>>;

/** 构建期扫描所有积木子目录的 Vue 编辑组件（新建页按积木渲染自己的上传/编辑区） */
const editComponentLoaders = import.meta.glob('./*/edit.vue') as Record<string, () => Promise<unknown>>;

const uiRegistry = new Map<string, BlockUiMeta>();
const manifestByCode = new Map<string, BlockManifest>();

for (const [, mod] of Object.entries(manifestModules)) {
  const manifest = (mod.default ?? mod) as BlockManifest;
  const code = String(manifest.code || '')
    .trim()
    .toLowerCase();
  if (!code) continue;
  manifestByCode.set(code, manifest);
  uiRegistry.set(code, {
    ui: manifest.ui ?? FALLBACK.ui,
    renderer: manifest.renderer ?? FALLBACK.renderer,
    accept: manifest.accept ?? FALLBACK.accept,
    editor: manifest.editor ?? FALLBACK.editor,
    display: manifest.display ?? FALLBACK.display
  });
}

const normalizeCode = (code: string): string =>
  String(code || '')
    .trim()
    .toLowerCase();

/** 取积木 UI 元数据；未安装 manifest 的 code 返回兜底值 */
export function getBlockUi(code: string): BlockUiMeta {
  const key = normalizeCode(code);
  return uiRegistry.get(key) ?? FALLBACK;
}

/**
 * 按 code 取 Vue 展示组件的异步加载器。
 * 详情页据此把积木组件动态嵌入渲染；无组件的子目录（纯 layout 积木）返回 null。
 */
export function getBlockComponent(code: string): (() => Promise<unknown>) | null {
  const key = normalizeCode(code);
  for (const [path, loader] of Object.entries(componentLoaders)) {
    if (path.toLowerCase().includes(`/${key}/index.vue`)) return loader;
  }
  return null;
}

/**
 * 按 code 取 Vue 编辑组件的异步加载器（`blocks/<code>/edit.vue`，可选）。
 * 新建页据此把积木自己的填写 / 上传界面嵌入「积木内容」区；没提供编辑组件的积木返回 null。
 */
export function getBlockEditComponent(code: string): (() => Promise<unknown>) | null {
  const key = normalizeCode(code);
  if (!key) return null;
  for (const [path, loader] of Object.entries(editComponentLoaders)) {
    if (path.toLowerCase().includes(`/${key}/edit.vue`)) return loader;
  }
  return null;
}

/**
 * 积木库级存活判定：停用或删除的积木 → 模板编排 / 新建编辑 / 详情渲染全端不可见。
 *
 * 「积木库是唯一开关源」——库里 enabled=false（停用）或整块删除（编码查不到）的积木，
 * 模板里不应再出现、内容里也不应再渲染；三端各查各的积木清单，但判定口径只此一份。
 *
 * @param code 积木编码
 * @param byCode 积木库索引；null/undefined = 库尚未加载 → 降级放行，
 *   不让一次接口失败把整页板块全部藏没
 * @returns true = 可见可编排；false = 已停用 / 已删除
 */
export function blockAlive(
  code: string,
  byCode: ReadonlyMap<string, { enabled?: boolean }> | null | undefined
): boolean {
  if (!byCode) return true;
  const hit = byCode.get(code);
  return hit != null && hit.enabled !== false;
}

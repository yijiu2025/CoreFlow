/**
 * 前端积木注册表（UI 的唯一真相源）
 *
 * 2026-12-13 DB 化后：后端 `vault_blocks` 只存**数据配置**（field_schema / file_slots /
 * spec_prompt / sample_values），UI / renderer / display / codeHtml 全部属于前端代码。
 * 新增一块积木 = 在后端种子写配置 + 在这里登记 UI；两边都缺一个都不能正常工作。
 *
 * 🔴 注册表不是 manifest：不参与签名、不参与打包、前端启动时直接 import。
 *    自定义积木没登记时走 `fallbackUi`，保证不白屏（由积木的数据槽位推导控件）。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import type { VaultBlockRenderer, VaultSlotUi } from '@/api/types';

export interface BlockUiMeta {
  ui: VaultSlotUi;
  renderer: VaultBlockRenderer;
  accept: string;
  editor: Record<string, unknown>;
  display: Record<string, unknown>;
  codeHtml: string;
  displayHtml?: string;
}

const FALLBACK: BlockUiMeta = {
  ui: 'any',
  renderer: 'files',
  accept: '',
  editor: { multiple: true, fields: [{ key: 'files', type: 'file', multiple: true, label: '文件' }] },
  display: { renderer: 'files', layout: 'list' },
  codeHtml: ''
};

/**
 * 内置积木 UI 元数据（与已删除的 blocks/*.block.json 中的展示部分一一对应）
 *
 * 自定义积木可通过 `registerBlockUi()` 在启动时扩展；同名 code 后注册覆盖先注册。
 */
const registry = new Map<string, BlockUiMeta>([
  [
    'any-file',
    {
      ui: 'any',
      renderer: 'files',
      accept: '',
      editor: { multiple: true, fields: [{ key: 'files', type: 'file', multiple: true, label: '文件' }] },
      display: { renderer: 'files', layout: 'list' },
      codeHtml: ''
    }
  ],
  [
    'audio',
    {
      ui: 'audio',
      renderer: 'audio',
      accept: 'audio/*',
      editor: { multiple: false, fields: [{ key: 'files', type: 'file', multiple: false, label: '音频' }] },
      display: { renderer: 'audio', controls: true },
      codeHtml: ''
    }
  ],
  [
    'card-flow',
    {
      ui: 'image',
      renderer: 'custom',
      accept: 'image/*',
      editor: {
        multiple: true,
        layout: 'horizontal',
        fields: [{ key: 'files', type: 'file', multiple: true, label: '图片' }]
      },
      display: { renderer: 'custom', layout: 'horizontal' },
      codeHtml:
        '<style>.flow{display:flex;gap:12px;overflow-x:auto;padding:8px}.flow img{height:220px;flex:none;border-radius:10px}</style><div class="flow"></div><script>const d=window.__VAULT_DATA__||{};document.querySelector(".flow").innerHTML=(d.files||[]).map(f=>`<img src="${f.url}" alt="${f.name}">`).join("");</script>'
    }
  ],
  [
    'code-snippet',
    {
      ui: 'code',
      renderer: 'iframe',
      accept: '.html,.htm,.js,.ts,.css,.json,.md',
      editor: {
        multiple: false,
        language: 'html',
        fields: [{ key: 'text', type: 'code', language: 'html', label: '源码' }]
      },
      display: { renderer: 'iframe', sandbox: true, ratio: '16 / 9' },
      codeHtml: ''
    }
  ],
  [
    'document',
    {
      ui: 'document',
      renderer: 'document',
      accept: '.pdf,.md,.doc,.docx,.txt',
      editor: { multiple: true, fields: [{ key: 'files', type: 'file', multiple: true, label: '文档' }] },
      display: { renderer: 'document', layout: 'list' },
      codeHtml: ''
    }
  ],
  [
    'image-preview',
    {
      ui: 'image',
      renderer: 'gallery',
      accept: 'image/*',
      editor: {
        multiple: true,
        layout: 'horizontal',
        fields: [{ key: 'files', type: 'file', multiple: true, label: '图片' }]
      },
      display: { renderer: 'gallery', layout: 'horizontal', ratio: '16 / 9' },
      codeHtml: ''
    }
  ],
  [
    'layout-files',
    {
      ui: 'files',
      renderer: 'files',
      accept: '',
      editor: { multiple: true, source: 'files', fields: [] },
      display: { renderer: 'files', source: 'files' },
      codeHtml: ''
    }
  ],
  [
    'layout-meta',
    {
      ui: 'meta',
      renderer: 'meta',
      accept: '',
      editor: { multiple: false, source: 'meta', fields: [] },
      display: { renderer: 'meta', source: 'meta' },
      codeHtml: ''
    }
  ],
  [
    'layout-overview',
    {
      ui: 'overview',
      renderer: 'overview',
      accept: '',
      editor: { multiple: true, source: 'item', fields: [] },
      display: { renderer: 'overview', source: 'item' },
      codeHtml: ''
    }
  ],
  [
    'layout-prompt',
    {
      ui: 'prompt',
      renderer: 'prompt',
      accept: '',
      editor: {
        multiple: false,
        source: 'meta',
        minHeight: 120,
        fields: [{ key: 'prompt', type: 'textarea', minHeight: 120, label: '复刻提示词' }]
      },
      display: { renderer: 'prompt', source: 'meta' },
      codeHtml: ''
    }
  ],
  [
    'layout-specbar',
    {
      ui: 'specbar',
      renderer: 'specbar',
      accept: '',
      editor: {
        multiple: false,
        source: 'meta',
        fields: [
          { key: 'specbar', type: 'json', label: '指标 JSON', hint: '{ratio,breakpoint,columns,themes} 留空自动派生' }
        ]
      },
      display: { renderer: 'specbar', source: 'meta' },
      codeHtml: ''
    }
  ],
  [
    'layout-structure',
    {
      ui: 'spec',
      renderer: 'spec',
      accept: '',
      editor: {
        multiple: false,
        source: 'meta',
        fields: [
          { key: 'tech', type: 'array', label: '技术栈' },
          { key: 'canvas', type: 'json', label: '画布' },
          { key: 'grid', type: 'json', label: '栅格轨道' },
          { key: 'ratios', type: 'json', label: '比例表' },
          { key: 'place', type: 'json', label: '放置树' },
          { key: 'rel', type: 'json', label: '相对关系' },
          { key: 'collapse', type: 'json', label: '断点' },
          { key: 'assert', type: 'json', label: '断言框' },
          { key: 'useCase', type: 'string', label: '适用场景' }
        ]
      },
      display: { renderer: 'spec', source: 'meta' },
      codeHtml: ''
    }
  ],
  [
    'markdown',
    {
      ui: 'markdown',
      renderer: 'markdown',
      accept: '',
      editor: {
        multiple: false,
        minHeight: 120,
        fields: [{ key: 'text', type: 'textarea', minHeight: 120, label: 'Markdown' }]
      },
      display: { renderer: 'markdown' },
      codeHtml: ''
    }
  ],
  [
    'model3d',
    {
      ui: 'model3d',
      renderer: 'model3d',
      accept: '.glb,.gltf,.obj',
      editor: { multiple: false, fields: [{ key: 'files', type: 'file', multiple: false, label: '模型' }] },
      display: { renderer: 'model3d', autoRotate: true },
      codeHtml: ''
    }
  ],
  [
    'video',
    {
      ui: 'video',
      renderer: 'video',
      accept: 'video/*',
      editor: { multiple: false, fields: [{ key: 'files', type: 'file', multiple: false, label: '视频' }] },
      display: { renderer: 'video', controls: true },
      codeHtml: ''
    }
  ]
]);

/** 取积木 UI 元数据；未登记的自定义积木返回兜底值 */
export function getBlockUi(code: string): BlockUiMeta {
  return (
    registry.get(
      String(code || '')
        .trim()
        .toLowerCase()
    ) ?? FALLBACK
  );
}

/** 注册 / 覆盖自定义积木的 UI（供业务侧扩展，不在 DB 落库） */
export function registerBlockUi(code: string, meta: Partial<BlockUiMeta>): void {
  const key = String(code || '')
    .trim()
    .toLowerCase();
  if (!key) return;
  registry.set(key, { ...FALLBACK, ...(registry.get(key) || {}), ...meta });
}

/** 已登记的 UI code 列表（调试 / 自检用） */
export function registeredUiCodes(): string[] {
  return [...registry.keys()].sort();
}

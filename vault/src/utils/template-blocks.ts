/**
 * 模板积木编排（固定封面之外的 6 块）展示元数据。
 *
 * 后端白名单：src/app/vault/services/template.service.js 的 TEMPLATE_BLOCK_CODES。
 * 前端类型：vault/src/api/types.ts 的 TemplateBlockCode。
 * 三处必须一一对应；本文件是三端（模板编辑 / 新建编辑 / 详情）共用的展示来源。
 *
 * 适用积木（usage）已按需求删除，不在其中。
 */
import type { TemplateBlockCode } from '@/api/types';

export interface TemplateBlockMeta {
  code: TemplateBlockCode;
  name: string;
  short: string;
  desc: string;
  icon: string;
}

export const TEMPLATE_BLOCK_ORDER: TemplateBlockCode[] = [
  'layout-overview',
  'layout-specbar',
  'layout-structure',
  'layout-prompt',
  'layout-files',
  'layout-meta'
];

/**
 * 封面流版式（概况积木 `config.flow`）：与详情页 coverFlowStyle / 模板编辑下拉同一闭集。
 * 三处必须一一对应；新样式先加这里，再同步模板编辑器 COVER_FLOW_OPTIONS 与版式渲染。
 */
export const COVER_FLOW_STYLES = ['coverflow', 'grid', 'row', 'stack'] as const;
export type CoverFlowStyle = (typeof COVER_FLOW_STYLES)[number];

/** 读概况积木 config.flow；未填 / 未知值回落 coverflow（与详情页同口径） */
export function coverFlowStyleOf(config: unknown): CoverFlowStyle {
  const flow = (config as Record<string, unknown> | undefined)?.flow;
  return typeof flow === 'string' && (COVER_FLOW_STYLES as readonly string[]).includes(flow)
    ? (flow as CoverFlowStyle)
    : 'coverflow';
}

export const TEMPLATE_BLOCK_META: Record<TemplateBlockCode, TemplateBlockMeta> = {
  'layout-overview': {
    code: 'layout-overview',
    name: '版式概况积木',
    short: '概况',
    desc: '版式概况：名字 · 简介 · 标签 · 预览图封面流 · publicId。数据来自条目 title/summary/tags 与预览图文件，不单独收集',
    icon: 'image'
  },
  'layout-specbar': {
    code: 'layout-specbar',
    name: '规格速览积木',
    short: '规格速览',
    desc: '版式规格速览：比例 / 断点 / 列行 / 配色 4 张指标卡，数据读 meta.specbar（缺省时从 canvas/grid 派生）',
    icon: 'bar-chart'
  },
  'layout-structure': {
    code: 'layout-structure',
    name: '结构图积木',
    short: '结构图',
    desc: '版式结构图：画布比例 · 轨道树 place · 尺寸 ratios · 断点 collapse · 相对关系 rel · 验收框 assert，数据读 meta 结构化字段',
    icon: 'boxes'
  },
  'layout-prompt': {
    code: 'layout-prompt',
    name: '提示词积木',
    short: '提示词',
    desc: '版式复刻提示词：把结构化字段反写成可复制的复刻说明（画布→轨道树→尺寸→验收坐标→输出要求），作者可手改存 meta.prompt',
    icon: 'pen'
  },
  'layout-files': {
    code: 'layout-files',
    name: '文件积木',
    short: '文件',
    desc: '文件清单：条目全部文件按 role 分组；额外上传的文件不进预览图',
    icon: 'paperclip'
  },
  'layout-meta': {
    code: 'layout-meta',
    name: 'meta 积木',
    short: 'meta',
    desc: 'meta 原文：结构化字段的原始 JSON（tech / canvas / grid / place / rel / assert 等），折叠只读',
    icon: 'file-json'
  }
};

/**
 * 按编码取展示名；未知编码回退编码本身。
 * 兜底回 code 而不是「模板里没有」——自定义积木 / 未装积木的编码照常显示，不留空白 pill。
 */
export function templateBlockName(code: string): string {
  return TEMPLATE_BLOCK_META[code as TemplateBlockCode]?.name ?? code;
}

/** 按编码取简短说明；未知编码回退空串 */
export function templateBlockDesc(code: string): string {
  return TEMPLATE_BLOCK_META[code as TemplateBlockCode]?.desc ?? '';
}

/** 按编码取图标；未知编码回退通用积木图标 */
export function templateBlockIcon(code: string): string {
  return TEMPLATE_BLOCK_META[code as TemplateBlockCode]?.icon ?? '';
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

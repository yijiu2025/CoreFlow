/**
 * AI 入库规范页面域声明（page: spec）+ 「版式契约」
 *
 * `kinds` 是后端闭集（9 类，改它需发版）；`templates` 是实时可用内容模板清单
 * （来自 `/api/vault/v1/templates`，支持单文件新增与管理页编辑，离线兜底 DEFAULT_TEMPLATES）。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import type { ComputedRef, Ref } from 'vue';
import { defineThemePage } from 'skinsuite/vue';
import type { VaultTemplate } from '@/api/types';

/** 规范表的一行（一个 kind 的必需 role 与专属 meta） */
export interface SpecKindRow {
  id: string;
  name: string;
  hint: string;
  required: string[];
  requiredAny: boolean;
  metaHint: string;
}

/** AI 入库规范版式上下文 */
export interface SpecViewContext {
  kinds: ComputedRef<SpecKindRow[]>;
  templates: Ref<VaultTemplate[]>;
  useTemplate: (code: string) => void;
  goTemplates: () => void;
}

/** 页面域声明 */
defineThemePage({ page: 'spec' });

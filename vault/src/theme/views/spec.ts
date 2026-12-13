/**
 * AI 入库规范页面域声明（page: spec）+ 「版式契约」
 *
 * `templates` 由服务端下发（templates 接口），前端不内置默认数据。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import type { ComputedRef } from 'vue';
import { defineThemePage } from 'skinsuite/vue';
import type { VaultTemplate } from '@/api/types';

/** AI 入库规范版式上下文 */
export interface SpecViewContext {
  templates: ComputedRef<VaultTemplate[]>;
  useTemplate: (code: string) => void;
  goTemplates: () => void;
}

/** 页面域声明 */
defineThemePage({ page: 'spec' });

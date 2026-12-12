/**
 * 藏宝阁条目写入契约校验单测
 *
 * 覆盖：
 *   1. 合法 meta / Markdown 槽位放行，未被模板声明的结构化 meta 字段不被误伤；
 *   2. slotContents 的野槽位、缺失必填槽位被拦；
 *   3. metaFields 的类型 / 枚举 / 必填契约（新建缺失、更新清空都拦）；
 *   4. slotContents 原始形状（非对象 / 非字符串 / 超长）明确报错，不静默截断；
 *   5. 没有模板时跳过契约校验（旧数据与 kind 兜底路径）。
 *
 * 🔴 直接加载被测函数（item.service.js 的真实导出），不手写一份常量自测。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { describe, expect, it } from '@jest/globals';
import { assertSlotContentsShape, validateTemplateContract } from '../../app/vault/services/item.service.js';

/** 一份有 metaFields 与 Markdown 必填槽的模板契约 */
const SLIDE_TEMPLATE = {
  code: 'card-slide',
  metaFields: [
    { key: 'canvasRatio', label: '画布比例', type: 'string', required: true },
    { key: 'count', label: '张数', type: 'number' },
    { key: 'animated', label: '动效', type: 'boolean' },
    { key: 'mode', label: '模式', type: 'enum', values: ['cover', 'list'] },
    { key: 'tech', label: '技术栈', type: 'array' },
    { key: 'spec', label: '规格', type: 'object' }
  ],
  slots: [
    { key: 'cover', type: 'file', role: 'cover', required: true },
    { key: 'intro', type: 'markdown', role: 'meta', required: true },
    { key: 'notes', type: 'markdown', role: 'meta', required: false }
  ]
};

describe('Vault 条目写入契约校验', () => {
  it('放行合法 meta 与声明内的 Markdown 槽位', () => {
    expect(() =>
      validateTemplateContract({
        template: SLIDE_TEMPLATE,
        meta: {
          canvasRatio: '16:9',
          count: 3,
          animated: true,
          mode: 'cover',
          tech: ['CSS'],
          spec: { a: 1 }
        },
        slotContents: { intro: '# 介绍', notes: '补充' },
        isCreate: true
      })
    ).not.toThrow();
  });

  it('放行模板未声明的结构化 meta 字段（既有规格数据不被误伤）', () => {
    expect(() =>
      validateTemplateContract({
        template: SLIDE_TEMPLATE,
        meta: {
          canvasRatio: '16:9',
          canvas: { ratio: '4:3' },
          assert: [{ id: 'main', box: [0, 0, 1, 1] }]
        },
        slotContents: null,
        isCreate: false
      })
    ).not.toThrow();
  });

  it('拦截 slotContents 里模板未声明的野槽位', () => {
    expect(() =>
      validateTemplateContract({
        template: SLIDE_TEMPLATE,
        meta: null,
        slotContents: { intro: 'ok', evil: '野字段' },
        isCreate: false
      })
    ).toThrow(/slotContents 含模板未声明的槽位 "evil"/);
  });

  it('新建时拦截缺失或空白的必填 Markdown 槽位', () => {
    expect(() =>
      validateTemplateContract({
        template: SLIDE_TEMPLATE,
        meta: { canvasRatio: '16:9' },
        slotContents: { intro: '   ' },
        isCreate: true
      })
    ).toThrow(/缺少必填内容/);
  });

  it('按 metaFields 校验类型与枚举', () => {
    expect(() => validateTemplateContract({ template: SLIDE_TEMPLATE, meta: { count: '3' }, isCreate: false })).toThrow(
      /字段 count 必须是数字/
    );
    expect(() =>
      validateTemplateContract({ template: SLIDE_TEMPLATE, meta: { mode: 'bad' }, isCreate: false })
    ).toThrow(/字段 mode 只能是/);
    expect(() =>
      validateTemplateContract({ template: SLIDE_TEMPLATE, meta: { animated: 'yes' }, isCreate: false })
    ).toThrow(/字段 animated 必须是布尔值/);
  });

  it('新建拦截缺失必填 meta 字段，更新拦截把必填字段清空', () => {
    expect(() => validateTemplateContract({ template: SLIDE_TEMPLATE, meta: {}, isCreate: true })).toThrow(
      /缺少必填字段 canvasRatio/
    );
    expect(() =>
      validateTemplateContract({ template: SLIDE_TEMPLATE, meta: { canvasRatio: '' }, isCreate: false })
    ).toThrow(/不能清空/);
  });

  it('slotContents 原始形状校验：非对象 / 非字符串 / 超长都明确报错', () => {
    expect(() => assertSlotContentsShape(['x'])).toThrow(/slotContents 必须是对象/);
    expect(() => assertSlotContentsShape({ intro: 123 })).toThrow(/必须是字符串/);
    expect(() => assertSlotContentsShape({ intro: 'x'.repeat(200 * 1024 + 1) })).toThrow(/超过 204800 字符上限/);
    expect(() => assertSlotContentsShape({ intro: '# ok' })).not.toThrow();
  });

  it('没有模板时跳过契约校验（旧数据 / kind 兜底路径）', () => {
    expect(() =>
      validateTemplateContract({
        template: null,
        meta: { whatever: 1 },
        slotContents: { x: 'y' },
        isCreate: true
      })
    ).not.toThrow();
  });
});

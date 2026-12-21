/**
 * 积木字段契约纯函数单测（§2.3 / §2.4 / §1.4 / §2.5）
 *
 * 🔴 直接加载被测代码（field-schema.js / generation-spec.js 的真实导出），
 *    不手写一份常量自测。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { describe, expect, it } from '@jest/globals';
import {
  markdownToSearchText,
  validateOther,
  getBlockFillTemplate,
  flattenSearchText
} from '../../app/vault/utils/field-schema.js';
import {
  describeSchema,
  buildGenerationSpec,
  buildTemplateGenerationSpec
} from '../../app/vault/utils/generation-spec.js';

const SCHEMA = [
  { key: 'prompt', type: 'text', label: '提示词', required: true },
  { key: 'tech', type: 'array', label: '技术栈', itemType: 'string', maxItems: 20 },
  { key: 'ratio', type: 'string', label: '比例', maxLength: 8 },
  { key: 'canvas', type: 'json', label: '画布' },
  { key: 'mode', type: 'enum', label: '模式', values: ['a', 'b'] }
];

describe('field-schema · validateOther', () => {
  it('放行合法数据（含 json / enum / array）', () => {
    const data = { prompt: '复刻首页', tech: ['vue3'], ratio: '16:9', canvas: { w: 1 }, mode: 'a' };
    expect(() => validateOther(data, SCHEMA, { isCreate: true })).not.toThrow();
    expect(validateOther(data, SCHEMA, { isCreate: true })).toBe(data);
  });

  it('拒绝未声明字段', () => {
    expect(() => validateOther({ prompt: 'x', evil: 1 }, SCHEMA)).toThrow(/未声明字段 "evil"/);
  });

  it('拒绝原型污染键（顶层与嵌套，走 JSON.parse 模拟真实攻击载荷）', () => {
    const top = JSON.parse('{"prompt":"x","__proto__":{"polluted":1}}');
    expect(() => validateOther(top, SCHEMA)).toThrow(/非法键 "__proto__"/);
    expect(() => validateOther({ canvas: { constructor: 1 } }, SCHEMA)).toThrow(/非法键 "constructor"/);
    expect(() => validateOther({ canvas: { prototype: 1 } }, SCHEMA)).toThrow(/非法键 "prototype"/);
  });

  it('必填字段在新建时缺失/空串拒绝，更新时不允许清空', () => {
    expect(() => validateOther({ tech: [] }, SCHEMA, { isCreate: true })).toThrow(/缺少必填字段 prompt/);
    expect(() => validateOther({ prompt: '' }, SCHEMA, { isCreate: false })).toThrow(/不能清空/);
  });

  it('类型严格校验：number / enum / array itemType', () => {
    expect(() => validateOther({ prompt: 'x', ratio: 123 }, SCHEMA)).toThrow(/必须是字符串/);
    expect(() => validateOther({ prompt: 'x', mode: 'c' }, SCHEMA)).toThrow(/只能是：a \/ b/);
    expect(() => validateOther({ prompt: 'x', tech: [1] }, SCHEMA)).toThrow(/tech\[0\] 必须是字符串/);
  });

  it('上限：字符串长度 / 数组长度 / 深度', () => {
    expect(() => validateOther({ prompt: 'x', ratio: '123456789' }, SCHEMA)).toThrow(/超过 8 字上限/);
    const longArr = Array.from({ length: 201 }, () => 'x');
    expect(() => validateOther({ prompt: 'x', tech: longArr }, SCHEMA)).toThrow(/最多 20 项/);
    const deep = { a: { b: { c: { d: { e: 1 } } } } };
    expect(() => validateOther({ canvas: deep }, SCHEMA)).toThrow(/嵌套超过 4 层/);
  });

  it('上限：数组套对象（items: [{title, prompt}]）在深度 4 内放行', () => {
    const s = [
      { key: 'prompt', type: 'string' },
      { key: 'items', type: 'array', itemType: 'object', maxItems: 20, label: '提示词列表' }
    ];
    const other = { prompt: 'legacy', items: [{ title: '绘图', prompt: '赛博朋克夜景', hint: '文生图' }] };
    expect(validateOther(other, s)).toEqual(other);
    // 超过 4 层仍拒绝
    const tooDeep = { prompt: 'x', items: [{ a: { b: { c: { d: { e: 1 } } } } }] };
    expect(() => validateOther(tooDeep, s)).toThrow(/嵌套超过 4 层/);
  });

  it('file 类型字段拒绝写入 other', () => {
    const s = [{ key: 'ref', type: 'file' }];
    expect(() => validateOther({ ref: 'x.png' }, s)).toThrow(/应通过 files 提交/);
  });

  it('markdown 字段：按字符串校验，硬上限 20000（声明的 maxLength 可更小）', () => {
    const s = [{ key: 'content', type: 'markdown', label: 'Markdown 内容' }];
    expect(validateOther({ content: '# 标题\n\n正文' }, s)).toEqual({ content: '# 标题\n\n正文' });
    expect(() => validateOther({ content: 123 }, s)).toThrow(/必须是字符串/);
    expect(() => validateOther({ content: 'x'.repeat(20000) }, s)).not.toThrow();
    expect(() => validateOther({ content: 'x'.repeat(20001) }, s)).toThrow(/超过 20000 字上限/);
    const tight = [{ key: 'content', type: 'markdown', maxLength: 10 }];
    expect(() => validateOther({ content: 'x'.repeat(11) }, tight)).toThrow(/超过 10 字上限/);
    // 声明的 maxLength 超过硬上限时按硬上限收紧
    const loose = [{ key: 'content', type: 'markdown', maxLength: 99999 }];
    expect(() => validateOther({ content: 'x'.repeat(20001) }, loose)).toThrow(/超过 20000 字上限/);
  });

  it('对象数组列校验：documents[{title, content}] 列类型与长度逐项生效', () => {
    const s = [
      {
        key: 'documents',
        type: 'array',
        itemType: 'object',
        required: true,
        maxItems: 20,
        fields: [
          { key: 'title', type: 'string', maxLength: 120 },
          { key: 'content', type: 'markdown', maxLength: 20000 }
        ]
      }
    ];
    const ok = { documents: [{ title: '快速开始', content: '# 标题\n\n正文' }] };
    expect(validateOther(ok, s)).toEqual(ok);
    // 空 content 放行（列未声明 required）；标题非字符串拒绝
    expect(() => validateOther({ documents: [{ title: 1, content: '' }] }, s)).toThrow(
      /documents\[0\]\.title 必须是字符串/
    );
    // content 超长拒绝，路径带下标与列 key
    expect(() => validateOther({ documents: [{ title: 'x', content: 'a'.repeat(20001) }] }, s)).toThrow(
      /documents\[0\]\.content 超过 20000 字上限/
    );
    // 必填顶层字段与数组上限
    expect(() => validateOther({}, s, { isCreate: true })).toThrow(/缺少必填字段 documents/);
    expect(() =>
      validateOther({ documents: Array.from({ length: 21 }, () => ({ title: 'x', content: '' })) }, s)
    ).toThrow(/最多 20 项/);
  });
});

describe('field-schema · getBlockFillTemplate', () => {
  it('从 schema 派生空骨架，file 字段不进骨架', () => {
    const tpl = getBlockFillTemplate(SCHEMA);
    expect(tpl).toEqual({ prompt: '', tech: [], ratio: '', canvas: {}, mode: '' });
  });

  it('叠加 sampleValues 预填，但忽略 schema 外的野键', () => {
    const tpl = getBlockFillTemplate(SCHEMA, { prompt: '样例', evil: 1 });
    expect(tpl.prompt).toBe('样例');
    expect(tpl).not.toHaveProperty('evil');
  });
});

describe('field-schema · flattenSearchText', () => {
  it('只收 string/text/markdown 字段，忽略 json/number/enum（按 blockId 查 schema）', () => {
    const text = flattenSearchText(
      [{ blockId: 'b1', other: { prompt: '复刻首页', tech: ['vue3'], canvas: { w: 1 }, mode: 'a' } }],
      new Map([['b1', { fieldSchema: SCHEMA }]])
    );
    expect(text).toContain('复刻首页');
    expect(text).not.toContain('vue3');
    expect(text).not.toContain('"w"');
  });

  it('尊重 searchable:false 与 20000 字上限', () => {
    const schema = [
      { key: 't1', type: 'text' },
      { key: 't2', type: 'text', searchable: false }
    ];
    const byId = new Map([['b', { fieldSchema: schema }]]);
    const text = flattenSearchText([{ blockId: 'b', other: { t1: '要收', t2: '不收' } }], byId);
    expect(text).toContain('要收');
    expect(text).not.toContain('不收');
    const huge = 'x'.repeat(30000);
    expect(flattenSearchText([{ blockId: 'b', other: { t1: huge } }], byId).length).toBe(20000);
  });

  it('markdown 字段正文进全文索引，searchable:false 时排除', () => {
    const schema = [
      { key: 'content', type: 'markdown' },
      { key: 'secret', type: 'markdown', searchable: false }
    ];
    const byId = new Map([['md', { fieldSchema: schema }]]);
    const text = flattenSearchText(
      [{ blockId: 'md', other: { content: '# 标题\n\n**可搜索正文**', secret: '不该出现' } }],
      byId
    );
    expect(text).toContain('可搜索正文');
    expect(text).not.toContain('不该出现');
  });

  it('markdown 索引去除语法噪声，但保留标题 / 链接文字 / 代码文字', () => {
    const text = markdownToSearchText(
      '# 标题\n\n- **粗体** 与 `code`\n- [链接文字](https://example.com/a?b=1)\n\n```js\nconst hello = 1;\n```\n\n> 引用内容'
    );
    expect(text).toContain('标题');
    expect(text).toContain('粗体');
    expect(text).toContain('code');
    expect(text).toContain('链接文字');
    expect(text).toContain('const hello = 1;');
    expect(text).toContain('引用内容');
    expect(text).not.toContain('https://example.com');
    expect(text).not.toContain('**');
    expect(text).not.toContain('```');
  });

  it('对象数组：documents 的 title / content 进入全文索引', () => {
    const schema = [
      {
        key: 'documents',
        type: 'array',
        itemType: 'object',
        searchable: true,
        fields: [
          { key: 'title', type: 'string' },
          { key: 'content', type: 'markdown' },
          { key: 'secret', type: 'markdown', searchable: false }
        ]
      }
    ];
    const byId = new Map([['md', { fieldSchema: schema }]]);
    const text = flattenSearchText(
      [
        {
          blockId: 'md',
          other: {
            documents: [
              {
                title: '快速开始',
                content: '## 小节\n\n**可搜索正文** [链接](https://hidden.example)',
                secret: '不该出现'
              }
            ]
          }
        }
      ],
      byId
    );
    expect(text).toContain('快速开始');
    expect(text).toContain('可搜索正文');
    expect(text).toContain('链接');
    expect(text).not.toContain('https://hidden.example');
    expect(text).not.toContain('不该出现');
  });
});

describe('generation-spec · 三字段正交 + 拼装', () => {
  it('describeSchema 输出紧凑字段清单', () => {
    const text = describeSchema(SCHEMA);
    expect(text).toContain('prompt:text(必填)');
    expect(text).toContain('tech:array<string>(<=20)');
    expect(text).toContain('mode:enum(枚举:a|b)');
  });

  it('buildGenerationSpec 三段拼接（语义 / 结构 / 样例）', () => {
    const spec = buildGenerationSpec({
      specPrompt: '需要用户提供复刻提示词。',
      fieldSchema: SCHEMA,
      sampleValues: { prompt: '样例' }
    });
    expect(spec).toContain('需要用户提供复刻提示词');
    expect(spec).toContain('输出字段：');
    expect(spec).toContain('参考格式：');
  });

  it('预览保留键 files / item 不进参考格式，显式声明的同名字段保留', () => {
    const spec = buildGenerationSpec({
      specPrompt: '展示条目信息',
      fieldSchema: [],
      sampleValues: { item: { title: '示例' }, files: [{ role: 'cover' }] }
    });
    expect(spec).not.toContain('参考格式：');

    const withDeclared = buildGenerationSpec({
      specPrompt: '接收图片',
      fieldSchema: [{ key: 'files', type: 'array', label: '文件' }],
      sampleValues: { files: ['a.png'], item: { title: '示例' } }
    });
    expect(withDeclared).toContain('"files"');
    expect(withDeclared).not.toContain('"item"');
  });

  it('buildTemplateGenerationSpec 按 sort_order 拼装、跳过停用积木', () => {
    const blocks = new Map([
      ['b1', { specPrompt: '积木一', fieldSchema: [{ key: 'a', type: 'string' }] }],
      ['b2', { specPrompt: '积木二', fieldSchema: [] }]
    ]);
    const spec = buildTemplateGenerationSpec({ aiPrompt: '模板总述' }, blocks, [
      { blockCode: 'b2', sortOrder: 20, enabled: false },
      { blockCode: 'b1', sortOrder: 10 }
    ]);
    expect(spec).toContain('模板总述');
    expect(spec).toContain('积木一');
    expect(spec).not.toContain('积木二');
  });
});

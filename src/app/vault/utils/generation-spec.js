/**
 * 藏宝阁生成规范拼装（§2.5 三字段正交 + 运行时拼装）
 *
 * 🔴 生成规范**不落库**：三字段各司其职，运行时拼装，避免"一句话说三遍"的漂移。
 *    · `spec_prompt` —— 语义：要什么数据、怎么获取、怎么用（禁止内嵌字段清单/JSON 示例）
 *    · `field_schema` —— 结构：字段清单/类型/必填/上限（唯一真相源）
 *    · `sample_values` —— 参考格式：一份填好的样子（few-shot）
 *
 * 纯函数、无 IO，可独立单测。field_schema 是结构描述的唯一来源。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §2.5
 *
 * @author yijiu2025
 * @since 2026-12-13
 */

/**
 * field_schema → 紧凑字段清单
 * 形如：`prompt:string(必填,<=8000), tech:array<string>(<=20), ratios:json`
 *
 * @param {Array<object>} fieldSchema 积木字段契约
 * @returns {string} 紧凑描述；无字段时返回空串
 */
function describeSchema(fieldSchema = []) {
  if (!Array.isArray(fieldSchema) || !fieldSchema.length) return '';
  const parts = [];
  for (const f of fieldSchema) {
    if (!f || typeof f.key !== 'string' || !f.key) continue;
    let type = String(f.type || 'string');
    if (type === 'array' && f.itemType) type = `array<${f.itemType}>`;
    const flags = [];
    if (f.required) flags.push('必填');
    const max = Number(f.maxLength || f.maxItems);
    if (Number.isFinite(max) && max > 0) flags.push(`<=${max}`);
    if (f.values && Array.isArray(f.values) && f.values.length) {
      flags.push(`枚举:${f.values.join('|')}`);
    }
    parts.push(`${f.key}:${type}${flags.length ? `(${flags.join(',')})` : ''}`);
  }
  return parts.join(', ');
}

/**
 * 生成规范参考格式里剔除的预览专用保留键
 *
 * `files`（示例文件清单）与 `item`（条目级信息样例）只用于前端预览构造假条目，
 * 不是 `other` 数据格式，不能进入 AI 参考格式（除非积木显式声明了同名业务字段）。
 */
const RESERVED_SAMPLE_KEYS = ['files', 'item'];

/**
 * 取用于参考格式的样例对象（去掉未声明的预览保留键；无剩余键时返回 null）
 *
 * @param {unknown} sampleValues 积木样例
 * @param {Array<object>} fieldSchema 积木字段契约（声明了同名业务字段时保留）
 * @returns {object|null}
 */
function sampleForReference(sampleValues, fieldSchema = []) {
  if (!sampleValues || typeof sampleValues !== 'object' || Array.isArray(sampleValues)) return null;
  const declared = new Set(
    (Array.isArray(fieldSchema) ? fieldSchema : [])
      .map(field => field?.key)
      .filter(key => typeof key === 'string' && key)
  );
  const out = {};
  for (const [key, value] of Object.entries(sampleValues)) {
    if (RESERVED_SAMPLE_KEYS.includes(key) && !declared.has(key)) continue;
    out[key] = value;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * 拼装单个积木的生成规范
 *
 * @param {object} block 积木定义（specPrompt / fieldSchema / sampleValues / name）
 * @returns {string} 生成规范；无内容时返回空串
 */
function buildGenerationSpec(block) {
  if (!block) return '';
  const parts = [];
  const specPrompt = typeof block.specPrompt === 'string' ? block.specPrompt.trim() : '';
  if (specPrompt) parts.push(specPrompt);
  const schemaText = describeSchema(block.fieldSchema);
  if (schemaText) parts.push('输出字段：' + schemaText);
  const sample = sampleForReference(block.sampleValues, block.fieldSchema);
  if (sample) {
    try {
      parts.push('参考格式：' + JSON.stringify(sample));
    } catch {
      // 循环引用等异常 JSON：跳过样例，不影响语义段与结构段
    }
  }
  return parts.join('\n\n');
}

/**
 * 拼装模板级生成规范（按 sort_order 顺序，积木规范层层嵌套）
 *
 * @param {object} template 模板（aiPrompt）
 * @param {Map<string, object>|Record<string, object>} blocksById 积木索引（key = blockCode）
 * @param {Array<{blockCode: string, sortOrder: number, enabled?: boolean}>} templateBlocks 模板积木位
 * @returns {string} 完整生成规范
 */
function buildTemplateGenerationSpec(template, blocksById, templateBlocks = []) {
  const getBlock = blocksById instanceof Map ? code => blocksById.get(code) : code => blocksById?.[code];
  const parts = [];
  const aiPrompt = typeof template?.aiPrompt === 'string' ? template.aiPrompt.trim() : '';
  if (aiPrompt) parts.push(aiPrompt);

  const ordered = (Array.isArray(templateBlocks) ? templateBlocks : [])
    .filter(tb => tb && tb.enabled !== false)
    .slice()
    .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
  for (const tb of ordered) {
    const code = String(tb.blockCode || '').toLowerCase();
    const spec = buildGenerationSpec(getBlock(code));
    if (spec) parts.push(spec);
  }
  return parts.filter(Boolean).join('\n\n');
}

export { describeSchema, buildGenerationSpec, buildTemplateGenerationSpec };

const generationSpec = { describeSchema, buildGenerationSpec, buildTemplateGenerationSpec };
export default generationSpec;

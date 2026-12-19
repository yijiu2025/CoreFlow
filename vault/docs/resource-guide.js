/**
 * 藏宝阁（vault）资源消费提示词生成器
 *
 * 读者是**拿到资源 id 的外部 AI**：给它一段自包含说明 + 具体 publicId，
 * 它就能自己调 API 读详情、取文件、判断每个文件的用途并使用/复刻资源。
 * 与 `ingest-guide.js`（入库规范）同一模式：正文单一来源，可整段复制。
 *
 * 正文由 item.service#buildAiPrompt 动态拼装调用：
 *   · `baseUrl` 来自请求 host（接口根，见 guide.js#resolveBaseUrl 同口径）；
 *   · `item` / `template` / `blockDocs` 来自 DB 当前值，不落缓存。
 *
 * 约束：
 *   1. 正文不出现仓库路径与内部实现名词；
 *   2. 出现接口就给可执行的调用形态；
 *   3. 积木说明逐条来自积木定义的 specPrompt + fieldSchema/fileSlots 摘要。
 *
 * @author yijiu2025
 * @since 2026-12-19
 */

/**
 * 生成单个积位的说明段（specPrompt 优先，缺省回落到字段/槽位摘要）
 * @param {{code: string, name: string, specPrompt?: string, fieldSchema?: object[], fileSlots?: object[]}} block 积木定义
 * @returns {string} 该积木的说明（多行）
 */
function describeBlock(block) {
  const lines = [`- 【${block.name}】(${block.code})`];
  const spec = String(block.specPrompt || '').trim();
  if (spec) {
    for (const line of spec.split('\n')) lines.push(`  ${line.trim()}`.trimEnd());
    return lines.join('\n');
  }
  const fields = Array.isArray(block.fieldSchema) ? block.fieldSchema : [];
  for (const field of fields) {
    const req = field?.required ? '必填' : '可选';
    lines.push(`  - 字段 ${field.key}（${field.label || field.key}，${field.type || 'string'}，${req}）`);
  }
  const slots = Array.isArray(block.fileSlots) ? block.fileSlots : [];
  for (const slot of slots) {
    const role = String(slot?.role || '').trim();
    const mimes = Array.isArray(slot?.mimes) && slot.mimes.length ? `，接受 ${slot.mimes.join('/')}` : '';
    const custom = slot?.allowCustomRoles === true ? '，允许自定义 role' : '';
    if (role) lines.push(`  - 文件槽 ${slot.slot || role}：role=${role}${mimes}${custom}`);
    else if (custom) lines.push(`  - 文件槽 ${slot.slot || '（未命名）'}：允许自定义 role${mimes}`);
  }
  if (lines.length === 1) lines.push('  （该积木没有额外说明，数据见条目详情 blocks[].other）');
  return lines.join('\n');
}

/**
 * 生成资源消费提示词全文
 * @param {{baseUrl: string, item: object, template: object|null, blockDocs: object[]}} params
 *   baseUrl 接口根（形如 https://host/api/vault/v1）；item 条目视图；template 模板行；blockDocs 模板绑定积木的定义列表
 * @returns {string} Markdown 文本
 */
function buildResourcePrompt({ baseUrl, item, template, blockDocs }) {
  const L = [];
  const push = (...xs) => xs.forEach(x => L.push(x));
  const base = String(baseUrl || '').replace(/\/+$/, '');
  const pid = encodeURIComponent(item.publicId);

  push(
    '你是资源使用助手，请按以下说明自助获取并使用该藏宝阁资源。',
    '',
    `当前资源 ID 为：${item.publicId}`,
    `资源详情 API：GET ${base}/items/${pid}`,
    '  （响应含 title / summary / tags / blocks[] / files[]；files[] 每项带 role / name / mime / size / url）',
    `文件下载 API：GET ${base}/items/${pid}/files/{role}?i=<序号>`,
    '  （同一个 role 可有多张，i 从 0 起，0 是主图；响应即文件流）',
    '认证方式：请求头 Authorization: Bearer <个人访问令牌>',
    '  （在账号中心「账号与安全」创建个人访问令牌）',
    '使用方法：先调详情 API 读懂积木数据与文件清单，再按 files[].role 判断每个文件的用途，',
    '  用文件下载 API 或 files[].url 取回素材使用。修改条目用 PATCH ' + `${base}/items/${pid}。`,
    ''
  );

  const templateName = template?.name || template?.code || '';
  if (templateName) {
    push(`本资源所属模板「${templateName}」的积木说明：`);
    const docs = Array.isArray(blockDocs) ? blockDocs : [];
    if (docs.length === 0) push('- （该模板没有绑定积木，全部信息在条目详情的 title/summary/tags 里）');
    else for (const doc of docs) push(describeBlock(doc));
  }

  return L.join('\n').trimEnd();
}

const resourceGuide = { buildResourcePrompt };
export { buildResourcePrompt, describeBlock };
export default resourceGuide;

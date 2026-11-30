/**
 * 通知模板服务
 *
 * 占位符统一用 `{{name}}`（双花括号）。仓库里旧的邮件模板用的是单花括号 `{code}`，
 * 这里是**新表新规则**：双花括号不会被正文里常见的 JSON / CSS 花括号误伤，
 * 也让"渲染"与"模板"的边界一眼可辨。
 *
 * 投递时按「事件 → 订阅路由表 → template_id」取模板渲染；找不到路由/模板就用兜底正文，
 * 保证闭环可用（否则管理员没配路由时所有通知都静默失败，像功能没上线）。
 *
 * 🔴 模板是纯内容：不绑定事件码、不绑定渠道。事件与渠道的映射在
 *    notice_event_subscriptions 路由表里（template_id 指向本表 id）。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import noticeCenterDao from '../dao/notice-center.dao.js';
import { isSafeLinkUrl } from './url-safety.js';

/** 占位符：字母/数字开头，允许点、下划线、短横线（如 {{user.name}}） */
const PLACEHOLDER_PATTERN = /\{\{\s*([a-zA-Z0-9_][a-zA-Z0-9_.-]*)\s*\}\}/g;

/** 变量名格式：与占位符一致（不含花括号） */
const VAR_KEY_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

/** 单个模板最多声明的变量数：再多就是模板设计有问题，不是自由度高 */
const MAX_VARIABLE_DEFS = 50;

/**
 * 图片地址是否安全：http(s) 绝对地址，或本站以单个 / 开头的相对路径
 *
 * 相对路径允许的原因：上传接口返回 `/notice/images/u/...`，邮件投递层会按
 * origin 拼成绝对地址；预览时浏览器本来就能直接解析。拒绝 // 协议相对、
 * javascript:、data: 以及带控制字符的 URL。
 *
 * @param {unknown} raw 原始地址（可能已经被 HTML 转义过）
 * @returns {boolean}
 */
function hasControlChar(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isSafeImageUrl(raw) {
  const url = String(raw ?? '')
    .trim()
    .replace(/&amp;/g, '&');
  if (!url || hasControlChar(url)) return false;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  return isSafeLinkUrl(url);
}

/**
 * 提取文本里出现的变量名（去重）
 *
 * @param {string} text 模板文本
 * @returns {string[]} 变量名数组
 */
function extractVariables(text) {
  const found = new Set();
  for (const match of String(text ?? '').matchAll(PLACEHOLDER_PATTERN)) found.add(match[1]);
  return [...found];
}

/**
 * HTML 转义
 *
 * 为什么必须转义：payload 里可能是用户名、邮箱等用户可控内容，直接拼进 HTML
 * 邮件等于把"邮件正文"变成注入面（收件人客户端会渲染任意标签）。
 *
 * @param {unknown} value 原始值
 * @returns {string} 转义后的文本
 */
function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]
  );
}

/**
 * 归一并校验变量定义
 *
 * 兼容形状：
 *   · 新请求 `variableDefs: [{key,label,...}]`
 *   · 旧请求只有 `variables: ['name']` —— 转成最简 def（键即标签，其余留空）
 *
 * @param {Array} [defs] 变量定义数组
 * @returns {Array<{key:string,label:string,description:string,defaultValue:string,required:boolean,example:string}>}
 * @throws {Error} 定义非法
 */
function normalizeVariableDefs(defs) {
  if (defs === undefined || defs === null) return [];
  if (!Array.isArray(defs)) throw new Error('variableDefs 必须是数组');
  if (defs.length > MAX_VARIABLE_DEFS) throw new Error(`变量定义最多 ${MAX_VARIABLE_DEFS} 个`);
  const seen = new Set();
  const result = [];
  for (const item of defs) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('variableDefs 的每一项必须是对象');
    const key = String(item.key || '').trim();
    if (!VAR_KEY_PATTERN.test(key)) throw new Error(`变量名不合法: ${key || '(空)'}`);
    if (seen.has(key)) throw new Error(`变量名重复: ${key}`);
    seen.add(key);
    result.push({
      key,
      label: String(item.label || key).slice(0, 64),
      description: String(item.description || '').slice(0, 200),
      defaultValue: String(item.defaultValue ?? '').slice(0, 200),
      required: Boolean(item.required),
      example: String(item.example || '').slice(0, 200)
    });
  }
  return result;
}

/**
 * 旧 `variables: string[]` → 变量定义
 *
 * @param {string[]} [variables] 旧声明
 * @returns {Array<object>} 变量定义
 */
function variableDefsFromVariables(variables) {
  if (variables === undefined || variables === null) return [];
  if (!Array.isArray(variables)) throw new Error('variables 必须是字符串数组');
  return normalizeVariableDefs(variables.map(key => ({ key })));
}

/**
 * 渲染模板（纯文本替换，不做转义）
 *
 * 缺失变量直接抛错而不是留空：留空会发出"您好，您的验证码是："这种没有内容的
 * 邮件，收件人只会当成垃圾/故障；抛错则能在日志里明确写出缺哪个变量。
 *
 * @param {string} text 模板文本
 * @param {object} payload 变量值
 * @returns {string} 渲染结果
 * @throws {Error} 变量缺失
 */
function renderTemplate(text, payload = {}) {
  return String(text ?? '').replace(PLACEHOLDER_PATTERN, (match, name) => {
    if (!payload || !Object.prototype.hasOwnProperty.call(payload, name)) {
      throw new Error(`模板变量缺失: ${name}`);
    }
    return String(payload[name] ?? '');
  });
}

/**
 * 渲染 HTML 正文（变量值做 HTML 转义）
 *
 * @param {string} text 模板文本
 * @param {object} payload 变量值
 * @returns {string} 渲染结果
 */
function renderHtml(text, payload = {}) {
  return String(text ?? '').replace(PLACEHOLDER_PATTERN, (match, name) => {
    if (!payload || !Object.prototype.hasOwnProperty.call(payload, name)) {
      throw new Error(`模板变量缺失: ${name}`);
    }
    return escapeHtml(payload[name]);
  });
}

/**
 * 行内 Markdown → HTML（入参已做 HTML 转义）
 *
 * @param {string} line 已转义的单行文本
 * @returns {string} HTML 片段
 */
function renderInlineMarkdown(line) {
  let out = line;
  // 行内代码优先处理，避免里面的 * / [ ] 被后续规则当成标记
  out = out.replace(/`([^`]+)`/g, (match, code) => `<code>${code}</code>`);
  // 图片必须先于链接处理：![alt](url) 里也含 [alt](url)，先跑链接会得到 <img 的文字残片
  out = out.replace(/!\[([^\]\n]*)\]\(([^)\s]+)\)/g, (match, alt, rawUrl) => {
    if (!isSafeImageUrl(rawUrl)) return match;
    return `<img src="${escapeHtml(rawUrl.replace(/&amp;/g, '&'))}" alt="${alt}" style="max-width:100%;height:auto;" />`;
  });
  // 链接：只放行 http(s)，危险协议原样保留为已转义文本（不会变成可点击属性）
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, rawUrl) => {
    const url = rawUrl.replace(/&amp;/g, '&');
    if (!isSafeLinkUrl(url)) return match;
    return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  return out;
}

/**
 * 把已转义的 Markdown 文本转成安全 HTML
 *
 * 先整体转义再套 Markdown 标记：模板里写 `<script>` 只会得到可见文本，
 * 永远不可能变成真正的标签。代码块里的内容同样不解析 Markdown。
 *
 * @param {string} escaped 已转义的 Markdown 原文
 * @returns {string} HTML
 */
function markdownToHtml(escaped) {
  const lines = String(escaped ?? '').split(/\r?\n/);
  const blocks = [];
  let paragraph = [];

  const flush = () => {
    if (paragraph.length === 0) return;
    blocks.push(`<p>${paragraph.map(renderInlineMarkdown).join('<br/>')}</p>`);
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      flush();
      const code = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        code.push(lines[i]);
        i += 1;
      }
      blocks.push(`<pre><code>${code.join('\n')}</code></pre>`);
      continue;
    }

    const heading = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (heading) {
      flush();
      const level = heading[1].length;
      blocks.push(`<h${level}>${renderInlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }

    // 注意：整篇已经过 HTML 转义，所以这里的 ">" 实际是 "&gt;"
    if (/^\s*(?:>|&gt;)\s?/.test(line)) {
      flush();
      const quote = [];
      while (i < lines.length && /^\s*(?:>|&gt;)\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*(?:>|&gt;)\s?/, ''));
        i += 1;
      }
      i -= 1;
      blocks.push(`<blockquote>${quote.map(renderInlineMarkdown).join('<br/>')}</blockquote>`);
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      flush();
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(renderInlineMarkdown(lines[i].replace(/^\s*[-*+]\s+/, '')));
        i += 1;
      }
      i -= 1;
      blocks.push(`<ul>${items.map(item => `<li>${item}</li>`).join('')}</ul>`);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      flush();
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(renderInlineMarkdown(lines[i].replace(/^\s*\d+\.\s+/, '')));
        i += 1;
      }
      i -= 1;
      blocks.push(`<ol>${items.map(item => `<li>${item}</li>`).join('')}</ol>`);
      continue;
    }

    if (/^\s*$/.test(line)) {
      flush();
      continue;
    }

    paragraph.push(line);
  }
  flush();
  return blocks.join('\n');
}

/**
 * Markdown 模板渲染（邮件正文专用）
 *
 * 与 renderHtml 的关键差别：这里先转义整篇文本再套 Markdown 标记，
 * 所以模板作者写的原始 HTML、以及 payload 里的用户内容都进不了标签位置。
 * 邮件正文用本函数；站内正文用 renderMarkdownBody（变量已由上层替换，避免重复替换报错）。
 *
 * @param {string} text 模板文本
 * @param {object} payload 变量值
 * @returns {string} 安全 HTML
 * @throws {Error} 变量缺失
 */
function renderMarkdown(text, payload = {}) {
  const escaped = escapeHtml(text).replace(PLACEHOLDER_PATTERN, (match, name) => {
    if (!payload || !Object.prototype.hasOwnProperty.call(payload, name)) {
      throw new Error(`模板变量缺失: ${name}`);
    }
    return escapeHtml(payload[name]);
  });
  return markdownToHtml(escaped);
}

/**
 * 已替换变量的 Markdown 原文 → 安全 HTML（不再做变量替换）
 *
 * 站内存库专用：body 里的 {{变量}} 已由上层 renderTemplate 填好，
 * 这里只负责把 Markdown 语法安全渲染成 HTML（图片语法 → <img>）。
 * 不能再走 renderMarkdown——它会把正文里残留的 {{...}} 当占位符，
 * 一旦用户内容里真有这种字面量就会抛「模板变量缺失」，整条站内投递失败。
 *
 * @param {string} text 已替换变量的 Markdown 原文
 * @returns {string} 安全 HTML
 */
function renderMarkdownBody(text) {
  return markdownToHtml(escapeHtml(text));
}

/**
 * 分析正文/标题里的变量与声明是否一致
 *
 * @param {object} input 输入
 * @param {string} [input.subject] 标题
 * @param {string} [input.body] 正文
 * @param {string[]} [input.variables] 声明变量（旧格式，兼容用）
 * @param {Array<object>} [input.variableDefs] 变量定义（新格式，优先）
 * @returns {{declared: string[], defs: object[], undeclared: string[]}} 声明列表与未声明列表
 * @throws {Error} 声明不是合法数组
 */
function analyzeTemplate({ subject, body, variables, variableDefs } = {}) {
  if (variables !== undefined && variables !== null && !Array.isArray(variables)) {
    throw new Error('variables 必须是字符串数组');
  }
  for (const item of variables || []) {
    if (typeof item !== 'string' || !item.trim()) throw new Error('variables 里不能有空项');
  }
  // 新格式优先；没给 defs 时把旧 variables 转成最简 def，保证老模板/老请求照常工作
  const defs =
    variableDefs === undefined || variableDefs === null
      ? variableDefsFromVariables(variables)
      : normalizeVariableDefs(variableDefs);
  const declared = defs.map(def => def.key);
  const used = [...new Set([...extractVariables(subject), ...extractVariables(body)])];
  return { declared, defs, undeclared: used.filter(name => !declared.includes(name)) };
}

/**
 * 校验并规范化模板写入字段
 *
 * @param {object} payload 请求体
 * @param {object} [options] 选项
 * @param {boolean} [options.isCreate] 新建模式（name/body 必填）
 * @param {boolean} [options.strictVariables] 是否在此处判定未声明变量（部分更新时交给合并后判定）
 * @returns {object} 可直接写库的字段
 */
function normalizeTemplatePayload(payload, { isCreate = false, strictVariables = true } = {}) {
  const result = {};

  if (isCreate || payload.name !== undefined) {
    const name = String(payload.name || '').trim();
    if (!name) throw new Error('模板名称不能为空');
    if (name.length > 64) throw new Error('模板名称不能超过 64 个字符');
    result.name = name;
  }

  if (isCreate || payload.body !== undefined) {
    const body = String(payload.body ?? '');
    if (!body.trim()) throw new Error('模板正文不能为空');
    result.body = body;
  }

  if (payload.subject !== undefined) {
    const subject = payload.subject === null ? null : String(payload.subject);
    if (subject !== null && subject.length > 200) throw new Error('标题不能超过 200 个字符');
    result.subject = subject;
  }

  if (payload.format !== undefined) {
    const format = String(payload.format);
    if (!['text', 'markdown', 'html'].includes(format)) throw new Error('format 只能是 text、markdown 或 html');
    result.format = format;
  }

  /*
   * 变量声明以 variableDefs 为准；只有旧 variables 时把它转成最简 def。
   * 两者都给时 defs 优先，variables 列由 defs 的 key 派生 —— 以后只有一处真相。
   */
  const hasVariableInput = payload.variableDefs !== undefined || payload.variables !== undefined;
  if (hasVariableInput || payload.subject !== undefined || payload.body !== undefined) {
    const defs =
      payload.variableDefs === undefined || payload.variableDefs === null
        ? variableDefsFromVariables(payload.variables)
        : normalizeVariableDefs(payload.variableDefs);
    const { undeclared } = analyzeTemplate({
      subject: payload.subject,
      body: payload.body,
      variableDefs: defs
    });
    if (strictVariables && undeclared.length > 0) {
      throw new Error(`正文使用了未声明的变量: ${undeclared.join(', ')}`);
    }
    if (hasVariableInput) {
      result.variableDefs = defs;
      result.variables = defs.map(def => def.key);
    }
  }

  if (payload.enabled !== undefined) {
    if (typeof payload.enabled !== 'boolean') throw new Error('enabled 必须是布尔值');
    result.enabled = payload.enabled;
  }

  if (payload.language !== undefined) {
    const language = String(payload.language || '').trim() || 'zh-CN';
    if (language.length > 16) throw new Error('语言标识不能超过 16 个字符');
    result.language = language;
  }

  return result;
}

/**
 * 模板列表
 *
 * @param {object} [params] 过滤
 * @param {string} [params.language] 语言
 * @param {string} [params.status] 审批状态
 * @returns {Promise<Array<object>>} plain object 列表
 */
/** 写一条版本快照；老测试桩没这个方法时跳过，行为与改造前一致 */
async function writeVersionSnapshot(template, createdBy = null) {
  if (typeof noticeCenterDao.createTemplateVersion !== 'function') return;
  const plain = template && typeof template.get === 'function' ? template.get({ plain: true }) : template;
  if (!plain || !plain.id) return;
  await noticeCenterDao.createTemplateVersion({
    templateId: Number(plain.id),
    version: Number(plain.version || 1),
    // 历史行可能在解耦期间没写入 name；快照表 name 非空，兜底避免整次保存失败
    name: plain.name || plain.subject || '未命名模板',
    language: plain.language || 'zh-CN',
    subject: plain.subject ?? null,
    body: plain.body || '',
    format: plain.format || 'text',
    variableDefs: Array.isArray(plain.variableDefs) ? plain.variableDefs : [],
    status: plain.status || 'draft',
    createdBy: createdBy === null || createdBy === undefined ? null : Number(createdBy)
  });
}

/** 内容字段：只有这些字段变化才进草稿并写新版本；改 enabled 不算改内容 */
const CONTENT_KEYS = ['name', 'subject', 'body', 'format', 'variableDefs', 'variables', 'language'];

async function list({ language, status, keyword } = {}) {
  const rows = await noticeCenterDao.listTemplates({ language, status, keyword });
  const templates = rows.map(row => row.get({ plain: true }));
  if (templates.length && typeof noticeCenterDao.findLatestVersionEditors === 'function') {
    const editorMap = await noticeCenterDao.findLatestVersionEditors(templates.map(t => t.id));
    for (const template of templates) {
      if (editorMap.has(Number(template.id))) template.editor = editorMap.get(Number(template.id));
    }
  }
  return templates;
}

/**
 * 新建模板
 *
 * @param {object} payload 请求体
 * @returns {Promise<object>} 新模板（plain object）
 */
async function create(payload = {}) {
  const fields = normalizeTemplatePayload(payload, { isCreate: true });
  const language = fields.language || 'zh-CN';
  // 模板是纯内容：无唯一键，重名也允许（靠 id 区分），不再按编码预检
  const created = await noticeCenterDao.createTemplate({
    subject: null,
    format: 'text',
    variableDefs: [],
    variables: [],
    enabled: true,
    // 新建模板先进草稿：必须审批发布后才参与自动匹配，避免半成品模板直接发给用户
    status: 'draft',
    language,
    version: 1,
    ...fields
  });
  await writeVersionSnapshot(created, payload.createdBy);
  return created.get({ plain: true });
}

/**
 * 更新模板
 *
 * @param {number} id 模板 id
 * @param {object} payload 请求体
 * @returns {Promise<object>} 更新后的模板（plain object）
 */
async function update(id, payload = {}) {
  const template = await noticeCenterDao.findTemplate(id);
  if (!template) throw new Error('模板不存在');

  const fields = normalizeTemplatePayload(payload, { strictVariables: false });
  // 变量校验需要"合并后的全文"：只改 body 时也要拿库里的 subject/variables 一起判。
  // 只在正文/标题/变量真的出现在本次提交时才判 —— 否则改个 enabled 也会被历史脏模板卡住。
  if (
    fields.subject !== undefined ||
    fields.body !== undefined ||
    fields.variableDefs !== undefined ||
    fields.variables !== undefined
  ) {
    const mergedDefs =
      fields.variableDefs !== undefined
        ? fields.variableDefs
        : template.variableDefs && template.variableDefs.length
          ? template.variableDefs
          : template.variables;
    const { undeclared } = analyzeTemplate({
      subject: fields.subject !== undefined ? fields.subject : template.subject,
      body: fields.body !== undefined ? fields.body : template.body,
      variableDefs: mergedDefs
    });
    if (undeclared.length > 0) throw new Error(`正文使用了未声明的变量: ${undeclared.join(', ')}`);
  }

  /*
   * 内容变更要重新审批：改完落 draft，投递层只认 published，所以审批期间该模板
   * 暂停自动匹配（回落兜底正文）。历史版本保存在 notice_template_versions，
   * 管理员既能回滚也能一键发布当前版本恢复投递。
   */
  const contentChanged = CONTENT_KEYS.some(key => fields[key] !== undefined);
  const patch = contentChanged
    ? {
        ...fields,
        version: Number(template.version || 1) + 1,
        status: 'draft',
        publishedAt: null,
        submittedAt: null,
        reviewedBy: null,
        reviewNote: null
      }
    : fields;
  const updated = await noticeCenterDao.updateTemplate(template, patch);
  if (contentChanged) await writeVersionSnapshot(updated, payload.createdBy);
  return updated.get({ plain: true });
}

/**
 * 删除模板
 *
 * @param {number} id 模板 id
 * @returns {Promise<void>}
 */
async function remove(id) {
  const template = await noticeCenterDao.findTemplate(id);
  if (!template) throw new Error('模板不存在');
  await noticeCenterDao.removeTemplate(template);
}

/**
 * 取某事件在某渠道下启用中的模板（渲染时用）
 *
 * @param {string} eventCode 事件 code
 * @param {string} channel 渠道 id
 * @returns {Promise<{subject: string|null, body: string, format: string, variables: string[], variableDefs: object[]}|null>}
 */
/** 版本历史（倒序） */
async function listVersions(id) {
  if (typeof noticeCenterDao.listTemplateVersions !== 'function') return [];
  const rows = await noticeCenterDao.listTemplateVersions(id);
  return rows.map(row => (row && typeof row.get === 'function' ? row.get({ plain: true }) : row));
}

/** 提交审批：只有草稿/驳回态能提交 */
async function submit(id, { submittedBy = null } = {}) {
  const template = await noticeCenterDao.findTemplate(id);
  if (!template) throw new Error('模板不存在');
  if (!['draft', 'rejected'].includes(template.status)) {
    throw new Error(`当前状态（${template.status}）不能提交审批`);
  }
  // 提交人写入版本快照，避免新增字段迁移；旧快照没有操作人时不伪造身份判断。
  if (Number.isInteger(Number(submittedBy)) && Number(submittedBy) > 0) {
    const latestVersion = await noticeCenterDao.findTemplateVersion(id, template.version);
    if (latestVersion) await latestVersion.update({ createdBy: Number(submittedBy) });
  }
  const updated = await noticeCenterDao.updateTemplateReview(template, {
    status: 'pending',
    submittedAt: new Date(),
    reviewNote: null
  });
  return updated.get({ plain: true });
}

/** 审批通过：发布当前版本，自动匹配立即生效 */
async function publish(id, { reviewedBy = null, note = '', allowSelfApproval = false } = {}) {
  const template = await noticeCenterDao.findTemplate(id);
  if (!template) throw new Error('模板不存在');
  if (template.status !== 'pending') throw new Error('只有待审批的模板可以发布');
  await assertNotSubmittedByReviewer(template, reviewedBy, allowSelfApproval);
  const updated = await noticeCenterDao.updateTemplateReview(template, {
    status: 'published',
    publishedAt: new Date(),
    reviewedBy: reviewedBy === null || reviewedBy === undefined ? null : Number(reviewedBy),
    reviewNote: note || null
  });
  return updated.get({ plain: true });
}

/** 驳回：不发布，审批意见回到编辑台 */
async function reject(id, { reviewedBy = null, note = '', allowSelfApproval = false } = {}) {
  const template = await noticeCenterDao.findTemplate(id);
  if (!template) throw new Error('模板不存在');
  if (template.status !== 'pending') throw new Error('只有待审批的模板可以驳回');
  await assertNotSubmittedByReviewer(template, reviewedBy, allowSelfApproval);
  const updated = await noticeCenterDao.updateTemplateReview(template, {
    status: 'rejected',
    publishedAt: null,
    reviewedBy: reviewedBy === null || reviewedBy === undefined ? null : Number(reviewedBy),
    reviewNote: note || '已驳回'
  });
  return updated.get({ plain: true });
}

/**
 * 阻止模板提交人审批自己的版本。
 *
 * @param {object} template 当前模板
 * @param {number|null} reviewedBy 审批人
 */
async function assertNotSubmittedByReviewer(template, reviewedBy, allowSelfApproval = false) {
  if (allowSelfApproval) return;
  const reviewerId = Number(reviewedBy);
  if (!Number.isInteger(reviewerId) || reviewerId <= 0) return;
  const snapshot = await noticeCenterDao.findTemplateVersion(template.id, template.version);
  const submitterId = Number(snapshot?.createdBy);
  if (Number.isInteger(submitterId) && submitterId > 0 && submitterId === reviewerId) {
    throw new Error('不能审批自己提交的模板');
  }
}

/** 回滚到某个历史版本：内容写回当前模板，并重新进入待审批 */
async function rollback(id, version, { createdBy = null } = {}) {
  const template = await noticeCenterDao.findTemplate(id);
  if (!template) throw new Error('模板不存在');
  if (typeof noticeCenterDao.findTemplateVersion !== 'function') throw new Error('当前环境不支持版本回滚');
  const snapshot = await noticeCenterDao.findTemplateVersion(id, version);
  if (!snapshot) throw new Error(`版本 ${version} 不存在`);
  const defs = Array.isArray(snapshot.variableDefs) ? snapshot.variableDefs : [];
  const updated = await noticeCenterDao.updateTemplate(template, {
    name: snapshot.name,
    language: snapshot.language || 'zh-CN',
    subject: snapshot.subject ?? null,
    body: snapshot.body,
    format: snapshot.format || 'text',
    variableDefs: defs,
    variables: defs.map(def => def.key),
    version: Number(template.version || 1) + 1,
    status: 'pending',
    publishedAt: null,
    submittedAt: new Date(),
    // 回滚等于重新走审批：旧的审批人和意见不能留在新版本上
    reviewedBy: null,
    reviewNote: null
  });
  await writeVersionSnapshot(updated, createdBy);
  return updated.get({ plain: true });
}

async function findForEvent(eventCode, channel, language = 'zh-CN') {
  const template = await noticeCenterDao.findEnabledTemplate(eventCode, channel, language);
  if (!template) return null;
  const variableDefs = Array.isArray(template.variableDefs) ? template.variableDefs : [];
  return {
    subject: template.subject,
    body: template.body,
    format: ['markdown', 'html'].includes(template.format) ? template.format : 'text',
    variableDefs,
    variables: variableDefs.length
      ? variableDefs.map(def => def.key)
      : Array.isArray(template.variables)
        ? template.variables
        : []
  };
}

export {
  extractVariables,
  escapeHtml,
  renderTemplate,
  renderHtml,
  renderMarkdown,
  renderMarkdownBody,
  normalizeVariableDefs,
  variableDefsFromVariables,
  analyzeTemplate,
  list,
  create,
  update,
  remove,
  listVersions,
  submit,
  publish,
  reject,
  rollback,
  findForEvent
};

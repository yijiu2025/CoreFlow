/**
 * 藏宝阁条目导出服务（Markdown / JSON）
 *
 * 目标：把一条资源完整、干净地分享给「人」或「其他 AI」。
 *   · Markdown：按积木类型生成可读文档，标题层级清晰；图片默认内嵌 base64（data URI），
 *     其它文件给出可访问链接；不内嵌视频/大文件，避免导出体积失控；
 *   · JSON：结构化 bundle（条目元数据 + 积木数据 + 文件清单 + 可选图片 dataUrl），
 *     适合程序/AI 精确消费；
 *   · 内嵌图片有单张上限（4MB）与总量上限（20MB），超限自动回落为链接并在文档里注明。
 *
 * 权限判据不在这里：调用方先经 `itemService.loadReadable`（登录导出）或分享/审核
 * service 校验令牌后，再传条目行调用 `buildItemExport`。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import fs from 'node:fs';
import { createLogger } from '../../../framework/support/log/index.js';
import fileDao from '../dao/file.dao.js';
import reviewDao from '../dao/review.dao.js';
import storageService from './storage.service.js';
import itemService from './item.service.js';

const log = createLogger('app.vault.export');

/** 单张图片内嵌上限 */
const EMBED_IMAGE_MAX_BYTES = 4 * 1024 * 1024;
/** 全部图片内嵌总上限 */
const EMBED_TOTAL_MAX_BYTES = 20 * 1024 * 1024;

const EMBED_IMAGE_MIME = /^image\/(png|jpeg|jpg|webp|gif|avif|svg\+xml)$/i;

/** 可见性中文标签 */
const VISIBILITY_LABEL = { public: '公开（登录用户可读）', vip_only: 'VIP 可见', admin_only: '仅管理员可见' };

/**
 * 文件大小格式化
 * @param {number} bytes 字节数
 * @returns {string} 可读大小
 */
function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * 转成 URL 安全的绝对地址
 * @param {string} baseUrl 站点根（如 https://example.com）
 * @param {string} path 以 / 开头的路径
 * @returns {string} 绝对地址（baseUrl 为空时返回 path）
 */
function absoluteUrl(baseUrl, path) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  if (!base) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * 生成安全的文件名
 * @param {string} title 标题
 * @param {string} ext 扩展名（含点）
 * @returns {string} 文件名
 */
function safeFileName(title, ext) {
  const cleaned = String(title || 'vault-item')
    .replace(/[\\/:*?"<>|\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${cleaned || 'vault-item'}${ext}`;
}

/**
 * Markdown 表格单元格转义
 * @param {unknown} value 原始值
 * @returns {string} 安全单元格文本
 */
function cell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, '<br>')
    .trim();
}

/**
 * 生成代码围栏（避让代码里已有的反引号）
 * @param {string} code 代码内容
 * @param {string} [lang] 语言
 * @returns {string} markdown 围栏块
 */
function fence(code, lang = '') {
  const text = String(code ?? '');
  const longest = Math.max(0, ...(text.match(/`+/g) || ['']).map(run => run.length));
  const marks = '`'.repeat(Math.max(3, longest + 1));
  return `${marks}${lang}\n${text.replace(/\n+$/, '')}\n${marks}`;
}

/**
 * 读取某条目的文件行并建立 (role,index) 索引
 *
 * @param {object} item 条目详情视图（含 id / publicId）
 * @param {boolean} embedImages 是否内嵌图片
 * @returns {Promise<{files: Array<object>, byKey: Map<string, object>, embeddedBytes: number}>} 文件上下文
 */
async function buildFileContext(item, embedImages) {
  let rows;
  try {
    rows = await fileDao.findByItemId(item.id);
  } catch (err) {
    log.warn(`读取条目文件失败 publicId=${item.publicId}: ${err?.message}`);
    return { files: [], byKey: new Map(), embeddedBytes: 0 };
  }
  const indexByRole = new Map();
  const files = [];
  const byKey = new Map();
  let embeddedBytes = 0;

  for (const row of rows) {
    const role = String(row.role || '');
    const index = indexByRole.get(role) || 0;
    indexByRole.set(role, index + 1);
    const view = itemService.toFileView(row, item.publicId, index);
    let dataUrl = '';
    if (
      embedImages &&
      EMBED_IMAGE_MIME.test(String(row.mime || '')) &&
      Number(row.size || 0) <= EMBED_IMAGE_MAX_BYTES
    ) {
      if (embeddedBytes + Number(row.size || 0) <= EMBED_TOTAL_MAX_BYTES) {
        try {
          const abs = storageService.read(row.storagePath);
          if (fs.existsSync(abs)) {
            const buffer = await fs.promises.readFile(abs);
            dataUrl = `data:${row.mime};base64,${buffer.toString('base64')}`;
            embeddedBytes += buffer.length;
          }
        } catch (err) {
          log.warn(`内嵌图片失败 ${item.publicId}/${role}#${index}: ${err?.message}`);
        }
      } else {
        log.warn(`图片内嵌总量超限，回落为链接 ${item.publicId}/${role}#${index}`);
      }
    }
    const merged = { ...view, storagePath: row.storagePath, dataUrl };
    files.push(merged);
    byKey.set(`${role}#${index}`, merged);
  }
  return { files, byKey, embeddedBytes };
}

/**
 * 图片 Markdown 表达（优先 dataUrl）
 * @param {object} file 文件视图
 * @param {string} url 可访问链接
 * @returns {string} markdown
 */
function imageMd(file, url) {
  const name = String(file.name || `${file.role}-${(file.index ?? 0) + 1}`)
    .replaceAll('[', '')
    .replaceAll(']', '');
  const src = file.dataUrl || url;
  return `![${name}](${src})`;
}

/**
 * 通用 key/value 统计行（兼容数组与对象）
 * @param {Record<string, unknown>} other 积木数据
 * @returns {string} markdown 列表
 */
function genericJsonMd(other) {
  return fence(JSON.stringify(other ?? {}, null, 2), 'json');
}

/**
 * 序列化单个积木为 Markdown
 *
 * @param {object} block 积木视图 {code,name,other,files}
 * @param {object} ctx 导出上下文
 * @returns {string} markdown 片段（空串表示跳过）
 */
function serializeBlock(block, ctx) {
  const { other = {}, code } = block || {};
  const { fileCtx, urlOf } = ctx;
  const title = String(block?.name || code || '');
  const section = body => (body && body.trim() ? `## ${title}\n\n${body.trim()}\n` : '');
  const allFiles = fileCtx.files;

  switch (code) {
    case 'content-head':
      return '';

    case 'markdown-block': {
      const docs = Array.isArray(other.documents) ? other.documents : [];
      const parts = [];
      for (const doc of docs) {
        const docTitle = String(doc?.title || '').trim();
        const content = String(doc?.content || '').trim();
        if (!docTitle && !content) continue;
        if (docTitle) parts.push(`### ${docTitle}\n\n${content}`);
        else if (content) parts.push(content);
      }
      if (!parts.length && typeof other.content === 'string' && other.content.trim()) {
        parts.push(other.content.trim());
      }
      return parts.length ? section(parts.join('\n\n')) : '';
    }

    case 'prompt-block': {
      const items = Array.isArray(other.items) ? other.items : [];
      const parts = items
        .filter(entry => entry && (entry.title || entry.prompt))
        .map(entry => {
          const lines = [];
          if (entry.title) lines.push(`### ${entry.title}`);
          if (entry.hint) lines.push(`> ${entry.hint}`);
          if (entry.prompt) lines.push(fence(entry.prompt, 'text'));
          return lines.join('\n\n');
        });
      return parts.length ? section(parts.join('\n\n')) : '';
    }

    case 'media-block': {
      const mediaFiles = allFiles.filter(file => String(file.role || '').startsWith('media-'));
      const images = mediaFiles.filter(file => String(file.mime || '').startsWith('image/'));
      const videos = mediaFiles.filter(file => String(file.mime || '').startsWith('video/'));
      const htmls = mediaFiles.filter(file => String(file.mime || '') === 'text/html');
      const parts = [];
      if (images.length) {
        parts.push(images.map(file => imageMd(file, urlOf(file))).join('\n\n'));
      }
      if (videos.length) {
        parts.push(
          videos
            .map(file => `- 视频：[${file.name || '视频'}](${urlOf(file)})（${file.mime}，${formatSize(file.size)}）`)
            .join('\n')
        );
      }
      if (htmls.length) {
        parts.push(
          htmls
            .map(file => {
              const base = urlOf(file);
              const sep = base.includes('?') ? '&' : '?';
              return `- HTML 演示：[${file.name || '交互演示'}](${base}${sep}inline=1)（${formatSize(file.size)}）`;
            })
            .join('\n')
        );
      }
      return parts.length ? section(parts.join('\n\n')) : '';
    }

    case 'file-block': {
      if (!allFiles.length) return '';
      const lines = allFiles.map(file => {
        const label = file.name || `${file.role}-${(file.index ?? 0) + 1}`;
        return `- [${label}](${urlOf(file)})（${file.mime}，${formatSize(file.size)}，role=${file.role}）`;
      });
      return section(lines.join('\n'));
    }

    case 'workflow-block': {
      const stages = Array.isArray(other.stages) ? other.stages : [];
      const head = [other.title ? `**${other.title}**` : '', other.subtitle || ''].filter(Boolean).join('\n\n');
      const body = stages
        .map((stage, index) => {
          const no = stage.no || String(index + 1);
          const lines = [`### ${no}. ${stage.name || `阶段 ${index + 1}`}`];
          if (stage.tool) lines.push(`- 使用工具：${stage.tool}`);
          if (stage.description) lines.push(`- 做什么：${stage.description}`);
          if (stage.output) lines.push(`- 阶段产出：${stage.output}`);
          if (stage.hint) lines.push(`- 要点：${stage.hint}`);
          return lines.join('\n');
        })
        .join('\n\n');
      const note = other.note ? `\n\n> ${other.note}` : '';
      const merged = [head, body, note].filter(Boolean).join('\n\n');
      return merged ? section(merged) : '';
    }

    case 'crew-block': {
      const roles = Array.isArray(other.roles) ? other.roles : [];
      const head = [other.title ? `**${other.title}**` : '', other.intro || ''].filter(Boolean).join('\n\n');
      const body = roles
        .map(member => {
          const lines = [`### ${member.role || '角色'}${member.agent ? ` · ${member.agent}` : ''}`];
          if (member.responsibility) lines.push(`- 负责：${member.responsibility}`);
          if (member.strength) lines.push(`- 强项：${member.strength}`);
          if (member.tip) lines.push(`- 建议：${member.tip}`);
          return lines.join('\n');
        })
        .join('\n\n');
      const note = other.note ? `\n\n> ${other.note}` : '';
      const merged = [head, body, note].filter(Boolean).join('\n\n');
      return merged ? section(merged) : '';
    }

    case 'storyboard-block': {
      const shots = Array.isArray(other.shots) ? other.shots : [];
      const meta = [];
      if (other.duration) meta.push(`- 总时长：${other.duration}`);
      if (other.ratio) meta.push(`- 画幅：${other.ratio}`);
      const body = shots
        .map((shot, index) => {
          const heading = `### 镜头 ${shot.no || index + 1}${shot.scene ? `｜${shot.scene}` : ''}${shot.time ? `（${shot.time}）` : ''}`;
          const lines = [heading];
          if (shot.visual) lines.push(`- 画面：${shot.visual}`);
          if (shot.narration) lines.push(`- 旁白：${shot.narration}`);
          if (shot.onscreen) lines.push(`- 字幕/花字：${shot.onscreen}`);
          if (shot.note) lines.push(`- 备注：${shot.note}`);
          return lines.join('\n');
        })
        .join('\n\n');
      const head = [other.title ? `**${other.title}**` : '', meta.join('\n')].filter(Boolean).join('\n\n');
      const note = other.note ? `\n\n> ${other.note}` : '';
      const merged = [head, body, note].filter(Boolean).join('\n\n');
      return merged ? section(merged) : '';
    }

    case 'scorecard-block': {
      const items = Array.isArray(other.items) ? other.items : [];
      const head = [other.title ? `**${other.title}**` : '', other.verdict ? `> 结论：${other.verdict}` : '']
        .filter(Boolean)
        .join('\n\n');
      const table = items.length
        ? [
            '| 维度 | 得分 | 满分 | 权重 | 评语 |',
            '| --- | --- | --- | --- | --- |',
            ...items.map(
              row =>
                `| ${cell(row.dimension)} | ${cell(row.score)} | ${cell(row.fullScore)} | ${cell(row.weight)} | ${cell(row.comment)} |`
            )
          ].join('\n')
        : '';
      const summary = other.summary ? `\n\n**总评：** ${other.summary}` : '';
      const merged = [head, table, summary].filter(Boolean).join('\n\n');
      return merged ? section(merged) : '';
    }

    case 'principles-block': {
      const items = Array.isArray(other.principles) ? other.principles : [];
      const head = [other.title ? `**${other.title}**` : '', other.subtitle || ''].filter(Boolean).join('\n\n');
      const body = items
        .map((item, index) => {
          const lines = [`### ${item.no || index + 1}. ${item.title || '原则'}`];
          if (item.rule) lines.push(`- 规则：${item.rule}`);
          if (item.why) lines.push(`- 为什么：${item.why}`);
          if (item.example) lines.push(`- 正例：${item.example}`);
          if (item.antiPattern) lines.push(`- 反例：${item.antiPattern}`);
          return lines.join('\n');
        })
        .join('\n\n');
      const note = other.note ? `\n\n> ${other.note}` : '';
      const merged = [head, body, note].filter(Boolean).join('\n\n');
      return merged ? section(merged) : '';
    }

    case 'steps-block': {
      const steps = Array.isArray(other.steps) ? other.steps : [];
      if (!steps.length) return '';
      const body = steps
        .map((step, index) => {
          const lines = [`${index + 1}. **${step.title || `步骤 ${index + 1}`}**`];
          if (step.description) lines.push(`   ${step.description}`);
          if (step.command) lines.push(`\n   ${fence(step.command, '').replace(/\n/g, '\n   ')}`);
          if (step.note) lines.push(`   > ${step.note}`);
          return lines.join('\n');
        })
        .join('\n\n');
      return section(body);
    }

    case 'compare-block': {
      const columns = Array.isArray(other.columns) ? other.columns : [];
      const rows = Array.isArray(other.rows) ? other.rows : [];
      const parts = [];
      if (columns.length && rows.length) {
        const headers = columns.map(col => cell(`${col.title || ''}${col.note ? `（${col.note}）` : ''}`));
        const table = [
          `| 维度 | ${headers.join(' | ')} |`,
          `| --- | ${columns.map(() => '---').join(' | ')} |`,
          ...rows.map(
            row =>
              `| ${cell(row.label)} | ${cell(row.cell1)} | ${cell(row.cell2)} |${columns.length >= 3 ? ` ${cell(row.cell3)} |` : ''}`
          )
        ].join('\n');
        parts.push(table);
      }
      if (other.summary) parts.push(`> 结论：${other.summary}`);
      return parts.length ? section(parts.join('\n\n')) : '';
    }

    case 'props-table': {
      const rows = Array.isArray(other.rows) ? other.rows : [];
      if (!rows.length) return '';
      const table = [
        '| 分组 | 属性 | 类型 | 默认值 | 必填 | 说明 |',
        '| --- | --- | --- | --- | --- | --- |',
        ...rows.map(
          row =>
            `| ${cell(row.group)} | ${cell(row.name)} | ${cell(row.type)} | ${cell(row.default)} | ${cell(row.required)} | ${cell(row.description)} |`
        )
      ].join('\n');
      return section(table);
    }

    case 'design-tokens': {
      const parts = [];
      const tableOf = (key, headers, mapper) => {
        const list = Array.isArray(other[key]) ? other[key] : [];
        if (!list.length) return '';
        return [
          `### ${key}`,
          '',
          `| ${headers.join(' | ')} |`,
          `| ${headers.map(() => '---').join(' | ')} |`,
          ...list.map(row => `| ${mapper(row).map(cell).join(' | ')} |`)
        ].join('\n');
      };
      parts.push(tableOf('colors', ['名称', '值', '角色', '说明'], row => [row.name, row.value, row.role, row.note]));
      parts.push(
        tableOf('typography', ['名称', '字号', '字重', '行高', '说明'], row => [
          row.name,
          row.size,
          row.weight,
          row.lineHeight,
          row.note
        ])
      );
      parts.push(tableOf('spacing', ['名称', '值', '说明'], row => [row.name, row.value, row.note]));
      parts.push(tableOf('radii', ['名称', '值'], row => [row.name, row.value]));
      parts.push(tableOf('shadows', ['名称', '值'], row => [row.name, row.value]));
      return parts.filter(Boolean).length ? section(parts.filter(Boolean).join('\n\n')) : '';
    }

    case 'links-block': {
      const links = Array.isArray(other.links) ? other.links : [];
      if (!links.length) return '';
      const body = links
        .map(link => {
          const label = link.title || link.url || '链接';
          const desc = link.description ? ` — ${link.description}` : '';
          const tag = link.tag ? ` \`${link.tag}\`` : '';
          return `- [${label}](${link.url || '#'})${desc}${tag}`;
        })
        .join('\n');
      return section(body);
    }

    case 'faq-block': {
      const items = Array.isArray(other.items) ? other.items : [];
      if (!items.length) return '';
      const body = items
        .map(entry => `### ${entry.question || '问题'}\n\n${String(entry.answer || '').trim()}`)
        .join('\n\n');
      return section(body);
    }

    case 'changelog-block': {
      const entries = Array.isArray(other.entries) ? other.entries : [];
      if (!entries.length) return '';
      const body = entries
        .map(entry => {
          const lines = [
            `### ${entry.version || ''}${entry.date ? ` · ${entry.date}` : ''}${entry.type ? `（${entry.type}）` : ''}`
          ];
          if (entry.changes) lines.push(String(entry.changes).trim());
          if (entry.note) lines.push(`> ${entry.note}`);
          return lines.join('\n\n');
        })
        .join('\n\n');
      return section(body);
    }

    case 'code-block': {
      const files = Array.isArray(other.files) ? other.files : [];
      if (!files.length) return '';
      const body = files
        .map(entry => {
          const lines = [];
          if (entry.name) lines.push(`### ${entry.name}`);
          if (entry.note) lines.push(`> ${entry.note}`);
          lines.push(fence(entry.code || '', entry.language || ''));
          return lines.join('\n\n');
        })
        .join('\n\n');
      return section(body);
    }

    case 'diff-block': {
      const parts = [];
      if (other.title) parts.push(`**${other.title}**`);
      if (other.note) parts.push(`> ${other.note}`);
      const lang = other.language || '';
      const beforeLabel = other.beforeLabel || '修改前';
      const afterLabel = other.afterLabel || '修改后';
      if (other.before) parts.push(`### ${beforeLabel}\n\n${fence(other.before, lang)}`);
      if (other.after) parts.push(`### ${afterLabel}\n\n${fence(other.after, lang)}`);
      return parts.length ? section(parts.join('\n\n')) : '';
    }

    case 'motion-block': {
      const entries = [
        ['名称', other.name],
        ['时长', other.duration],
        ['延迟', other.delay],
        ['缓动', other.easing],
        ['触发', other.trigger],
        ['变换', other.transform],
        ['减弱动效', other.reducedMotion],
        ['备注', other.note]
      ].filter(([, value]) => value);
      if (!entries.length) return '';
      return section(entries.map(([label, value]) => `- **${label}：** ${value}`).join('\n'));
    }

    case 'checklist-block': {
      const groups = Array.isArray(other.groups) ? other.groups : [];
      if (!groups.length && !other.title) return '';
      const parts = [];
      if (other.title) parts.push(`**${other.title}**`);
      for (const group of groups) {
        const lines = [];
        if (group.title) lines.push(`### ${group.title}`);
        const rawItems = String(group.items ?? '')
          .split(/\r?\n/)
          .map(line => line.trim())
          .filter(Boolean);
        for (const rawLine of rawItems) {
          const cleaned = rawLine.replace(/^[-*+]\s+/, '').trim();
          const checked = /^\[[xX]\]\s*/.test(cleaned);
          const text = cleaned.replace(/^\[[ xX]\]\s*/, '').trim();
          if (!text) continue;
          lines.push(`- [${checked ? 'x' : ' '}] ${text}`);
        }
        parts.push(lines.join('\n'));
      }
      return parts.filter(Boolean).length ? section(parts.filter(Boolean).join('\n\n')) : '';
    }

    case 'layout-structure': {
      const parts = [];
      if (other.title) parts.push(`**${other.title}**`);
      if (other.useCase) parts.push(`- 适用场景：${other.useCase}`);
      if (Array.isArray(other.tech) && other.tech.length) parts.push(`- 技术栈：${other.tech.join('、')}`);
      const breakpoints = Array.isArray(other.breakpoints) ? other.breakpoints : [];
      for (const bp of breakpoints) {
        const lines = [`### ${bp.label || bp.id || '断点'}`];
        const range = [bp.minWidth, bp.maxWidth].filter(Boolean).join(' ~ ');
        if (range) lines.push(`- 宽度：${range}`);
        if (bp.columns) lines.push(`- 列：${bp.columns}`);
        if (bp.note) lines.push(`- 说明：${bp.note}`);
        if (bp.areas) lines.push(fence(bp.areas, 'text'));
        parts.push(lines.join('\n'));
      }
      const regions = Array.isArray(other.regions) ? other.regions : [];
      if (regions.length) {
        parts.push(
          [
            '### 区域说明',
            '',
            '| 区域 | 类型 | 说明 |',
            '| --- | --- | --- |',
            ...regions.map(r => `| ${cell(r.label || r.id)} | ${cell(r.kind)} | ${cell(r.note)} |`)
          ].join('\n')
        );
      }
      return parts.length ? section(parts.join('\n\n')) : '';
    }

    default: {
      const hasOther = other && Object.keys(other).length > 0;
      if (!hasOther) return '';
      return section(genericJsonMd(other));
    }
  }
}

/**
 * 把条目详情组装成导出结果
 *
 * @param {object} params 参数
 * @param {object} params.item 条目详情视图（`buildItemDetail().item`）
 * @param {object} params.row 条目 DB 行（需含 id）
 * @param {'md'|'json'} [params.format] 格式
 * @param {boolean} [params.embedImages] 是否内嵌图片（默认 true）
 * @param {string} [params.baseUrl] 站点根（用于拼文件绝对链接）
 * @param {(file: object) => string} [params.fileUrlBuilder] 自定义文件 URL（分享页用）
 * @returns {Promise<{format: string, filename: string, mime: string, content: string, size: number, embedImages: boolean}>} 导出结果
 */
async function buildItemExport({ item, row, format = 'md', embedImages = true, baseUrl = '', fileUrlBuilder = null }) {
  const fmt = format === 'json' ? 'json' : 'md';
  const useEmbed = embedImages !== false;
  const fileCtx = await buildFileContext({ ...item, id: row.id }, useEmbed);
  const urlOf = file =>
    fileUrlBuilder
      ? fileUrlBuilder(file)
      : absoluteUrl(
          baseUrl,
          `/api/vault/v1/items/${encodeURIComponent(item.publicId)}/files/${encodeURIComponent(file.role)}${file.index > 0 ? `?i=${file.index}` : ''}`
        );

  if (fmt === 'json') {
    const payload = {
      schema: 'vault-item-export/v1',
      exportedAt: new Date().toISOString(),
      item: {
        publicId: item.publicId,
        title: item.title,
        summary: item.summary || '',
        tags: item.tags || [],
        visibility: item.visibility,
        templateId: item.templateId ?? null,
        collection: item.collection || null,
        coverType: item.coverType || '',
        coverPosition: item.coverPosition || '',
        createdAt: item.createdAt || null,
        updatedAt: item.updatedAt || null,
        blocks: (item.blocks || []).map(block => ({
          code: block.code,
          name: block.name,
          other: block.other || {},
          files: block.files || []
        })),
        files: fileCtx.files.map(file => {
          const entry = {
            role: file.role,
            index: file.index,
            name: file.name,
            mime: file.mime,
            size: file.size,
            width: file.width ?? null,
            height: file.height ?? null,
            url: urlOf(file)
          };
          if (file.dataUrl) entry.dataUrl = file.dataUrl;
          return entry;
        })
      }
    };
    const content = JSON.stringify(payload, null, 2);
    return {
      format: 'json',
      filename: safeFileName(item.title, '.json'),
      mime: 'application/json; charset=utf-8',
      content,
      size: Buffer.byteLength(content, 'utf8'),
      embedImages: useEmbed
    };
  }

  const lines = [`# ${item.title || '未命名条目'}`, ''];
  if (item.summary) lines.push(`> ${item.summary}`, '');
  const meta = [
    `- 资源 ID：\`${item.publicId}\``,
    `- 模板：${item.templateCode || item.templateId || '未绑定'}`,
    item.collection?.name ? `- 集合：${item.collection.name}` : '',
    item.tags?.length ? `- 标签：${item.tags.map(tag => `\`${tag}\``).join(' ')}` : '',
    `- 可见性：${VISIBILITY_LABEL[item.visibility] || item.visibility || '未知'}`,
    item.updatedAt ? `- 更新时间：${new Date(item.updatedAt).toISOString()}` : ''
  ].filter(Boolean);
  lines.push(...meta, '', '---', '');

  const ctx = { fileCtx, item, urlOf };
  for (const block of item.blocks || []) {
    const md = serializeBlock(block, ctx);
    if (md) lines.push(md.trim(), '');
  }
  const content = `${lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()}\n`;
  return {
    format: 'md',
    filename: safeFileName(item.title, '.md'),
    mime: 'text/markdown; charset=utf-8',
    content,
    size: Buffer.byteLength(content, 'utf8'),
    embedImages: useEmbed
  };
}

/**
 * 登录态导出（先走当前会话的读权限判据）
 *
 * @param {object} params 参数
 * @param {number} params.viewerId 查看者 user.id
 * @param {string[]} params.roles 会话角色
 * @param {object} params.permissions 会话权限
 * @param {string} params.publicId 条目对外标识
 * @param {'md'|'json'} [params.format] 格式
 * @param {boolean} [params.embedImages] 是否内嵌图片
 * @param {string} [params.baseUrl] 站点根
 * @returns {Promise<object>} 导出结果
 */
async function exportItem({
  viewerId,
  roles = [],
  permissions,
  publicId,
  format = 'md',
  embedImages = true,
  baseUrl = ''
}) {
  const row = await itemService.loadReadable({ viewerId, roles, publicId });
  const detail = await itemService.buildItemDetail(row, { viewerId, roles, permissions });
  const templates = await reviewDao.findTemplatesByIds([row.templateId]);
  const template = templates.get(Number(row.templateId));
  const item = { ...detail.item, templateCode: template?.code || '' };
  return buildItemExport({ item, row, format, embedImages, baseUrl });
}

const exportService = { buildItemExport, exportItem, EMBED_IMAGE_MAX_BYTES, EMBED_TOTAL_MAX_BYTES };

export { buildItemExport, exportItem, EMBED_IMAGE_MAX_BYTES, EMBED_TOTAL_MAX_BYTES, formatSize };
export default exportService;

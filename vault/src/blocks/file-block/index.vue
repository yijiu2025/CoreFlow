<script setup lang="ts">
/**
 * 文件积木 · 纯展示组件
 *
 * 职责只有三件事：用表格列出条目下的全部文件、提供下载、按权限删除。
 * 不读 config、不按 role 过滤、不请求接口、不拼地址 —— role 完全由积木 `fileSlots` 定义，
 * 展示层原样显示（不做全局中文映射、不维护 role 闭集）。
 *
 *   · 文件清单 = ctx.item.value.files（服务端按顺序排好）
 *   · 下载 = file.url（服务端生成，同源带 Cookie）
 *   · 删除 = ctx.removeFile(`${role}#${index}`)（服务端已判权：权限码 + 归属）
 *   · 删除按钮 = item.permissions.owned && hasPermission('vault:item:delete') && !previewMode
 *
 * 组件不感知「预览」：预览上下文（buildBlockPreviewContext / buildTemplatePreviewContext）
 * 用与详情页同构的 ItemViewContext（JSON 样例数据填充）直接驱动本组件真实渲染。
 *
 * @author yijiu2025
 * @since 2026-12-14（重构 2026-12-15：表格国际审美）
 */
import { computed } from 'vue';
import type { ItemViewContext } from '@/theme/views/item';
import { VAULT_PERMISSION } from '@/utils/permission';

const props = defineProps<{
  /** 条目上下文（详情页 / 预览上下文统一注入） */
  ctx: ItemViewContext;
  /** 模板槽位 config（预留；文件积木不读配置） */
  config?: Record<string, unknown>;
}>();

type Tone = 'doc' | 'image' | 'video' | 'audio' | 'archive' | 'other';

interface FileRow {
  key: string;
  role: string;
  index: number;
  name: string;
  ext: string;
  mime: string;
  size: number;
  sizeLabel: string;
  typeLabel: string;
  timeLabel: string;
  url: string;
  tone: Tone;
}

/** 扩展名（展示用；服务端嗅探的 mime 才是类型真相源） */
function extOf(name: string, mime: string): string {
  const dot = String(name || '').lastIndexOf('.');
  if (dot > 0 && dot < String(name).length - 1)
    return String(name)
      .slice(dot + 1)
      .toLowerCase();
  const fromMime = String(mime || '').split('/')[1] || '';
  return fromMime.slice(0, 4);
}

/** 类型列文案：优先可读 MIME（去参数、去厂商前缀），兜底扩展名 */
function typeLabelOf(_name: string, mime: string, ext: string): string {
  const raw = String(mime || '')
    .split(';')[0]
    .trim();
  if (!raw) return ext ? ext.toUpperCase() : 'FILE';
  const parts = raw.split('/');
  const sub = (parts[1] || raw).replace(/^vnd\./, '').replace(/^x-/, '');
  const alias: Record<string, string> = {
    pdf: 'PDF',
    markdown: 'Markdown',
    plain: 'TXT',
    msword: 'Word',
    'openxmlformats-officedocument.wordprocessingml.document': 'Word',
    'openxmlformats-officedocument.spreadsheetml.sheet': 'Excel',
    'openxmlformats-officedocument.presentationml.presentation': 'PPT',
    zip: 'ZIP',
    'x-zip-compressed': 'ZIP',
    'x-7z-compressed': '7Z',
    png: 'PNG',
    jpeg: 'JPG',
    webp: 'WEBP',
    gif: 'GIF',
    svg: 'SVG',
    mp4: 'MP4',
    webm: 'WEBM',
    mp3: 'MP3',
    wav: 'WAV',
    json: 'JSON',
    octetstream: ext.toUpperCase() || '二进制'
  };
  const cleaned = alias[sub] || sub.toUpperCase();
  return cleaned || ext.toUpperCase() || 'FILE';
}

/** 类型调色板：按扩展名归入 6 类，用语义色变量，不硬编码颜色 */
function toneOf(ext: string, mime: string): Tone {
  const e = String(ext || '').toLowerCase();
  const m = String(mime || '').toLowerCase();
  if (
    ['pdf', 'md', 'txt', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'rtf'].includes(e) ||
    m.includes('pdf') ||
    m.startsWith('text/')
  )
    return 'doc';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif'].includes(e) || m.startsWith('image/')) return 'image';
  if (['mp4', 'webm', 'mov', 'mkv'].includes(e) || m.startsWith('video/')) return 'video';
  if (['mp3', 'wav', 'flac', 'aac', 'ogg'].includes(e) || m.startsWith('audio/')) return 'audio';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(e) || m.includes('zip')) return 'archive';
  return 'other';
}

/** 体积文案 */
function sizeLabel(size: number): string {
  const n = Number(size) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** 时间文案：上传/更新时间（服务端 row.updatedAt）；同年省略年份更清爽 */
function timeLabel(raw: unknown): string {
  const s = String(raw || '');
  if (!s) return '—';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  const y = d.getFullYear();
  const md = `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  return y === new Date().getFullYear() ? md : `${y}-${md}`;
}

/** 全部文件（不分组、不过滤，顺序即服务端顺序） */
const files = computed<FileRow[]>(() => {
  const raw = (props.ctx.item.value?.files ?? []) as unknown as Array<Record<string, unknown>>;
  return raw.map((f, i) => {
    const role = String(f.role || '');
    const index = Number.isFinite(Number(f.index)) ? Number(f.index) : i;
    const name = String(f.name || '未命名文件');
    const mime = String(f.mime || '');
    const ext = extOf(name, mime);
    const size = Number(f.size) || 0;
    return {
      key: `${role}#${index}`,
      role,
      index,
      name,
      ext,
      mime,
      size,
      sizeLabel: sizeLabel(size),
      typeLabel: typeLabelOf(name, mime, ext),
      timeLabel: timeLabel(f.updatedAt),
      url: String(f.url || ''),
      tone: toneOf(ext, mime)
    };
  });
});

/** 总大小 */
const totalSize = computed(() => files.value.reduce((sum, f) => sum + f.size, 0));

/** 是否显示删除按钮（权限码 + 对象归属；预览创建者视角下照常显示，访客视角自然隐藏） */
const canDelete = computed(
  () =>
    Boolean(props.ctx.item.value?.permissions?.owned) &&
    props.ctx.hasPermission(VAULT_PERMISSION.ITEM_DELETE) &&
    !props.ctx.previewMode.value
);
const removingKey = computed(() => props.ctx.removingKey.value ?? '');

async function onDelete(row: FileRow): Promise<void> {
  if (!canDelete.value || removingKey.value) return;
  await props.ctx.removeFile(row.key);
}
</script>

<template>
  <section class="fb">
    <header class="fb__head">
      <div class="fb__heading">
        <span class="fb__mark" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <path d="M14 2v6h6" />
            <path d="M8 13h8M8 17h5" />
          </svg>
        </span>
        <div class="fb__heading-text">
          <h3 class="fb__title">相关文件</h3>
          <p class="fb__sub">
            <span class="fb__count">{{ files.length }}</span> 个文件
            <i class="fb__sep" aria-hidden="true"></i>
            {{ sizeLabel(totalSize) }}
          </p>
        </div>
      </div>
    </header>

    <p v-if="!files.length" class="fb__empty">暂无文件</p>

    <div v-else class="fb__tablewrap">
      <table class="fb__table">
        <thead>
          <tr>
            <th class="fb__col-name">文件名</th>
            <th class="fb__col-role">角色</th>
            <th class="fb__col-time">修改时间</th>
            <th class="fb__col-size">大小</th>
            <th class="fb__col-type">类型</th>
            <th class="fb__col-actions">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in files" :key="row.key" class="fb__row">
            <td class="fb__col-name">
              <div class="fb__name-cell">
                <span class="fb__icon" :class="`fb__icon--${row.tone}`" :title="row.mime || row.ext">{{
                  row.ext || 'FILE'
                }}</span>
                <span class="fb__name" :title="row.name">{{ row.name }}</span>
              </div>
            </td>
            <td class="fb__col-role">
              <span v-if="row.role" class="fb__role">{{ row.role }}</span>
              <span v-else class="fb__dash">—</span>
            </td>
            <td class="fb__col-time">
              <span class="fb__num">{{ row.timeLabel }}</span>
            </td>
            <td class="fb__col-size">
              <span class="fb__num">{{ row.sizeLabel }}</span>
            </td>
            <td class="fb__col-type">
              <span class="fb__type">{{ row.typeLabel }}</span>
            </td>
            <td class="fb__col-actions">
              <div class="fb__actions">
                <a class="fb__action" :href="row.url || undefined" download :aria-label="`下载 ${row.name}`">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 3v12M7 10l5 5 5-5" />
                    <path d="M5 21h14" />
                  </svg>
                  <span>下载</span>
                </a>
                <button
                  v-if="canDelete"
                  class="fb__action fb__action--delete"
                  type="button"
                  :disabled="removingKey === row.key"
                  :aria-label="`删除 ${row.name}`"
                  @click="onDelete(row)"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
                    <path d="M10 11v5M14 11v5" />
                  </svg>
                  <span>{{ removingKey === row.key ? '删除中' : '删除' }}</span>
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
/* =========================================================================
 * 相关文件 · 文件积木（v2 重写）
 * 颜色一律走主题令牌 --mauth-*（浅色 / 深色自适应）；
 * 组件本身不带外框（详情页由 `section.panel.extrablock` 包一层、积木预览弹窗由
 * `section.panel.tpl-previewdialog__card` 包一层，两处外框一致：白底 / 边框 / 圆角 / 阴影），
 * 视觉重量集中在表格卡片上。
 * ========================================================================= */

.fb {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  padding: 18px 20px 16px;
  color: var(--mauth-text);
  font-size: 13px;
  line-height: 1.5;
}

/* ── 头部 ─────────────────────────────────────────────────────────── */
.fb__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.fb__heading {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.fb__mark {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--mauth-primary) 11%, var(--mauth-surface-3));
  color: color-mix(in srgb, var(--mauth-primary) 86%, var(--mauth-text));
}
.fb__mark svg {
  width: 19px;
  height: 19px;
}
.fb__heading-text {
  min-width: 0;
}
.fb__title {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -0.01em;
  line-height: 1.3;
  color: var(--mauth-text);
}
.fb__sub {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--mauth-text-mid);
  white-space: nowrap;
}
.fb__count {
  color: var(--mauth-text);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.fb__sep {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--mauth-text-faint);
}

/* ── 空态 ─────────────────────────────────────────────────────────── */
.fb__empty {
  margin: 0;
  padding: 30px 16px;
  border: 1px dashed var(--mauth-border-strong);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
  text-align: center;
  font-size: 12.5px;
  color: var(--mauth-text-mid);
}

/* ── 表格卡片 ─────────────────────────────────────────────────────── */
.fb__tablewrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
}
.fb__table {
  width: 100%;
  min-width: 660px;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
}
.fb__table th {
  padding: 10px 10px;
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--mauth-text-mid);
  background: var(--mauth-surface-3);
  border-bottom: 1px solid var(--mauth-border);
  white-space: nowrap;
}
.fb__table td {
  padding: 11px 10px;
  font-size: 12.5px;
  color: var(--mauth-text);
  border-bottom: 1px solid var(--mauth-border);
  vertical-align: middle;
  min-width: 0;
}
.fb__table tbody tr:last-child td {
  border-bottom: 0;
}
.fb__row {
  transition: background-color 0.15s;
}
.fb__row:hover td {
  background: color-mix(in srgb, var(--mauth-primary) 4%, var(--mauth-surface));
}

/* 列宽（fixed 布局下由表头决定） */
.fb__col-role {
  width: 88px;
}
.fb__col-time {
  width: 96px;
}
.fb__col-size {
  width: 82px;
  text-align: right !important;
}
.fb__col-type {
  width: 72px;
}
.fb__col-actions {
  width: 152px;
  text-align: right !important;
}
.fb__col-time,
.fb__col-size,
.fb__col-type,
.fb__col-actions {
  white-space: nowrap;
}

/* ── 文件名单元格 ─────────────────────────────────────────────────── */
.fb__name-cell {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.fb__icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 32px;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  background: var(--mauth-surface-3);
  color: var(--mauth-text-mid);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  overflow: hidden;
}
.fb__icon--doc {
  border-color: color-mix(in srgb, var(--mauth-primary) 22%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-primary) 9%, var(--mauth-surface));
  color: color-mix(in srgb, var(--mauth-primary) 84%, var(--mauth-text));
}
.fb__icon--image {
  border-color: color-mix(in srgb, var(--mauth-accent) 26%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-accent) 11%, var(--mauth-surface));
  color: color-mix(in srgb, var(--mauth-accent) 72%, var(--mauth-text));
}
.fb__icon--video,
.fb__icon--audio {
  border-color: color-mix(in srgb, var(--mauth-warn) 26%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-warn) 11%, var(--mauth-surface));
  color: color-mix(in srgb, var(--mauth-warn) 86%, var(--mauth-text));
}
.fb__name {
  min-width: 0;
  font-size: 13px;
  font-weight: 550;
  color: var(--mauth-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── 角色 / 数值 / 类型 ───────────────────────────────────────────── */
.fb__role {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 9px;
  border: 1px solid color-mix(in srgb, var(--mauth-primary) 16%, var(--mauth-border));
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-primary) 7%, var(--mauth-surface));
  color: color-mix(in srgb, var(--mauth-primary) 82%, var(--mauth-text));
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
}
.fb__dash {
  color: var(--mauth-text-mid);
}
.fb__num {
  font-size: 12px;
  color: var(--mauth-text-mid);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.fb__type {
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.03em;
  color: var(--mauth-text-mid);
  white-space: nowrap;
}

/* ── 操作按钮 ─────────────────────────────────────────────────────── */
.fb__actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}
.fb__action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: 8px;
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 0.15s,
    border-color 0.15s,
    color 0.15s,
    opacity 0.15s;
}
.fb__action svg {
  width: 13px;
  height: 13px;
}
.fb__action:hover {
  border-color: color-mix(in srgb, var(--mauth-primary) 36%, var(--mauth-border-strong));
  background: color-mix(in srgb, var(--mauth-primary) 7%, var(--mauth-surface));
  color: color-mix(in srgb, var(--mauth-primary) 86%, var(--mauth-text));
}
.fb__action:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.fb__action--delete:hover {
  border-color: color-mix(in srgb, var(--mauth-danger) 42%, var(--mauth-border-strong));
  background: color-mix(in srgb, var(--mauth-danger) 8%, var(--mauth-surface));
  color: color-mix(in srgb, var(--mauth-danger) 82%, var(--mauth-text));
}

/* ── 响应式 ───────────────────────────────────────────────────────── */
@media (max-width: 640px) {
  .fb {
    padding: 16px 14px 12px;
  }
  .fb__col-role,
  .fb__col-time {
    display: none;
  }
  .fb__col-size {
    width: 84px;
  }
  .fb__col-type {
    width: 68px;
  }
  .fb__col-actions {
    width: 84px;
  }
  .fb__table {
    min-width: 420px;
  }
  .fb__action {
    width: 34px;
    padding: 0;
  }
  .fb__action span {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .fb__row,
  .fb__action {
    transition-duration: 0.01ms !important;
  }
}
</style>

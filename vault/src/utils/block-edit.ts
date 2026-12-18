/**
 * 积木编辑区 · 选文件后自动识别文件信息（纯函数）
 *
 * 只从浏览器 `File` 与已落库 `VaultFile` 推导展示文案：
 * 名称 / 大小 / 类型（MIME 或扩展名）/ 修改时间。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { formatBytes, formatDateTime } from '@/utils/format';

/** role 命名规则（与后端 block.service.js / item.service.js 同口径） */
const ROLE_PATTERN = /^[\u4e00-\u9fa5A-Za-z0-9_-]{1,32}$/;

/** 自动识别结果 */
export interface PickedFileInfo {
  name: string;
  sizeText: string;
  typeText: string;
  modifiedText: string;
}

/**
 * 取扩展名（小写，不带点）
 * @param name 文件名
 * @returns 扩展名；没有则空串
 */
export function extOfFileName(name: string): string {
  const raw = String(name || '');
  const dot = raw.lastIndexOf('.');
  if (dot <= 0 || dot >= raw.length - 1) return '';
  return raw.slice(dot + 1).toLowerCase();
}

/**
 * 文件类型文案：优先 MIME（常见类型翻成友好名），其次扩展名大写
 *
 * @param mime 服务端/浏览器给的 MIME
 * @param name 文件名（用于兜底扩展名）
 * @returns 形如 `PNG 图片` / `PDF 文档` / `ZIP`
 */
export function fileTypeText(mime: string, name = ''): string {
  const raw = String(mime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const friendly: Record<string, string> = {
    'image/png': 'PNG 图片',
    'image/jpeg': 'JPG 图片',
    'image/webp': 'WebP 图片',
    'image/gif': 'GIF 图片',
    'image/svg+xml': 'SVG 图片',
    'image/avif': 'AVIF 图片',
    'application/pdf': 'PDF 文档',
    'application/json': 'JSON 数据',
    'application/zip': 'ZIP 压缩包',
    'application/x-zip-compressed': 'ZIP 压缩包',
    'text/plain': '纯文本',
    'text/markdown': 'Markdown 文档',
    'text/html': 'HTML 网页',
    'video/mp4': 'MP4 视频',
    'video/webm': 'WebM 视频',
    'audio/mpeg': 'MP3 音频',
    'audio/wav': 'WAV 音频',
    'model/gltf-binary': 'GLB 模型'
  };
  if (raw && friendly[raw]) return friendly[raw];
  if (raw) return raw;
  const ext = extOfFileName(name);
  return ext ? ext.toUpperCase() : '未知类型';
}

/**
 * 从浏览器 `File` 自动识别名称 / 大小 / 类型 / 修改时间
 *
 * @param file 用户选择的文件
 * @returns 自动识别的展示字段
 */
export function describePickedFile(file: File): PickedFileInfo {
  const modifiedMs = Number(file.lastModified);
  const modifiedText =
    Number.isFinite(modifiedMs) && modifiedMs > 0 ? formatDateTime(new Date(modifiedMs).toISOString()) : '—';
  return {
    name: file.name || '未命名文件',
    sizeText: formatBytes(file.size),
    typeText: fileTypeText(file.type, file.name),
    modifiedText
  };
}

/**
 * 已落库文件（服务端 `VaultFile`）的自动识别信息
 *
 * @param file 服务端文件行（含 mime / name / size / updatedAt）
 * @returns 自动识别的展示字段
 */
export function describeStoredFile(file: {
  name?: string;
  mime?: string;
  size?: number;
  updatedAt?: string;
}): PickedFileInfo {
  const name = String(file.name || '未命名文件');
  return {
    name,
    sizeText: formatBytes(Number(file.size) || 0),
    typeText: fileTypeText(String(file.mime || ''), name),
    modifiedText: file.updatedAt ? formatDateTime(file.updatedAt) : '—'
  };
}

/**
 * 校验用户自填的 role 命名（`allowCustomRoles: true` 的槽位才需要；role 的具体定义权在积木 `fileSlots`）
 *
 * @param role 输入框里的 role
 * @returns 错误文案；合法时为空串
 */
export function roleValidationMessage(role: unknown): string {
  const value = String(role ?? '').trim();
  if (!value) return '先填 role（如：左视图）';
  if (!ROLE_PATTERN.test(value)) return 'role 只能是中文 / 字母 / 数字 / 下划线 / 短横线（≤32 字）';
  return '';
}

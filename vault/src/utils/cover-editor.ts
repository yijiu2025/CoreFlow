/**
 * 集合封面编辑「纯逻辑」单一来源
 *
 * 从 `themes/default/standard/collections/index.vue` 抽出：预设封面、文件 → 自包含 HTML、
 * 图片压缩、400KB 上限。这些都是**零 Vue 依赖的纯函数/常量**，谁要做封面编辑都用这一份 ——
 * 库浏览页的「设置封面」弹窗与集合管理页共用，避免两边各写一套、一边改了另一边没改
 * （项目血泪：条目换封面就栽在"库页和详情页各一套"）。
 *
 * [!] 这里只放"逻辑"，不放 UI：两处弹窗形态不同（库页是独立封面弹窗、集合管理页是
 *     全字段弹窗的一部分），UI 各自写；但预设清单/压缩策略/大小上限必须同源。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */

/** 封面上限（后端 COVER_HTML_MAX；MEDIUMTEXT 列，超限会被拒收） */
export const COVER_HTML_MAX = 400_000;

/** 封面编辑器的三个 tab（预设并入代码页 / 上传 / 图片 URL） */
export type CoverEditorTab = 'code' | 'upload' | 'url';

/** tab → 按钮文案（两处封面弹窗共用，顺序即展示顺序） */
export const COVER_TAB_LABELS: Record<CoverEditorTab, string> = {
  code: '预设 / 代码',
  upload: '上传',
  url: '图片 URL'
};

/** 一个预设封面 */
export interface CoverPreset {
  id: string;
  label: string;
  html: string;
}

/** 三个 tab 各自的封面 HTML（图片 URL 不是 HTML，恒为空串；切换互不串台，提交只取当前 tab） */
export type CoverHtmlByTab = Record<CoverEditorTab, string>;

/** 空的三个 tab 状态 */
export function emptyCoverTabs(): CoverHtmlByTab {
  return { code: '', upload: '', url: '' };
}

/**
 * 预设封面：代码生成，不引外部资源
 *
 * 每条都是自包含 HTML（内联 CSS/动画），直接塞进 sandbox iframe 的 srcdoc 即可。
 */
export const COVER_PRESETS: CoverPreset[] = [
  {
    id: 'aurora',
    label: '极光',
    html: `<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b1020}
.b{position:absolute;inset:-30%;background:radial-gradient(38% 38% at 30% 30%,#6366f1aa,transparent 70%),radial-gradient(34% 34% at 70% 68%,#22d3ee88,transparent 70%);animation:f 12s ease-in-out infinite alternate}
@keyframes f{from{transform:translate3d(-5%,-4%,0) scale(1)}to{transform:translate3d(5%,5%,0) scale(1.2)}}</style><div class="b"></div>`
  },
  {
    id: 'grid',
    label: '网格',
    html: `<style>html,body{margin:0;height:100%;overflow:hidden;background:#111827;background-image:linear-gradient(#6366f133 1px,transparent 1px),linear-gradient(90deg,#6366f133 1px,transparent 1px);background-size:24px 24px}
.o{position:absolute;inset:0;display:grid;place-items:center;color:#a5b4fc;font:600 13px system-ui;letter-spacing:2px}</style><div class="o">VAULT</div>`
  },
  {
    id: 'orb',
    label: '星球',
    html: `<style>html,body{margin:0;height:100%;overflow:hidden;background:radial-gradient(circle at 50% 55%,#312e81,#0b1020 70%)}
.o{position:absolute;left:50%;top:52%;width:55%;aspect-ratio:1;transform:translate(-50%,-50%);border-radius:50%;background:radial-gradient(circle at 35% 30%,#a5b4fc,#6366f1 45%,#312e81 80%);box-shadow:0 0 60px #6366f166;animation:p 9s ease-in-out infinite alternate}
@keyframes p{from{transform:translate(-50%,-50%) scale(.92)}to{transform:translate(-48%,-54%) scale(1.06)}}</style><div class="o"></div>`
  },
  {
    id: 'wave',
    label: '波浪',
    html: `<style>html,body{margin:0;height:100%;overflow:hidden;background:#0f172a}
.s{position:absolute;inset:auto -20% -30% -20%;height:90%;background:radial-gradient(ellipse at 50% 100%,#6366f1aa,transparent 60%);animation:w 7s ease-in-out infinite alternate}
@keyframes w{from{transform:translateY(6%) scaleY(.9)}to{transform:translateY(-4%) scaleY(1.12)}}</style><div class="s"></div>`
  }
];

/** FileReader → data URL */
function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });
}

/** 图片压缩：最长边 640，WebP 0.82（不支持 WebP 回落 JPEG） */
function compressImage(file: File): Promise<string> {
  return readAsDataUrl(file).then(
    src =>
      new Promise<string>(resolve => {
        const img = new Image();
        img.onload = () => {
          const max = 640;
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx2d = canvas.getContext('2d');
          if (!ctx2d) {
            resolve(src);
            return;
          }
          ctx2d.drawImage(img, 0, 0, canvas.width, canvas.height);
          const out = canvas.toDataURL('image/webp', 0.82);
          resolve(out.startsWith('data:image/webp') ? out : canvas.toDataURL('image/jpeg', 0.82));
        };
        img.onerror = () => resolve(src);
        img.src = src;
      })
  );
}

/** 图片 URL → 自包含 HTML（仅用于旧数据兼容识别，不再用于保存） */
export function coverImageHtml(url: string): string {
  return `<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b1020}img{width:100%;height:100%;object-fit:cover;display:block}</style><img src="${url.replace(/"/g, '&quot;')}" alt="">`;
}

/**
 * 识别「被包成 HTML 的图片 URL」（coverImageHtml 产物）并还原 URL
 *
 * 历史保存链路把 URL 包成 `<style>…</style><img src="url" alt="">` 落库成 HTML；
 * 回填 / 卡片渲染时如果照 HTML 走 iframe，用户看到的就是代码页与破图。
 * 只认这层固定包装（整段精确结构），普通自包含 HTML 不受影响。
 *
 * @param html HTML 文本
 * @returns 还原出的 URL；不是包装产物返回空串
 */
export function unwrapCoverImageHtml(html: string): string {
  const text = String(html || '');
  // 只认 coverImageHtml 那一层固定前缀；必须整段只有 style + img，避免误伤真实 HTML 封面
  const m = text.match(
    /^<style>html,body\{margin:0;height:100%;overflow:hidden;background:#0b1020\}img\{width:100%;height:100%;object-fit:cover;display:block\}<\/style><img src="([^"]+)" alt="">$/
  );
  return m ? m[1].replace(/&quot;/g, '"') : '';
}

/**
 * 封面弹窗保存值 → File（URL 存 text/uri-list，HTML 存 text/html，不再包装）
 *
 * [!] URL 必须保持「URL」语义：包成 HTML 落库会让回填进代码页、卡片走 iframe，
 *    历史上用户报的「图片 URL 保存后破图 + 再次打开到代码页」就是这个包装导致的。
 *    现在 URL 原样落 `text/uri-list`（后端嗅探为 text/uri-list，扩展名 .url），
 *    HTML 片段原样落 `text/html`，两条路各走各的。
 *
 * @param value 弹窗回传的封面值（HTML 片段或 http(s) URL）
 * @param name  文件名（cover.html / source.html）
 * @returns 空串返回 null；否则对应类型的 File
 */
export function coverValueToFile(value: string, name = 'cover.html'): File | null {
  const raw = String(value || '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) {
    return new File([raw], 'cover.url', { type: 'text/uri-list' });
  }
  return new File([raw], name, { type: 'text/html' });
}

/** 把图片 data URL 包成自包含 HTML（iframe srcdoc 用；仅旧数据兼容，新保存不走这条） */
function imageHtml(src: string): string {
  return `<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b1020}img{width:100%;height:100%;object-fit:cover;display:block}</style><img src="${src}" alt="">`;
}

/**
 * 文件 → 自包含 HTML（data URL 内联，无外部依赖）
 *
 * [!] 旧链路兼容：历史上传把图片压成 data URL 再包成 HTML 落库。现在上传走
 *    `fileToCoverFile`（真图片二进制），本函数仅用于旧包装数据的回填识别。
 * [!] GIF 绝不压缩：一压就掉帧变静图。SVG/HTML 是文本，data URL 直接内联。
 *    结果超 `COVER_HTML_MAX` 由调用方拦截并提示换小图，不静默截断成半个标签。
 */
export function fileToCoverHtml(file: File): Promise<string> {
  const isGif = /\.gif$/i.test(file.name) || file.type === 'image/gif';
  const isHtml = /\.html?$/i.test(file.name) || file.type === 'text/html';
  const isSvg = /\.svg$/i.test(file.name) || file.type === 'image/svg+xml';

  if (isHtml) return file.text();
  if (isGif || isSvg) return readAsDataUrl(file).then(imageHtml);
  return compressImage(file).then(imageHtml);
}

/**
 * 弹窗保存值的显式类型（设置时确定，一路透传到后端 `cover_type`）
 *
 *   · `image` = 上传的真图片文件；
 *   · `url`   = 图片外链（http(s)）；
 *   · `html`  = 自包含 HTML 片段（预设 / 代码 / 历史 HTML 文件）。
 */
export type CoverValueType = 'image' | 'url' | 'html';

/** 弹窗保存载荷：类型 + 值 + 图片型封面的显示位置 */
export interface CoverSavePayload {
  key: string;
  type: CoverValueType;
  /** image 时是被包装的原始 File；url/html 时是字符串 */
  value: string | File;
  position?: string;
}

/**
 * 封面图片体积目标（压缩后仍超过则继续迭代降质降分辨率）
 *
 * 卡片封面只是「小图预览」，不是原图位（原图在条目文件区）——不值得占大带宽。
 * 128KB 经验值：640px WebP 0.82 一般落在 40–90KB；细节重（照片噪点多）的可能破百。
 */
export const COVER_BLOB_TARGET = 128 * 1024;

/**
 * 单次 canvas 编码（mime + 质量参数 → Blob；浏览器不支持该 mime 时回落 jpeg）
 */
function encodeCanvas(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise(resolve => {
    canvas.toBlob(
      blob => {
        if (blob && blob.size > 0) {
          resolve(blob);
          return;
        }
        // 指定 mime 不支持 / 编码失败 → 回落 jpeg 再试一次
        if (mime !== 'image/jpeg') {
          canvas.toBlob(fb => resolve(fb && fb.size > 0 ? fb : null), 'image/jpeg', quality);
          return;
        }
        resolve(null);
      },
      mime,
      quality
    );
  });
}

/**
 * 图片压缩为二进制（webp 优先，回落 jpeg）——不再是 data URL 字符串
 *
 * 后端按魔数嗅探落真图片文件，卡片直接 `<img src="/files/cover">` 渲染，
 * 不再经过 dataUrl → HTML 包装 → 文本落库 → iframe 的绕路。
 *
 * 固定起点（最长边 640、质量 0.82），压完若仍超 `COVER_BLOB_TARGET`（128KB）
 * 则逐级迭代：质量 0.82 → 0.7 → 0.6 → 0.5，仍超则最长边再降 480 → 384（每档
 * 分辨率下质量重新从 0.82 走）。到最低档还超就取**迭代过程中体积最小的那份**，
 * 不无限压。压缩失败（画布不可用 / 图片解码失败）回落原文件。
 *
 * @param file 原始图片文件
 * @returns 压缩后的 File（webp/jpeg）；失败回落原文件
 */
export function compressImageToBlob(file: File): Promise<File> {
  return readAsDataUrl(file).then(
    src =>
      new Promise<File>(resolve => {
        const img = new Image();
        img.onload = async () => {
          const ctx2d = document.createElement('canvas').getContext('2d');
          if (!ctx2d) {
            resolve(file);
            return;
          }
          const canvas = ctx2d.canvas;
          let best: File | null = null; // 迭代中体积最小的产物
          let bestSize = Infinity;

          const encodeAt = async (max: number, quality: number): Promise<File | null> => {
            const scale = Math.min(1, max / Math.max(img.width, img.height));
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            ctx2d.drawImage(img, 0, 0, canvas.width, canvas.height);
            const blob = await encodeCanvas(canvas, 'image/webp', quality);
            if (!blob) return null;
            const mime = blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
            const ext = mime === 'image/webp' ? 'webp' : 'jpg';
            return new File([blob], `cover.${ext}`, { type: mime });
          };

          // 外层：分辨率档位 640 → 480 → 384；内层：质量 0.82 → 0.7 → 0.6 → 0.5
          const MAX_STEPS = [640, 480, 384];
          const QUALITY_STEPS = [0.82, 0.7, 0.6, 0.5];
          try {
            for (const max of MAX_STEPS) {
              for (const quality of QUALITY_STEPS) {
                const out = await encodeAt(max, quality);
                if (!out) {
                  resolve(best || file);
                  return;
                }
                if (out.size < bestSize) {
                  best = out;
                  bestSize = out.size;
                }
                if (out.size <= COVER_BLOB_TARGET) {
                  resolve(out);
                  return;
                }
              }
            }
          } catch {
            resolve(best || file);
            return;
          }
          // 全档位都超限 → 取迭代中体积最小的产物（大概率是 384/0.5 那档）
          resolve(best || file);
        };
        img.onerror = () => resolve(file);
        img.src = src;
      })
  );
}

/**
 * 按显式类型把弹窗保存值转成上传 File
 *
 * 类型在弹窗里就已确定（当前 tab），一路显式传递，不做任何嗅探推断：
 *   · `image` → 压缩成真图片二进制（GIF/SVG 原样保留，动画/矢量不能压）；
 *   · `url`   → URL 文本 `cover.url`（text/uri-list）；
 *   · `html`  → HTML 文本 `cover.html`（text/html）。
 *
 * @param type 显式类型
 * @param value 弹窗保存值（image 时为原始 File，url/html 时为字符串）
 * @returns 对应类型的 File；空值返回 null
 */
export function coverPayloadToFile(type: CoverValueType, value: string | File): Promise<File | null> {
  if (type === 'image') {
    const file = value instanceof File ? value : null;
    if (!file) return Promise.resolve(null);
    const isGif = /\.gif$/i.test(file.name) || file.type === 'image/gif';
    const isSvg = /\.svg$/i.test(file.name) || file.type === 'image/svg+xml';
    // GIF/SVG 原样上传（压缩会掉帧 / 破坏矢量）；其余压成 webp/jpeg 二进制
    return isGif || isSvg ? Promise.resolve(file) : compressImageToBlob(file);
  }
  const raw = String(value ?? '').trim();
  if (!raw) return Promise.resolve(null);
  if (type === 'url') return Promise.resolve(new File([raw], 'cover.url', { type: 'text/uri-list' }));
  return Promise.resolve(new File([raw], 'cover.html', { type: 'text/html' }));
}

/* ── 封面显示位置与缩放（CSS object-position + scale） ─────────────────── */

/** 封面显示位置默认值（居中，与 CSS object-position 默认值一致） */
export const DEFAULT_COVER_POSITION = '50% 50%';

/** 封面缩放默认值（百分比；100 = object-fit: cover 铺满，不另外放大） */
export const DEFAULT_COVER_ZOOM = 100;

/** 封面缩放范围（百分比：只放大不缩小，避免封面出现留白） */
export const COVER_ZOOM_MIN = 100;
export const COVER_ZOOM_MAX = 400;

/** 封面位置与缩放字符串上限（后端列 VARCHAR(16)；`"100% 100% 400%"` 14 字符） */
export const COVER_POSITION_MAX = 16;

/** 封面显示位置 + 缩放（位置 0–100 整数；zoom 100–400 整数） */
export interface CoverPositionPoint {
  x: number;
  y: number;
  zoom: number;
}

/**
 * 解析并校验「位置(+缩放)」原始字符串
 *
 * 接受 `"X% Y%"`、`"X% Y% Z%"` 或省略百分号的纯数字形式；越界/非法返回 null。
 *
 * @param value 原始值
 * @returns 取整后的 `{ x, y, zoom }`；非法返回 null
 */
function parseCoverPositionRaw(value: unknown): CoverPositionPoint | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().slice(0, COVER_POSITION_MAX * 2);
  if (!text) return null;
  const matched =
    text.match(/^(\d{1,3}(?:\.\d+)?)%\s+(\d{1,3}(?:\.\d+)?)%\s+(\d{1,3}(?:\.\d+)?)%$/) ||
    text.match(/^(\d{1,3}(?:\.\d+)?)%\s+(\d{1,3}(?:\.\d+)?)%$/) ||
    text.match(/^(\d{1,3}(?:\.\d+)?)\s+(\d{1,3}(?:\.\d+)?)\s+(\d{1,3}(?:\.\d+)?)$/) ||
    text.match(/^(\d{1,3}(?:\.\d+)?)\s+(\d{1,3}(?:\.\d+)?)$/);
  if (!matched) return null;
  const x = Math.round(Number(matched[1]));
  const y = Math.round(Number(matched[2]));
  const zoom = matched[3] !== undefined ? Math.round(Number(matched[3])) : DEFAULT_COVER_ZOOM;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom)) return null;
  if (x < 0 || x > 100 || y < 0 || y > 100) return null;
  if (zoom < COVER_ZOOM_MIN || zoom > COVER_ZOOM_MAX) return null;
  return { x, y, zoom };
}

/**
 * 归一化封面显示位置与缩放（与后端 `cover-position.js` 同规则）
 *
 * 接受 `"X% Y%"`、`"X% Y% Z%"` 或省略百分号的纯数字形式；取整并限制范围；
 * 缩放为 100% 时省略第三段保持旧格式。非法输入返回空串（= 未配置，按默认渲染）。
 *
 * @param value 原始值
 * @returns 归一化后的 `"X% Y%"` 或 `"X% Y% Z%"`；非法返回空串
 */
export function normalizeCoverPosition(value: unknown): string {
  const point = parseCoverPositionRaw(value);
  if (!point) return '';
  return formatCoverPosition(point.x, point.y, point.zoom);
}

/** 解析位置为坐标与缩放（空/非法回落默认居中、100%） */
export function parseCoverPosition(value: unknown): CoverPositionPoint {
  return parseCoverPositionRaw(value) ?? { x: 50, y: 50, zoom: DEFAULT_COVER_ZOOM };
}

/** 坐标与缩放 → 位置字符串（取整；范围夹到 0–100 / 100–400） */
export function formatCoverPosition(x: number, y: number, zoom: number = DEFAULT_COVER_ZOOM): string {
  const clamp = (n: number, min: number, max: number, fallback: number) =>
    Math.min(max, Math.max(min, Math.round(Number.isFinite(n) ? n : fallback)));
  const px = clamp(x, 0, 100, 50);
  const py = clamp(y, 0, 100, 50);
  const pz = clamp(zoom, COVER_ZOOM_MIN, COVER_ZOOM_MAX, DEFAULT_COVER_ZOOM);
  return pz === DEFAULT_COVER_ZOOM ? `${px}% ${py}%` : `${px}% ${py}% ${pz}%`;
}

/** 位置 → 可直接绑到 `<img>` `object-position` 的 CSS 值（空/非法回落居中） */
export function coverPositionCss(value: unknown): string {
  const { x, y } = parseCoverPosition(value);
  return `${x}% ${y}%`;
}

/**
 * 图片型封面渲染内联样式（`object-position` + 缩放 `transform`）
 *
 * 缩放用 `transform: scale(z)`，`transform-origin` 与 `object-position` 同百分比：
 * 这样裁剪窗口始终固定为 `object-fit: cover` 可见区的 1/z，位置百分比在
 * 缩放后的可移动范围内线性平移（与 CoverDialog 裁剪画布几何一致）。
 * 缩放为 100% 时不输出 transform（不干扰卡片 hover 等比放大）。
 *
 * @param value 存储的位置(+缩放)字符串
 * @returns 可绑到 `<img>` 的 style 对象
 */
export function coverImageStyle(value: unknown): Record<string, string> {
  const { x, y, zoom } = parseCoverPosition(value);
  const position = `${x}% ${y}%`;
  const style: Record<string, string> = { objectPosition: position };
  if (zoom !== DEFAULT_COVER_ZOOM) {
    style.transformOrigin = position;
    style.transform = `scale(${zoom / DEFAULT_COVER_ZOOM})`;
  }
  return style;
}

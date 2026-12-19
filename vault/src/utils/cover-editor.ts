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

/** 封面编辑器的四个 tab（预设 / 上传 / 图片 URL / 代码） */
export type CoverEditorTab = 'preset' | 'upload' | 'url' | 'code';

/** tab → 按钮文案（两处封面弹窗共用，顺序即展示顺序） */
export const COVER_TAB_LABELS: Record<CoverEditorTab, string> = {
  preset: '预设',
  upload: '上传',
  url: '图片 URL',
  code: '代码'
};

/** 一个预设封面 */
export interface CoverPreset {
  id: string;
  label: string;
  html: string;
}

/** 四个 tab 各自的封面 HTML（图片 URL 不是 HTML，恒为空串；切换互不串台，提交只取当前 tab） */
export type CoverHtmlByTab = Record<CoverEditorTab, string>;

/** 空的四 tab 状态 */
export function emptyCoverTabs(): CoverHtmlByTab {
  return { preset: '', upload: '', url: '', code: '' };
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

/** 把图片 data URL 包成自包含 HTML（iframe srcdoc 用） */
function imageHtml(src: string): string {
  return `<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b1020}img{width:100%;height:100%;object-fit:cover;display:block}</style><img src="${src}" alt="">`;
}

/**
 * 文件 → 自包含 HTML（data URL 内联，无外部依赖）
 *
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

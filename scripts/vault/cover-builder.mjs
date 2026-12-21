/**
 * 截图为背景的 HTML 封面构建器
 *
 * 统一的新封面风格：真实页面 / 视频截图满版背景 + 左侧深色渐变叠层 +
 * 标题 / 副标题 / 标签 / 底部元信息。图片以 base64 内嵌，零外链、沙箱 iframe 可直接渲染。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * 小尺寸缩略图（库浏览 132px 方格等）的紧凑样式：
 * 收起 kicker / 副标题 / 标签 / 页脚，把标题放大到可读，背景压暗保留氛围。
 * 通过 iframe 视口宽度（≈130px）触发，不影响 16:9 大图封面。
 */
const COMPACT_COVER_CSS = `
@media (max-width: 220px), (max-height: 220px) {
  .bg { opacity: .42; transform: scale(1.08); filter: saturate(1.15); }
  .shade { background: linear-gradient(160deg, rgba(7,10,22,.93) 0%, rgba(9,13,30,.78) 55%, rgba(9,13,30,.9) 100%); }
  .wrap { box-sizing: border-box; height: 100%; align-items: flex-end; padding: 10px 10px 11px; }
  .card { width: 100%; gap: 0; }
  .kicker { display: none; }
  h1 { font-size: clamp(15px, 11.8vw, 24px); line-height: 1.16; letter-spacing: -.035em; text-shadow: 0 2px 12px rgba(0,0,0,.55); text-wrap: balance; overflow-wrap: anywhere; }
  .sub, .tags, .foot { display: none; }
}
`;

/**
 * 构建截图为背景的自包含封面 HTML
 * @param {object} options 封面参数
 * @param {string} options.imagePath 背景图片路径
 * @param {string} [options.imagePosition='center'] CSS background-position
 * @param {string} options.kicker 顶部小标签
 * @param {string} options.titleHtml 标题 HTML（可含 em / br）
 * @param {string} [options.subtitle=''] 副标题
 * @param {Array<string|{label?:string,value:string}>} [options.tags=[]] 标签
 * @param {string} [options.footerLeft=''] 左下角信息
 * @param {string} [options.footerRight=''] 右下角信息
 * @param {string} [options.accent='#7fa0ff'] 强调色
 * @param {string} [options.shade='rgba(5,9,18,.95)'] 左侧叠层起始色
 * @returns {string} HTML 文本
 */
function buildScreenshotCover(options) {
  const {
    imagePath,
    imagePosition = 'center',
    kicker,
    titleHtml,
    subtitle = '',
    tags = [],
    footerLeft = '',
    footerRight = '',
    accent = '#7fa0ff',
    shade = 'rgba(5,9,18,.95)'
  } = options;
  const filePath = imagePath instanceof URL ? fileURLToPath(imagePath) : imagePath;
  const ext = /\.png$/i.test(filePath) ? 'png' : 'jpeg';
  const base64 = fs.readFileSync(filePath).toString('base64');
  const tagsHtml = tags
    .map(tag => {
      if (typeof tag === 'string') return `<span>${tag}</span>`;
      const label = tag.label ? `<b>${tag.label}</b>` : '';
      return `<span>${label}${tag.value}</span>`;
    })
    .join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><style>
html,body{margin:0;height:100%;overflow:hidden;background:#07101f;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:#f4f7ff}
.bg{position:fixed;inset:0;background:url("data:image/${ext};base64,${base64}") ${imagePosition}/cover no-repeat;transform:scale(1.035)}
.shade{position:fixed;inset:0;background:linear-gradient(100deg,${shade} 0%,${shade.replace(/[\d.]+\)$/, '0.78)')} 40%,rgba(5,9,18,.14) 100%),linear-gradient(0deg,rgba(4,8,16,.55),transparent 42%)}
.wrap{position:relative;height:100%;display:flex;align-items:center;padding:5.5% 7%}
.card{width:min(90%,660px);display:flex;flex-direction:column;gap:2.1vmin}
.kicker{display:flex;align-items:center;gap:1.1vmin;font-family:ui-monospace,Consolas,monospace;font-size:1.4vmin;letter-spacing:.13em;color:#a9bce0;font-weight:700}
.kicker::before{content:"";width:2.4vmin;height:.45vmin;border-radius:999px;background:${accent};display:block}
h1{margin:0;font-size:6.2vmin;line-height:1.05;letter-spacing:-.04em;text-shadow:0 2px 22px rgba(0,0,0,.4)}
h1 em{font-style:normal;color:${accent}}
.sub{margin:0;font-size:2.05vmin;line-height:1.5;color:#d5def2;max-width:48vmin}
.tags{display:flex;flex-wrap:wrap;gap:1vmin;margin-top:.5vmin}
.tags span{font-size:1.35vmin;padding:.55vmin 1.05vmin;border-radius:999px;border:1px solid rgba(255,255,255,.22);background:rgba(7,14,28,.58);color:#e2eaff;backdrop-filter:blur(4px)}
.tags b{color:${accent};font-weight:600;margin-right:.4vmin}
.foot{position:absolute;left:7%;right:7%;bottom:4.2%;display:flex;justify-content:space-between;gap:2vmin;font-family:ui-monospace,Consolas,monospace;font-size:1.22vmin;color:#93a6c8;letter-spacing:.04em}
${COMPACT_COVER_CSS}
</style></head><body><div class="bg"></div><div class="shade"></div><div class="wrap"><div class="card"><div class="kicker">${kicker}</div><h1>${titleHtml}</h1>${subtitle ? `<p class="sub">${subtitle}</p>` : ''}${tagsHtml ? `<div class="tags">${tagsHtml}</div>` : ''}</div></div><div class="foot"><span>${footerLeft}</span><span>${footerRight}</span></div></body></html>`;
}

export { COMPACT_COVER_CSS, buildScreenshotCover };

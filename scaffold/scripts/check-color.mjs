/**
 * 校验颜色派生与覆盖校验（纯函数关卡）
 *
 * 为什么要有：这两块是"改坏了看不出来"的典型 ——
 *   · 派生把对比度算错 ⇒ 用户选了色，按钮上的字看不清，但页面不报错；
 *   · 覆盖把半透明吃掉 ⇒ 侧栏变成实心块，玻璃质感没了；
 *   · 校验放水 ⇒ localStorage 里一条脏值写进 `style`，那一项直接失效。
 *
 * 三个函数都是纯函数（不碰 DOM），所以能直接用 Node 加载 `.ts` 跑（Node 22.6+ 的类型剥离）。
 *
 * 用法：node scripts/check-color.mjs
 */
import { readFileSync } from 'node:fs';
import { contrastRatio, deriveAccent, normalizeHex, toPickerHex, withOriginalAlpha } from '../src/theme/color.ts';
import { isValidOverride, normalizeOverrides } from '../src/theme/overrides.ts';

/** 与 `theme/color.ts` 的 `MIN_CONTRAST` 保持一致（主色当文字色的 WCAG AA 正文线） */
const MIN_CONTRAST = 4.5;

let failed = 0;
let total = 0;

/**
 * 断言
 *
 * @param {boolean} ok 条件
 * @param {string} message 描述
 */
function check(ok, message) {
  total += 1;
  if (ok) return;
  failed += 1;
  console.error(`✗ ${message}`);
}

/* ── ① 归一化 ───────────────────────────────────────────── */
check(normalizeHex('#ABC') === '#aabbcc', '三位 hex 应展开成六位');
check(normalizeHex('2c8500') === '#2c8500', '不带 # 也应接受');
check(normalizeHex('#12345') === null, '五位 hex 应拒绝');
check(normalizeHex('red') === null, '颜色关键字应拒绝（只收 hex）');

/* ── ② 派生：对比度必须达标 ──────────────────────────────── */
const light = deriveAccent('#ffe066', 'light');
check(light !== null, '浅黄应能派生');
check(
  light && contrastRatio(light.primary, '#ffffff') >= MIN_CONTRAST,
  `浅色下主色对白底应 ≥ ${MIN_CONTRAST}（实际 ${light && contrastRatio(light.primary, '#ffffff').toFixed(2)}）`
);
check(light && light.tint === '#ffe066', 'tint 应保留原色（大面积浅底用鲜色）');
check(light && light.adjusted === true, '浅黄应被标记为"已调整"');

const dark = deriveAccent('#ffe066', 'dark');
check(
  dark && contrastRatio(dark.primary, '#161a1d') >= MIN_CONTRAST,
  `深色下主色对暗底应 ≥ ${MIN_CONTRAST}（实际 ${dark && contrastRatio(dark.primary, '#161a1d').toFixed(2)}）`
);
check(dark && dark.onPrimary === '#101418', '亮主色上的字应是深墨（白字只有 1.3:1）');

const deep = deriveAccent('#2c8500', 'light');
check(deep && deep.adjusted === false, '已达标的主色不该被改动');
check(deep && deep.primary === '#2c8500', '已达标的主色应原样保留');
check(deep && deep.onPrimary === '#ffffff', '深主色上的字应是白色');

/* 中等明度：白字与深字都不到 4.5，应取更高的那个 */
const mid = deriveAccent('#0b8f45', 'light');
check(
  mid && contrastRatio(mid.onPrimary, mid.primary) === Math.max(
    contrastRatio('#ffffff', mid.primary),
    contrastRatio('#101418', mid.primary)
  ),
  '中等明度主色应取"白与深墨里对比更高"的一方'
);

/* ── ③ 取色器转换与 alpha 保留 ──────────────────────────── */
check(toPickerHex('rgba(255, 255, 255, 0.72)') === '#ffffff', 'rgba 应转成 hex');
check(toPickerHex('#2c8500') === '#2c8500', 'hex 应原样返回');

const kept = withOriginalAlpha('rgba(255, 255, 255, 0.72)', '#00ff00');
check(kept === 'rgba(0, 255, 0, 0.72)', `改色应保留 alpha（实际 ${kept}）`);
check(withOriginalAlpha('#ffffff', '#00ff00') === '#00ff00', '原本不透明就保持不透明');

/* ── ④ 覆盖校验：白名单与类型 ──────────────────────────── */
check(isValidOverride('--mauth-panel-bg', '#ffffff'), '合法颜色应通过');
check(isValidOverride('--mauth-panel-bg', 'rgba(0, 0, 0, 0.5)'), 'rgba 应通过');
check(!isValidOverride('--mauth-panel-bg', 'red; background: url(x)'), '注入串应拒绝');
check(!isValidOverride('--mauth-panel-bg', ''), '空值应拒绝');
check(!isValidOverride('--mauth-not-exist', '#ffffff'), '清单外的键应拒绝');
check(isValidOverride('--mauth-radius-md', '14px'), '长度应通过');
check(!isValidOverride('--mauth-radius-md', '14'), '长度缺单位应拒绝');
check(!isValidOverride('--mauth-radius-md', '#ffffff'), '长度项收到颜色应拒绝');

const clean = normalizeOverrides({
  '--mauth-panel-bg': '#ff0000',
  '--mauth-not-exist': '#ffffff',
  '--mauth-radius-md': '999px',
  '--mauth-bg': 42
});
check(Object.keys(clean).length === 2, `脏数据应被过滤（实际 ${Object.keys(clean).join(',')}）`);
check(clean['--mauth-panel-bg'] === '#ff0000', '合法项应保留');
check(normalizeOverrides(null) && Object.keys(normalizeOverrides(null)).length === 0, 'null 应归一成空表');

/* ── ⑤ 预设主色对比度（默认只报告，不擅自改预设） ─────────── */
/*
 * `accent.ts` 里有 8 支手调预设，它们的 `primary` 也要能当**文字色**（链接、选中文字）。
 * 之前这道关卡只查 `deriveAccent` 的现场派生值，预设表是另一套静态值，从未被查过 ——
 * 实测「微信绿」`#0b8f45` 只有 4.18:1，低于 4.5 却一路绿灯。
 *
 * 为什么读源码而不是 `import { ACCENTS }`：`accent.ts` 用了无扩展名的相对导入
 * (`from './color'`)，Node 的类型剥离加载不了（同目录的 `accent-tokens.ts` 特意不 import
 * 就是因为这条限制）。这里沿用 `check-token-manifest.mjs` 的源码正则反查办法。
 *
 * 🔴 默认**只报告、不拦截**：改预设色会改变视觉，决策权留给主理人。
 *    设置 `ENFORCE_ACCENT_CONTRAST=1` 可把本报告转成硬性失败。
 */
const ACCENT_SOURCE = readFileSync(new URL('../src/theme/accent.ts', import.meta.url), 'utf8');
const presetIds = [...ACCENT_SOURCE.matchAll(/id:[ \t]*'([^']+)'/g)].map(m => m[1]);
const presetPrimaries = [...ACCENT_SOURCE.matchAll(/primary:[ \t]*'([^']*)'/g)].map(m => m[1]);
const enforcePreset = process.env.ENFORCE_ACCENT_CONTRAST === '1';
const lowPresets = [];
for (let i = 0; i < presetIds.length; i += 1) {
  const hex = normalizeHex(presetPrimaries[i] ?? '');
  if (!hex) continue; // `auto` 预设继承配色，没有自己的主色
  const ratio = contrastRatio(hex, '#ffffff');
  if (ratio >= MIN_CONTRAST) continue;
  lowPresets.push(`${presetIds[i]} ${hex} = ${ratio.toFixed(2)}:1`);
}
if (lowPresets.length) {
  const message = `预设主色对白底 < ${MIN_CONTRAST}：${lowPresets.join('，')}`;
  if (enforcePreset) check(false, message);
  else console.warn(`  ⚠ 报告（未拦截，ENFORCE_ACCENT_CONTRAST=1 可转失败）：${message}`);
} else {
  console.log(`OK · 预设主色对比度全部 ≥ ${MIN_CONTRAST}（${presetIds.length} 支）`);
}

if (failed === 0) {
  console.log(`OK · 颜色派生与覆盖校验 ${total} 项通过`);
  process.exit(0);
}
console.error(`\n✗ ${failed} 项失败`);
process.exit(1);

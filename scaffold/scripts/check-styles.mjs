#!/usr/bin/env node
/**
 * 样式守卫：把「肉眼才看得出来的样式回归」变成构建期关卡
 *
 * === 为什么需要它 ===
 * `vue-tsc` 只管类型，样式里的这些改动全都静默过关：
 *   · `var(--mauth-text-strong)` 拼错变量且没写回退 ⇒ 那一条声明直接失效；
 *   · 新写 `#fff` / `border-radius: 6px` / `z-index: 999` ⇒ 与主题令牌体系脱节；
 *   · 随手加 `@media (max-width: 763px)` ⇒ 断点又多一个"唯一值"。
 * 这三类问题在 UI 一致性审查里是工程护栏的最大根因。
 *
 * === 判据 ===
 * ① 硬判据（新增即报错）：`var(--x)` 的 x 既不在已知定义集合、又没有回退值。
 *    定义集合从 `src/**` 全部源码收集（CSS 声明 + TS 配色表里的 `'--x'`），
 *    这样组件内的局部变量与主题包注入的变量都不会被误报。
 *
 * ② 基线判据（只减不增）：历史违规必然很多，全部塞进 `style-baseline.json`，
 *    本次快照之后的**新增**才算失败；修掉一条就少一条，基线可以重生成。
 *    · hardcoded-color  颜色属性里的 #rgb/#rrggbb/rgb()/hsl()
 *    · radius           私写圆角，绕过 `--mauth-radius-*`
 *    · shadow           私写阴影，绕过 `--e1|--e2|--e3|--e1-lift`
 *    · z-index          裸数字，应走 `--z-*` 阶梯（当前阶梯尚未建立，故只作基线）
 *    · breakpoint       @media 裸宽度，应走单一来源
 *    · undefined-var    历史遗留的未定义变量（①的存量版本）
 *
 * 🔴 判定口径 = git HEAD，不是工作区
 *    这是一道 CI 闸门：CI checkout 后工作区是干净的，若本地按工作区判定，
 *    「跳过脏文件」会让本地绿、CI 红（脏文件的存量违规不在基线里）——同一份提交
 *    得出两种结论，关卡当场失效。所以：
 *      · 文件清单取 `git ls-files`（已跟踪文件），未跟踪（??）文件跳过；
 *      · 内容一律取 `git show HEAD:<path>`，定义收集与违规扫描用同一份内容；
 *      · 工作区里改了但没提交的文件，也按 HEAD 判定（CI 语义）。
 *    `git status` 只用于提示工作区有多少脏路径，不参与扫描范围决定。
 *
 * 用法：
 *   node scripts/check-styles.mjs                    # 校验（npm run check:styles）
 *   node scripts/check-styles.mjs --update-baseline  # 重生成基线快照（同样基于 HEAD）
 *
 * @since 2026-12-02
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const REPO_ROOT = resolve(ROOT, '..');
const SRC_PREFIX = `${relative(REPO_ROOT, ROOT).replace(/\\/g, '/')}/src/`;
const BASELINE = join(ROOT, 'scripts/style-baseline.json');
const UPDATE = process.argv.includes('--update-baseline');
const MAX_BUFFER = 64 * 1024 * 1024;

/** 颜色属性（含简写），只在这些属性里找硬编码色值 */
const COLOR_PROP = /^(color|background|background-color|background-image|border(?:-(?:top|right|bottom|left))?-color|border(?:-(?:top|right|bottom|left))?|outline(?:-color)?|text-decoration-color|text-shadow|box-shadow|fill|stroke|stop-color|caret-color|accent-color|column-rule-color)$/i;

/** 硬编码颜色字面量（var()/color-mix 里的 token 引用不算） */
const HARD_COLOR = /(#[0-9a-f]{3,8}\b|rgba?\(|hsla?\()/i;

const LENGTH = /\d+(?:\.\d+)?(?:px|rem|em)\b/;

/** 仓库相对路径（统一成正斜杠，与 git 输出一致） */
function repoRel(file) {
  return relative(REPO_ROOT, file).replace(/\\/g, '/');
}

/** scaffold 相对路径（基线里的 key 用这个，换机器/换盘符都稳定） */
function scaffoldRel(file) {
  return relative(ROOT, file).replace(/\\/g, '/');
}

/** 行号（1 起） */
function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

/** 找 git 可执行文件：优先 PATH，失败再按 PATH 逐项拼 git.exe */
function findGit() {
  const exe = process.platform === 'win32' ? 'git.exe' : 'git';
  const candidates = ['git', exe];
  for (const dir of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    candidates.push(join(dir, exe), join(dir, 'cmd', exe), join(dir, 'mingw64', 'bin', exe));
  }
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ['--version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      /* 继续找下一个 */
    }
  }
  return null;
}

const GIT = findGit();
if (!GIT) {
  console.error('✗ 找不到 git；本守卫按 git HEAD 判定，必须在 git 仓库中运行');
  process.exit(1);
}

/** 跑一条 git 命令，失败返回 null（不把 git 的 stderr 倒进关卡输出） */
function gitRun(args) {
  try {
    return execFileSync(GIT, args, {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: MAX_BUFFER,
      stdio: ['ignore', 'pipe', 'ignore']
    });
  } catch {
    return null;
  }
}

/** 已跟踪文件的 HEAD 版本内容；文件不在 HEAD 里（未跟踪/已删）返回 null */
function headContent(repoPath) {
  return gitRun(['show', `HEAD:${repoPath}`]);
}

/** 工作区脏路径数量（仅用于信息提示，不参与判定） */
function dirtyCount() {
  const out = gitRun(['status', '--porcelain']);
  return out ? out.split('\n').filter(Boolean).length : 0;
}

/**
 * 读 HEAD 版本的源码内容表：绝对路径 → 内容
 *
 * `git ls-files -z` 规避路径里的空格/引号；只收 scaffold/src 下的
 * .vue/.css/.scss/.ts —— 前三类做违规扫描，.ts 提供配色表里的令牌定义。
 */
function headSources() {
  const list = gitRun(['ls-files', '-z']);
  if (list === null) {
    console.error('✗ git ls-files 失败，无法确定扫描范围');
    process.exit(1);
  }
  const sources = new Map();
  for (const repoPath of list.split('\0')) {
    if (!repoPath.startsWith(SRC_PREFIX)) continue;
    if (!/\.(vue|css|scss|ts)$/.test(repoPath)) continue;
    const content = headContent(repoPath);
    if (content === null) continue; // 未跟踪 or HEAD 里没有
    sources.set(join(REPO_ROOT, repoPath), content);
  }
  return sources;
}

/** 从源码内容表收集 `--x` 定义（CSS 声明 / TS 配色表键值 / 模板 inline 变量） */
function collectDefinitions(sources) {
  const defs = new Set();
  for (const text of sources.values()) {
    for (const m of text.matchAll(/(?:^|[;{\s"'`])--([a-zA-Z][\w-]*)[ \t]*(?=:|['"`])/gm)) {
      defs.add(m[1]);
    }
  }
  return defs;
}

/** 取一个文件里真正参与校验的样式区域（.vue 只取 <style>，css/scss 取全文） */
function styleRegions(text, file) {
  if (!/\.(css|scss)$/.test(file)) {
    const regions = [];
    for (const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
      regions.push({ text: m[1], offset: m.index + m[0].indexOf(m[1]) });
    }
    return regions;
  }
  return [{ text, offset: 0 }];
}

/** var() 是否带非空回退值 */
function hasFallback(tail) {
  return /^[ \t]*,[ \t]*\S/.test(tail);
}

/** 归一化片段：折行压平，作为基线 key 的一部分（行号会漂移，片段不会） */
function norm(snippet) {
  return snippet.replace(/\s+/g, ' ').trim();
}

/** 校验一个 HEAD 版本文件，返回 { rule, line, snippet }[] */
function checkFile(text, file, defs) {
  const found = [];
  const add = (rule, index, snippet) => {
    found.push({ rule, line: lineOf(text, index), snippet: norm(snippet) });
  };

  for (const region of styleRegions(text, file)) {
    const css = region.text;

    /* ① 未定义变量且无回退 */
    for (const m of css.matchAll(/var\([ \t]*(--[\w-]+)([^)]*)\)/g)) {
      if (defs.has(m[1].slice(2)) || hasFallback(m[2])) continue;
      add('undefined-var', region.offset + m.index, m[0]);
    }

    /* 声明级判据 */
    for (const m of css.matchAll(/(?:^|[;{])[ \t\r\n]*([-a-zA-Z]+)[ \t]*:[ \t]*([^;}]+)/g)) {
      const prop = m[1].trim();
      const value = m[2].trim();
      const at = region.offset + m.index;
      const snippet = `${prop}: ${value}`;
      if (prop.startsWith('--')) continue; // 令牌定义处不算违规

      /* ② 硬编码颜色 */
      if (COLOR_PROP.test(prop) && HARD_COLOR.test(value)) {
        add('hardcoded-color', at, snippet);
      }
      /* ③ 私写圆角（50% 是形状不是圆角令牌；0/auto 不算） */
      if (/(^|[-])radius/.test(prop) && LENGTH.test(value) && !/var\(/.test(value) && !/^0(?:px)?$/.test(value)) {
        add('radius', at, snippet);
      }
      /* ④ 私写阴影 */
      if (/^(box-shadow|text-shadow)$/.test(prop) && value !== 'none' && LENGTH.test(value) && !/var\(--e/.test(value)) {
        add('shadow', at, snippet);
      }
      /* ⑤ z-index 裸数字 */
      if (prop === 'z-index' && /^\d+$/.test(value)) {
        add('z-index', at, snippet);
      }
    }

    /* ⑥ 断点裸数字 */
    for (const m of css.matchAll(/@media[^{]*(?:min|max)-width[ \t]*:[ \t]*([^)\s]+)/g)) {
      if (!LENGTH.test(m[1]) || /var\(|\$/.test(m[1])) continue;
      add('breakpoint', region.offset + m.index, `@media ... ${m[1]}`);
    }
  }

  return found;
}

/** 生成稳定 key：文件|规则|片段#第几次（同名片段重复出现时逐个钉住，防止"删一增一"被抵消） */
function keyOf(file, item, occurrence) {
  return `${scaffoldRel(file)}|${item.rule}|${item.snippet}#${occurrence}`;
}

const sources = headSources();
const defs = collectDefinitions(sources);
const dirty = dirtyCount();

/* 当前违规（HEAD 版本）：key → { file, line, snippet, rule } */
const current = new Map();
const seen = new Map();
let scanned = 0;
for (const [file, text] of sources) {
  if (!/\.(vue|css|scss)$/.test(file)) continue;
  scanned += 1;
  for (const item of checkFile(text, file, defs)) {
    const base = `${scaffoldRel(file)}|${item.rule}|${item.snippet}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    current.set(keyOf(file, item, n), { ...item, file });
  }
}

const currentKeys = new Set(current.keys());

if (UPDATE) {
  const payload = {
    version: 1,
    note:
      '样式基线快照：列出 HEAD 版本里的全部存量违规，只允许减少、不允许新增。' +
      '硬判据（未定义 CSS 变量且无回退）也因存量违规暂时纳入基线；修完后应从基线移除。' +
      '重生成：npm run check:styles -- --update-baseline（基于 git HEAD，与 CI 口径一致）。',
    violations: [...currentKeys].sort()
  };
  writeFileSync(BASELINE, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(
    `OK · 样式基线已更新：${currentKeys.size} 条` +
      `（扫描 ${scanned} 个 HEAD 版本样式文件，工作区 ${dirty} 个脏路径不影响判定）`
  );
  process.exit(0);
}

if (!existsSync(BASELINE)) {
  console.error('✗ 缺少基线文件 scripts/style-baseline.json');
  console.error('  请先执行：npm run check:styles -- --update-baseline');
  process.exit(1);
}

const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const baselineKeys = new Set(baseline.violations ?? []);
const added = [...currentKeys].filter(k => !baselineKeys.has(k));
const removed = [...baselineKeys].filter(k => !currentKeys.has(k));

if (added.length) {
  const shown = added.slice(0, 40);
  for (const key of shown) {
    const item = current.get(key);
    console.error(`✗ ${scaffoldRel(item.file)}:${item.line}  [${item.rule}]  ${item.snippet.slice(0, 160)}`);
  }
  if (added.length > shown.length) console.error(`  ... 另有 ${added.length - shown.length} 条`);
  console.error(
    `\n✗ 样式守卫失败：新增 ${added.length} 条违规（基线 ${baselineKeys.size} 条）。` +
      '\n  硬判据：var(--x) 必须在定义集合里或带回退值；' +
      '\n  存量违规只减不增，修掉后执行 npm run check:styles -- --update-baseline 收紧基线。'
  );
  process.exit(1);
}

const summary =
  `OK · 样式守卫通过（扫描 ${scanned} 个 HEAD 版本样式文件，基线 ${baselineKeys.size} 条，新增 0 条` +
  `；工作区 ${dirty} 个脏路径不影响判定）`;
console.log(removed.length ? `${summary}\n  ✓ 基线可减少 ${removed.length} 条，请运行 --update-baseline 收紧快照` : summary);
process.exit(0);

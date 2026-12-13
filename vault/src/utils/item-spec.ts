/**
 * 版式规格派生（纯函数）
 *
 * 从 ItemDetail.vue 拆出：meta → ItemSpec 的解析辅助。输入普通对象，输出可序列化结构。
 * asRecord/asText 为通用文本工具，这里各自保留一份等价实现以保持函数纯度。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import type {
  ItemPlaceNode,
  ItemSpec,
  ItemSpecCanvas,
  ItemSpecGrid,
  ItemSpecRatio,
  ItemSpecRel,
  ItemSpecCollapse,
  ItemSpecAssert
} from '@/theme/views/item';
import { readBlockMeta } from './meta-blocks';

const DIR_TEXT: Record<string, string> = { row: '横排', column: '竖排' };
const AXIS_TEXT: Record<string, string> = { w: '宽', h: '高' };
const EDGE_TEXT: Record<string, string> = { left: '左', right: '右', top: '上', bottom: '下', center: '中' };
const ALIGN_TEXT: Record<string, string> = {
  start: '交叉首端',
  center: '交叉居中',
  end: '交叉末端',
  stretch: '交叉撑满'
};
const JUSTIFY_TEXT: Record<string, string> = {
  start: '首端对齐',
  center: '主轴居中',
  end: '末端对齐',
  between: '两端对齐',
  around: '环绕分布'
};
const REL_TYPE_TEXT: Record<string, string> = {
  equal: '等量',
  align: '对齐',
  ratio: '占比',
  pin: '贴靠',
  overhang: '越界'
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/** 0–1 的归一化值 → 百分比字符串（`0.103` → `10.3%`），assert 框与缩略图共用 */
function asPercent(value: unknown): string {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return '0%';
  return `${Math.round(num * 1000) / 10}%`;
}

/** `352:156` → `352 / 156`（CSS `aspect-ratio` 可用形态；解析不了返回空串） */
function ratioToCss(ratio: string): string {
  const parts = ratio.split(':').map(part => Number(part.trim()));
  const [w, h] = parts;
  return parts.length === 2 && Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 ? `${w} / ${h}` : '';
}

/**
 * 把带根的名字路径切成「与 `assert.id` 同一套名字」
 *
 * `place` 的 `path` 是 `root/mid/main`（从舞台根开始），`assert` 的 `id` 是 `mid/main`
 * （从舞台下一层开始）。三处联动高亮靠同一个键对上，去掉根那一段就够了。
 */
function stripRoot(key: string, rootPath: string): string {
  return rootPath && key.startsWith(`${rootPath}/`) ? key.slice(rootPath.length + 1) : key;
}

/**
 * 去掉括号里的补充说明：`主卡（折线吃满）` → `主卡`
 *
 * `ratios.element` 是人随手写的短名，`place.label` 往往带一句解释。比例表要挂到
 * 轨道树上，只能拿去掉括号的主干去比 —— 比整串相等可靠。
 */
function baseLabel(text: string): string {
  return text.replace(/[（(][^）)]*[）)]/g, '').trim();
}

/** `rel` 一条的数值/方向读法 */
function relValue(type: string, row: Record<string, unknown>): string {
  const axis = AXIS_TEXT[asText(row.axis)] ?? '';
  const edge = EDGE_TEXT[asText(row.edge)] ?? '';
  const value = Number(row.value);
  const by = Number(row.by);
  switch (type) {
    case 'equal':
      return axis ? `等${axis}` : '等量';
    case 'align':
      return edge ? `${edge}端对齐` : '对齐';
    case 'ratio':
      return Number.isFinite(value) ? `占${axis || '尺寸'} ${Math.round(value * 100)}%` : '';
    case 'pin':
      return edge ? `贴${edge}端` : '贴靠';
    case 'overhang':
      return Number.isFinite(by) ? `越出${edge} ${Math.round(by * 100)}%` : '越界';
    default:
      return '';
  }
}

/**
 * 一轨的尺寸 → 它在同级里的占比（`72fr` → `72%`）；换不出来给空串
 *
 * `fr` 是「同级剩余空间按份数分」，所以**必须知道同级所有轨道的份数之和**才换得出来：
 * `72fr + 28fr` 的份数和是 100，`72fr` 就是 72%；写成 `3fr + 360px` 时分母一半是
 * 份数、一半是像素，没有同一个参照，怎么算都是编的 —— 那就留空。
 * 本来就写 `%` 的轨道原样返回，它已经是同级占比。
 *
 * @param size 尺寸原文
 * @param siblings 同级轨道（含自己）
 * @returns 百分比字符串（一位小数）；算不出来为空串
 */
function sharePct(size: string, siblings: Record<string, unknown>[]): string {
  const text = String(size || '').trim();
  if (/^[\d.]+%$/.test(text)) return text;

  const match = text.match(/^([\d.]+)\s*fr$/i);
  if (!match) return '';

  const sizes = siblings.map(track => String(asText(track.size) || '').trim());
  if (!sizes.length || !sizes.every(item => /^[\d.]+\s*fr$/i.test(item))) return '';

  const sum = sizes.reduce((acc, item) => acc + Number(item.replace(/fr$/i, '')), 0);
  if (!(sum > 0)) return '';
  const pct = (Number(match[1]) / sum) * 100;
  return `${Math.round(pct * 10) / 10}%`;
}

/**
 * `place` 轨道树 → 有序平铺
 *
 * 位置 = 祖先链 + 兄弟下标，所以平铺时把画树要的两件事一起算出来：
 * `rails`（每一位祖先是否还有后续兄弟 ⇒ 竖线要不要继续）、`isLast`（末枝）、
 * `depth`（缩进）。版式因此不需要递归，也不用认识 `tracks` 这个词。
 *
 * @param raw `meta.place` 原值
 * @param assertKeys `meta.assert` 里出现过的名字路径集合 —— 用来给每一轨找最近的、画在图上的祖先
 * @returns 先序遍历数组（第一条恒为舞台根；无 place 时为空）
 */
function flattenPlace(raw: unknown, assertKeys: Set<string> = new Set()): ItemPlaceNode[] {
  const out: ItemPlaceNode[] = [];
  const root = asRecord(raw);
  if (!root) return out;

  /** 根的名字路径：子轨要切掉它，才与 `assert.id` 同一套名字 */
  let rootPath = '';

  const walk = (
    node: Record<string, unknown>,
    depth: number,
    rails: boolean[],
    isLast: boolean,
    parentPath: string,
    siblings: Record<string, unknown>[]
  ): void => {
    const id = asText(node.id);
    const path = parentPath && id ? `${parentPath}/${id}` : parentPath || id;
    if (depth === 0) rootPath = path;

    // 图上画框的只有一部分轨道：自己没框就往最近的、有框的祖先挂
    const relPath = depth === 0 ? '' : stripRoot(path, rootPath);
    const segments = relPath ? relPath.split('/') : [];
    let syncKey = '';
    for (let take = segments.length; take > 0; take -= 1) {
      const candidate = segments.slice(0, take).join('/');
      if (assertKeys.has(candidate)) {
        syncKey = candidate;
        break;
      }
    }

    const tracks = (Array.isArray(node.tracks) ? node.tracks : [])
      .map(asRecord)
      .filter((track): track is Record<string, unknown> => track !== null);

    const rule: string[] = [];
    const dir = asText(node.dir);
    if (DIR_TEXT[dir]) rule.push(DIR_TEXT[dir]);
    // 间距 0 = 没设间距，写出来只是噪声（`横排 · 间距 0`）
    const gapText = asText(node.gap);
    if (gapText && !/^0(px|rem|em|%)?$/.test(gapText)) rule.push(`间距 ${gapText}`);
    const align = asText(node.align);
    if (ALIGN_TEXT[align]) rule.push(ALIGN_TEXT[align]);
    const justify = asText(node.justify);
    if (JUSTIFY_TEXT[justify]) rule.push(JUSTIFY_TEXT[justify]);

    /*
     * 布局样式：能直接抄进 CSS 的那一行（参照稿每轨写 `subgrid · gap 5fr`）。
     * 间距有两种写法 —— 设了 `gap` 数值，或单独放一条 `role:"gap"` 的轨（5fr）。
     * 后者才是「按份数切出来的缝」，两者都给时才轮得到数值。
     */
    const gapTrack = tracks.find(track => track.role === 'gap');
    const style: string[] = [];
    if (tracks.length) style.push('subgrid');
    if (dir === 'row' || dir === 'column') style.push(dir);
    const gapToken = gapTrack ? asText(gapTrack.size) : '';
    if (gapToken) style.push(`gap ${gapToken}`);
    else if (gapText && !/^0(px|rem|em|%)?$/.test(gapText)) style.push(`gap ${gapText}`);
    if (justify) style.push(`justify ${justify}`);
    if (align) style.push(`align ${align}`);

    out.push({
      id,
      path,
      relPath,
      syncKey,
      label: asText(node.label) || (node.role === 'gap' ? '间隙' : id || '未命名轨道'),
      size: asText(node.size),
      sizePct: sharePct(asText(node.size), siblings),
      // `auto` 是 CSS 关键字，不是尺寸：印在「尺寸」列里读者只会看到一串英文，
      // 换成中文之后才知道这是「高度由内容决定」。像素读数算得出来时用不到它。
      sizeRaw: asText(node.size) === 'auto' ? '自适应' : asText(node.size),
      style: style.join(' · '),
      boxW: null,
      boxH: null,
      rule: rule.join(' · '),
      // 说明由调用方按比例表同名补齐（`spec` 里那段 `ratioNotes`）：这里只看轨道树，
      // 拿不到 `meta.ratios`。
      note: '',
      isGap: node.role === 'gap',
      hasTracks: tracks.length > 0,
      depth,
      rails,
      isLast
    });

    tracks.forEach((track, index) =>
      walk(track, depth + 1, [...rails, !isLast], index === tracks.length - 1, path, tracks)
    );
  };

  walk(root, 0, [], true, '', [root]);
  return out;
}

export { asPercent, ratioToCss, stripRoot, baseLabel, relValue, sharePct, flattenPlace };

/**
 * 从条目 meta 派生完整版式规格
 * @param metaValue 条目 meta 对象
 * @returns ItemSpec
 */
export function deriveItemSpec(
  metaValue: unknown,
  opts: { hasSpecDetail: boolean; specSlotEnabled: boolean }
): ItemSpec {
  const empty: ItemSpec = {
    tech: [],
    canvas: null,
    grid: null,
    ratios: [],
    useCase: '',
    place: [],
    rel: [],
    collapse: [],
    assert: [],
    hasSpec: false
  };

  // 🔴 结构积木字段：双读兼容老扁平 meta 与新 meta.blocks['layout-structure']
  //    后面的 tech/canvas/grid/ratios/place/rel/collapse/assert/useCase 全部改从 meta 读，
  //    readBlockMeta 已负责「新结构优先、老字段回落」，因此下游零改动。
  const meta = readBlockMeta(metaValue, 'layout-structure');
  if (!Object.keys(meta).length) return empty;

  const tech = (Array.isArray(meta.tech) ? meta.tech : []).map(asText).filter(Boolean);

  const canvasRaw = asRecord(meta.canvas);
  const canvas: ItemSpecCanvas | null = canvasRaw
    ? {
        ratio: asText(canvasRaw.ratio),
        ratioCss: ratioToCss(asText(canvasRaw.ratio)),
        scaleMethod: asText(canvasRaw.scaleMethod),
        breakpoint: asText(canvasRaw.breakpoint),
        themes: (Array.isArray(canvasRaw.themes) ? canvasRaw.themes : []).map(asText).filter(Boolean)
      }
    : null;

  const gridRaw = asRecord(meta.grid);
  const grid: ItemSpecGrid | null = gridRaw
    ? {
        columns: asText(gridRaw.columns),
        rows: asText(gridRaw.rows),
        note: asText(gridRaw.note)
      }
    : null;

  // 断言框的 `id` 已经是「相对根的名字路径」：先收成集合，轨道树据此给每一轨
  // 找最近的、画在图上的祖先（`ringRow` → `rightCol`）
  const assertKeys = new Set(
    (Array.isArray(meta.assert) ? meta.assert : [])
      .map(asRecord)
      .filter((row): row is Record<string, unknown> => row !== null)
      .map(row => asText(row.id))
      .filter(Boolean)
  );

  const place = flattenPlace(meta.place, assertKeys);

  /*
   * 轨道树每行右侧的说明：取比例表里**同名**（去掉括号）那条的 `note`。
   *
   * 树行右半边原本只有 `rule`，而 `rule` 由轴的排布拼出来 —— 叶子轨既没有轴、
   * 也没有间距，于是「主卡 / 右栏 / 底部条」这几行右侧恒空，一整列看下来像数据没读到。
   * 这些轨的说明本来就写在 `ratios[].note` 里（`通栏` / `折线吃满宽度…`），同名即取。
   */
  const ratioNotes = new Map<string, string>();
  for (const row of Array.isArray(meta.ratios) ? meta.ratios : []) {
    const raw = asRecord(row);
    if (!raw) continue;
    const key = baseLabel(asText(raw.element));
    const note = asText(raw.note);
    if (key && note && !ratioNotes.has(key)) ratioNotes.set(key, note);
  }
  for (const node of place) node.note = ratioNotes.get(baseLabel(node.label)) ?? '';

  // 比例表只有人写的名字（`主卡`）、没有 id：拿去掉括号的主干去比，挂到同名轨道上。
  // 一个名字对上多条轨道时取先序第一条 —— 同一套版式里重名的多半是「卡片」这类泛称。
  const syncByLabel = new Map<string, string>();
  for (const node of place) {
    const base = baseLabel(node.label);
    if (base && !syncByLabel.has(base)) syncByLabel.set(base, node.syncKey);
  }

  const ratios: ItemSpecRatio[] = (Array.isArray(meta.ratios) ? meta.ratios : [])
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map(row => {
      const element = asText(row.element);
      const w = asText(row.w);
      const h = asText(row.h);
      return {
        element: element || '—',
        w,
        h,
        // 合并成长 × 宽一列；分母仍是父轨道，与轨道树同一读法，不换成舞台占比
        sizeText: w || h ? `${w || '—'} × ${h || '—'}` : '—',
        ref: asText(row.ref),
        note: asText(row.note),
        syncKey: syncByLabel.get(baseLabel(element)) ?? ''
      };
    });

  const placeRoot = place[0]?.path ?? '';

  // id → 中文名：`rel` 的 a/b、`collapse` 的 track、`assert` 的末段路径都靠它翻人话
  const labelOf = new Map<string, string>();
  for (const node of place) if (node.id) labelOf.set(node.id, node.label);

  const rel: ItemSpecRel[] = (Array.isArray(meta.rel) ? meta.rel : [])
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map(row => {
      const type = asText(row.type);
      const a = asText(row.a);
      const b = asText(row.b) || asText(row.of) || asText(row.to);
      return {
        typeText: REL_TYPE_TEXT[type] ?? (type || '关系'),
        a,
        aLabel: labelOf.get(a) ?? a,
        b,
        bLabel: labelOf.get(b) ?? b,
        valueText: relValue(type, row),
        note: asText(row.note)
      };
    });

  const collapse: ItemSpecCollapse[] = (Array.isArray(meta.collapse) ? meta.collapse : [])
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map(row => {
      const track = asText(row.track);
      const dir = asText(row.dir);
      const to = asText(row.to);
      const change: string[] = [];
      if (to) change.push(to === 'drawer' ? '收成抽屉' : `收成 ${to}`);
      if (dir) change.push(`改${DIR_TEXT[dir] ?? dir}`);
      if (row.gap != null) change.push(`间距 ${asText(row.gap)}`);
      const at = asText(row.at);
      return {
        at: at ? `≤ ${at}px` : '—',
        track,
        trackLabel: labelOf.get(track) ?? track,
        changeText: change.join(' · ') || '—',
        note: asText(row.note)
      };
    });

  const assert: ItemSpecAssert[] = (Array.isArray(meta.assert) ? meta.assert : [])
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map(row => {
      const id = asText(row.id);
      const box = (Array.isArray(row.box) ? row.box : []).map(Number);
      const [x = 0, y = 0, w = 0, h = 0] = box;
      const leaf = id.split('/').pop() ?? '';
      const fullLabel = labelOf.get(leaf) ?? id;
      return {
        id,
        // 框里印短名：`主卡（折线吃满）` 这类括号里的是备注，不是元素名 ——
        // 30px 高的细条上多这五个字，字号就得缩到看不清（点名与备注分家见轨道树）。
        label: baseLabel(fullLabel) || id,
        syncKey: stripRoot(id, placeRoot),
        rect: { left: asPercent(x), top: asPercent(y), width: asPercent(w), height: asPercent(h) },
        posText: `x ${asPercent(x)} · y ${asPercent(y)}`,
        sizeText: `${asPercent(w)} × ${asPercent(h)}`,
        w,
        h,
        /*
         * 够宽够高才把读数印进框里。门槛按「塞得下 11px 字且不把 label 挤没」定：
         * 宽 16% 以下或高 8% 以下都是细条/窄柱，印上去就是两个词叠在一起。
         */
        roomy: w >= 0.16 && h >= 0.08
      };
    });

  /*
   * 轨道树每一轨的像素读数从哪来：库里只有「占父轨道的比例」，没有像素 ——
   * 像素只能借 `assert` 的框反推。自己没画框的容器轨（`中段` 就只有一个 4.9fr）
   * 取**子孙框的并集**：容器本来就是由子框围出来的，并集就是它在舞台上的位置。
   * 一条子框都没有的叶子轨（`左端` / `右端` 是 auto）算不出，留空由版式退回
   * `sizeRaw`，绝不编一个数出来。
   */
  if (assert.length) {
    const boxes = (Array.isArray(meta.assert) ? meta.assert : [])
      .map(asRecord)
      .filter((row): row is Record<string, unknown> => row !== null)
      .map(row => {
        const box = (Array.isArray(row.box) ? row.box : []).map(Number);
        return { id: asText(row.id), x: box[0] ?? 0, y: box[1] ?? 0, w: box[2] ?? 0, h: box[3] ?? 0 };
      });

    for (const node of place) {
      if (!node.relPath) {
        node.boxW = 1;
        node.boxH = 1;
        continue;
      }
      let x0 = Number.POSITIVE_INFINITY;
      let y0 = Number.POSITIVE_INFINITY;
      let x1 = Number.NEGATIVE_INFINITY;
      let y1 = Number.NEGATIVE_INFINITY;
      for (const item of boxes) {
        if (item.id !== node.relPath && !item.id.startsWith(`${node.relPath}/`)) continue;
        x0 = Math.min(x0, item.x);
        y0 = Math.min(y0, item.y);
        x1 = Math.max(x1, item.x + item.w);
        y1 = Math.max(y1, item.y + item.h);
      }
      if (x1 <= x0) continue;
      node.boxW = x1 - x0;
      node.boxH = y1 - y0;
    }
  }

  const useCase = asText(meta.useCase);

  // 规格板块两种开启方式：① 旧模板的 detailSections:['spec']；② 模板槽位声明
  // display.renderer:'spec'（绑定 layout-spec 积木）。两种开启态由调用方传入，
  // 本函数保持纯函数：输出只依赖入参，不读组件响应式状态。
  const hasSpec =
    (opts.hasSpecDetail || opts.specSlotEnabled) &&
    Boolean(
      tech.length ||
      canvas ||
      grid ||
      ratios.length ||
      place.length ||
      rel.length ||
      collapse.length ||
      assert.length ||
      useCase
    );

  return { tech, canvas, grid, ratios, useCase, place, rel, collapse, assert, hasSpec };
}

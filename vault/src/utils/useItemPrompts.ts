/**
 * 条目详情页 · AI 复现提示词与入库说明生成
 *
 * 从 ItemDetail.vue 拆出：把结构化 spec 反写成自洽提示词。
 * 内容全部来自 spec 与品类常量，不写死某个模板的字段字面量。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, type Ref } from 'vue';
import type { VaultItem } from '@/api/types';
import type { ItemSpec } from '@/theme/views/item';
import { ROLE_META, ROLE_GROUPS, ROLES, roleLabel } from '@/constants/vault';
import { useTaxonomyStore } from '@/stores/taxonomy';
import { readBlockMeta } from './meta-blocks';

export interface ItemPromptsOptions {
  item: Ref<VaultItem | null>;
  spec: Ref<ItemSpec>;
  kindName: Ref<string>;
  hasDetailSection: (key: string) => boolean;
}

export function useItemPrompts(opts: ItemPromptsOptions) {
  const { item, spec, kindName, hasDetailSection } = opts;
  const taxonomy = useTaxonomyStore();

  const promptText = computed<string>(() => {
    if (!hasDetailSection('prompt')) return '';
    const data = item.value;
    if (!data) return '';
    // 作者手改过就用手改的（新结构存 meta.blocks['layout-prompt'].prompt，老条目在 meta.prompt），
    // 没改过才按结构化字段现算。
    const custom = readBlockMeta(data.meta, 'layout-prompt').prompt;
    if (typeof custom === 'string' && custom.trim()) return custom;
    const s = spec.value;
    if (!s.hasSpec) return '';

    const out: string[] = [];
    out.push(
      `请按下面这份描述复刻一个「${kindName.value}」类界面：只输出一个自包含的 HTML 文件` +
        `（CSS 内联，不引外部库、不用框架），结构要与它同构。`
    );

    out.push('', '## 资产');
    out.push(`- 标题：${data.title || '(未命名)'}`);
    out.push(`- 模板：${kindName.value}`);
    if (s.useCase) out.push(`- 适用：${s.useCase}`);
    if (s.tech.length) out.push(`- 技术栈：${s.tech.join(' / ')}`);
    if (s.canvas?.scaleMethod) out.push(`- 缩放方式：${s.canvas.scaleMethod}`);

    const canvas = s.canvas;
    if (canvas && (canvas.ratio || canvas.breakpoint || canvas.themes.length)) {
      out.push('', '## 画布');
      if (canvas.ratio) {
        const css = canvas.ratioCss ? `（aspect-ratio: ${canvas.ratioCss}）` : '';
        out.push(`- 宽高比：${canvas.ratio}${css}`);
      }
      if (canvas.breakpoint) out.push(`- 断点：${canvas.breakpoint}`);
      if (canvas.themes.length) out.push(`- 配色：${canvas.themes.join(' / ')}`);
    }

    const grid = s.grid;
    if (grid && (grid.columns || grid.rows || grid.note)) {
      out.push('', '## 行列切分');
      if (grid.columns) out.push(`- 列：${grid.columns}`);
      if (grid.rows) out.push(`- 行：${grid.rows}`);
      if (grid.note) out.push(`- 说明：${grid.note}`);
    }

    if (s.place.length) {
      out.push('', '## 轨道树（缩进 = 层级，括号里是机器路径）');
      for (const node of s.place) {
        // 尺寸带上同级占比：`72fr` 单独交给别人等于没给，他得自己去数同级份数和
        const size = node.size
          ? `${node.size}${node.sizePct && node.sizePct !== node.size ? `（同级 ${node.sizePct}）` : ''}`
          : '';
        const facts = [size, node.rule].filter(Boolean).join(' · ');
        const key = node.relPath ? `（${node.relPath}）` : '';
        out.push(`${'  '.repeat(node.depth)}- ${node.label}${key}${facts ? ` — ${facts}` : ''}`);
      }
    }

    if (s.ratios.length) {
      out.push('', '## 尺寸定义（宽 / 高均以父轨道的可用空间为分母）');
      for (const row of s.ratios) {
        const size = [row.w ? `宽 ${row.w}` : '', row.h ? `高 ${row.h}` : ''].filter(Boolean).join(' · ');
        const note = row.note || row.ref;
        out.push(`- ${row.element}：${size || '—'}${note ? `（${note}）` : ''}`);
      }
    }

    if (s.assert.length) {
      out.push('', '## 验收坐标（相对舞台左上角，x / y / 宽 / 高 均为百分比）');
      for (const box of s.assert) out.push(`- ${box.label}：${box.posText} · ${box.sizeText}`);
    }

    if (s.collapse.length) {
      out.push('', '## 断点收拢');
      for (const row of s.collapse) {
        const note = row.note ? `（${row.note}）` : '';
        out.push(`- ${row.at}：${row.trackLabel} · ${row.changeText}${note}`);
      }
    }

    if (s.rel.length) {
      out.push('', '## 流外约束（表达不了的位置关系）');
      for (const row of s.rel) {
        const value = row.valueText ? `（${row.valueText}）` : '';
        const note = row.note ? `；${row.note}` : '';
        out.push(`- ${row.typeText}：${row.aLabel} → ${row.bLabel}${value}${note}`);
      }
    }

    out.push('', '## 输出要求');
    out.push(
      '- 结构照抄「轨道树」：缩进就是嵌套层级，父轨道的排布规则决定子轨道怎么排；class 名按路径起（`mid/right` → `.mid-right`），不要另造层级。'
    );
    out.push(
      '- 尺寸只用 fr / % / px，与「尺寸定义」一致；轨道之间的间距写在间隙轨道上，不要用 margin / gap 另凑一份。'
    );
    out.push('- 叶子块只放一行占位文字，不放真实业务数据、不引外链图片。');
    if (canvas?.breakpoint) out.push(`- ${canvas.breakpoint} 处按「断点收拢」一节收缩，不要在别处另设断点。`);
    out.push('- 生成后按「验收坐标」逐个核对主块的位置与尺寸，误差不超过 2%；对不上就改尺寸，不要改坐标。');

    return out.join('\n');
  });

  /* ── AI 入库提示词 ──────────────────────────────────────────────────────
   *
   * 与上面那份方向相反：那份是「照着这个结构画一遍」，这份是「照着这套约定写一份
   * 能进库的数据」。用户真正的用途是把这段话丢给别的模型，让它产出一份 JSON，
   * 自己再灌进库 —— 所以它必须把**两个接口的顺序、字段上限、kind/role 闭集、
   * meta 的结构约定、跨字段的一致性硬约束**全讲清楚。
   *
   * [!] 品类清单从 taxonomy store（服务端下发）/ role 清单从 `ROLE_GROUPS` / `ROLE_META` 生成，不手抄 ——
   *    后端加一个 kind 或 role，这段话跟着变，否则就成了教 AI 写一个传不上去的结构。
   * [!] `meta` 的键名必须写死：服务端只校验 meta 是 object（`items.js` 的 `META_BODY`），
   *    结构对不对全靠这份约定，后端不会替你拦。
   * [!] 分母差异那一条不能删：`ratios` 按父轨道、`assert` 按舞台，同一块两处数值不等，
   *    不先说明，收到的数据里这两组数一定互相打架。
   */

  /**
   * 入库说明（给**作者**的，不渲染在页面上）
   *
   * [!] 这份不是页面内容：它教的是「AI 该往库里写什么」，读者是拿着这份说明去喂模型的人，
   *    不是浏览这个条目的访客。所以只出现在编辑弹窗（作者自己的工具位）里，
   *    页面上只留「复刻结构」那一份 —— 那份是给访客/其他 AI 复现用的，属于页面内容。
   */
  const uploadPromptText = computed<string>(() => {
    const out: string[] = [];

    out.push(
      '你是往「藏宝阁」写数据的助手。任务：把一份设计资产写进这个库，让它能被库页面渲染、' + '也能被其他 AI 照着复刻。'
    );
    out.push('只输出一个 JSON（格式见最后一节），不要输出解释文字，不要包 Markdown 代码块。');

    out.push('', '## 第一步：建条目（POST /api/vault/v1/items）');
    out.push('必填 kind、title；其余可选。字段与上限：');
    out.push('- kind：品类闭集，只能取下列之一');
    for (const meta of taxonomy.kinds) out.push(`  - ${meta.key}（${meta.name}）：${meta.hint}`);
    out.push('- title：≤200 字，写成人能一眼认出这是什么的那句话');
    out.push('- summary：≤4000 字，一段话讲清它长什么样、用在什么场景；不要复述标题');
    out.push('- collectionId：整数或 null。先查目录拿 id，不要猜；猜错会挂到别人的集合下');
    out.push('- tags：≤30 个，每个 ≤40 字，按「界面元素名 / 视觉特征 / 适用场景」三类取');
    out.push('- status：draft（草稿）| ready（就绪）| archived（归档）。写完再置 ready');
    out.push('- visibility：private | public。public 表示同库其他人可读，不代表公网可访问');
    out.push('返回体里的 publicId 是后面所有调用的路径键。');

    out.push('', '## 第二步：挂文件（POST /api/vault/v1/items/<publicId>/files?role=<role>）');
    out.push('multipart 上传，字段名 file。role 是闭集。**同一个 role 可以挂多个文件**，');
    out.push('按上传先后排，第一张是主图；多张效果图就往同一个 role 上多传几次。');
    out.push('取第 N 张（0 基）用 GET /files/<role>?i=N，不传 i 就是第一张。');
    for (const group of ROLE_GROUPS) {
      const roles = ROLES.filter(role => ROLE_META[role]?.group === group.id);
      if (!roles.length) continue;
      out.push(`- ${group.name}：${roles.map(role => `${role} ${roleLabel(role)}`).join(' / ')}`);
    }
    out.push('各品类的必需文件（`|` 表示任一即可）：');
    for (const meta of taxonomy.kinds) {
      if (!meta.required.length) {
        out.push(`- ${meta.name}：无必需文件，资料放 attachment`);
        continue;
      }
      out.push(`- ${meta.name}：${meta.required.join(meta.requiredAny ? ' 或 ' : ' + ')}`);
    }
    out.push('图片一律挂 visual 组的 role（页面拿它当首屏大图），不要塞进 attachment。');

    out.push('', '## meta 该写成什么结构');
    out.push('meta 是自由 object，服务端不会校验内部 — 但这套界面按下面的键读，缺键就是不显示。');
    out.push('- tech：string[]，技术栈或呈现方式（如 纯 HTML+CSS / 无依赖）');
    out.push('- canvas：{ ratio, scaleMethod, breakpoint, themes }');
    out.push('  ratio 写成 宽:高（如 352:156），页面据此锁住舞台比例；');
    out.push('  breakpoint 只写一个（如 820px），全站断点只在这处声明；themes 是配色名数组');
    out.push('- grid：{ columns, rows, note }，如 columns 72fr 5fr 23fr、rows auto 4.0fr 2.8fr');
    out.push('  fr = 同级剩余空间按份数分；同级全是 fr 时，份数之和就是 100%');
    out.push('- place：轨道树，一个根节点，子轨道放进 tracks 数组递归下去');
    out.push('  节点形状 { id, label, size, dir, gap, align, justify, role, tracks }');
    out.push('  id 用英文短名（topbar / main / rightCol），拼起来就是名字路径 mid/right；');
    out.push('  size 只写 fr / % / px / auto，% 的分母是父轨道的可用空间；');
    out.push('  dir 取 row / column；align 取 start / center / end / stretch；');
    out.push('  justify 取 start / center / end / between / around；');
    out.push('  纯间隙轨道写 role: gap 且不挂内容，间距写在 gap 上，不要用 margin 另凑一份');
    out.push('- ratios：[{ element, w, h, ref, note }]，w / h 以**父轨道**为分母（如 72% / 100%）');
    out.push('- rel：[{ type, a, b, axis, edge, value, by, note }]，流表达不了的关系：');
    out.push('  type 取 equal（等量）/ align（对齐）/ ratio（占父轨道比例）/ pin（贴边）/ overhang（故意越界）');
    out.push('- collapse：[{ at, track, change, note }]，断点处这棵树怎么收：');
    out.push('  change 取 stack（竖排堆叠）/ drawer（收成抽屉）/ hide（隐藏）/ wrap（换行）');
    // [!] 字段名是 **box**，不是 rect：详情页读的是 `row.box`（`spec` 那段 `Array.isArray(row.box)`）。
    //    这里曾经写成 rect，AI 照提示词写出来的框一个都不画 —— 数据合法、页面空白，最难查的那种。
    out.push('- assert：[{ id, label, box }]，box 是 [x, y, w, h]，0–1 归一化，相对**舞台**左上角；');
    out.push('  id 必须与 place 的名字路径逐字一致，对不上的那块不画框也不参与联动');
    out.push('- useCase：一句话说清什么场景该用它、什么场景不该用');

    out.push('', '## 硬约束（写错这几条，数据能存进去但页面是空的）');
    out.push('- assert 的 id 必须在 place 里存在；ratios 的 element 尽量与 place 的 id 同名才会一起高亮');
    out.push('- ratios 的分母是父轨道，assert 的分母是舞台，所以同一块在两处的百分比不相等 ——');
    out.push('  不要为了「对齐」把其中一组改成另一组的数，改完画出来就是歪的');
    out.push('- 品类必需的文件必须全部挂上，缺一个详情页就显示「缺文件」');
    out.push('- meta 里只写结构与尺寸，不写渲染用的 CSS、不写真实业务数据');

    out.push('', '## 输出格式');
    out.push('{');
    out.push('  "item": { "kind": "...", "title": "...", "summary": "...", "tags": ["..."],');
    out.push('            "status": "ready", "visibility": "private", "meta": { ... } },');
    out.push('  "files": [ { "role": "preview", "path": "效果图.png" }, { "role": "source", "path": "index.html" } ]');
    out.push('}');

    return out.join('\n');
  });

  return { promptText, uploadPromptText };
}

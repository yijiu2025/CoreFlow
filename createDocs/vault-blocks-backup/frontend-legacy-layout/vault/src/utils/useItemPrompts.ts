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
import { blockOther } from './item-blocks';

export interface ItemPromptsOptions {
  item: Ref<VaultItem | null>;
  spec: Ref<ItemSpec>;
  kindName: Ref<string>;
  hasDetailSection: (key: string) => boolean;
}

export function useItemPrompts(opts: ItemPromptsOptions) {
  const { item, spec, kindName, hasDetailSection } = opts;

  const promptText = computed<string>(() => {
    if (!hasDetailSection('prompt')) return '';
    const data = item.value;
    if (!data) return '';
    // 作者手改过就用手改的（存 `layout-prompt` 积木的 `other.prompt`），
    // 没改过才按结构化字段现算。
    const custom = blockOther(data.blocks, 'layout-prompt').prompt;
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
   * 自己再灌进库 —— 所以它必须把**两个接口的顺序、字段上限、模板绑定的积木、
   * fieldSchema 白名单、role 来源、blocks 的结构约定**全讲清楚。
   *
   * [!] 模板/积木/字段/role 都从后端接口查（`/templates` 的 `blocks[].fieldSchema`、
   *    `blocks[].fileSlots`），不手抄闭集 —— 模板换一套字段名，这份说明也不会过时。
   * [!] 2026-12-13 新契约已删除 `kind` / `meta` / `slotContents` / `status`：
   *    条目数据只认 `blocks:[{blockCode, other, files}]`，`other` 由积木 fieldSchema 校验。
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

    out.push('', '## 第一步：查模板与积木契约（GET /api/vault/v1/templates）');
    out.push('模板即类别：每个模板 `blocks[]` 声明了它绑定的积木 `blockCode`、该积木的 `fieldSchema`（other 字段契约）');
    out.push('与 `fileSlots`（文件角色契约）。先查清单再写数据，不要凭印象猜 blockCode / 字段名 / role。');

    out.push('', '## 第二步：建条目（POST /api/vault/v1/items）');
    out.push('必填 templateCode、title；其余可选。字段与上限：');
    out.push('- templateCode：模板编码。必须存在于 GET /api/vault/v1/templates 的清单里，填错后端会拒');
    out.push('- title：≤200 字，写成人能一眼认出这是什么的那句话');
    out.push('- summary：≤4000 字，一段话讲清它长什么样、用在什么场景；不要复述标题');
    out.push('- collectionId：整数或 null。先查目录拿 id，不要猜；猜错会挂到别人的集合下');
    out.push('- tags：≤30 个，每个 ≤40 字，按「界面元素名 / 视觉特征 / 适用场景」三类取');
    out.push('- visibility：public | vip_only | admin_only（三档闭集）。public 表示同库其他登录用户可读，不代表公网可访问');
    out.push('  默认 public；填 vip_only / admin_only 需当前会员档权益允许，否则后端会拒');
    out.push('- blocks：[{ blockCode, other, files }]；blockCode 必须是所选模板绑定的积木，未绑定的 code 后端直接 400');
    out.push('返回体里的 publicId 是后面所有调用的路径键。');

    out.push('', '## 第三步：挂文件（POST /api/vault/v1/items/<publicId>/files?role=<role>）');
    out.push('multipart 上传，字段名 file。**role 必须出现在该模板某个积木的 `fileSlots[].slot`（或积木语义兜底）里**，');
    out.push('不在声明里后端返回 INVALID_ROLE。**同一个 role 可以挂多个文件**，按上传先后排，第一张是主图；');
    out.push('多张效果图就往同一个 role 上多传几次。取第 N 张（0 基）用 GET /files/<role>?i=N，不传 i 就是第一张。');
    out.push('常见 role 分组（具体以模板 fileSlots 为准）：');
    for (const group of ROLE_GROUPS) {
      const roles = ROLES.filter(role => ROLE_META[role]?.group === group.id);
      if (!roles.length) continue;
      out.push(`- ${group.name}：${roles.map(role => `${role} ${roleLabel(role)}`).join(' / ')}`);
    }
    out.push('图片一律挂 visual 组的 role（页面拿它当首屏大图），不要塞进 attachment。');

    out.push('', '## blocks 该写成什么结构');
    out.push('每个积木的数据分两半：`other`（结构化字段，进 fieldSchema 校验）与 `files`（文件引用）。');
    out.push('- other 的键必须全部落在该积木 fieldSchema 声明的 key 内，未声明键后端 400；');
    out.push('- 必填字段新建时必须给；更新时不能把必填字段清空成 ""；');
    out.push('- 字符串 ≤ 8000 字、数组 ≤ 200 项、嵌套深度 ≤ 3 层，禁止 __proto__ / constructor / prototype 键；');
    out.push('- 文件不进 other：走 files 槽位（上传接口按 role 挂到条目，或建条目时传 files 引用）；');
    out.push('- 字段类型支持 string / text / number / boolean / color / enum / array / object / json / markdown。');
    out.push('内置类型模板的典型字段（仅作理解，实际以所选模板返回的 fieldSchema 为准）：');
    out.push('- layout-structure：tech(string[])、canvas({ ratio, scaleMethod, breakpoint, themes })、');
    out.push('  grid({ columns, rows, note })、place(轨道树)、ratios、rel、collapse、assert、useCase');
    out.push('  · canvas.ratio 写成 宽:高（如 352:156），页面据此锁住舞台比例；breakpoint 只写一个（如 820px）；');
    out.push('  · grid 的 fr = 同级剩余空间按份数分，同级全是 fr 时份数之和就是 100%；');
    out.push('  · place 节点形状 { id, label, size, dir, gap, align, justify, role, tracks }，size 只写 fr / % / px / auto，');
    out.push('    % 的分母是父轨道可用空间，纯间隙轨道写 role:gap 且不写内容；');
    out.push('  · ratios：[{ element, w, h, ref, note }]，w / h 以**父轨道**为分母；');
    out.push('  · rel：[{ type, a, b, axis, edge, value, by, note }]，type 取 equal / align / ratio / pin / overhang；');
    out.push('  · collapse：[{ at, track, change, note }]，change 取 stack / drawer / hide / wrap；');
    out.push('  · assert：[{ id, label, box }]，box 是 [x, y, w, h] 的 0–1 归一化坐标（相对**舞台**左上角）；');
    out.push('    id 必须与 place 的名字路径逐字一致，对不上的那块不画框也不参与联动；');
    out.push('  · ratios 的分母是父轨道、assert 的分母是舞台，同一块在两处的百分比不相等 —— 不要互相「对齐」；');
    out.push('- layout-specbar：specbar（[{ label, value }] 指标条）');
    out.push('- layout-overview：interactions（string[]，动态预览交互提示）、replicatePrompt / params / usage 等 AI 描述字段');

    out.push('', '## 硬约束（写错这几条，数据能存进去但页面是空的）');
    out.push('- blockCode 必须是模板已绑定积木；other 的键必须在 fieldSchema 里；未提交的块保持原值（局部更新）；');
    out.push('- 文件 role 必须在该积木 fileSlots 声明里；缺必需文件条目照样能存，但页面会缺对应展示；');
    out.push('- other 里只写结构与尺寸，不写渲染用的 CSS、不写真实业务数据、不放外链图片。');

    out.push('', '## 输出格式');
    out.push('{');
    out.push('  "item": {');
    out.push('    "templateCode": "<GET /templates 里的模板 code>",');
    out.push('    "title": "...", "summary": "...", "tags": ["..."], "visibility": "public",');
    out.push('    "blocks": [');
    out.push('      { "blockCode": "layout-structure", "other": { "tech": ["纯 HTML+CSS"], "canvas": { "ratio": "352:156" } } }');
    out.push('    ]');
    out.push('  },');
    out.push('  "files": [ { "role": "<模板 fileSlots 声明的 role>", "path": "封面.png" } ]');
    out.push('}');

    return out.join('\n');
  });

  return { promptText, uploadPromptText };
}

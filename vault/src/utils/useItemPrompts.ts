/**
 * 条目详情页 · 入库说明生成
 *
 * 从 ItemDetail.vue 拆出：把「AI 该往库里写什么」写成一份给作者的说明。
 * 模板/积木/字段/role 全部来自后端接口与积木契约，不写死任何具体积木 code（role 也全部由积木 fileSlots 定义）。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed } from 'vue';

export function useItemPrompts() {
  /* ── AI 入库提示词 ──────────────────────────────────────────────────────
   *
   * 用户真正的用途是把这段话丢给别的模型，让它产出一份 JSON，自己再灌进库 ——
   * 所以它必须把**两个接口的顺序、字段上限、模板绑定的积木、fieldSchema 白名单、
   * role 来源、blocks 的结构约定**全讲清楚。
   *
   * [!] 模板/积木/字段/role 都从后端接口查（`/templates` 的 `blocks[].fieldSchema`、
   *    `blocks[].fileSlots`），不手抄闭集 —— 模板换一套字段名，这份说明也不会过时。
   * [!] 条目数据只认 `blocks:[{blockCode, other, files}]`，`other` 由积木 fieldSchema 校验。
   */

  /**
   * 入库说明（给**作者**的，不渲染在页面上）
   *
   * [!] 这份不是页面内容：它教的是「AI 该往库里写什么」，读者是拿着这份说明去喂模型的人，
   *    不是浏览这个条目的访客。所以只出现在编辑弹窗（作者自己的工具位）里。
   */
  const uploadPromptText = computed<string>(() => {
    const out: string[] = [];

    out.push(
      '你是往「藏宝阁」写数据的助手。任务：把一份设计资产写进这个库，让它能被库页面渲染、' + '也能被其他 AI 照着复刻。'
    );
    out.push('只输出一个 JSON（格式见最后一节），不要输出解释文字，不要包 Markdown 代码块。');

    out.push('', '## 第一步：查模板与积木契约（GET /api/vault/v1/templates）');
    out.push(
      '模板即类别：每个模板 `blocks[]` 声明了它绑定的积木 `blockCode`、该积木的 `fieldSchema`（other 字段契约）'
    );
    out.push('与 `fileSlots`（文件角色契约）。先查清单再写数据，不要凭印象猜 blockCode / 字段名 / role。');

    out.push('', '## 第二步：建条目（POST /api/vault/v1/items）');
    out.push('必填 templateCode、title；其余可选。字段与上限：');
    out.push('- templateCode：模板编码。必须存在于 GET /api/vault/v1/templates 的清单里，填错后端会拒');
    out.push('- title：≤200 字，写成人能一眼认出这是什么的那句话');
    out.push('- summary：≤4000 字，一段话讲清它长什么样、用在什么场景；不要复述标题');
    out.push('- collectionId：整数或 null。先查目录拿 id，不要猜；猜错会挂到别人的集合下');
    out.push('- tags：≤30 个，每个 ≤40 字，按「界面元素名 / 视觉特征 / 适用场景」三类取');
    out.push(
      '- visibility：public | vip_only | admin_only（三档闭集）。public 表示同库其他登录用户可读，不代表公网可访问'
    );
    out.push('  默认 public；填 vip_only / admin_only 需当前会员档权益允许，否则后端会拒');
    out.push('- blocks：[{ blockCode, other, files }]；blockCode 必须是所选模板绑定的积木，未绑定的 code 后端直接 400');
    out.push(
      '返回 `{ item }`，`item.publicId` 是后面所有调用的路径键（`item` 内含 `files` / `blocks` / `collection` / `permissions`）。'
    );

    out.push('', '## 第三步：挂文件（POST /api/vault/v1/items/<publicId>/files?role=<role>）');
    out.push(
      'multipart 上传，字段名 file。**role 全部由积木自己定义**：必须在该条目模板绑定的某个积木的 `fileSlots` 里声明，'
    );
    out.push(
      '不在声明里后端返回 INVALID_ROLE（槽位声明 `allowCustomRoles: true` 时也接受合法命名的自定义 role，如「左视图」）。'
    );
    out.push('**同一个 role 可以挂多个文件**，按上传先后排，第一张是主图；');
    out.push('多张效果图就往同一个 role 上多传几次。取第 N 张（0 基）用 GET /files/<role>?i=N，不传 i 就是第一张。');
    out.push('可用 role 以 GET /api/vault/v1/templates 返回的该模板 `blocks[].fileSlots` 为准，不要凭印象猜；');
    out.push(
      'POST 上传前拿不准时，可看 GET /api/vault/v1/taxonomy 的 `roles[]`（按启用积木 fileSlots 聚合的只读清单）。'
    );

    out.push('', '## blocks 该写成什么结构');
    out.push('每个积木的数据分两半：`other`（结构化字段，进 fieldSchema 校验）与 `files`（文件引用）。');
    out.push('- other 的键必须全部落在该积木 fieldSchema 声明的 key 内，未声明键后端 400；');
    out.push('- 必填字段新建时必须给；更新时不能把必填字段清空成 ""；');
    out.push('- 字符串 ≤ 8000 字、数组 ≤ 200 项、嵌套深度 ≤ 3 层，禁止 __proto__ / constructor / prototype 键；');
    out.push('- 文件不进 other：走 files 槽位（上传接口按 role 挂到条目，或建条目时传 files 引用）；');
    out.push('- 字段类型支持 string / text / number / boolean / color / enum / array / object / json / markdown。');
    out.push('每个积木的字段名与类型，直接看 GET /api/vault/v1/templates 返回的 fieldSchema，不要照抄别处的示例。');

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
    out.push('      { "blockCode": "<模板绑定的积木 code>", "other": { "<fieldSchema 声明的 key>": "..." } }');
    out.push('    ]');
    out.push('  },');
    out.push('  "files": [ { "role": "<模板 fileSlots 声明的 role>", "path": "封面.png" } ]');
    out.push('}');

    return out.join('\n');
  });

  return { uploadPromptText };
}

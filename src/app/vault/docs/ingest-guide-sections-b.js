/**
 * 入库规范章节渲染器 · 第 7-11 章（从 ingest-guide.js 拆出）。
 * 每个函数只往 lines 推自己那一章；baseUrl 由参数注入。
 * 章节边界与拆分前逐字一致，输出用字节比对守住。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { code, table, block, COMMON_MISTAKES } from './ingest-guide-shared.js';
import { KINDS, ROLES } from '../utils/kind.js';

function section6(lines, baseUrl) {
  // ── 6 ────────────────────────────────────────────────────────
  lines.push('## 6. meta 字段契约');
  lines.push('');
  lines.push(
    '`meta` 是一个 JSON 对象，只放该 kind 用得上的键。**没在下面列出的键不要传**（传了也只是躺在库里没人读）。'
  );
  lines.push('所有嵌套结构必须是**真正的 JSON 对象/数组**，不要传字符串化的 JSON。');
  lines.push('');
  lines.push('### 6.1 通用：模板参数 vars');
  lines.push('');
  lines.push('`vars` 描述「这份模板有哪些填空位」，下游 AI 读了才知道怎么用。每个键是一个变量，值是对象：');
  lines.push('');
  lines.push(
    ...table(
      ['键', '含义'],
      [
        [
          '`type`',
          '**必填**，只能是 ' +
            code('string') +
            ' / ' +
            code('number') +
            ' / ' +
            code('boolean') +
            ' / ' +
            code('color') +
            ' / ' +
            code('enum') +
            ' / ' +
            code('array') +
            ' / ' +
            code('object')
        ],
        ['`label`', '给人看的字段名'],
        ['`default`', '默认值'],
        ['`values`', '`type=enum` 时的候选值数组'],
        ['`maxLength`', '`type=string` 时的长度上限'],
        ['`item` / `fields`', '`type=array` 时的元素类型与字段声明']
      ]
    )
  );
  lines.push('');
  lines.push(
    ...block('json', [
      '{',
      '  "title":   { "type": "string", "label": "主标题", "default": "产品名", "maxLength": 40 },',
      '  "accent":  { "type": "color",  "label": "主色",   "default": "#2563eb" },',
      '  "density": { "type": "enum",   "label": "密度",   "values": ["compact", "comfortable"], "default": "comfortable" },',
      '  "items":   { "type": "array",  "label": "卡片列表", "item": "object",',
      '               "fields": { "icon": "string", "title": "string", "desc": "string" } }',
      '}'
    ])
  );
  lines.push('');
  lines.push('### 6.2 各 kind 的专属字段');
  lines.push('');
  lines.push(
    '**`layout` / `component`** — 技术栈与参数位。`interactions` 写这件东西支持哪些操作（字符串数组），详情页动态预览下方那行提示**直接读它**，不是框架写死的：'
  );
  lines.push('');
  lines.push(
    ...block('json', [
      '{ "tech": ["vue3", "tailwind"], "vars": { "title": { "type": "string", "label": "主标题" } },',
      '  "interactions": ["点击卡片居中", "左右箭头", "键盘方向键", "鼠标滚轮", "触摸横滑"] }'
    ])
  );
  lines.push('');
  lines.push(
    '**`theme`** — `tokens` 是「语义名 → 值」的扁平对象，同一个含义全库用同一个名字（`bg` / `fg` / `accent` / `muted` / `border`）：'
  );
  lines.push('');
  lines.push(
    ...block('json', [
      '{',
      '  "mode": "dark",',
      '  "tokens": {',
      '    "bg": "#0b0f19", "fg": "#e5e7eb", "accent": "#2563eb",',
      '    "muted": "#6b7280", "border": "#1f2937", "radius": "12px", "font": "Inter"',
      '  }',
      '}'
    ])
  );
  lines.push('');
  lines.push('**`image`** — 宽高比与风格，便于按尺寸筛：');
  lines.push('');
  lines.push(...block('json', ['{ "width": 1536, "height": 1024, "ratio": "3:2", "style": ["cyberpunk", "neon"] }']));
  lines.push('');
  lines.push('**`model3d`** — 面数、格式、已提供的视图（见第 9 节）：');
  lines.push('');
  lines.push(
    ...block('json', [
      '{',
      '  "format": "glb", "polygons": 42000, "textures": 3,',
      '  "turnaround": { "front": true, "back": true, "left": true, "right": false, "top": false, "bottom": false }',
      '}'
    ])
  );
  lines.push('');
  lines.push('**`drama`** — 分集、角色、生成参数（见第 8 节）：');
  lines.push('');
  lines.push(
    ...block('json', [
      '{',
      '  "episodes": [{ "no": 1, "title": "第一话", "shots": 24, "durationMs": 95000 }],',
      '  "characters": [{ "name": "主角", "ref": "<另一个条目的 publicId>" }],',
      '  "genParams": { "model": "...", "seed": 12345, "style": "anime" }',
      '}'
    ])
  );
  lines.push('');
  lines.push('**`prompt`** — 提示词正文就写在 `summary` 里（把整段 prompt 原样放进去），参数位放 `vars`：');
  lines.push('');
  lines.push(
    ...block('json', [
      '{',
      '  "model": "任意图像模型", "negative": "low quality, blurry",',
      '  "vars": { "subject": { "type": "string", "label": "主体" }, "ratio": { "type": "enum", "values": ["16:9", "1:1"], "default": "16:9" } }',
      '}'
    ])
  );
  lines.push('');
  lines.push('**`spec`** — 适用范围，便于判断「这条规范管不管我」：');
  lines.push('');
  lines.push(...block('json', ['{ "appliesTo": ["前端", "组件库", "移动端"] }']));
  lines.push('');
  lines.push('**`dataset`** — 行数与字段结构（`schema` 的键就是列名，值是类型）：');
  lines.push('');
  lines.push(
    ...block('json', [
      '{ "rows": 12000, "lang": "zh", "schema": { "text": "string", "label": "string", "source": "string" } }'
    ])
  );
  lines.push('');
}

function section7(lines, baseUrl) {
  // ── 7 ────────────────────────────────────────────────────────
  lines.push('## 7. 写入流程：两个阶段，顺序不能反');
  lines.push('');
  lines.push('**先建条目拿 id，再逐个传文件。** 原因很实在：文件可能很大、可能传到一半断掉；');
  lines.push('元数据先落库，服务端就能立刻校验「这个 kind 允不允许这个 role」，传失败也能续传，不用整体重来。');
  lines.push('');
  lines.push('### 7.1 第一阶段：`POST /items` 交元数据，拿 `publicId`');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -H "Content-Type: application/json" \\',
      "  -d '{",
      '    "kind": "image",',
      '    "title": "赛博朋克夜景街角 1536×1024",',
      '    "summary": "竖构图的城市街角夜景：霓虹招牌 + 湿滑路面倒影，主色品红/青蓝对撞；适合海报背景、概念图参考；无人物，1536×1024，可用于印刷以外的任意场景。",',
      '    "tags": ["赛博朋克", "夜景", "霓虹", "背景"],',
      '    "meta": { "width": 1536, "height": 1024, "ratio": "3:2", "style": ["cyberpunk"] },',
      '    "visibility": "private"',
      "  }'"
    ])
  );
  lines.push('');
  lines.push('请求体字段：');
  lines.push('');
  lines.push(
    ...table(
      ['字段', '必填', '说明'],
      [
        ['`kind`', '是', '第 3 节的 ' + KINDS.length + ' 个之一'],
        ['`title`', '是', '≤ 40 字，写「是什么」'],
        ['`summary`', '是', '四要素齐全，60~200 字'],
        ['`tags`', '否', '短词数组，3~6 个'],
        ['`meta`', '否', '第 6 节的 kind 专属字段'],
        [
          '`collectionId`',
          '否',
          '集合的**数字 id**（整数），来自 `GET /api/vault/v1/collections` 的 `tree[].id`；不填就是未归类'
        ],
        ['`visibility`', '否', '`private`（默认）/ `public`。不确定就留默认，发布时再说'],
        ['`status`', '否', '不用传，默认 `draft`，走 7.3 的发布接口']
      ]
    )
  );
  lines.push('');
  lines.push('成功返回一个 JSON，里面有 `publicId`；**立刻记下来**，后面所有文件上传都挂在它下面：');
  lines.push('');
  lines.push(...block('json', ['{ "publicId": "k3M9xT4bQ2nR", "kind": "image", "fileCount": 0 }']));
  lines.push('');
  lines.push('`publicId` 是服务端返回的**不透明字符串，恰好 12 位**（大小写字母、数字，可能含 `-` 与 `_`）。');
  lines.push('**不要自己构造、不要猜、不要从别处复制** —— 它每次都是新生成的；');
  lines.push('唯一的来源就是这一步 `POST ' + baseUrl + '/items` 的返回。');
  lines.push('本文所有 id 都只是占位示例，拿示例 id 去请求只会 404，而且 404 不代表接口坏了，');
  lines.push('只代表你用了没生成过的 id。');
  lines.push('');
  lines.push('### 7.2 第二阶段：`POST /items/{publicId}/files` 逐个传文件');
  lines.push('');
  lines.push('multipart 表单，两个字段：`role`（第 5 节的闭集）+ `file`（文件本身）。**一次一个文件**。');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items/k3M9xT4bQ2nR/files" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -F "role=original" \\',
      '  -F "file=@./cyber-night.png"'
    ])
  );
  lines.push('');
  lines.push(
    '同一个 role 再传一次是**追加**，不是覆盖：按上传顺序排列，第一张是主图，多张效果图就用同一个 role 连着传。'
  );
  lines.push('（同一张内容重复上传会被去重，返回原来的那张，不新增也不报错。）');
  lines.push('');
  lines.push('### 7.3 第三阶段（可选）：发布');
  lines.push('');
  lines.push('`draft` 状态的条目只有自己看得到。要让别的账号（或别的账号的 AI）也能读到，就发布：');
  lines.push('`public` 的语义是**跨用户可读** —— 任何**已登录**用户、以及持有个人 API Token 的 AI 都能读，');
  lines.push('但仍然必须带令牌，**未登录一律 401**，不存在匿名直链，也不会生成任何静态副本文件。');
  lines.push(
    '取文件永远走 `GET ' +
      baseUrl +
      '/items/{publicId}/files/{role}`（同 role 多张时末尾加 `?i=` 取第 N 张，不带则取主图）。要发布：'
  );
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items/k3M9xT4bQ2nR/publish" \\',
      '  -H "Authorization: Bearer <令牌>"'
    ])
  );
  lines.push('');
  lines.push('发布同时把 `status` 从 `draft` 置为 `ready` 并刷新 `updatedAt`（集合和标签都不变）。');
  lines.push('发布**不会**因为缺必填 role 失败（可以先发布、后补文件），返回里带 `missingRequiredRoles`');
  lines.push('提示还缺什么；`GET /items/{publicId}` 也回这个字段。补齐后直接再发一次即可，不用重建条目。');
  lines.push('');
  lines.push('### 7.4 其余写入接口');
  lines.push('');
  lines.push(
    ...table(
      ['动作', '请求'],
      [
        ['改元数据（`kind` 不可改）', '`PATCH ' + baseUrl + '/items/{publicId}`，body 同 7.1'],
        ['取某个 role 的第 N 张', '`GET ' + baseUrl + '/items/{publicId}/files/{role}?i=N-1`，不带 `?i=` 取主图'],
        ['追加某个 role 的又一张', '直接对同一 role 再传 ' + code('POST') + '，等于追加（第一张是主图）'],
        ['删某个文件', '`DELETE ' + baseUrl + '/items/{publicId}/files/{role}?i=N-1`（不带 `?i=` 删主图）'],
        ['删整个条目', '`DELETE ' + baseUrl + '/items/{publicId}`'],
        ['核对已传了什么', '`GET ' + baseUrl + '/items/{publicId}`，看返回的 `files` 列表']
      ]
    )
  );
  lines.push('');
}

function section8(lines, baseUrl) {
  // ── 8 ────────────────────────────────────────────────────────
  lines.push('## 8. 短剧（`kind: "drama"`）怎么存');
  lines.push('');
  lines.push('**平台只存记录，不跑任务、不推进状态。** 生成过程在你这边的外部工具里完成，');
  lines.push('平台负责「存得住、搜得到、拿得走」。所以不要传进度、不要等回调、不要写任务 id 状态机。');
  lines.push('');
  lines.push('一部作品 = **一个 `drama` 条目**，各类素材用 role 分开：');
  lines.push('');
  lines.push(
    ...table(
      ['素材', 'role', '说明'],
      [
        ['剧本正文', '`script`', '与 `storyboard` 二选一即是必填；文本或 PDF'],
        ['分镜', '`storyboard`', '分镜图或分镜视频都放这里（同 role 可传多张，按上传顺序排列）'],
        [
          '角色设定 / 立绘 / 参考图',
          '`attachment`',
          '也可以把角色图单独建成 `image` 条目，在 `meta.characters[].ref` 里填它的 `publicId`'
        ],
        ['成片', '`video`', '每集一段时，建议每集单独建条目，再在 `meta.episodes` 里串起来'],
        ['配音 / 配乐', '`audio`', '—'],
        ['字幕', '`subtitle`', '文本或 srt'],
        ['封面', '`cover`', '列表卡片用']
      ]
    )
  );
  lines.push('');
  lines.push('`meta` 写清结构，别把分集信息藏进 summary：');
  lines.push('');
  lines.push(
    ...block('json', [
      '{',
      '  "episodes": [{ "no": 1, "title": "第一话 雨夜", "shots": 24, "durationMs": 95000 }],',
      '  "characters": [{ "name": "主角", "ref": "k3M9xT4bQ2nR" }],',
      '  "genParams": { "model": "...", "seed": 12345, "style": "anime" }',
      '}'
    ])
  );
  lines.push('');
  lines.push('粒度判断：如果每集都要被单独检索、单独复用（不同集不同画风），就**每集一个条目**，');
  lines.push('用 `tags` 打上同一个作品名；如果只是个整体交付物，就一个条目搞定。');
  lines.push('');
}

function section9(lines, baseUrl) {
  // ── 9 ────────────────────────────────────────────────────────
  lines.push('## 9. 三视图与 3D 资源');
  lines.push('');
  lines.push(
    '六个视图各占一个 role，**互不替代**：' +
      ROLES.filter(role => role.startsWith('turnaround-'))
        .map(code)
        .join('、') +
      '。'
  );
  lines.push('三视图是六视图的子集：只拍了三个角度，就只传三个（通常 `front` / `left` / `back`），其余不要用假图凑。');
  lines.push('');
  lines.push('一个 3D 条目的典型组装：');
  lines.push('');
  lines.push(
    ...table(
      ['文件', 'role', '要点'],
      [
        ['主模型', '`model`', 'glb 优先；obj/fbx 也可；多文件资产打成一个 zip（zip 内带 glTF 魔数会被识别为模型）'],
        ['贴图', '`texture`', '同 role 可传多张（按上传顺序排列）；多文件贴图也可打成一个 zip'],
        ['六视图 / 三视图', '`turnaround-*`', '每个角度一个文件，纯色背景最佳'],
        ['效果图 / 渲染图', '`preview`', '与六视图区分开：这是「好看的那张」，六视图是「看结构的那张」'],
        ['列表封面', '`cover`', '可省，缺省时用 preview']
      ]
    )
  );
  lines.push('');
  lines.push('并在 `meta.turnaround` 里登记**哪些已提供**（布尔值，不要写成数组）：');
  lines.push('');
  lines.push(
    ...block('json', [
      '{ "turnaround": { "front": true, "back": true, "left": true, "right": false, "top": false, "bottom": false } }'
    ])
  );
  lines.push('');
  lines.push('只有一张侧面图时，用 `turnaround-left`（约定俗成的「侧面」），不要 left 和 right 各传一张一样的。');
  lines.push('');
}

function section10(lines, baseUrl) {
  // ── 10 ───────────────────────────────────────────────────────
  lines.push('## 10. 常见错误对照表');
  lines.push('');
  lines.push('上传前把这张表扫一遍，能省掉大半天排错。');
  lines.push('');
  lines.push(...table(['❌ 错误做法', '为什么错', '✅ 正确做法'], COMMON_MISTAKES));
  lines.push('');
  lines.push('另外两条不好列进表里的：');
  lines.push('');
  lines.push(
    '- **别一个条目塞一堆素材**：一个条目 = 一份可独立使用的东西。混装之后 role 不够用 —— 同一个 role 虽然能传多张，但它们的语义会糊在一起，仍然该拆条目。'
  );
  lines.push('- **别分批建条目再合**：没有「合并条目」接口。拆分时想清楚再建，建错了就删掉重建。');
  lines.push('');
}

function section11(lines, baseUrl) {
  // ── 11 ───────────────────────────────────────────────────────
  lines.push('## 11. 完整示例：一批素材从整理到入库');
  lines.push('');
  lines.push('假设手上这套素材是一个 SaaS 产品官网的定价页：`pricing.html`、`pricing-1440.png`、');
  lines.push('`palette.json`（配色）、`hero-4k.png`（首屏横幅图）。');
  lines.push('');
  lines.push('### 11.1 先读闭集');
  lines.push('');
  lines.push(...block('bash', ['curl -s "' + baseUrl + '/taxonomy" -H "Authorization: Bearer <令牌>"']));
  lines.push('');
  lines.push('### 11.2 拆成 3 个条目');
  lines.push('');
  lines.push(
    ...table(
      ['条目', 'kind', '文件 → role'],
      [
        ['定价页整页版式', '`layout`', '`pricing.html` → `source`；`pricing-1440.png` → `preview`'],
        ['产品配色方案', '`theme`', '`palette.json` → 内容写进 `meta.tokens`；色卡截图可选 `preview`'],
        ['首屏横幅图', '`image`', '`hero-4k.png` → `original`']
      ]
    )
  );
  lines.push('');
  lines.push('注意第二行：配色**不是**把 json 当 `data` 传，而是把色值落进 `meta.tokens`，文件本身可以不传。');
  lines.push('');
  lines.push('### 11.3 建 layout 条目');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -H "Content-Type: application/json" \\',
      "  -d '{",
      '    "kind": "layout",',
      '    "title": "SaaS 定价页：三档套餐 + 年付切换（Tailwind）",',
      '    "summary": "单页定价版式：顶部标题区 + 三列套餐卡（推荐档高亮描边）+ 年付/月付切换 + 底部 FAQ 折叠区，主色 #2563eb、卡片圆角 16px；适合 SaaS 官网 /pricing 页直接改文案上线；纯 HTML + Tailwind CDN，无构建步骤，768px 以下改单列。",',
      '    "tags": ["saas", "定价页", "官网", "深色"],',
      '    "meta": {',
      '      "tech": ["html", "tailwind"],',
      '      "vars": {',
      '        "productName": { "type": "string", "label": "产品名", "default": "Acme", "maxLength": 40 },',
      '        "accent": { "type": "color", "label": "主色", "default": "#2563eb" },',
      '        "plans": { "type": "array", "label": "套餐", "item": "object",',
      '                   "fields": { "name": "string", "price": "number", "features": "array" } }',
      '      }',
      '    },',
      '    "visibility": "private"',
      "  }'"
    ])
  );
  lines.push('');
  lines.push('返回：' + code('{ "publicId": "Zq7pLm2Vw8Yd", "kind": "layout", "fileCount": 0 }'));
  lines.push('');
  lines.push('### 11.4 给这个条目传两个文件（两个必需 role 各一个）');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items/Zq7pLm2Vw8Yd/files" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -F "role=source" -F "file=@./pricing.html"',
      '',
      'curl -s -X POST "' + baseUrl + '/items/Zq7pLm2Vw8Yd/files" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -F "role=preview" -F "file=@./pricing-1440.png"'
    ])
  );
  lines.push('');
  lines.push('### 11.5 建 theme 条目（只有色值，没有必需截图之外的文件）');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -H "Content-Type: application/json" \\',
      "  -d '{",
      '    "kind": "theme",',
      '    "title": "深色靛蓝方案：定价页同款配色",',
      '    "summary": "深色主题色板：底 #0b0f19、前景 #e5e7eb、主色 #2563eb、强调青 #22d3ee，中等对比度；适合后台与产品官网；不含渐变，正文对比度满足 4.5:1。",',
      '    "tags": ["深色", "靛蓝", "色板"],',
      '    "meta": { "mode": "dark", "tokens": { "bg": "#0b0f19", "fg": "#e5e7eb", "accent": "#2563eb", "border": "#1f2937", "radius": "16px" } }',
      "  }'"
    ])
  );
  lines.push('');
  lines.push('这个条目**先别发布**：`theme` 的必填 role 是 `preview`，没有色卡截图就先留在 `draft`；');
  lines.push('补一张色板截图当 `preview` 再发布，不要去传一张不相关的图凑数。');
  lines.push('');
  lines.push('### 11.6 建 image 条目并传原图');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -H "Content-Type: application/json" \\',
      '  -d \'{"kind":"image","title":"首屏横幅：抽象渐变光带 3840×1280",',
      '        "summary":"横向渐变色带抽象背景，左深右亮，主色靛蓝过渡到青绿；适合官网首屏横幅文字底图；无人像、无文字，3840×1280，可安全裁成 16:9 使用。",',
      '        "tags":["渐变","横幅","背景"],',
      '        "meta":{"width":3840,"height":1280,"ratio":"3:1"}}\'',
      '',
      'curl -s -X POST "' + baseUrl + '/items/aB4cD6eF9gHj/files" \\',
      '  -H "Authorization: Bearer <令牌>" \\',
      '  -F "role=original" -F "file=@./hero-4k.png"'
    ])
  );
  lines.push('');
  lines.push(
    '第一条返回 ' +
      code('{ "publicId": "aB4cD6eF9gHj", "kind": "image", "fileCount": 0 }') +
      '，第二条就挂在这个 id 下。'
  );
  lines.push('');
  lines.push('### 11.7 发布 + 收尾自检');
  lines.push('');
  lines.push(
    ...block('bash', [
      'curl -s -X POST "' + baseUrl + '/items/Zq7pLm2Vw8Yd/publish" \\',
      '  -H "Authorization: Bearer <令牌>"'
    ])
  );
  lines.push('');
  lines.push('每个条目入库后按这张表自检：');
  lines.push('');
  lines.push(
    ...table(
      ['检查项', '怎么查'],
      [
        ['必填 role 齐了', '`GET ' + baseUrl + '/items/Zq7pLm2Vw8Yd`，看 `files` 里是否覆盖 5.2 节的必需项'],
        [
          '同一个 role 的多张按顺序排列',
          '同上，`files` 里同 role 的项按上传顺序出现（看 `index`），`index` 为 0 的就是主图'
        ],
        ['文件类型没被拒', '上传返回 200 且带 `mime`、`size`；被拒会返回 `MIME_NOT_ALLOWED`'],
        ['summary 有信息量', '遮住标题只看 summary，能否画出这个东西的轮廓？不能就重写'],
        ['tags 是短词', '每个标签不超过 6 字，且不是句子'],
        ['下游能找到它', '`GET ' + baseUrl + '/search?q=<关键词>` 能搜出来']
      ]
    )
  );
  lines.push('');
  lines.push('全部通过，这批素材就算入库完毕。');
  lines.push('');
}

export { section6, section7, section8, section9, section10, section11 };

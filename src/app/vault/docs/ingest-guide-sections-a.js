/**
 * 入库规范章节渲染器 · 第 1-6 章（从 ingest-guide.js 拆出）。
 * 每个函数只往 lines 推自己那一章；baseUrl 由参数注入。
 * 章节边界与拆分前逐字一致，输出用字节比对守住。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import {
  code,
  table,
  block,
  mimeCell,
  requiredCell,
  ROLE_NOTE,
  KIND_DECISION,
  recommendedExtra
} from './ingest-guide-shared.js';
import {
  KINDS,
  ROLES,
  REQUIRED_ROLE_GROUPS,
  REQUIRED_ROLES,
  OPTIONAL_ROLES,
  KIND_META,
  missingRequiredRoles
} from '../utils/kind.js';

function sectionIntro(lines, baseUrl) {
  // ── 标题与定位 ────────────────────────────────────────────────
  lines.push('# 藏宝阁（vault）入库规范');
  lines.push('');
  lines.push('> 这是一份**自包含**的入库说明书。把它整段复制给任意 AI，连同手头的素材一起发过去，');
  lines.push('> 它就能照着把素材整理成条目并上传。不需要任何额外上下文。');
  lines.push('');
}

function section1(lines, baseUrl) {
  // ── 1 ────────────────────────────────────────────────────────
  lines.push('## 1. 这是什么，你要做什么');
  lines.push('');
  lines.push('「藏宝阁」是一个**给 AI 读的个人素材库**。它和网盘的区别只有一条：**元数据比文件重要**。');
  lines.push('一个条目 = 一份素材 + 一套机器可读的描述（品类、标题、摘要、标签、文件角色）。');
  lines.push('别的 AI 通过接口发现它时，靠这些描述判断「库里有我要的东西吗、要不要取这个文件」。');
  lines.push('');
  lines.push('所以你的任务是**整理 + 入库**，不是甩文件：');
  lines.push('');
  lines.push('1. **读闭集**：先请求一次 `' + baseUrl + '/taxonomy`，拿到平台认可的品类与文件角色（第 2 节）。');
  lines.push(
    '2. **拆分归类**：把素材切成「一个条目一份素材」的粒度，逐条定 ' +
      code('kind') +
      '、`title`、`summary`、`tags`（第 3、4 节）。'
  );
  lines.push('3. **建条目拿 id**：`POST ' + baseUrl + '/items` 提交元数据，拿回 `publicId`（第 7 节）。');
  lines.push(
    '4. **逐个传文件**：`POST ' + baseUrl + '/items/{publicId}/files`，一次一个文件、带上 `role`（第 5、7 节）。'
  );
  lines.push('');
  lines.push('三条红线，违反必被拒：');
  lines.push('');
  lines.push(
    '- `kind` 与 `role` 都是**闭集**，只能取第 3、5 节表格里的值，拼错立刻报错（`INVALID_KIND` / `INVALID_ROLE`）。'
  );
  lines.push('- 一个条目里**同一个 role 可以传多张**：按上传顺序排列，第一张是主图；要多张就用同一个 role 再传一次。');
  lines.push('- 文件类型必须匹配它的 role（第 5 节）；服务端按**文件内容**嗅探真实类型，不看你说它是什么。');
  lines.push('');
  lines.push('正文里只有一个变量：`{baseUrl}`，本节已展开为 `' + baseUrl + '`。');
  lines.push('');
}

function section2(lines, baseUrl) {
  // ── 2 ────────────────────────────────────────────────────────
  lines.push('## 2. 第一步永远是：先读闭集，再动手');
  lines.push('');
  lines.push('**不要凭想象写品类。** 每次开工前先发这一个请求，把平台认可的全部取值拿到手：');
  lines.push('');
  lines.push(...block('bash', ['curl -s "' + baseUrl + '/taxonomy" \\', '  -H "Authorization: Bearer <令牌>"']));
  lines.push('');
  lines.push('返回里至少包含：');
  lines.push('');
  lines.push('- `kinds`：可用品类，含中文名与用途说明（第 3 节表格就是它的内容）；');
  lines.push('- `roles`：可用文件角色（第 5 节表格就是它的内容）；');
  lines.push('- `requiredRoles`：每个品类的必填角色（第 5.2 节表格）；');
  lines.push('- `varsTypes`：模板参数的合法类型（第 6 节）。');
  lines.push('');
  lines.push('规则：');
  lines.push('');
  lines.push(
    '- `kind` 只能是第 3 节的 ' +
      KINDS.length +
      ' 个之一。写 `page`、`ui`、`design`、`video`、`template` 之类一律被拒。'
  );
  lines.push(
    '- `role` 只能是第 5 节的 ' + ROLES.length + ' 个之一。写 `img`、`main`、`cover1`、`preview2` 之类一律被拒。'
  );
  lines.push(
    '- 品类是**闭集**，不能自创，也不能运行期新增。选不到完全贴切的，就选**最接近**的那个，差异用 `tags` 和 `summary` 补足。'
  );
  lines.push('');
  lines.push('> 拿到闭集后先在心里对一遍：每个条目准备写哪个 `kind`？它在表里吗？不在就换，别硬写。');
  lines.push('');
}

function section3(lines, baseUrl) {
  // ── 3 ────────────────────────────────────────────────────────
  lines.push('## 3. 三轴分类：kind / collection / tags');
  lines.push('');
  lines.push(
    ...table(
      ['轴', '是什么', '谁定', '怎么写'],
      [
        ['`kind`', '品类，**闭集** ' + KINDS.length + ' 个', '平台固定', '必填，从 3.1 节表里选一个'],
        [
          '`collectionId`',
          '集合，用户建的三层树',
          '库里已有',
          '传集合的**数字 id**（整数），来自 `GET /api/vault/v1/collections` 的 `tree[].id`；拿不准就留空'
        ],
        ['`tags`', '开放标签', '你随手打', '3~6 个短词，同义词只留一个']
      ]
    )
  );
  lines.push('');
  lines.push('### 3.1 kind 闭集（' + KINDS.length + ' 个）');
  lines.push('');
  lines.push(
    ...table(
      ['kind', '中文', '该拿它装什么'],
      KINDS.map(kind => [
        code(kind),
        (KIND_META[kind] && KIND_META[kind].label) || '—',
        (KIND_META[kind] && KIND_META[kind].description) || '—'
      ])
    )
  );
  lines.push('');
  lines.push('### 3.2 素材 → kind 决策表');
  lines.push('');
  lines.push('按「我手上这份东西长什么样」找一行，不要按「我想让它叫什么」找。');
  lines.push('');
  lines.push(...table(['素材长这样', '选这个 kind', '判据'], KIND_DECISION));
  lines.push('');
  lines.push('### 3.3 四个最常混的组合');
  lines.push('');
  lines.push('**`layout` vs `component`** — 唯一判据是「它能不能单独打开成一个页面」。');
  lines.push(
    '能（有 `<html>`、能独立预览、有完整信息架构）→ `layout`；必须被塞进别人的页面才有意义（一个卡片、一段表格样式）→ `component`。'
  );
  lines.push('同一个东西既有整页版也有零件版，就**拆成两个条目**，互不冲突。');
  lines.push('');
  lines.push('**`image` vs `theme`** — 看你想让下游 AI 拿到什么。想拿「这张图」→ `image`；');
  lines.push('想拿「这套配色的具体数值」→ `theme`，把色值写进 `meta.tokens`，截图只作为 `preview` 的辅助。');
  lines.push('只有色板截图、没有任何图注说明 → 更可能是 `theme`。');
  lines.push('');
  lines.push(
    '**`spec` vs `prompt`** — `spec` 是**约束**（人和 AI 做事时要遵守的规则），`prompt` 是**输入**（直接喂给模型的一段话）。'
  );
  lines.push('「按钮高度必须 44px、间距用 8 的倍数」→ `spec`；「赛博朋克夜景街道，霓虹反光，16:9」→ `prompt`。');
  lines.push('');
  lines.push('**`drama` vs `image` / `video`** — 一部作品的连续内容（剧本 + 分镜 + 角色设定 + 多集）→ `drama`；');
  lines.push('单独一张剧照、一段宣传片 → `image`（主体走 `original`）。');
  lines.push('`dataset` 与 `spec` 的边界同理：能被逐行解析的数据 → `dataset`，散文式规则 → `spec`。');
  lines.push('');
  lines.push('### 3.4 collection 与 tags 的用法');
  lines.push('');
  lines.push(
    '- `collectionId`：用户建的三层树，平台上已经存在。传集合的**数字 id**（整数），来源是 `GET /api/vault/v1/collections` 返回的 `tree[].id`（该端点发 `{ tree }`，树里每个节点有 `id` / `name` / `depth` / `children`）；**拿不准就留空** —— 归错集合比不归更难改。'
  );
  lines.push(
    '  注意：写入字段是 `collectionId`，值是**数字 id**，不是集合的 `publicId` —— 传字符串会被判 `collectionId 必须是正整数` 直接 400。'
  );
  lines.push('  写接口只处理条目，不负责新建集合，所以不要为了分类临时造集合。');
  lines.push('- `tags`：开放词表，3~6 个短词，全库统一用词（都写 `暗色`，就别混用 `dark` / `深色` / `夜间`）。');
  lines.push('  标签是用来「模糊捞」的，不是用来写描述的。');
  lines.push('');
}

function section4(lines, baseUrl) {
  // ── 4 ────────────────────────────────────────────────────────
  lines.push('## 4. title 与 summary 怎么写');
  lines.push('');
  lines.push(
    '这是最容易被写坏的地方。下游 AI 先看 `title` 判断「像不像我要的」，再靠 `summary` 决定「要不要取文件」。'
  );
  lines.push('两个字段都写空话，等于这个条目入库即失踪。');
  lines.push('');
  lines.push('### 4.1 title');
  lines.push('');
  lines.push(
    '规则：**≤ 40 字，只写「是什么」**，带上关键限定词（类型 / 技术栈 / 风格 / 数量 / 尺寸）。不写感叹句，不写营销词。'
  );
  lines.push('');
  lines.push('- ❌ ' + code('超酷炫的高端大气的页面设计') + ' —— 没有名词，搜不到');
  lines.push('- ❌ ' + code('一个页面') + ' —— 等于没起名');
  lines.push('- ✅ ' + code('SaaS 定价页：三档套餐 + 年付切换（Tailwind）'));
  lines.push('- ✅ ' + code('赛博朋克夜景街角 1536×1024'));
  lines.push('');
  lines.push('### 4.2 summary');
  lines.push('');
  lines.push('**必须同时回答三件事，缺一件就是没写完**：');
  lines.push('');
  lines.push('1. **长什么样**：布局结构、区块顺序、配色、圆角/阴影/密度、视觉风格；');
  lines.push('2. **什么场景用**：谁在做什么任务时会想要它；');
  lines.push('3. **有什么限制**：技术栈、是否需要构建、是否响应式、外部依赖、许可、已知缺陷。');
  lines.push('');
  lines.push('建议 60~200 字。禁止形容词堆砌，禁止「设计感强」「很实用」这类无法验证的句子。');
  lines.push('');
  lines.push('- ❌ ' + code('一个很漂亮的落地页，配色好看，适合做官网。'));
  lines.push('  —— 三个形容词，零可执行信息');
  lines.push(
    '- ✅ ' +
      code(
        '深色单页落地页：顶部大标题 + 三个功能卡横排 + 底部 CTA，主色 #2563eb，卡片圆角 12px；适合 SaaS 产品官网首屏；纯 HTML + Tailwind CDN，无构建步骤，768px 以下标题降为两行。'
      )
  );
  lines.push('');
  lines.push('### 4.3 其它文字字段');
  lines.push('');
  lines.push('- `tags`：3~6 个短词，如 ' + code('["saas","官网","深色","定价页"]') + '。不写整句。');
  lines.push('- `meta` 里所有说明性字符串同样守这条：**写不出有效信息就不要写这个键**。');
  lines.push('');
}

function section5(lines, baseUrl) {
  // ── 5 ────────────────────────────────────────────────────────
  lines.push('## 5. 文件 role：放什么、收什么格式');
  lines.push('');
  lines.push('### 5.1 role 全表（' + ROLES.length + ' 个）');
  lines.push('');
  lines.push('「接受的类型」由服务端按**文件内容魔数**嗅探后判定，与你声明的 Content-Type 无关。');
  lines.push('');
  lines.push(
    ...table(
      ['role', '放什么', '接受的类型'],
      ROLES.map(role => [code(role), ROLE_NOTE[role] || '—', mimeCell(role)])
    )
  );
  lines.push('');
  lines.push('### 5.2 每个 kind 的必填 role');
  lines.push('');
  lines.push('「最少要传」是**完整性**的判据，既不是上传时的拦截条件，也不是发布时的拦截条件：');
  lines.push('你是逐个传文件的，服务端知道你会补齐，所以传第一个文件时不会因为还缺别的必填项被拒。');
  lines.push('发布同样不会被缺项拦住，但 `POST /publish` 的返回里会带 `missingRequiredRoles`，');
  lines.push('列出还缺什么 —— 那是**提示**，不是拒绝。缺项就意味着这个条目还不完整，下游 AI 拿到也用不起来。');
  lines.push('');
  lines.push(
    ...table(
      ['kind', '最少要传（才算完整）', '按惯例再补', '闭集内其余 role'],
      KINDS.map(kind => [
        code(kind),
        requiredCell(kind),
        recommendedExtra(kind).length ? recommendedExtra(kind).map(code).join('、') : '—',
        (OPTIONAL_ROLES[kind] ? OPTIONAL_ROLES[kind].length : 0) + ' 个，多数用不上'
      ])
    )
  );
  lines.push('');
  lines.push('「闭集内其余 role」那一列只是告诉你**没有别的约束**：只要名字在 5.1 节表里就能传，');
  lines.push('但别为了「看起来完整」乱传 —— 库里多一个无关文件，下游 AI 就多一次误判。');
  lines.push('');
  const multiGroupKinds = KINDS.filter(kind => (REQUIRED_ROLE_GROUPS[kind] || []).some(group => group.length > 1));
  if (multiGroupKinds.length) {
    lines.push('二选一的品类（组内任意一个即算满足）：');
    lines.push('');
    for (const kind of multiGroupKinds) {
      lines.push(
        '- ' +
          code(kind) +
          '：候选 ' +
          REQUIRED_ROLES[kind].map(code).join('、') +
          '，传其中**任意一个**就满足；两个都传更好（剧本 + 分镜是常见组合）。'
      );
    }
    lines.push('');
  }
  const demoKind = KINDS.find(kind => (REQUIRED_ROLE_GROUPS[kind] || []).length > 1);
  if (demoKind) {
    const demoPresent = REQUIRED_ROLE_GROUPS[demoKind][0][0];
    const demoMissing = missingRequiredRoles(demoKind, [demoPresent]);
    lines.push('完整性检查怎么算，举个例子：' + code(demoKind) + ' 只传了 ' + code(demoPresent) + ' 时，');
    lines.push('检查结果还差 ' + (demoMissing.map(code).join('、') || '（无）') + '，补齐它这个条目才算完整。');
    lines.push('');
  }
  lines.push('### 5.3 三条格式规则');
  lines.push('');
  lines.push('1. **同一个 role 可以传多张。** 每传一次就多一张，按上传顺序排列，**第一张是主图**；');
  lines.push('   要先传主图再传其余效果图，顺序即展示顺序。取第 N 张在地址后加 ' + code('?i=N-1') + '（从 0 起），');
  lines.push(
    '   不带 ' +
      code('?i=') +
      ' 时取主图。删掉中间一张，后面的会前移 —— ' +
      code('?i=') +
      ' 永远按**当前顺序**算，不是历史位置。'
  );
  lines.push('   同一张内容重复上传是**去重**（返回原来那张，不新增），不是覆盖，也不会报错；');
  lines.push('   只是不同用途的图才该换 role（第 5.1 节表里挑）。');
  lines.push('   并发传**不同** role、或同 role 的不同图都没有问题，批量上传可以放心并行。');
  lines.push('2. **类型由服务端判定。** 你传一个改名为 `.png` 的 webp，它仍按 `image/webp` 校验；');
  lines.push('   不接受就在上传时被拒（`MIME_NOT_ALLOWED`），此时**换 role 或转格式**，不要反复重试。');
  lines.push('3. **单文件 ≤ 100MB。** 超限返回 413：图片先压缩，3D 模型优先导出 glb，多贴图打成一个 zip。');
  lines.push('   文件名随意（中文、空格都行），落盘扩展名由服务端决定，你不需要关心。');
  lines.push('');
}

export { sectionIntro, section1, section2, section3, section4, section5 };

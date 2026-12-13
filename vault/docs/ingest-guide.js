/**
 * 藏宝阁（vault）入库规范生成器（新契约：模板即类别 + blocks）
 *
 * 唯一职责：返回一份**自包含**的 Markdown 入库说明书，由
 * `GET /api/vault/v1/ingest-guide` 原样返回。读者是外部 AI，整段复制即可照做。
 *
 * §6 契约变更：kind 闭集已删除，类别由 template 承载；条目写入改为
 * templateCode + blocks[]（每块按 field_schema 填 other + files）。
 *
 * 约束：
 *   1. 正文不出现仓库路径与内部实现名词；
 *   2. 闭集（role）由 import 常量生成，不手抄；
 *   3. 出现接口就给可运行 curl。
 *
 * @author yijiu2025
 * @since 2026-12-13（模板即类别重写）
 */
import { ROLES, ROLE_MIME } from '../utils/mime.js';

/** role 用途简述（文案，不参与校验） */
const ROLE_NOTE = {
  cover: '入口卡片封面（图片 / 动效 HTML）',
  preview: '效果图 / 展示图',
  thumb: '缩略图',
  source: '源码 / 文本 / 打包资产',
  bundle: '构建产物（zip）',
  model: '主模型（glb 优先）',
  texture: '贴图',
  'turnaround-front': '正视图',
  'turnaround-back': '后视图',
  'turnaround-left': '左视图',
  'turnaround-right': '右视图',
  'turnaround-top': '俯视图',
  'turnaround-bottom': '仰视图',
  script: '剧本',
  storyboard: '分镜',
  video: '成片（mp4 / webm）',
  audio: '音轨',
  subtitle: '字幕',
  doc: '文档正文（md / pdf）',
  data: '数据文件（json / csv / zip）',
  original: '原始文件',
  attachment: '附件（任意类型）'
};

/** role 接受的 MIME 展示文本 */
function mimeCell(role) {
  const prefixes = ROLE_MIME[role] || [];
  if (!prefixes.length) return '—';
  return prefixes
    .map(p => (p === '*' ? '任意' : p.endsWith('/') ? p + '*' : p))
    .join('、');
}

/**
 * 生成入库规范全文
 * @param {{baseUrl?: string}} [options]
 * @returns {string} Markdown 文本
 */
function buildIngestGuide(options) {
  const base = (options && options.baseUrl) || '/api/vault/v1';
  const L = [];
  const push = (...xs) => xs.forEach(x => L.push(x));

  push(
    '# 藏宝阁（vault）入库规范',
    '',
    '> 把这份说明整段复制给任意 AI，连同素材一起发过去，它就能照着把素材整理成条目并上传。无需额外上下文。',
    ''
  );

  push('## 1. 核心概念：模板即类别', '');
  push(
    '藏宝阁是**服务商运营的素材库**，元数据比文件重要。一个条目 = 选一个模板 + 标题/摘要/标签 + 各积木的结构化数据。',
    '',
    '**没有 kind（品类）概念了**：条目属于哪个类别，完全由它绑定的**模板**决定。',
    '模板声明了有哪些积木位、每个积木要填什么字段（field_schema）、接受哪些文件槽位。',
    ''
  );

  push('## 2. 入库步骤', '');
  push('1. **读模板列表**：`' + base + '/templates`，选一个贴切的模板，记下它的 `code` 和绑定的积木。');
  push('2. **读角色枚举**：`' + base + '/taxonomy`，拿到文件 role 闭集与写入契约。');
  push(
    '3. **一次提交**：`POST ' + base +
      '/items`，body 带 `templateCode` + `title` + `blocks:[{blockCode, other, files}]`。'
  );
  push('   积木的 `other` 必须严格匹配该积木的 `field_schema`；校验失败整单回滚。');
  push('4. **取详情**：`GET ' + base + '/items/{publicId}` 拿到 `publicId` 后可读回 `files` + `blocks`。');
  push('');

  push('### 2.1 先读模板与枚举', '');
  push('```bash');
  push('curl -s "' + base + '/templates" -H "Authorization: Bearer <令牌>"');
  push('curl -s "' + base + '/taxonomy" -H "Authorization: Bearer <令牌>"');
  push('```', '');

  push('## 3. 分类三件事：templateCode / collectionId / tags', '');
  push('| 字段 | 是什么 | 怎么填 |');
  push('|---|---|---|');
  push('| `templateCode` | 模板（类别唯一来源） | 必填，从 `/templates` 选一个 `code` |');
  push('| `collectionId` | 集合树节点（组织路径） | 数字 id，来自 `/collections`；拿不准留空 |');
  push('| `tags` | 开放标签 | 3~6 个短词，同义词只留一个 |');
  push('');

  push('## 4. 积木数据 blocks 怎么填', '');
  push(
    '每个模板绑定若干积木，每块在自己的 `field_schema` 里声明字段。',
    '`other` 的键必须都在 schema 里（未知键 → 400），类型/必填/上限都按 schema 校验。'
  );
  push(
    '文件不写 URL：把通过文件接口上传后拿到的引用放进 `files`（`role`/`index`/`name`/`mime`/`size`），' +
      'URL 由服务端生成，不要自己拼。'
  );
  push('');
  push('### 4.1 建条目（可运行示例）', '');
  push('```bash');
  push('curl -s -X POST "' + base + '/items" \\');
  push('  -H "Authorization: Bearer <令牌>" -H "Content-Type: application/json" \\');
  push('  -d \'{');
  push('    "templateCode": "web-clone",');
  push('    "title": "某官网首页复刻",');
  push('    "summary": "深色顶栏 + 三栏卡片的落地页，Vue3 + Tailwind",');
  push('    "tags": ["官网", "深色", "落地页"],');
  push('    "blocks": [');
  push('      { "blockCode": "layout-prompt", "other": { "prompt": "复刻某官网首页：深色顶栏 + 三栏卡片" }, "files": [] }');
  push('    ]');
  push('  }\'');
  push('```', '');
  push('返回 `{ publicId, item }`。积木校验失败会整单 400 并回滚，不会出现「模板存了积木没存」。');
  push('');

  push('## 5. 文件 role：放什么、收什么格式', '');
  push('### 5.1 role 全表（' + ROLES.length + ' 个）', '');
  push('「接受的类型」由服务端按**文件内容魔数**嗅探判定，与 Content-Type 无关。');
  push('');
  push('| role | 放什么 | 接受的类型 |');
  push('|---|---|---|');
  for (const role of ROLES) push('| `' + role + '` | ' + (ROLE_NOTE[role] || '—') + ' | ' + mimeCell(role) + ' |');
  push('');
  push('### 5.2 三条规则', '');
  push('1. **同一个 role 可传多张**：按上传顺序，第一张是主图；取第 N 张用 `?i=N-1`（0 基）。');
  push('2. **类型服务端判定**：改名也没用，不接受就换 role 或转格式（`MIME_NOT_ALLOWED`）。');
  push('3. **单文件 ≤ 100MB**：超限 413，图片先压缩，3D 优先 glb。');
  push('');
  push('### 5.3 上传文件', '');
  push('```bash');
  push('curl -s -X POST "' + base + '/items/{publicId}/files" \\');
  push('  -H "Authorization: Bearer <令牌>" \\');
  push('  -F "role=preview" -F "file=@/path/to/preview.png"');
  push('```', '');

  push('## 6. title 与 summary 怎么写', '');
  push(
    '下游 AI 先看 `title` 判断「像不像」，再靠 `summary` 决定「要不要用」。',
    '',
    '- `title`：≤ 40 字，只写「是什么」+ 关键限定词（类型/技术栈/风格/尺寸），不写营销词。'
  );
  push(
    '- `summary`：60~200 字，回答三件事——长什么样、什么场景用、有什么限制。',
    '',
    '两个字段写空话，等于条目入库即失踪。',
    ''
  );

  push('## 7. 发布与可见性', '');
  push(
    '`visibility` 三档：`public`（所有登录用户可读）/ `vip_only`（VIP+）/ `admin_only`（管理员）。',
    '`POST /items/{publicId}/publish` 置为 public；不生成任何公开文件副本。',
    ''
  );

  push('## 8. 更新与删除', '');
  push('`PATCH /items/{publicId}` 可改元数据与积木位（传 `blocks:[{blockCode, other?, files?}]` 局部更新）。');
  push('`DELETE /items/{publicId}` 软删条目及其积木数据。', '');

  return L.join('\n');
}

export { buildIngestGuide };
export default { buildIngestGuide };

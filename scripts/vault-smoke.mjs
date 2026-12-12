#!/usr/bin/env node
/**
 * 藏宝阁（vault）导入后冒烟 —— 「包装进去了、链真的通了」的真机验证
 *
 * 为什么需要它：这条链明确**不跑单元测试**，而单测也证明不了「守卫 × 路由 × 存储 × 模型」四层
 * 在**导入后的运行实例**上是否真的接好了（`system.json` 的 app_id、`web` 段、迁移是否执行、
 * storage 私有根是否可写，这些只有真请求才暴露）。所以：拿一个真实个人 API Token 打一轮真请求。
 *
 * 跑法：
 *   node scripts/vault-smoke.mjs --base http://localhost:3000 --token <个人 API Token>
 *   node scripts/vault-smoke.mjs --base=https://host --token=xxx --timeout 60000
 *
 * 三条设计约束：
 *   1. **零依赖、不 import 仓库任何模块**。它验证的是「导入后的包」，一旦 import 源码，
 *      验到的可能是源码而不是包 —— 那就白跑了。
 *   2. **只自建自删**。唯一的写操作是建 1 个 `kind=layout` 的条目 + 传 1 张 68 字节 PNG，
 *      第 11 步把它软删。中间失败时 `finally` 兜底删，库里不留垃圾。
 *   3. **不读磁盘**。PNG 是脚本内的 base64 常量；导入环境的 cwd 里不会有 fixture。
 *
 * 退出码：全 PASS → 0；任意 FAIL → 1；参数问题 → 2。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */

const DEFAULT_BASE = 'http://localhost:3000';
const DEFAULT_TIMEOUT = 30000;
const SNIPPET_LEN = 300;
const TOTAL_STEPS = 11;

/**
 * 1x1 RGBA PNG（68 字节）
 *
 * 服务端按**魔数**嗅探（`utils/mime.js` 的 `sniffMime`），不看扩展名与客户端 Content-Type，
 * 所以这里只要头 4 字节是 `89 50 4E 47` 就会判成 image/png；字节数是第 6 步校验的基准。
 */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
const PNG_BYTES = Buffer.from(PNG_BASE64, 'base64');

/** `utils/kind.js` 的 9 个 kind：少一个都说明包里的 utils 与 service 漂移了 */
const EXPECTED_KINDS = ['layout', 'component', 'theme', 'image', 'model3d', 'drama', 'prompt', 'spec', 'dataset'];
const EXPECTED_ROLE_COUNT = 22;
/** 抽查几个跨分组的 role，避免「数量对但内容错位」蒙混过关 */
const PROBE_ROLES = ['preview', 'original', 'script'];

const ITEM_TITLE = `SMOKE-藏宝阁冒烟-${Date.now()}`;

/** 冒烟过程中的状态（`publicId` / `deleted` 供 finally 兜底清理用） */
let publicId = null;
let deleted = false;
let passed = 0;
let failed = 0;
let skipped = 0;
let stepIndex = 0;
/** 后端整体不可达时置位：后面的断言不再发请求（否则会刷 10 条一模一样的 TypeError） */
let blocked = false;

/**
 * 冒烟专用的可预期失败
 *
 * 与程序 bug 区分开：`step()` 拿到 SmokeError 只打详情，拿到其它异常会标「未预期异常」。
 * `network` 标记「连不上」这类全局故障，用来避免后续断言把同一句话重复十遍。
 */
class SmokeError extends Error {
  /**
   * @param {string} message 人类可读原因（可多行）
   * @param {{cause?: unknown, network?: boolean}} [options] `cause` 透传给 Error，`network` 标记连接层故障
   */
  constructor(message, options = {}) {
    super(message, options);
    this.name = 'SmokeError';
    this.network = Boolean(options.network);
  }
}

/**
 * 解析命令行参数
 *
 * 只支持长参数与 `--k=v` 两种写法（运维手敲，不需要 yargs）。
 *
 * @param {string[]} argv `process.argv.slice(2)`
 * @returns {{base: string, token: string, timeout: number, help: boolean}} 参数
 */
function parseArgs(argv) {
  const out = { base: DEFAULT_BASE, token: '', timeout: DEFAULT_TIMEOUT, help: false };

  for (let i = 0; i < argv.length; i += 1) {
    const raw = String(argv[i]);
    const eq = raw.indexOf('=');
    const key = eq === -1 ? raw : raw.slice(0, eq);
    const inline = eq === -1 ? null : raw.slice(eq + 1);
    const takeValue = () => {
      if (inline !== null) return inline;
      i += 1;
      return argv[i] === undefined ? '' : String(argv[i]);
    };

    if (key === '--base') out.base = takeValue() || DEFAULT_BASE;
    else if (key === '--token') out.token = takeValue();
    else if (key === '--timeout') {
      const value = Number(takeValue());
      out.timeout = Number.isFinite(value) && value > 0 ? value : DEFAULT_TIMEOUT;
    } else if (key === '--help' || key === '-h') out.help = true;
    else throw new Error(`未知参数: ${raw}（--help 查看用法）`);
  }

  return out;
}

/**
 * 用法说明
 * @returns {string} 多行用法
 */
function usage() {
  return [
    '藏宝阁导入后冒烟（真机请求，不是单元测试）',
    '',
    '  node scripts/vault-smoke.mjs --base <站点根> --token <个人 API Token> [--timeout ms]',
    '',
    '  --base      站点根，默认 http://localhost:3000（会自动补 /api/vault/v1）',
    '  --token     「个人访问令牌」里新建的 API Token（vault 只认个人 Token 通道）',
    '  --timeout   单请求超时毫秒，默认 30000',
    '',
    '它会建 1 个条目、传 1 张 1x1 PNG，最后自己删掉；失败中断时也会兜底删除。'
  ].join('\n');
}

/**
 * 站点根 → 接口根
 *
 * 允许三种写法：`http://host`、`http://host/api`、`http://host/api/vault/v1`。
 *
 * @param {string} raw 用户传入的 --base
 * @returns {string} 形如 `http://host/api/vault/v1`
 */
function apiBaseOf(raw) {
  const base = String(raw || DEFAULT_BASE).trim().replace(/\/+$/, '');
  if (base.endsWith('/api/vault/v1')) return base;
  if (base.endsWith('/api')) return `${base}/vault/v1`;
  return `${base}/api/vault/v1`;
}

/**
 * 令牌掩码（日志里不要留全文）
 * @param {string} token 原始令牌
 * @returns {string} 掩码
 */
function maskToken(token) {
  const value = String(token || '');
  return value.length <= 8 ? '***' : `${value.slice(0, 4)}***${value.slice(-4)}`;
}

/**
 * 构造一条带上「实际状态码 + 响应体前 300 字」的失败
 *
 * 只写「失败」等于没写：401 / 404 / 500 的修法完全不同，必须让读到的人一眼能分。
 *
 * @param {string} message 原因
 * @param {object|null} [res] call() 的返回
 * @returns {SmokeError} 可抛出的错误
 */
function fail(message, res = null) {
  const lines = [message];
  if (res) {
    lines.push(`实际状态码 ${res.status}`);
    const snippet = String(res.text || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, SNIPPET_LEN);
    lines.push(`响应体前 ${SNIPPET_LEN} 字: ${snippet || '(空)'}`);
  }
  return new SmokeError(lines.join('\n'));
}

/**
 * 断言 HTTP 状态码
 * @param {object} res call() 的返回
 * @param {number} expected 期望状态码
 * @param {string} hint 期望值的解释（写清「哪个值意味着哪里坏了」）
 * @returns {void}
 */
function assertStatus(res, expected, hint) {
  if (res.status !== expected) throw fail(`${hint}（期望 HTTP ${expected}）`, res);
}

/**
 * 断言条件成立
 * @param {unknown} condition 条件
 * @param {string} message 不成立时的原因
 * @param {object|null} [res] call() 的返回（带上可打印状态码与响应体）
 * @returns {void}
 */
function assert(condition, message, res = null) {
  if (!condition) throw fail(message, res);
}

/**
 * 发一个请求并把响应体同时留成 Buffer / 文本 / JSON
 *
 * 为什么要三个都留：文件下载要字节数，错误要原文，成功要 JSON —— 一个 `res.json()` 不够。
 *
 * @param {string} apiBase 接口根
 * @param {string} method HTTP 方法
 * @param {string} path 以 `/` 开头的路径（不含接口根）
 * @param {{token?: string, body?: object, form?: FormData, timeout?: number}} [options] 请求选项
 * @returns {Promise<{status: number, ok: boolean, headers: Headers, buf: Buffer, text: string, data: any}>} 响应
 * @throws {SmokeError} 网络层失败（连不上 / 超时）
 */
async function call(apiBase, method, path, options = {}) {
  const { token = '', body = undefined, form = undefined, timeout = DEFAULT_TIMEOUT } = options;
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  let payload = form;
  if (!form && body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  let res;
  try {
    res = await fetch(`${apiBase}${path}`, { method, headers, body: payload, signal: controller.signal });
  } catch (err) {
    // 连不上比 4xx 更常见（后端没重启 / 端口写错），单独给一句人话
    throw new SmokeError(
      [
        `请求发不出去: ${method} ${path}`,
        `${err?.cause?.code || err?.name || 'ERROR'}: ${err?.message || err}`,
        '检查：后端是否已重启、--base 的端口是否正确、服务是否监听该地址'
      ].join('\n'),
      { cause: err, network: true }
    );
  } finally {
    clearTimeout(timer);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.length ? buf.toString('utf8') : '';
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // 非 JSON（例如 markdown 直出、nginx 错误页）不算异常，调用方自己看 text
      data = null;
    }
  }

  return { status: res.status, ok: res.ok, headers: res.headers, buf, text, data };
}

/**
 * 跑一条断言并打印 PASS / FAIL
 *
 * @param {string} name 断言名
 * @param {() => Promise<string>} fn 断言体，返回值是 PASS 时附带的实测值
 * @returns {Promise<boolean>} 是否通过
 */
async function step(name, fn) {
  stepIndex += 1;
  const label = `[${String(stepIndex).padStart(2, '0')}/${TOTAL_STEPS}]`;
  if (blocked) {
    skipped += 1;
    console.log(`SKIP ${label} ${name}`);
    console.log('        后端不可达，本条未发请求');
    return false;
  }
  try {
    const detail = await fn();
    passed += 1;
    console.log(`✅ PASS ${label} ${name}`);
    if (detail) console.log(`        ${detail}`);
    return true;
  } catch (err) {
    failed += 1;
    if (err instanceof SmokeError && err.network) blocked = true;
    const detail =
      err instanceof SmokeError ? err.message : `未预期异常（脚本 bug 或响应体结构变了）: ${err?.message || err}`;
    console.log(`❌ FAIL ${label} ${name}`);
    for (const line of String(detail).split('\n')) console.log(`        ${line}`);
    return false;
  }
}

/**
 * 拿当前条目的 publicId，没拿到就直接判本条失败（别去请求 `/items/null`）
 * @returns {string} publicId
 * @throws {SmokeError} 前置步骤失败
 */
function requirePublicId() {
  if (!publicId) throw new SmokeError('前置步骤没拿到 publicId（见上面的 FAIL），本条未发请求');
  return publicId;
}

/**
 * 主流程：按顺序打 11 条断言
 * @returns {Promise<void>} 无返回
 */
async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(String(err?.message || err));
    console.error(usage());
    process.exitCode = 2;
    return;
  }

  if (args.help) {
    console.log(usage());
    return;
  }
  if (!args.token) {
    console.error(usage());
    console.error('\n缺少 --token：vault 所有端点都要登录，不带令牌第一条就会 401。');
    process.exitCode = 2;
    return;
  }

  const token = args.token;
  const timeout = args.timeout;
  const apiBase = apiBaseOf(args.base);

  console.log('藏宝阁导入后冒烟');
  console.log(`  base  : ${apiBase}`);
  console.log(`  token : ${maskToken(token)}`);
  console.log(`  node  : ${process.version}`);
  console.log('');

  try {
    await step('GET /taxonomy —— 闭集完整（9 kind / 22 role）', async () => {
      const res = await call(apiBase, 'GET', '/taxonomy', { token, timeout });
      assertStatus(res, 200, 'taxonomy 没返回 200 —— 守卫或路由没挂上，先看 /api 是否注册了 vault');
      const data = res.data?.data;
      assert(data && Array.isArray(data.kinds) && Array.isArray(data.roles), '返回体缺 data.kinds / data.roles 数组', res);

      const kinds = data.kinds.map(item => item.key);
      const missingKinds = EXPECTED_KINDS.filter(key => !kinds.includes(key));
      assert(missingKinds.length === 0, `kind 闭集缺项: ${missingKinds.join(', ')}`, res);

      assert(
        data.roles.length === EXPECTED_ROLE_COUNT,
        `role 数量应为 ${EXPECTED_ROLE_COUNT}，实际 ${data.roles.length} —— 包里的 utils/kind.js 与 service 漂移了`,
        res
      );
      const roles = data.roles.map(item => item.key);
      const missingRoles = PROBE_ROLES.filter(role => !roles.includes(role));
      assert(missingRoles.length === 0, `role 闭集缺项: ${missingRoles.join(', ')}`, res);

      return `${data.kinds.length} kinds / ${data.roles.length} roles，publicIdLength=${data?.limits?.publicIdLength ?? '?'}`;
    });

    await step('GET /catalog —— 概览结构', async () => {
      const res = await call(apiBase, 'GET', '/catalog', { token, timeout });
      assertStatus(res, 200, 'catalog 没返回 200 —— 多半是 vault_items 表没建（迁移没跑）');
      const data = res.data?.data;
      assert(Array.isArray(data?.kinds) && data.kinds.length === 9, 'kinds 应固定 9 项（计数 0 也要出现）', res);
      assert(
        data?.totals && typeof data.totals.items === 'number' && typeof data.totals.bytes === 'number',
        'totals 缺 items / bytes 数值字段',
        res
      );
      assert(Array.isArray(data.recent) && Array.isArray(data.collections), 'recent / collections 应为数组', res);
      return `totals.items=${data.totals.items}、files=${data.totals.files}、bytes=${data.totals.bytes}，collections=${data.collections.length}`;
    });

    await step('POST /items —— 建 layout 条目并拿到 12 位 publicId', async () => {
      const res = await call(apiBase, 'POST', '/items', {
        token,
        timeout,
        body: {
          kind: 'layout',
          title: ITEM_TITLE,
          summary: '导入后冒烟自动创建，可安全删除',
          tags: ['smoke']
        }
      });
      assertStatus(
        res,
        200,
        '建条目失败 —— 401 看 system.json 是否误写了 app_id（个人 Token 的 appId 钉在 admin）；403 看凭证是否带 userId'
      );
      const created = res.data?.data?.publicId;
      assert(
        typeof created === 'string' && /^[A-Za-z0-9_-]{12}$/.test(created),
        `publicId 应为 12 位 base64url，实际「${created || '(空)'}」`,
        res
      );
      publicId = created;
      return `publicId=${created}`;
    });

    await step('GET /items/{publicId} —— title 回得来 + missingRequiredRoles 存在', async () => {
      const id = requirePublicId();
      const res = await call(apiBase, 'GET', `/items/${id}`, { token, timeout });
      assertStatus(res, 200, '取详情失败 —— 刚建的条目自己都读不到，先查读判据（loadReadable）');
      const data = res.data?.data;
      assert(
        data?.item?.title === ITEM_TITLE,
        `title 回不来：期望「${ITEM_TITLE}」，实际「${data?.item?.title ?? '(空)'}」`,
        res
      );
      assert(Array.isArray(data?.missingRequiredRoles), 'missingRequiredRoles 缺失 —— AI 靠它判断条目完整性', res);
      const missing = data.missingRequiredRoles;
      assert(
        missing.includes('preview') && missing.includes('source'),
        `layout 的必需 role 应含 preview 与 source，实际 [${missing.join(',')}]`,
        res
      );
      return `title 一致，missingRequiredRoles=[${missing.join(',')}]`;
    });

    await step('POST /items/{publicId}/files —— 传内联 1x1 PNG 作 role=preview', async () => {
      const id = requirePublicId();
      const form = new FormData();
      // 字段顺序不能反：@fastify/multipart 顺序解析，role 必须在 file 之前
      form.append('role', 'preview');
      form.append('file', new Blob([PNG_BYTES], { type: 'image/png' }), 'smoke-preview.png');

      const res = await call(apiBase, 'POST', `/items/${id}/files`, { token, timeout, form });
      assertStatus(
        res,
        200,
        '上传失败 —— 400 多为 role/MIME 白名单不匹配，413 为体积上限，500 多为 storage 私有根不可写'
      );
      const file = res.data?.data?.file;
      assert(file?.role === 'preview', `返回的 role 不符: ${file?.role ?? '(空)'}`, res);
      assert(file?.mime === 'image/png', `服务端嗅探 MIME 应为 image/png，实际 ${file?.mime ?? '(空)'}`, res);
      assert(Number(file?.size) === PNG_BYTES.length, `落库字节数 ${file?.size} ≠ 上传 ${PNG_BYTES.length}`, res);
      return `${file.size} 字节，sha256=${String(file?.sha256 || '').slice(0, 12)}…，url=${file?.url || '?'}`;
    });

    await step('GET /items/{publicId}/files/preview —— image/png 且字节数一致', async () => {
      const id = requirePublicId();
      const res = await call(apiBase, 'GET', `/items/${id}/files/preview`, { token, timeout });
      assertStatus(
        res,
        200,
        '取文件失败 —— 404 说明文件行/存储路径对不上（storage 前缀拼错），403 说明归属判据把 owner 也拦了'
      );
      const mime = String(res.headers.get('content-type') || '');
      assert(mime.startsWith('image/png'), `Content-Type 应为 image/png，实际 ${mime || '(空)'}`, res);
      assert(
        res.buf.length === PNG_BYTES.length,
        `下载 ${res.buf.length} 字节 ≠ 上传 ${PNG_BYTES.length} 字节 —— 流式下发被截断`,
        res
      );
      return `${res.buf.length} 字节一致`;
    });

    await step('GET /manifest —— 新条目在索引里且 roles 含 preview', async () => {
      const id = requirePublicId();
      const res = await call(apiBase, 'GET', '/manifest', { token, timeout });
      assertStatus(res, 200, 'manifest 没返回 200');
      const data = res.data?.data;
      assert(Array.isArray(data?.items), 'items 应为数组', res);
      const hit = data.items.find(row => row.publicId === id);
      assert(hit, `manifest 里找不到刚建的 ${id}（返回 ${data.items.length} 条）`, res);
      assert(
        Array.isArray(hit.roles) && hit.roles.includes('preview'),
        `manifest 的 roles 应含 preview，实际 [${(hit.roles || []).join(',')}]`,
        res
      );
      return `total=${data.total}、truncated=${data.truncated}、roles=[${hit.roles.join(',')}]`;
    });

    await step('GET /ingest-guide —— 正文长度 > 10000 字', async () => {
      const res = await call(apiBase, 'GET', '/ingest-guide', { token, timeout });
      assertStatus(res, 200, '取指南失败 —— 503 说明包里缺 app/vault/docs/ingest-guide.js（打包漏文件）');
      const content = String(res.data?.data?.content || '');
      assert(
        content.length > 10000,
        `指南正文只有 ${content.length} 字（应 > 10000）—— 包里的 ingest-guide.js 可能是空壳或被截断`,
        res
      );
      return `${content.length} 字，baseUrl=${res.data?.data?.baseUrl || '?'}`;
    });

    await step("POST /items kind='page' —— 非法品类必须被拒（INVALID_KIND）", async () => {
      const res = await call(apiBase, 'POST', '/items', {
        token,
        timeout,
        body: { kind: 'page', title: '非法品类应被拒' }
      });
      assert(
        res.status === 400,
        `非法 kind 应被 400 拒掉，实际 ${res.status} —— 闭集校验失效，AI 会往库里写乱七八糟的 kind`,
        res
      );
      const message = String(res.data?.message || res.text || '');
      assert(
        message.includes('INVALID_KIND'),
        `错误文案应含 INVALID_KIND（AI 靠它判断该改 kind），实际「${message.slice(0, 120)}」`,
        res
      );
      return '400 + INVALID_KIND';
    });

    await step('GET /taxonomy 不带令牌 —— 必须 401', async () => {
      const res = await call(apiBase, 'GET', '/taxonomy', { token: '', timeout });
      assert(
        res.status === 401,
        `无令牌应 401，实际 ${res.status} —— 系统级 requireLogin 没生效，vault 成了公开接口`,
        res
      );
      return '401';
    });

    await step('DELETE /items/{publicId} —— 清理并归档', async () => {
      const id = requirePublicId();
      const res = await call(apiBase, 'DELETE', `/items/${id}`, { token, timeout });
      assertStatus(res, 200, '删除失败 —— 删不掉通常是归属判据或软删逻辑坏了');
      const data = res.data?.data;
      assert(data?.status === 'archived', `软删后 status 应为 archived，实际 ${data?.status ?? '(空)'}`, res);
      deleted = true;
      return `已归档，清理 ${data?.removedFiles ?? 0} 个文件行`;
    });
  } finally {
    // 中途失败时兜底删除：库里不留 SMOKE- 开头的垃圾条目。
    // 这里**不**计入断言：清理失败只提示，不改变结论（结论由上面 11 条决定）。
    if (publicId && !deleted) {
      try {
        const res = await call(apiBase, 'DELETE', `/items/${publicId}`, { token, timeout });
        console.log(`\n清理: 兜底删除 ${publicId} → HTTP ${res.status}${res.status === 200 ? '（已删除）' : '（请手动删）'}`);
      } catch (err) {
        console.log(`\n清理: 兜底删除失败（不影响结论）: ${err?.message || err}`);
      }
    }

    console.log('');
    const skippedNote = skipped ? ` / ${skipped} skipped` : '';
    console.log(`汇总: ${passed} passed / ${failed} failed${skippedNote}（共 ${TOTAL_STEPS} 条）`);
    if (failed > 0 || skipped > 0) process.exitCode = 1;
  }
}

await main();

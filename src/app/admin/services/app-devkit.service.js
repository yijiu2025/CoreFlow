/**
 * 应用开发工具包（`app-dev-kit.zip`）的构建
 *
 * ── 设计取向：拷真实文件，不另写一份 ──
 * 工具包里的签名逻辑必须与服务端**验签逻辑逐字一致**。另写一份"独立脚本"看着干净，
 * 但两边迟早漂移（改了一边忘了另一边），而漂移的症状是「本地签名成功、服务端验签失败」——
 * 最难归因的一类问题，而且只有发布方会碰到、平台侧完全无感。
 *
 * 所以这里的做法是：把仓库里**真实在用的**文件按原相对路径塞进包里。
 * `scripts/app-bundle-sign.mjs` 里写的是 `import '../src/framework/security/app-import/zip.js'`，
 * 只要目录结构不变，这句话在包里同样成立 —— 零改写、零维护。
 *
 * ── 不包含什么 ──
 * 不含任何生成密钥的脚本。密钥现在**只能**由平台生成、私钥一次性下发（见
 * `docs/standards/app-import-key-lifecycle.md`）：让发布方自己生成密钥只会产生
 * 一对平台根本不认的公私钥，然后卡在「验签失败」上 —— 那种"工具包里有个能跑的脚本"，
 * 实际是给人挖坑。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../../../framework/config/paths.js';
import { createZip } from '../../../framework/security/app-import/zip-writer.js';

/** 包内根目录名（解压后是一个文件夹，不会散落一地） */
const KIT_DIR = 'app-dev-kit';

/**
 * 必须原样带上的仓库文件（相对仓库根）
 *
 * 这条清单 = `scripts/app-bundle-sign.mjs` 的 import 闭包。少一个就是
 * `ERR_MODULE_NOT_FOUND`，用户拿到的是「工具包跑不起来」。
 */
const KIT_SOURCES = Object.freeze([
  'scripts/app-bundle-sign.mjs',
  'src/framework/security/app-import/zip.js',
  'src/framework/security/app-import/signature.js',
  'src/framework/security/app-import/verify.js',
  'src/framework/security/app-import/key-store.js',
  'src/framework/config/app-manifest.js',
  'src/framework/config/paths.js'
]);

/** 工具包自己的 package.json（唯一的外部依赖是 yauzl） */
const KIT_PACKAGE_JSON = Object.freeze({
  name: 'app-dev-kit',
  version: '1.0.0',
  private: true,
  type: 'module',
  description: '应用包签名工具（由平台管理后台生成，与平台验签逻辑同源）',
  scripts: {
    sign: 'node scripts/app-bundle-sign.mjs',
    'pack-demo': 'node scripts/pack-demo.mjs'
  },
  dependencies: {
    yauzl: '^3.2.0'
  }
});

/**
 * 示例应用的 appId
 *
 * 刻意不叫 `example`/`sample`：README 里要讲「改成你自己的标识」，
 * 名字本身不起眼反而容易被整包改名后忘了改 manifest。
 */
const EXAMPLE_APP_ID = 'demo';

/**
 * 生成示例应用的文件清单
 *
 * 结构就是导入包允许的形态：根 `manifest.json` + `app/<appId>/` + `api/<System>/`。
 * 只给最小可运行骨架 —— 给太多代码，发布方会连自己不需要的部分一起抄。
 *
 * @returns {Array<{name:string, data:string}>} 文件条目（相对包根目录）
 */
function buildExampleApp() {
  const appId = EXAMPLE_APP_ID;
  return [
    {
      name: 'manifest.json',
      data: `${JSON.stringify(
        {
          appId,
          name: '示例应用',
          builtin: false,
          version: 1,
          apiSystems: ['Demo'],
          dependsOn: [],
          web: { enabled: false, prefix: `/${appId}`, spa: true, injectBase: true }
        },
        null,
        2
      )}\n`
    },
    {
      name: `app/${appId}/config.js`,
      data: `/**
 * 应用声明（启动期由 loader \`await import()\`，改完要重启）
 *
 * 🔴 这个文件里的一切都在服务端执行，拥有完整进程权限 ——
 *    这就是「持有签名私钥 = 任意代码执行权」那句话的由来。
 */
const config = {
  appId: '${appId}',
  name: '示例应用',
  /* 默认关闭：装完先去「应用管理」里手动启用，避免装完立刻影响线上 */
  enabled: false
};

export default config;
`
    },
    {
      name: 'api/Demo/system.json',
      data: `${JSON.stringify(
        {
          name: 'Demo',
          /* 🔴 后端 API 一律 /api/* 前缀（与前端挂载路径隔离） */
          prefix: '/api/demo',
          /* app_id = 会话归属（决定读哪张 sid），必须等于 manifest.appId */
          app_id: appId,
          /* owner_app_id = 管理归属（生命周期 / 停用） */
          owner_app_id: appId
        },
        null,
        2
      )}\n`
    },
    {
      name: 'api/Demo/v1/ping.js',
      data: `/**
 * 最小业务接口：GET /api/demo/v1/ping
 *
 * 返回 { code, message, data } 是平台统一信封，写别的形状前端要额外适配。
 *
 * @param {import('fastify').FastifyInstance} fastify
 */
async function registerDemoRoutes(fastify) {
  fastify.get('/ping', async (request, reply) => {
    return reply.send({ code: 200, message: 'pong', data: { at: new Date().toISOString() } });
  });
}

export default registerDemoRoutes;
`
    }
  ];
}

/**
 * 生成工具包 README（打包教程 + 开发要求）
 *
 * 写成一整段而不是模板片段：它要能被单独阅读，跟着包走，
 * 不依赖管理后台是否开着、也不依赖读者能不能上网。
 *
 * @returns {string} Markdown 文本
 */
function buildReadme() {
  return `# 应用开发工具包

这个包由平台管理后台生成，里面的**签名逻辑与服务端验签逻辑是同一份代码**
（构建时直接从平台仓库拷贝），所以不存在「本地签过了、平台说验不过」的两套实现偏差。

## 0. 环境

- Node.js 18 以上
- 首次使用先装依赖：

\`\`\`bash
npm install
\`\`\`

## 1. 目录约定

导入包必须是**扁平结构**，顶层只允许这五个目录 + 两个根文件：

\`\`\`
your-app.zip
├── manifest.json          ← 必须，唯一的根清单
├── sig.json               ← 签名后才有，由本工具生成
├── app/<appId>/           ← 应用代码（config.js 等）
├── api/<System>/          ← 后端接口（拆成标准 system 目录）
├── models/                ← 数据模型（可选）
├── migrations/            ← 数据库迁移（可选）
└── web/                   ← 前端构建产物（可选，vite build 的输出）
\`\`\`

超出这五个目录会直接被拒（\`顶层目录不在白名单\`）。
\`app/ api/ models/ migrations/\` 下只允许 \`.js\` / \`.json\`；\`web/\` 放宽到静态资源类型。

## 2. manifest.json

\`\`\`json
{
  "appId": "demo",
  "name": "示例应用",
  "builtin": false,
  "version": 1,
  "apiSystems": ["Demo"],
  "dependsOn": [],
  "web": { "enabled": false, "prefix": "/demo", "spa": true, "injectBase": true }
}
\`\`\`

| 字段 | 约束 |
|---|---|
| \`appId\` | \`^[A-Za-z0-9][A-Za-z0-9_-]*$\`，且必须与目录名一致 |
| \`builtin\` | **必须是 \`false\`**。写 \`true\` 的包会被拒 —— 否则一个签名包就能覆盖平台内置代码 |
| \`version\` | 正整数或语义化版本串；**升级时只能变大** |
| \`apiSystems\` | 数组，系统名 \`^[A-Za-z0-9][A-Za-z0-9._-]*$\` |
| \`dependsOn\` | 数组，不能包含自己 |
| \`web\` | 可选。\`prefix\` 必须以 \`/\` 开头 |

🔴 \`apiSystems\` **不能用平台保留名**：\`admin\`、\`auth\`、\`files\`、\`firewall\`、\`notice\`、
\`oauth21\`、\`system\`、\`user\`、\`verify\`。用保留名等于试图接管平台自己的路由，会被直接拒绝。

## 3. API 系统的三条硬要求

1. **\`prefix\` 必须带 \`/api/\`**：\`/api/demo\` 合法，\`/demo\` 不合法。
   \`/api/*\` 是接口专用命名空间，前端页面挂载路径不许占用。
2. **\`app_id\` 必须等于 \`manifest.appId\`**。它决定读哪张 \`sid\`（会话按应用分名）。
   写错的表现是「接口能调，但会话被判成跨应用」。
3. **\`owner_app_id\` 也写上**：\`app_id\` 是会话归属，\`owner_app_id\` 是管理归属，
   两个都写才既有隔离、又能被应用管理页管到。

\`\`\`json
{ "name": "Demo", "prefix": "/api/demo", "app_id": "demo", "owner_app_id": "demo" }
\`\`\`

## 4. 打包 → 签名 → 导入

### 4.1 打包

把源码按第 1 节的目录结构放好，压成 zip。**不要**把 \`node_modules\`、\`.git\`、
编辑器配置打进去（会撞文件数上限，也毫无意义）。

\`\`\`bash
# 在 your-app/ 目录内执行（把内容打成"根就是 manifest.json"的扁平包）
zip -r ../your-app.zip . -x 'node_modules/*' '.git/*'
\`\`\`

### 4.2 签名

平台下发的私钥是**口令加密**的（文件头是 \`-----BEGIN ENCRYPTED PRIVATE KEY-----\`）。
口令由生成它的超管自己设定，**平台不保存** —— 忘了就签不出包，只能重新生成密钥。

\`\`\`bash
# 本地机器：口令放文件，别写进命令行
node scripts/app-bundle-sign.mjs your-app.zip \\
  --key ./private.pem \\
  --out ./sig.json \\
  --passphrase-file ./private.pass
\`\`\`

\`\`\`bash
# CI（无人值守）：口令放 secret 环境变量
APP_SIGN_KEY_PASSPHRASE="$SIGN_KEY_PASSPHRASE" \\
node scripts/app-bundle-sign.mjs your-app.zip \\
  --key ./private.pem \\
  --out ./sig.json
\`\`\`

- \`private.pem\` 是**平台生成密钥时一次性下发**的那把私钥，务必离线保管；
- 口令读取优先级：\`--passphrase-file\` > 环境变量 \`APP_SIGN_KEY_PASSPHRASE\`；
- 🔴 工具**不接受**把口令写在命令行参数上 —— 命令行会进 shell history、\`ps\` 输出与 CI 日志，
  那样口令比私钥本身更容易泄露；
- \`appId\` / \`version\` 从包内 \`manifest.json\` 读取，不用手填；
- 签名覆盖 \`{appId, version, sha256}\`，其中 \`sha256\` 是**排除 sig.json 自身**后的内容摘要。
- \`keyId\` 从私钥自动派生，不用手填 —— 它必须等于平台那把公钥的标识，手填只会填错。

### 4.2.1 手上的私钥还是明文怎么办

平台早期下发的密钥没有口令保护。签名时工具会打一行警告：

\`\`\`
⚠️  这把私钥没有口令保护（明文 PEM）：文件被拷走就等于私钥泄露。
\`\`\`

它**仍然能签**（不会因此失败），但应该尽快去「应用签名密钥」页生成一把新的：
新密钥自动接管，用旧钥签过的包仍能通过验签。

### 4.3 把 sig.json 放进包里

\`sig.json\` 必须位于包**根目录**（与 \`manifest.json\` 同级），然后重新压一次 zip。
签名算的是「不含 sig.json 的内容摘要」，所以先把 sig.json 放进去再签也不会死循环，
但按本工具的顺序（先签、后放、再压缩）最不容易出错。

### 4.4 导入

管理后台 → 应用管理 → 导入应用 → 选择 zip。
导入前会检查平台是否已配置验签密钥；没配置会先让你去找超管生成。
导入过程包含二次验证（邮箱验证码或密码），成功后需要重启服务才生效。

## 5. 常见失败原因

| 提示 | 原因 |
|---|---|
| \`顶层目录不在白名单\` | 包不是扁平结构，或压进了 \`node_modules\`/\`.git\` |
| \`文件类型不在白名单\` | \`app/ api/ models/ migrations/\` 下出现了 \`.ts\`/\`.map\` 等非 js/json 文件 |
| \`manifest.builtin 必须为 false\` | 照内置应用的 manifest 抄的 |
| \`apiSystems 含平台保留系统名\` | 用了 \`admin\`/\`auth\` 这类名字 |
| \`ZIP 摘要与签名文件不匹配\` | 签完之后又改了包内容（改一行也算） |
| \`没有配置 keyId=… 的公钥\` | 用的私钥不是平台当前生效的那把（多半是旧的，已轮换） |
| \`Ed25519 验签失败\` | 私钥与平台公钥不成对 |
| \`这把私钥有口令保护：请用 APP_SIGN_KEY_PASSPHRASE…\` | 私钥是加密的，但口令没给（没传环境变量也没传 \`--passphrase-file\`） |
| \`私钥口令不正确\` | 口令跟这把私钥不匹配 —— 多半是把手上的口令和另一把密钥的对调了 |
| \`VERSION_NOT_NEWER\` | 版本号没变大 |
| \`DEPENDENCY_MISSING\` | \`dependsOn\` 里的应用没装或没启用 |

## 6. 开发要求（写代码时就要守的）

1. **配置与代码分离**：要改就得重新构建 → 写进代码；改了不该重启 → 写进 \`data/\`。
2. **不 import 别的应用**：\`app/<A>\` 不得 import \`app/<B>\`。跨应用通信走事件总线。
3. **不 import \`scripts/\`**：\`src/\` 里引用脚本会让生产镜像缺文件。
4. **后端 API 一律 \`/api/*\`**：与前端挂载路径物理隔离，避免 SPA 回退抢接口。
5. **统一响应信封**：\`{ code, message, data }\`。
6. **迁移文件必须可回滚**：导入失败会整链回滚，只会前进不会后退的迁移会把人卡死。
7. **单文件 ≤ 10 MB、总量 ≤ 50 MB、文件数 ≤ 500**：超了是拒绝，不是警告。

## 7. 安全提醒

> **持有签名私钥 = 在平台上执行任意代码的权力。**

应用包的 \`app/<appId>/config.js\` 会在服务端被 \`await import()\` 执行，
\`init\`、\`rootPlugins\` 照常注册。文件白名单只防误操作，**不防恶意发布者**。

所以：私钥只放在离线机器上；不提交仓库；不贴聊天工具；怀疑泄露就走
「密钥管理 → 重新生成」，旧密钥会自动退休（旧包仍可验，但新包必须用新钥签）。

**私钥口令**同理：它是这把私钥的第二道门，丢了等于丢了私钥，泄露了等于私钥泄露。
两条规矩：

1. 口令进密码管理器，**不要**和 \`.pem\` 文件放在同一个目录、同一个压缩包、同一封邮件里 ——
   把钥匙和锁放在一起，加口令就白加了。
2. CI 里只用 secret 环境变量（\`APP_SIGN_KEY_PASSPHRASE\`）或挂载的 secret 文件，
   不要在流水线脚本里 echo 它、不要放进构建产物、不要写进 Docker 镜像层。
`;
}

/**
 * 构建工具包
 *
 * @param {object} [options] 选项
 * @param {string} [options.repoRoot] 仓库根（测试注入）
 * @returns {{buffer:Buffer, filename:string, files:string[], bytes:number}} 构建结果
 */
function buildDevKit(options = {}) {
  const repoRoot = options.repoRoot || REPO_ROOT;
  const entries = [];

  for (const rel of KIT_SOURCES) {
    const abs = path.join(repoRoot, rel);
    let content;
    try {
      content = fs.readFileSync(abs);
    } catch (err) {
      // 缺文件就明确失败：静默跳过会下发一个跑不起来的包，用户只会以为"平台坏了"
      throw new Error(`NOT_FOUND:开发工具包缺少源文件 ${rel}（${err?.code || err?.message}）`, { cause: err });
    }
    entries.push({ name: `${KIT_DIR}/${rel}`, data: content, mode: 0o100644 });
  }

  entries.push({
    name: `${KIT_DIR}/package.json`,
    data: `${JSON.stringify(KIT_PACKAGE_JSON, null, 2)}\n`,
    mode: 0o100644
  });
  entries.push({ name: `${KIT_DIR}/README.md`, data: buildReadme(), mode: 0o100644 });

  for (const file of buildExampleApp()) {
    entries.push({ name: `${KIT_DIR}/example-app/${file.name}`, data: file.data, mode: 0o100644 });
  }

  const buffer = createZip(entries);
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    buffer,
    filename: `app-dev-kit-${stamp}.zip`,
    files: entries.map(item => item.name),
    bytes: buffer.length
  };
}

export { KIT_DIR, KIT_SOURCES, KIT_PACKAGE_JSON, EXAMPLE_APP_ID, buildExampleApp, buildReadme, buildDevKit };

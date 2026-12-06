<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t } = useI18n();

/**
 * 应用开发指南（打包教程 + 开发要求 + 工具包下载）
 *
 * === 为什么这一页只有"摘要" ===
 * 完整文档在工具包的 `README.md` 里，由 `app-devkit.service.js` 的 `buildReadme()` 生成 ——
 * 它是**唯一权威版本**，随代码一起演进。页面再抄一份全文，两个月后必然有一边过时，
 * 而开发者不知道该信哪个。
 *
 * 所以这里只放三类东西：
 *   1. 上手必须立刻知道的（目录结构 / manifest 关键字段 / 三条接口硬要求）
 *   2. 不看就会踩坑的（常见失败原因表）
 *   3. 下载入口（工具包里的签名脚本与服务端验签是同一份代码）
 *
 * === 为什么密钥相关的步骤写"去找超管" ===
 * 私钥由超管在密钥管理页生成并**一次性下发**，平台不保存。所以接入方
 * 永远不该问"去哪看私钥" —— 只能找生成它的那个人要，或者让他重新生成一把。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { ArrowLeft, BookOpen, Download, KeyRound, Loader2, PackageCheck, ShieldAlert } from 'lucide-vue-next';
import { useToastStore } from '@/stores/toast';
import { downloadAppDevKit } from '@/api/system';

const toast = useToastStore();
const router = useRouter();

const downloading = ref(false);

/** 下载工具包（含签名脚本、示例应用与完整 README） */
async function download(): Promise<void> {
  if (downloading.value) return;
  downloading.value = true;
  try {
    await downloadAppDevKit();
    toast.push('工具包已开始下载');
  } catch (err) {
    toast.push(err instanceof Error ? err.message : t('下载失败'), 'danger');
  } finally {
    downloading.value = false;
  }
}

/** manifest.json 字段表（与 buildReadme 的表格同口径，但只留最容易写错的几行） */
const MANIFEST_ROWS: ReadonlyArray<{ field: string; rule: string }> = [
  { field: 'appId', rule: '字母数字开头，只含 A-Za-z0-9_-，必须与 app/<appId>/ 目录名一致' },
  { field: 'builtin', rule: '必须是 false —— 写 true 会被拒，否则一个签名包就能覆盖平台内置代码' },
  { field: 'version', rule: '正整数或语义化版本；升级时只能变大，回退会被 VERSION_NOT_NEWER 拦下' },
  { field: 'apiSystems', rule: '数组，系统名不能占用平台保留名（admin / auth / user / system 等）' },
  { field: 'web', rule: '可选；prefix 必须以 / 开头，且不能占用 /api/*' }
];

/** 后端 API 系统的三条硬要求（写错不会报错，只会"接口能调但会话跨应用"） */
const API_RULES: ReadonlyArray<{ title: string; detail: string }> = [
  { title: 'prefix 必须带 /api/', detail: '/api/demo 合法，/demo 不合法。/api/* 是接口专用命名空间，前端页面路径不许占用。' },
  { title: 'app_id 必须等于 manifest.appId', detail: '它决定读哪张 sid（会话按应用分名）。写错的表现是"接口能调，但会话被判成跨应用"。' },
  { title: 'owner_app_id 也要写', detail: 'app_id 是会话归属，owner_app_id 是管理归属，两个都写才既有隔离、又能被应用管理页管到。' }
];

/** 开发要求（七条，照 buildReadme 第 6 节） */
const DEV_RULES: ReadonlyArray<string> = [
  '配置与代码分离：要改就得重新构建 → 写进代码；改了不该重启 → 写进 data/。',
  '不 import 别的应用：app/<A> 不得 import app/<B>，跨应用通信走事件总线。',
  '不 import scripts/：src/ 里引用脚本会让生产镜像缺文件。',
  '后端 API 一律 /api/*：与前端挂载路径物理隔离，避免 SPA 回退抢接口。',
  '统一响应信封：code / message / data 三段。',
  '迁移文件必须可回滚：导入失败会整链回滚，只会前进的迁移会把人卡死。',
  '单文件 ≤ 10 MB、总量 ≤ 50 MB、文件数 ≤ 500：超了是拒绝，不是警告。'
];

/** 常见失败原因（排障时最常遇到的那几条） */
const FAIL_ROWS: ReadonlyArray<{ msg: string; why: string }> = [
  { msg: '顶层目录不在白名单', why: '包不是扁平结构，或把 node_modules / .git 打进去了' },
  { msg: '文件类型不在白名单', why: 'app/api/models/migrations 下出现了 .ts、.map 等非 js/json 文件' },
  { msg: 'manifest.builtin 必须为 false', why: '照内置应用的 manifest 抄的' },
  { msg: 'apiSystems 含平台保留系统名', why: '用了 admin / auth 这类名字' },
  { msg: 'ZIP 摘要与签名文件不匹配', why: '签完之后又改了包内容（改一行也算）' },
  { msg: '没有配置 keyId=… 的公钥', why: '用的私钥不是当前生效那把（多半是旧的，已被轮换）' },
  { msg: 'Ed25519 验签失败', why: '私钥与平台公钥不成对' },
  { msg: 'VERSION_NOT_NEWER', why: '版本号没变大' },
  { msg: 'DEPENDENCY_MISSING', why: 'dependsOn 里的应用没装或没启用' }
];

/** 返回应用管理 */
function back(): void {
  void router.push({ name: 'system-app' });
}

/** 去密钥管理（生成 / 查看当前生效密钥） */
function goKeys(): void {
  void router.push({ name: 'system-app-keys' });
}
</script>

<template>
  <div class="gd">
    <header class="gd__head">
      <div class="gd__titles">
        <h1 class="gd__title">{{ t('应用开发指南') }}</h1>
        <p class="gd__sub">
          {{ t('打包结构、签名流程、接口硬要求与常见失败原因。完整文档在工具包的 README.md 里，与平台代码同源。') }}
        </p>
      </div>
      <div class="gd__ops">
        <button class="btn btn--sm" type="button" @click="back">
          <ArrowLeft :size="14" aria-hidden="true" /> {{ t('返回应用管理') }}
        </button>
        <button class="btn btn--sm" type="button" @click="goKeys">
          <KeyRound :size="14" aria-hidden="true" /> {{ t('密钥管理') }}
        </button>
        <button class="btn btn--primary btn--sm" type="button" :disabled="downloading" @click="download">
          <Loader2 v-if="downloading" :size="14" class="is-spin" aria-hidden="true" />
          <Download v-else :size="14" aria-hidden="true" />
          {{ downloading ? t('打包中…') : t('下载开发工具包') }}
        </button>
      </div>
    </header>

    <!-- 工具包说明：为什么值得下载，而不是"给个压缩包" -->
    <section class="panel gd__kit">
      <div class="gd__kit-body">
        <PackageCheck :size="20" class="gd__kit-ico" aria-hidden="true" />
        <div>
          <h2 class="gd__kit-title">{{ t('工具包里有什么') }}</h2>
          <ul class="gd__list">
            <li>{{ t('签名脚本 app-bundle-sign.mjs —— 与服务端验签是同一份代码，不存在"本地签过了平台说验不过"') }}</li>
            <li>{{ t('最小示例应用 example-app/ —— 目录结构、manifest、system.json、一个接口，照着改最快') }}</li>
            <li>{{ t('完整 README.md —— 本页是摘要，字段约束与报错含义以它为准') }}</li>
          </ul>
        </div>
      </div>
    </section>

    <!-- ① 四步流程 -->
    <section class="panel">
      <header class="panel__head">
        <span class="panel__title">{{ t('从零到导入：四步') }}</span>
      </header>
      <div class="panel__body gd__steps">
        <article class="gd__step">
          <span class="gd__step-n mono">1</span>
          <div>
            <h3 class="gd__step-title">{{ t('拿私钥') }}</h3>
            <p class="gd__step-desc">
              {{ t('找超级管理员在「密钥管理」生成密钥对。私钥只在那一次出现，由生成者离线保管；平台与服务器都不保存。') }}
            </p>
          </div>
        </article>
        <article class="gd__step">
          <span class="gd__step-n mono">2</span>
          <div>
            <h3 class="gd__step-title">{{ t('按结构写应用') }}</h3>
            <p class="gd__step-desc">
              {{ t('顶层只允许 app/ api/ models/ migrations/ web/ 五个目录，加根目录的 manifest.json。多余目录会被直接拒绝。') }}
            </p>
          </div>
        </article>
        <article class="gd__step">
          <span class="gd__step-n mono">3</span>
          <div>
            <h3 class="gd__step-title">{{ t('打包并签名') }}</h3>
            <p class="gd__step-desc">
              {{ t('压成扁平 zip（根就是 manifest.json），用工具包里的脚本签名产出 sig.json，再与包一起交付。') }}
            </p>
          </div>
        </article>
        <article class="gd__step">
          <span class="gd__step-n mono">4</span>
          <div>
            <h3 class="gd__step-title">{{ t('在管理后台导入') }}</h3>
            <p class="gd__step-desc">
              {{ t('应用管理 → 导入应用。导入前会检查验签密钥是否就绪，导完需要重启服务才生效。') }}
            </p>
          </div>
        </article>
      </div>
    </section>

    <!-- ② 目录结构 -->
    <section class="panel">
      <header class="panel__head">
        <span class="panel__title">{{ t('包结构') }}</span>
      </header>
      <div class="panel__body">
        <pre class="gd__code">your-app.zip
├── manifest.json          ← 必须，唯一的根清单
├── sig.json               ← 签名后才有，由工具生成
├── app/&lt;appId&gt;/           ← 应用代码（config.js 等）
├── api/&lt;System&gt;/          ← 后端接口（标准 system 目录）
├── models/                ← 数据模型（可选）
├── migrations/            ← 数据库迁移（可选）
└── web/                   ← 前端构建产物（可选）</pre>
        <p class="gd__note">
          {{ t('app/ api/ models/ migrations/ 下只允许 .js 与 .json；web/ 放宽到静态资源类型。node_modules 与 .git 不要打进去。') }}
        </p>
      </div>
    </section>

    <!-- ③ manifest -->
    <section class="panel">
      <header class="panel__head">
        <span class="panel__title">{{ t('manifest.json 关键字段') }}</span>
      </header>
      <div class="panel__body">
        <div class="table-wrap">
          <table class="table">
            <colgroup>
              <col style="width: 130px" />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th>{{ t('字段') }}</th>
                <th>{{ t('约束') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in MANIFEST_ROWS" :key="row.field">
                <td><code class="mono">{{ row.field }}</code></td>
                <td class="gd__td-text">{{ t(row.rule) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- ④ 接口三条硬要求 -->
    <section class="panel">
      <header class="panel__head">
        <span class="panel__title">{{ t('后端接口的三条硬要求') }}</span>
      </header>
      <div class="panel__body gd__rules">
        <article v-for="(rule, index) in API_RULES" :key="rule.title" class="gd__rule">
          <span class="gd__rule-n mono">{{ index + 1 }}</span>
          <div>
            <h3 class="gd__rule-title mono">{{ rule.title }}</h3>
            <p class="gd__rule-desc">{{ t(rule.detail) }}</p>
          </div>
        </article>
        <pre class="gd__code">{ "name": "Demo", "prefix": "/api/demo", "app_id": "demo", "owner_app_id": "demo" }</pre>
      </div>
    </section>

    <!-- ⑤ 签名命令 -->
    <section class="panel">
      <header class="panel__head">
        <span class="panel__title">{{ t('签名命令') }}</span>
      </header>
      <div class="panel__body">
        <pre class="gd__code"># 1) 在包目录内打包（根就是 manifest.json）
zip -r ../your-app.zip . -x 'node_modules/*' '.git/*'

# 2) 签名（appId / version 从包内 manifest 读取，不用手填）
node scripts/app-bundle-sign.mjs your-app.zip \
  --key ./private.pem \
  --out ./sig.json

# 3) 把 sig.json 放到包根目录，与 manifest.json 同级</pre>
        <p class="gd__note">
          {{ t('签名覆盖 appId、version 与 sha256 三项，其中 sha256 是排除 sig.json 自身后的内容摘要。签完再改包内容（改一行也算）就会验不过。') }}
        </p>
      </div>
    </section>

    <!-- ⑥ 开发要求 -->
    <section class="panel">
      <header class="panel__head">
        <span class="panel__title">{{ t('写代码时就要守的七条') }}</span>
      </header>
      <div class="panel__body">
        <ol class="gd__ol">
          <li v-for="rule in DEV_RULES" :key="rule">{{ t(rule) }}</li>
        </ol>
      </div>
    </section>

    <!-- ⑦ 常见失败 -->
    <section class="panel">
      <header class="panel__head">
        <span class="panel__title">{{ t('常见失败原因') }}</span>
      </header>
      <div class="panel__body">
        <div class="table-wrap">
          <table class="table">
            <colgroup>
              <col style="width: 240px" />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th>{{ t('提示') }}</th>
                <th>{{ t('原因') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in FAIL_ROWS" :key="row.msg">
                <td><code class="mono gd__err">{{ row.msg }}</code></td>
                <td class="gd__td-text">{{ t(row.why) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- 安全提醒：这一段必须刺眼 -->
    <div class="gd__danger" role="note">
      <ShieldAlert :size="18" aria-hidden="true" />
      <div>
        <strong>{{ t('持有签名私钥 = 在平台上执行任意代码的权力') }}</strong>
        <p>
          {{ t('应用包里的 app/<appId>/config.js 会在服务端被加载执行，init 与 rootPlugins 照常注册。文件白名单只防误操作，不防恶意发布者。') }}
        </p>
        <p>
          {{ t('所以：私钥只放在离线机器上、不提交仓库、不贴聊天工具。怀疑泄露就去密钥管理重新生成 —— 旧密钥会自动退休，旧包仍可验签。') }}
        </p>
      </div>
    </div>

    <p class="gd__foot">
      <BookOpen :size="13" aria-hidden="true" />
      {{ t('本页是摘要；字段细节与报错含义以工具包里的 README.md 为准（它与服务端校验代码同源）。') }}
    </p>
  </div>
</template>

<style scoped>
.gd {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
}

.gd__head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}

.gd__titles {
  flex: 1 1 280px;
  min-width: 0;
}

.gd__title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.gd__sub {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
}

.gd__ops {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

/* ── 工具包说明 ─────────────────────────────────────────────── */
.gd__kit-body {
  display: flex;
  gap: 12px;
  padding: 14px 16px;
}

.gd__kit-ico {
  flex: none;
  color: var(--mauth-primary);
}

.gd__kit-title {
  margin: 0 0 6px;
  font-size: 13px;
  font-weight: 600;
}

.gd__list {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.8;
  color: var(--mauth-text-mid);
}

/* ── 四步 ───────────────────────────────────────────────────── */
.gd__steps {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}

.gd__step {
  display: flex;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--mauth-radius-sm, 10px);
  background: var(--mauth-surface-2, color-mix(in srgb, var(--mauth-text) 4%, transparent));
}

.gd__step-n {
  flex: none;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--mauth-primary-soft, color-mix(in srgb, var(--mauth-primary) 14%, transparent));
  color: var(--mauth-primary);
  font-size: 12px;
}

.gd__step-title {
  margin: 0 0 4px;
  font-size: 13px;
  font-weight: 600;
}

.gd__step-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
}

/* ── 代码块 ─────────────────────────────────────────────────── */
.gd__code {
  margin: 0;
  padding: 12px 14px;
  border-radius: var(--mauth-radius-sm, 10px);
  background: color-mix(in srgb, var(--mauth-text) 6%, transparent);
  color: var(--mauth-text);
  font-family: var(--mauth-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12px;
  line-height: 1.7;
  overflow-x: auto;
  white-space: pre;
}

.gd__note {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
}

/* ── 三条硬要求 ─────────────────────────────────────────────── */
.gd__rules {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gd__rule {
  display: flex;
  gap: 10px;
}

.gd__rule-n {
  flex: none;
  width: 20px;
  font-size: 12px;
  color: var(--mauth-text-faint);
  text-align: right;
}

.gd__rule-title {
  margin: 0 0 2px;
  font-size: 12px;
  font-weight: 600;
  color: var(--mauth-text);
  word-break: break-all;
}

.gd__rule-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
}

/* ── 列表 ───────────────────────────────────────────────────── */
.gd__ol {
  margin: 0;
  padding-left: 20px;
  font-size: 12px;
  line-height: 2;
  color: var(--mauth-text-mid);
}

.gd__td-text {
  font-size: 12px;
  line-height: 1.7;
  color: var(--mauth-text-mid);
}

.gd__err {
  font-size: 12px;
  color: var(--mauth-danger);
}

/* ── 安全提醒 ───────────────────────────────────────────────── */
.gd__danger {
  display: flex;
  gap: 12px;
  padding: 14px 16px;
  border-radius: var(--mauth-radius-sm, 10px);
  border: 1px solid color-mix(in srgb, var(--mauth-danger) 30%, transparent);
  background: color-mix(in srgb, var(--mauth-danger) 7%, transparent);
}

.gd__danger > svg {
  flex: none;
  color: var(--mauth-danger);
}

.gd__danger strong {
  display: block;
  font-size: 13px;
  color: var(--mauth-danger);
}

.gd__danger p {
  margin: 6px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--mauth-text-mid);
}

.gd__foot {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 12px;
  color: var(--mauth-text-faint);
}

.is-spin {
  animation: gd-spin 0.9s linear infinite;
}

@keyframes gd-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .is-spin {
    animation: none;
  }
}
</style>

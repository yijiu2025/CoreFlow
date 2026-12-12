/**
 * 藏宝阁应用包「一条命令签名」入口
 *
 * ── 为什么要有这个文件 ──
 * `vault-pack.mjs --sign` 要求口令走**环境变量或文件**，而且刻意不接受命令行明文
 * （明文会进 shell history、进进程列表 `ps`）。这对 CI 是对的，对「人在本机签一次」
 * 就变成了摩擦：要么 `export PASS='...'`（进 history），要么手写一个明文文件
 * （忘了删就一直躺在磁盘上）。
 *
 * 这里补的是那个人机缺口：**在终端里敲口令，不回显、不落盘、不进 history**。
 *
 * ── 它做的三件事 ──
 * 1. 从终端读口令（关掉回显；非 TTY 时退化为读一行，方便管道/CI）；
 * 2. 把口令写进系统临时目录里的一个 0600 文件，交给 `vault-pack.mjs`；
 * 3. 无论成功失败，在 `finally` 里删掉那个文件（删不掉就覆盖成空再删）。
 *
 * 打包 + 签名 + 把 sig.json 嵌进包根 + 用服务端 `verifyBundle` 复验，
 * 全部由 `vault-pack.mjs` 完成 —— 本文件不重复那些逻辑，只负责"安全地递口令"。
 *
 * ── 用法 ──
 *   node scripts/vault-sign.mjs
 *   node scripts/vault-sign.mjs --key "C:/Users/me/Downloads/app-signing-key-xxxx.pem"
 *   node scripts/vault-sign.mjs --key ./k.pem --out dist-bundles
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 默认私钥路径：平台下发时用户保存的位置（可用 --key 覆盖） */
const DEFAULT_KEY = path.join(os.homedir(), 'Downloads', 'app-signing-key-2ab9639a1f8246d9.pem');

/** 口令环境变量名（与 `app-bundle-sign.mjs` 一致） */
const PASSPHRASE_ENV = 'APP_SIGN_KEY_PASSPHRASE';

const USAGE = [
  '用法: node scripts/vault-sign.mjs [选项]',
  '',
  '选项:',
  '  --key <path>    私钥 PEM（默认 <用户目录>/Downloads/app-signing-key-2ab9639a1f8246d9.pem）',
  '  --out <dir>     产物目录（默认 dist-bundles）',
  '  --help          显示本帮助',
  '',
  `口令来源优先级：终端输入（默认，不回显） > 环境变量 ${PASSPHRASE_ENV}`,
  '🔴 刻意不提供 --passphrase：命令行明文会进 shell history 与进程列表。'
].join('\n');

/**
 * 解析命令行参数
 *
 * @param {string[]} argv 参数
 * @returns {{key:string, out:string, help:boolean}}
 */
function parseArgs(argv) {
  const result = { key: DEFAULT_KEY, out: 'dist-bundles', help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      result.help = true;
      continue;
    }
    const eq = arg.indexOf('=');
    const [name, inline] = eq > 0 ? [arg.slice(0, eq), arg.slice(eq + 1)] : [arg, ''];
    const next = () => (eq > 0 ? inline : argv[++i] || '');
    if (name === '--key') result.key = next();
    else if (name === '--out') result.out = next();
    else throw new Error(`未知参数: ${arg}（--help 看用法）`);
  }
  return result;
}

/**
 * 从终端读一行口令，**不回显**
 *
 * 🔴 不用 `readline`：它没有"关掉回显"的开关（只能自己 mute output，容易被别处恢复）。
 *    这里直接开 raw mode 逐字符收，屏幕上一个字符都不打 —— 连 `*` 都不打，
 *    是因为星号个数会泄露口令长度。
 *
 * @param {string} prompt 提示语
 * @returns {Promise<string>} 用户输入（不含换行）
 */
function readPassphrase(prompt) {
  const stdin = process.stdin;
  /* 非 TTY（管道 / CI）：没有回显问题，读一行即可 */
  if (!stdin.isTTY) {
    return new Promise(resolve => {
      let raw = '';
      stdin.setEncoding('utf8');
      stdin.on('data', chunk => {
        raw += chunk;
      });
      stdin.on('end', () => resolve(raw.split(/\r?\n/u)[0] || ''));
    });
  }

  return new Promise((resolve, reject) => {
    process.stdout.write(prompt);
    const chars = [];
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
    };

    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(chars.join(''));
          return;
        }
        /* Ctrl+C：raw mode 下不会自己生成 SIGINT，必须手动收 */
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          reject(new Error('已取消'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          chars.pop();
          continue;
        }
        chars.push(ch);
      }
    };

    stdin.on('data', onData);
  });
}

/**
 * 主流程
 *
 * @param {string[]} argv 参数
 * @returns {Promise<void>}
 */
async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }

  const keyPath = path.resolve(args.key);
  if (!fs.existsSync(keyPath)) {
    throw new Error(`私钥不存在: ${keyPath}\n用 --key <path> 指定，或在后台「应用签名密钥」里重新下载。`);
  }

  const fromEnv = process.env[PASSPHRASE_ENV] || '';
  const passphrase = fromEnv || (await readPassphrase('私钥口令（输入不回显，回车确认）: '));
  if (!passphrase) throw new Error(`口令为空。未从终端读到口令时，可用环境变量 ${PASSPHRASE_ENV} 提供。`);

  /*
   * 口令落盘到一个 0600 的临时文件，只为把它交给子进程。
   * 🔴 用 `mkdtempSync` 而不是固定文件名：并发跑两次时固定名会互相覆盖，
   *    表现为"随机换了一把口令"，然后报"私钥解密失败"——最难查的那类。
   */
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-sign-'));
  const passFile = path.join(tmpDir, 'passphrase');
  const cleanup = () => {
    try {
      /* 先覆写成空再删：单靠 unlink 在某些文件系统上仍可能被恢复 */
      fs.writeFileSync(passFile, '', { mode: 0o600 });
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* 清理失败不该掩盖签名结果，交给用户自己删临时目录 */
      process.stderr.write(`⚠️  临时口令文件未能删除，请手动删除: ${tmpDir}\n`);
    }
  };

  try {
    fs.writeFileSync(passFile, passphrase, { mode: 0o600 });
    const result = spawnSync(
      process.execPath,
      [
        path.join(REPO_ROOT, 'scripts', 'vault-pack.mjs'),
        '--sign',
        '--key',
        keyPath,
        '--out',
        args.out,
        '--passphrase-file',
        passFile
      ],
      { cwd: REPO_ROOT, stdio: 'inherit' }
    );
    if (result.status !== 0) throw new Error('签名流程失败（上面有 vault-pack 的具体输出）');
  } finally {
    cleanup();
  }
}

main().catch(err => {
  process.stderr.write(`签名失败: ${err.message}\n`);
  process.exitCode = 1;
});

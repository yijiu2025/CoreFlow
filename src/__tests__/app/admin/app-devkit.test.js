/**
 * 应用开发工具包：内容完整性守卫
 *
 * ── 这个测试真正防的是什么 ──
 * 工具包是「拷真实文件」而不是「另写一份」，代价是它对源码路径有暗依赖。
 * 本仓库历史上多次搬动 `src/framework/**` 目录，一旦其中某个文件被挪走，
 * `buildDevKit()` 有两种坏法：
 *
 *   · 抛错 → 下载接口 500，用户当场看到，还算好；
 *   · **静默少一个文件** → 用户拿到包，签名脚本跑不起来，报错指向他完全
 *     不认识的模块 —— 这是最难排查的一类（错在发布方，痛在接入方）。
 *
 * 所以这里逐个断言 `KIT_SOURCES` 里的文件**都在包里**，且包能被第三方
 * zip 实现正常读回（不是自己读自己）。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import fs from 'node:fs';
import path from 'node:path';

import yauzl from 'yauzl';

import { buildDevKit, KIT_DIR, KIT_SOURCES } from '../../../app/admin/services/app-devkit.service.js';

/**
 * 用 yauzl 列出包内全部条目名
 *
 * @param {Buffer} buffer ZIP 内容
 * @returns {Promise<string[]>} 条目名
 */
function listNames(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (err, zipfile) => {
      if (err) return reject(err);
      const names = [];
      zipfile.on('error', reject);
      zipfile.on('end', () => resolve(names));
      zipfile.on('entry', entry => {
        names.push(entry.fileName);
        zipfile.readEntry();
      });
      zipfile.readEntry();
    });
  });
}

describe('开发工具包', () => {
  /** 整个用例集共用一个构建结果（构建要读十几个文件，不必每次重来） */
  let kit = null;
  let names = [];

  beforeAll(async () => {
    kit = buildDevKit();
    names = await listNames(kit.buffer);
  });

  test('产物是合法 zip，文件名带日期', () => {
    expect(Buffer.isBuffer(kit.buffer)).toBe(true);
    expect(kit.buffer.length).toBeGreaterThan(1024);
    expect(kit.filename).toMatch(/^app-dev-kit-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(names.length).toBeGreaterThan(5);
  });

  test('🔴 每个源码依赖都在包里（静默缺件守卫）', () => {
    for (const source of KIT_SOURCES) {
      // 相对路径原样保留在包里 —— 这正是「零改写」的前提
      expect(names).toContain(`${KIT_DIR}/${source}`);
    }
  });

  test('源码依赖在磁盘上真实存在（路径没被搬走）', () => {
    // 与上一条互补：上一条查包，这一条查源头，任一处漂移都会红
    for (const source of KIT_SOURCES) {
      expect(fs.existsSync(path.join(process.cwd(), source))).toBe(true);
    }
  });

  test('入口脚本与说明文件可执行', () => {
    // package.json 是工具包自洽的前提：签名脚本要能被 `node scripts/...` 直接跑起来
    expect(names).toContain(`${KIT_DIR}/package.json`);
    expect(names).toContain(`${KIT_DIR}/README.md`);
    // 最小示例应用也得在，否则「照着改」这件事无从下手
    expect(names.some(name => name.startsWith(`${KIT_DIR}/example-app/`))).toBe(true);
  });

  test('包内不含私钥或任何密钥材料', () => {
    // 工具包是要被大范围分发的，混进密钥材料等于公开私钥
    const raw = kit.buffer.toString('latin1');
    expect(raw).not.toContain('PRIVATE KEY');
  });

  test('两次构建的条目清单一致（内容确定）', () => {
    const again = buildDevKit();
    expect(again.files).toEqual(kit.files);
    // 字节不比较：zip 里带 DOS 时间戳（2 秒粒度），跨窗口两次构建必然不同，
    // 断言字节相等会变成一条偶发失败的假红
  });
});

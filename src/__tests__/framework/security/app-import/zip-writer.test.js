/**
 * 最小 ZIP 写入器：字节级契约守卫
 *
 * ── 为什么必须用「外部读回」验证 ──
 * ZIP 是字节布局协议，自己写完自己读最容易变成**同一个错误实现的自证**：
 * 偏移写错、但读的时候也按同样的错误偏移读，于是测试全绿，而真实的解压工具
 * 打不开。所以这里全部用 `yauzl`（第三方只读实现，仓库已有依赖）读回，
 * 让「产出物」和「解析方」不共享任何代码。
 *
 * 覆盖的坑（都是会真的导致「包打不开」而不是报错的）：
 *   · 中文路径：通用标志位 bit 11（0x0800）没置位 ⇒ Windows 资源管理器显示乱码
 *   · 空文件：deflateRaw('') 不是零字节，方法位与大小字段必须分别对
 *   · 可执行位：unix mode 放**外部属性高 16 位**，放低位则 chmod +x 丢失
 *   · CRC：写错不会让解压立刻失败，但 unzip -t 会报「bad CRC」
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import zlib from 'node:zlib';

import yauzl from 'yauzl';

import { createZip, crc32 } from '../../../../framework/security/app-import/zip-writer.js';

/**
 * 用 yauzl 读回全部条目
 *
 * @param {Buffer} buffer ZIP 内容
 * @returns {Promise<Array<{name:string, content:string, uncompressedSize:number, externalFileAttributes:number}>>} 条目
 */
function readZip(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (err, zipfile) => {
      if (err) return reject(err);
      const out = [];
      zipfile.on('error', reject);
      zipfile.on('end', () => resolve(out));
      zipfile.on('entry', entry => {
        const isDir = entry.fileName.endsWith('/');
        if (isDir) {
          out.push({
            name: entry.fileName,
            content: '',
            uncompressedSize: 0,
            externalFileAttributes: entry.externalFileAttributes
          });
          return zipfile.readEntry();
        }
        zipfile.openReadStream(entry, (streamErr, stream) => {
          if (streamErr) return reject(streamErr);
          const chunks = [];
          stream.on('data', chunk => chunks.push(chunk));
          stream.on('error', reject);
          stream.on('end', () => {
            out.push({
              name: entry.fileName,
              content: Buffer.concat(chunks).toString('utf8'),
              uncompressedSize: entry.uncompressedSize,
              externalFileAttributes: entry.externalFileAttributes
            });
            zipfile.readEntry();
          });
        });
      });
      zipfile.readEntry();
    });
  });
}

describe('CRC32', () => {
  test('与标准测试向量一致', () => {
    // 这是 CRC-32/ISO-HDLC 的公开测试向量，任何实现都必须得到同一个值
    expect(crc32(Buffer.from('123456789', 'utf8'))).toBe(0xcbf43926);
  });

  test('空缓冲为 0', () => {
    expect(crc32(Buffer.alloc(0))).toBe(0);
  });

  test('与 zlib 的 CRC32 实现一致（若运行时提供）', () => {
    // zlib.crc32 在 Node 20.15+ 才有；老版本跳过而不是失败，避免测试绑死版本
    if (typeof zlib.crc32 !== 'function') return;
    const buf = Buffer.from('应用签名密钥只出现一次', 'utf8');
    expect(crc32(buf)).toBe(zlib.crc32(buf));
  });
});

describe('ZIP 写入：基本还原', () => {
  test('单文件内容逐字节还原', async () => {
    const zip = createZip([{ name: 'a.txt', data: 'hello 世界' }]);
    const entries = await readZip(zip);

    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('a.txt');
    expect(entries[0].content).toBe('hello 世界');
    expect(entries[0].uncompressedSize).toBe(Buffer.byteLength('hello 世界', 'utf8'));
  });

  test('多文件保持给定顺序', async () => {
    const zip = createZip([
      { name: 'README.md', data: '# kit' },
      { name: 'scripts/sign.mjs', data: 'export {};' }
    ]);
    const entries = await readZip(zip);
    expect(entries.map(item => item.name)).toEqual(['README.md', 'scripts/sign.mjs']);
  });

  test('无条目时拒绝构造（空 zip 对调用方永远是个 bug）', () => {
    expect(() => createZip([])).toThrow(/至少需要一个条目/);
  });
});

describe('ZIP 写入：文件名编码', () => {
  test('中文路径不乱码（通用标志位 bit 11 生效）', async () => {
    const zip = createZip([{ name: 'src/中文目录/说明.md', data: '内容' }]);
    const entries = await readZip(zip);

    // 读回的名字与写入时一致，说明 UTF-8 标志位被 yauzl 认了
    expect(entries[0].name).toBe('src/中文目录/说明.md');
    expect(entries[0].content).toBe('内容');
  });

  test('文件名里带空格与括号（打包脚本常见）', async () => {
    const zip = createZip([{ name: 'api/Demo/v1/hello world (1).js', data: '' }]);
    const entries = await readZip(zip);
    expect(entries[0].name).toBe('api/Demo/v1/hello world (1).js');
  });
});

describe('ZIP 写入：可执行位与空文件', () => {
  test('mode 写进外部属性高 16 位（chmod +x 能保留）', async () => {
    const zip = createZip([{ name: 'scripts/run.sh', data: '#!/bin/sh\n', mode: 0o100755 }]);
    const entries = await readZip(zip);

    // yauzl 把 unix mode 放在 externalFileAttributes 高 16 位
    expect(entries[0].externalFileAttributes >>> 16).toBe(0o100755);
  });

  test('缺省 mode 为普通文件 0644', async () => {
    const zip = createZip([{ name: 'a.js', data: 'x' }]);
    const entries = await readZip(zip);
    expect(entries[0].externalFileAttributes >>> 16).toBe(0o100644);
  });

  test('空文件仍可读回且大小为 0', async () => {
    const zip = createZip([
      { name: 'empty.txt', data: '' },
      { name: 'next.txt', data: 'ok' }
    ]);
    const entries = await readZip(zip);

    expect(entries[0].uncompressedSize).toBe(0);
    expect(entries[0].content).toBe('');
    // 空文件之后的条目仍能被正确定位（中央目录偏移没错位）
    expect(entries[1].content).toBe('ok');
  });

  test('Buffer 入参与 string 等价', async () => {
    const text = '二进制内容 \u0000\u0001';
    const zip = createZip([
      { name: 's.txt', data: text },
      { name: 'b.txt', data: Buffer.from(text, 'utf8') }
    ]);
    const entries = await readZip(zip);
    expect(entries[0].content).toBe(entries[1].content);
  });
});

describe('ZIP 写入：压缩与尺寸', () => {
  test('较大内容能完整压缩还原', async () => {
    const big = 'abcdefghij'.repeat(5000);
    const zip = createZip([{ name: 'big.js', data: big }]);
    // 高度重复的内容压缩后应显著变小，否则说明走了 store（未压缩）分支
    expect(zip.length).toBeLessThan(big.length);
    const entries = await readZip(zip);
    expect(entries[0].content).toBe(big);
    expect(entries[0].uncompressedSize).toBe(Buffer.byteLength(big, 'utf8'));
  });

  test('中央目录记录完整（文件数 = 条目数）', () => {
    const zip = createZip([
      { name: 'a', data: '1' },
      { name: 'b', data: '2' },
      { name: 'c', data: '3' }
    ]);
    // EOCD 的「本盘/总条目数」位于尾部 22 字节块的第 8、10 字节
    const eocd = zip.length - 22;
    expect(zip.readUInt32LE(eocd)).toBe(0x06054b50);
    expect(zip.readUInt16LE(eocd + 8)).toBe(3);
    expect(zip.readUInt16LE(eocd + 10)).toBe(3);
  });
});

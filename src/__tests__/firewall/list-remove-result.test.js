/**
 * 名单删除结果反馈回归测试
 *
 * 旧实现 removeBlock/removeWhitelist 恒返回 undefined，后台 API 无条件把值
 * 放进 applied —— 对已过期/已被其它实例解封的条目虚报"删除成功"。
 * 现在 Lua 返回真实 HDEL 命中数、内存路径返回 Map.delete 结果，调用方据此反馈。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect, beforeEach } from '@jest/globals';

const { setBlock, removeBlock, setWhitelist, removeWhitelist } =
  await import('../../framework/ingress/firewall/block-manager.js');
const { resetMemoryState } = await import('../../framework/ingress/firewall/util/redis.js');

beforeEach(async () => {
  await resetMemoryState();
});

describe('名单删除结果', () => {
  test('解封：首次返回 true，重复解封返回 false', async () => {
    const ip = '192.0.2.10';
    await setBlock(ip, { status: 'BLOCKED', permanent: true });
    expect(await removeBlock(ip)).toBe(true);
    expect(await removeBlock(ip)).toBe(false);
  });

  test('移除白名单：首次返回 true，重复移除返回 false', async () => {
    const ip = '192.0.2.11';
    await setWhitelist(ip, 3600);
    expect(await removeWhitelist(ip)).toBe(true);
    expect(await removeWhitelist(ip)).toBe(false);
  });

  test('从未存在的对象返回 false（不虚报成功）', async () => {
    expect(await removeBlock('192.0.2.99')).toBe(false);
    expect(await removeWhitelist('192.0.2.99')).toBe(false);
  });
});

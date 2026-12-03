/**
 * 节点自动探测测试
 *
 * 只真实加载被测模块，mock 它的两个外部依赖（geoip-lite / fetch），
 * 钉住三件事：数据源 fallback 顺序、中文归一化、失败必须抛错而不是塞假坐标。
 * 打开真实外网会 flake，所以这里一个真实请求都不发。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect, jest, afterEach } from '@jest/globals';

let geoResult = { country: 'CN', region: 'BJ', city: 'Beijing', ll: [39.9, 116.4] };
jest.unstable_mockModule('geoip-lite', () => ({
  __esModule: true,
  default: { lookup: () => geoResult }
}));

const { normalizeDetection, detectPublicNode, IP_SOURCE_IDS, COUNTRY_ZH, REGION_ZH } =
  await import('../../framework/ingress/firewall/util/public-ip.js');

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function jsonResponse(data) {
  return { ok: true, json: async () => data };
}

describe('节点 IP 归一化', () => {
  test('ip-api 中文结果直接用，不被代码映射覆盖', () => {
    const info = normalizeDetection(
      { ip: '1.2.3.4', country: '中国', region: '广东', city: '深圳', lat: 22.54, lon: 114.06 },
      'ip-api'
    );
    expect(info).toMatchObject({ ip: '1.2.3.4', country: '中国', region: '广东', city: '深圳', source: 'ip-api' });
    expect(info.lat).toBe(22.54);
    expect(info.lon).toBe(114.06);
  });

  test('ipinfo 国家/省代码转中文，loc 字符串拆成经纬度', () => {
    const info = normalizeDetection(
      { ip: '2.3.4.5', country: 'CN', region: 'GD', city: 'Shenzhen', loc: '22.54,114.06' },
      'ipinfo'
    );
    expect(info).toMatchObject({ country: '中国', region: '广东', source: 'ipinfo' });
    expect(info.lat).toBe(22.54);
  });

  test('只有 IP 时用本地 GeoIP 兜底归属地', () => {
    geoResult = { country: 'US', region: 'CA', city: 'Mountain View', ll: [37.38, -122.08] };
    const info = normalizeDetection({ ip: '8.8.8.8' }, 'ipify');
    expect(info.source).toBe('ipify');
    expect(info.city).toBe('Mountain View');
    expect(info.lat).toBe(37.38);
  });

  test('非法 IP / 非法坐标不产出脏节点', () => {
    expect(normalizeDetection({ ip: 'not-an-ip' }, 'ip-api')).toBeNull();
    const info = normalizeDetection({ ip: '1.1.1.1', lat: 999, lon: 999 }, 'ip-api');
    expect(info).not.toHaveProperty('lat');
    expect(info).not.toHaveProperty('lon');
  });

  test('中文命名遵循规范：香港/台湾/澳门带「中国」前缀', () => {
    expect(COUNTRY_ZH.HK).toBe('中国香港');
    expect(COUNTRY_ZH.TW).toBe('中国台湾');
    expect(COUNTRY_ZH.MO).toBe('中国澳门');
    expect(REGION_ZH.GD).toBe('广东');
  });
});

describe('节点自动探测 fallback', () => {
  test('第一源成功即返回，不请求后续源', async () => {
    const fetchMock = jest.fn(async url => {
      if (String(url).includes('ip-api.com')) {
        return jsonResponse({
          status: 'success',
          query: '3.3.3.3',
          country: '中国',
          regionName: '北京',
          city: '北京',
          lat: 39.9,
          lon: 116.4
        });
      }
      throw new Error('不该请求到第二个源');
    });
    globalThis.fetch = fetchMock;
    const info = await detectPublicNode();
    expect(info.source).toBe('ip-api');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('第一源失败自动切第二源', async () => {
    globalThis.fetch = jest.fn(async url => {
      if (String(url).includes('ip-api.com')) throw new Error('ECONNRESET');
      if (String(url).includes('ipwho.is')) {
        return jsonResponse({
          success: true,
          ip: '4.4.4.4',
          country: 'United States',
          region: 'California',
          city: 'San Jose',
          latitude: 37.3,
          longitude: -121.9
        });
      }
      throw new Error('不该请求到第三个源');
    });
    const info = await detectPublicNode();
    expect(info.source).toBe('ipwho');
    expect(info.city).toBe('San Jose');
  });

  test('全部失败时抛错，由前端提示手动填写', async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new Error('offline');
    });
    await expect(detectPublicNode()).rejects.toThrow(/自动获取失败/);
  });
});

describe('定位数据源选择', () => {
  test('导出的数据源 id 与后端候选一致', () => {
    expect([...IP_SOURCE_IDS]).toEqual(['auto', 'ip-api', 'ipwho', 'ipip', 'ipinfo', 'ipify']);
  });

  test('指定源时只请求该源，不回退', async () => {
    const fetchMock = jest.fn(async url => {
      if (String(url).includes('ipinfo.io')) {
        return jsonResponse({ ip: '5.5.5.5', country: 'CN', region: 'GD', city: 'Shenzhen', loc: '22.5,114.0' });
      }
      throw new Error('不该请求到别的源');
    });
    globalThis.fetch = fetchMock;
    const info = await detectPublicNode('ipinfo');
    expect(info.source).toBe('ipinfo');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('旧面板值 sohu 映射到现役 ip-api，不静默失效', async () => {
    const fetchMock = jest.fn(async url => {
      if (String(url).includes('ip-api.com')) {
        return jsonResponse({
          status: 'success',
          query: '6.6.6.6',
          country: '中国',
          regionName: '上海',
          city: '上海',
          lat: 31.2,
          lon: 121.5
        });
      }
      throw new Error('不该请求到别的源');
    });
    globalThis.fetch = fetchMock;
    const info = await detectPublicNode('sohu');
    expect(info.source).toBe('ip-api');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('国内源 ipip 无坐标时由 GeoIP 兜底', async () => {
    geoResult = { country: 'CN', region: 'SH', city: 'Shanghai', ll: [31.2, 121.5] };
    const fetchMock = jest.fn(async url => {
      if (String(url).includes('myip.ipip.net')) {
        return jsonResponse({
          ret: 'ok',
          data: { ip: '5.6.7.8', location: ['中国', '上海', '上海', '', '移动'] }
        });
      }
      throw new Error('不该请求到别的源');
    });
    globalThis.fetch = fetchMock;
    const info = await detectPublicNode('ipip');
    expect(info.source).toBe('ipip');
    expect(info.city).toBe('上海');
    expect(info.lat).toBe(31.2);
  });

  test('指定源失败时直接报错，不偷偷换源', async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new Error('offline');
    });
    await expect(detectPublicNode('ipify')).rejects.toThrow(/数据源 ipify 暂不可用/);
  });
});

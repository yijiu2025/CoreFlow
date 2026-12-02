/**
 * resolveGeoInfo 契约测试：公网 IP 必须上报来源地经纬度
 *
 * 背景（2026-12-02 攻击轨迹动画缺失根因之一）：
 *   geoip-lite 的 region 是英文/拼音代码（如 GD/BJ），前端地图表 key 是中文简称，
 *   查表失败会 fallback 到「中国」中心点，与防御节点默认坐标重合 → 轨迹线退化成点。
 *   修复方式：resolveGeoInfo 额外返回 geo.ll = [lat, lon]，前端 getCoord(event) 优先取用。
 *
 * 本测试真实加载被测模块 `resolveGeoInfo`，只 mock 它的两个依赖：
 *   · config-access：给内部 IP 前缀默认值（避免读写磁盘配置）
 *   · geoip-lite：给可控的 lookup 返回值（含 ll），不复制任何被测逻辑
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect, jest } from '@jest/globals';

const { DEFAULT_SECURITY_SETTINGS } = await import('../framework/ingress/firewall/config/defaults.js');
const settings = {
  ...DEFAULT_SECURITY_SETTINGS,
  defense: {
    ...DEFAULT_SECURITY_SETTINGS.defense,
    internalIpPrefixes: ['127.', '10.', '192.168.', '::1']
  }
};

// 可控 GeoIP 返回值：设成 fixture 后由下面每个测试改写
let geoLookupResult = { country: 'CN', region: 'GD', city: 'Shenzhen', ll: [22.54, 114.06] };
jest.unstable_mockModule('../framework/ingress/firewall/interface/config-access.js', () => ({
  readSecuritySettings: () => settings,
  registerSettingsReader: () => {},
  hasSettingsReader: () => true
}));
jest.unstable_mockModule('geoip-lite', () => ({
  __esModule: true,
  default: { lookup: () => geoLookupResult }
}));

const { resolveGeoInfo } = await import('../framework/ingress/firewall/engine/detectors/geo-filter.js');

describe('resolveGeoInfo 来源地经纬度上报', () => {
  test('公网 IP：返回 region/city 且带上 geo.ll 拆出的 lat/lon', () => {
    geoLookupResult = { country: 'CN', region: 'GD', city: 'Shenzhen', ll: [22.54, 114.06] };
    const info = resolveGeoInfo('1.2.3.4');
    expect(info.region).toBe('GD');
    expect(info.city).toBe('Shenzhen');
    expect(info.lat).toBe(22.54);
    expect(info.lon).toBe(114.06);
  });

  test('境外 IP：country 兜底 region，仍带 lat/lon', () => {
    geoLookupResult = { country: 'US', region: 'CA', city: 'Mountain View', ll: [37.38, -122.08] };
    const info = resolveGeoInfo('8.8.8.8');
    expect(info.region).toBe('CA');
    expect(info.lat).toBe(37.38);
    expect(info.lon).toBe(-122.08);
  });

  test('region 缺失时用 country 兜底，lat/lon 不受影响', () => {
    geoLookupResult = { country: 'JP', city: 'Tokyo', ll: [35.68, 139.69] };
    const info = resolveGeoInfo('1.1.1.1');
    expect(info.region).toBe('JP');
    expect(info.lat).toBe(35.68);
    expect(info.lon).toBe(139.69);
  });

  test('geo.ll 非法时不上报 lat/lon（不让坏坐标进地图）', () => {
    geoLookupResult = { country: 'CN', region: 'BJ', city: 'Beijing', ll: null };
    const info = resolveGeoInfo('2.2.2.2');
    expect(info.region).toBe('BJ');
    expect(info).not.toHaveProperty('lat');
    expect(info).not.toHaveProperty('lon');
  });

  test('内网 IP：返回内部网络，不上报 lat/lon', () => {
    const info = resolveGeoInfo('127.0.0.1');
    expect(info.region).toBe('内部网络');
    expect(info).not.toHaveProperty('lat');
    expect(info).not.toHaveProperty('lon');
  });

  test('GeoIP 查不到：返回未知，不上报 lat/lon', () => {
    geoLookupResult = null;
    const info = resolveGeoInfo('203.0.113.1');
    expect(info.region).toBe('未知');
    expect(info).not.toHaveProperty('lat');
    expect(info).not.toHaveProperty('lon');
  });
});

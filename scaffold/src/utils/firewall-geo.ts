export const chinaGeoCoordMap: Record<string, [number, number]> = {
  北京: [116.407526, 39.90403],
  上海: [121.473701, 31.230416],
  天津: [117.190182, 39.125596],
  重庆: [106.504962, 29.533155],
  河北: [114.502461, 38.045474],
  山西: [112.549248, 37.857014],
  辽宁: [123.429096, 41.796767],
  吉林: [125.324542, 43.886841],
  黑龙江: [126.642464, 45.756967],
  江苏: [118.767413, 32.041544],
  浙江: [120.153576, 30.287459],
  安徽: [117.283042, 31.86119],
  福建: [119.306239, 26.075302],
  江西: [115.892151, 28.676493],
  山东: [117.000923, 36.675807],
  河南: [113.665412, 34.757975],
  湖北: [114.298572, 30.584355],
  湖南: [112.982279, 28.19409],
  广东: [113.280637, 23.125178],
  海南: [110.33119, 20.031971],
  四川: [104.065735, 30.659462],
  贵州: [106.713478, 26.578343],
  云南: [102.712251, 25.040609],
  陕西: [108.948024, 34.263161],
  甘肃: [103.823557, 36.058039],
  青海: [101.778916, 36.623178],
  内蒙古: [111.670801, 40.818311],
  广西: [108.320004, 22.82402],
  西藏: [91.132212, 29.660361],
  宁夏: [106.278179, 38.46637],
  新疆: [87.617733, 43.792818]
};

export const globalGeoCoordMap: Record<string, [number, number]> = {
  美国: [-100.417011, 37.09024],
  日本: [138.252924, 36.204824],
  韩国: [127.766922, 35.907757],
  英国: [-2.423234, 54.236107],
  德国: [10.451526, 51.165691],
  法国: [2.213749, 46.227638],
  俄罗斯: [105.318756, 61.52401],
  新加坡: [103.819836, 1.352083],
  中国: [113.665412, 34.757975]
};

/**
 * 内网/未知来源的确定性「示意」落点
 *
 * GeoIP 对内网 IP（127./10./192.168.）和查不到的 IP 不返回经纬度，
 * 若直接 fallback 到「中国」中心点，会与防御节点默认坐标重合 →
 * 攻击轨迹线退化成一个点，看起来像「动画没反应」。
 * 这里用 IP/region 的 hash 在中国范围内生成稳定的伪坐标，让每条线都有可见长度。
 *
 * 🔴 仅用于攻击轨迹的视觉呈现，不代表真实地理位置；真实坐标一律优先用 geo.ll。
 *    同一 IP 每次刷新得到同一个点，不会跳动。
 */
export function pseudoCoordFor(seed?: string): [number, number] {
  const text = String(seed || 'unknown');
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  }
  const u = ((hash >>> 0) % 10000) / 10000;
  const v = ((Math.abs(hash) >>> 3) % 10000) / 10000;
  // 中国大致经纬度范围：lon 100~125, lat 22~45
  return [100 + u * 25, 22 + v * 23];
}

/**
 * 攻击轨迹「起点」坐标统一解析（两个防火墙页面共用）
 *
 * 优先级：真实经纬度 > 中文地名表 > 内网/未知的确定性伪坐标。
 * 传入整个事件对象而不是只传 region 字符串 —— region 是 GeoIP 的英文/拼音代码
 * （GD/BJ），查中文地图表必失败，必须靠 lat/lon 或伪坐标兜底。
 */
export function sourceCoordOf(event: unknown): [number, number] {
  if (!event || typeof event !== 'object') return pseudoCoordFor('unknown');
  const e = event as { lat?: unknown; lon?: unknown; region?: unknown; ip?: unknown };
  const la = Number(e.lat);
  const lo = Number(e.lon);
  if (Number.isFinite(la) && Number.isFinite(lo) && (la !== 0 || lo !== 0)) return [lo, la];
  const base = String(e.region ?? '')
    .split('-')[0]
    .replace(/省|市|自治区|壮族|回族|维吾尔|特别行政区/g, '');
  if (chinaGeoCoordMap[base]) return chinaGeoCoordMap[base];
  if (globalGeoCoordMap[base]) return globalGeoCoordMap[base];
  return pseudoCoordFor(String(e.ip ?? e.region ?? 'unknown'));
}

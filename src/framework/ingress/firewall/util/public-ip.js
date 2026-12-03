/**
 * 防御节点公网 IP 自动探测
 *
 * 节点设置原来只能手填七个字段（IP / 国家 / 省份 / 城市 / 经纬度），管理员往往
 * 并不知道这台机器的出口 IP 落在哪里，填错后地图上的「防御节点」会飘到别处，
 * 攻击轨迹的起点/终点判断也跟着错。本模块提供一个「点一下就回填」的能力。
 *
 * ── 为什么是多个数据源而不是一个 ──
 * 国内网络对境外 IP 查询站的连通性不稳定：ip-api.com 的中文接口在部分机房不通，
 * ipinfo.io 偶发限流甚至超时，ipify 只给 IP 不给归属地。所以按「信息量 + 可达性」
 * 依次尝试，任何一个成功就返回；全失败才报错给前端（不静默塞假坐标）。
 *   1. ip-api.com —— 一次给中文国家/省/市 + 经纬度 + IP（fields 白名单，最小请求）
 *   2. ipwho.is   —— 免费无 Key，英文国家/州/市 + 经纬度 + IP
 *   3. ipip       —— myip.ipip.net，国内出口视角，给 IP + 归属地（无坐标，GeoIP 兜底）
 *   4. ipinfo.io  —— 英文国家码/州/城市 + loc 字符串 + IP（国内常超时，仅作兼容）
 *   5. ipify      —— 只给 IP，归属地交本地 geoip-lite 解析
 *
 * 🔴 旧面板的 sohu / ipapi / baidu 已实测失效（环回地址 / Cloudflare 403 / 404），
 *    不再列入候选；存量配置值映射到 ip-api.com，见 LEGACY_SOURCE_MAP。
 *
 * ── 安全约束 ──
 * · URL 是硬编码常量，不接受任何用户输入 ⇒ 不存在 SSRF 面。
 * · IP 用 `node:net` 的 isIP 校验；经纬度必须是有限数且在合法范围内。
 * · 所有请求带超时与固定 UA，避免机房无外网时接口把管理请求挂死。
 *
 * ── 中文归一化 ──
 * ip-api 已经返回中文，直接用；另外两源的英文/代码按小映射表转中文（国家/地区
 * 名称按规范写「中国香港」「中国台湾」「中国澳门」）。映射表之外的原样保留，
 * 不猜、不编造地名。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import net from 'node:net';
import geoip from 'geoip-lite';
import { createLogger } from '../../../support/log/index.js';

const log = createLogger('framework.firewall.util.public-ip');

/** 数据源超时（毫秒）：管理端手动点击，宁可慢一点也不要挂死 */
const TIMEOUT_MS = 4000;

/** ip-api 的 fields 白名单：逗号分隔，避免返回一堆用不上的字段 */
const IP_API_FIELDS = 'status,message,country,regionName,city,lat,lon,query';

const SOURCES = [
  {
    id: 'ip-api',
    url: `https://ip-api.com/json/?lang=zh-CN&fields=${IP_API_FIELDS}`,
    parse(data) {
      if (data?.status !== 'success') return null;
      return {
        ip: data.query,
        country: data.country,
        region: data.regionName,
        city: data.city,
        lat: data.lat,
        lon: data.lon
      };
    }
  },
  {
    id: 'ipwho',
    url: 'https://ipwho.is/',
    parse(data) {
      if (data?.success !== true || !data?.ip) return null;
      return {
        ip: data.ip,
        country: data.country,
        region: data.region,
        city: data.city,
        lat: data.latitude,
        lon: data.longitude
      };
    }
  },
  {
    // 国内出口视角：与境外源看到的公网 IP 可能不同（走的是不同网络路径），
    // 无经纬度，交给 normalizeDetection 的本地 GeoIP 兜底。
    id: 'ipip',
    url: 'https://myip.ipip.net/json',
    parse(data) {
      if (data?.ret !== 'ok' || !data?.data?.ip) return null;
      const [country, region, city] = Array.isArray(data.data.location) ? data.data.location : [];
      return { ip: data.data.ip, country, region, city };
    }
  },
  {
    id: 'ipinfo',
    url: 'https://ipinfo.io/json',
    parse(data) {
      const [lat, lon] = String(data?.loc || '')
        .split(',')
        .map(Number);
      return {
        ip: data?.ip,
        country: data?.country,
        region: data?.region,
        city: data?.city,
        lat,
        lon
      };
    }
  },
  {
    id: 'ipify',
    url: 'https://api.ipify.org?format=json',
    parse(data) {
      return { ip: data?.ip };
    }
  }
];

/**
 * 对外可选的数据源 id
 *
 * `auto` 不是具体端点，而是「按信息量 + 可达性依次回退」的默认策略；
 * 其余项对应 SOURCES 里的真实端点，前端下拉只展示其中实测可用的五个。
 */
const IP_SOURCE_IDS = Object.freeze(['auto', ...SOURCES.map(item => item.id)]);

/**
 * 旧前端历史 id → 新源映射
 *
 * 旧面板的 sohu / ipapi / baidu 三个端点已失效（分别返回环回地址 / 403 / 404），
 * 存量配置里仍可能是这些值；映射到信息量最全的 ip-api.com 中文接口，避免升级后静默失效。
 */
const LEGACY_SOURCE_MAP = Object.freeze({ sohu: 'ip-api', ipapi: 'ip-api', baidu: 'ip-api' });

/** 国家/地区代码 → 中文（境外常见码 + 中国行政区按规范写法） */
const COUNTRY_ZH = {
  CN: '中国',
  HK: '中国香港',
  TW: '中国台湾',
  MO: '中国澳门',
  US: '美国',
  JP: '日本',
  KR: '韩国',
  SG: '新加坡',
  GB: '英国',
  DE: '德国',
  FR: '法国',
  RU: '俄罗斯',
  CA: '加拿大',
  AU: '澳大利亚',
  IN: '印度',
  BR: '巴西',
  NL: '荷兰',
  IT: '意大利',
  ES: '西班牙',
  MY: '马来西亚',
  TH: '泰国',
  VN: '越南',
  ID: '印度尼西亚',
  PH: '菲律宾'
};

/** GeoIP 省级缩写 → 中文（只收常见码；未收录的原样透传） */
const REGION_ZH = {
  BJ: '北京',
  TJ: '天津',
  SH: '上海',
  CQ: '重庆',
  HE: '河北',
  SX: '山西',
  LN: '辽宁',
  JL: '吉林',
  HL: '黑龙江',
  JS: '江苏',
  ZJ: '浙江',
  AH: '安徽',
  FJ: '福建',
  JX: '江西',
  SD: '山东',
  HA: '河南',
  HB: '湖北',
  HN: '湖南',
  GD: '广东',
  GX: '广西',
  HI: '海南',
  SC: '四川',
  GZ: '贵州',
  YN: '云南',
  SN: '陕西',
  GS: '甘肃',
  QH: '青海',
  NX: '宁夏',
  XJ: '新疆',
  XZ: '西藏',
  NM: '内蒙古'
};

/** 把 Remote IP 查询到的原始字段归一化成节点字段（纯函数，便于单测） */
function normalizeDetection(raw, source) {
  const ip = typeof raw?.ip === 'string' ? raw.ip.trim() : '';
  if (net.isIP(ip) === 0) return null;

  // ipinfo 把坐标塞在 loc 字符串里；normalizeDetection 也认它，便于纯函数测试
  const [locLat, locLon] = String(raw?.loc || '')
    .split(',')
    .map(Number);
  const lat = Number(raw?.lat ?? locLat);
  const lon = Number(raw?.lon ?? locLon);
  const hasCoord = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  // 在线源给了坐标但值是坏的（999 之类）⇒ 不落盘、也不用 GeoIP 去"修正"这个坏值；
  // 只有在线源压根没给坐标（ipify 只给 IP）时才用本地 GeoIP 兜底。
  const rawHasCoord = raw?.lat !== undefined || raw?.lon !== undefined || raw?.loc !== undefined;

  // 本地 GeoIP 兜底：在线源没给归属地（或只给了代码）时补齐
  let geo = null;
  try {
    geo = geoip.lookup(ip);
  } catch (err) {
    log.warn(`GeoIP 兜底查询失败：${err.message}`);
  }

  const countryCode = String(raw.country || geo?.country || '').toUpperCase();
  const regionCode = String(raw.region || geo?.region || '').toUpperCase();

  return {
    ip,
    country: COUNTRY_ZH[countryCode] || String(raw.country || geo?.country || ''),
    region: REGION_ZH[regionCode] || String(raw.region || geo?.region || ''),
    city: String(raw.city || geo?.city || ''),
    ...(hasCoord ? { lat, lon } : !rawHasCoord && geo?.ll ? { lat: Number(geo.ll[0]), lon: Number(geo.ll[1]) } : {}),
    source
  };
}

/** 请求单个数据源；失败返回 null，不抛出（让调用方继续试下一个） */
async function trySource(source) {
  try {
    const response = await fetch(source.url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json', 'user-agent': 'CoreFlow-Firewall-NodeDetect/1.0' }
    });
    if (!response.ok) return null;
    const data = await response.json();
    return normalizeDetection(source.parse(data), source.id);
  } catch (err) {
    log.warn(`节点自动获取数据源 ${source.id} 不可用：${err.message}`);
    return null;
  }
}

/**
 * 探测本机出口 IP 与归属地
 *
 * @param {string} [source] 数据源 id：`auto`（默认，依次回退全部）或 IP_SOURCE_IDS 里的单一源。
 *                          旧面板值 sohu / ipapi / baidu 会映射到等效的现役源。
 * @returns {Promise<object>} `{ ip, country, region, city, lat?, lon?, source }`
 * @throws {Error} 指定源不可用或所有数据源都失败时抛错，前端据此提示「请手动填写 / 换源」
 */
async function detectPublicNode(source) {
  const requested = String(source || 'auto').toLowerCase();
  const mapped = LEGACY_SOURCE_MAP[requested] || requested;

  if (mapped !== 'auto') {
    const one = SOURCES.find(item => item.id === mapped);
    if (!one) throw new Error(`未知的定位数据源：${requested}`);
    const result = await trySource(one);
    if (result) return result;
    throw new Error(`自动获取失败：数据源 ${requested} 暂不可用，请切换数据源或手动填写`);
  }

  const failures = [];
  for (const item of SOURCES) {
    const result = await trySource(item);
    if (result) return result;
    failures.push(item.id);
  }
  throw new Error(`自动获取失败，请手动填写（数据源不可用：${failures.join('、')}）`);
}

export { detectPublicNode, normalizeDetection, IP_SOURCE_IDS, COUNTRY_ZH, REGION_ZH, IP_API_FIELDS };

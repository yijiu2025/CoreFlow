/**
 * 防火墙监控页面域声明（page: firewall）+ 「版式契约」
 *
 * 与 oauth21 的 `views/login.ts` 同一机制：`defineThemePage({ page })` 一次声明，
 * 即把本页注册进页面域（`<ThemeView>` 的 `page` 依赖）。
 *
 * 本页是只读监控：版式只需把容器算好的汇总与封禁名单画出来，没有任何动作闭环。
 *
 * @author yijiu2025
 * @since 2026-11-15
 */
import type { Ref } from 'vue';
import { defineThemePage } from 'skinsuite/vue';

/** 一条生效中的封禁（字段来自防火墙运行期，形状不固定，按只读展示处理） */
export type FirewallBlock = Record<string, unknown>;

/** 排行条目：地域 / 路径 / IP 三种 TOP 列表共用形状，缺省字段按列表类型取用 */
export interface FirewallRankRow {
  region?: string;
  path?: string;
  apiName?: string | null;
  ip?: string;
  count: number;
}

/**
 * 汇总读数，形状对齐 `telemetry/store.js` 的 `buildSummary()`。
 * 后端异常时容器兜成空对象，版式直接读即可（可选字段缺了就是 0 / 空列表）。
 */
export interface FirewallSummary {
  totalRequests?: number;
  totalBlocked?: number;
  bufferedCount?: number;
  bufferCapacity?: number;
  recordLimit?: number;
  topRegions?: FirewallRankRow[];
  topPaths?: FirewallRankRow[];
  topIps?: FirewallRankRow[];
}

/** 防火墙页版式上下文（版式只读它） */
export interface FirewallViewContext {
  /** 汇总读数与大屏观察性排行（容器兜过空，版式直接读字段即可） */
  summary: Ref<FirewallSummary>;
  /** 生效中的封禁（首页只取前 8 条做紧凑列表） */
  blocks: Ref<FirewallBlock[]>;
  /** 封禁条数（汇总里的「生效封禁」用） */
  total: Ref<number>;
  /** 人机挑战链路统计（issued / verified / failed / successRate） */
  challenge: Ref<Record<string, unknown>>;
  loading: Ref<boolean>;
  /** 加载失败文案（空串 = 正常） */
  errorMessage: Ref<string>;
  /** 当前渲染设备：`'mobile'` 走卡片，其余走表格 */
  device: Ref<string>;
  /** 数值格式化（大数字加千分位，非数字显示破折号） */
  num: (value: unknown) => string;
  /** 拦截率：已拦截 / 总请求，百分数字符串（如 '12.3'） */
  blockRate: () => string;
  /** 挑战通过率：verified / (verified+failed)，带 % 的字符串；无提交答案为 '—' */
  challengeRate: () => string;
  /** 重新取数 */
  load: () => Promise<void>;
  /** 跳转到安全策略的黑名单区（封禁表的"查看全部"入口） */
  goBlacklist: () => void;
}

/** 页面域声明（`<ThemeView page="firewall">` 依赖它） */
defineThemePage({ page: 'firewall' });

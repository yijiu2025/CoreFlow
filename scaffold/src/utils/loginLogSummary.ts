/**
 * 会话事件 → 一句人话
 *
 * `session_logs.event` 是英文事件码，`details` 是写入方塞进去的 JSON。运维要回答的
 * 是「这次登录/退出/续期到底发生了什么」，不是读 `SESSION_REFRESH`。
 *
 * 🔴 **只翻译 details 里真实存在的字段，缺的就说缺**。实测库里的形态（96 条）：
 *
 * ```
 * LOGIN            {rememberMe, deviceId, deviceType}
 * KICK             {reason, count}          ← 41 条，最多的一类
 * SESSION_REFRESH  {oldSessionId, newSessionId, rotatedRefreshToken, reason}
 * ```
 *
 * 其中 `KICK` 最容易误判：它每次登录后都会紧跟着出现一条，看着像"有人被踢"，其实
 * 是「单设备单登录」把上一次的旧会话顶掉 —— 新登录踢旧的，属正常行为。所以这里
 * 必须按 `reason` 分开说，不能统一写"会话被踢出"。
 *
 * 未收录的事件码走通用兜底：把 details 的标量字段拼成 `键=值`，仍然比一行事件码
 * 有用，且后端新增事件时不会变成空白。
 *
 * @author yijiu2025
 * @since 2026-11-12
 */

/** 摘要输入（列表行与详情弹窗共用） */
export interface LoginSummaryInput {
  event: string;
  details?: Record<string, unknown> | null;
}

/** KICK 的原因 → 中文说明 */
const KICK_REASONS: Record<string, string> = {
  single_device_login: '同应用同设备类型的新登录，把上一次的旧会话顶下线（单设备单登录）',
  kick_by_device_id: '管理员按设备远程下线',
  user_kicked: '管理员主动下线该会话',
  kick_all: '该用户全部会话被清空（改密 / 注销 / 管理员操作）'
};

/** 登录来源 → 中文名（details.client：web = 网页端，model-service = 本地模型服务，model-admin = 模型服务后台） */
const LOGIN_CLIENTS: Record<string, string> = {
  web: '网页端',
  'model-service': '本地模型服务',
  'model-admin': '模型服务后台'
};

/**
 * 登录来源的展示文案
 *
 * 旧记录没有 `details.client` 字段（该字段上线前写入的日志）按网页端处理 ——
 * 与后端筛选 `client=web` 的口径一致，避免列表里凭空出现「未知来源」。
 *
 * @param details 事件载荷
 * @returns 中文文案
 */
export function loginClientText(details: Record<string, unknown> | null | undefined): string {
  const value = str(details || {}, 'client');
  return LOGIN_CLIENTS[value] || LOGIN_CLIENTS.web;
}

/**
 * 本机模型服务设备码（details.deviceCode，RS-xxxx）
 *
 * @param details 事件载荷
 * @returns 设备码；不是模型服务登录或旧记录时为空串
 */
export function loginDeviceCode(details: Record<string, unknown> | null | undefined): string {
  const value = str(details || {}, 'deviceCode');
  return value ? value : '';
}

/**
 * 网页端设备标识（details.deviceId，WEB-xxxx）
 *
 * @param details 事件载荷
 * @returns 设备标识；旧记录缺失时为空串
 */
export function loginWebDeviceId(details: Record<string, unknown> | null | undefined): string {
  const value = str(details || {}, 'deviceId');
  return value ? value : '';
}

/** 设备类型 → 中文名 */
const DEVICE_TYPES: Record<string, string> = {
  browser: '浏览器',
  mobile: '手机',
  tablet: '平板',
  mini: '小程序',
  standard: '标准端',
  desktop: '桌面端'
};

/**
 * 事件中文名
 *
 * @param event 事件码
 * @returns 中文名（未收录时原样返回，不编造）
 */
export function loginEventLabel(event: string): string {
  const map: Record<string, string> = {
    LOGIN: '登录',
    LOGIN_SUCCESS: '登录成功',
    LOGIN_FAILED: '登录失败',
    LOGOUT: '退出登录',
    KICK: '会话下线',
    SESSION_REFRESH: '会话续期',
    FORBIDDEN: '访问被拒'
  };
  return map[event] || event;
}

/**
 * 取 details 里的字符串值
 *
 * @param source 载荷
 * @param key 键名
 * @returns 字符串（缺失或非标量时为空串）
 */
function str(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return '';
  return String(value);
}

/**
 * 一句话说明这次事件意味着什么
 *
 * @param row 含事件码与 details 的行
 * @returns 说明文案（永不返回空串）
 */
/**
 * UA 的短标签（`Chrome 157 · Windows 10`）
 *
 * 完整 UA 有 120+ 字符，在详情里占两行还看不出重点。这里只取"内核 + 系统"，
 * 全文仍保留在 `title` 与复制按钮里 —— 需要原文时随时可取。
 *
 * @param ua User-Agent 原文
 * @returns 短标签；解析不出时返回原文前 40 字
 */
export function shortUserAgent(ua: string): string {
  const raw = String(ua || '').trim();
  if (!raw) return '';
  const browser =
    /Edg\/(\d+)/.exec(raw)?.[1]
      ? `Edge ${/Edg\/(\d+)/.exec(raw)?.[1]}`
      : /Firefox\/(\d+)/.exec(raw)?.[1]
        ? `Firefox ${/Firefox\/(\d+)/.exec(raw)?.[1]}`
        : /Chrome\/(\d+)/.exec(raw)?.[1]
          ? `Chrome ${/Chrome\/(\d+)/.exec(raw)?.[1]}`
          : /Version\/(\d+)[\d.]* Safari/.exec(raw)?.[1]
            ? `Safari ${/Version\/(\d+)/.exec(raw)?.[1]}`
            : '';
  const os = /Windows NT 10/.test(raw)
    ? 'Windows 10/11'
    : /Windows NT 6\.[13]/.test(raw)
      ? 'Windows 7/8'
      : /Mac OS X/.test(raw)
        ? 'macOS'
        : /Android/.test(raw)
          ? 'Android'
          : /iPhone|iPad/.test(raw)
            ? 'iOS'
            : /Linux/.test(raw)
              ? 'Linux'
              : '';
  const label = [browser, os].filter(Boolean).join(' · ');
  return label || raw.slice(0, 40);
}

export function describeLoginEvent(row: LoginSummaryInput): string {
  const details = row.details || {};
  const reason = str(details, 'reason');
  const event = row.event;

  if (event === 'LOGIN' || event === 'LOGIN_SUCCESS') {
    /*
     * 一句话只回答"发生了什么"：登录成功 + 会话已建立 + 客户端是什么。
     * `deviceId` 是排查用的长串，放进载荷里即可 —— 塞进摘要会把句子读成日志。
     * 措辞用陈述句（"已勾选"而非"勾选了"），这是运维文档的口径，不是聊天。
     */
    const bits = ['登录成功，已创建新会话'];
    // 来源先于客户端类型：先回答「从哪来」（网页端 / 本地模型服务），再说设备种类
    bits.push(`来源：${loginClientText(details)}`);
    const device = str(details, 'deviceType');
    if (device) bits.push(`客户端：${DEVICE_TYPES[device] || device}`);
    if (details.rememberMe === true) bits.push('记住登录已勾选');
    return bits.join(' · ');
  }

  if (event === 'LOGIN_FAILED') {
    const map: Record<string, string> = {
      bad_password: '账号或密码错误',
      user_not_found: '账号不存在',
      user_disabled: '账号已被冻结',
      user_locked: '账号因连续失败被临时锁定',
      captcha_invalid: '验证码错误',
      mfa_invalid: '二次验证码错误'
    };
    return `登录失败（${map[reason] || reason || '原因未记录'}）· 来源：${loginClientText(details)}。`;
  }

  if (event === 'LOGOUT') return '主动退出，会话已注销。';

  if (event === 'KICK') {
    /*
     * 谁把这条会话下线的
     *
     * 会话流水的主键是**当事人**（`user_id` = 被踢的账号），操作者另存在
     * `details.operatorName` —— 管理员在用户管理里按设备踢人时这俩不是同一个人。
     * 不写清就只剩「管理员按设备远程下线」这种谁都能套的话，等于没记。
     */
    const operator = typeof details.operatorName === 'string' ? details.operatorName : '';
    const who = operator ? `（操作者：${operator}）` : '';
    const base = `${KICK_REASONS[reason] || `会话被下线（${reason || '原因未记录'}）`}${who}`;
    // 🔴 只有 details 里**真的有 count** 才提数量。缺这个字段时按 0 处理会凭空
    //    说出"当时没有活跃会话"，把一个没记录的事实编成结论。
    const rawCount = details.count;
    const count = Number(rawCount);
    if (rawCount !== undefined && rawCount !== null && Number.isFinite(count)) {
      // count = 0 是真实存在的情况（kick_all 在没有活跃会话时被调用），要明说
      if (count > 0) return `${base}；共下线 ${count} 个会话。`;
      return `${base}；当时没有活跃会话，实际下线 0 个。`;
    }
    return `${base}。`;
  }

  if (event === 'SESSION_REFRESH') {
    const rotated = details.rotatedRefreshToken === true;
    const why = reason === 'cookie_expired_auto_refresh' ? '会话 cookie 到期，前端主动续期' : reason || '原因未记录';
    return `会话静默续期（${why}）${rotated ? '，刷新令牌已轮换' : ''}。`;
  }

  if (event === 'FORBIDDEN') return `访问被拒${reason ? `（${reason}）` : ''}。`;

  // 兜底：把标量字段拼出来，至少让人看到这条记录带了什么
  const pairs = Object.entries(details)
    .filter(([, value]) => value !== null && value !== undefined && typeof value !== 'object')
    .slice(0, 4)
    .map(([key, value]) => `${key}=${String(value)}`);
  if (!pairs.length) return '该事件未附带可解释的字段。';
  return `${event}：${pairs.join('，')}。`;
}

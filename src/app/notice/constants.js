/**
 * 通知中心：渠道与事件清单（唯一来源）
 *
 * 为什么必须是"唯一来源"：同一份清单同时被四处消费 —— 管理页的渠道表单、保存时的
 * 字段白名单、投递时的渠道路由、个人偏好页的开关矩阵。任何一处自己再写一份，
 * 加渠道/改字段时必然漏改，而症状是"配置存进去了但发不出去"或"表单多一个字段
 * 直接 400"，从代码上看不出两边已经分叉。
 *
 * 前端（`scaffold/`）是独立工程，不打包本文件：它通过 `GET /notice/v1/channels`
 * 与 `GET /notice/v1/events` 拿到同一份数据 —— 仍然是单一来源，只是经 HTTP 分发。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */

/**
 * 渠道清单
 *
 * `implemented` 是**能力声明**，不是开关：只有 true 的渠道会真正尝试发送；
 * false 的渠道允许保存配置（接入前先把密钥配好），但投递时一律记 failed +
 * `通道未接入`，绝不做"看起来发了"的假成功。
 *
 * `fields` 同时驱动三处：管理页表单渲染、保存白名单、读取时的类型还原。
 * `secret: true` 的字段加密入库、读取时掩码，永远不回显明文。
 */
const NOTICE_CHANNELS = [
  {
    id: 'email',
    label: '邮件',
    implemented: true,
    description: 'SMTP 直发，支持 HTML 模板；需要 SMTP 凭据与用户邮箱',
    fields: [
      { key: 'host', label: 'SMTP 服务器', type: 'text', required: true, placeholder: 'smtp.example.com' },
      { key: 'port', label: '端口', type: 'number', required: true, placeholder: '465' },
      { key: 'user', label: '发件账号', type: 'text', required: true, placeholder: 'no-reply@example.com' },
      {
        key: 'pass',
        label: 'SMTP 授权码',
        type: 'password',
        secret: true,
        hint: '读取时显示为掩码；保持掩码原样提交表示不修改'
      },
      { key: 'from', label: '发件人显示名', type: 'text', placeholder: '留空则与发件账号一致' },
      { key: 'secure', label: '使用 SSL', type: 'boolean' }
    ]
  },
  {
    /*
     * 站内信：唯一**不需要任何外部配置**的渠道。
     *
     * `fields: []` 是刻意的 —— 渠道凭据页对没有字段的渠道只显示"无需配置"，
     * 而不是一个空白表单。它也是新环境里唯一能立刻跑通的通道（邮件要 SMTP + 邮箱）。
     */
    id: 'inapp',
    label: '站内',
    implemented: true,
    description: '写进后台「消息中心」，不依赖 SMTP / 邮箱等外部条件',
    fields: []
  },
  {
    id: 'wecom',
    label: '企业微信',
    implemented: false,
    description: '群机器人 Webhook，待接入',
    fields: [
      {
        key: 'webhookUrl',
        label: 'Webhook 地址',
        type: 'password',
        secret: true,
        placeholder: 'https://qyapi.weixin.qq.com/...'
      },
      { key: 'mentionAll', label: '@所有人', type: 'boolean' }
    ]
  },
  {
    id: 'dingtalk',
    label: '钉钉',
    implemented: false,
    description: '群机器人 Webhook（支持加签），待接入',
    fields: [
      {
        key: 'webhookUrl',
        label: 'Webhook 地址',
        type: 'password',
        secret: true,
        placeholder: 'https://oapi.dingtalk.com/...'
      },
      { key: 'secret', label: '加签密钥', type: 'password', secret: true },
      { key: 'mentionAll', label: '@所有人', type: 'boolean' }
    ]
  },
  {
    /*
     * 飞书群机器人：平台级不再存一份全局 webhook —— 每个用户在「通知偏好 → 个人渠道绑定」
     * 里填自己的机器人地址，投递时按收件人取绑定。未绑定就明确失败（不能假成功）。
     */
    id: 'feishu',
    label: '飞书',
    implemented: true,
    personalBinding: true,
    description: '个人飞书群机器人；需在通知偏好里绑定自己的地址',
    fields: [
      {
        key: 'webhookUrl',
        label: 'Webhook 地址',
        type: 'password',
        secret: true,
        placeholder: 'https://open.feishu.cn/...'
      },
      { key: 'mentionAll', label: '@所有人', type: 'boolean' }
    ]
  },
  {
    /*
     * 通用 Webhook：已接入。只允许公网 http(s)，私网/回环/链路本地默认拒绝
     * （NOTICE_WEBHOOK_ALLOW_PRIVATE=1 可在本地联调时放开，见 services/webhook.service.js）。
     * token 既是 Bearer 凭据也是 HMAC-SHA256 签名密钥，不写进 JSON body。
     */
    id: 'webhook',
    label: 'Webhook',
    implemented: true,
    personalBinding: true,
    description: '通用 HTTP 回调：POST JSON，支持 Bearer 令牌与 HMAC-SHA256 签名',
    fields: [
      { key: 'url', label: '回调地址', type: 'text', required: true, placeholder: 'https://example.com/hooks/notice' },
      { key: 'token', label: '鉴权令牌', type: 'password', secret: true },
      { key: 'mentionAll', label: '附带 @所有人 标记', type: 'boolean' }
    ]
  },
  {
    id: 'sms',
    label: '短信',
    implemented: false,
    description: '短信服务商模板短信，待接入',
    fields: [
      {
        key: 'provider',
        label: '服务商',
        type: 'select',
        options: [
          { label: '阿里云', value: 'aliyun' },
          { label: '腾讯云', value: 'tencent' }
        ]
      },
      { key: 'accessKeyId', label: 'AccessKeyId', type: 'text' },
      { key: 'accessKeySecret', label: 'AccessKeySecret', type: 'password', secret: true },
      { key: 'signName', label: '短信签名', type: 'text' },
      { key: 'templateCode', label: '模板编码', type: 'text' }
    ]
  }
];

/**
 * 事件清单
 *
 * `defaultChannels` 是"用户没设置、全局也没订阅"时的兜底：只在默认渠道上开启。
 * 全关是一个合法选择（用户就是要静音），所以不能用"空即全开"的写法。
 *
 * 🔴 `trigger` 是**事件由谁发起**，决定它出不出现在管理页的「发送」下拉里：
 *   · auto   —— 业务代码里自动调用（注册成功、登录失败告警等），管理员不该手选补发；
 *   · manual —— 只有管理员在通知中心手动下发（管理员公告、系统告警）。
 * 只给 manual 事件开发送入口，是因为 auto 事件由业务触发、模板编码约定把它们绑在一起；
 * 手动发送若混进去，编码就变成"到底按约定匹配还是按人选"的二义性。
 * 模板的 `code` 约定只服务于 auto 事件，手动发送一律由人指定模板，不看编码。
 */
const NOTICE_EVENTS = [
  {
    code: 'user.created',
    label: '用户创建',
    description: '注册欢迎邮件，由注册流程自动触发',
    trigger: 'auto',
    category: '用户个人类',
    // 必达：账号开通是用户必须知道的事，不受个人偏好与免打扰时段约束
    tier: 'critical',
    // 必达事件：系统统一发送、个人无权在偏好里开关或改渠道；
    // 渠道不再锁死邮件——管理员可在事件路由表放开任意已接入渠道，无路由时用默认渠道兜底
    defaultChannels: ['email', 'inapp'],
    userConfigurable: false,
    personalChannelsAllowed: false,
    variables: [
      { key: 'username', label: '用户名', description: '新注册用户的用户名', example: '张三' },
      { key: 'email', label: '邮箱', description: '新注册用户的邮箱地址', example: 'zhangsan@example.com' },
      { key: 'createdAt', label: '创建时间', description: '账号创建时间', example: '2026-11-23 10:00:00' }
    ]
  },
  {
    /*
     * 与 user.created 刻意分开：注册系统本身时还没有具体 app，欢迎邮件只能说"欢迎注册"；
     * 用户随后授权某个具体 app 时，才发"欢迎使用 {{app}}"那封。两件事性质不同、
     * 变量口径不同（后者必须有 app/appId），所以不能用同一模板凑合（2026-11-25）。
     */
    code: 'user.app_authorized',
    label: '用户授权应用',
    description: '用户授权具体应用时触发，发送该应用的欢迎邮件',
    trigger: 'auto',
    category: '用户个人类',
    // 授权确认邮件属于账号必知信息，用户不可改；渠道由管理员在路由表决定
    tier: 'critical',
    defaultChannels: ['email', 'inapp'],
    userConfigurable: false,
    personalChannelsAllowed: false,
    variables: [
      { key: 'username', label: '用户名', description: '完成授权的用户名', example: '张三' },
      { key: 'app', label: '应用名称', description: '被授权应用的展示名', example: '管理后台' },
      { key: 'appId', label: '应用 ID', description: '被授权应用的 client_id', example: 'admin' },
      { key: 'email', label: '邮箱', description: '用户的邮箱地址', example: 'zhangsan@example.com' }
    ]
  },
  {
    code: 'user.deactivated',
    label: '账号停用/注销',
    /*
     * 🔴 触发点是「提交账号级注销申请」那一刻，不是「执行注销之后」。
     *    执行注销会把 username 改成「已注销用户#id」、email/phone/avatar 清空，
     *    之后这个账号已经没有收件地址，邮件根本投不出去。
     *    见 `app/user/services/deactivation.service.js` 的 `applyDeactivation`。
     */
    description: '提交账号注销申请后通知本人留档（执行注销时邮箱已清空，无法再送达）',
    trigger: 'auto',
    category: '用户个人类',
    tier: 'critical',
    defaultChannels: ['email', 'inapp'],
    userConfigurable: false,
    personalChannelsAllowed: false,
    variables: [
      { key: 'username', label: '用户名', description: '被停用账号的用户名', example: '张三' },
      { key: 'reason', label: '停用原因', description: '账号被停用或注销的原因', example: '用户主动注销' }
    ]
  },
  {
    code: 'security.login_failed',
    label: '登录失败告警',
    description: '连续登录失败时通知账号本人，便于发现盗号尝试',
    trigger: 'auto',
    category: '用户个人类',
    tier: 'critical',
    defaultChannels: ['email', 'inapp'],
    userConfigurable: false,
    personalChannelsAllowed: false,
    variables: [
      { key: 'username', label: '用户名', description: '登录失败的账号用户名', example: '张三' },
      { key: 'ip', label: 'IP 地址', description: '发起失败登录的客户端 IP', example: '203.0.113.7' },
      { key: 'time', label: '失败时间', description: '登录失败发生的时间', example: '2026-11-23 10:00:00' }
    ]
  },
  {
    code: 'system.alert',
    label: '系统告警',
    description: '服务异常、容量告警等运维通知',
    trigger: 'manual',
    category: '系统类',
    // 强制弹窗：管理员手动触发并勾选时全屏弹出，必达
    tier: 'popup',
    defaultChannels: ['inapp'],
    // 手动事件允许用户用自己的渠道绑定替换默认投递渠道
    userConfigurable: true,
    personalChannelsAllowed: true,
    variables: []
  },
  {
    code: 'admin.announcement',
    label: '管理员公告',
    description: '管理员手动下发的通知，可设为全屏提醒',
    trigger: 'manual',
    category: '管理员公告',
    tier: 'popup',
    defaultChannels: ['inapp'],
    userConfigurable: true,
    personalChannelsAllowed: true,
    variables: []
  },
  {
    /*
     * 应用包签名密钥的生命周期事件（见 `docs/standards/app-import-key-lifecycle.md`）。
     *
     * 🔴 收件人是**全部超管**，不是触发人自己 —— 所以归「系统类」而不是「用户个人类」：
     *    `userConfigurable: false` + `personalChannelsAllowed: false` 保证任何人
     *    不能在个人偏好里把它关掉或改渠道（密钥是平台级信任根，漏看一次就可能
     *    在不知情的情况下继续用旧密钥收包）。
     *
     * 🔴 `trigger: 'auto'`：由 `app-key.service.js` 的 `notifySuperAdmins()` 发出。
     *    它同时走邮件直发 + 本事件总线两条路，本种子只负责让通知中心认得出这个码
     *    （能配站内信、能在事件路由表里配渠道）。删掉种子不会让邮件消失，但会让
     *    路由表那一路失效。
     */
    code: 'app_import.key.generated',
    label: '应用签名密钥生成',
    description: '超级管理员生成（或轮换）应用包签名密钥时通知全部超管',
    trigger: 'auto',
    category: '系统类',
    tier: 'critical',
    defaultChannels: ['email', 'inapp'],
    userConfigurable: false,
    personalChannelsAllowed: false,
    variables: [
      { key: 'action', label: '动作', description: '本次变更的中文动作名', example: '生成签名密钥' },
      {
        key: 'keyId',
        label: '密钥标识',
        description: '新密钥的 keyId（公钥指纹前 16 位）',
        example: 'a1b2c3d4e5f60718'
      },
      {
        key: 'fingerprint',
        label: '公钥指纹',
        description: '公钥的 SHA256 指纹，便于与本地私钥核对',
        example: 'SHA256:abcd efgh ijkl'
      },
      { key: 'operator', label: '操作人', description: '执行本次操作的管理员用户名', example: 'admin' },
      { key: 'reason', label: '变更原因', description: '操作人填写的原因', example: '例行轮换' },
      { key: 'at', label: '时间', description: '操作发生的 ISO 时间', example: '2026-12-06T10:00:00.000Z' }
    ]
  },
  {
    code: 'app_import.key.revoked',
    label: '应用签名密钥撤销',
    description: '超级管理员撤销应用包签名密钥时通知全部超管（用该密钥签名的包立即失效）',
    trigger: 'auto',
    category: '系统类',
    tier: 'critical',
    defaultChannels: ['email', 'inapp'],
    userConfigurable: false,
    personalChannelsAllowed: false,
    variables: [
      { key: 'action', label: '动作', description: '本次变更的中文动作名', example: '撤销签名密钥' },
      { key: 'keyId', label: '密钥标识', description: '被撤销密钥的 keyId', example: 'a1b2c3d4e5f60718' },
      {
        key: 'fingerprint',
        label: '公钥指纹',
        description: '被撤销公钥的 SHA256 指纹',
        example: 'SHA256:abcd efgh ijkl'
      },
      { key: 'operator', label: '操作人', description: '执行撤销的管理员用户名', example: 'admin' },
      { key: 'reason', label: '撤销原因', description: '操作人填写的原因', example: '私钥疑似泄露' },
      { key: 'at', label: '时间', description: '操作发生的 ISO 时间', example: '2026-12-06T10:00:00.000Z' }
    ]
  }
];

/**
 * 送达等级（tier）
 *
 * | tier     | 用户偏好 | 免打扰时段 | 前端形态           |
 * | -------- | -------- | ---------- | ------------------ |
 * | normal   | 可关闭   | 可跳过     | 顶栏角标 + 收件箱  |
 * | critical | 不可关闭 | 不受限     | 顶栏角标 + 收件箱  |
 * | popup    | 不可关闭 | 不受限     | 全屏遮罩必须点确认 |
 *
 * critical/popup 的判据写在投递层 buildDeliveries（绕过偏好与免打扰），
 * 弹窗行为由 force_popup 列驱动（前端 stores/messages.ts）。
 */
const NOTICE_TIERS = {
  normal: '普通提醒',
  critical: '必达',
  popup: '强制弹窗'
};

/** 事件分类（订阅矩阵分组展示用，不参与判定） */
const NOTICE_EVENT_CATEGORIES = ['用户个人类', '系统类', '管理员公告'];

/**
 * 允许「强制弹窗」的事件码白名单
 *
 * 强制弹窗 = 全屏遮罩 + 必须点确认才能继续操作，对用户是高打扰动作 —— 只给
 * 管理员手动下发的通知开，业务事件（登录失败告警这类）一律不许，避免被当成
 * 广告位滥用。send 接口与投递层都校验这份清单（双层，防止调用方绕过）。
 */
const FORCE_POPUP_EVENT_CODES = ['system.alert', 'admin.announcement'];

/**
 * 该事件是否允许强制弹窗
 *
 * 内置白名单保底（历史调用约定），同时允许管理员给自定义事件设 `tier: 'popup'`：
 * 否则新建的事件永远拿不到强弹能力，跟内置 admin.announcement 不对等。
 */
function isForcePopupEvent(code) {
  const key = String(code || '');
  if (FORCE_POPUP_EVENT_CODES.includes(key)) return true;
  return getEvent(key)?.tier === 'popup';
}

/** 渠道 id 列表（投递遍历顺序即此顺序） */
const NOTICE_CHANNEL_IDS = NOTICE_CHANNELS.map(channel => channel.id);

/** 事件 code 列表（校验与遍历用） */
const NOTICE_EVENT_CODES = NOTICE_EVENTS.map(event => event.code);

const CHANNEL_MAP = new Map(NOTICE_CHANNELS.map(channel => [channel.id, channel]));

/*
 * 事件注册表是**可增长**的：内置事件是种子，管理员可以在管理页新增/编辑/删除事件
 * （数据库表 notice_event_defs），运行期由 event-registry.service 从库里读到后注册进来。
 *
 * 之所以仍是一张同步 Map 而不是每次查库：`getEvent()` 被投递层、偏好层、日志映射
 * 在热路径上同步调用，改成异步会把整条链路的签名都改掉。写库成功后即时 register，
 * 进程启动时 ensureEventDefsLoaded() 再全量重建一次，两者保证 Map 与库一致。
 */
const EVENT_MAP = new Map(NOTICE_EVENTS.map(event => [event.code, event]));
/** 由数据库注册进来的 code，重载时可精确清掉，不误伤内置种子 */
const DYNAMIC_EVENT_CODES = new Set();

/**
 * 取渠道定义
 *
 * @param {string} id 渠道 id
 * @returns {object|undefined} 渠道定义（未知渠道为 undefined，调用方据此拒绝）
 */
function getChannel(id) {
  return CHANNEL_MAP.get(String(id || ''));
}

/**
 * 取事件定义
 *
 * @param {string} code 事件 code
 * @returns {object|undefined} 事件定义
 */
function getEvent(code) {
  return EVENT_MAP.get(String(code || ''));
}

/**
 * 注册/覆盖一个事件定义（管理员新建或编辑后即时生效）
 *
 * 同名 code 覆盖内置事件：管理员可以把「用户创建」改成自己公司的措辞、变量清单。
 * 不改 code 是为了不破坏业务代码里写死的触发码与历史消息的分类归属。
 *
 * @param {object} def 事件定义
 * @param {boolean} [def.dynamic=true] 是否来自数据库（重载时会被清掉重建）
 */
function registerEventDefinition(def) {
  if (!def || !def.code) return;
  const code = String(def.code);
  EVENT_MAP.set(code, def);
  if (def.dynamic !== false) DYNAMIC_EVENT_CODES.add(code);
}

/**
 * 注销一个事件定义
 *
 * 若 code 原本是内置事件，回落种子定义：前端"删除"内置事件只表示不再出现在清单里，
 * 但业务代码仍在调用它时，投递层应能按原语义工作，而不是突然报"未知事件"。
 *
 * @param {string} code 事件 code
 */
function unregisterEventDefinition(code) {
  const key = String(code || '');
  DYNAMIC_EVENT_CODES.delete(key);
  const seed = NOTICE_EVENTS.find(event => event.code === key);
  if (seed) EVENT_MAP.set(key, seed);
  else EVENT_MAP.delete(key);
}

/** 清空全部由数据库注册的事件（重载前调用），保留内置种子 */
function clearDynamicEventDefinitions() {
  for (const code of DYNAMIC_EVENT_CODES) {
    const seed = NOTICE_EVENTS.find(event => event.code === code);
    if (seed) EVENT_MAP.set(code, seed);
    else EVENT_MAP.delete(code);
  }
  DYNAMIC_EVENT_CODES.clear();
}

/** 当前生效的全部事件定义（内置 + 数据库覆盖/新增） */
function listAllEvents() {
  return [...EVENT_MAP.values()];
}

/** 当前生效的全部事件分类（供前端筛选下拉，管理员新增分类自动出现） */
function listEventCategories() {
  const categories = new Set(NOTICE_EVENT_CATEGORIES);
  for (const event of EVENT_MAP.values()) {
    if (event.category) categories.add(event.category);
  }
  return [...categories];
}

/**
 * 渠道是否已接入（只有已接入的渠道会真正发送）
 *
 * @param {string} id 渠道 id
 * @returns {boolean}
 */
function isChannelImplemented(id) {
  return getChannel(id)?.implemented === true;
}

/**
 * 渠道是否支持「个人绑定」（用户可在通知偏好里填自己的地址）
 *
 * 清单从常量推导，API 白名单与服务层共用一份：将来新增可绑定渠道时只改这里。
 *
 * @param {string} id 渠道 id
 * @returns {boolean}
 */
function isChannelPersonalBinding(id) {
  return getChannel(id)?.personalBinding === true;
}

/**
 * 事件是否为系统锁定的「统一发送」事件（个人不可修改偏好、不走个人渠道）
 *
 * 缺省按可配置处理：老数据/临时事件对象没写这个字段时不至于把所有事件都锁死。
 *
 * @param {object} event 事件定义
 * @returns {boolean}
 */
function isEventLocked(event) {
  return Boolean(event && event.userConfigurable === false);
}

/**
 * 渠道里标记为 secret 的字段名
 *
 * 读取时按这个清单掩码，写入时按这个清单跳过掩码值并加密。
 * 放在常量里而不是各路由各写一份：漏一个就是明文凭据直接回显给浏览器。
 *
 * @param {string} id 渠道 id
 * @returns {string[]} 字段名数组
 */
function getChannelSecretKeys(id) {
  const channel = getChannel(id);
  if (!channel) return [];
  return channel.fields.filter(field => field.secret).map(field => field.key);
}

/**
 * 全局可用变量表（所有模板 / 所有事件通用）
 *
 * 🔴 这是前端「可用变量」的唯一来源：模板编辑器的变量参考区、发送页的变量说明
 * 都读 `GET /notice/v1/variables`。这里列出的 autoFilled 变量必须与
 * `variable-resolver.service.js` 实际补齐的字段一一对应 —— 新增一个自动补齐字段，
 * 必须同步本表和 resolver，否则前端会展示一个永远为空的变量。
 *
 * autoFilled=true：投递层按收件人 userId 查库补齐，管理员不用手填；
 * 手动发送时显式 payload 仍可覆盖（业务知道的特殊值优先）。
 */
const NOTICE_GLOBAL_VARIABLES = [
  {
    key: 'userId',
    label: '用户 ID',
    description: '收件人的数字主键',
    example: '1024',
    source: 'user',
    autoFilled: true
  },
  {
    key: 'uid',
    label: '用户 UID',
    description: '业务侧用户标识',
    example: 'u_8f3a1b',
    source: 'user',
    autoFilled: true
  },
  {
    key: 'username',
    label: '用户名',
    description: '收件人的用户名（网名）',
    example: '张三',
    source: 'user',
    autoFilled: true
  },
  {
    key: 'email',
    label: '邮箱',
    description: '收件人的邮箱地址',
    example: 'zhangsan@example.com',
    source: 'user',
    autoFilled: true
  },
  {
    key: 'phone',
    label: '手机号',
    description: '收件人绑定的手机号',
    example: '13800138000',
    source: 'user',
    autoFilled: true
  },
  {
    key: 'createdAt',
    label: '注册时间',
    description: '账号创建时间',
    example: '2026-11-23 10:00:00',
    source: 'user',
    autoFilled: true
  },
  {
    key: 'deptId',
    label: '部门 ID',
    description: '收件人所属部门 ID',
    example: '12',
    source: 'user',
    autoFilled: true
  },
  {
    key: 'dept',
    label: '部门名称',
    description: '收件人所属部门名称',
    example: '研发部',
    source: 'user',
    autoFilled: true
  },
  {
    key: 'appId',
    label: '应用 ID',
    description: '收件人注册来源应用 ID（当前统一为 GLOBAL）',
    example: 'GLOBAL',
    source: 'user',
    autoFilled: true
  },
  {
    key: 'app',
    label: '应用名称',
    description: '应用 ID 对应的展示名',
    example: '全局',
    source: 'user',
    autoFilled: true
  }
];

/** 变量来源：前端按此分组展示，避免把「自动补齐」和「要手填的」混在一起 */
const NOTICE_VARIABLE_SOURCES = [
  { id: 'user', label: '用户资料 · 自动补齐' },
  { id: 'event', label: '事件参数 · 发送时填写' }
];

export {
  NOTICE_CHANNELS,
  NOTICE_GLOBAL_VARIABLES,
  NOTICE_VARIABLE_SOURCES,
  NOTICE_EVENTS,
  NOTICE_CHANNEL_IDS,
  NOTICE_EVENT_CODES,
  FORCE_POPUP_EVENT_CODES,
  isForcePopupEvent,
  NOTICE_TIERS,
  NOTICE_EVENT_CATEGORIES,
  getChannel,
  getEvent,
  registerEventDefinition,
  unregisterEventDefinition,
  clearDynamicEventDefinitions,
  listAllEvents,
  listEventCategories,
  isChannelImplemented,
  isChannelPersonalBinding,
  isEventLocked,
  getChannelSecretKeys
};

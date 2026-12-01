/**
 * 站内消息治理 DAO：筛选 / 软删 / 越权 / 强弹延后
 *
 * 真实加载 notice-center.dao.js，只在其依赖的 db/index.getModel 处换成内存模型，
 * 因此所有 WHERE 条件（含 user_id 归属）都是被测代码自己拼出来的，不是测试里手写常量。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { Op } from 'sequelize';
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

/** 内存模型：支持 DAO 用到的 Sequelize 查询形态 */
class FakeModel {
  constructor(name) {
    this.name = name;
    this.rows = [];
    this.nextId = 1;
  }

  make(row) {
    return { ...row, get: () => ({ ...row }) };
  }

  async create(payload) {
    const row = { id: this.nextId++, createdAt: new Date(), updatedAt: new Date(), ...payload };
    this.rows.push(row);
    return this.make(row);
  }

  async findAndCountAll({ where = {}, offset = 0, limit = 100, order = [] } = {}) {
    let list = this.rows.filter(row => match(row, where));
    if (order.some(([, direction]) => direction === 'DESC')) list = [...list].sort((a, b) => b.id - a.id);
    return { rows: list.slice(offset, offset + limit).map(row => this.make(row)), count: list.length };
  }

  async findAll({ where = {}, order = [], limit } = {}) {
    let list = this.rows.filter(row => match(row, where));
    if (order.some(([, direction]) => direction === 'DESC')) list = [...list].sort((a, b) => b.id - a.id);
    if (limit) list = list.slice(0, limit);
    return list.map(row => this.make(row));
  }

  async count({ where = {} } = {}) {
    return this.rows.filter(row => match(row, where)).length;
  }

  async update(fields, { where = {} } = {}) {
    let affected = 0;
    for (const row of this.rows) {
      if (!match(row, where)) continue;
      Object.assign(row, fields);
      affected += 1;
    }
    return [affected];
  }

  async findByPk(id) {
    const row = this.rows.find(item => Number(item.id) === Number(id));
    return row ? this.make(row) : null;
  }

  async findOne({ where = {} } = {}) {
    const row = this.rows.find(item => match(item, where));
    return row ? this.make(row) : null;
  }
}

/** 模拟 Sequelize 的 where 条件 */
function matchValue(value, cond) {
  if (cond === null) return value === null || value === undefined; // 数据库 NULL 在内存行里可能是 undefined
  if (cond === undefined) return true;
  if (typeof cond === 'object' && !Array.isArray(cond) && cond instanceof Date === false) {
    const symbols = Object.getOwnPropertySymbols(cond);
    if (symbols.length > 0) {
      return symbols.every(symbol => {
        const operand = cond[symbol];
        if (symbol === Op.in) return operand.map(String).includes(String(value));
        if (symbol === Op.lte) return value != null && new Date(value) <= new Date(operand);
        if (symbol === Op.gte) return value != null && new Date(value) >= new Date(operand);
        if (symbol === Op.gt) return value != null && new Date(value) > new Date(operand);
        if (symbol === Op.ne) return value !== operand && String(value) !== String(operand);
        if (symbol === Op.or) return operand.some(sub => matchValue(value, sub));
        if (symbol === Op.between) return value >= operand[0] && value <= operand[1];
        if (symbol === Op.like) {
          const pattern = String(operand)
            .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            .replace(/%/g, '.*');
          return new RegExp(`^${pattern}$`).test(String(value ?? ''));
        }
        return true;
      });
    }
  }
  return value === cond;
}

function match(row, where = {}) {
  for (const key of Reflect.ownKeys(where)) {
    const cond = where[key];
    if (typeof key === 'symbol') {
      if (key === Op.or && !cond.some(sub => match(row, sub))) return false;
      if (key === Op.and && !cond.every(sub => match(row, sub))) return false;
      continue;
    }
    if (!matchValue(row[key], cond)) return false;
  }
  return true;
}

const deliveryLogModel = new FakeModel('NoticeDeliveryLog');
const models = {
  NoticeMessage: new FakeModel('NoticeMessage'),
  NoticeSendBatch: new FakeModel('NoticeSendBatch'),
  NoticeDeliveryLog: deliveryLogModel,
  // DAO 用带命名空间的名字取投递日志模型；两者必须指向同一实例
  'notice.NoticeDeliveryLog': deliveryLogModel,
  User: new FakeModel('User'),
  SysDept: new FakeModel('SysDept'),
  UserRole: new FakeModel('UserRole')
};

jest.unstable_mockModule('../../../framework/persistence/db/index.js', () => ({
  getModel: name => models[name],
  sequelize: {},
  Sequelize: {}
}));

const dao = (await import('../../../app/notice/dao/notice-center.dao.js')).default;

const daysAgo = days => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

function seedMessages() {
  models.NoticeMessage.rows = [
    {
      id: 1,
      userId: 1,
      eventCode: 'system.alert',
      title: '维护通知',
      body: '今晚维护',
      readAt: null,
      forcePopup: true,
      popupConfirmedAt: null,
      popupSnoozedUntil: null,
      deletedAt: null,
      images: [],
      conversationId: 'system.alert|batch-9',
      savedAt: null,
      cardActions: [],
      createdAt: daysAgo(1)
    },
    {
      id: 2,
      userId: 2,
      eventCode: 'admin.announcement',
      title: '别人的消息',
      body: 'x',
      readAt: null,
      forcePopup: true,
      popupConfirmedAt: null,
      popupSnoozedUntil: null,
      deletedAt: null,
      images: [],
      createdAt: daysAgo(1)
    },
    {
      id: 3,
      userId: 1,
      eventCode: 'admin.announcement',
      title: '系统升级',
      body: '维护窗口',
      readAt: daysAgo(2),
      forcePopup: false,
      popupConfirmedAt: null,
      popupSnoozedUntil: null,
      deletedAt: daysAgo(1),
      images: [],
      conversationId: 'system.alert|batch-9',
      savedAt: null,
      cardActions: [],
      createdAt: daysAgo(2)
    },
    {
      id: 4,
      userId: 1,
      eventCode: 'user.created',
      title: '欢迎',
      body: 'hi',
      readAt: null,
      forcePopup: false,
      popupConfirmedAt: null,
      popupSnoozedUntil: null,
      deletedAt: null,
      images: [],
      conversationId: 'user.created|direct',
      savedAt: null,
      cardActions: [{ label: '查看详情', url: 'https://example.com/detail' }],
      createdAt: daysAgo(3)
    }
  ];
}

beforeEach(() => {
  seedMessages();
  // 变量补全相关模型：每个用例自己灌行，避免相互污染
  models.User.rows = [];
  models.SysDept.rows = [];
  models.UserRole.rows = [];
});

describe('listMessages：筛选与返回字段', () => {
  it('只看自己的、未软删的消息，并带出分类与 snooze 字段', async () => {
    const { rows, total } = await dao.listMessages(1);
    expect(total).toBe(2);
    expect(rows.map(row => row.id).sort()).toEqual([1, 4]);
    expect(rows.find(row => row.id === 1)).toMatchObject({ category: '系统类', popupSnoozedUntil: null });
  });

  it('category / eventCode / keyword / unreadOnly 组合筛选', async () => {
    const byCategory = await dao.listMessages(1, { category: '系统类', unreadOnly: true });
    expect(byCategory.rows.map(row => row.id)).toEqual([1]);

    const byEvent = await dao.listMessages(1, { eventCode: 'user.created' });
    expect(byEvent.rows.map(row => row.id)).toEqual([4]);

    const byKeyword = await dao.listMessages(1, { keyword: '维护' });
    expect(byKeyword.rows.map(row => row.id)).toEqual([1]);

    const none = await dao.listMessages(1, { keyword: '不存在' });
    expect(none.total).toBe(0);
  });
});

describe('软删与越权', () => {
  it('deleteMessages 只删自己的，已软删的不重复删', async () => {
    expect(await dao.deleteMessages(2, [1])).toBe(0);
    expect(models.NoticeMessage.rows[0].deletedAt).toBeNull();

    expect(await dao.deleteMessages(1, [1, 3])).toBe(1);
    expect(models.NoticeMessage.rows[0].deletedAt).toBeInstanceOf(Date);
    expect((await dao.listMessages(1)).rows.map(row => row.id)).toEqual([4]);
  });

  it('软删后未读数与强弹队列都排除该消息', async () => {
    await dao.deleteMessages(1, [1]);
    expect(await dao.countUnreadMessages(1)).toBe(1);
    expect((await dao.listPopupMessages(1)).map(row => row.id)).toEqual([]);
  });
});

describe('稍后处理与高级筛选', () => {
  it('savedOnly / dateFrom / dateTo 按当前用户筛选', async () => {
    const saved = await dao.listMessages(1, { savedOnly: true });
    expect(saved.total).toBe(0);

    expect(await dao.saveMessages(2, [1])).toBe(0);
    expect(await dao.saveMessages(1, [1])).toBe(1);
    expect((await dao.listMessages(1, { savedOnly: true })).rows.map(row => row.id)).toEqual([1]);

    const from = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    expect((await dao.listMessages(1, { dateFrom: from })).rows.map(row => row.id)).toEqual([1]);

    const to = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    expect((await dao.listMessages(1, { dateTo: to })).rows.map(row => row.id)).toEqual([4]);

    expect(await dao.saveMessages(1, [1], false)).toBe(1);
    expect((await dao.listMessages(1, { savedOnly: true })).total).toBe(0);
  });

  it('listConversations 把同批次消息聚成一个会话，并带出卡片按钮', async () => {
    const { rows, total } = await dao.listConversations(1);
    expect(total).toBe(2);
    const group = rows.find(item => item.conversationId === 'system.alert|batch-9');
    // id=3 已软删，不该混进会话；未读只算 id=1
    expect(group).toMatchObject({ total: 1, unread: 1 });
    expect(group.ids).toEqual([1]);
    expect((await dao.listMessages(1, { conversationId: 'system.alert|batch-9' })).rows.map(row => row.id)).toEqual([
      1
    ]);
    expect(rows.find(item => item.conversationId === 'user.created|direct').eventLabel).toBeTruthy();
    expect((await dao.listMessages(1)).rows.find(row => row.id === 4).cardActions).toEqual([
      { label: '查看详情', url: 'https://example.com/detail' }
    ]);
  });

  it('会话视图支持未读 / 关键词 / 收藏筛选', async () => {
    expect((await dao.listConversations(1, { unreadOnly: true })).rows.map(row => row.conversationId)).toEqual([
      'user.created|direct',
      'system.alert|batch-9'
    ]);
    expect((await dao.listConversations(1, { keyword: '欢迎' })).total).toBe(1);
    await dao.saveMessages(1, [4]);
    expect((await dao.listConversations(1, { savedOnly: true })).total).toBe(1);
  });

  it('会话超过旧的 500 条上限时：total 为真实会话数，且能翻到最早的历史会话', async () => {
    // 构造 600 个各自独立的历史会话（旧实现只取最近 500 条，翻不到更早的 100 个）
    const base = Date.now();
    models.NoticeMessage.rows = Array.from({ length: 600 }, (_, index) => ({
      id: index + 1,
      userId: 1,
      eventCode: 'system.alert',
      title: `会话 ${index + 1}`,
      body: 'x',
      readAt: null,
      deletedAt: null,
      images: [],
      conversationId: `system.alert|batch-${index + 1}`,
      savedAt: null,
      cardActions: [],
      createdAt: new Date(base - (600 - index) * 1000)
    }));

    const first = await dao.listConversations(1, { pageNum: 1, pageSize: 20 });
    expect(first.total).toBe(600);
    expect(first.rows).toHaveLength(20);
    expect(first.rows[0].title).toBe('会话 600'); // 最新在前

    // 翻到最后一页，能取到最早的历史会话（旧实现永远取不到）
    const last = await dao.listConversations(1, { pageNum: 30, pageSize: 20 });
    expect(last.rows).toHaveLength(20);
    const titles = last.rows.map(row => row.title);
    expect(titles).toContain('会话 1');
  });
});

describe('强弹延后', () => {
  it('只能延后自己的、未确认的强弹消息', async () => {
    const until = new Date(Date.now() + 60 * 1000);
    expect(await dao.snoozePopupMessage(2, 1, until)).toBe(0);
    expect(await dao.snoozePopupMessage(1, 4, until)).toBe(0);
    expect(await dao.snoozePopupMessage(1, 1, until)).toBe(1);
  });

  it('listPopupMessages 过滤未到期的 snooze，到期后重新出现', async () => {
    expect((await dao.listPopupMessages(1)).map(row => row.id)).toEqual([1]);

    await dao.snoozePopupMessage(1, 1, new Date(Date.now() + 60 * 1000));
    expect((await dao.listPopupMessages(1)).map(row => row.id)).toEqual([]);

    models.NoticeMessage.rows[0].popupSnoozedUntil = new Date(Date.now() - 1000);
    expect((await dao.listPopupMessages(1)).map(row => row.id)).toEqual([1]);
  });
});

describe('消息有效期：过期消息各入口都拉不到', () => {
  function seedExpiry() {
    models.NoticeMessage.rows = [
      {
        id: 1,
        userId: 1,
        eventCode: 'system.alert',
        title: '未过期',
        body: '',
        readAt: null,
        forcePopup: true,
        popupConfirmedAt: null,
        popupSnoozedUntil: null,
        deletedAt: null,
        expiresAt: new Date(Date.now() + 60 * 1000),
        images: [],
        conversationId: '',
        savedAt: null,
        cardActions: [],
        createdAt: new Date()
      },
      {
        id: 2,
        userId: 1,
        eventCode: 'system.alert',
        title: '已过期',
        body: '',
        readAt: null,
        forcePopup: true,
        popupConfirmedAt: null,
        popupSnoozedUntil: null,
        deletedAt: null,
        expiresAt: new Date(Date.now() - 60 * 1000),
        images: [],
        conversationId: '',
        savedAt: null,
        cardActions: [],
        createdAt: new Date()
      }
    ];
  }

  it('listMessages / countUnreadMessages / listPopupMessages / listConversations 都排除过期消息', async () => {
    seedExpiry();
    expect((await dao.listMessages(1)).rows.map(row => row.id)).toEqual([1]);
    expect(await dao.countUnreadMessages(1)).toBe(1);
    expect((await dao.listPopupMessages(1)).map(row => row.id)).toEqual([1]);
    expect((await dao.listConversations(1)).total).toBe(1);
  });

  it('expiresAt 为 null 的消息永不过期', async () => {
    models.NoticeMessage.rows = [
      {
        id: 3,
        userId: 1,
        eventCode: 'system.alert',
        title: '永久',
        body: '',
        readAt: null,
        forcePopup: false,
        popupConfirmedAt: null,
        popupSnoozedUntil: null,
        deletedAt: null,
        expiresAt: null,
        images: [],
        conversationId: '',
        savedAt: null,
        cardActions: [],
        createdAt: new Date()
      }
    ];
    expect((await dao.listMessages(1)).rows.map(row => row.id)).toEqual([3]);
  });

  it('pageDeliveryLogs 按 source 精确筛选，不传则全部', async () => {
    models.NoticeDeliveryLog.rows = [
      { id: 1, eventCode: 'user.created', channel: 'email', source: 'auto', status: 'sent', createdAt: new Date() },
      {
        id: 2,
        eventCode: 'admin.announcement',
        channel: 'email',
        source: 'manual',
        status: 'sent',
        createdAt: new Date()
      },
      { id: 3, eventCode: 'system.alert', channel: 'inapp', source: 'module', status: 'sent', createdAt: new Date() }
    ];
    const auto = await dao.pageDeliveryLogs({ source: 'auto', pageSize: 20 });
    expect(auto.rows.map(row => row.id)).toEqual([1]);
    expect(auto.total).toBe(1);
    expect((await dao.pageDeliveryLogs({ pageSize: 20 })).total).toBe(3);
  });

  it('pageDeliveryLogs 按批次下钻，且时间窗（Op.gte/Op.lte 是 Symbol）不会被静默丢弃', async () => {
    models.NoticeDeliveryLog.rows = [
      {
        id: 1,
        batchId: 10,
        eventCode: 'user.created',
        channel: 'email',
        source: 'auto',
        status: 'sent',
        createdAt: daysAgo(1)
      },
      {
        id: 2,
        batchId: 11,
        eventCode: 'user.created',
        channel: 'email',
        source: 'auto',
        status: 'sent',
        createdAt: daysAgo(1)
      },
      {
        id: 3,
        batchId: 10,
        eventCode: 'user.created',
        channel: 'email',
        source: 'auto',
        status: 'sent',
        createdAt: daysAgo(30)
      }
    ];

    // 只按批次：命中同一批次的两条（含 30 天前的那条）
    const byBatch = await dao.pageDeliveryLogs({ batchId: 10, pageSize: 20 });
    expect(byBatch.rows.map(row => row.id)).toEqual([3, 1]);
    expect(byBatch.total).toBe(2);

    // 批次 + 近 7 天：只留 id=1，证明日期条件真的进了 where
    const from = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const scoped = await dao.pageDeliveryLogs({ batchId: 10, dateFrom: from, pageSize: 20 });
    expect(scoped.rows.map(row => row.id)).toEqual([1]);
    expect(scoped.total).toBe(1);

    // 时间窗单独生效（不带批次）
    const recent = await dao.pageDeliveryLogs({ dateFrom: from, pageSize: 20 });
    expect(recent.rows.map(row => row.id)).toEqual([2, 1]);
  });
});

describe('findUserForVariables：多应用 appId 口径', () => {
  function seedUser(userId = 7) {
    models.User.rows = [
      {
        id: userId,
        uid: 'uid-7',
        username: '张三',
        email: 'zhangsan@example.com',
        dept_id: null,
        createdAt: new Date('2026-11-23T10:00:00Z')
      }
    ];
  }

  it('无应用授权：appId 兜底 GLOBAL、appIds 为空', async () => {
    seedUser();
    const plain = await dao.findUserForVariables(7);
    expect(plain.appId).toBe('GLOBAL');
    expect(plain.appIds).toEqual([]);
  });

  it('单应用用户：appId 取该应用 id，appIds 列出单项', async () => {
    seedUser();
    models.UserRole.rows = [{ id: 1, user_id: 7, app_id: 'retroweb' }];
    const plain = await dao.findUserForVariables(7);
    expect(plain.appId).toBe('retroweb');
    expect(plain.appIds).toEqual(['retroweb']);
  });

  it('多应用用户：不武断取第一个角色，appId 兜底 GLOBAL 且 appIds 抛出全量', async () => {
    seedUser();
    // 故意让第一个是 admin：旧实现 findOne 会把 appId 误判成 admin，且依赖行顺序
    models.UserRole.rows = [
      { id: 1, user_id: 7, app_id: 'admin' },
      { id: 2, user_id: 7, app_id: 'retroweb' }
    ];
    const plain = await dao.findUserForVariables(7);
    expect(plain.appId).toBe('GLOBAL');
    expect(plain.appIds).toEqual(['admin', 'retroweb']);
  });

  it('多应用去重、去空后只剩一个有效 app 时按单应用口径', async () => {
    seedUser();
    models.UserRole.rows = [
      { id: 1, user_id: 7, app_id: 'retroweb' },
      { id: 2, user_id: 7, app_id: 'retroweb' },
      { id: 3, user_id: 7, app_id: null },
      { id: 4, user_id: 7, app_id: '   ' }
    ];
    const plain = await dao.findUserForVariables(7);
    expect(plain.appIds).toEqual(['retroweb']);
    expect(plain.appId).toBe('retroweb');
  });

  it('用户不存在返回 null', async () => {
    expect(await dao.findUserForVariables(999)).toBeNull();
  });
});

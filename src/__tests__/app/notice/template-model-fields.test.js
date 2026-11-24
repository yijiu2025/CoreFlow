/**
 * 模板模型字段回归
 *
 * 事故（2026-11-24）：模板解耦时把 `code / name / channel` 一起删掉了，
 * 但 name 是模板内容的一部分。模型没有 name 属性 ⇒ 实例 get({ plain:true })
 * 取不到 name ⇒ writeVersionSnapshot 写 name:undefined ⇒ 版本表非空约束报错，
 * 管理员在编辑台保存模板时看到 `NoticeTemplateVersion.name cannot be null`。
 *
 * 这里用真实 Sequelize.define（不建连接）检查模型属性，能真正拦住字段被误删。
 *
 * @author yijiu2025
 * @since 2026-11-24
 */
import { describe, it, expect } from '@jest/globals';
import { Sequelize, DataTypes } from 'sequelize';
import defineNoticeTemplate from '../../../models/notice/NoticeTemplate.js';
import defineNoticeTemplateVersion from '../../../models/notice/NoticeTemplateVersion.js';

/** 只 define 不连接数据库，纯结构检查 */
function defineModel(factory) {
  const sequelize = new Sequelize({
    dialect: 'mysql',
    database: 'notice_test',
    username: 'test',
    password: 'test',
    logging: false
  });
  return factory(sequelize, DataTypes);
}

describe('通知模板模型的快照必需字段', () => {
  it('NoticeTemplate 必须保留 name，且不该再有 code/channel', () => {
    const Model = defineModel(defineNoticeTemplate);
    expect(Model.rawAttributes).toHaveProperty('name');
    expect(Model.rawAttributes.name.allowNull).toBe(false);
    expect(Model.rawAttributes).not.toHaveProperty('code');
    expect(Model.rawAttributes).not.toHaveProperty('channel');
  });

  it('NoticeTemplateVersion 的 name 同样非空，快照才有落点', () => {
    const Model = defineModel(defineNoticeTemplateVersion);
    expect(Model.rawAttributes).toHaveProperty('name');
    expect(Model.rawAttributes.name.allowNull).toBe(false);
  });

  it('name 字段写入后能从实例读回（get plain 是快照的取值路径）', () => {
    const Model = defineModel(defineNoticeTemplate);
    const instance = Model.build({ name: '欢迎邮件', body: '你好 {{username}}', status: 'draft' });
    expect(instance.get({ plain: true }).name).toBe('欢迎邮件');
  });
});

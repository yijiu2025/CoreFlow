/**
 * 简体中文语言包（基准语言）
 *
 * 语言包按命名空间分块：common 是各页共用的按钮/状态词，其余按域分。
 * en-US 的 key 必须与本文件**逐字对齐**——缺 key 会回退到 zh-CN（fallbackLocale），
 * 所以基准包永远不能缺项。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import ui from './ui.zh';

export default {
  common: {
    confirm: '确认',
    cancel: '取消',
    save: '保存',
    saving: '保存中…',
    saved: '已保存',
    delete: '删除',
    remove: '移除',
    export: '导出',
    import: '导入',
    search: '查询',
    reset: '重置',
    refresh: '刷新',
    loading: '加载中…',
    loadFailed: '加载失败',
    noData: '暂无数据',
    back: '返回',
    close: '关闭',
    create: '新建',
    edit: '编辑',
    view: '查看',
    yes: '是',
    no: '否',
    all: '全部',
    total: '共 {n} 条',
    detail: '详情',
    status: '状态',
    enable: '启用',
    disable: '冻结',
    unknown: '未知',
    success: '操作成功',
    failed: '操作失败'
  },
  shell: {
    title: '管理后台',
    dashboard: '工作台',
    signOut: '退出登录',
    messages: '消息',
    toggleTheme: '切换明暗',
    switchLocale: '切换语言',
    back: '返回'
  },
  error: {
    notFoundTitle: '页面不存在',
    notFoundDesc: '你访问的页面可能已被移除或从未存在。',
    deniedTitle: '无访问权限',
    deniedDesc: '当前账号没有被授予访问该页面的权限。',
    noAccessTitle: '暂不可用',
    unavailableTitle: '服务暂不可用',
    unavailableDesc: '请稍后重试或联系管理员。',
    goDashboard: '返回工作台'
  },
  login: {
    title: '登录',
    subtitle: '请使用统一身份认证登录',
    switchAccount: '切换账号',
    loading: '正在跳转登录…',
    failed: '登录失败，请重试'
  },
  monitor: {
    operLog: '操作日志',
    loginLog: '登录日志',
    firewall: '防火墙',
    dashboard: '监控概览'
  },
  settings: {
    profile: '个人设置',
    appearance: '外观',
    themeColor: '主题色',
    themePackage: '界面风格',
    language: '语言',
    density: '显示密度',
    background: '背景',
    devices: '登录设备',
    followSystem: '跟随系统'
  },
  ...ui
};

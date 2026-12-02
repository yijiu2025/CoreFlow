/**
 * 防火墙应用数据访问门面
 *
 * 2026-11-02 分层收口后，配置持久化、名单变更、节点读写都已下沉
 * `framework/ingress/firewall/config/`。本文件不再持有第二份状态（旧版
 * `dao/dao.js` 自己维护 `securitySettings` 内存对象，会和 framework 的
 * persisted 单例打架），只做**薄转发**：给 app 内 CLI / service 一个稳定入口。
 *
 * 🔴 不要在这里重新实现 deepMerge / 防抖写盘 / 名单同步：
 *   框架层已有唯一实现，重复一份会导致「面板看着保存了、重启又丢」。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import {
  getServerNode,
  updateServerNodeMetadata,
  updatePersistedSettings
} from '../../../framework/ingress/firewall/config/persisted.js';
import { readSecuritySettings } from '../../../framework/ingress/firewall/interface/config-access.js';
import {
  applyListChange,
  MANUAL_LIST_KEYS,
  DYNAMIC_LISTS
} from '../../../framework/ingress/firewall/config/manual-lists.js';

export {
  getServerNode,
  updateServerNodeMetadata,
  readSecuritySettings,
  updatePersistedSettings,
  applyListChange,
  MANUAL_LIST_KEYS,
  DYNAMIC_LISTS
};

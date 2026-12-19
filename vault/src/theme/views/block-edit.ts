/**
 * 积木编辑组件公共上下文（新建页 / 条目编辑页共用）
 *
 * `blocks/<code>/edit.vue` 只依赖这份最小接口：按槽位展示已选 / 已传文件（含自动识别出来的
 * 名称、大小、类型、修改时间），并允许在 `allowCustomRoles` 槽位里先填 role 再选文件。
 * 新建页的 `CreateViewContext` 与条目详情页适配出的对象都满足它，
 * 因此同一块积木的编辑组件可以在两端复用，模板绑定哪些积木就渲染哪些区块。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import type { ComputedRef, Ref } from 'vue';
import type { VaultTemplateMetaField } from '@/api/types';

/** 文件在编辑区里的状态：待上传（暂存）→ 上传中 → 已上传 / 失败 */
export type BlockEditFileStatus = 'ready' | 'uploading' | 'done' | 'error';

/** 编辑区里的一行文件（暂存文件与已落库文件同构，信息均由容器自动识别） */
export interface BlockEditFile {
  /** 行稳定键（新建页为暂存键，详情页为 `role#index` 或临时键） */
  key: string;
  /** 这一行提交时使用的 role（如 `attachment` / 用户自填的「左视图」） */
  role: string;
  name: string;
  sizeText: string;
  typeText: string;
  modifiedText: string;
  status: BlockEditFileStatus;
  /** 0-100 */
  progress: number;
  error: string;
  url?: string;
}

/** 一个文件槽位在当前条目下的运行时视图（静态定义来自模板 fileSlots） */
export interface BlockEditSlot {
  key: string;
  label: string;
  hint: string;
  accept: string;
  multiple: boolean;
  required: boolean;
  /** true = 可自填命名合法的 role（如「左视图」） */
  allowCustomRoles: boolean;
  /** 槽位声明的默认 role */
  defaultRole: string;
  /** 当前 role 输入值（编辑组件先填它，再选文件） */
  role: string;
  /** 该槽位已选 / 已传的文件 */
  files: BlockEditFile[];
}

/** 模板积木分组：按模板 blocks 编排，把该积木负责的槽位与动态字段归在一起 */
export interface BlockGroup {
  /** 积木编码（模板绑定的任意积木） */
  code: string;
  name: string;
  /** 积木短名（列表卡用） */
  short: string;
  /** 一句话说明 */
  desc: string;
  /** 积木图标名 */
  icon: string;
  enabled: boolean;
  order: number;
  /** 该积木负责的槽位（按槽位 block 归属） */
  slots: BlockEditSlot[];
  /** 该积木的动态字段（fieldSchema 派生；无 edit.vue 的积木在块内渲染字段表单） */
  fields: VaultTemplateMetaField[];
  /** 其它积木没认领的槽位（挂在概览组，避免丢数据） */
  unassigned?: boolean;
}

/** 积木编辑组件公共上下文 */
export interface BlockEditContext {
  /** 忙碌态（上传 / 保存中，编辑组件据此禁用选择） */
  busy: Ref<boolean> | ComputedRef<boolean>;
  /** 选完即上传（true，仅用于其它页面）；新建页与条目编辑页选文件先暂存（false，提交/保存时上传） */
  immediate: boolean;
  /** 按积木 code 取它的编辑组件加载器（`blocks/<code>/edit.vue`） */
  loadBlockEditComponent: (code: string) => (() => Promise<unknown>) | null;
  /** 更新槽位的 role 输入值（先填 role，再选文件） */
  setSlotRole: (slotKey: string, role: string) => void;
  /** 校验 role 命名；空串 = 合法，否则返回错误文案 */
  roleError: (role: string) => string;
  /** 把选中的文件交给容器（role 取该槽位当前 role 输入值） */
  pickFiles: (slotKey: string, files: File[]) => Promise<void> | void;
  /** 移除槽位里的某个文件（按行 key） */
  removeFile: (slotKey: string, fileKey: string) => Promise<void> | void;
}

/**
 * 新建页槽位辅助（纯函数）
 *
 * 容器与积木编辑组件共用的两个判定：同 role 是否可多文件、同一份文件判同。
 * 各积木的编辑界面由 `blocks/<code>/edit.vue` 自己负责，不再有通用槽位文案/排版映射。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
/** 同 role 是否允许多个文件（后端已支持同 role 多文件；multiple 由积木 fileSlots 派生） */
export function slotIsMultiple(slot: { editor?: Record<string, unknown>; multiple?: boolean }): boolean {
  return Boolean(slot.editor?.multiple ?? slot.multiple);
}

/** 同一份文件不重复挂到同一个槽位（按 名字+大小+修改时间 判同） */
export function sameFile(a: File, b: File): boolean {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
}

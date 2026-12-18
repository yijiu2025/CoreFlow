/**
 * 文件选择器读取工具
 *
 * 读取首个文件后立即清空 `input.value`，否则重复选择同一文件不会触发
 * `change` 事件（例如删除后重传同一张图）。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */

export function pickFirstFile(event: Event): File | null {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  input.value = '';
  return file;
}

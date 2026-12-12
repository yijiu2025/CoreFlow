/**
 * 模板管理 · 弹窗通用行为（Esc 关闭 + 锁滚动）
 *
 * 从 standard/templates/index.vue 拆出：聚合布尔驱动滚动锁，避免嵌套弹窗重复加锁。
 * [!] 必须监听「是否有任一弹窗打开」的聚合值，而不是监听数组里每个 ref。
 *     直接 watch 数组时，弹窗嵌套（编辑弹窗里点预览 / 编排行里点设置）会让
 *     聚合判断不变却重复 lockScroll() 累加，关闭时只解锁一次 ⇒ scrollLocks 残留
 *     ⇒ body 永远 overflow:hidden，页面再也滚不动。聚合值只在 false↔true 翻转时触发。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, onBeforeUnmount, watch, type Ref } from 'vue';

export interface DialogChromeOptions {
  blockEditorOpen: Ref<boolean>;
  editorOpen: Ref<boolean>;
  blockPreviewOpen: Ref<boolean>;
  tplPreviewOpen: Ref<boolean>;
  blockSettingsOpen: Ref<boolean>;
  closeBlockEditor: () => void;
  closeEditor: () => void;
  closeBlockPreview: () => void;
  closeTemplatePreview: () => void;
  closeBlockSettings: () => void;
}

export function useDialogChrome(opts: DialogChromeOptions): void {
  let scrollLocks = 0;
  let scrollBefore = '';

  function lockScroll(): void {
    if (scrollLocks === 0) {
      scrollBefore = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    scrollLocks += 1;
  }

  function unlockScroll(): void {
    scrollLocks = Math.max(0, scrollLocks - 1);
    if (scrollLocks === 0) document.body.style.overflow = scrollBefore;
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    // 从最里层往外关：设置 → 模板预览 → 积木预览 → 积木编辑 → 模板编辑
    if (opts.blockSettingsOpen.value) opts.closeBlockSettings();
    else if (opts.tplPreviewOpen.value) opts.closeTemplatePreview();
    else if (opts.blockPreviewOpen.value) opts.closeBlockPreview();
    else if (opts.blockEditorOpen.value) opts.closeBlockEditor();
    else if (opts.editorOpen.value) opts.closeEditor();
  }

  const anyDialogOpen = computed(
    () =>
      opts.blockEditorOpen.value ||
      opts.editorOpen.value ||
      opts.blockPreviewOpen.value ||
      opts.tplPreviewOpen.value ||
      opts.blockSettingsOpen.value
  );

  watch(
    anyDialogOpen,
    (open) => {
      if (open) {
        lockScroll();
        document.addEventListener('keydown', onKeydown);
      } else {
        unlockScroll();
        document.removeEventListener('keydown', onKeydown);
      }
    },
    { immediate: true }
  );

  onBeforeUnmount(() => {
    if (scrollLocks > 0) unlockScroll();
    document.removeEventListener('keydown', onKeydown);
  });
}

/** 遮罩点击：必须是函数（v-mask-close 同款约束），不能直接写表达式 */
export function onMaskClick(event: MouseEvent, close: () => void): void {
  if (event.target === event.currentTarget) close();
}

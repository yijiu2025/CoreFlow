/**
 * 条目详情页 · 文件上传与发布操作
 *
 * 从 ItemDetail.vue 拆出：文件上传（所有带 fileSlots 的积木编辑区共用）、封面替换、
 * 发布 / 收回 / 删除条目。这是「条目详情」域的组合式函数（composable），
 * 不属于某个具体积木（file-block 仅展示，动作都经 ctx 注入，不碰 API）。
 * 响应式状态与跨块回调通过 state 对象注入（s.*）。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, ref, watch, type Ref } from 'vue';
import type { VaultFile, VaultItem } from '@/api/types';
import { replaceItemCover, resolveRoleFileSource, touchFileVersion } from '@/utils/cover';
import { normalizeCoverPosition } from '@/utils/cover-editor';
import { deleteItem, deleteItemFile, fetchItem, updateItem, uploadItemFile, publishItem } from '@/api/vault';
import type { Router } from 'vue-router';

export interface ItemFileActionsState {
  item: Ref<VaultItem | null>;
  publicId: Ref<string>;
  uploadError: Ref<string>;
  uploadProgress: Ref<number>;
  uploading: Ref<boolean>;
  replacingCover: Ref<boolean>;
  error: Ref<string>;
  publishing: Ref<boolean>;
  publishError: Ref<string>;
  load: () => Promise<void>;
  router: Router;
}

export function useItemFileActions(s: ItemFileActionsState) {
  /**
   * 传一个文件到指定 role（编辑区按行 role 调用）
   *
   * [!] 同一个 role 可以有多个文件（后端按自增 id 排序），所以这里是**追加**，不是覆盖。
   * [!] 成功后重拉详情并返回服务端落库后的文件视图（含 mime / size / name / updatedAt，
   *    供编辑区自动识别展示）。
   *
   * @param role       目标角色（模板槽位声明的 role 或合法自定义 role 如「左视图」）
   * @param file       浏览器 `File`
   * @param onProgress 进度回调（0-100）
   * @returns 服务端文件视图；失败或忙时返回 null
   */
  async function uploadFileTo(
    role: string,
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<VaultFile | null> {
    if (s.uploading.value) return null;
    s.uploading.value = true;
    s.uploadError.value = '';
    s.uploadProgress.value = 0;
    try {
      const saved = await uploadItemFile(s.publicId.value, role, file, percent => {
        s.uploadProgress.value = percent;
        onProgress?.(percent);
      });
      await s.load();
      return saved;
    } catch (err) {
      s.uploadError.value = err instanceof Error ? err.message : '上传失败';
      return null;
    } finally {
      s.uploading.value = false;
    }
  }

  /**
   * 换新封面 = 只替换 `cover` role（入口卡片封面）
   *
   * 用户之前「在编辑里传了图却看不到封面变化」，根因是上传默认落到 `attachment`
   * 角色，而库页只读 cover。这个动作把「换封面」变成显式按钮，不再靠用户猜 role。
   *
   * [!] 图片、HTML **都只替换 cover**。
   *
   * @param file 新封面文件（真图片二进制 / .url 文本 / .html 文本）
   * @param position 可选：图片型封面的显示位置（`"X% Y%"`；不传保持原位置）
   * @param coverType 可选：显式封面类型（'image'/'url'/'html'；随上传落 `cover_type`）
   * @returns 无
   */
  async function replaceCover(file: File, position?: string, coverType?: string): Promise<void> {
    if (s.replacingCover.value) return;
    s.replacingCover.value = true;
    s.uploadError.value = '';
    s.uploadProgress.value = 0;
    try {
      await replaceItemCover(s.publicId.value, file, position, coverType);
      await s.load();
    } catch (err) {
      s.uploadError.value = err instanceof Error ? err.message : '更换封面失败';
    } finally {
      s.replacingCover.value = false;
    }
  }

  /**
   * 封面当前内容（给编辑弹窗的封面编辑器回填）
   *
   * 从 `item.files` 里按 role 的第 0 张判类型：自包含 HTML 读回源码落 `html`，
   * 图片落 `url`（同源 `fileUrl`，带版本戳）；`position` 取条目列 `coverPosition`
   * （空/非法回落 `"50% 50%"`）。两者都空 = 还没设过。
   */
  const coverSourceState = ref<{ html: string; url: string; position: string }>({
    html: '',
    url: '',
    position: '50% 50%'
  });
  const coverSource = computed(() => coverSourceState.value);

  async function resolveSource(
    role: 'cover',
    target: Ref<{ html: string; url: string; position: string }>
  ): Promise<void> {
    const data = s.item.value;
    const position = normalizeCoverPosition(data?.coverPosition) || '50% 50%';
    const file = (data?.files ?? []).find(row => row.role === role && (row.index ?? 0) === 0);
    if (!file) {
      target.value = { html: '', url: '', position };
      return;
    }
    target.value = { ...(await resolveRoleFileSource(s.publicId.value, role, file)), position };
  }

  watch(
    () => s.item.value,
    () => {
      void resolveSource('cover', coverSourceState);
    },
    { immediate: true }
  );

  /**
   * 清空 cover role 的全部文件（封面「清除」动作）
   *
   * 后端同 role 是追加语义，清空 = 删光该 role 的所有文件并 bump 版本戳。
   */
  async function clearRole(role: 'cover'): Promise<void> {
    const detail = await fetchItem(s.publicId.value);
    const targets = (detail.files ?? []).filter(row => row.role === role);
    for (let i = 0; i < targets.length; i++) {
      await deleteItemFile(s.publicId.value, role, 0);
    }
    // 清除封面时显示位置一并归零（下次新设封面回到默认居中）
    if (role === 'cover' && normalizeCoverPosition(detail.coverPosition)) {
      await updateItem(s.publicId.value, { coverPosition: '' });
    }
    touchFileVersion(s.publicId.value, role);
    await s.load();
  }

  async function clearCover(): Promise<void> {
    if (s.replacingCover.value) return;
    s.replacingCover.value = true;
    s.uploadError.value = '';
    try {
      await clearRole('cover');
    } catch (err) {
      s.uploadError.value = err instanceof Error ? err.message : '清除封面失败';
    } finally {
      s.replacingCover.value = false;
    }
  }

  /** 发布（→ public：只是打开"被发现"的开关，不落副本、不做匿名读） */
  async function doPublish(): Promise<void> {
    s.publishing.value = true;
    s.publishError.value = '';
    try {
      await publishItem(s.publicId.value);
      await s.load();
    } catch (err) {
      s.publishError.value = err instanceof Error ? err.message : '发布失败';
    } finally {
      s.publishing.value = false;
    }
  }

  /**
   * 收回公开：把可见性降到会话允许的最窄档（`public` → `admin_only`）
   *
   * 走 `PATCH /items/:publicId` 的 `visibility`，不另开端点。
   */
  async function doUnpublish(): Promise<void> {
    if (s.publishing.value) return;
    s.publishing.value = true;
    s.publishError.value = '';
    try {
      await updateItem(s.publicId.value, { visibility: 'admin_only' });
      await s.load();
    } catch (err) {
      s.publishError.value = err instanceof Error ? err.message : '收回失败';
    } finally {
      s.publishing.value = false;
    }
  }

  /** 删除（二次确认；成功后回库浏览） */
  async function doRemove(): Promise<void> {
    const title = s.item.value?.title || s.publicId.value;
    if (!window.confirm(`确定删除「${title}」？条目下的文件会一并清理，且不可恢复。`)) return;
    try {
      await deleteItem(s.publicId.value);
      void s.router.push({ name: 'library' });
    } catch (err) {
      s.error.value = err instanceof Error ? err.message : '删除失败';
    }
  }

  return {
    uploadFileTo,
    replaceCover,
    coverSource,
    clearCover,
    doPublish,
    doUnpublish,
    doRemove
  };
}

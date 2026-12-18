/**
 * 条目详情页 · 上传与发布操作
 *
 * 从 ItemDetail.vue 拆出：上传角色候选、文件上传/封面替换、发布/删除。
 * 响应式状态与跨块回调通过 state 对象注入（s.*），保持与拆分前逐字一致的行为。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, type Ref } from 'vue';
import type { ItemRoleOption, ItemFileGroup, ItemGalleryImage } from '@/theme/views/item';
import type { VaultItem, VaultTemplate } from '@/api/types';
import { ROLE_GROUPS, ROLES, ROLE_META, PREVIEW_ROLES, roleLabel } from '@/constants/vault';
import { formatBytes } from '@/utils/format';
import { getFileVersion } from '@/utils/cover';
import { fileUrl } from '@/api/vault';
import { updateItem, uploadItemFile, deleteItem, publishItem } from '@/api/vault';
import { replaceItemCover, replaceItemRoleFiles } from '@/utils/cover';
import { copyText } from '@/utils/format';
import type { Router } from 'vue-router';

export interface ItemFileActionsState {
  item: Ref<VaultItem | null>;
  /** 条目绑定的模板（模板即类别）：必填 role 从 slots 推导，取代旧 taxonomy.kinds */
  itemTemplate: Ref<VaultTemplate | null>;
  publicId: Ref<string>;
  uploadRole: Ref<string>;
  uploadError: Ref<string>;
  uploadProgress: Ref<number>;
  uploading: Ref<boolean>;
  attachOpen: Ref<boolean>;
  replacingCover: Ref<boolean>;
  replacingDisplay: Ref<boolean>;
  error: Ref<string>;
  publishing: Ref<boolean>;
  publishError: Ref<string>;
  startEdit: () => void;
  load: () => Promise<void>;
  router: Router;
  galleryCurrent: Ref<ItemGalleryImage | null>;
  copied: Ref<boolean>;
}

export function useItemFileActions(s: ItemFileActionsState) {
  /**
   * 当前模板声明的必填 role（模板即类别）
   *
   * 旧实现从 `taxonomy.kinds[data.kind].required` 取，但 kind 已删除；必填文件
   * 现在由模板的 `slots[].required` + `role` 声明，与新建页的槽位校验同源。
   */
  const requiredRoles = computed<string[]>(() =>
    (s.itemTemplate.value?.slots ?? []).filter(slot => slot.required && slot.role).map(slot => slot.role)
  );
  const uploadRoles = computed<ItemRoleOption[]>(() => {
    const data = s.item.value;
    const taken = new Set((data?.files ?? []).map(file => file.role));
    const candidates = new Set<string>([
      ...requiredRoles.value,
      ...taken,
      ...PREVIEW_ROLES,
      'attachment'
    ]);
    return ROLE_GROUPS.flatMap(group =>
      ROLES.filter(role => candidates.has(role) && (ROLE_META[role]?.group ?? 'other') === group.id).map(role => ({
        group: group.id,
        groupName: group.name,
        role,
        label: roleLabel(role),
        taken: taken.has(role)
      }))
    );
  });

  /**
   * 打开编辑弹窗并直接展开附件区
   *
   * 默认选中「这个品类必需、但还没传」的第一个 role —— 用户点「上传文件」多半就是来补
   * 这个缺口的，默认值就该落在那儿；都齐了就落 `attachment`（额外资料）。
   *
   * [!] 但**没有封面时优先落 `cover`**：库页卡片只读 cover，落到 attachment 会让人
   *    以为「我传了图却没同步到封面」。显式「更换封面」按钮解决主动换图，这个默认值
   *    解决第一次补图时的困惑 —— 两处口径一致，才不会再出现「编辑和上传不同步」。
   *
   * 不再单独开一个弹窗：`role` 归到哪一档，得先看得见已经有什么文件，两件事拆在
   * 两个弹窗里用户没法比。所以这里只是「开编辑弹窗 + 把附件那一段打开」。
   */
  function openUpload(): void {
    const data = s.item.value;
    if (!data) return;
    s.startEdit();
    const owned = new Set((data.files ?? []).map(file => file.role));
    s.uploadRole.value = !owned.has('cover') ? 'cover' : (requiredRoles.value.find(role => !owned.has(role)) ?? 'attachment');
    s.uploadError.value = '';
    s.uploadProgress.value = 0;
    s.attachOpen.value = true;
  }

  /**
   * 传一个文件到指定 role
   *
   * [!] 同一个 role 可以有多个文件（后端按自增 id 排序），所以这里是**追加**，不是覆盖 ——
   *    前端不另做「已存在就拦下」的判断，界面上只标「已有 N 个」。
   * [!] 成功后**不关**弹窗：文件区就在这块底下，传完立刻能看到那一行多出来；
   *    关掉再让用户重新打开一次只是为了确认，反而多两步。
   *
   * @param role 目标角色（闭集，后端会校验与品类是否匹配）
   * @param file 浏览器 `File`
   * @returns 无（成功后重拉详情，`fileCount` / `totalBytes` 由服务端重算）
   */
  async function uploadFileTo(role: string, file: File): Promise<void> {
    if (s.uploading.value) return;
    s.uploading.value = true;
    s.uploadError.value = '';
    s.uploadProgress.value = 0;
    try {
      await uploadItemFile(s.publicId.value, role, file, percent => {
        s.uploadProgress.value = percent;
      });
      await s.load();
    } catch (err) {
      s.uploadError.value = err instanceof Error ? err.message : '上传失败';
    } finally {
      s.uploading.value = false;
    }
  }

  /**
   * 弹窗里那条上传路径：role 取用户在下拉里选的那个
   *
   * @param file 浏览器 `File`
   * @returns 无
   */
  async function uploadFile(file: File): Promise<void> {
    await uploadFileTo(s.uploadRole.value, file);
  }

  /**
   * 图集里的「＋」：就地追加一张，**不打开弹窗**
   *
   * 用户要的是「在这里上传显示多张图」—— 点加号再弹一个窗、再滚到文件区、再选 role、
   * 再选文件，四步只为加一张图，等于没做。追加而不是替换的口径与文件区一致：
   * 存到当前这张图所在的 role 上（没有图时落到门面 role `preview`），后端按 id 排在末尾。
   *
   * @param file 浏览器 `File`
   * @returns 无
   */
  async function uploadGalleryImage(file: File): Promise<void> {
    const role = s.galleryCurrent.value?.role ?? (PREVIEW_ROLES[0] as string | undefined) ?? 'preview';
    await uploadFileTo(role, file);
  }

  /**
   * 换新封面 = 只替换 `cover` role（入口卡片封面）
   *
   * 用户之前「在编辑里传了图却看不到封面变化」，根因是上传默认落到 `attachment`
   * 角色，而库页只读 cover。这个动作把「换封面」变成显式按钮，不再靠用户猜 role。
   *
   * [!] 图片、HTML **都只替换 cover**，绝不碰 `source`（详情页展示图）。
   *    HTML 封面在库页卡片里用 iframe inline 跑动效，靠 `meta.coverIsHtml` 区分；
   *    `meta.animatedCover` 是展示图语义，换封面时绝不在本函数里改它。
   *    分流与版本戳都收在 `@/utils/cover`，与库页右键共用同一套。
   *
   * @param file 新封面文件（图片 / 自包含 HTML）
   * @returns 无
   */
  async function replaceCover(file: File): Promise<void> {
    if (s.replacingCover.value) return;
    s.replacingCover.value = true;
    s.uploadError.value = '';
    s.uploadProgress.value = 0;
    try {
      await replaceItemCover(s.publicId.value, file);
      await s.load();
    } catch (err) {
      s.uploadError.value = err instanceof Error ? err.message : '更换封面失败';
    } finally {
      s.replacingCover.value = false;
    }
  }

  /**
   * 换展示图 = 只替换 `source` role（详情页 iframe 跑的那份）
   *
   * 「更换封面」只动 `cover`，展示图是另一块，用户要能单独换。两者共用
   * `replaceItemRoleFiles`，但 role 不同、版本戳也按 role 隔离 —— 换展示图
   * 不会让库页卡片封面跟着重载。
   *
   * @param file 新的展示图（自包含 HTML / 图片 / 源码）
   * @returns 无
   */
  async function replaceDisplay(file: File): Promise<void> {
    if (s.replacingDisplay.value) return;
    s.replacingDisplay.value = true;
    s.uploadError.value = '';
    try {
      await replaceItemRoleFiles(s.publicId.value, 'source', file);
      await s.load();
    } catch (err) {
      s.uploadError.value = err instanceof Error ? err.message : '更换展示图失败';
    } finally {
      s.replacingDisplay.value = false;
    }
  }

  /** 按 role 分组（组序固定，未登记的 role 归「其他」，不让它在详情页消失） */
  const groups = computed<ItemFileGroup[]>(() => {
    const files = s.item.value?.files ?? [];
    return ROLE_GROUPS.map(group => ({
      id: group.id,
      name: group.name,
      files: files
        .filter(file => (ROLE_META[file.role]?.group ?? 'other') === group.id)
        .sort((a, b) => roleLabel(a.role).localeCompare(roleLabel(b.role)) || (a.index ?? 0) - (b.index ?? 0))
        .map(file => {
          const index = file.index ?? 0;
          return {
            key: `${file.role}#${index}`,
            role: file.role,
            label: roleLabel(file.role),
            name: file.name,
            mime: file.mime,
            sizeText: formatBytes(file.size),
            url: fileUrl(s.publicId.value, file.role, index, getFileVersion(s.publicId.value, file.role))
          };
        })
    })).filter(group => group.files.length > 0);
  });

  /**
   * 复制 s.publicId（一键，给 AI 用）
   *
   * @returns 无
   */
  async function doCopyPublicId(): Promise<void> {
    const ok = await copyText(s.publicId.value);
    s.copied.value = ok;
    if (ok) setTimeout(() => (s.copied.value = false), 1800);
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
   * 走 `PATCH /items/:s.publicId` 的 `visibility`，不另开端点 —— 后端 schema 只收
   * `public|vip_only|admin_only` 三档（历史 `private` 早已废弃，PATCH 过去直接 400），
   * 所以「收回」落最窄合法档 `admin_only`（仅管理员可读），不再写已废弃的 `private`。
   *
   * [!] 仍是后端 `canPublishVisibility` 校验：权益上限不是 admin 的会话改它会被拒，
   *    失败（err）时把后端原因原样抛出到 `publishError`，由版式显示。
   * [!] 不碰文件与 `meta`，来回切无损。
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

  /**
   * 集合下拉
   *
   * 直接复用 `s.load()` 里已经取到的 `catalog.collections`（面包屑也要用它），
   * 不再单独发一次请求 —— 详情页为此多一次往返不值得，而且两次请求可能返回不同的树。
   */

  return {
    uploadRoles,
    openUpload,
    uploadFileTo,
    uploadFile,
    uploadGalleryImage,
    replaceCover,
    replaceDisplay,
    groups,
    doCopyPublicId,
    doPublish,
    doUnpublish,
    doRemove
  };
}

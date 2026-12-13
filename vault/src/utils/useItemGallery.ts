/**
 * 条目详情页 · 图集与预览
 *
 * 从 ItemDetail.vue 拆出：图集派生、当前张、灯箱状态与预览说明。
 * 依赖的响应式状态由 options 注入。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, ref, watch, type Ref } from 'vue';
import type { VaultItem } from '@/api/types';
import type { ItemGalleryImage } from '@/theme/views/item';
import { PREVIEW_ROLES, ROLE_GROUPS, ROLE_META, roleLabel } from '@/constants/vault';
import { formatBytes, isImageMime } from '@/utils/format';
import { getFileVersion } from '@/utils/cover';
import { readBlockField } from '@/utils/meta-blocks';
import { fileUrl } from '@/api/vault';

export interface ItemGalleryOptions {
  item: Ref<VaultItem | null>;
  publicId: Ref<string>;
}

export function useItemGallery(opts: ItemGalleryOptions) {
  const { item, publicId } = opts;

  const gallery = computed<ItemGalleryImage[]>(() => {
    const files = item.value?.files ?? [];
    const facade = PREVIEW_ROLES as readonly string[];
    const rank = (role: string): number => {
      const at = facade.indexOf(role);
      if (at >= 0) return at;
      const group = ROLE_META[role]?.group ?? 'other';
      return facade.length + ROLE_GROUPS.findIndex(item => item.id === group);
    };

    return files
      .filter(file => isImageMime(file.mime))
      .slice()
      .sort((a, b) => rank(a.role) - rank(b.role) || (a.index ?? 0) - (b.index ?? 0))
      .map(file => {
        const index = file.index ?? 0;
        return {
          key: `${file.role}#${index}`,
          role: file.role,
          roleLabel: roleLabel(file.role),
          name: file.name,
          url: fileUrl(publicId.value, file.role, index, getFileVersion(publicId.value, file.role)),
          sizeText: formatBytes(file.size),
          dimText: file.width && file.height ? `${file.width} × ${file.height}` : ''
        };
      });
  });

  /** 当前看第几张（0 基） */
  const galleryIndex = ref(0);

  /** 当前这张（图集为空时 null） */
  const galleryCurrent = computed<ItemGalleryImage | null>(() => gallery.value[galleryIndex.value] ?? null);

  /*
   * 图集变短时把游标夹回来：删掉最后一张后 `galleryIndex` 还停在旧位置的话，
   * 页面会突然变成「暂无预览图」，而其实还有别的图。
   */
  watch(gallery, list => {
    if (galleryIndex.value > list.length - 1) galleryIndex.value = Math.max(0, list.length - 1);
  });

  /**
   * 跳到第 N 张（越界按环形取模）
   *
   * 环形而不是夹紧：封面流左右键在最后一张上按「下一张」应该回到第一张，
   * 按到边界就没反应会让人以为坏了。
   *
   * @param index 目标位置（可为负）
   */
  function galleryGo(index: number): void {
    const total = gallery.value.length;
    if (!total) return;
    galleryIndex.value = ((index % total) + total) % total;
  }

  const galleryPrev = (): void => galleryGo(galleryIndex.value - 1);
  const galleryNext = (): void => galleryGo(galleryIndex.value + 1);

  /** 放大看（灯箱） */
  const lightboxOpen = ref(false);

  function openLightbox(): void {
    if (galleryCurrent.value) lightboxOpen.value = true;
  }

  function closeLightbox(): void {
    lightboxOpen.value = false;
  }

  /** 当前这张的地址（无图时 null） */
  const previewUrl = computed(() => galleryCurrent.value?.url ?? null);

  /**
   * 预览图下方那行说明
   *
   * 原来写的是 `${roleLabel(role)} · ${role}` —— 「预览图 · preview」。中文名后面
   * 跟一个英文闭集值，等于把同一个意思说两遍，而且后面那半是接口词汇。用户在这张图
   * 下面想知道的是"这是哪个文件"，所以第二段换成文件名。
   */
  const previewCaption = computed(() => {
    const image = galleryCurrent.value;
    if (!image) return '暂无预览图';
    return `${image.roleLabel} · ${image.name}`;
  });

  /**
   * 动态预览下方的交互提示 —— 内容**全部来自数据库的 `meta.interactions`**
   *
   * [!] 之前这行字是写死在版式里的「动态封面预览 · 点击卡片 / 方向键 / 滚轮 / 拖动滑块」，
   *    等于把「这件东西怎么玩」这种内容塞进框架：换个条目还是同一句话，其他 AI 通过
   *    接口也读不到、改不了。现在框架只负责摆位置，文案取自条目概况积木的
   *    `blocks['layout-overview'].interactions`（老条目回落顶层 meta.interactions），
   *    没有就是空串、整行不渲染。
   */
  const previewHint = computed(() => {
    const raw = readBlockField(item.value?.meta, 'layout-overview', 'interactions');
    if (!Array.isArray(raw)) return '';
    return raw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).join(' / ');
  });

  /**
   * 预览图文件名 —— 只给 `<a download>` 当默认文件名
   *
   * `previewCaption` 前面带了「效果图 · 」这层说明，直接拿它当文件名，用户下载到的
   * 就是「效果图 · preview-d.png」这种带中文前缀的文件。下载要的是原名。
   */
  const previewFileName = computed(() => galleryCurrent.value?.name ?? '');

  return {
    gallery,
    galleryIndex,
    galleryCurrent,
    galleryGo,
    galleryPrev,
    galleryNext,
    lightboxOpen,
    openLightbox,
    closeLightbox,
    previewUrl,
    previewCaption,
    previewHint,
    previewFileName
  };
}

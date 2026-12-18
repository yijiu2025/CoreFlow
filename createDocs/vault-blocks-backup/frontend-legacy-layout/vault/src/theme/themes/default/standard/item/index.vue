<script setup lang="ts">
/**
 * 条目详情 · 版式（桌面端）
 *
 * 版面按「先看效果、再看数字、最后看细节」重排成五段：
 *   ① 封面 —— 身份与效果图**同一张卡**：小标签 / 标题 / 摘要 / 标签 / publicId，
 *              下面直接接通栏预览图。摘要限两行，长文可展开。
 *   ② 规格条 —— 比例 / 断点 / 列行 / 配色四张等宽卡，数值在上、标签在下。
 *   ③ 结构 —— 形状（缩略图 + 比例表）与规则（轨道树 + 断点 + 关系）同卡双栏，
 *              按高度配平；窄屏单列时先形状后规则。
 *   ④ 用法 —— 适用 / 缩放方式 / 技术标签独立成一条横带。
 *   ⑤ 附件 —— 文件与 meta 原文默认折叠，收尾轻，不拖长页面。
 *
 * [!] 两段容易被误改的地方：
 *   · 规格条里的「断点」只给数字；结构卡里的断点讲「哪条轨道在 820px 怎么收」，
 *     两者粒度不同，不是同一个数字说两遍。
 *   · 预览图不按 `canvas.ratio` 定舞台：那是资产画布比例，不等于 preview 文件尺寸。
 *     硬套过一次，一张 4:1 的截图被塞进 2.26:1 的框，上下各一条灰带。
 *
 * [!] 字号只有五级：22 标题 / 17 规格值 / 14 正文 / 12.5 段标题 / 11 元信息。
 * 要强调请用颜色与字重，不新增字号。
 *
 * [!] JSON 高亮不走 `v-html`：meta 是用户数据，拼 HTML 就有 XSS 面。这里用正则
 * 切成扁平 token 列表，交给 Vue 的文本插值自动转义。
 *
 * 所有取值都来自 `ctx`；本文件不判断 role 优先级、不拼接口地址、不读 `meta`、
 * 不做单位换算 —— 轨道树在容器里已摊平成带 `depth` / `rails` 的数组，这里不递归。
 * 预览图加载失败时回落成「图片不可用」而不是破图。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { defineAsyncComponent, ref, watch } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import type { ItemViewContext } from '@/theme/views/item';
import { createLogger } from 'wb-logkit';
import { useCoverFlow } from './useCoverFlow';
import { useSpecView } from './useSpecView';
import ItemEditDialog from './ItemEditDialog.vue';
import { useJsonPanel } from './useJsonPanel';
import { useSummary } from './useSummary';
import { useOverlayKeys } from './useOverlayKeys';

const log = createLogger('vault:theme-themes-default-standard-item-index-vue');

const props = defineProps<{ ctx: ItemViewContext }>();

const {
  item,
  loading,
  error,
  previewUrl,
  previewCaption,
  /* 可运行 HTML 动态封面地址；空串时照常画图片图集 */
  liveHtmlSrc,
  kindName,
  visibilityText,
  visibilityHint,
  visibilityTone,
  collectionCrumbs,
  updatedText,
  filesSummary,
  metaRows,
  metaJson,
  apiPayloadJson,
  apiItemUrl,
  spec,
  groups,
  copied,
  publishing,
  publishError,
  copyPublicId,
  publish,
  unpublish,
  promptText,
  uploadPromptText,
  promptCopied,
  copyPrompt,
  ingestCopied,
  copyIngestGuide,
  removeItem,
  reload,
  back,
  goLibrary,
  goCollections,
  goCollection,
  editing,
  draft,
  saving,
  editError,
  collectionOptions,
  tagOptions,
  startEdit,
  cancelEdit,
  saveEdit,
  removingKey,
  removeFile,
  previewFileName,
  /* 动态预览交互提示：文案来自 meta.interactions，框架只摆位置 */
  previewHint,
  /* 图集：多图封面流 + 放大看。容器按门面 role 优先 + 上传先后排好，这里只画 */
  gallery,
  galleryIndex,
  galleryCurrent,
  galleryGo,
  galleryPrev,
  galleryNext,
  removeGalleryImage,
  lightboxOpen,
  openLightbox,
  closeLightbox,
  /* 权限与预览模式：键的显隐全看这两个，版式不自己判身份 */
  canEdit,
  canDelete,
  previewMode,
  togglePreviewMode,
  stageRatioCss,
  structuredMetaKeys,
  attachOpen,
  openUpload,
  uploadRoles,
  uploadRole,
  uploading,
  uploadProgress,
  uploadError,
  uploadFile,
  uploadGalleryImage,
  replaceCover,
  replacingCover,
  replaceDisplay,
  replacingDisplay,
  mdSlotSections,
  /* 模板积木开关与排序：模板决定内容显示什么、按什么顺序显示 */
  blockOn,
  blockOrder,
  coverFlowStyle,
  extraBlocks,
  extraBlockOrder,
  extraBlockSrc,
  extraBlockErrors,
  loadBlockComponent,
  editSlots,
  editSlotContents,
  patchEditSlotContent,
  uploadEditSlotFile,
  removeEditSlotFile
} = props.ctx;
const {
  specBar,
  usageHasContent,
  hasShapes,
  hasRules,
  hasTree,
  isEdgeBox,
  columnsOf,
  treeRows,
  stageEl,
  stageSize,
  boxPx,
  trackSize,
  pct,
  activeKey,
  isLit,
  activeAssert,
  hoverSync,
  leaveSync
} = useSpecView({ spec, item });

/**
 * 积木 Vue 展示组件缓存：按 code 懒加载一次，后续复用同一个异步组件定义。
 * 只有带 index.vue 的积木（如 file-block）才有组件，其余走 codeHtml iframe。
 */
const blockComponentCache = new Map<string, ReturnType<typeof defineAsyncComponent>>();
function vueBlockComponent(code: string) {
  if (blockComponentCache.has(code)) return blockComponentCache.get(code);
  const loader = loadBlockComponent(code);
  if (!loader) return null;
  const comp = defineAsyncComponent(loader as () => Promise<never>);
  blockComponentCache.set(code, comp);
  return comp;
}

const { flowClass, cfCards, onCoverClick, onCoverKey, onCoverTouchStart, onCoverTouchEnd, onCoverWheel } = useCoverFlow(
  {
    gallery,
    galleryIndex,
    galleryGo,
    galleryNext,
    galleryPrev,
    openLightbox,
    coverFlowStyle,
    editing,
    lightboxOpen
  }
);

/* ── 编辑弹窗 · 标签编辑器 ──────────────────────────────────────────────
 *
 * draft.tags 仍是逗号分隔的原始文本（保存时由容器 parseTags 统一切分/去重/限长）。
 * 这里只把文本 ↔ chips 做双向映射，并把全库标签云 tagOptions 做成可搜索候选。
 */
const brokenKeys = ref(new Set<string>());

function markBroken(key: string): void {
  brokenKeys.value.add(key);
}

// 换图 / 换条目时清空失败标记，让图片有机会重新加载
watch(previewUrl, () => {
  brokenKeys.value.clear();
});

const { summaryOpen, summaryLong, summaryProbe, toggleSummary } = useSummary({ item });

/**
 * 图集里选完一张图
 *
 * [!] 读完 `files` 必须把 `input.value` 清空：不清的话「再选同一张」不会触发
 *    `change`（值没变），表现为加号点了没反应 —— 而删除后重传同一张是很常见的动作。
 */
function onPickImage(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) void uploadGalleryImage(file);
}

useOverlayKeys({ editing, lightboxOpen, cancelEdit, closeLightbox });
const { jsonTokens, jsonCopied, copyMetaJson } = useJsonPanel({ metaJson });
</script>

<template>
  <div class="detail" data-mauth-view="default">
    <div class="detail__bar">
      <!-- 返回是「离开这一页」，要是一个有边界的实体件，而不是一段可以点的灰字：
           纯文字链接在这行里和面包屑长得一样，位置又最靠边，最容易被当成装饰。 -->
      <button class="backbtn" type="button" :title="'返回上一页'" @click="back">
        <span class="backbtn__arrow" aria-hidden="true">←</span>
        <span>返回</span>
      </button>
      <nav class="detail__crumb" aria-label="位置">
        <button class="detail__link" type="button" @click="goLibrary">库浏览</button>
        <span class="detail__sep" aria-hidden="true">›</span>
        <button class="detail__link" type="button" @click="goCollections">集合</button>
        <!-- 集合路径逐级可点：每一级都带着自己的 id，点哪一级就筛到哪一级 -->
        <template v-for="(crumb, index) in collectionCrumbs" :key="crumb.id">
          <span class="detail__sep" aria-hidden="true">›</span>
          <button
            class="detail__link detail__coll"
            :class="{ 'is-current': index === collectionCrumbs.length - 1 }"
            type="button"
            :title="`在库浏览里筛出「${crumb.name}」`"
            @click="goCollection(crumb.id)"
          >
            {{ crumb.name }}
          </button>
        </template>
      </nav>
    </div>

    <!-- 错误分两种画法：条目已经读到了（比如删除失败）就在上面挂一行红字；
         连条目都没读到（404 / 403 / 网络断）就整块占位，并给「重试」与「返回」——
         只留一行红字的话，页面下方是空白，用户不知道该干嘛。 -->
    <p v-if="error && item" class="error-line">{{ error }}</p>
    <p v-if="publishError" class="error-line">{{ publishError }}</p>

    <div v-if="error && !item" class="panel empty detail__fail">
      <strong>{{ error }}</strong>
      <div class="detail__fail-actions">
        <button class="btn btn--sm" type="button" :disabled="loading" @click="reload">重试</button>
        <button class="btn btn--ghost btn--sm" type="button" @click="goLibrary">回库浏览</button>
      </div>
    </div>

    <div v-else-if="loading && !item" class="panel empty">正在读取条目…</div>

    <template v-else-if="item">
      <!-- ① 封面：身份 + 通栏效果图，同一张卡
           上一版头版和效果图是两张卡，摘要光文字就占掉 300px，图被挤到第二屏。
           合成一张之后，第一眼就是「这是什么 + 长什么样」，首屏有落点。 -->
      <header class="panel cover" :style="{ order: blockOrder('layout-overview') }">
        <!-- 顶栏 = 身份 + 操作，一条横向工具条；序号在下面单独成区 -->
        <div class="cover__top">
          <!-- 左侧只放「这是谁 + 谁能看 + 什么时候改的」：
               品类胶囊只此一枚，可见性是「圆点 + 短词」，完整解释进 title。
               状态（草稿/就绪/归档）后端已废弃，不再占位画一条 `—`。 -->
          <div class="cover__badges">
            <span class="vchip">{{ kindName }}</span>
            <span class="cover__vis" :class="`cover__vis--${visibilityTone}`" :title="visibilityHint">
              <span class="cover__vis-dot" aria-hidden="true"></span>{{ visibilityText }}
            </span>
            <!-- 预览模式要把「你现在看到的不是编辑态」说在脸上：否则作者找不到
                 编辑键，会以为权限丢了 -->
            <span v-if="previewMode" class="vchip vchip--ghost">预览模式</span>
            <span class="cover__stamp">更新于 {{ updatedText }}</span>
          </div>

          <div class="cover__actions">
            <!-- 预览开关不受 `previewMode` 限制：否则进去就出不来。
                 只给能改的人 —— 访客本来就只有一个模式，给他一个开关是空操作。 -->
            <button
              v-if="canEdit"
              class="btn btn--ghost btn--sm cover__preview"
              type="button"
              @click="togglePreviewMode"
            >
              {{ previewMode ? '退出预览' : '预览' }}
            </button>
            <!-- 分隔线：把「看的样子怎么切」和「改这件东西」分成两组；
                 竖线只在真正有右侧动作时出现（访客只有预览键时不留一丝多余横线）。 -->
            <span
              v-if="canEdit && !previewMode && (canEdit || canDelete)"
              class="cover__sep"
              aria-hidden="true"
            ></span>
            <button v-if="canEdit && !previewMode" class="btn btn--sm" type="button" @click="startEdit">
              编辑资料
            </button>
            <!-- 文件区默认是折叠的，只把「上传」藏在那里面等于没有入口 -->
            <button v-if="canEdit && !previewMode" class="btn btn--sm" type="button" @click="openUpload">
              上传文件
            </button>
            <!-- 可见性是一个开关：已公开时同一槽位换成「收回公开」，
                 分两个键并排摆，用户会以为「发布」和「收回」是两件不相干的事。
                 注意后端只剩三档（public / vip_only / admin_only），没有 private。 -->
            <button
              v-if="canEdit && !previewMode && item.visibility !== 'public'"
              class="btn btn--sm btn--primary"
              type="button"
              :disabled="publishing"
              @click="publish"
            >
              {{ publishing ? '发布中…' : '发布为公开' }}
            </button>
            <button
              v-else-if="canEdit && !previewMode"
              class="btn btn--sm"
              type="button"
              :disabled="publishing"
              title="收回后仅管理员可读"
              @click="unpublish"
            >
              {{ publishing ? '处理中…' : '收回公开' }}
            </button>
            <!-- 删除降为 ghost danger：平时不抢眼，hover 才显红底 -->
            <button
              v-if="canEdit && canDelete && !previewMode"
              class="btn btn--ghost btn--danger btn--sm cover__danger"
              type="button"
              @click="removeItem"
            >
              删除
            </button>
          </div>
        </div>

        <h1 v-if="blockOn('layout-overview')" class="cover__title">{{ item.title || '(未命名)' }}</h1>

        <div v-if="blockOn('layout-overview')" class="cover__abstract">
          <p class="cover__summary" :class="{ 'is-clamped': !summaryOpen }">
            {{ item.summary || '还没写一句话介绍' }}
          </p>
          <!-- 量行数用的副本：与正文同字号同宽、不 clamp，但不可见也不占位。
               摘要被截断后正文自己量不出原始高度，只能另起一份来数。 -->
          <p ref="summaryProbe" class="cover__summary cover__probe" aria-hidden="true">
            {{ item.summary || '还没写一句话介绍' }}
          </p>
          <button
            v-if="summaryLong"
            class="btn-expand"
            type="button"
            :aria-expanded="summaryOpen"
            @click="toggleSummary"
          >
            {{ summaryOpen ? '收起' : '展开' }}
          </button>
        </div>

        <div v-if="blockOn('layout-overview')" class="cover__meta">
          <!-- 标签是「这条条目是谁」的一部分，跟着身份走，不挤进规格区 -->
          <div v-if="item.tags?.length" class="taglist">
            <span v-for="tag in item.tags" :key="tag" class="tagpill">#{{ tag }}</span>
          </div>

          <!-- publicId 是 AI 取文件的唯一坐标，但它是个开发期词汇 ——
               收成一枚等宽小签，可点即复制，不占一整条通栏。 -->
          <button class="pid" type="button" :title="`复制 ${item.publicId}`" @click="copyPublicId">
            <span class="pid__label">PUBLICID</span>
            <code class="pid__code">{{ item.publicId }}</code>
            <span class="pid__act" :class="{ 'is-done': copied }">{{ copied ? '已复制' : '复制' }}</span>
          </button>
        </div>

        <!-- 图集：多张图走封面流（主图居中、左右各压一张邻座），下面一条缩略图带。
             「一张图都没有」与「有图」是两种版面，空态自己带边框与上传入口，
             不再留一个 134px 高的空框等人来猜。 -->
        <figure v-if="blockOn('layout-overview')" class="preview">
          <!-- 可运行 HTML 动态封面：iframe 直连文件接口（?inline=1），浏览器自己流式加载。
               优先跑条目自己的 source（换封面立刻生效），老条目才回落同源静态副本。
               sandbox 只给 allow-scripts：点击/方向键/滚轮/拖动照常，但脚本拿不到
               父页 cookie/DOM、无法以当前用户身份调同源 API。 -->
          <template v-if="liveHtmlSrc">
            <iframe
              class="preview__live"
              :src="liveHtmlSrc"
              sandbox="allow-scripts"
              title="HTML 动态封面预览"
              loading="eager"
            ></iframe>
            <figcaption v-if="previewHint" class="preview__cap">
              <span class="preview__name" :title="previewHint">{{ previewHint }}</span>
            </figcaption>
          </template>

          <template v-else>
            <!-- 3D 封面流：舞台给 perspective、轨道 preserve-3d，每张卡片按 offset 算
               translateX / translateZ / rotateY / scale，靠 CSS transition 滑入。 -->
            <div
              v-if="gallery.length"
              class="preview__stage"
              @wheel="onCoverWheel"
              @touchstart.passive="onCoverTouchStart"
              @touchend.passive="onCoverTouchEnd"
            >
              <button
                v-if="gallery.length > 1"
                class="preview__nav preview__nav--prev"
                type="button"
                aria-label="上一张"
                title="上一张"
                @click="galleryPrev"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>

              <!-- 轨道：preserve-3d，卡片由 JS 给 transform，切换只改 transform 不重建 DOM -->
              <div class="preview__flow" :class="flowClass">
                <div
                  v-for="card in cfCards"
                  :key="card.image.key"
                  class="preview__slide"
                  :class="{ 'is-active': card.active, 'is-hidden': card.hidden }"
                  :style="{ transform: card.transform, zIndex: card.zIndex }"
                  @click="onCoverClick(card.index)"
                >
                  <div class="preview__cardface">
                    <img
                      v-if="!brokenKeys.has(card.image.key)"
                      :src="card.image.url"
                      :alt="card.image.name"
                      @error="markBroken(card.image.key)"
                    />
                    <span v-else class="preview__imgfail">图片不可用</span>
                    <!-- 非激活卡的暗角遮罩，增强景深（激活卡不盖） -->
                    <span class="preview__dimmer" aria-hidden="true"></span>
                  </div>

                  <!-- 动作浮层：**压在主图之上**（第二层），贴着这张图的右下角。
                     原图就在眼前，下载不该逼人去折叠的文件区里找；但另起一条横条会
                     把图往下推一截，所以只借图自己的边角。`@click.stop` 必须留：
                     这层在可点击的 slide 里面，漏了就是「点下载顺手打开了灯箱」。 -->
                  <div v-if="card.active" class="preview__tools" @click.stop>
                    <span v-if="gallery.length > 1" class="preview__pill mono-num">
                      {{ galleryIndex + 1 }} / {{ gallery.length }}
                    </span>
                    <!-- 两个动作只给图标：压在图上的一层，字会把图遮掉半行。
                       图标靠 `aria-label` + `title` 保可读与可发现。 -->
                    <span class="preview__tools__acts">
                      <a
                        class="preview__pill preview__pill--icon"
                        :href="card.image.url"
                        :download="card.image.name"
                        :title="`下载 ${card.image.name}`"
                        aria-label="下载"
                      >
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        >
                          <path d="M12 3v12" />
                          <polyline points="7 11 12 16 17 11" />
                          <path d="M4 20h16" />
                        </svg>
                      </a>
                      <button
                        class="preview__pill preview__pill--icon"
                        type="button"
                        title="放大看"
                        aria-label="放大看"
                        @click="openLightbox"
                      >
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        >
                          <path d="M4 9V4h5" />
                          <path d="M20 15v5h-5" />
                          <path d="M15 4h5v5" />
                          <path d="M9 20H4v-5" />
                        </svg>
                      </button>
                    </span>
                  </div>

                  <!-- 删除：同一套浮层，但压在图的**右上角**。破坏性动作与取用动作分守
                     两角，手指划一次不会点错；只在能编辑、且不在预览模式下出现
                     （预览是访客视角，看得到就够，删不了才叫预览）。 -->
                  <div
                    v-if="card.active && canEdit && !previewMode"
                    class="preview__tools preview__tools--corner"
                    @click.stop
                  >
                    <button
                      class="preview__pill preview__pill--icon preview__pill--danger"
                      type="button"
                      :disabled="removingKey === card.image.key"
                      :title="removingKey === card.image.key ? '删除中…' : '删除这张图'"
                      aria-label="删除这张图"
                      @click="removeGalleryImage(card.image.key)"
                    >
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="M3 6h18" />
                        <path d="M8 6V4h8v2" />
                        <path d="M19 6l-1 14H6L5 6" />
                        <path d="M10 11v6" />
                        <path d="M14 11v6" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>

              <button
                v-if="gallery.length > 1"
                class="preview__nav preview__nav--next"
                type="button"
                aria-label="下一张"
                title="下一张"
                @click="galleryNext"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            </div>

            <!-- 图下只留文件名：删除已挪到图的右上角，跟右下的下载/放大分成两角 -->
            <figcaption v-if="galleryCurrent" class="preview__cap">
              <span class="preview__name" :title="previewFileName">{{ previewCaption }}</span>
            </figcaption>

            <!-- 缩略图带兼上传入口：多图时点哪张看哪张，最后那个加号就是「再传一张」 -->
            <div v-if="gallery.length" class="preview__thumbs">
              <button
                v-for="(image, i) in gallery"
                :key="image.key"
                class="preview__thumb"
                :class="{ 'is-on': i === galleryIndex }"
                type="button"
                :title="image.name"
                @click="galleryGo(i)"
              >
                <img :src="image.url" :alt="image.name" />
              </button>
              <!-- 加号直接开文件选择器，不弹编辑弹窗：点两下就能多一张图。
                 `label` 包一个视觉隐藏的 `input`，是为了不引额外的 ref 与 refs 清理。 -->
              <label
                v-if="canEdit && !previewMode"
                class="preview__thumb preview__thumb--add"
                :title="uploading ? `上传中 ${uploadProgress}%` : '再加一张'"
              >
                <input class="preview__pick" type="file" accept="image/*" :disabled="uploading" @change="onPickImage" />
                {{ uploading ? uploadProgress + '%' : '＋' }}
              </label>
            </div>

            <div v-else class="preview__empty">
              <span>暂无预览图</span>
              <label v-if="canEdit && !previewMode" class="btn btn--sm btn--primary">
                <input class="preview__pick" type="file" accept="image/*" :disabled="uploading" @change="onPickImage" />
                {{ uploading ? `上传中 ${uploadProgress}%` : '上传图片' }}
              </label>
            </div>
          </template>

          <!-- 就地传图失败时不给提示，用户只会看到加号点了没反应 -->
          <p v-if="uploadError" class="error-line preview__err">{{ uploadError }}</p>
        </figure>
      </header>

      <!-- 放大看：覆盖整屏，只留「这张图 + 下载 + 关闭」。z-index 3200 压住编辑弹窗
           （3100）但低于风险验证框（4000）。同样走 `<Teleport to="body">`，
           留在卡片里会被圆角与 overflow 裁掉。 -->
      <Teleport to="body">
        <div v-if="lightboxOpen" class="lbox" @click.self="closeLightbox">
          <img
            v-if="galleryCurrent && !brokenKeys.has(galleryCurrent.key)"
            class="lbox__img"
            :src="galleryCurrent.url"
            :alt="galleryCurrent.name"
          />
          <div class="lbox__bar">
            <span class="lbox__name mono-num">{{ previewFileName }}</span>
            <a v-if="galleryCurrent" class="btn btn--sm" :href="galleryCurrent.url" :download="galleryCurrent.name">
              下载
            </a>
            <button class="btn btn--sm" type="button" @click="closeLightbox">关闭</button>
          </div>
          <button
            v-if="gallery.length > 1"
            class="lbox__nav lbox__nav--prev"
            type="button"
            aria-label="上一张"
            @click.stop="galleryPrev"
          >
            ‹
          </button>
          <button
            v-if="gallery.length > 1"
            class="lbox__nav lbox__nav--next"
            type="button"
            aria-label="下一张"
            @click.stop="galleryNext"
          >
            ›
          </button>
        </div>
      </Teleport>

      <!-- 编辑弹窗：表单 / 附件 / 代码封面等交互全部在子组件内 -->
      <ItemEditDialog :ctx="ctx" />

      <!-- ② 规格条：四张等宽卡，一眼扫完关键数字。
           数值在上、标签在下；不是页头右栏那种右对齐表格（要斜着看才能配对）。 -->
      <section
        v-if="spec.hasSpec && specBar.length && blockOn('layout-specbar')"
        class="specstrip"
        aria-label="关键规格"
        :style="{ order: blockOrder('layout-specbar') }"
      >
        <div v-for="row in specBar" :key="row.label" class="panel spec">
          <div class="spec__value" :class="{ 'is-dense': row.dense, 'is-text': row.text }">{{ row.value }}</div>
          <div class="spec__label">{{ row.label }}</div>
        </div>
      </section>

      <!-- ③ 结构：形状与规则同卡双栏，按高度配平。
           左「缩略图 + 比例表」≈ 右「轨道树 + 断点 + 关系」；上一版把树和读数分栏，
           两栏差出 300px，卡里空一大块。 -->
      <section
        v-if="spec.hasSpec && (hasShapes || hasRules) && blockOn('layout-structure')"
        class="panel structure"
        aria-label="结构与空间规则"
        :style="{ order: blockOrder('layout-structure') }"
      >
        <div class="structure__head">
          <div class="pills">
            <span class="audience"><span class="audience__dot"></span>视觉比例（人读）</span>
            <span class="audience audience--ai"><span class="audience__dot"></span>轨道与验收树（AI 复刻基准）</span>
          </div>
          <span class="mutedcell structure__hint">悬停联动：缩略图 ↔ 比例 ↔ 轨道树</span>
        </div>

        <div class="structure__split" :class="{ 'is-single': !(hasShapes && hasRules) }">
          <div v-if="hasShapes" class="structure__col">
            <div v-if="spec.assert.length" class="sub">
              <div class="sub__head">
                <h2 class="sub__title">
                  结构缩略图 <span class="count">{{ spec.assert.length }} 块</span>
                </h2>
                <span class="sub__nums">
                  <!-- 悬停哪块，这里就换成哪块的坐标与尺寸；不悬停时不留空位 -->
                  <span v-if="activeAssert" class="mutedcell mono-num">
                    {{ activeAssert.posText }} · {{ activeAssert.sizeText }}
                  </span>
                  <span v-if="spec.canvas?.ratioCss" class="mutedcell mono-num sub__ratio">
                    aspect-ratio: {{ spec.canvas.ratioCss }}
                  </span>
                </span>
              </div>
              <div class="stagewrap">
                <div ref="stageEl" class="stage" :style="{ aspectRatio: stageRatioCss }">
                  <div
                    v-for="box in spec.assert"
                    :key="box.id"
                    class="stage__box"
                    :class="{
                      'is-edge': isEdgeBox(box),
                      'is-highlighted': isLit(box.syncKey)
                    }"
                    :style="box.rect"
                    :title="`${box.label} · ${box.posText} · ${box.sizeText}`"
                    @mouseenter="hoverSync(box.syncKey)"
                    @mouseleave="leaveSync"
                  >
                    <span class="stage__label">{{ box.label }}</span>
                    <!-- 读数两种写法都给：像素是**实测**（库里没有），括号里是**存的占比**。
                         框太窄时先改竖排（名字 / 像素 / 占比 各一行），再窄才整段不印。 -->
                    <span v-if="box.roomy" class="stage__num mono-num">
                      {{ boxPx(box) || box.sizeText }}
                      <span v-if="boxPx(box)" class="stage__pct">（{{ box.sizeText }}）</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div v-if="spec.ratios.length" class="sub">
              <div class="sub__head">
                <h2 class="sub__title">比例</h2>
                <span class="mutedcell">{{ spec.ratios.length }} 项 · 长 × 宽按父轨道算</span>
              </div>
              <div class="tablewrap">
                <table class="dtable">
                  <thead>
                    <tr>
                      <th>元素</th>
                      <th>长 × 宽</th>
                      <th>说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="row in spec.ratios"
                      :key="row.element"
                      :class="{ 'is-highlighted': isLit(row.syncKey) }"
                      @mouseenter="hoverSync(row.syncKey)"
                      @mouseleave="leaveSync"
                    >
                      <td class="dtable__key">{{ row.element }}</td>
                      <td class="mono-num">{{ row.sizeText }}</td>
                      <td class="dtable__note">{{ row.note || row.ref || '—' }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div v-if="hasShapes && hasRules" class="structure__divider" aria-hidden="true"></div>

          <div v-if="hasRules" class="structure__col">
            <div v-if="hasTree" class="sub">
              <div class="sub__head">
                <h2 class="sub__title">
                  放置结构 <span class="count">{{ spec.place.length }} 轨</span>
                </h2>
                <span class="mutedcell">分母：轨道总量 · 名字后是路径</span>
              </div>

              <!-- 每一级祖先一条竖线：还在继续就画实线，到此为止就空着。
                   最后一级换成肘形（├─ / └─），末枝不往下延伸。
                   这就是「位置 = 祖先链 + 兄弟下标」在视觉上的样子。 -->
              <div v-if="spec.place.length" class="tree">
                <div
                  v-for="row in treeRows"
                  :key="row.node.path"
                  class="track"
                  :title="row.node.path"
                  :class="{ 'is-highlighted': isLit(row.node.syncKey) }"
                  @mouseenter="hoverSync(row.node.syncKey)"
                  @mouseleave="leaveSync"
                >
                  <span class="track__left">
                    <span v-if="row.columns.length" class="rails" aria-hidden="true">
                      <span
                        v-for="(column, level) in row.columns"
                        :key="level"
                        class="rail"
                        :class="column.branch ? { 'is-branch': true, cont: column.cont } : { 'has-line': column.line }"
                      >
                        <span v-if="column.branch" class="rail__elbow"></span>
                      </span>
                    </span>
                    <span class="track__name mono-num">{{ row.node.label }}</span>
                    <!-- 机器名：提示词里给的路径就是它，两处对得上，抄的时候不用猜哪个是哪个 -->
                    <span v-if="row.node.relPath" class="track__path">{{ row.node.relPath }}</span>
                  </span>
                  <!-- 尺寸读法照参照稿：`338 × 116（100% × 74%）` —— 长乘宽，括号里是占比。
                       算不出像素的轨（`auto` 且没有子框）退回 `自适应`，不编数。 -->
                  <span v-if="trackSize(row.node)" class="track__size mono-num">{{ trackSize(row.node) }}</span>
                  <!-- 布局样式（`subgrid · row · gap 5fr`）靠行尾，尺寸读数靠行首 ——
                       左右各一栏，读的时候不用在名字和数字之间猜哪串是哪个。
                       容器轨写样式，叶子轨写比例表里那句说明，两者不会同时出现 -->
                  <span v-if="row.node.style || row.node.note" class="track__style">
                    {{ row.node.style || row.node.note }}
                  </span>
                </div>
              </div>

              <!-- 断点接在树后面：它说的是这棵树怎么收。
                   `collapse` 为空但有 `canvas.breakpoint` 时也要露出一行 —— 一个
                   声明过断点的资产，断点在页面上找不到，才是真的丢数据。 -->
              <div v-if="spec.collapse.length || spec.canvas?.breakpoint" class="cuts">
                <div class="sub__head">
                  <h2 class="sub__title">断点</h2>
                  <span class="mutedcell">轨道收拢规则</span>
                </div>
                <div class="bplist">
                  <div v-for="(row, index) in spec.collapse" :key="index" class="bp">
                    <span class="bp__px mono-num">{{ row.at }}</span>
                    <span class="bp__target">{{ row.trackLabel }}</span>
                    <span class="bp__desc">{{ row.changeText }}</span>
                    <span v-if="row.note" class="bp__note">{{ row.note }}</span>
                  </div>
                  <div v-if="!spec.collapse.length && spec.canvas?.breakpoint" class="bp">
                    <span class="bp__px mono-num">{{ spec.canvas.breakpoint }}</span>
                  </div>
                </div>
              </div>
            </div>

            <div v-if="spec.rel.length" class="sub">
              <div class="sub__head">
                <h2 class="sub__title">相对关系</h2>
                <span class="mutedcell">流外几何约束</span>
              </div>
              <div class="tablewrap">
                <table class="dtable dtable--rel">
                  <thead>
                    <tr>
                      <th>类型</th>
                      <th>关系</th>
                      <th>值</th>
                      <th>说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(row, index) in spec.rel" :key="index">
                      <td>
                        <span class="relbadge">{{ row.typeText }}</span>
                      </td>
                      <td class="dtable__pair">
                        {{ row.aLabel }}
                        <!-- 只有一端的关系（「主卡占宽 72%」）不该拖一个没有目标的箭头 -->
                        <template v-if="row.bLabel">
                          <span class="dtable__arrow" aria-hidden="true">→</span> {{ row.bLabel }}
                        </template>
                      </td>
                      <td class="mono-num">{{ row.valueText || '—' }}</td>
                      <!-- 没写说明就整格不渲染：窄屏会多出一行只有一个「—」的空行 -->
                      <td v-if="row.note" class="dtable__note">{{ row.note }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ③b 复刻提示词：给**看这页的人 / 其他模型**复现同构结构用，所以它是页面内容。
           入库说明（教模型往库里写什么）不在这里 —— 那是作者的工具，收在编辑弹窗里。 -->
      <details
        v-if="promptText && blockOn('layout-prompt')"
        class="panel fold prompt"
        :style="{ order: blockOrder('layout-prompt') }"
      >
        <summary class="fold__sum">
          <span class="fold__title">
            <BlockIcon name="pen" /> 复刻提示词
            <span class="fold__sub">整段复制给其他模型，可生成同构结构</span>
          </span>
          <!-- `@click.stop.prevent` 不能省：summary 里点任何东西都会连带展开/收起 -->
          <span class="prompt__acts">
            <button class="btn btn--primary btn--sm" type="button" @click.stop.prevent="copyPrompt">
              {{ promptCopied ? '已复制' : '复制提示词' }}
            </button>
            <span class="fold__chev">
              <span class="fold__word">展开查看</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </span>
          </span>
        </summary>
        <div class="fold__body">
          <!-- 单行写：`<pre>` 里的换行与缩进会被当正文渲染 -->
          <pre class="prompt__pre">{{ promptText }}</pre>
        </div>
      </details>

      <!-- ③c Markdown 槽位：模板 slots 里声明 type:'markdown' 的段落，
           原文存对应积木的 `item.blocks[].other[slot.key]`。
           排版编辑后续再做，这里先按模板顺序只读展示。 -->
      <section v-if="blockOn('layout-prompt') && mdSlotSections.length" class="panel mdslots" :style="{ order: 46 }">
        <header class="mdslots__head">
          <span class="mdslots__title">Markdown 槽位</span>
        </header>
        <div v-for="section in mdSlotSections" :key="section.key" class="mdslots__item">
          <div class="mdslots__label">{{ section.label }}</div>
          <div class="md-body mdslots__body" v-html="section.html"></div>
        </div>
      </section>

      <!-- 适用积木（usage）已按需求删除；没有规格字段的条目仍摊它自己的字段 -->
      <section
        v-if="!spec.hasSpec && metaRows.length && blockOn('layout-meta')"
        class="panel usage"
        :style="{ order: blockOrder('layout-meta') }"
      >
        <div class="usage__left usage__left--facts">
          <span class="usage__badge">专属字段</span>
          <dl class="facts">
            <template v-for="row in metaRows" :key="row.key">
              <dt class="mono-num">{{ row.label }}</dt>
              <dd>{{ row.value }}</dd>
            </template>
          </dl>
        </div>
      </section>

      <!-- ⑤ 附件：文件与积木数据默认折叠，收尾轻。
           补文件的入口是 `POST /items/:publicId/files`（弹窗里选 role 后直传）。
           文件与积木数据各是一块积木，独立开关与排序（CSS order），不共用包装层。 -->
      <details v-if="blockOn('layout-files')" class="panel fold" :style="{ order: blockOrder('layout-files') }">
        <summary class="fold__sum">
          <span class="fold__title"
            ><BlockIcon name="paperclip" /> 文件清单 <span class="fold__sub">{{ filesSummary }}</span></span
          >
          <span class="fold__chev">
            <span class="fold__word">展开查看</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </span>
        </summary>
        <div class="fold__body">
          <div class="files__bar">
            <button v-if="canEdit && !previewMode" class="btn btn--ghost btn--sm" type="button" @click="openUpload">
              上传文件
            </button>
          </div>

          <p v-if="!groups.length" class="files__empty">还没有文件</p>

          <template v-else>
            <div class="filehead" aria-hidden="true">
              <span>组</span>
              <span>角色</span>
              <span>文件名</span>
              <span>MIME</span>
              <span>大小</span>
              <span>操作</span>
            </div>
            <div v-for="group in groups" :key="group.id" class="files__group">
              <div v-for="file in group.files" :key="file.key" class="filerow">
                <span class="filerow__group">{{ group.name }}</span>
                <span class="filerow__role">{{ file.label }}</span>
                <span class="filerow__name mono-num" :title="file.name">{{ file.name }}</span>
                <span class="filerow__mime">{{ file.mime }}</span>
                <span class="filerow__size mono-num">{{ file.sizeText }}</span>
                <!-- 两个动作包一层：窄屏整块塞进 action 区，散着放会被拆到不同行 -->
                <span class="filerow__act">
                  <a class="lnk" :href="file.url" :download="file.name">下载</a>
                  <!-- 预览模式是「访客视角」：能下载（那是看内容要用的），但不能删。
                         半个管理动作留在里面，预览就不叫预览了。 -->
                  <template v-if="canEdit && !previewMode">
                    <span class="lnk__sep" aria-hidden="true">/</span>
                    <button
                      class="lnk lnk--danger"
                      type="button"
                      :disabled="removingKey === file.key"
                      @click="removeFile(file.key)"
                    >
                      {{ removingKey === file.key ? '删除中…' : '删除' }}
                    </button>
                  </template>
                </span>
              </div>
            </div>
          </template>
        </div>
      </details>

      <details
        v-if="metaJson && blockOn('layout-meta')"
        class="panel fold"
        :style="{ order: blockOrder('layout-meta') }"
      >
        <summary class="fold__sum">
          <span class="fold__title"><BlockIcon name="file-json" /> 结构化字段（积木数据）</span>
          <span class="fold__chev">
            <span class="fold__word">展开查看 · 身份 / 积木分层，供 AI 读取复刻</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </span>
        </summary>
        <div class="fold__body">
          <div class="jsontool">
            <!-- 字段清单取自这条条目真实写了什么，不在版式里写死 ——
                   换一套模板（字段叫 layout / anchors），这串自动跟着变 -->
            <span v-if="structuredMetaKeys.length" class="jsontool__hint">
              {{ structuredMetaKeys.length }} 个结构化字段：{{ structuredMetaKeys.join(' · ') }}
            </span>
            <button class="jsontool__btn" :class="{ 'is-done': jsonCopied }" type="button" @click="copyMetaJson">
              {{ jsonCopied ? '已复制' : '复制 JSON' }}
            </button>
          </div>
          <!-- 单行写：`<pre>` 里的换行与缩进会被当正文渲染 -->
          <pre
            class="json"
          ><span v-for="(token, index) in jsonTokens" :key="index" :class="token.cls">{{ token.text }}</span></pre>
        </div>
      </details>

      <!-- 额外积木：模板从积木库里加进来的（含自定义代码片段积木）。
           有 Vue 展示组件的（如 file-block）直接嵌组件，能用带 Cookie 的删除接口；
           否则有 codeHtml 的跑 sandbox iframe；再没有的只给名字占位，避免静默消失。 -->
      <section
        v-for="extra in extraBlocks"
        :key="extra.code"
        class="panel extrablock"
        :class="{ 'extrablock--vue': extra.hasVueComponent && vueBlockComponent(extra.code) }"
        :style="{ order: extraBlockOrder(extra) }"
      >
        <!-- 约定：积木组件负责「内容 + 自身内边距」（如 file-block 的 `.fb` 自带 18px 20px 16px），
             外层板壳统一由 `.panel.extrablock` 提供，`.extrablock--vue` 不叠第二层 padding，
             避免出现「卡中卡 + 双倍内边距」；只有走 sandbox iframe 的 codeHtml 积木才用
             `.extrablock__body` 给一圈内边距。 -->
        <template v-if="extra.hasVueComponent && vueBlockComponent(extra.code)">
          <component :is="vueBlockComponent(extra.code)" :ctx="ctx" :config="extra.config" />
        </template>
        <template v-else>
          <header class="extrablock__head">
            <span class="extrablock__title"><BlockIcon name="puzzle" /> {{ extra.name }}</span>
          </header>
          <div class="extrablock__body">
            <iframe
              v-if="extraBlockSrc(extra)"
              class="extrablock__frame"
              :srcdoc="extraBlockSrc(extra)"
              sandbox="allow-scripts"
              :title="extra.name"
              loading="lazy"
            ></iframe>
            <p v-else class="faint">这块内容没有可运行的展示代码。</p>
            <p v-if="extraBlockErrors[extra.code]" class="extrablock__error">
              渲染出错：{{ extraBlockErrors[extra.code] }}
            </p>
          </div>
        </template>
      </section>
    </template>
  </div>
</template>

<style scoped src="./styles/index.css"></style>

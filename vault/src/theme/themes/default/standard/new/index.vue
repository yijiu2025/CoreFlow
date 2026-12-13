<script setup lang="ts">
/**
 * 上传 / 新建 · 版式（桌面端）
 *
 * [!] 用户诉求：当前 UI 难看、结构混乱，重写成「框架为主、内容为填充」：
 *    ① 存放路径（框架区，两种模式共用）
 *    ② 基础信息（标题 / 简介 / 标签 / 可见性）
 *    ③ 框架模板选择（版式 / 组件两套，决定要填哪些槽位）
 *    ④ 按固定槽位填充内容（每槽位独立选择 / 清除 / 状态 / 进度）
 *    ⑤ 专属字段与 AI 提示词
 *    ⑥ 统一提交条（备齐后一次创建并上传）
 *
 * 版式只渲染 ctx、把点击翻译成动作调用 —— 不请求、不自行判断业务口径、
 * 不碰上传逻辑。唯一的本地状态：标签输入框临时值、槽位 file input 引用、
 * 路径树的派生计算。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, ref } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import type { CreateViewContext, SlotState } from '@/theme/views/new';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:theme-themes-default-standard-new-index-vue');

const props = defineProps<{ ctx: CreateViewContext }>();

const {
  mode,
  setMode,
  dirName,
  dirCover,
  dirDescription,
  dirSelectedIds,
  dirBusy,
  dirError,
  dirDone,
  createDirectory,
  collectionOptions,
  collectionError,
  templatesLoading,
  frameworkTemplates,
  selectedTemplateCode,
  framework,
  slots,
  slotContents,
  patchSlotContent,
  slotBlockLabel,
  slotUiLabel,
  slotPickerLabel,
  slotEditorClass,
  slotIsMultiple,
  slotTextareaRows,
  slotTextareaPlaceholder,
  customEditorSrc,
  customEditorError,
  selectFramework,
  pickSlotFile,
  clearSlotFile,
  slotFileRows,
  removeSlotFileAt,
  addableFiles,
  addExistingFileToSlot,
  fileRevision,
  missingSlots,
  goTemplates,
  blockUsable,
  blockGroups,
  specbarMetrics,
  updateSpecbarMetric,
  promptText,
  updatePromptText,
  metaFields,
  metaFieldValues,
  updateMetaField,
  extraFiles,
  extraRoles,
  addExtraFile,
  removeExtraFile,
  title,
  summary,
  kind,
  collectionId,
  tags,
  visibility,
  metaText,
  busy,
  error,
  phase,
  publicId,
  overallPercent,
  canSubmit,
  warnings,
  addTag,
  removeTag,
  copyKindPrompt,
  kindPromptCopied,
  kindPromptText,
  fillMetaTemplate,
  retryFailed,
  submit,
  resetForm,
  openItem
} = props.ctx;

/** 标签输入框临时值 */
const newTag = ref('');

/** 槽位 file input 引用（按槽位 key 存，避免一个公共 input 抢 role） */
const slotInputs = ref<Record<string, HTMLInputElement | null>>({});
function setSlotInput(key: string, el: unknown): void {
  slotInputs.value[key] = el instanceof HTMLInputElement ? el : null;
}
function triggerSlot(key: string): void {
  slotInputs.value[key]?.click();
}
function onSlotChange(key: string, event: Event): void {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  const slot = slots.value.find(item => item.key === key);
  const list = slot && slotIsMultiple(slot) ? files : files.slice(0, 1);
  for (const file of list) pickSlotFile(key, file);
  input.value = '';
}
function onSlotDrop(key: string, event: DragEvent): void {
  const files = Array.from(event.dataTransfer?.files ?? []);
  const slot = slots.value.find(item => item.key === key);
  const list = slot && slotIsMultiple(slot) ? files : files.slice(0, 1);
  for (const file of list) pickSlotFile(key, file);
}

/* ── 多文件槽：逐项管理与「从其它文件添加」 ───────────────────────────── */
const addFromSlotKey = ref('');
const addableForSlot = computed(() => {
  // File 不进响应式，靠容器的变更计数触发重算
  void fileRevision.value;
  return addFromSlotKey.value ? addableFiles(addFromSlotKey.value) : [];
});
function toggleAddFrom(slotKey: string): void {
  addFromSlotKey.value = addFromSlotKey.value === slotKey ? '' : slotKey;
}
function addFromFile(slotKey: string, item: { source: 'slot' | 'extra'; sourceKey: string; index: number }): void {
  addExistingFileToSlot(slotKey, item.source, item.sourceKey, item.index);
}

/* ── 其他文件：role 下拉 + 多文件选择（框架槽位之外） ─────────────────── */
const extraRole = ref(extraRoles[0]?.value ?? 'attachment');
const extraInput = ref<HTMLInputElement | null>(null);

function triggerExtra(): void {
  extraInput.value?.click();
}

function onExtraChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  for (const file of files) addExtraFile(file, extraRole.value);
  input.value = '';
}

/* ── 树形路径选择（两种模式共用一块 UI） ─────────────────────────────── */

interface PathNode {
  id: number;
  name: string;
  depth: number;
  parentId: number | null;
}

/** 把扁平的 collectionOptions 按 DFS 顺序还原成带 parentId 的节点 */
const pathNodes = computed<PathNode[]>(() => {
  const stack: PathNode[] = [];
  return collectionOptions.value.map(opt => {
    const node: PathNode = { id: opt.id, name: opt.name, depth: opt.depth, parentId: null };
    while (stack.length && stack[stack.length - 1].depth >= node.depth) stack.pop();
    node.parentId = stack.length ? stack[stack.length - 1].id : null;
    stack.push(node);
    return node;
  });
});

/** 从某个节点反推到根的 id 链（含自身） */
function pathToRoot(id: number | null): number[] {
  if (id == null) return [];
  const byId = new Map(pathNodes.value.map(node => [node.id, node]));
  const chain: number[] = [];
  let cur = byId.get(id);
  while (cur) {
    chain.unshift(cur.id);
    cur = cur.parentId == null ? undefined : byId.get(cur.parentId);
  }
  return chain;
}

/** 当前模式下的路径链：目录模式读 dirSelectedIds，内容模式从 collectionId 反推 */
const activeIds = computed<number[]>(() =>
  mode.value === 'directory' ? dirSelectedIds.value : pathToRoot(collectionId.value)
);

/** 路径条上要显示的节点 */
const selectedPath = computed<PathNode[]>(() => {
  const byId = new Map(pathNodes.value.map(node => [node.id, node]));
  return activeIds.value.map(id => byId.get(id)).filter((node): node is PathNode => Boolean(node));
});

/** 当前层可进入的子目录 */
const currentChildren = computed<PathNode[]>(() => {
  const parentId = activeIds.value.length ? activeIds.value[activeIds.value.length - 1] : null;
  return pathNodes.value.filter(node => node.parentId === parentId);
});

/** 点路径条某一级：目录模式设为挂靠父路径，内容模式选中该集合 */
function selectPathNode(node: PathNode): void {
  const chain = pathToRoot(node.id);
  if (mode.value === 'directory') dirSelectedIds.value = chain;
  else collectionId.value = node.id;
}

/** 回到根目录（内容模式 = 未归类） */
function chooseRoot(): void {
  if (mode.value === 'directory') dirSelectedIds.value = [];
  else collectionId.value = null;
}

/** 从当前内容模式所在路径快捷新建子目录 */
function quickNewChild(): void {
  const chain = [...activeIds.value];
  setMode('directory');
  dirSelectedIds.value = chain;
  dirName.value = '';
  dirCover.value = '';
  dirDescription.value = '';
  dirError.value = '';
  dirDone.value = null;
}

/** 清空当前模式的表单 */
function resetCurrent(): void {
  if (mode.value === 'directory') {
    dirName.value = '';
    dirCover.value = '';
    dirDescription.value = '';
    dirError.value = '';
    dirDone.value = null;
  } else {
    resetForm();
  }
}

/** 动态 array 字段输入与读取辅助 */
function arrayFieldText(val: unknown): string {
  return Array.isArray(val) ? val.join(', ') : val ? String(val) : '';
}

function onArrayFieldInput(key: string, raw: string): void {
  const list = raw
    .split(/[,，]/)
    .map(item => item.trim())
    .filter(Boolean);
  updateMetaField(key, list);
}

function objectFieldText(val: unknown): string {
  if (val == null) return '';
  if (typeof val === 'string') return val;
  try {
    return JSON.stringify(val, null, 2);
  } catch (err) {
    log.warn('meta 值序列化失败，返回空串', { err });
    return '';
  }
}

function onObjectFieldInput(key: string, raw: string): void {
  if (!raw.trim()) {
    updateMetaField(key, undefined);
    return;
  }
  try {
    updateMetaField(key, JSON.parse(raw));
  } catch (err) {
    log.warn('meta 字段 JSON 解析失败（录入中），保留原值', { err });
    // 录入过程中语法未闭合时不强行覆写 JSON
  }
}

/** 提交标签 */
function commitTag(): void {
  addTag(newTag.value);
  newTag.value = '';
}

/** 槽位状态文案 */
function statusText(status: SlotState['status']): string {
  if (status === 'ready') return '待上传';
  if (status === 'uploading') return '上传中';
  if (status === 'done') return '已上传';
  if (status === 'error') return '失败';
  return '';
}

/** 其他文件行的 role 中文名（下拉选项里带，版式不认识 constants） */
function extraRoleLabel(role: string): string {
  return extraRoles.find(item => item.value === role)?.label ?? role;
}
</script>

<template>
  <div class="make" data-mauth-view="default">
    <div class="page-head">
      <div>
        <h1>入库 / 新建</h1>
      </div>
      <div class="make__head-right">
        <div class="make__modes" role="tablist" aria-label="新建类型">
          <button
            class="make__mode"
            :class="{ 'make__mode--on': mode === 'content' }"
            type="button"
            role="tab"
            :aria-selected="mode === 'content'"
            @click="setMode('content')"
          >
            新建内容
          </button>
          <button
            class="make__mode"
            :class="{ 'make__mode--on': mode === 'directory' }"
            type="button"
            role="tab"
            :aria-selected="mode === 'directory'"
            @click="setMode('directory')"
          >
            新建目录
          </button>
        </div>
        <button class="btn btn--ghost btn--sm" type="button" :disabled="busy || dirBusy" @click="resetCurrent">
          {{ mode === 'directory' ? '清空目录表单' : '清空重来' }}
        </button>
      </div>
    </div>

    <p v-if="error" class="error-line">{{ error }}</p>

    <!-- ① 存放路径：框架区，两种模式共用 -->
    <section class="panel make__path">
      <div class="make__path-head">
        <strong>存放路径</strong>
      </div>

      <nav class="make__trail" aria-label="当前路径">
        <button
          class="make__trail-node"
          :class="{ 'make__trail-node--on': !selectedPath.length }"
          type="button"
          @click="chooseRoot"
        >
          根目录
        </button>
        <template v-for="node in selectedPath" :key="node.id">
          <svg class="make__trail-arrow" viewBox="0 0 24 24" aria-hidden="true">
            <path d="m9.5 5 7 7-7 7" />
          </svg>
          <button
            class="make__trail-node"
            :class="{ 'make__trail-node--on': node.id === selectedPath[selectedPath.length - 1]?.id }"
            type="button"
            @click="selectPathNode(node)"
          >
            {{ node.name }}
          </button>
        </template>
        <span v-if="!selectedPath.length" class="faint make__trail-tail">/ 未归类</span>
      </nav>

      <div class="make__path-children">
        <button
          v-for="child in currentChildren"
          :key="child.id"
          class="make__crumb"
          type="button"
          @click="selectPathNode(child)"
        >
          <span>{{ child.name }}</span>
          <span class="make__crumb-arrow" aria-hidden="true">›</span>
        </button>
        <p v-if="!currentChildren.length" class="hint">这一层没有子目录了</p>
      </div>

      <div class="make__path-actions">
        <span class="hint">
          {{ mode === 'directory' ? '新目录将挂到上面高亮的目录' : '内容将存到上面高亮的目录' }}
        </span>
        <button v-if="mode === 'content'" class="btn btn--ghost btn--sm" type="button" @click="quickNewChild">
          ＋ 在此新建子目录
        </button>
      </div>
      <p v-if="collectionError" class="hint">{{ collectionError }}</p>
    </section>

    <!-- ② 新建目录：目录也是内容，选封面 + 填说明 -->
    <section v-if="mode === 'directory'" class="panel make__dir">
      <div class="make__dir-grid">
        <div class="field">
          <label for="vault-dir-name">目录名</label>
          <input
            id="vault-dir-name"
            v-model="dirName"
            class="input"
            maxlength="80"
            placeholder="如：卡片滑动 / 前端布局"
          />
        </div>
        <div class="field">
          <label for="vault-dir-cover">目录封面（图片地址）</label>
          <input
            id="vault-dir-cover"
            v-model="dirCover"
            class="input"
            maxlength="500"
            placeholder="贴图片 URL，留空则用代码生成的流光占位"
          />
          <p class="hint">引用型字段：与条目封面同源；留空库页会用代码生成的动态背景。</p>
        </div>
      </div>
      <div class="field">
        <label for="vault-dir-desc">目录说明</label>
        <textarea
          id="vault-dir-desc"
          v-model="dirDescription"
          class="textarea"
          placeholder="这一层放什么，给其他 AI 和浏览者一句话说明"
        ></textarea>
      </div>
      <p v-if="dirError" class="error-line">{{ dirError }}</p>
      <p v-if="dirDone != null" class="notice-line">
        目录已建好（id {{ dirDone }}），可继续建下一层或切回「新建内容」。
      </p>
      <div class="make__dir-foot">
        <button class="btn btn--primary" type="button" :disabled="dirBusy || !dirName.trim()" @click="createDirectory">
          {{ dirBusy ? '处理中…' : '新建目录' }}
        </button>
        <button class="btn btn--ghost btn--sm" type="button" @click="setMode('content')">切回新建内容</button>
      </div>
    </section>

    <!-- ③ 新建内容 -->
    <template v-else>
      <!-- 基础信息 -->
      <section class="panel make__section">
        <div class="make__section-head">
          <strong>① 基础信息</strong>
          <span class="hint">标题、简介、标签、可见性</span>
        </div>
        <div class="make__base-grid">
          <div class="field">
            <label for="vault-title">标题</label>
            <input id="vault-title" v-model="title" class="input" maxlength="200" placeholder="一眼能认出来的名字" />
          </div>
          <div class="field">
            <label for="vault-summary">一句话介绍</label>
            <input
              id="vault-summary"
              v-model="summary"
              class="input"
              maxlength="300"
              placeholder="这是什么、什么场景用"
            />
          </div>
          <div class="field">
            <label>标签（开放，随手打）</label>
            <div v-if="tags.length" class="make__tags">
              <span v-for="tag in tags" :key="tag" class="tag">
                #{{ tag }}
                <button class="make__tag-x" type="button" :aria-label="`移除 ${tag}`" @click="removeTag(tag)">×</button>
              </span>
            </div>
            <input
              v-model="newTag"
              class="input"
              placeholder="输入后回车添加，如 赛博朋克 / 暗色"
              @keydown.enter.prevent="commitTag"
            />
          </div>
          <div class="field">
            <label>可见性</label>
            <div class="make__radio">
              <label class="make__radio-item" :class="{ 'make__radio-item--on': visibility === 'private' }">
                <input v-model="visibility" type="radio" value="private" />
                私有（只能自己读）
              </label>
              <label class="make__radio-item" :class="{ 'make__radio-item--on': visibility === 'public' }">
                <input v-model="visibility" type="radio" value="public" />
                公开（同库其他人可见）
              </label>
            </div>
          </div>
        </div>
      </section>

      <!-- 内容模板：由服务端模板清单动态下发，决定绑定槽位与表单字段。
           下拉选择支持全部模板（含多模板并存），下方「③ 填充内容」随所选模板切换。 -->
      <section class="panel make__section">
        <div class="make__section-head">
          <strong>② 内容模板</strong>
          <button class="btn btn--ghost btn--sm make__tpl-manage" type="button" @click="goTemplates">管理模板</button>
        </div>
        <div class="field make__tpl-pick">
          <label for="vault-template">选择内容模板</label>
          <select
            id="vault-template"
            class="input"
            :value="selectedTemplateCode"
            :disabled="templatesLoading && !frameworkTemplates.length"
            @change="selectFramework(($event.target as HTMLSelectElement).value)"
          >
            <option v-if="templatesLoading && !frameworkTemplates.length" value="" disabled>正在加载可用模板…</option>
            <option v-for="tpl in frameworkTemplates" :key="tpl.code" :value="tpl.code">
              {{ tpl.name }}（{{ tpl.code }}）
            </option>
          </select>
          <p v-if="framework.description" class="hint">{{ framework.description }}</p>
          <p class="hint make__tpl-count">
            {{ framework.slots.filter(s => s.role !== 'meta' && s.type !== 'markdown').length }} 个文件输入
            <template v-if="framework.slots.some(s => s.type === 'markdown')">
              · {{ framework.slots.filter(s => s.type === 'markdown').length }} 个文本输入
            </template>
            <template v-if="(framework.metaFields ?? []).length"> · {{ framework.metaFields?.length }} 个字段</template>
          </p>
        </div>
      </section>

      <!-- 固定槽位填充 -->
      <section class="panel make__section">
        <div class="make__section-head">
          <strong>③ 填充内容 · {{ framework.name }}</strong>
        </div>

        <!-- 模板/积木自定义的编辑 UI：sandbox iframe，通过 postMessage 回写槽位与 meta -->
        <div v-if="customEditorSrc" class="make__custom-editor">
          <div class="make__custom-editor-head">
            <strong>自定义编辑面板</strong>
            <span class="hint">模板自带的编辑界面</span>
          </div>
          <iframe
            class="make__custom-editor-frame"
            :srcdoc="customEditorSrc"
            sandbox="allow-scripts"
            title="自定义编辑面板"
          ></iframe>
          <p v-if="customEditorError" class="make__custom-editor-error">{{ customEditorError }}</p>
        </div>

        <template v-for="group in blockGroups" :key="group.code">
          <div v-if="group.slots.length" class="slot-group" :class="{ 'slot-group--off': !group.enabled }">
            <div class="slot-group__head">
              <strong><BlockIcon :name="group.icon" /> {{ group.name }}</strong>
              <span class="hint">{{ group.desc }}</span>
              <em v-if="!group.enabled">已停用</em>
            </div>
            <div
              v-for="slot in group.slots"
              :key="slot.key"
              class="slot"
              :class="[
                slotEditorClass(slot),
                {
                  'slot--ready':
                    slot.type === 'markdown' ? Boolean(slotContents[slot.key]?.trim()) : Boolean(slot.fileName),
                  'slot--error': slot.status === 'error'
                }
              ]"
              @dragover.prevent
              @drop.prevent="onSlotDrop(slot.key, $event)"
            >
              <div class="slot__head">
                <span class="slot__label">{{ slot.label }}</span>
                <span v-if="slot.required" class="slot__req">必填</span>
                <span v-else class="slot__opt">选填</span>
                <code class="slot__role">{{ slotBlockLabel(slot) }} · {{ slotUiLabel(slot) }}</code>
              </div>
              <p class="slot__hint">{{ slot.hint }}</p>

              <div class="slot__body" :class="{ 'slot__body--md': slot.type === 'markdown' }">
                <template v-if="slot.type === 'markdown'">
                  <textarea
                    class="textarea slot__markdown"
                    :value="slotContents[slot.key] || ''"
                    :placeholder="slotTextareaPlaceholder(slot)"
                    :rows="slotTextareaRows(slot)"
                    @input="patchSlotContent(slot.key, ($event.target as HTMLTextAreaElement).value)"
                  ></textarea>
                </template>
                <template v-else-if="slot.role === 'meta'">
                  <span v-if="slot.ui === 'spec'" class="slot__meta-tip">
                    规格图积木：不传文件，在下方「专属字段」填写 canvas / grid / ratios / place / rel / collapse /
                    assert，保存后自动渲染
                  </span>
                  <span v-else class="slot__meta-tip">在下方「专属字段」里填写，不是文件</span>
                </template>
                <template v-else>
                  <div class="slot__picker-row">
                    <button class="btn btn--sm" type="button" :disabled="busy" @click="triggerSlot(slot.key)">
                      {{
                        slotFileRows(slot).length
                          ? slotIsMultiple(slot)
                            ? '继续添加'
                            : '重新选择'
                          : `选择${slotPickerLabel(slot)}`
                      }}
                    </button>
                    <button
                      v-if="slotIsMultiple(slot)"
                      class="btn btn--ghost btn--sm"
                      type="button"
                      :disabled="busy"
                      @click="toggleAddFrom(slot.key)"
                    >
                      {{ addFromSlotKey === slot.key ? '收起' : '从其他文件添加' }}
                    </button>
                    <span class="slot__format"
                      >格式 {{ slot.accept || '文本' }}<template v-if="slotIsMultiple(slot)"> · 可多选</template></span
                    >
                  </div>
                  <div v-if="slotFileRows(slot).length" class="slot__filechips">
                    <span v-for="row in slotFileRows(slot)" :key="row.index" class="slot__filechip" :title="row.name">
                      {{ row.name }} <em>{{ row.sizeText }}</em>
                      <button
                        class="slot__filechip-x"
                        type="button"
                        :disabled="busy"
                        :aria-label="`移除 ${row.name}`"
                        @click="removeSlotFileAt(slot.key, row.index)"
                      >
                        ×
                      </button>
                    </span>
                  </div>
                  <span v-else class="faint">拖文件到这里，或点选择</span>
                  <span v-if="statusText(slot.status)" class="slot__status">{{ statusText(slot.status) }}</span>
                  <button
                    v-if="!slotIsMultiple(slot) && slot.fileName"
                    class="btn btn--ghost btn--sm"
                    type="button"
                    :disabled="busy"
                    @click="clearSlotFile(slot.key)"
                  >
                    清除
                  </button>
                  <div v-if="slotIsMultiple(slot) && addFromSlotKey === slot.key" class="slot__addpanel">
                    <p v-if="!addableForSlot.length" class="faint">
                      暂无其它文件可添加：先在其它槽位或「其他文件」里选文件。
                    </p>
                    <div v-for="item in addableForSlot" :key="item.id" class="slot__addrow">
                      <span class="slot__addlabel">{{ item.label }}</span>
                      <span class="slot__addname" :title="item.name">{{ item.name }}</span>
                      <em>{{ item.sizeText }}</em>
                      <button
                        class="btn btn--ghost btn--sm"
                        type="button"
                        :disabled="busy"
                        @click="addFromFile(slot.key, item)"
                      >
                        加入
                      </button>
                    </div>
                  </div>
                  <input
                    :ref="el => setSlotInput(slot.key, el)"
                    class="slot__input"
                    type="file"
                    :accept="slot.accept"
                    :multiple="slotIsMultiple(slot)"
                    @change="onSlotChange(slot.key, $event)"
                  />
                </template>
              </div>

              <div v-if="slot.status === 'uploading' || slot.status === 'error'" class="slot__bar">
                <div class="bar">
                  <div
                    class="bar__fill"
                    :class="{ 'bar__fill--error': slot.status === 'error' }"
                    :style="{ width: slot.status === 'error' ? '100%' : `${Math.max(2, slot.progress)}%` }"
                  ></div>
                </div>
                <span class="faint">{{ slot.status === 'error' ? '失败' : `${slot.progress}%` }}</span>
              </div>
              <p v-if="slot.error" class="slot__err">{{ slot.error }}</p>
            </div>
          </div>
        </template>

        <!-- 规格速览：4 个指标（数据存 meta.specbar）；积木停用/删除则整段消失 -->
        <div v-if="blockUsable('layout-specbar')" class="slot-group">
          <div class="slot-group__head">
            <strong><BlockIcon name="bar-chart" /> 规格速览</strong>
            <span class="hint">4 个关键指标；留空时自动从画布 / 栅格字段派生</span>
          </div>
          <div class="specbar-grid">
            <label v-for="(metric, idx) in specbarMetrics" :key="idx" class="specbar-item">
              <span>{{ metric.label }}</span>
              <input
                class="input"
                :value="metric.value"
                placeholder="填一个值"
                @input="updateSpecbarMetric(idx, { value: ($event.target as HTMLInputElement).value })"
              />
            </label>
          </div>
        </div>

        <!-- 复刻提示词（数据存 meta.prompt）；积木停用/删除则整段消失 -->
        <div v-if="blockUsable('layout-prompt')" class="slot-group">
          <div class="slot-group__head">
            <strong><BlockIcon name="pen" /> 复刻提示词</strong>
            <span class="hint">这条内容的复刻提示词，供其他 AI 读取复刻</span>
          </div>
          <textarea
            class="textarea"
            rows="4"
            :value="promptText"
            placeholder="写一段能复刻这条内容的提示词…"
            @input="updatePromptText(($event.target as HTMLTextAreaElement).value)"
          ></textarea>
        </div>

        <p v-if="missingSlots.length" class="notice-line">还缺必填内容：{{ missingSlots.join('、') }}</p>

        <!-- 其他文件：框架槽位之外的自由上传（role 可选，一次可多选，随本条一起提交）；积木停用/删除则整段消失 -->
        <div v-if="blockUsable('layout-files')" class="extra">
          <div class="extra__head">
            <div class="extra__intro">
              <strong class="extra__title"><BlockIcon name="paperclip" /> 其他文件</strong>
              <span class="hint">框架没覆盖到的资料在这里补：role 可选预设或自定义（如三视图），一次可多选</span>
            </div>
            <div class="extra__pick">
              <datalist id="make-role-options">
                <option v-for="roleOpt in extraRoles" :key="roleOpt.value" :value="roleOpt.value">
                  {{ roleOpt.label }}
                </option>
              </datalist>
              <input
                v-model="extraRole"
                class="input extra__role"
                list="make-role-options"
                maxlength="32"
                placeholder="选预设或填自定义（如 三视图）"
                aria-label="文件 role"
              />
              <button class="btn btn--sm" type="button" :disabled="busy" @click="triggerExtra">选择文件</button>
            </div>
          </div>

          <p v-if="!extraFiles.length" class="hint extra__empty">
            还没有额外文件 —— 上面的固定槽位不够用时，从这里按 role 补传。
          </p>

          <div
            v-for="row in extraFiles"
            :key="row.id"
            class="extra__row"
            :class="{ 'extra__row--error': row.status === 'error' }"
          >
            <code class="extra__role-tag">{{ extraRoleLabel(row.role) }}</code>
            <span class="extra__file" :title="row.fileName">{{ row.fileName }}</span>
            <span class="faint">· {{ row.sizeText }}</span>
            <span class="slot__status">{{ statusText(row.status) }}</span>
            <div v-if="row.status === 'uploading' || row.status === 'error'" class="bar extra__bar">
              <div
                class="bar__fill"
                :class="{ 'bar__fill--error': row.status === 'error' }"
                :style="{ width: row.status === 'error' ? '100%' : `${Math.max(2, row.progress)}%` }"
              ></div>
            </div>
            <span v-if="row.status === 'uploading'" class="faint">{{ row.progress }}%</span>
            <button class="btn btn--ghost btn--sm" type="button" :disabled="busy" @click="removeExtraFile(row.id)">
              移除
            </button>
            <p v-if="row.error" class="slot__err">{{ row.error }}</p>
          </div>

          <input ref="extraInput" class="slot__input" type="file" multiple @change="onExtraChange" />
        </div>
      </section>

      <!-- 专属字段与 AI 提示词 -->
      <section class="panel make__section">
        <div class="make__section-head">
          <strong>④ 专属字段与 AI 提示词</strong>
        </div>

        <div v-if="blockUsable('layout-meta') && metaFields.length" class="make__dyn-grid">
          <div v-for="field in metaFields" :key="field.key" class="field">
            <label :for="`vault-dyn-${field.key}`">
              {{ field.label }} <code class="make__ai-role">{{ field.key }}</code>
            </label>
            <input
              v-if="field.type === 'string' || field.type === 'color'"
              :id="`vault-dyn-${field.key}`"
              :type="field.type === 'color' ? 'color' : 'text'"
              class="input"
              :value="String(metaFieldValues[field.key] ?? '')"
              :placeholder="field.placeholder || ''"
              @input="updateMetaField(field.key, ($event.target as HTMLInputElement).value)"
            />
            <input
              v-else-if="field.type === 'number'"
              :id="`vault-dyn-${field.key}`"
              type="number"
              class="input"
              :value="metaFieldValues[field.key] ?? ''"
              :placeholder="field.placeholder || ''"
              @input="
                updateMetaField(
                  field.key,
                  ($event.target as HTMLInputElement).value === ''
                    ? undefined
                    : Number(($event.target as HTMLInputElement).value)
                )
              "
            />
            <label v-else-if="field.type === 'boolean'" class="make__dyn-check">
              <input
                :id="`vault-dyn-${field.key}`"
                type="checkbox"
                :checked="Boolean(metaFieldValues[field.key])"
                @change="updateMetaField(field.key, ($event.target as HTMLInputElement).checked)"
              />
              <span>{{ field.hint || '启用' }}</span>
            </label>
            <select
              v-else-if="field.type === 'enum'"
              :id="`vault-dyn-${field.key}`"
              class="input"
              :value="String(metaFieldValues[field.key] ?? '')"
              @change="updateMetaField(field.key, ($event.target as HTMLSelectElement).value)"
            >
              <option value="">请选择</option>
              <option v-for="opt in field.values ?? []" :key="opt" :value="opt">{{ opt }}</option>
            </select>
            <input
              v-else-if="field.type === 'array'"
              :id="`vault-dyn-${field.key}`"
              type="text"
              class="input"
              :value="arrayFieldText(metaFieldValues[field.key])"
              :placeholder="field.placeholder || '用逗号分隔多个值'"
              @input="onArrayFieldInput(field.key, ($event.target as HTMLInputElement).value)"
            />
            <textarea
              v-else
              :id="`vault-dyn-${field.key}`"
              class="textarea"
              rows="3"
              :value="objectFieldText(metaFieldValues[field.key])"
              :placeholder="field.placeholder || '合法 JSON'"
              @input="onObjectFieldInput(field.key, ($event.target as HTMLTextAreaElement).value)"
            ></textarea>
            <span v-if="field.hint && field.type !== 'boolean'" class="hint">{{ field.hint }}</span>
          </div>
        </div>

        <div class="field">
          <label for="vault-meta">专属字段（JSON，可选 · 底层 kind: {{ kind }}）</label>
          <textarea
            id="vault-meta"
            v-model="metaText"
            class="textarea"
            placeholder='{ "vars": { "title": { "type": "string", "label": "主标题" } } }'
          ></textarea>
        </div>

        <div class="field">
          <label>交给其他 AI 生成的内容（{{ framework.name }}）</label>
          <ul class="make__ai-list">
            <li v-for="slot in framework.slots" :key="slot.key">
              <code>{{ slot.label }}</code>
              <span v-if="slot.type === 'markdown'" class="make__ai-role">Markdown 原文</span>
              <span v-else-if="slot.role !== 'meta'" class="make__ai-role">role {{ slot.role }}</span>
              <span v-else class="make__ai-role">专属字段</span>
              — {{ slot.hint }}
            </li>
          </ul>
          <div class="make__ai-actions">
            <button class="btn btn--sm" type="button" @click="copyKindPrompt">
              {{ kindPromptCopied ? '已复制' : '复制该框架 AI 提示词' }}
            </button>
            <button class="btn btn--ghost btn--sm" type="button" @click="fillMetaTemplate">填入 meta 模板</button>
          </div>
          <details class="make__ai-detail">
            <summary>查看 / 手动复制完整提示词</summary>
            <textarea class="textarea make__ai-text" readonly :value="kindPromptText"></textarea>
          </details>
          <p class="hint">HTML 直接传那个 .html 文件（不打包、不贴正文）， role 选「源码」；封面槽位只收图片。</p>
        </div>

        <p v-for="item in warnings" :key="item" class="notice-line">{{ item }}</p>
      </section>

      <!-- 统一提交条 -->
      <footer class="panel make__bar">
        <div class="make__bar-left">
          <span class="make__phase">{{ phase }}</span>
          <div class="bar make__bar-track">
            <div class="bar__fill" :style="{ width: `${overallPercent}%` }"></div>
          </div>
          <span class="faint">{{ overallPercent }}%</span>
        </div>

        <div class="make__bar-right">
          <button v-if="publicId" class="btn btn--sm" type="button" @click="openItem">打开条目</button>
          <button v-if="publicId" class="btn btn--ghost btn--sm" type="button" @click="resetForm">再建一条</button>
          <button v-if="publicId" class="btn btn--sm" type="button" :disabled="!busy" @click="retryFailed">
            重试失败项
          </button>
          <button class="btn btn--primary" type="button" :disabled="!canSubmit" @click="submit">
            {{ busy ? '处理中…' : publicId ? '再次上传' : '开始上传' }}
          </button>
        </div>
      </footer>
    </template>
  </div>
</template>

<style scoped src="./styles/index.css"></style>

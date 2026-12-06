<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

import { computed, defineAsyncComponent, onMounted, onUnmounted, ref } from 'vue';
import { FileText, Pencil, Plus, Search, Send, Trash2, X } from 'lucide-vue-next';
import type { NoticeTemplate, NoticeTemplateFormat } from '@/api/notice-center';
import { useNoticeConfig } from '@/composables/useNoticeConfig';
import { useToastStore } from '@/stores/toast';
import { useConfirmStore } from '@/stores/confirm';
import { useAuthStore } from '@/stores/auth';
import {
  createNoticeTemplate,
  removeNoticeTemplate,
  updateNoticeTemplate,
  reviewNoticeTemplate
} from '@/api/notice-center';

/**
 * 模板编辑器按需加载
 *
 * 它连带 CodeMirror 全家桶（`@codemirror/*` + `vue-codemirror`，gzip 约 260KB），
 * 静态引入会沿 模板管理 → 通知中心 这条链把整包塞进本页首屏 chunk；
 * 而编辑器只在 `模板弹窗（templateDialog）` 打开时渲染，首屏不该为它付费。
 */
const NoticeTemplateEditor = defineAsyncComponent(
  () => import('./NoticeTemplateEditor.vue')
);

const toast = useToastStore();
const confirm = useConfirmStore();
const auth = useAuthStore();
const canTemplateRead = computed(() => auth.hasPermission('notice:template:read'));
const canTemplateWrite = computed(() => auth.hasPermission('notice:template:write'));

const {
  channels, events, templates, variableCatalog,
  TEMPLATE_STATUS_META,
  loadTemplates: _loadTemplates, loadChannels, loadEvents, loadVariables
} = useNoticeConfig();

const templateStatusFilter = ref('');
const templateLanguageFilter = ref('');
const templateKeyword = ref('');
let searchTimer: ReturnType<typeof setTimeout> | null = null;
const templateDialog = ref(false);
const editingTemplate = ref<NoticeTemplate | null>(null);
const selectedTemplateId = ref<number | null>(null);

const templateLanguageOptions = computed(() => {
  const set = new Set(['zh-CN', 'en-US']);
  for (const item of templates.value) if (item.language) set.add(item.language);
  return [...set].sort();
});

const selectedTemplate = computed(() =>
  templates.value.find(tpl => tpl.id === selectedTemplateId.value) || null
);

function syncSelection(): void {
  if (!templates.value.some(tpl => tpl.id === selectedTemplateId.value)) {
    selectedTemplateId.value = templates.value[0]?.id ?? null;
  }
}

function refreshList(): void {
  void _loadTemplates({
    status: canTemplateRead.value || canTemplateWrite.value ? (templateStatusFilter.value as any) || undefined : 'published',
    language: templateLanguageFilter.value || undefined,
    keyword: templateKeyword.value.trim() || undefined
  }).then(syncSelection);
}

/** 300ms 防抖：连续输入只在停手后拉一次，避免每敲一个字就打接口 */
function onKeywordInput(): void {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => refreshList(), 300);
}

function clearKeyword(): void {
  templateKeyword.value = '';
  if (searchTimer) clearTimeout(searchTimer);
  refreshList();
}

onUnmounted(() => {
  if (searchTimer) clearTimeout(searchTimer);
});

function templateFormat(tpl: NoticeTemplate): NoticeTemplateFormat {
  return tpl.format === 'markdown' ? 'markdown' : 'text';
}

function openCreateTemplate(): void {
  if (events.value.length === 0) void loadEvents();
  if (!variableCatalog.value) void loadVariables();
  editingTemplate.value = null;
  templateDialog.value = true;
}

function openEditTemplate(tpl: NoticeTemplate): void {
  editingTemplate.value = tpl;
  templateDialog.value = true;
}

async function onTemplateSaved(payload: any): Promise<void> {
  const id = editingTemplate.value?.id;
  try {
    if (id) {
      await updateNoticeTemplate(id, payload);
      toast.push('模板已保存');
    } else {
      await createNoticeTemplate(payload);
      toast.push('模板已创建');
    }
    templateDialog.value = false;
    refreshList();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : t('保存失败'));
  }
}

async function removeTemplate(tpl: NoticeTemplate): Promise<void> {
  const ok = await confirm.ask({
    title: t('删除模板'),
    message: `确认删除模板「${tpl.name}」？删除后该事件会回落到兜底正文。`,
    confirmText: t('删除'),
    danger: true
  });
  if (!ok) return;
  try {
    await removeNoticeTemplate(tpl.id);
    toast.push('已删除');
    refreshList();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : t('删除失败'));
  }
}

async function submitTemplate(tpl: NoticeTemplate): Promise<void> {
  const ok = await confirm.ask({
    title: t('申请共享发布'),
    message: `模板「${tpl.name}」发布后可供普通发送者选择，并可配置到自动路由。当前草稿仍可由模板管理员手动发送。`,
    confirmText: t('申请发布')
  });
  if (!ok) return;
  try {
    await reviewNoticeTemplate(tpl.id, 'submit');
    toast.push('已申请共享发布，等待审批人审核');
    refreshList();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : t('提交审批失败'), 'danger');
  }
}

onMounted(() => {
  if (canTemplateWrite.value || auth.hasPermission('notice:send') || auth.hasPermission('notice:config:read')) void loadChannels();
  if (templates.value.length === 0) refreshList();
  else syncSelection();
  if (canTemplateWrite.value && variableCatalog.value === null) void loadVariables();
});

defineExpose({ refresh: refreshList });
</script>

<template>
  <section class="panel">
    <header class="panel__head">
      <span class="panel__title">{{ t('模板') }}</span>
      <div class="filterbar__actions">
        <div class="tmpl-search">
          <Search :size="14" class="tmpl-search__icon" aria-hidden="true" />
          <input
            v-model="templateKeyword"
            class="input tmpl-search__input"
            type="text"
            :placeholder="t('搜索名称 / 主题 / 正文')"
            :aria-label="t('搜索模板')"
            @input="onKeywordInput"
          />
          <button
            v-if="templateKeyword"
            class="tmpl-search__clear"
            type="button"
            :aria-label="t('清空搜索')"
            @click="clearKeyword"
          ><X :size="13" /></button>
        </div>
        <select v-if="canTemplateRead || canTemplateWrite" v-model="templateStatusFilter" class="select notice-filter" :aria-label="t('按审批状态筛选')" @change="refreshList">
          <option value="">{{ t('全部状态') }}</option>
          <option value="draft">{{ t('草稿') }}</option>
          <option value="pending">{{ t('待审批') }}</option>
          <option value="published">{{ t('已发布') }}</option>
          <option value="rejected">{{ t('已驳回') }}</option>
        </select>
        <select v-model="templateLanguageFilter" class="select notice-filter" :aria-label="t('按语言筛选')" @change="refreshList">
          <option value="">{{ t('全部语言') }}</option>
          <option v-for="lang in templateLanguageOptions" :key="lang" :value="lang">{{ lang }}</option>
        </select>
        <button v-if="canTemplateWrite" class="btn btn--primary btn--sm" type="button" @click="openCreateTemplate">
          <Plus :size="15" /> {{ t('新建模板') }}
        </button>
      </div>
    </header>

    <div class="tmpl-workspace">
      <!-- 左列：模板列表，点选即在右侧查看 -->
      <div class="tmpl-list">
        <button
          v-for="tpl in templates"
          :key="tpl.id"
          type="button"
          :class="['tmpl-card', selectedTemplateId === tpl.id && 'is-active']"
          @click="selectedTemplateId = tpl.id"
        >
          <span class="tmpl-card__top">
            <strong class="tmpl-card__name">{{ tpl.name }}</strong>
            <span :class="['tag', templateFormat(tpl) === 'markdown' ? 'tag--info' : 'tag--off', 'tmpl-card__format']">
              {{ templateFormat(tpl) === 'markdown' ? 'Markdown' : t('纯文本') }}
            </span>
          </span>
          <span class="tmpl-card__meta">
            <span class="tag tag--off">{{ tpl.language || 'zh-CN' }}</span>
            <span :class="['tag', TEMPLATE_STATUS_META[tpl.status || 'draft'].tag]">
              {{ TEMPLATE_STATUS_META[tpl.status || 'draft'].label }}
            </span>
            <span class="tmpl-card__editor" :title="tpl.editorEmail || tpl.editorUid || ''">{{ tpl.editorEmail || tpl.editorName || t('未编辑') }}</span>
            <span class="tmpl-card__version">v{{ tpl.version || 1 }}</span>
          </span>
          <span class="tmpl-card__vars">{{ (tpl.variables || []).length ? `${(tpl.variables || []).length} 个变量` : t('无变量') }}</span>
        </button>
        <p v-if="templates.length === 0" class="tmpl-list__empty">
          <template v-if="templateKeyword">没有匹配「{{ templateKeyword }}」的模板，换个关键词或清空搜索。</template>
          <template v-else>还没有模板，点击右上角「新建模板」创建。</template>
        </p>
      </div>

      <!-- 右列：模板详情（主题 / 正文 / 变量 / 操作） -->
      <div class="tmpl-detail">
        <template v-if="selectedTemplate">
          <header class="tmpl-detail__head">
            <div class="tmpl-detail__heading">
              <h3 class="tmpl-detail__title">{{ selectedTemplate.name }}</h3>
              <p class="tmpl-detail__sub">
                {{ selectedTemplate.language || 'zh-CN' }} · v{{ selectedTemplate.version || 1 }} ·
                {{ templateFormat(selectedTemplate) === 'markdown' ? 'Markdown' : '纯文本' }}
              </p>
            </div>
            <span :class="['tag', TEMPLATE_STATUS_META[selectedTemplate.status || 'draft'].tag]">
              {{ TEMPLATE_STATUS_META[selectedTemplate.status || 'draft'].label }}
            </span>
          </header>
          <div class="tmpl-detail__body">
            <p class="tmpl-detail__editor" :title="selectedTemplate.editorEmail || selectedTemplate.editorUid || ''">
              编辑人：{{ selectedTemplate.editorEmail || selectedTemplate.editorName || '—' }}{{ selectedTemplate.editorEmail && selectedTemplate.editorName ? ` (${selectedTemplate.editorName})` : '' }}
            </p>
            <section class="tmpl-detail__section">
              <header>邮件主题</header>
              <p class="tmpl-detail__subject">{{ selectedTemplate.subject || '（未设置主题）' }}</p>
            </section>
            <section class="tmpl-detail__section">
              <header>正文预览</header>
              <pre class="tmpl-detail__text">{{ selectedTemplate.body || '（暂无正文）' }}</pre>
            </section>
            <section class="tmpl-detail__section">
              <header>模板变量（{{ (selectedTemplate.variables || []).length }}）</header>
              <div v-if="(selectedTemplate.variables || []).length" class="tmpl-detail__vars">
                <code v-for="v in selectedTemplate.variables" :key="v">{{ v }}</code>
              </div>
              <p v-else class="tmpl-detail__muted">该模板未声明变量。</p>
            </section>
            <p v-if="selectedTemplate.reviewNote" class="tmpl-detail__note">审批意见：{{ selectedTemplate.reviewNote }}</p>
          </div>
          <footer class="tmpl-detail__foot">
            <button v-if="canTemplateWrite && selectedTemplate.status !== 'pending'"
              class="btn" type="button" @click="openEditTemplate(selectedTemplate)">
              <Pencil :size="14" /> 编辑模板
            </button>
            <button v-if="canTemplateWrite && (selectedTemplate.status === 'draft' || selectedTemplate.status === 'rejected')"
              class="btn btn--primary" type="button" @click="submitTemplate(selectedTemplate)">
              <Send :size="14" /> 申请共享发布
            </button>
            <button v-if="canTemplateWrite && selectedTemplate.status !== 'pending'"
              class="btn btn--ghost notice-danger" type="button" @click="removeTemplate(selectedTemplate)">
              <Trash2 :size="14" /> 删除
            </button>
          </footer>
        </template>
        <div v-else class="tmpl-detail__empty">
          <FileText :size="28" aria-hidden="true" />
          <p>选择左侧模板查看内容</p>
        </div>
      </div>
    </div>

    <NoticeTemplateEditor
      v-if="templateDialog"
      :template="editingTemplate"
      :channels="channels"
      :events="events"
      :event-catalog="events"
      :variable-catalog="variableCatalog"
      @close="templateDialog = false"
      @saved="onTemplateSaved"
      @refreshed="refreshList"
    />
  </section>
</template>

<style scoped>
.tmpl-workspace {
  display: grid;
  grid-template-columns: minmax(240px, 320px) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
  padding: 14px 18px 18px;
}

.tmpl-list { display: grid; gap: 8px; min-width: 0; }
.tmpl-card {
  display: grid; gap: 7px; width: 100%; padding: 12px 13px;
  border: 1px solid var(--mauth-border); border-radius: 13px;
  background: color-mix(in srgb, var(--mauth-surface) 82%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--mauth-plate-ink) 14%, transparent), var(--e1);
  text-align: left; cursor: pointer; font: inherit; color: var(--mauth-text);
  transition: border-color .16s var(--ease), background .16s var(--ease), box-shadow .16s var(--ease);
}
.tmpl-card:hover { border-color: color-mix(in srgb, var(--mauth-primary) 45%, var(--mauth-border)); }
.tmpl-card:focus-visible { outline: 2px solid var(--mauth-primary); outline-offset: 2px; }
.tmpl-card.is-active {
  border-color: var(--mauth-primary);
  background: linear-gradient(135deg, color-mix(in srgb, var(--mauth-primary) 8%, transparent), color-mix(in srgb, var(--mauth-surface) 90%, transparent));
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--mauth-plate-ink) 18%, transparent), var(--e2);
}
.tmpl-card__top { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.tmpl-card__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; }
.tmpl-card__format { flex: 0 0 auto; }
.tmpl-card__meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.tmpl-card__editor {
  min-width: 0; max-width: 92px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--mauth-text-mid); font-size: 11px;
}
.tmpl-card__version { margin-left: auto; color: var(--mauth-text-faint); font-family: var(--font-mono); font-size: 11px; }
.tmpl-card__vars { color: var(--mauth-text-faint); font-size: 11px; }
.tmpl-list__empty {
  margin: 0; padding: 24px 12px; border: 1px dashed var(--mauth-border); border-radius: 13px;
  color: var(--mauth-text-faint); font-size: 12px; text-align: center;
}

.tmpl-detail {
  display: flex; flex-direction: column; min-height: 420px;
  border: 1px solid color-mix(in srgb, var(--mauth-plate-ink) 12%, var(--mauth-border)); border-radius: 16px;
  background:
    radial-gradient(120% 55% at 100% 0%, color-mix(in srgb, var(--mauth-primary) 7%, transparent), transparent 62%),
    color-mix(in srgb, var(--mauth-surface) 88%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--mauth-plate-ink) 14%, transparent), var(--e2);
  overflow: hidden;
}
.tmpl-detail__head {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  padding: 17px 20px 14px; border-bottom: 1px solid var(--mauth-border);
}
.tmpl-detail__heading { min-width: 0; }
.tmpl-detail__title { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 16px; font-weight: 650; }
.tmpl-detail__sub { margin: 4px 0 0; color: var(--mauth-text-soft); font-size: 11.5px; }
.tmpl-detail__body { flex: 1; display: grid; gap: 16px; align-content: start; padding: 18px 20px; }
.tmpl-detail__editor {
  margin: 0; color: var(--mauth-text-mid); font-size: 11.5px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.tmpl-detail__section > header { margin-bottom: 7px; color: var(--mauth-text-soft); font-size: 12px; font-weight: 600; }
.tmpl-detail__subject { margin: 0; font-size: 13px; font-weight: 550; }
.tmpl-detail__text {
  margin: 0; padding: 12px 13px; max-height: 260px; overflow: auto;
  border: 1px solid var(--mauth-border); border-radius: 11px;
  background: color-mix(in srgb, var(--mauth-surface-2) 42%, transparent);
  font-family: var(--font-mono); font-size: 11.5px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere;
}
.tmpl-detail__vars { display: flex; flex-wrap: wrap; gap: 6px; }
.tmpl-detail__vars code {
  padding: 3px 8px; border: 1px solid var(--mauth-border); border-radius: 7px;
  background: color-mix(in srgb, var(--mauth-primary) 6%, transparent);
  color: var(--mauth-primary); font-family: var(--font-mono); font-size: 11px;
}
.tmpl-detail__muted { margin: 0; color: var(--mauth-text-faint); font-size: 11.5px; }
.tmpl-detail__note {
  margin: 0; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--mauth-warning, #996600) 35%, transparent);
  border-radius: 10px; background: color-mix(in srgb, var(--mauth-warning, #996600) 8%, transparent);
  color: var(--mauth-warning, #996600); font-size: 11.5px; line-height: 1.5;
}
.tmpl-detail__foot {
  display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px;
  padding: 14px 20px; border-top: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-surface-2) 45%, transparent);
}
.tmpl-detail__empty {
  flex: 1; display: grid; place-content: center; justify-items: center; gap: 10px;
  color: var(--mauth-text-faint); font-size: 12px;
}

/* 头部操作区：标题与筛选组可换行；筛选框不继承全局 width:100%，否则撑满容器把按钮挤出右边界 */
.panel__head { flex-wrap: wrap; row-gap: 8px; }
.panel__head > .filterbar__actions { flex: 0 1 auto; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.panel__head > .filterbar__actions .select {
  flex: 0 0 auto;
  width: auto;            /* 🔴 覆盖全局 .select { width: 100% } */
  min-width: 104px;
  max-width: 160px;
}
.panel__head > .filterbar__actions .btn {
  flex: 0 0 auto;
  min-width: max-content;
  padding: 0 14px;
  white-space: nowrap;
  border-radius: 999px;
}
/* 搜索框固定宽度，避免继承全局 input 宽度把「新建模板」按钮挤出容器 */
.tmpl-search { position: relative; display: inline-flex; align-items: center; flex: 0 0 auto; width: 196px; }
.tmpl-search__icon { position: absolute; left: 9px; color: var(--mauth-text-faint); pointer-events: none; }
.tmpl-search__input { width: 100%; padding-left: 29px; padding-right: 26px; font-size: 12px; }
.tmpl-search__clear {
  position: absolute; right: 4px;
  display: inline-grid; place-items: center;
  width: 20px; height: 20px; padding: 0;
  border: 0; border-radius: 50%;
  background: transparent; color: var(--mauth-text-faint); cursor: pointer;
}
.tmpl-search__clear:hover {
  color: var(--mauth-text);
  background: color-mix(in srgb, var(--mauth-border) 45%, transparent);
}

@media (max-width: 900px) {
  .tmpl-workspace { grid-template-columns: 1fr; padding: 12px; }
  .tmpl-detail { min-height: 360px; }
}
</style>

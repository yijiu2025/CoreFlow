<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { FileText, Pencil, Plus, Send, Trash2 } from 'lucide-vue-next';
import type { NoticeTemplate, NoticeTemplateFormat } from '@/api/notice-center';
import { useNoticeConfig } from '@/composables/useNoticeConfig';
import { useToastStore } from '@/stores/toast';
import { useConfirmStore } from '@/stores/confirm';
import { useAuthStore } from '@/stores/auth';
import NoticeTemplateEditor from './NoticeTemplateEditor.vue';
import {
  createNoticeTemplate,
  removeNoticeTemplate,
  updateNoticeTemplate,
  reviewNoticeTemplate
} from '@/api/notice-center';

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

const templateFilter = ref('');
const templateStatusFilter = ref('');
const templateLanguageFilter = ref('');
const templateDialog = ref(false);
const editingTemplate = ref<NoticeTemplate | null>(null);

const templateLanguageOptions = computed(() => {
  const set = new Set(['zh-CN', 'en-US']);
  for (const item of templates.value) if (item.language) set.add(item.language);
  return [...set].sort();
});

function refreshList(): void {
  void _loadTemplates({
    channel: templateFilter.value || undefined,
    status: canTemplateRead.value || canTemplateWrite.value ? (templateStatusFilter.value as any) || undefined : 'published',
    language: templateLanguageFilter.value || undefined
  });
}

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
    toast.push(err instanceof Error ? err.message : '保存失败');
  }
}

async function removeTemplate(tpl: NoticeTemplate): Promise<void> {
  const ok = await confirm.ask({
    title: '删除模板',
    message: `确认删除模板「${tpl.name}」？删除后该事件会回落到兜底正文。`,
    confirmText: '删除',
    danger: true
  });
  if (!ok) return;
  try {
    await removeNoticeTemplate(tpl.id);
    toast.push('已删除');
    refreshList();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '删除失败');
  }
}

async function submitTemplate(tpl: NoticeTemplate): Promise<void> {
  const ok = await confirm.ask({
    title: '申请共享发布',
    message: `模板「${tpl.name}」发布后可供普通发送者选择，并可配置到自动路由。当前草稿仍可由模板管理员手动发送。`,
    confirmText: '申请发布'
  });
  if (!ok) return;
  try {
    await reviewNoticeTemplate(tpl.id, 'submit');
    toast.push('已申请共享发布，等待审批人审核');
    refreshList();
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '提交审批失败', 'danger');
  }
}

onMounted(() => {
  if (canTemplateWrite.value || auth.hasPermission('notice:send') || auth.hasPermission('notice:config:read')) void loadChannels();
  if (templates.value.length === 0) refreshList();
  if (canTemplateWrite.value && variableCatalog.value === null) void loadVariables();
});

defineExpose({ refresh: refreshList });
</script>

<template>
  <section class="panel">
    <header class="panel__head">
      <span class="panel__title">模板</span>
      <span class="notice-note">
        草稿可用于手动发送；提交发布审批后才可共享给普通发送者并参与自动匹配
      </span>
      <div class="filterbar__actions">
        <select v-model="templateFilter" class="select notice-filter" @change="refreshList">
          <option value="">全部渠道</option>
          <option v-for="channel in channels" :key="channel.id" :value="channel.id">{{ channel.label }}</option>
        </select>
        <select v-if="canTemplateRead || canTemplateWrite" v-model="templateStatusFilter" class="select notice-filter" aria-label="按审批状态筛选" @change="refreshList">
          <option value="">全部状态</option>
          <option value="draft">草稿</option>
          <option value="pending">待审批</option>
          <option value="published">已发布</option>
          <option value="rejected">已驳回</option>
        </select>
        <select v-model="templateLanguageFilter" class="select notice-filter" aria-label="按语言筛选" @change="refreshList">
          <option value="">全部语言</option>
          <option v-for="lang in templateLanguageOptions" :key="lang" :value="lang">{{ lang }}</option>
        </select>
        <button v-if="canTemplateWrite" class="btn btn--primary btn--sm" type="button" @click="openCreateTemplate">
          <Plus :size="15" /> 新建模板
        </button>
      </div>
    </header>

    <div class="table-wrap">
      <table class="table table--plain-head">
        <colgroup>
          <col style="width: 30%" />
          <col style="width: 10%" />
          <col style="width: 14%" />
          <col style="width: 10%" />
          <col style="width: 20%" />
          <col style="width: 16%" />
        </colgroup>
        <thead>
          <tr>
            <th>名称</th>
            <th>语言</th>
            <th>状态</th>
            <th>版本</th>
            <th>变量</th>
            <th class="col-actions">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="tpl in templates" :key="tpl.id">
            <td class="notice-tpl-name-cell" :title="tpl.name">
              <span class="notice-tpl-name">{{ tpl.name }}</span>
              <span :class="['tag', templateFormat(tpl) === 'markdown' ? 'tag--info' : 'tag--off', 'notice-tpl-format']">
                {{ templateFormat(tpl) === 'markdown' ? 'Markdown' : '纯文本' }}
              </span>
            </td>
            <td><span class="tag tag--off notice-tpl-lang">{{ tpl.language || 'zh-CN' }}</span></td>
            <td>
              <div class="notice-tpl-status">
              <span :class="['tag', TEMPLATE_STATUS_META[tpl.status || 'draft'].tag]">
                {{ TEMPLATE_STATUS_META[tpl.status || 'draft'].label }}
              </span>
              <span v-if="tpl.status === 'published'" :class="['tag', tpl.enabled ? 'tag--ok' : 'tag--off']">
                {{ tpl.enabled ? '启用' : '停用' }}
              </span>
              <span v-if="tpl.status === 'draft'" class="tag tag--off">仅手动使用</span>
              </div>
              <p v-if="tpl.reviewNote" class="notice-tpl-review-note">审批意见：{{ tpl.reviewNote }}</p>
            </td>
            <td class="mono notice-tpl-version">v{{ tpl.version || 1 }}</td>
            <td :title="(tpl.variables || []).join(', ')">
              {{ (tpl.variables || []).length ? `${(tpl.variables || []).length} 个` : '—' }}
            </td>
            <td class="col-actions">
              <button v-if="canTemplateWrite && tpl.status !== 'pending'"
                class="btn btn--ghost btn--sm btn--icon"
                type="button"
                title="编辑模板"
                aria-label="编辑模板"
                @click="openEditTemplate(tpl)"
              >
                <Pencil :size="15" />
              </button>
              <button v-if="canTemplateWrite && tpl.status !== 'pending'"
                class="btn btn--ghost btn--sm btn--icon notice-danger"
                type="button"
                title="删除模板"
                aria-label="删除模板"
                @click="removeTemplate(tpl)"
              >
                <Trash2 :size="15" />
              </button>
              <button
                v-if="canTemplateWrite && (tpl.status === 'draft' || tpl.status === 'rejected')"
                class="btn btn--ghost btn--sm"
                type="button"
                @click="submitTemplate(tpl)"
              >
                <Send :size="14" /> 申请共享发布
              </button>
            </td>
          </tr>
          <tr v-if="templates.length === 0">
            <td colspan="6" class="table-empty-cell">
              <div class="table-empty">
                <FileText :size="24" aria-hidden="true" />
                <p class="table-empty__title">还没有模板</p>
                <span class="table-empty__sub">自动发送按事件路由匹配模板；手动发送可以直接选任意已启用的模板</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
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
.notice-tpl-name-cell { display: flex; align-items: center; gap: 8px; min-width: 0; }
.notice-tpl-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.notice-tpl-format { flex: 0 0 auto; }
.notice-tpl-status { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.notice-tpl-review-note { margin: 6px 0 0; color: var(--mauth-warning, #996600); font-size: 11px; line-height: 1.45; }
</style>

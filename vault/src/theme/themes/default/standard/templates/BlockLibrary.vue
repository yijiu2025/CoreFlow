<script setup lang="ts">
/**
 * 模板管理 · 积木库（工作台 v3，全新视觉）
 *
 * 只负责积木卡片网格：身份（图标 + 名称 + 编码 + 来源）、说明、标签与操作。
 * 视图切换 / 筛选 / 刷新 / 启用率统一收在页面工具条里，这里不再自带头部。
 *
 * @author yijiu2025
 * @since 2026-12-15（v3 全量重写，去旧类名与旧样式）
 */
import { computed, ref } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import type { VaultBlock } from '@/api/types';
import { blockSourceBadge, GROUP_OPTIONS } from '@/utils/template-display-utils';

const props = defineProps<{
  /** 当前要展示的积木（已按「显示已停用」筛选） */
  blocks: VaultBlock[];
  /** 全库积木（含停用）：仅用于空态判断是「库里没有」还是「筛选后没有」 */
  allBlocks: VaultBlock[];
  canManageBlocks: boolean;
  blockBusyCode: string | null;
}>();

const emit = defineEmits<{
  blockPreview: [block: VaultBlock];
  blockInstall: [block: VaultBlock];
  blockEdit: [block: VaultBlock];
  blockToggle: [block: VaultBlock];
  blockRemove: [block: VaultBlock];
}>();

function groupLabel(groupId: string): string {
  const g = String(groupId || '').trim();
  if (!g || g === 'other') return '';
  return GROUP_OPTIONS.find(o => o.value === g)?.label ?? g;
}

function isUninstalled(block: VaultBlock): boolean {
  return block.source === 'builtin' && !block.installed;
}

/** 空态文案：库里本来就没有 vs 只是被「显示已停用」筛掉了 */
const filteredOutAll = computed(() => props.allBlocks.length > 0 && props.blocks.length === 0);

/** 新积木接入命令：复制给开发者直接运行 */
const NEW_BLOCK_CMD = 'npm run blocks:new -- my-block';
const guideCopied = ref(false);
let guideTimer: ReturnType<typeof setTimeout> | null = null;
async function copyGuideCommand(): Promise<void> {
  try {
    await navigator.clipboard.writeText(NEW_BLOCK_CMD);
    guideCopied.value = true;
    if (guideTimer) clearTimeout(guideTimer);
    guideTimer = setTimeout(() => {
      guideCopied.value = false;
    }, 1600);
  } catch {
    /* 剪贴板不可用：命令已直接展示，可手动复制 */
  }
}
</script>

<template>
  <div v-if="!blocks.length" class="bc-empty">
    <template v-if="filteredOutAll">
      <span class="bc-empty__icon"><BlockIcon name="puzzle" :size="24" /></span>
      <strong>当前筛选下没有积木</strong>
      <p>积木全部处于停用状态。勾选工具条上的「显示已停用」即可查看并重新启用。</p>
    </template>
    <template v-else>
      <span class="bc-empty__icon"><BlockIcon name="puzzle" :size="24" /></span>
      <strong>积木库还没有内容</strong>
      <p>
        积木由前端组件包提供：运行 <code>npm run blocks:new -- &lt;code&gt;</code> 生成
        <code>vault/src/blocks/&lt;code&gt;/</code> 组件包并同步种子，构建前端并重启后端后自动安装入库。
      </p>
    </template>
  </div>

  <div v-else class="bc-grid">
    <article v-for="block in blocks" :key="block.code" class="bc" :class="{ 'bc--off': !block.enabled }">
      <header class="bc__head">
        <span class="bc__mark" aria-hidden="true">
          <BlockIcon :name="block.source === 'custom' ? 'boxes' : 'puzzle'" :size="18" />
        </span>
        <div class="bc__ident">
          <h3 class="bc__name" :title="block.name">{{ block.name }}</h3>
          <code class="bc__code" :title="block.code">{{ block.code }}</code>
        </div>
        <span class="bc__tag" :class="block.source === 'custom' ? 'bc__tag--custom' : 'bc__tag--builtin'">
          {{ blockSourceBadge(block) }}
        </span>
      </header>

      <p class="bc__desc">{{ block.description || '暂无介绍' }}</p>

      <div v-if="groupLabel(block.groupId) || !block.enabled || isUninstalled(block)" class="bc__chips">
        <span v-if="groupLabel(block.groupId)" class="bc__chip">分组 · {{ groupLabel(block.groupId) }}</span>
        <span v-if="!block.enabled" class="bc__chip bc__chip--off">已停用</span>
        <span v-if="isUninstalled(block)" class="bc__chip bc__chip--install">未安装</span>
      </div>

      <footer class="bc__foot">
        <button
          class="bc__btn"
          type="button"
          title="用假数据预览这块积木的渲染效果"
          @click="emit('blockPreview', block)"
        >
          <BlockIcon name="eye" :size="14" /> 预览
        </button>

        <button
          v-if="isUninstalled(block)"
          class="bc__btn bc__btn--primary"
          type="button"
          :disabled="!canManageBlocks || blockBusyCode === block.code"
          @click="emit('blockInstall', block)"
        >
          安装
        </button>
        <button
          v-else
          class="bc__btn bc__btn--primary"
          type="button"
          :disabled="!canManageBlocks"
          @click="emit('blockEdit', block)"
        >
          编辑
        </button>

        <button
          v-if="block.installed"
          class="bc__btn"
          type="button"
          :disabled="!canManageBlocks || blockBusyCode === block.code"
          @click="emit('blockToggle', block)"
        >
          {{ block.enabled ? '停用' : '启用' }}
        </button>
        <button
          v-if="block.installed"
          class="bc__btn bc__btn--danger"
          type="button"
          :disabled="!canManageBlocks || blockBusyCode === block.code"
          @click="emit('blockRemove', block)"
        >
          {{ block.source === 'builtin' ? '卸载' : '删除' }}
        </button>
      </footer>
    </article>
  </div>

  <details v-if="canManageBlocks" class="bc-guide">
    <summary class="bc-guide__sum">
      <BlockIcon name="boxes" :size="15" />
      <span>接入新积木</span>
      <span class="bc-guide__hint">组件包 + 数据契约 → 种子同步 → 模板编排</span>
    </summary>
    <div class="bc-guide__body">
      <ol class="bc-guide__steps">
        <li>
          生成组件包：运行下方命令创建 <code>vault/src/blocks/&lt;code&gt;/</code>（含
          <code>manifest.json</code>、<code>index.vue</code>、<code>README.md</code>），并自动同步种子；可加
          <code>--preset gallery|document|structured</code> 带字段/文件槽位示例。
        </li>
        <li>
          补全契约与界面：在 <code>manifest.json</code> 的 <code>dataContract</code> 声明 <code>fieldSchema</code> /
          <code>fileSlots</code> / <code>specPrompt</code>，在 <code>index.vue</code> 用 <code>ctx</code> 渲染条目数据。
        </li>
        <li>
          构建并安装：运行 <code>npm run build:web</code>（会自动同步
          <code>src/app/vault/seed/blocks.seed.json</code>）并重启后端 —— 启动时种子自动安装进
          <code>vault_blocks</code>。
        </li>
        <li>编排生效：回到「模板」视图编辑一个模板，在「积木编排」里加入这块积木，新条目即可填写与展示。</li>
      </ol>
      <div class="bc-guide__cmd">
        <code>{{ NEW_BLOCK_CMD }}</code>
        <button class="bc-guide__copy" type="button" @click="copyGuideCommand">
          {{ guideCopied ? '已复制' : '复制命令' }}
        </button>
      </div>
    </div>
  </details>
</template>

<style scoped>
.bc-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 64px 20px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius);
  background: var(--mauth-surface);
  text-align: center;
}
.bc-empty__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  margin-bottom: 4px;
  border-radius: 16px;
  background: color-mix(in srgb, var(--mauth-primary) 10%, var(--mauth-surface-3));
  color: var(--mauth-primary);
}
.bc-empty strong {
  font-size: 14px;
  font-weight: 650;
  color: var(--mauth-text);
}
.bc-empty p {
  margin: 0;
  max-width: 46ch;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--mauth-text-mid);
}
.bc-empty code {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--mauth-surface-3);
  font-family: var(--font-mono);
  font-size: 11px;
}

.bc-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(328px, 1fr));
  gap: 16px;
}

.bc {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 18px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius);
  background: var(--mauth-surface);
  box-shadow: 0 1px 2px var(--mauth-shadow-color);
  transition:
    border-color 0.18s,
    box-shadow 0.18s,
    transform 0.18s;
}
.bc:hover {
  border-color: color-mix(in srgb, var(--mauth-primary) 34%, var(--mauth-border));
  box-shadow:
    0 16px 36px -22px var(--mauth-primary),
    0 1px 2px var(--mauth-shadow-color);
  transform: translateY(-1px);
}
/* 停用卡：不降整卡透明度（文字保持 AA），只弱化图标 */
.bc--off {
  background: var(--mauth-surface-2);
}
.bc--off:hover {
  transform: none;
  border-color: var(--mauth-border-strong);
  box-shadow: 0 1px 2px var(--mauth-shadow-color);
}
.bc--off .bc__mark {
  background: var(--mauth-surface-3);
  color: var(--mauth-text-mid);
}

.bc__head {
  display: flex;
  align-items: flex-start;
  gap: 11px;
}
.bc__mark {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--mauth-accent) 14%, var(--mauth-surface-3));
  color: color-mix(in srgb, var(--mauth-accent) 78%, var(--mauth-text));
}
.bc__ident {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 1px;
}
.bc__name {
  margin: 0;
  font-size: 14.5px;
  font-weight: 650;
  line-height: 1.25;
  letter-spacing: -0.01em;
  color: var(--mauth-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bc__code {
  align-self: flex-start;
  max-width: 100%;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--mauth-surface-3);
  color: var(--mauth-text-mid);
  font-family: var(--font-mono);
  font-size: 10.5px;
  line-height: 1.6;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bc__tag {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-mid);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
}
.bc__tag--custom {
  border-color: color-mix(in srgb, var(--mauth-primary) 30%, transparent);
  background: color-mix(in srgb, var(--mauth-primary) 9%, transparent);
  color: color-mix(in srgb, var(--mauth-primary) 86%, var(--mauth-text));
}

.bc__desc {
  margin: 0;
  min-height: 2.9em;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--mauth-text-mid);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.bc__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.bc__chip {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 7px;
  background: var(--mauth-surface-3);
  color: var(--mauth-text-mid);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}
.bc__chip--off {
  background: color-mix(in srgb, var(--mauth-danger) 9%, transparent);
  color: color-mix(in srgb, var(--mauth-danger) 80%, var(--mauth-text));
}
.bc__chip--install {
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
  color: color-mix(in srgb, var(--mauth-primary) 86%, var(--mauth-text));
}

.bc__foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: auto;
  padding-top: 13px;
  border-top: 1px solid var(--mauth-border);
}
.bc__btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 29px;
  padding: 0 11px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: 9px;
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 0.15s,
    border-color 0.15s,
    color 0.15s,
    opacity 0.15s;
}
.bc__btn:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--mauth-primary) 36%, var(--mauth-border-strong));
  background: color-mix(in srgb, var(--mauth-primary) 7%, var(--mauth-surface));
  color: color-mix(in srgb, var(--mauth-primary) 86%, var(--mauth-text));
}
.bc__btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.bc__btn--primary {
  border-color: color-mix(in srgb, var(--mauth-primary) 94%, var(--mauth-text));
  background: color-mix(in srgb, var(--mauth-primary) 94%, var(--mauth-text));
  color: var(--mauth-primary-fg);
  font-weight: 600;
}
.bc__btn--primary:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--mauth-primary) 94%, var(--mauth-text));
  background: color-mix(in srgb, var(--mauth-primary) 94%, var(--mauth-text));
  color: var(--mauth-primary-fg);
  filter: brightness(1.07);
}
.bc__btn--danger {
  color: color-mix(in srgb, var(--mauth-danger) 82%, var(--mauth-text));
}
.bc__btn--danger:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--mauth-danger) 45%, var(--mauth-border-strong));
  background: color-mix(in srgb, var(--mauth-danger) 9%, transparent);
  color: var(--mauth-danger);
}

.bc-guide {
  margin-top: 16px;
  padding: 0 18px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius);
  background: var(--mauth-surface);
}
.bc-guide__sum {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 13px 0;
  list-style: none;
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-text);
}
.bc-guide__sum::-webkit-details-marker {
  display: none;
}
.bc-guide__hint {
  margin-left: auto;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--mauth-text-mid);
  white-space: nowrap;
}
.bc-guide__body {
  padding: 12px 0 16px;
  border-top: 1px solid var(--mauth-border);
}
.bc-guide__steps {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding-left: 18px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--mauth-text-mid);
}
.bc-guide__steps code,
.bc-guide__cmd code {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--mauth-surface-3);
  color: var(--mauth-text);
  font-family: var(--font-mono);
  font-size: 11px;
}
.bc-guide__cmd {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}
.bc-guide__cmd code {
  flex: 1 1 240px;
  padding: 8px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: 9px;
  background: var(--mauth-surface-2);
  white-space: nowrap;
  overflow-x: auto;
}
.bc-guide__copy {
  flex: none;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: 9px;
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color 0.15s,
    border-color 0.15s,
    color 0.15s;
}
.bc-guide__copy:hover {
  border-color: color-mix(in srgb, var(--mauth-primary) 36%, var(--mauth-border-strong));
  background: color-mix(in srgb, var(--mauth-primary) 7%, var(--mauth-surface));
  color: color-mix(in srgb, var(--mauth-primary) 86%, var(--mauth-text));
}

@media (max-width: 600px) {
  .bc-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .bc {
    padding: 16px;
  }
  .bc-guide__hint {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .bc,
  .bc__btn {
    transition-duration: 0.01ms !important;
  }
  .bc:hover {
    transform: none;
  }
}
</style>

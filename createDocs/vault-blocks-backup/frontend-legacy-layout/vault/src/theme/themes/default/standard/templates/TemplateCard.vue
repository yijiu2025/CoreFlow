<script setup lang="ts">
/**
 * 模板管理 · 模板卡片（工作台 v3，全新视觉）
 *
 * 信息分层（从上到下）：
 *   ① 身份：图标 + 名称 + 编码（等宽药丸）+ 来源 / 停用徽标
 *   ② 一句话说明（两行截断）
 *   ③ 指标条：启用积木 / 文件槽 / 字段 + 版本（单条浅底，无内部网格）
 *   ④ 积木编排：带序号胶囊，空态给出添加入口
 *   ⑤ 操作：主按钮「使用此模板新建」+ 次级文字操作行
 *
 * 行为与拆分前一致；展示函数通过 props 注入，避免重复依赖容器状态。
 *
 * @author yijiu2025
 * @since 2026-12-14（v3 全量重写，去旧类名与旧样式）
 */
import { computed } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import type { VaultTemplate } from '@/api/types';
import { sourceBadge } from '@/utils/template-display-utils';

const props = defineProps<{
  tpl: VaultTemplate;
  canManage: boolean;
  busyCode: string | null;
  rowBlockName: (code: string) => string;
}>();

const emit = defineEmits<{
  use: [code: string];
  export: [tpl: VaultTemplate];
  edit: [tpl: VaultTemplate];
  duplicate: [tpl: VaultTemplate];
  toggle: [tpl: VaultTemplate];
  remove: [tpl: VaultTemplate];
}>();

const blockList = computed(() => props.tpl.blocks ?? []);
const enabledCount = computed(() => blockList.value.filter(b => b.enabled !== false).length);
const shownBlocks = computed(() => blockList.value.slice(0, 4));
const extraBlocks = computed(() => Math.max(0, blockList.value.length - shownBlocks.value.length));
const slotCount = computed(() => props.tpl.slots?.length ?? 0);
const fieldCount = computed(() => props.tpl.metaFields?.length ?? 0);
const versionText = computed(() => String(props.tpl.version || '1.0'));
const sourceIsCustom = computed(() => props.tpl.source === 'custom');

/** 积木胶囊：兼容新旧字段（blockCode 为后端新契约，code 为旧版式字段） */
function codeOf(blk: { blockCode?: string; code?: string }): string {
  return String(blk.blockCode || blk.code || '');
}
</script>

<template>
  <article class="tc" :class="{ 'tc--off': !tpl.enabled }">
    <header class="tc__head">
      <span class="tc__mark" aria-hidden="true">
        <BlockIcon name="boxes" :size="19" />
      </span>
      <div class="tc__ident">
        <h3 class="tc__name" :title="tpl.name">{{ tpl.name }}</h3>
        <code class="tc__code" :title="tpl.code">{{ tpl.code }}</code>
      </div>
      <div class="tc__tags">
        <span class="tc__tag" :class="sourceIsCustom ? 'tc__tag--custom' : 'tc__tag--builtin'">
          {{ sourceBadge(tpl) }}
        </span>
        <span v-if="!tpl.enabled" class="tc__tag tc__tag--off">已停用</span>
      </div>
    </header>

    <p class="tc__desc" :class="{ 'tc__desc--empty': !tpl.description }">
      {{ tpl.description || '暂无说明，建议补一句话介绍' }}
    </p>

    <div class="tc__meta">
      <span class="tc__meta-item"><b>{{ enabledCount }}</b> 启用积木</span>
      <span class="tc__meta-item"><b>{{ slotCount }}</b> 文件槽</span>
      <span class="tc__meta-item"><b>{{ fieldCount }}</b> 字段</span>
      <span class="tc__ver">v{{ versionText }}</span>
    </div>

    <div class="tc__blocks">
      <div class="tc__blocks-head">
        <span>积木编排</span>
        <span class="tc__blocks-n">{{ blockList.length }} 块</span>
      </div>
      <div v-if="shownBlocks.length" class="tc__pills">
        <span
          v-for="(blk, i) in shownBlocks"
          :key="codeOf(blk) || i"
          class="tc__pill"
          :class="{ 'tc__pill--off': blk.enabled === false }"
          :title="blk.enabled === false ? `${rowBlockName(codeOf(blk))} · 已停用` : rowBlockName(codeOf(blk))"
        >
          <i>{{ i + 1 }}</i>
          {{ rowBlockName(codeOf(blk)) }}
        </span>
        <span
          v-if="extraBlocks"
          class="tc__pill tc__pill--more"
          :title="`另有 ${extraBlocks} 块，进入编辑可查看全部`"
        >+{{ extraBlocks }}</span>
      </div>
      <button
        v-else-if="canManage"
        type="button"
        class="tc__add"
        @click="emit('edit', tpl)"
      >
        <span aria-hidden="true">+</span> 添加积木
      </button>
      <span v-else class="tc__blocks-empty">尚未编排积木</span>
    </div>

    <footer class="tc__foot">
      <button
        class="tc__use"
        type="button"
        :disabled="!tpl.enabled"
        @click="emit('use', tpl.code)"
      >
        <span>使用此模板新建</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"></path></svg>
      </button>
      <div class="tc__ops">
        <button class="tc__op" type="button" title="导出为 .template.json" @click="emit('export', tpl)">导出</button>
        <template v-if="canManage">
          <button class="tc__op" type="button" @click="emit('edit', tpl)">编辑</button>
          <button class="tc__op" type="button" @click="emit('duplicate', tpl)">复制</button>
          <button
            class="tc__op"
            type="button"
            :disabled="busyCode === tpl.code"
            @click="emit('toggle', tpl)"
          >
            {{ tpl.enabled ? '停用' : '启用' }}
          </button>
          <button
            v-if="tpl.source === 'custom' || tpl.overridden"
            class="tc__op tc__op--danger"
            type="button"
            :disabled="busyCode === tpl.code"
            @click="emit('remove', tpl)"
          >
            {{ tpl.source === 'builtin' ? '还原' : '删除' }}
          </button>
        </template>
      </div>
    </footer>
  </article>
</template>

<style scoped>
.tc {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 13px;
  padding: 18px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius);
  background: var(--mauth-surface);
  box-shadow: 0 1px 2px var(--mauth-shadow-color);
  transition: border-color 0.18s, box-shadow 0.18s, transform 0.18s;
}
.tc:hover {
  border-color: color-mix(in srgb, var(--mauth-primary) 34%, var(--mauth-border));
  box-shadow: 0 16px 36px -22px var(--mauth-primary), 0 1px 2px var(--mauth-shadow-color);
  transform: translateY(-1px);
}

/* 停用卡：不降整卡透明度（文字必须保持 AA），只弱化图标与主操作 */
.tc--off { background: var(--mauth-surface-2); }
.tc--off:hover { transform: none; border-color: var(--mauth-border-strong); box-shadow: 0 1px 2px var(--mauth-shadow-color); }
.tc--off .tc__mark { background: var(--mauth-surface-3); color: var(--mauth-text-mid); }
.tc--off .tc__desc { color: var(--mauth-text-mid); }

/* ── 身份区 ─────────────────────────────────────────────────────────── */
.tc__head { display: flex; align-items: flex-start; gap: 11px; }
.tc__mark {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--mauth-primary) 12%, var(--mauth-surface-3));
  color: var(--mauth-primary);
}
.tc__ident { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 5px; padding-top: 1px; }
.tc__name {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
  line-height: 1.25;
  letter-spacing: -0.01em;
  color: var(--mauth-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tc__code {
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
.tc__tags { flex: 0 0 auto; display: flex; flex-direction: column; align-items: flex-end; gap: 5px; }

.tc__tag {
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
.tc__tag--custom {
  border-color: color-mix(in srgb, var(--mauth-primary) 30%, transparent);
  background: color-mix(in srgb, var(--mauth-primary) 9%, transparent);
  color: color-mix(in srgb, var(--mauth-primary) 86%, var(--mauth-text));
}
.tc__tag--off {
  border-color: color-mix(in srgb, var(--mauth-danger) 28%, transparent);
  background: color-mix(in srgb, var(--mauth-danger) 9%, transparent);
  color: color-mix(in srgb, var(--mauth-danger) 80%, var(--mauth-text));
}

/* ── 说明 ───────────────────────────────────────────────────────────── */
.tc__desc {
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
.tc__desc--empty { color: var(--mauth-text-mid); opacity: 0.85; }

/* ── 指标条 ─────────────────────────────────────────────────────────── */
.tc__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 14px;
  padding: 9px 12px;
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-3);
}
.tc__meta-item {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  font-size: 11.5px;
  color: var(--mauth-text-mid);
  white-space: nowrap;
}
.tc__meta-item b {
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
  color: var(--mauth-text);
  font-variant-numeric: tabular-nums;
}
.tc__ver {
  margin-left: auto;
  padding: 2px 7px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--mauth-primary) 12%, transparent);
  color: color-mix(in srgb, var(--mauth-primary) 85%, var(--mauth-text));
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.5;
}

/* ── 积木编排 ───────────────────────────────────────────────────────── */
.tc__blocks { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.tc__blocks-head {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--mauth-text-mid);
}
.tc__blocks-n { font-weight: 600; color: var(--mauth-primary); letter-spacing: 0; }
.tc__pills { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.tc__pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  height: 24px;
  padding: 0 9px 0 4px;
  border: 1px solid color-mix(in srgb, var(--mauth-primary) 16%, var(--mauth-border));
  border-radius: 8px;
  background: color-mix(in srgb, var(--mauth-primary) 6%, var(--mauth-surface));
  color: var(--mauth-text);
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tc__pill i {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--mauth-primary) 15%, transparent);
  color: var(--mauth-primary);
  font-style: normal;
  font-size: 10px;
  font-weight: 700;
}
.tc__pill--off {
  border-style: dashed;
  border-color: var(--mauth-border-strong);
  background: transparent;
  color: var(--mauth-text-mid);
}
.tc__pill--off i { background: var(--mauth-surface-3); color: var(--mauth-text-mid); }
.tc__pill--more {
  padding: 0 9px;
  color: color-mix(in srgb, var(--mauth-primary) 86%, var(--mauth-text));
  font-weight: 600;
}
.tc__add {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border: 1px dashed var(--mauth-border-strong);
  border-radius: 8px;
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s, background-color 0.15s;
}
.tc__add:hover {
  border-color: var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 7%, transparent);
  color: color-mix(in srgb, var(--mauth-primary) 86%, var(--mauth-text));
}
.tc__blocks-empty { font-size: 11.5px; color: var(--mauth-text-mid); }

/* ── 操作 ───────────────────────────────────────────────────────────── */
.tc__foot {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: auto;
  padding-top: 13px;
  border-top: 1px solid var(--mauth-border);
}
.tc__use {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  width: 100%;
  height: 38px;
  border: 0;
  border-radius: 10px;
  background: color-mix(in srgb, var(--mauth-primary) 94%, var(--mauth-text));
  color: var(--mauth-primary-fg);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.01em;
  cursor: pointer;
  transition: filter 0.15s, transform 0.15s;
}
.tc__use:hover:not(:disabled) { filter: brightness(1.07); }
.tc__use:active:not(:disabled) { transform: translateY(1px); }
.tc__use:disabled {
  background: var(--mauth-surface-3);
  color: var(--mauth-text-mid);
  cursor: not-allowed;
}
.tc__use svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 0.15s;
}
.tc__use:hover:not(:disabled) svg { transform: translateX(2px); }

.tc__ops { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 2px; }
.tc__op {
  height: 26px;
  padding: 0 9px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.15s, color 0.15s;
}
.tc__op:hover:not(:disabled) { background: var(--mauth-surface-3); color: var(--mauth-text); }
.tc__op:disabled { opacity: 0.45; cursor: not-allowed; }
.tc__op--danger { color: color-mix(in srgb, var(--mauth-danger) 82%, var(--mauth-text)); }
.tc__op--danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--mauth-danger) 10%, transparent);
  color: var(--mauth-danger);
}

@media (max-width: 600px) {
  .tc { padding: 16px; }
  .tc__meta { gap: 6px 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .tc, .tc__use, .tc__use svg, .tc__op, .tc__add { transition-duration: 0.01ms !important; }
  .tc:hover { transform: none; }
  .tc__use:hover:not(:disabled) svg { transform: none; }
}
</style>

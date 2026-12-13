<script setup lang="ts">
/**
 * AI 入库规范 · 版式（桌面端）
 *
 * 一张表列出当前可用的内容模板：槽位、动态字段与「去新建」入口。
 * 表是**纯静态**的 —— 没有复杂交互，模板清单由服务端下发。
 *
 * 窄屏一律 `overflow-x: auto` 横向滚动，**不写媒体查询**：四列语义缺一列就读不懂，
 * 折行比滑动更难对齐全表。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import type { SpecViewContext } from '@/theme/views/spec';

const props = defineProps<{ ctx: SpecViewContext }>();

const { templates, useTemplate, goTemplates } = props.ctx;
</script>

<template>
  <div class="spec" data-mauth-view="default">
    <section class="spec__hero panel">
      <p class="spec__eyebrow">SPEC · AI 入库规范</p>
      <h1>AI 入库规范</h1>
      <p class="spec__lead">选一个内容模板开始入库：模板已经配好输入槽位与字段，创建时直接选用即可。</p>
    </section>

    <section class="panel spec__table-wrap">
      <header class="spec__subhead">
        <div>
          <h2>可用内容模板（{{ templates.length }}）</h2>
          <p class="spec__sub">通过模板文件或「模板管理」新增，创建内容时直接选用</p>
        </div>
        <button class="btn btn--ghost btn--sm" type="button" @click="goTemplates">打开模板管理</button>
      </header>
      <div class="spec__scroll">
        <table class="spec__table">
          <colgroup>
            <col style="width: 22%" />
            <col style="width: 14%" />
            <col style="width: 34%" />
            <col style="width: 18%" />
            <col style="width: 12%" />
          </colgroup>
          <thead>
            <tr>
              <th>模板</th>
              <th>输入槽位</th>
              <th>动态字段</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="tpl in templates" :key="tpl.code">
              <td>
                <strong>{{ tpl.name }}</strong>
                <code class="spec__id">{{ tpl.code }}</code>
              </td>
              <td>
                <span v-for="slot in tpl.slots" :key="slot.key" class="spec__role">
                  {{ slot.label }} ({{ slot.role }}){{ slot.required ? '*' : '' }}
                </span>
              </td>
              <td>
                <span v-if="!(tpl.metaFields ?? []).length" class="spec__flag">自由 JSON</span>
                <span v-for="f in tpl.metaFields" v-else :key="f.key" class="spec__role">{{ f.key }}</span>
              </td>
              <td>
                <button class="btn btn--sm" type="button" @click="useTemplate(tpl.code)">去新建</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <p class="spec__foot faint">选一个模板后按槽位准备文件即可；模板之外的字段可在新建页自由补充 JSON。</p>
  </div>
</template>

<style scoped>
.spec {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.spec__hero {
  padding: 16px 18px 14px;
}

.spec__eyebrow {
  margin: 0 0 4px;
  color: var(--mauth-text-faint);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.14em;
}

.spec__hero h1 {
  margin: 0 0 8px;
  font-size: clamp(20px, 1.6vw, 24px);
  letter-spacing: 0.01em;
  line-height: 1.2;
}

.spec__lead {
  margin: 0;
  color: var(--mauth-text-mid);
  font-size: 12.5px;
  line-height: 1.55;
}

.spec__table-wrap {
  padding: 12px 12px 6px;
  min-width: 0;
}

.spec__scroll {
  overflow-x: auto;
}

.spec__table {
  border-collapse: collapse;
  width: 100%;
}

.spec__table th {
  text-align: left;
  font-size: 11.5px;
  color: var(--mauth-text-faint);
  font-weight: 600;
  letter-spacing: 0.04em;
  padding: 0 12px 8px;
}

.spec__table td {
  padding: 10px 12px;
  border-top: 1px solid var(--mauth-border);
  vertical-align: top;
}

.spec__table td strong {
  display: block;
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-text);
}

.spec__id {
  display: block;
  color: var(--mauth-text-faint);
  font-size: 11px;
  font-family: var(--mauth-font-mono, ui-monospace, monospace);
}

.spec__role {
  display: inline-block;
  margin: 0 4px 4px 0;
  padding: 1px 8px;
  border: 1px solid var(--mauth-border);
  border-radius: 999px;
  background: var(--mauth-surface-2);
  color: var(--mauth-text-mid);
  font-family: var(--mauth-font-mono, ui-monospace, monospace);
  font-size: 11px;
}

.spec__flag {
  display: inline-block;
  margin: 0 0 4px;
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.spec__foot {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.55;
}

.spec__subhead {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 12px 10px;
}

.spec__subhead h2 {
  margin: 0 0 2px;
  font-size: 15px;
}

.spec__sub {
  margin: 0;
  font-size: 12px;
  color: var(--mauth-text-soft);
}
</style>

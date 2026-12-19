<script setup lang="ts">
/**
 * 条目详情 · 编辑资料弹窗
 *
 * 从 `standard/item/index.vue` 挂载：编辑态交互、Teleport 弹窗与分区卡片外壳。
 * 基础信息 + 封面（公用封面弹窗）+ 积木内容（按模板引用积木动态渲染，没绑积木整块
 * 不渲染，与新建页同一套 `shared/BlockEditors` / `shared/MetaFieldsForm`）+ API 数据。
 * 分区序号按可见区块动态计算（隐藏区块不占号）。入库说明只在新建页显示，这里不再出现。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import type { ItemViewContext } from '@/theme/views/item';
import BlockEditors from '../shared/BlockEditors.vue';
import MetaFieldsForm from '../shared/MetaFieldsForm.vue';
import ItemApiGuide from './components/ItemApiGuide.vue';
import ItemCoverEditor from './components/ItemCoverEditor.vue';
import ItemTagEditor from './components/ItemTagEditor.vue';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = defineProps<{ ctx: ItemViewContext }>();

const { kindName, visibilityOptions, editing, draft, saving, editError, collectionOptions, cancelEdit, saveEdit } =
  props.ctx;

/** 有可编辑积木区块（区块由模板派生，空态不出壳） */
const hasBlockEditors = computed(() => props.ctx.blockGroups.value.length > 0);

/** 分区序号随可见区块动态计算，隐藏区块不占号 */
const indexBlocks = computed(() => (hasBlockEditors.value ? 3 : null));
const indexMeta = computed(() => (props.ctx.metaFields.value.length ? (hasBlockEditors.value ? 4 : 3) : null));
</script>

<template>
  <Teleport to="body">
    <div v-if="editing" class="msk" @click.self="cancelEdit">
      <div class="mdl" role="dialog" aria-modal="true" aria-labelledby="item-edit-title">
        <header class="mdl__head">
          <div class="mdl__head-text">
            <h2 id="item-edit-title" class="mdl__title">编辑资料</h2>
            <p class="mdl__sub">{{ kindName }} · 与新建页同一套设置，保存后立即生效</p>
          </div>
          <button class="mdl__x" type="button" :disabled="saving" aria-label="关闭" @click="cancelEdit">
            <BlockIcon name="x" />
          </button>
        </header>

        <div class="mdl__body">
          <p v-if="editError" class="error-line" role="alert">{{ editError }}</p>

          <div class="eds">
            <!-- 01 基础信息 -->
            <section class="eds__sec">
              <div class="eds__sec-head">
                <span class="eds__sec-index">01</span>
                <span class="eds__sec-title">基础信息</span>
                <span class="eds__sec-sub">标题、简介、标签与归类</span>
              </div>
              <form id="item-edit-form" class="eds__sec-body" @submit.prevent="saveEdit">
                <div class="eds__grid">
                  <div class="field eds__span">
                    <label for="item-title">标题</label>
                    <input id="item-title" v-model="draft.title" class="input" maxlength="200" />
                  </div>

                  <div class="field eds__span">
                    <label for="item-summary">简介</label>
                    <textarea
                      id="item-summary"
                      v-model="draft.summary"
                      class="textarea textarea--block"
                      rows="4"
                      maxlength="4000"
                    ></textarea>
                  </div>

                  <div class="field eds__span">
                    <label for="item-tags">标签</label>
                    <ItemTagEditor :draft="draft" />
                  </div>

                  <div class="field">
                    <label for="item-collection">所属集合</label>
                    <select id="item-collection" v-model="draft.collectionId" class="select">
                      <option :value="null">未归类</option>
                      <option v-for="option in collectionOptions" :key="option.id" :value="option.id">
                        {{ '　'.repeat(option.depth) }}{{ option.name }}
                      </option>
                    </select>
                  </div>

                  <div class="field">
                    <span class="label">品类</span>
                    <div class="readonly">{{ kindName }}</div>
                  </div>

                  <div class="field eds__span">
                    <span class="label">可见性</span>
                    <div class="visrow" role="radiogroup" aria-label="可见性">
                      <label
                        v-for="option in visibilityOptions"
                        :key="option.value"
                        class="vispill"
                        :class="{ 'is-on': draft.visibility === option.value }"
                        :title="option.hint"
                      >
                        <input v-model="draft.visibility" type="radio" :value="option.value" />
                        {{ option.label }}
                      </label>
                    </div>
                  </div>
                </div>
              </form>
            </section>

            <!-- 02 封面 -->
            <section class="eds__sec">
              <div class="eds__sec-head">
                <span class="eds__sec-index">02</span>
                <span class="eds__sec-title">封面</span>
                <span class="eds__sec-sub">预设 / 上传 / 图片 URL / 代码，和库页设置封面同一个弹窗</span>
              </div>
              <div class="eds__sec-body">
                <ItemCoverEditor :ctx="ctx" />
              </div>
            </section>

            <!-- 积木内容（按模板引用积木动态增减；没绑积木时整块不渲染） -->
            <section v-if="hasBlockEditors" class="eds__sec">
              <div class="eds__sec-head">
                <span class="eds__sec-index">{{ String(indexBlocks).padStart(2, '0') }}</span>
                <span class="eds__sec-title">积木内容</span>
                <span class="eds__sec-sub">模板绑定哪些积木就显示哪些编辑区，与新建页同源</span>
              </div>
              <div class="eds__sec-body">
                <BlockEditors :ctx="ctx.blockEditCtx" :groups="ctx.blockGroups.value" />
              </div>
            </section>

            <!-- 积木字段（按模板绑定积木 fieldSchema 动态生成；无字段时不渲染） -->
            <section v-if="indexMeta" class="eds__sec">
              <div class="eds__sec-head">
                <span class="eds__sec-index">{{ String(indexMeta).padStart(2, '0') }}</span>
                <span class="eds__sec-title">积木字段</span>
                <span class="eds__sec-sub">字段由模板绑定积木的 fieldSchema 生成，保存时按积木归入 blocks[]</span>
              </div>
              <div class="eds__sec-body">
                <MetaFieldsForm
                  :fields="ctx.metaFields.value"
                  :values="ctx.metaFieldValues.value"
                  :update="ctx.updateMetaField"
                />
              </div>
            </section>

            <!-- API 返回的数据 -->
            <ItemApiGuide :ctx="ctx" />
          </div>
        </div>

        <footer class="mdl__foot">
          <span class="mdl__foot-hint">取消不保存本次改动</span>
          <div class="mdl__foot-actions">
            <button class="btn btn--ghost" type="button" :disabled="saving" @click="cancelEdit">取消</button>
            <button class="btn btn--primary" type="submit" form="item-edit-form" :disabled="saving">
              {{ saving ? '保存中…' : '保存' }}
            </button>
          </div>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped src="./styles/dialog.css"></style>
<style scoped src="./styles/vis.css"></style>

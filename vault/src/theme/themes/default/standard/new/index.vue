<script setup lang="ts">
/**
 * 新建入库 · 版式（桌面端）· 装配页
 *
 * 版面结构（顺序即编号；⑤⑥ 由模板绑定派生，没绑积木时整块不渲染，不写死）：
 *    存放路径（含「+ 新增」建子目录模态框）  → NewPathPanel
 *    基础信息（标题 / 简介 / 标签 / 可见性）  → NewBasicsPanel
 *    封面（库页入口卡片，role = cover）       → NewCoverPanel
 *    内容模板选择（模板决定绑定积木与字段）   → NewTemplatePanel
 *    积木内容（按积木渲染各自编辑 / 上传）    → NewBlockEditorsPanel（按需）
 *    AI 提示词（模板级）                     → NewMetaPanel
 *    统一提交条（备齐后一次创建并上传）       → NewSubmitBar
 *
 * 目录创建并入存放路径区的「+ 新增」模态框（公用 CollectionCreateDialog），
 * 不再有独立的「新建目录」模式页。
 *
 * 本文件只做装配：把各子组件的事件接回上下文动作。
 * 所有槽位 / 文件 / 表单 / 上传状态都在容器（`ctx`）里，本页不请求、不判断业务口径。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { CreateViewContext } from '@/theme/views/new';
import { useNewPath } from './useNewPath';
import NewHeader from './components/NewHeader.vue';
import NewPathPanel from './components/NewPathPanel.vue';
import NewBasicsPanel from './components/NewBasicsPanel.vue';
import NewCoverPanel from './components/NewCoverPanel.vue';
import NewTemplatePanel from './components/NewTemplatePanel.vue';
import NewBlockEditorsPanel from './components/NewBlockEditorsPanel.vue';
import NewMetaPanel from './components/NewMetaPanel.vue';
import NewSubmitBar from './components/NewSubmitBar.vue';

const props = defineProps<{ ctx: CreateViewContext }>();

/** 属性透传给子组件便利：模板里不写 props.ctx */
const ctx = props.ctx;

const { selectedPath, currentChildren, selectPathNode, chooseRoot, resetCurrent } = useNewPath(ctx);
</script>

<template>
  <div class="make" data-mauth-view="default">
    <NewHeader :ctx="ctx" @reset="resetCurrent" />

    <p v-if="ctx.error.value" class="error-line">{{ ctx.error.value }}</p>

    <!-- ① 存放路径：「+ 新增」在这里建子目录并自动进入 -->
    <NewPathPanel
      :ctx="ctx"
      :selected-path="selectedPath"
      :current-children="currentChildren"
      :collection-error="ctx.collectionError.value"
      @choose-root="chooseRoot"
      @select="selectPathNode"
    />

    <!-- ② 新建内容 -->
    <NewBasicsPanel :ctx="ctx" />
    <NewCoverPanel :ctx="ctx" />
    <NewTemplatePanel :ctx="ctx" @go-templates="ctx.goTemplates" />
    <NewBlockEditorsPanel :ctx="ctx" />
    <NewMetaPanel :ctx="ctx" />
    <NewSubmitBar :ctx="ctx" />
  </div>
</template>

<style scoped src="./styles/page.css"></style>

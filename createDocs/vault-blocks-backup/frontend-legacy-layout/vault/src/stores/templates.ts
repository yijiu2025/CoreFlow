/**
 * 内容模板 store（服务端下发的唯一入口）
 *
 * 🔴 模板定义的唯一来源是服务端：内置模板文件 `src/app/vault/templates/*.template.json`
 *    + 数据库 `vault_templates`，经 `/api/vault/v1/templates` 合并下发。前端不再内置
 *    `DEFAULT_TEMPLATES` / `FRAMEWORK_TEMPLATES`，这里做缓存 + 响应式访问。
 *
 * [!] 模板是全局静态数据（不随用户变，管理页编辑后刷新即可），一次加载终身缓存。
 *    管理页保存模板后若要立即生效，调用 `reload()` 强制重取。
 *
 * [!] 加载失败给空数组兜底而非内置假数据：宁可让页面显示「暂无模板」，也不塞一份
 *    跟服务端不一致的模板进去（这正是原 DEFAULT_TEMPLATES 的隐患——改后端不生效）。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { fetchTemplates } from '@/api/vault';
import type { VaultTemplate } from '@/api/types';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:templates');

/**
 * 空模板兜底：接口未就绪 / 加载失败时给各页面一个类型安全的空壳，
 * 避免 `framework.value.aiPrompt` / `.defaults` 这类访问因 undefined 抛错。
 * 它不含任何业务默认数据 —— 只是为了让页面在「暂无模板」时不崩。
 */
export function emptyTemplate(): VaultTemplate {
  return {
    code: '',
    category: '',
    name: '',
    description: '',
    tags: [],
    version: '1.0',
    visibility: 'private',
    blocks: [],
    slots: [],
    metaFields: [],
    defaults: { tags: [], visibility: 'private', meta: {} },
    detailSections: [],
    aiPrompt: '',
    enabled: true,
    sortOrder: 0
  };
}

export const useTemplateStore = defineStore('vaultTemplates', () => {
  const templates = ref<VaultTemplate[]>([]);
  const loading = ref(false);
  /** 服务端版本指纹：请求带上它，未变更时服务端不下发模板数组 */
  let rev = '';
  let pending: Promise<VaultTemplate[]> | null = null;

  /** 启用的模板（新建页/详情页用；管理页看全部请用 allTemplates） */
  const enabledTemplates = computed(() => templates.value.filter(t => t.enabled !== false));

  /** 按 code 取模板（含停用的，详情页要能读已入库条目的老模板） */
  function byCode(code: string): VaultTemplate | null {
    return templates.value.find(t => t.code === code) ?? null;
  }

  /**
   * 加载模板清单（幂等，并发去重）
   *
   * @param force 强制重取（管理页保存后调用）
   */
  async function load(force = false): Promise<VaultTemplate[]> {
    if (!force && templates.value.length) return templates.value;
    if (pending) return pending;
    loading.value = true;
    /*
     * 带 rev 走增量：没变就别覆写缓存（保持原数组引用，避免所有依赖它的
     * computed 无谓重算），变了才写入最新数据与新 rev。
     * force 时清空 rev，逼服务端回全量（管理页保存后用）。
     */
    const since = force ? '' : rev;
    pending = fetchTemplates(false, since)
      .then(res => {
        rev = res.rev || rev;
        if (!res.unchanged || !templates.value.length) templates.value = res.templates ?? [];
        return templates.value;
      })
      .catch(error => {
        log.debug('加载模板清单失败，页面按「暂无模板」处理', error);
        templates.value = [];
        return templates.value;
      })
      .finally(() => {
        loading.value = false;
        pending = null;
      });
    return pending;
  }

  return { templates, enabledTemplates, loading, byCode, load };
});

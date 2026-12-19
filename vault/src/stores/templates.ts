/**
 * 内容模板 store（服务端下发的唯一入口）
 *
 * 🔴 模板定义的唯一来源是服务端：数据库 `vault_templates` 经 `/api/vault/v1/templates`
 *    下发（纯 DB 驱动，不再有内置模板文件）。前端不内置 `DEFAULT_TEMPLATES`，
 *    这里只做缓存 + 响应式访问。
 *
 * [!] 模板是全局静态数据（不随用户变，管理页编辑后刷新即可），一次加载终身缓存：
 *    成功加载过一次（含空列表）后 `load()` 直接返回缓存，页面进入 / 切条目不再重复请求；
 *    模板写操作（新建 / 更新 / 启停 / 删除 / 导入）成功后由模板管理页调 `load(true)` 刷新。
 *
 * [!] 加载失败保留已有缓存、首次失败给空数组兜底而非内置假数据：宁可让页面显示「暂无模板」，
 *    也不塞一份跟服务端不一致的模板进去（这正是原 DEFAULT_TEMPLATES 的隐患——改后端不生效）。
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
    visibility: 'public',
    blocks: [],
    slots: [],
    metaFields: [],
    defaults: { tags: [], visibility: 'public', meta: {} },
    aiPrompt: '',
    enabled: true,
    sortOrder: 0
  };
}

export const useTemplateStore = defineStore('vaultTemplates', () => {
  const templates = ref<VaultTemplate[]>([]);
  const loading = ref(false);
  /** 是否已成功加载过一次（空列表也算已加载，避免反复请求） */
  const loaded = ref(false);
  /** 服务端版本指纹：请求带上它，未变更时服务端不下发模板数组 */
  let rev = '';
  let pending: Promise<VaultTemplate[]> | null = null;

  /** 启用的模板（新建页/详情页用；管理页看全部请用 allTemplates） */
  const enabledTemplates = computed(() => templates.value.filter(t => t.enabled !== false));

  /** 按 code 取模板（含停用的，详情页要能读已入库条目的老模板） */
  function byCode(code: string): VaultTemplate | null {
    return templates.value.find(t => t.code === code) ?? null;
  }

  /** 按模板主键取模板（条目只带 templateId，类别解析用） */
  function byId(id: number | null | undefined): VaultTemplate | null {
    if (id == null) return null;
    return templates.value.find(t => Number(t.id) === Number(id)) ?? null;
  }

  /**
   * 加载模板清单（幂等，并发去重）
   *
   * 🔴 服务端默认分页 20 条/页：这里以最大页宽（200）取第 1 页，若 totalPages > 1
   *    继续拉后续页拼成全量 —— 否则模板超过 20 个时，库页角标与条目详情按
   *    templateId 反查会丢模板（看起来像「模板没了」）。
   *
   * 已加载过（`loaded`）且非 force 直接返回缓存：进入页面 / 点内容不再重复请求。
   *
   * @param force 强制重取（模板写操作成功后调用）
   */
  async function load(force = false): Promise<VaultTemplate[]> {
    if (!force && loaded.value) return templates.value;
    if (pending) return pending;
    loading.value = true;
    /*
     * 带 rev 走增量：没变就别覆写缓存（保持原数组引用，避免所有依赖它的
     * computed 无谓重算），变了才写入最新数据与新 rev。
     * force 时清空 rev，逼服务端回全量（管理页保存后用）。
     */
    const since = force ? '' : rev;
    pending = (async () => {
      const first = await fetchTemplates(false, since, 1, 200);
      rev = first.rev || rev;
      if (first.unchanged && templates.value.length) {
        loaded.value = true;
        return templates.value;
      }
      const collected = [...(first.templates ?? [])];
      const totalPages = Number(first.pagination?.totalPages) || 1;
      for (let page = 2; page <= totalPages; page += 1) {
        const next = await fetchTemplates(false, '', page, 200);
        collected.push(...(next.templates ?? []));
      }
      templates.value = collected;
      loaded.value = true;
      return templates.value;
    })()
      .catch(error => {
        log.debug('加载模板清单失败，页面按「暂无模板」处理', error);
        return templates.value;
      })
      .finally(() => {
        loading.value = false;
        pending = null;
      });
    return pending;
  }

  /** 清空缓存（登出 / 换账号时用，避免下一个人看到上一个人的模板权限视图） */
  function reset(): void {
    templates.value = [];
    loaded.value = false;
    rev = '';
    pending = null;
  }

  return { templates, enabledTemplates, loading, loaded, byCode, byId, load, reset };
});

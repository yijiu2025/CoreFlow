/**
 * 压缩包导入应用的共享展示口径（纯函数，不依赖 Vue / DOM）
 *
 * 这里只放与接口结构无关、但两侧（弹窗与 composable）都要用的口径：
 *   · 步骤 / 阶段的顺序与文案
 *   · 文件目录的人类可读名称
 *   · 迁移类型分类（破坏性迁移要前置标红）
 *   · 体积 / 版本对照 / 公钥摘要的展示格式
 *
 * 🔴 六类失败 reason 的文案**不在这里** —— 集中收在 `useImportApp.ts`，
 *    保证「后端机器码 → 用户可读文案」只有一处出口，前端不直出错误码。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import type { AppImportFileGroups, AppImportMigration, AppImportPublicKey } from '@/api/system';

/** 前端预检上限：超过直接提示，不发请求（与服务端阈值独立展示，不暴露后端数字） */
export const IMPORT_MAX_BYTES = 200 * 1024 * 1024;

export type ImportStepKey = 'upload' | 'report' | 'confirm' | 'running' | 'result';
export type ImportStageKey = 'verify' | 'write' | 'migrate' | 'done';

export const IMPORT_STEPS: ReadonlyArray<{ key: ImportStepKey; label: string; short: string }> = [
  { key: 'upload', label: '上传包', short: '上传' },
  { key: 'report', label: '校验报告', short: '校验' },
  { key: 'confirm', label: '确认导入', short: '确认' },
  { key: 'running', label: '执行完成', short: '执行' }
];

export const IMPORT_STAGES: ReadonlyArray<{ key: ImportStageKey; label: string }> = [
  { key: 'verify', label: '校验签名' },
  { key: 'write', label: '写入源码' },
  { key: 'migrate', label: '数据迁移' },
  { key: 'done', label: '完成' }
];

export const BUNDLE_DIRS: ReadonlyArray<{ key: keyof AppImportFileGroups; label: string; hint: string }> = [
  { key: 'app', label: 'app/', hint: '应用入口与页面' },
  { key: 'api', label: 'api/', hint: '接口层' },
  { key: 'models', label: 'models/', hint: '数据模型' },
  { key: 'migrations', label: 'migrations/', hint: '迁移脚本' }
];

/** 体积：只到人能判断的精度，不显示字节数 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 公钥摘要：优先用服务端给的 activeKeyId，没有才退到公钥串前缀；全文留给 title */
export function publicKeyOf(info: AppImportPublicKey | null): { short: string; full: string } {
  if (!info) return { short: '', full: '' };
  const full = info.publicKey || '';
  const short = info.activeKeyId || full.replace(/\s+/g, ' ').trim().slice(0, 32);
  return { short, full: full || short };
}

/** 破坏性迁移：删表 / 删列 / 改类型，按名字与后端显式标记双通道判 */
export function isDestructiveMigration(m: AppImportMigration): boolean {
  if (m.destructive) return true;
  const raw = `${m.kind || ''} ${m.description || ''}`;
  return /drop|delete|remove|truncate|alter[\s_-]?type|change[\s_-]?type/i.test(raw);
}

/** 迁移类型的人类可读名；未知类型原样透出（不臆造语义） */
export function migrationLabel(m: AppImportMigration): string {
  const map: Record<string, string> = {
    create: '建表',
    create_table: '建表',
    add: '新增',
    add_column: '新增列',
    add_index: '新增索引',
    alter: '变更',
    alter_column: '变更列',
    change_type: '修改类型',
    alter_type: '修改类型',
    drop: '删除',
    drop_table: '删表',
    drop_column: '删列',
    drop_index: '删除索引',
    rename: '重命名',
    data: '数据迁移',
    backfill: '数据回填'
  };
  return map[(m.kind || '').toLowerCase()] || m.kind || '迁移';
}

/**
 * 版本差：给 DeltaPill 用的**整数档差**（大版本优先）。
 * 解析不出语义化版本时返回 null，调用方改用中性标签，不编数字。
 */
export function versionDelta(current?: string | number, target?: string | number): number | null {
  const parse = (raw?: string | number): number[] | null => {
    // 后端 version 是整数（如 3），也接受 v3 / 3.2 / v3.2.1
    const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/i.exec(String(raw ?? '').trim());
    return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
  };
  const a = parse(current);
  const b = parse(target);
  if (!a || !b) return null;
  for (let i = 0; i < 3; i += 1) {
    if (b[i] !== a[i]) return b[i] - a[i];
  }
  return 0;
}

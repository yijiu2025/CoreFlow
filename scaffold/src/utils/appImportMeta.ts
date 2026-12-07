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
import type { AppImportFileGroups, AppImportKeyStatus, AppImportMigration } from '@/api/system';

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

/** 密钥就绪状态的展示口径（`code` 是稳定标识，具体文案由调用方翻译） */
export interface KeyReadiness {
  tone: 'ok' | 'warn' | 'bad' | 'loading';
  /**
   * ready        就绪，可以导包
   * unconfirmed  就绪，但操作者没点过「已保存私钥」（可能是丢私钥，也可能是忘了点）
   * stale        就绪，但生效密钥用得太久，建议轮换
   * no-key       一把密钥都没有（**默认状态**：平台初始化后就是这样）
   * no-active    有密钥，但没有当前生效的那把
   * unknown      状态读取失败（**不拦截**：验签仍在服务端进行）
   */
  code: 'ready' | 'unconfirmed' | 'stale' | 'no-key' | 'no-active' | 'unknown';
  /** 当前生效密钥的短标识（列表里对眼睛友好，不展示全指纹） */
  keyIdShort: string;
}

/**
 * 就绪状态的一句话结论（中文串同时是 i18n key，`t(KEY_READINESS_TEXT[code])`）
 *
 * 🔴 收在这里而不是写在两个组件里：导入弹窗与密钥管理页都会显示同一件事，
 *    两处各写一份，改文案时必然漏一处，然后同一状态在两个页面说法不一样。
 */
export const KEY_READINESS_TEXT: Record<KeyReadiness['code'], string> = {
  ready: '已就绪',
  unconfirmed: '已就绪，但私钥未确认保存',
  stale: '已就绪，但签名密钥已使用较久',
  'no-key': '尚未生成，无法导入安装包',
  'no-active': '没有生效的密钥，无法导入安装包',
  unknown: '状态读取失败，导入时以服务端校验为准'
};

/** 每种异常状态「该怎么办」（就绪时为空串） */
export const KEY_READINESS_HINT: Record<KeyReadiness['code'], string> = {
  ready: '',
  unconfirmed: '私钥只在生成时出现一次。当时没保存就只能重新生成 —— 新密钥会接管，已发布的旧包仍可验。',
  stale: '签名密钥没有有效期，长期不轮换会扩大泄露窗口。建议去生成一把新密钥 —— 旧密钥会自动退休，已发布的旧包仍可验签。',
  'no-key': '导入前必须有一把生效的验签密钥：由超管在这里生成，公钥自动配置到服务器，私钥只下发一次。',
  'no-active': '当前没有生效的密钥（都已被撤销，或生效指向了不存在的密钥）。生成一把新密钥即可恢复导入。',
  unknown: '状态读不到不等于密钥有问题：验签仍由服务端完成，可以直接试着导入。'
};

/**
 * 密钥就绪状态 → 展示口径
 *
 * 🔴 `ready:false` 才拦上传。`warnings` 只是提示：
 *    它说明「私钥有没有真的存好」存疑，而**服务端验签不受影响**，
 *    拦下来会让「私钥还在别人机器上、只是忘了点确认」这种正常情况导不进包。
 *
 * @param status 服务端下发的状态（未加载完为 null）
 * @param failed 加载是否失败
 * @returns 展示口径
 */
export function keyReadinessOf(status: AppImportKeyStatus | null, failed = false): KeyReadiness {
  if (failed) return { tone: 'warn', code: 'unknown', keyIdShort: '' };
  if (!status) return { tone: 'loading', code: 'unknown', keyIdShort: '' };

  const keyIdShort = (status.activeKeyId || '').slice(0, 8);
  if (!status.ready) {
    return {
      tone: 'bad',
      code: status.reason === 'no-active' ? 'no-active' : 'no-key',
      keyIdShort
    };
  }
  const warnings = status.warnings || [];
  if (warnings.includes('private-key-unconfirmed')) return { tone: 'warn', code: 'unconfirmed', keyIdShort };
  /*
   * 天龄提示排在被确认之后：没确认说明「可能根本签不出包」，比"该轮换了"更急。
   * 两者都只是 warn —— 服务端验签不受影响，绝不能拦上传。
   */
  if (warnings.includes('key-age-stale') || warnings.includes('key-age-warn')) {
    return { tone: 'warn', code: 'stale', keyIdShort };
  }
  return { tone: 'ok', code: 'ready', keyIdShort };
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

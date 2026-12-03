/**
 * 防火墙配置「设置 → 生效」回归表
 *
 * 背景：`settings-validation.test.js` 只钉住 spec↔defaults 键集合与非法值清洗，
 * 并不保证"配置存进去后真的有人读"。历史上出现过 `enableUserRateLimit` 这种
 * 面板能写、后端从未读取的死键。本测试把它们一起钉住：
 *
 *   ① 动态：对 DEFENSE_SPEC 每个字段（含 geoRules / alert 子字段）PATCH 一个
 *      合法且不同于默认的值，断言读取器立即拿到它；
 *   ② 静态：每个字段在 framework / app 的业务源码（排除 config/ 本身）里
 *      必须有真实消费点，防止新增字段只挂 spec 不接线。
 *
 * PANEL_SPEC 的两个面板展示键单独标注状态，不混进 defense 的断言：
 *   - activeIpApi：兼容保留键，明确无业务消费方（面板读取仅做透传）；
 *   - showTrajectory：已接通前后端 —— app/firewall/config/panel.js 提供默认值与
 *     读取门面，GET /firewall/panel 供大屏（WALL）读取，两个前端页面切换时写回。
 *     见 panel-config.test.js 与 permission-403-integration.test.js。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
process.env.NODE_ENV = 'test';

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { describe, it, expect, beforeEach, afterAll, jest } from '@jest/globals';

const tmpFile = path.join(os.tmpdir(), `fw-effectiveness-test-${process.pid}.json`);

jest.unstable_mockModule('../../framework/config/paths.js', () => ({
  REPO_ROOT: os.tmpdir(),
  DATA_ROOT: os.tmpdir(),
  dataFile: () => tmpFile,
  ensureDataDir: () => {}
}));

const { DEFAULT_SECURITY_SETTINGS } = await import('../../framework/ingress/firewall/config/defaults.js');
const { DEFENSE_SPEC, PANEL_SPEC } = await import('../../framework/ingress/firewall/config/schema.js');
const { loadPersistedSettings, updatePersistedSettings } =
  await import('../../framework/ingress/firewall/config/persisted.js');
const { readSecuritySettings } = await import('../../framework/ingress/firewall/interface/config-access.js');

const DEFENSE = DEFAULT_SECURITY_SETTINGS.defense;

beforeEach(() => {
  fs.writeFileSync(
    tmpFile,
    JSON.stringify({ serverNode: {}, securitySettings: DEFAULT_SECURITY_SETTINGS }, null, 2),
    'utf-8'
  );
  loadPersistedSettings();
});

afterAll(() => {
  try {
    fs.unlinkSync(tmpFile);
  } catch {
    /* 临时文件可能已被清理 */
  }
});

/** 为 spec 生成一个合法、且尽量不同于默认值的测试值 */
function sampleValue(spec, defaultValue) {
  switch (spec.type) {
    case 'bool':
      return !defaultValue;
    case 'int': {
      const v = (spec.min ?? 1) + 1;
      return spec.max != null && v > spec.max ? spec.max : v;
    }
    case 'number':
      return (spec.min ?? 0) + 1;
    case 'string':
      return 'effectiveness-probe';
    case 'stringArray':
      return ['effectiveness-probe'];
    case 'enum':
      return spec.values.find(v => v !== defaultValue) ?? spec.values[0];
    default:
      throw new TypeError(`无法为 ${spec.type} 生成测试值`);
  }
}

/** 展平 DEFENSE_SPEC：顶层字段 + 两个 object 字段的子字段 */
const FIELDS = [];
for (const [key, spec] of Object.entries(DEFENSE_SPEC)) {
  if (spec.type === 'object') {
    for (const [subKey, subSpec] of Object.entries(spec.spec)) {
      FIELDS.push({ label: `defense.${key}.${subKey}`, key: subKey, spec: subSpec, parent: key });
    }
  } else {
    FIELDS.push({ label: `defense.${key}`, key, spec, parent: null });
  }
}

describe(`设置 → 读取回归表（${FIELDS.length} 个字段）`, () => {
  it.each(FIELDS)('$label 设置后立即被读取器拿到', ({ key, spec, parent }) => {
    const base = parent ? DEFENSE[parent] : DEFENSE;
    const value = sampleValue(spec, base[key]);

    const readValue = parent
      ? () => readSecuritySettings().defense[parent][key]
      : () => readSecuritySettings().defense[key];
    if (parent) {
      updatePersistedSettings({ defense: { [parent]: { [key]: value } } });
    } else {
      updatePersistedSettings({ defense: { [key]: value } });
    }
    expect(readValue()).toEqual(value);
  });
});

describe('静态消费点扫描（防止新增字段只挂 spec 不接线）', () => {
  function walk(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p, out);
      else if (entry.name.endsWith('.js')) out.push(p);
    }
    return out;
  }

  const root = path.resolve('src');
  const files = [...walk(path.join(root, 'framework/ingress/firewall')), ...walk(path.join(root, 'app/firewall'))]
    // 排除 config/ 自身（spec / defaults / 读写器不算"消费"）与测试
    .filter(p => !p.includes(`${path.sep}config${path.sep}`))
    .map(p => ({ name: path.relative(root, p), src: fs.readFileSync(p, 'utf-8') }));

  it(`扫描到 ${files.length} 个业务源码文件`, () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('每个 defense 字段（含嵌套）都有真实读取点', () => {
    const missing = FIELDS.filter(({ key }) => !files.some(f => new RegExp(`\\b${key}\\b`).test(f.src)));
    expect(missing.map(f => f.label)).toEqual([]);
  });

  it('PANEL_SPEC 的两个展示键状态明确（不算 defense 消费点）', () => {
    expect(Object.keys(PANEL_SPEC).sort()).toEqual(['activeIpApi', 'showTrajectory']);
    // activeIpApi：兼容保留、透传即可；showTrajectory：由 app/firewall/config/panel.js
    // 消费（默认值 + 读取门面），并经 GET /firewall/panel 下发到两个前端页面。
    // 两者都不参与 defense 消费点断言，但键集合变化必须被这条测试发现。
  });
});

/**
 * 槽位派生：从积木 Manifest 的 editor.fields / accept / display 自动生成模板 slots
 *
 * 设计原则（2026-12-12）：
 *   - 槽位不再由模板作者手配，积木开发时就决定了「收什么数据、显示什么」；
 *   - 模板只声明 blocks[]（装哪些积木、开关、顺序）+ 固定封面 cover；
 *   - slots 仍是数据层兼容载体（新建/编辑/详情、老模板、slotContents），
 *     保存时按所选积木 schema 自动补齐，运行时优先读积木 schema。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */

/**
 * @typedef {object} BlockManifestLike
 * @property {string} code
 * @property {string} [name]
 * @property {string} [ui]
 * @property {string} [accept]
 * @property {object} [editor]
 * @property {object} [display]
 */

const SLOT_KEY_PATTERN = /^[a-zA-Z0-9_-]{1,40}$/;

/**
 * 从单块积木 Manifest 派生数据槽位（0..n 条）
 *
 * 规则：
 *   - editor.fields 里 type:file / code → 文件槽位，accept 取积木 accept；
 *   - type:textarea|markdown → markdown 槽位；
 *   - type:json / array / string 等 → 「专属字段」的 meta 编辑器字段，不派生槽位；
 *   - source:item/meta 且 fields 为空 → 不派生槽位（读 item/条目 meta，不另收数据）；
 *   - 老积木没有 fields → 退化成一条「整块收集」槽位。
 *
 * @param {BlockManifestLike} block 积木 Manifest
 * @returns {Array<object>} 派生槽位数组
 */
function deriveSlotsFromBlock(block) {
  if (!block || typeof block !== 'object') return [];
  const code = String(block.code || '')
    .trim()
    .toLowerCase();
  if (!code) return [];

  const editor = block.editor && typeof block.editor === 'object' ? block.editor : {};
  const display = block.display && typeof block.display === 'object' ? block.display : {};
  const fields = Array.isArray(editor.fields) ? editor.fields : [];
  const blockName = String(block.name || code);
  const base = {
    block: code,
    editor: { ...editor },
    display: { ...display }
  };

  // 布局/元数据积木：source 指向 item/meta，fields 为空 → 不收集独立数据
  const source = typeof editor.source === 'string' ? editor.source : '';
  if (!fields.length && (source === 'item' || source === 'meta' || source === 'files')) {
    return [];
  }

  // 老积木 / 自定义积木未声明 fields：一条整块槽位
  if (!fields.length) {
    const type = block.ui === 'markdown' ? 'markdown' : 'file';
    return [
      {
        key: `slot_${code}`,
        label: blockName,
        role: blockRoleOf(code),
        type,
        ui: block.ui || (type === 'markdown' ? 'markdown' : 'image'),
        accept: type === 'markdown' ? '' : String(block.accept || '').slice(0, 300),
        required: false,
        hint: String(block.description || '').slice(0, 300),
        ...base
      }
    ];
  }

  return fields
    .filter(field => field && typeof field === 'object')
    .map((field, idx) => {
      const type = slotTypeOfField(String(field.type || ''));
      if (!type) return null;
      const key = String(field.key || `field_${idx + 1}`).trim() || `field_${idx + 1}`;
      const label = String(field.label || key).slice(0, 60);
      return {
        key: SLOT_KEY_PATTERN.test(key) ? key : `slot_${code}_${idx + 1}`,
        label,
        role: type === 'markdown' ? 'meta' : blockRoleOf(code),
        type,
        ui: type === 'markdown' ? 'markdown' : block.ui || 'image',
        accept: type === 'markdown' ? '' : String(block.accept || '').slice(0, 300),
        required: Boolean(field.required),
        hint: String(field.hint || '').slice(0, 300),
        ...base
      };
    })
    .filter(Boolean);
}

/**
 * 编辑字段 → 槽位类型
 *
 * 🔴 `json` / `array` / `string` 等是「专属字段」里的 meta 编辑器字段，
 *    不是要上传的文件槽。原先一律当 file，会把 layout-specbar 的 `specbar`
 *    派生成 ui="specbar" 的文件槽，被 slot 白名单拒绝 ⇒ 整个模板保存失败。
 *    这类字段由详情页直接读 meta，不进 slots。
 *
 * @param {string} type 字段类型
 * @returns {'file'|'markdown'|null} null = 不产生槽位
 */
function slotTypeOfField(type) {
  const raw = String(type || '')
    .trim()
    .toLowerCase();
  if (raw === 'markdown' || raw === 'textarea') return 'markdown';
  if (['json', 'array', 'string', 'number', 'boolean', 'object', 'color', 'enum'].includes(raw)) return null;
  return 'file';
}

/**
 * 积木编码 → 默认上传 role（后端 MIME 白名单按 role 走；自定义积木编码当 role）
 * @param {string} code 积木编码
 * @returns {string} role
 */
function blockRoleOf(code) {
  const map = {
    'image-preview': 'preview',
    'code-snippet': 'source',
    video: 'video',
    audio: 'audio',
    model3d: 'model',
    document: 'doc',
    markdown: 'meta',
    'any-file': 'attachment',
    'card-flow': 'preview'
  };
  return map[code] || String(code).slice(0, 32);
}

/**
 * 按模板 blocks[] 与积木清单，派生完整 slots[]（固定封面 cover 原样保留）
 *
 * - cover 始终保留（固定必需，不归任何积木）；
 * - 仅保留 blocks[] 里 enabled 的积木派生出的槽位（停用/删除 → 不进 slots）；
 * - 同 key 冲突时先到先得，后到加 _n 后缀。
 *
 * @param {Array<{code:string,enabled?:boolean,order?:number}>} templateBlocks 模板编排
 * @param {Array<BlockManifestLike>} blockManifests 积木清单（库）
 * @param {Array<object>} [existingSlots=[]] 现有 slots（保留 cover 等自定义 key）
 * @returns {Array<object>} 新 slots 数组
 */
function deriveTemplateSlots(templateBlocks, blockManifests, existingSlots = []) {
  const byCode = new Map();
  for (const b of blockManifests ?? []) {
    if (b && b.code) byCode.set(String(b.code).toLowerCase(), b);
  }

  const out = [];
  const seen = new Set();

  // ① 固定封面优先
  const cover = (existingSlots ?? []).find(s => s && s.key === 'cover');
  if (cover) {
    out.push({ ...cover });
    seen.add('cover');
  }

  // ② 按编排顺序派生
  const ordered = [...(templateBlocks ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const entry of ordered) {
    if (!entry || entry.enabled === false) continue;
    const code = String(entry.code || '')
      .trim()
      .toLowerCase();
    const manifest = byCode.get(code);
    if (!manifest) continue;
    for (const slot of deriveSlotsFromBlock(manifest)) {
      let key = slot.key;
      let n = 2;
      while (seen.has(key)) key = `${slot.key}_${n++}`.slice(0, 40);
      seen.add(key);
      out.push({ ...slot, key });
    }
  }

  return out;
}

export { deriveSlotsFromBlock, deriveTemplateSlots };

const slotDerive = { deriveSlotsFromBlock, deriveTemplateSlots };
export default slotDerive;

/**
 * 积木脚手架预设（纯数据，无 IO）
 *
 * 供 `npm run blocks:new -- <code> --preset <name>` 生成带示例契约的骨架：
 *   · fieldSchema：结构化字段示例（字符串 / 枚举 / 数组 / 对象 / Markdown）
 *   · fileSlots：文件槽位示例（slot / role / mimes 白名单 / accept / multiple / required）
 *
 * 预设只影响生成时的初始 manifest 与 README 提示，之后按实际业务修改；
 * 不参与种子生成逻辑，也不落库。
 *
 * @author yijiu2025
 * @since 2026-12-15
 */

/** 预设定义（dataContract 为深拷贝模板，调用方不可直接改常量） */
export const BLOCK_PRESETS = {
  blank: {
    label: '空白',
    description: '自定义积木：展示条目中的相关内容',
    groupId: 'other',
    sortOrder: 100,
    dataContract: {
      fieldSchema: [],
      fileSlots: [],
      specPrompt: '',
      sampleValues: {}
    }
  },
  gallery: {
    label: '图集展示',
    description: '展示条目的图片文件与说明文字（多图画廊）',
    groupId: 'visual',
    sortOrder: 100,
    dataContract: {
      fieldSchema: [
        { key: 'caption', type: 'string', label: '图集说明', hint: '显示在图集上方的一句话' },
        { key: 'columns', type: 'enum', label: '每行列数', values: ['2', '3', '4'] }
      ],
      fileSlots: [
        {
          slot: 'images',
          role: 'preview',
          label: '展示图',
          mimes: ['image/'],
          accept: 'image/*',
          multiple: true,
          required: true
        }
      ],
      specPrompt: '展示图来自 preview 文件槽位，说明文字写在 caption 字段。',
      sampleValues: {
        default: { caption: '示例图集说明', columns: '3' }
      }
    }
  },
  document: {
    label: '文档 / 附件',
    description: '展示 Markdown 正文并附带可下载的文件附件',
    groupId: 'doc',
    sortOrder: 100,
    dataContract: {
      fieldSchema: [
        { key: 'summary', type: 'markdown', label: '正文', hint: '支持 Markdown 语法' },
        { key: 'source', type: 'string', label: '来源', hint: '可选，标注原文出处' }
      ],
      fileSlots: [
        {
          slot: 'attachments',
          role: 'attachment',
          label: '附件',
          mimes: ['application/pdf', 'text/', 'image/'],
          accept: '.pdf,.txt,.md,.png,.jpg,.jpeg',
          multiple: true,
          required: false
        }
      ],
      specPrompt: '正文放在 summary（markdown），附件放 attachment 槽位。',
      sampleValues: {
        default: { summary: '## 示例正文\n\n这里是一段示例 Markdown。', source: '示例来源' }
      }
    }
  },
  structured: {
    label: '结构化字段',
    description: '只收集结构化字段、不接收文件（适合参数/提示词类积木）',
    groupId: 'other',
    sortOrder: 100,
    dataContract: {
      fieldSchema: [
        {
          key: 'prompt',
          type: 'string',
          label: '提示词',
          hint: '可执行的生成提示',
          required: true,
          searchable: true
        },
        { key: 'params', type: 'object', label: '参数' },
        { key: 'ratio', type: 'enum', label: '画幅', values: ['16:9', '4:3', '1:1'] },
        { key: 'tags', type: 'array', itemType: 'string', label: '要点' }
      ],
      fileSlots: [],
      specPrompt: '按 param/ratio/prompt 字段填写；不要新增未声明字段。',
      sampleValues: {
        default: { prompt: '示例提示词', ratio: '16:9', tags: ['示例', '卡片'] }
      }
    }
  }
};

/** 预设名称列表（用于错误提示与帮助） */
export function listPresetNames() {
  return Object.keys(BLOCK_PRESETS);
}

/**
 * 取预设（返回深拷贝，避免调用方修改常量）
 * @param {string} [name='blank'] 预设名
 * @returns {null | {name: string, label: string, description: string, groupId: string, sortOrder: number, dataContract: object}}
 */
export function getBlockPreset(name = 'blank') {
  const key = String(name || 'blank')
    .trim()
    .toLowerCase();
  const preset = BLOCK_PRESETS[key];
  if (!preset) return null;
  return {
    name: key,
    label: preset.label,
    description: preset.description,
    groupId: preset.groupId,
    sortOrder: preset.sortOrder,
    dataContract: JSON.parse(JSON.stringify(preset.dataContract))
  };
}

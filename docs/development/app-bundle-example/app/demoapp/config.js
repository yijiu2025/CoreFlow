/**
 * demoapp 应用配置（最小可运行示例）
 *
 * 真实项目在这里声明默认角色、OAuth 客户端、init 钩子等，完整字段见
 * docs/development/app-module.md。导入包里的 config.js 与直接放进
 * src/app/demoapp/config.js 的写法完全一致 —— 导入只是把文件搬到对应目录。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
const demoappConfig = {
  app_id: 'demoapp',
  name: '示例应用',
  builtin: false,
  description: '通过签名压缩包导入的最小示例应用',
  default_role: null
};

export default demoappConfig;

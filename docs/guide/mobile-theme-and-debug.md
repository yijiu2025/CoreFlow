# 手机端主题包与浏览器调试

管理前端（scaffold）的手机端有两套主题包，互不干扰；新增的「苹果玻璃」包把
所有页面的组件位置、间距、圆角、材质统一到一套样式层。本文讲怎么预览、怎么切换、
以及怎么让 AI/脚本直连你自己的 Chrome 观看调试。

## 两套手机主题包

| 包 id | 名称 | 视觉语言 | 目录 |
| --- | --- | --- | --- |
| `pocket` | 口袋版（微信风格） | 导航栏 + 底部 TabBar + cell 列表，绿色主操作 | `theme/themes/pocket/mobile/` |
| `glass` | 苹果玻璃 | 光斑舞台 + 半透明玻璃卡 + 吸顶导航 + 悬浮胶囊 TabBar，蓝色主操作 | `theme/themes/glass/mobile/` |

两套包共用同一份业务容器（`views/*`），差别只在版式与视觉：
业务 DOM 不复制，glass 包转发 default 版式，再由**统一样式层**换皮。

### glass 包的统一组件层

所有手机页面的位置与材质由包内三份样式收口（均在 `theme/themes/glass/mobile/admin/glass/`）：

| 文件 | 职责 |
| --- | --- |
| `glass.css` | 三根页与壳的组件：`gl-head / gl-search / gl-card / gl-row / gl-table / gl-btn / gl-tabbar` |
| `bridge.css` | 业务页桥接：把 default 的 `page__head / toolbar / panel / mlist / mcard / table` 映射到玻璃材质 |

改「所有页面统一的位置/间距/圆角」只改这两份文件，不要逐页改。

## 预览手机端

先起三端（见 [三端一键联调](./three-endpoints)），然后：

```
# 苹果玻璃（推荐）
http://admin.localhost:5175/?device=mobile&th=glass

# 微信口袋版
http://admin.localhost:5175/?device=mobile&th=pocket
```

- `device=mobile` 锁定手机设备（否则按视口宽度判定）
- `th=glass` 本次预览锁定主题包（不落盘）；要记住则在「我 → 界面风格」里选

真机调试：用 `*.localhost` 或 `admin.<你的内网IP>.nip.io`，保证 Cookie 隔离。

::: warning SSO 域名必须同族
`scaffold/.env.development` 的 `VITE_SSO_URL` 必须是 `http://oauth.localhost:5174`
（与本站 `admin.localhost` 同属 `.localhost`）。写成裸 `localhost:5174` 会因 Cookie
跨 host 卡在「正在加载安全登录」。两个 `.env` 文件已按此修正。
:::

## 直连自己的 Chrome 观看调试

`scripts/chrome-debug.mjs` 用 CDP（Chrome DevTools Protocol）直连浏览器，
Node 24 原生 `fetch` + `WebSocket`，无需安装 Playwright。

```bash
# 1) 启动一个带调试端口的独立 Chrome（独立 profile，不影响日常 Chrome 的登录态）
node scripts/chrome-debug-daemon.mjs        # 常驻；另开一个终端跑下面的命令

# 2) 打开手机预览
node scripts/chrome-debug.mjs open "http://admin.localhost:5175/?device=mobile&th=glass"

# 3) 常用调试命令
node scripts/chrome-debug.mjs list                       # 列出可调试标签页
node scripts/chrome-debug.mjs shot "" preview.png        # 390x844 手机视口截图
node scripts/chrome-debug.mjs cookie <sid>               # 注入现成 sid（跳过 SSO，直接登录测试）
node scripts/chrome-debug.mjs eval "document.title"      # 在当前页执行 JS
node scripts/chrome-debug.mjs eval "document.querySelector('[data-mauth-view]')?.getAttribute('data-mauth-view')"
```

CDP 端点固定在 `http://127.0.0.1:9222`，独立用户目录 `.chrome-debug-profile/`。
你在那个 Chrome 窗口里用自己账号登录，AI/脚本即可通过同一端口截图、读 DOM、验状态。

## 相关文档

- [三端一键联调](./three-endpoints) —— 启动/停止与 Cookie 隔离
- [快速上手](./quick-start) —— 环境、迁移、超级管理员

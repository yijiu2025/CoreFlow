/**
 * 一次性内容种子：GitHub 项目收藏 —— HaloTV
 *
 * 来源视频：抖音 @Null_｜HaloTV 作者 第 11 集《HaloTV 3.0 正式发布|全新启航》
 *   https://www.douyin.com/jingxuan?modal_id=7706496742577892067
 * 官方仓库：https://github.com/Null9797/halo-tv
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `github-favorite`「GitHub 项目收藏」（13 个积木，含 github-project 项目卡）；
 *   2. 集合「开源项目 / GitHub 收藏」；
 *   3. 条目「HaloTV：开源无广告电视桌面（基于 Aerial）」，visibility=admin_only（进入审核）；
 *   4. 5 张视频关键帧截图（gallery-image）+ 自包含 HTML 交互预览（media-html）+ 截图满版封面（role=cover）。
 *
 * 用法：node --env-file=.env scripts/vault/seed-github-halotv.mjs
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import { loadAllModels } from '../../src/framework/persistence/db/models.js';
import { getModel } from '../../src/framework/persistence/db/index.js';
import { logStdout } from '../../src/framework/support/log/index.js';
import templateService from '../../src/app/vault/services/template.service.js';
import collectionService from '../../src/app/vault/services/collection.service.js';
import itemService from '../../src/app/vault/services/item.service.js';
import fileService from '../../src/app/vault/services/file.service.js';
import itemDao from '../../src/app/vault/dao/item.dao.js';
import fileDao from '../../src/app/vault/dao/file.dao.js';
import { SHOTS, buildHtmlDemo, COVER_HTML } from './github-halotv-demo.mjs';

const TEMPLATE_CODE = 'github-favorite';
const TEMPLATE_BLOCKS = [
  'content-head',
  'media-block',
  'gallery-block',
  'file-block',
  'github-project',
  'workflow-block',
  'principles-block',
  'compare-block',
  'steps-block',
  'prompt-block',
  'checklist-block',
  'faq-block',
  'markdown-block',
  'links-block'
];

const ITEM_TITLE = 'HaloTV：开源无广告电视桌面（基于 Aerial）';
const ITEM_SUMMARY =
  'HaloTV 3.0 发布整理：干净无广告的电视首页、玻璃质感 Dock、静态/动态壁纸、可自由摆放的时钟天气、答题解锁的儿童模式、长辈模式与手机助手；基于 Aerial 二次开发，开源地址 github.com/Null9797/halo-tv（仓库当前已更新到 5.2）。';
const ITEM_TAGS = ['github', 'GitHub 项目', 'HaloTV', '电视桌面', 'Android TV', '开源软件', 'Aerial'];
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7706496742577892067';

const TEMPLATE_AI_PROMPT = `用于生成「GitHub 项目收藏 / 开源项目档案」类条目。要求：
1) 先用 github-project 积木写项目卡：repo / repoUrl / homepageUrl / downloadUrl、version / platform / language / license / stars、tagline / description、features（功能亮点数组）；地址只填 http/https，不编造网址与数据；
2) 用 compare-block 对比版本或替代方案，steps-block 写下载与安装步骤，principles-block 写使用 / 评估原则，checklist-block 写安装前检查项；
3) prompt-block 提供可直接复制的提示词（选版本 / 安装排障 / 二次开发评估），faq-block 回答常见问题；
4) markdown-block 存完整笔记与速查表，links-block 列官方仓库、官网、Releases、原视频与上游项目；
5) 以视频与官方仓库 README 为准，标注视频版本与仓库当前版本的差异。`;

const COLLECTION_DOC = `# GitHub 收藏

收集值得收藏的 GitHub 开源项目：用「GitHub 项目卡」积木集中展示项目功能、地址（仓库 / 官网 / 下载）与项目描述，再配版本对比、安装步骤和常见问题，方便自己回查，也方便直接交给 AI 了解和使用。

## 当前条目

- **HaloTV：开源无广告电视桌面（基于 Aerial）**：Null9797/halo-tv，视频介绍 3.0，仓库当前 5.2。

## 条目结构

1. **GitHub 项目卡**：项目名 / 一句话介绍 / 徽章（版本、平台、语言、协议、Star）/ 地址（可复制、可打开）/ 功能亮点 / 项目描述；
2. **版本对比与安装步骤**：标准版 / 守护版 / 轻量版怎么选，怎么装；
3. **常见问题与完整笔记**：视频讲了什么、仓库现在是什么状态、许可与注意事项。`;

/* ── 积木内容 ─────────────────────────────────────────────────────────── */

const projectOther = {
  tagline: '基于 Aerial 二次开发的开源 Android 电视桌面',
  description:
    'HaloTV 是一个把电视桌面做得干净、无广告、可自定义的开源项目：干净首页、玻璃质感 Dock、静态与动态壁纸、时钟天气自由布局、儿童模式与长辈模式、手机助手。视频发布于 2026-11-10，介绍 HaloTV 3.0；仓库当前已更新到 5.2，并新增双排桌面、控制中心编辑、按键映射、4K 视频屏保开关等能力。',
  features: [
    {
      title: '干净无广告首页',
      desc: '打开电视直接进入桌面，没有推荐流和广告位；首页信息由你决定怎么摆。'
    },
    {
      title: '玻璃质感 Dock',
      desc: '底栏应用可自定义，长方形 / 正方形 / 圆形图标自由切换，Dock 与应用图标圆角同步调整。'
    },
    {
      title: '静态与动态壁纸',
      desc: '可选择在线或本地壁纸；视频屏保默认最高 1080p，4K 需在「壁纸与屏保」中阅读 15 秒提示后手动开启。'
    },
    {
      title: '时钟天气自由布局',
      desc: '时间、日期、天气可放在左侧 / 居中 / 右侧 / 状态栏或隐藏；支持农历、最高最低温与桌面文字颜色。'
    },
    {
      title: '儿童模式',
      desc: '家长选应用、设每日时长；小朋友用遥控器答题，每轮 5 题答对 4 题解锁观看时间，奖励仍受每日总时长限制。'
    },
    {
      title: '长辈模式',
      desc: '让常用应用更好找、界面更简单，适合家里长辈使用。'
    },
    {
      title: '手机助手',
      desc: '手机与电视同一 Wi-Fi 即可连接：上传照片与视频、更换应用图标、调整桌面设置、推送更新包（电视需支持网络调试）。'
    },
    {
      title: '三种版本',
      desc: '标准版 / 守护版支持 Android 5.0+；轻量版 Lite 3.0 为 Android 4.0–4.4 设备准备，仅支持本地视频屏保。'
    },
    {
      title: '基于 Aerial 二次开发',
      desc: '保留原版权与 MIT 许可，由 Null_ 整理发布；个人与家庭免费使用，二次开发与分发规则见仓库许可文档。'
    },
    {
      title: '5.x 新增能力',
      desc: '双排桌面（每排 4–8 个应用）、控制中心编辑、按键映射一键打开应用、神奇 App 效果随选中应用变化、4K 视频屏保开关。'
    }
  ],
  repo: 'Null9797/halo-tv',
  repoUrl: 'https://github.com/Null9797/halo-tv',
  homepageUrl: 'https://halo-tv.pages.dev/',
  downloadUrl: 'https://github.com/Null9797/halo-tv/releases',
  version: '5.2（视频介绍 3.0）',
  platform: 'Android 5.0+（轻量版 Android 4.0+）',
  language: 'HTML / Android',
  license: 'HaloTV + MIT（个人与家庭免费）',
  stars: '约 1.8k（2026-12 观察）',
  note: '视频发布于 2026-11-10，介绍 HaloTV 3.0；仓库当前最新版本为 5.2。下载、升级与二次开发规则以仓库 README、LICENSE-SCOPE.md 与 Releases 为准。'
};

const workflowOther = {
  title: '从下载到用上 HaloTV：5 步',
  subtitle: '先选对版本，再安装并用手机助手把桌面调成顺手的样貌',
  stages: [
    {
      no: '01',
      name: '确认电视系统',
      tool: '电视设置 / 关于本机',
      description:
        '查看电视 Android 版本与是否限制第三方桌面：Android 5.0+ 优先标准版；电视限制第三方桌面时尝试守护版；Android 4.0–4.4 老设备选轻量版。',
      output: '确定的版本选择',
      hint: '首次安装优先标准版，不要一次装多个版本'
    },
    {
      no: '02',
      name: '下载安装包',
      tool: 'GitHub Releases / 官网',
      description:
        '从 GitHub Releases 或官网下载对应版本 APK（如 HaloTV-5.2-standard.apk），也可以走官网提供的网盘入口；核对 Releases 里的 SHA-256 校验值。',
      output: '对应版本的 APK',
      hint: '只从官方仓库 / 官网 / 官方网盘入口下载'
    },
    {
      no: '03',
      name: '安装到电视',
      tool: 'U 盘 / 电视文件管理器',
      description: '把 APK 拷到 U 盘或通过电视端文件管理器安装；必要时在电视设置中允许安装未知来源应用。',
      output: '电视上可启动的 HaloTV',
      hint: '已安装独立版请选相同类型覆盖升级'
    },
    {
      no: '04',
      name: '手机助手连接（可选）',
      tool: 'HaloTV 手机助手',
      description:
        '手机与电视连接同一 Wi-Fi，电视开启网络调试；用手机助手搜索或手动连接电视，上传照片视频、更换应用图标、调整桌面设置、推送更新包。',
      output: '手机与电视配对完成',
      hint: 'Android 助手 3.0 支持 Android 8.0+；iOS 助手 2.0 需 iOS 16+ 自签'
    },
    {
      no: '05',
      name: '首次设置与升级',
      tool: '桌面设置 / 控制中心',
      description:
        '选壁纸与屏保、摆放时钟天气、配置儿童模式应用与每日时长、开启长辈模式；需要 4K 视频屏保时在「壁纸与屏保」阅读提示后手动开启。',
      output: '顺手的家庭电视桌面',
      hint: '4.x 首次升级可能切换为神奇 App；4K 视频默认最高 1080p'
    }
  ],
  note: 'HaloTV 基于 Aerial 二次开发：保留原版权与 MIT 许可，个人与家庭免费使用；新增内容的使用、修改、分发与商业授权规则见仓库 LICENSE-SCOPE.md。'
};

const principlesOther = {
  title: '用 HaloTV 前要确认的 5 件事',
  subtitle: '选对版本、核对来源、按原版别升级、尊重许可、照顾家人',
  principles: [
    {
      no: '01',
      title: '先看 Android 版本与桌面限制',
      rule: 'Android 5.0+ 用标准版；电视限制第三方桌面 / 容易被杀后台再试守护版；Android 4.0–4.4 老设备用轻量版。',
      why: '不同版本适配的设备与系统能力不同，装错版本会出现无法启动、桌面被杀或功能缺失。',
      example: '老电视 Android 4.4 → 下载 Lite 3.0 / 5.x 轻量版；新电视 → 标准版。',
      antiPattern: '不看系统版本直接装标准版，结果老电视打不开或卡死。'
    },
    {
      no: '02',
      title: '只从官方渠道下载并校验',
      rule: '从 GitHub Releases、官网 halo-tv.pages.dev 或官网列出的网盘入口下载，并核对 Releases 的 SHA-256 校验值。',
      why: '第三方转包可能被二次打包或植入广告 / 恶意代码；开源项目也需要注意来源可信。',
      example: '在 Releases 页面对照 SHA256SUMS-5.2.txt 校验 APK。',
      antiPattern: '从群里转发的网盘链接随便下载一个「破解版」。'
    },
    {
      no: '03',
      title: '按原版别覆盖升级',
      rule: '已安装独立版请选相同类型（标准 / 守护 / 轻量）覆盖升级；升级前确认版本说明。',
      why: '不同版本之间互相覆盖可能导致配置丢失或无法启动；4.x 首次升级还可能切换为神奇 App。',
      example: '原来装的是标准版，就继续下载新版本标准版覆盖安装。',
      antiPattern: '标准版上直接覆盖安装守护版 / 轻量版。'
    },
    {
      no: '04',
      title: '尊重开源协议与版权',
      rule: 'HaloTV 基于 Aerial 二次开发，保留原版权和 MIT 许可；个人与家庭免费使用，二次开发、分发与商业授权按 LICENSE-SCOPE.md 执行。',
      why: '开源不等于无限制；尊重许可才能让项目持续维护，也避免商业使用风险。',
      example: '分享时保留未经修改的官方原包；二次开发前先阅读 LICENSE-SCOPE.md 与 LICENSE-HaloTV.md。',
      antiPattern: '去掉作者信息后打包售卖，或把项目当作完全自有作品分发。'
    },
    {
      no: '05',
      title: '给家人用要设好边界',
      rule: '儿童模式配置可用应用与每日时长，长辈模式只留常用应用；4K 视频屏保需要手动确认开启。',
      why: '电视是家庭共享设备，儿童观看时长与内容范围需要家长控制；4K 视频对带宽与设备有要求。',
      example: '给孩子设 30 分钟/天，答题解锁仍在总时长内；给长辈开启长辈模式并隐藏不常用应用。',
      antiPattern: '儿童模式不设时长，或把不常用应用全堆在首页。'
    }
  ],
  note: '以上以视频（3.0）与仓库当前 README（5.2）为准；实际功能与下载链接请以仓库最新说明为准。'
};

const compareOther = {
  columns: [
    { title: '标准版', note: 'Android 5.0+ · 首次安装优先' },
    { title: '守护版', note: 'Android 5.0+ · 电视限制第三方桌面时' },
    { title: '轻量版 Lite', note: 'Android 4.0+ · 老电视 / 低配设备' }
  ],
  rows: [
    {
      label: '适用设备',
      cell1: '大多数 Android 5.0+ 电视 / 盒子',
      cell2: '限制第三方桌面、桌面容易被系统杀掉的电视',
      cell3: 'Android 4.0–4.4 老电视或配置较低设备'
    },
    {
      label: '主要特点',
      cell1: '完整功能：首页、玻璃 Dock、壁纸、儿童 / 长辈模式、手机助手',
      cell2: '在标准版基础上强化桌面守护，尽量保持桌面常驻',
      cell3: '轻量实现，Lite 3.0 为 Android 4.0–4.4 准备'
    },
    {
      label: '视频屏保',
      cell1: '支持静态 / 动态壁纸；4K 视频屏保需手动开启',
      cell2: '同标准版，按当前版本说明为准',
      cell3: '仅支持本地视频屏保'
    },
    {
      label: '安装建议',
      cell1: '首次安装优先选标准版',
      cell2: '标准版桌面被系统限制 / 替换时再试守护版',
      cell3: '系统版本低于 5.0 时选轻量版'
    }
  ],
  summary:
    '一句话选版本：新电视先装标准版；电视限制第三方桌面试守护版；Android 4.0–4.4 老设备选轻量版。已安装独立版请按原版别覆盖升级。'
};

const stepsOther = {
  steps: [
    {
      title: '确认电视 Android 版本',
      description: '在电视「设置 → 关于本机 / 系统信息」查看 Android 版本，并确认是否允许安装第三方桌面。',
      command: '',
      note: 'Android 5.0+ 标准版 / 守护版；4.0–4.4 轻量版'
    },
    {
      title: '打开 GitHub Releases 或官网下载',
      description: '下载对应版本 APK（如标准版 HaloTV-5.2-standard.apk）；也可从官网网盘入口下载，并核对 SHA-256。',
      command: 'https://github.com/Null9797/halo-tv/releases',
      note: '只从官方仓库 / 官网 / 官方网盘入口下载'
    },
    {
      title: '安装 APK 到电视',
      description: '用 U 盘或电视端文件管理器安装 APK；如系统拦截，在设置中允许安装未知来源应用。',
      command: '',
      note: '已安装独立版请选相同类型覆盖升级'
    },
    {
      title: '用手机助手连接（可选）',
      description: '手机与电视连接同一 Wi-Fi，电视开启网络调试；打开 HaloTV 手机助手搜索或手动连接电视。',
      command: '',
      note: '可传照片视频、更换应用图标、调整桌面设置、推送更新包'
    },
    {
      title: '完成首次设置',
      description:
        '选择壁纸与屏保、摆放时钟天气、配置儿童模式应用与时长、开启长辈模式；需要 4K 视频屏保时在设置中阅读提示后手动开启。',
      command: '',
      note: '4K 视频默认最高 1080p'
    }
  ]
};

const promptOther = {
  items: [
    {
      title: '帮我选 HaloTV 版本',
      prompt:
        '我想给家里的电视安装 HaloTV，电视系统是 Android {版本号}，品牌是 {品牌型号}，{是否允许安装第三方桌面 / 是否会被系统替换桌面}。请根据 HaloTV 仓库说明，帮我选择标准版 / 守护版 / 轻量版，并说明理由、下载地址与安装前需要检查的事项。不要编造不存在的下载链接。',
      hint: '把版本号、品牌型号和桌面限制情况填进去'
    },
    {
      title: 'HaloTV 安装排障助手',
      prompt:
        '我在电视上安装 HaloTV 遇到问题：{现象，例如安装被拦截 / 安装后桌面不显示 / 手机助手搜不到电视 / 升级后变成神奇 App / 4K 视频屏保找不到开关}。请按 HaloTV 官方文档给出排查步骤：先确认 Android 版本与版本类型，再检查安装来源与网络调试、覆盖升级规则与设置路径。给出可执行的步骤，不要建议下载非官方安装包。',
      hint: '把具体现象替换进去，按官方文档排障'
    },
    {
      title: '基于 HaloTV 二次开发评估',
      prompt:
        '我想基于 HaloTV（https://github.com/Null9797/halo-tv）做二次开发 / 定制电视桌面，目标是 {目标功能}。请先阅读它的 README 与 LICENSE-SCOPE.md，说明：1) 项目技术栈与可复用模块；2) 上游 Aerial 的关系与保留版权要求；3) 个人 / 家庭 / 商业使用的许可边界；4) 实现目标功能的改动点与风险；5) 建议的验证清单。',
      hint: '二开前先确认许可范围与保留版权要求'
    }
  ]
};

const checklistOther = {
  title: 'HaloTV 安装前检查清单',
  groups: [
    {
      title: '设备确认',
      items:
        '[ ] 已查看电视 Android 版本（5.0+ 标准版 / 守护版；4.0–4.4 轻量版）\n[ ] 已确认电视是否允许安装第三方桌面\n[ ] 已确认电视剩余存储空间足够安装 APK\n[ ] 已了解 4.x 升级可能切换为神奇 App'
    },
    {
      title: '下载与校验',
      items:
        '[ ] 从 GitHub Releases、官网或官网列出的网盘入口下载\n[ ] 下载的是对应版本类型（标准 / 守护 / 轻量）\n[ ] 已核对 Releases 的 SHA-256 校验值\n[ ] 升级时选择与原版别相同的安装包覆盖'
    },
    {
      title: '安装与设置',
      items:
        '[ ] 电视允许安装未知来源应用（如需）\n[ ] 需要手机助手时，手机与电视在同一 Wi-Fi 且电视开启网络调试\n[ ] 已按家人需要配置儿童模式（可用应用 + 每日时长）\n[ ] 已决定是否开启长辈模式与 4K 视频屏保'
    }
  ]
};

const faqOther = {
  items: [
    {
      question: 'HaloTV 免费吗？',
      answer:
        '个人与家庭免费使用，可免费分享未经修改的官方原包。新增内容的使用、修改、分发、商业授权和品牌使用规则见仓库 `LICENSE-SCOPE.md` 与 `LICENSE-HaloTV.md`；历史 MIT 和第三方授权保持不变。'
    },
    {
      question: '标准版、守护版、轻量版怎么选？',
      answer:
        '首次安装优先 **标准版**（Android 5.0+）；电视系统限制第三方桌面或桌面容易被系统杀掉时试 **守护版**（Android 5.0+）；Android 4.0–4.4 老电视选 **轻量版 Lite**（仅支持本地视频屏保）。已安装独立版请按原版别覆盖升级。'
    },
    {
      question: 'HaloTV 和 Aerial 是什么关系？',
      answer:
        'HaloTV 基于 [Aerial](https://github.com/pengchujin/aerial-tv) 二次开发，由 Null_ 整理发布；保留原版权和 MIT 许可。仓库 README 的开源致谢与 NOTICE 文档列有上游与第三方授权信息。'
    },
    {
      question: '儿童模式怎么解锁观看时间？',
      answer:
        '家长先选应用、设每日时长；小朋友用遥控器答题，每轮 5 题，答对 4 题解锁观看时间，奖励仍受每日总时长限制。这样看一会儿也能动动脑。'
    },
    {
      question: '4K 视频屏保怎么开启？',
      answer: '视频默认最高 1080p。需要在电视「壁纸与屏保」里阅读 15 秒提示后手动开启 4K；轻量版仅支持本地视频屏保。'
    },
    {
      question: '手机助手怎么连接电视？',
      answer:
        '让手机与电视连接同一家庭网络，电视开启网络调试；打开 HaloTV 手机助手搜索或手动连接电视。当前 Android 助手 3.0 支持 Android 8.0+，iOS 助手 2.0 支持 iOS 16+（需自签）。'
    }
  ]
};

const markdownDocs = [
  {
    title: '完整笔记：HaloTV 3.0 发布与项目档案',
    content: `> 来源视频：抖音 @Null_｜HaloTV 作者 · 第 11 集《HaloTV 3.0 正式发布|全新启航》
> 发布时间：2026-11-10 · 合集《HaloTV电视桌面》第 11 集
> 视频链接：<${SOURCE_URL}>
> 官方仓库：<https://github.com/Null9797/halo-tv> · 官网：<https://halo-tv.pages.dev/>
> 数据说明：视频介绍 HaloTV 3.0；仓库 README 当前已更新至 5.2，本文同时标注两处信息。

## 一句话总结

HaloTV 是一个基于 Aerial 二次开发的开源 Android 电视桌面：把电视桌面做得干净、无广告、可自定义——干净首页、玻璃质感 Dock、静态与动态壁纸、自由摆放的时钟天气、答题解锁的儿童模式、长辈模式与手机助手。

## 视频讲了什么（HaloTV 3.0）

- **全新设计**：干净无广告的首页；玻璃质感 Dock；静态与动态壁纸；
- **时钟天气自由布局**：时钟、日期、天气的位置可以按自己的习惯安排（视频画面展示左侧 / 居中 / 右侧 / 状态栏 / 隐藏，支持农历、最高最低温、桌面文字颜色）；
- **儿童模式重新设计**：家长选应用、设时长；小朋友用遥控器答题，每轮 5 题答对 4 题解锁观看时间，奖励仍受每日总时长限制；
- **手机助手**：手机传照片、改设置、推送更新；长辈模式让常用应用更好找；
- **Lite 3.0 同步更新**：为 Android 4.0–4.4 设备准备；
- **来源与致谢**：基于 Aerial 二次开发，感谢原作者和每一位提出反馈的用户；
- 标签：#Halotv #Halotv3.0 #开源软件 #电视桌面 #数码科技。

## 仓库当前状态（README 5.2）

- **仓库**：\`Null9797/halo-tv\`，GitHub 约 1.8k Star（2026-12 观察）；官网 <https://halo-tv.pages.dev/>；
- **版本**：当前最新正式版 5.2；提供 **标准版 / 守护版**（Android 5.0+）与 **轻量版 Lite**（Android 4.0+）；
- **底栏与控制中心**：自定义底栏一排 4–8 个应用，长方形 / 正方形 / 圆形图标随意切换；控制中心可替换或隐藏快捷入口；
- **壁纸与屏保**：在线或本地壁纸；4K 视频屏保默认最高 1080p，需在「壁纸与屏保」阅读 15 秒提示后手动开启；轻量版仅支持本地视频屏保；
- **双排桌面**：每排可放 4–8 个应用；按键映射可在桌面一键打开应用；
- **神奇 App**：图标形状跟随选项、选中应用时壁纸 / 效果变化；
- **手机助手**：Android 助手 3.0（Android 8.0+）与 iOS 助手 2.0（iOS 16+，需自签），支持同一 Wi-Fi 连接电视、安装 HaloTV、传照片、改设置、推送更新包；
- **源码与协议**：电视源码 ZIP、Android / iOS 助手源码 ZIP 在 Releases / 官网提供；HaloTV 基于 [Aerial](https://github.com/pengchujin/aerial-tv) 二次开发，保留原版权与 MIT 许可；个人与家庭免费使用，其余规则见 \`LICENSE-SCOPE.md\` 与 \`LICENSE-HaloTV.md\`。

## 功能亮点

1. **干净无广告首页**：打开电视直接进入桌面，没有推荐流和广告位；
2. **玻璃质感 Dock**：底栏应用可自定义，图标圆角与形状同步；
3. **静态与动态壁纸**：在线 / 本地壁纸，视频屏保；
4. **时钟天气自由布局**：左侧 / 居中 / 右侧 / 状态栏 / 隐藏；
5. **儿童模式**：家长选应用、设时长，答题解锁；
6. **长辈模式**：常用应用更好找；
7. **手机助手**：传照片、改设置、推更新；
8. **三种版本**：标准版 / 守护版 / 轻量版，覆盖 Android 4.0+ 老设备；
9. **开源可二开**：基于 Aerial，保留版权与许可说明。

## 下载与安装

1. 确认电视 Android 版本与是否限制第三方桌面；
2. 从 [GitHub Releases](https://github.com/Null9797/halo-tv/releases) 或 [官网](https://halo-tv.pages.dev/#download) 下载对应版本 APK（如 \`HaloTV-5.2-standard.apk\`），核对 SHA-256；
3. 用 U 盘或电视文件管理器安装 APK，必要时允许未知来源应用；
4. 需要手机助手时：同一 Wi-Fi + 电视开启网络调试，用手机助手搜索或手动连接；
5. 首次设置：壁纸与屏保、时钟天气、儿童模式 / 长辈模式；4K 视频屏保需手动开启。

> 升级前请留意：按原版别覆盖升级；从 4.x 首次升级可能切换为神奇 App；4K 视频默认最高 1080p。

## 许可与使用边界

- HaloTV 基于 [Aerial](https://github.com/pengchujin/aerial-tv) 二次开发，保留原版权和 MIT 许可；
- 个人与家庭免费使用，可免费分享未经修改的官方原包；
- 新增内容的使用、修改、分发、商业授权和品牌使用规则见仓库 \`LICENSE-SCOPE.md\` 与 \`LICENSE-HaloTV.md\`；
- 历史 MIT 和第三方授权保持不变；开源致谢见仓库 \`docs/NOTICE.md\`。

## 参考

- GitHub：<https://github.com/Null9797/halo-tv>
- 官网：<https://halo-tv.pages.dev/>
- 安装教程：<https://github.com/Null9797/halo-tv/blob/main/INSTALL.md>
- Aerial 上游：<https://github.com/pengchujin/aerial-tv>
- 原视频：<${SOURCE_URL}>`
  },
  {
    title: '速查表：版本对比与安装步骤',
    content: `## 版本对比

| 版本 | Android 要求 | 适合设备 | 特点 |
| --- | --- | --- | --- |
| 标准版 | Android 5.0+ | 大多数电视 / 盒子，首次安装优先 | 完整功能：首页、玻璃 Dock、壁纸、儿童 / 长辈模式、手机助手 |
| 守护版 | Android 5.0+ | 电视限制第三方桌面、桌面容易被杀 | 强化桌面守护，保持桌面常驻 |
| 轻量版 Lite | Android 4.0+ | Android 4.0–4.4 老电视 / 低配设备 | 轻量实现；仅支持本地视频屏保 |

## 安装步骤速查

1. 电视「设置 → 关于本机」确认 Android 版本；
2. 打开 <https://github.com/Null9797/halo-tv/releases> 或 <https://halo-tv.pages.dev/> 下载对应版本 APK；
3. 核对 Releases 里的 SHA-256；
4. U 盘 / 电视文件管理器安装；必要时允许未知来源应用；
5. 手机助手：同一 Wi-Fi + 电视开启网络调试 → 手机助手搜索 / 手动连接；
6. 首次设置：壁纸与屏保、时钟天气、儿童模式、长辈模式；4K 视频屏保需在「壁纸与屏保」阅读 15 秒提示后手动开启。

## 注意事项

- 按原版别覆盖升级（标准 / 守护 / 轻量）；
- 从 4.x 首次升级可能切换为神奇 App；
- 视频默认最高 1080p，4K 需手动开启；
- 轻量版仅支持本地视频屏保；
- 个人与家庭免费使用；二开 / 分发 / 商业授权看 \`LICENSE-SCOPE.md\`。`
  }
];

const linksOther = {
  links: [
    {
      title: 'GitHub — Null9797/halo-tv',
      url: 'https://github.com/Null9797/halo-tv',
      description: 'HaloTV 官方仓库：README、下载、安装教程、源码与许可说明',
      tag: 'GitHub 仓库'
    },
    {
      title: 'HaloTV 官网',
      url: 'https://halo-tv.pages.dev/',
      description: '官网下载入口、实机画面、手机助手与安装指南',
      tag: '官网'
    },
    {
      title: 'GitHub Releases — HaloTV',
      url: 'https://github.com/Null9797/halo-tv/releases',
      description: '标准版 / 守护版 / 轻量版 APK、源码 ZIP 与 SHA-256 校验值',
      tag: '下载'
    },
    {
      title: 'Aerial — 上游项目',
      url: 'https://github.com/pengchujin/aerial-tv',
      description: 'HaloTV 基于 Aerial 二次开发，保留原版权与 MIT 许可',
      tag: '上游项目'
    },
    {
      title: '原视频：HaloTV 3.0 正式发布（@Null_｜HaloTV 作者 第 11 集）',
      url: SOURCE_URL,
      description: '2026-11-10 · 本条目来源视频',
      tag: '来源视频'
    },
    {
      title: 'HaloTV 安装教程（INSTALL.md）',
      url: 'https://github.com/Null9797/halo-tv/blob/main/INSTALL.md',
      description: '按设备查看安装说明与常见问题排查',
      tag: '安装教程'
    }
  ]
};

const blockMap = {
  'content-head': {},
  'media-block': {},
  'file-block': {},
  'github-project': projectOther,
  'workflow-block': workflowOther,
  'principles-block': principlesOther,
  'compare-block': compareOther,
  'steps-block': stepsOther,
  'prompt-block': promptOther,
  'checklist-block': checklistOther,
  'faq-block': faqOther,
  'markdown-block': { documents: markdownDocs, toc: true },
  'links-block': linksOther
};

/* ── 落库 ─────────────────────────────────────────────────────────────── */

async function resolveActor() {
  const Role = getModel('Role');
  const UserRole = getModel('UserRole');
  const role = await Role.findOne({ where: { code: 'superadmin', app_id: 'GLOBAL' }, raw: true });
  if (role) {
    const hit = await UserRole.findOne({
      where: { role_id: role.id, delete_version: 0 },
      order: [['user_id', 'ASC']],
      raw: true
    });
    if (hit?.user_id) return Number(hit.user_id);
  }
  const User = getModel('User');
  const user = await User.findOne({ order: [['id', 'ASC']], raw: true, attributes: ['id'] });
  if (!user) throw new Error('没有可用用户，无法确定创建者');
  return Number(user.id);
}

async function ensureTemplate(actorId) {
  const ctx = { actorId, roles: ['superadmin'], permissions: {} };
  const existing = await templateService.getTemplate(TEMPLATE_CODE).catch(() => null);
  const blocks = TEMPLATE_BLOCKS.map((blockCode, index) => ({
    blockCode,
    sortOrder: (index + 1) * 10,
    enabled: true,
    config: {}
  }));
  const input = {
    code: TEMPLATE_CODE,
    category: '开源项目',
    name: 'GitHub 项目收藏',
    description:
      'GitHub 开源项目收藏模板：GitHub 项目卡（功能 / 地址 / 描述）、使用流程、版本对比、安装步骤、提示词、检查清单、FAQ、完整笔记与链接。',
    tags: ['github', 'GitHub 项目', '开源项目', '项目收藏', '开源工具'],
    version: '1.0',
    visibility: 'public',
    aiPrompt: TEMPLATE_AI_PROMPT,
    enabled: true,
    sortOrder: 70,
    blocks
  };
  if (existing) {
    const updated = await templateService.updateTemplate({ ...ctx, code: TEMPLATE_CODE, input });
    logStdout(`♻️  模板已更新：${TEMPLATE_CODE}（${updated.blocks.length} 块积木）`);
    return updated;
  }
  const created = await templateService.createTemplate({ ...ctx, input });
  logStdout(`✅ 模板已创建：${TEMPLATE_CODE}（${created.blocks.length} 块积木）`);
  return created;
}

async function ensureCollection(actorId) {
  const Collection = getModel('VaultCollection');
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  let parent = await Collection.findOne({ where: { parentId: null, name: '开源项目' }, raw: true });
  if (!parent) {
    const created = await collectionService.create({
      ...ctx,
      input: { name: '开源项目', description: '值得收藏的开源项目与工具合集', sortOrder: 30 }
    });
    parent = { id: created.id };
    logStdout(`✅ 已创建父集合：开源项目（id=${created.id}）`);
  }
  let child = await Collection.findOne({ where: { parentId: Number(parent.id), name: 'GitHub 收藏' }, raw: true });
  if (!child) {
    const created = await collectionService.create({
      ...ctx,
      input: {
        name: 'GitHub 收藏',
        parentId: Number(parent.id),
        description: 'GitHub 开源项目收藏：功能、地址与项目描述',
        docMd: COLLECTION_DOC,
        sortOrder: 10
      }
    });
    child = { id: created.id };
    logStdout(`✅ 已创建子集合：GitHub 收藏（id=${created.id}）`);
  } else {
    await collectionService.update({
      ...ctx,
      id: child.id,
      input: {
        description: 'GitHub 开源项目收藏：功能、地址与项目描述',
        docMd: COLLECTION_DOC
      }
    });
    logStdout(`♻️  子集合已更新：GitHub 收藏（id=${child.id}）`);
  }
  return { parentId: Number(parent.id), collectionId: Number(child.id) };
}

function buildBlocks() {
  return TEMPLATE_BLOCKS.map(blockCode => ({ blockCode, other: blockMap[blockCode] || {} }));
}

async function ensureItem(actorId, collectionId) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  const Item = getModel('VaultItem');
  const existing = await Item.findOne({ where: { title: ITEM_TITLE, deletedAt: null }, raw: true });
  if (existing) {
    const result = await itemService.updateItem({
      ...ctx,
      publicId: existing.publicId,
      input: {
        summary: ITEM_SUMMARY,
        tags: ITEM_TAGS,
        collectionId,
        visibility: 'admin_only',
        blocks: buildBlocks()
      }
    });
    logStdout(`♻️  条目已更新：${existing.publicId}`);
    return result.item;
  }
  const result = await itemService.createItem({
    ...ctx,
    input: {
      templateCode: TEMPLATE_CODE,
      title: ITEM_TITLE,
      summary: ITEM_SUMMARY,
      tags: ITEM_TAGS,
      collectionId,
      visibility: 'admin_only',
      blocks: buildBlocks()
    }
  });
  logStdout(`✅ 条目已创建：${result.item.publicId}`);
  return result.item;
}

async function ensureFile(actorId, publicId, { role, content, filename, coverType }) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const buffer = Buffer.from(content, 'utf8');
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === role);
  if (existing.some(f => f.sha256 === sha)) {
    logStdout(`♻️  ${role} 已是最新（index 0）`);
    return;
  }
  if (role === 'cover' || role === 'media-html') {
    let remaining = existing.length;
    while (remaining > 0) {
      await fileService.removeFile({
        viewerId: actorId,
        roles: ['superadmin'],
        permissions: {},
        publicId,
        role,
        index: 0
      });
      remaining -= 1;
    }
  }
  const view = await fileService.upload({
    item: row,
    role,
    buffer,
    filename,
    clientMime: 'text/html',
    coverType
  });
  logStdout(`✅ ${role} 已上传：index=${view.index} mime=${view.mime} name=${view.name}`);
}

async function ensureImages(actorId, publicId) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'gallery-image');
  const incoming = SHOTS.map(shot => ({
    shot,
    buffer: shot.buffer,
    sha: crypto.createHash('sha256').update(shot.buffer).digest('hex')
  }));
  const same =
    existing.length === incoming.length && incoming.every((item, i) => existing[i] && existing[i].sha256 === item.sha);
  if (same) {
    logStdout('♻️  gallery-image 截图已是最新');
    return;
  }
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({
      viewerId: actorId,
      roles: ['superadmin'],
      permissions: {},
      publicId,
      role: 'gallery-image',
      index: 0
    });
    remaining -= 1;
  }
  for (const item of incoming) {
    const view = await fileService.upload({
      item: row,
      role: 'gallery-image',
      buffer: item.buffer,
      filename: item.shot.uploadName,
      clientMime: 'image/jpeg'
    });
    logStdout(`✅ 截图已上传：${item.shot.name} → ${view.name}（index=${view.index}）`);
  }
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  logStdout(`👤 使用创建者 user.id=${actorId}`);
  await ensureTemplate(actorId);
  const { collectionId } = await ensureCollection(actorId);
  const item = await ensureItem(actorId, collectionId);
  await ensureImages(actorId, item.publicId);
  await ensureFile(actorId, item.publicId, {
    role: 'media-html',
    content: buildHtmlDemo(),
    filename: 'HaloTV-项目速览.html'
  });
  await ensureFile(actorId, item.publicId, {
    role: 'cover',
    content: COVER_HTML,
    filename: 'cover-halotv.html',
    coverType: 'html'
  });
  logStdout(`\n🎉 完成：${ITEM_TITLE}`);
  logStdout(
    `   publicId=${item.publicId}  visibility=${item.visibility || 'admin_only'}  reviewStatus=${item.reviewStatus || 'pending'}`
  );
  process.exit(0);
}

main().catch(err => {
  console.error('❌ 种子脚本失败：', err);
  process.exit(1);
});

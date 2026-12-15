# 开发指南

[项目首页](../../README.md) · [English](../en/development.md)

从离线示例开始，先确认解析结果和界面，再决定是否需要浏览器调试。大部分改动都可以使用仓库里的测试数据验证。

## 准备环境

将商店版放在单独的 `ai-usage-extension-store` 目录，便于同时保留 GitHub 2.0.0 的工作目录。下方命令应输出分支名 `chrome-store-candidate`。针对商店版的修改从该分支开始，提交合并请求时也选择该分支作为目标。

推荐 Node.js 24.15.0 和 npm 11。支持的 Node.js 范围写在 [package.json](../../package.json) 中。检查 ZIP 需要 Python 3.10 或更高版本，仅使用标准库。

```sh
git clone --single-branch --branch chrome-store-candidate https://github.com/szmina88/ai-usage-extension.git ai-usage-extension-store
cd ai-usage-extension-store
git branch --show-current
npm ci
npm run check
npm run preview
```

`npm ci` 按锁文件安装依赖并执行 `wxt prepare`，生成本地类型。`npm run check` 依次运行 TypeScript 和 Vitest。用浏览器打开 `dist/preview/zh-CN.html` 或 `dist/preview/en.html`。这是静态示例，图标不会发起操作。

## 选择运行方式

| 目的 | Chrome | Edge |
| --- | --- | --- |
| 启动 WXT 开发环境 | `npm run dev:chrome` | `npm run dev:edge` |
| 生成可加载目录 | `npm run build:chrome` | `npm run build:edge` |
| 生成发布压缩包 | `npm run zip:chrome` | `npm run zip:edge` |

需要两个版本时运行 `npm run build:all` 或 `npm run zip:all`。在 Windows 上，若开发环境找不到目标浏览器，可先生成可加载目录，再按[安装步骤](guide.md)加载。建议使用单独的测试配置，避免个人浏览器数据出现在测试结果中。

## 怎样找到要修改的代码

| 要做的事 | 从这里开始 | 如何检查 |
| --- | --- | --- |
| 识别新的页面标签 | [localeAliases.ts](../../src/adapter/localeAliases.ts)、[usageExtractor.ts](../../src/adapter/usageExtractor.ts) | 在 [extractor.test.ts](../../tests/extractor.test.ts) 添加包含相邻卡片和缺失值的最小样例。 |
| 调整用量统计 | [telemetryParsers.ts](../../src/adapter/telemetryParsers.ts)、[telemetryTypes.ts](../../src/shared/telemetryTypes.ts) | 确认零值、缺省字段和大整数保持原意。 |
| 调整 Google 页面识别 | [geminiExtractor.ts](../../src/adapter/geminiExtractor.ts)、[geminiHtmlParser.ts](../../src/adapter/geminiHtmlParser.ts) | 分别测试浏览器中的网页结构和后台取得的 HTML。后台无法使用网页的 `document`。 |
| 修改多标签页合并规则 | [snapshotManager.ts](../../src/background/snapshotManager.ts) | 调换两条消息的到达顺序，检查过期结果和新增周期。 |
| 修改弹窗或侧边栏 | [QuotaPanel](../../src/components/QuotaPanel.tsx)、[GeminiPanel](../../src/components/GeminiPanel.tsx)、[TelemetryDashboard](../../src/components/TelemetryDashboard.tsx) | 使用两种主题、短窗口和长数字检查布局。 |
| 调整界面文字 | [五种界面语言](../../src/shared/locales)、[扩展名称和简介](../../public/_locales) | 保留插值参数并运行 `tests/i18n.test.ts`。浏览器扩展列表和应用内文字来自不同文件。 |

## 如何支持新的用量标签

假设网页把「周额度」改成另一种表述。先在相邻卡片中放一个容易混淆的百分比，并写下本次应返回的数字。确认用例能重现问题，再收窄或增加匹配规则。只读取目标卡片里的数值。缺少单位或时间信息时，保留缺失状态。

```sh
npm test -- tests/extractor.test.ts
npm run check
npm run preview
```

最后查看[测试指南](testing.md)中的异常场景。若改动会影响持久化字段，请补充旧记录的读取测试，并更新[数据格式](data.md)。如果改动了权限、网站访问范围或导出内容，还需要同步修改[隐私说明](privacy.md)。

## 更新文档示意图

[预览脚本](../../scripts/preview.mjs)用真实的 React 组件和固定的虚构数字生成静态页面。它不加载头像、账号或导出文件。修改示例后重新生成两种语言的预览，在 880 × 600 的视口下检查文字和进度条，导出时可使用两倍像素密度。分享前再次检查图片中是否出现个人信息、浏览器标签或本机路径。

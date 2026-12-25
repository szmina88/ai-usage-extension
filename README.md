# AI 用量统计

[English](README.en.md) · [安装与使用](docs/zh-CN/guide.md) · [隐私政策](PRIVACY.md) · [开发指南](docs/zh-CN/development.md) · [版本记录](CHANGELOG.md)

在 Chrome 或 Microsoft Edge 的工具栏里查看 ChatGPT 和 Gemini 还剩多少额度、何时重置。打开侧边栏可以查看可用的 Token 统计、存储空间和 Google One AI 点数。

![用虚构数据展示的两种界面。左侧为 ChatGPT 日间模式，右侧为 Gemini 夜间模式。](docs/assets/panels-zh-CN.png)

*图中数字均为示例。预览使用扩展自带的界面组件，实际使用时可在平台之间切换。*

## v2.0.1 新功能

第二张卡片默认显示 Skydive 预计可用时长，可切回深度研究。侧边栏新增自定义日期查询、对话标题、响应模式和思考强度统计。重置卡到期前 48 小时开始分级提醒。弹窗与侧边栏可分别设置。详见[更新说明](CHANGELOG.md)。

## 安装 v2.0.1

| 浏览器 | 安装包 | 扩展管理页 |
| --- | --- | --- |
| Google Chrome | [下载 Chrome 版](https://github.com/szmina88/ai-usage-extension/releases/download/v2.0.1/ai-usage-extension-chrome-v2.0.1.zip) | `chrome://extensions` |
| Microsoft Edge | [下载 Edge 版](https://github.com/szmina88/ai-usage-extension/releases/download/v2.0.1/ai-usage-extension-edge-v2.0.1.zip) | `edge://extensions` |

解压对应的 ZIP，在扩展管理页开启开发者模式，点击「加载已解压的扩展程序」，选择直接包含 `manifest.json` 的目录。请保留这个目录，浏览器会从这里加载文件。

[查看发布说明](https://github.com/szmina88/ai-usage-extension/releases/tag/v2.0.1) · [下载 SHA-256 校验值](https://github.com/szmina88/ai-usage-extension/releases/download/v2.0.1/SHA256SUMS.txt)

[下载中英文离线手册](https://github.com/szmina88/ai-usage-extension/releases/download/v2.0.1/ai-usage-extension-docs-v2.0.1.zip)。解压后打开 `index.html` 阅读中文，或打开 `en.html` 阅读英文。手册附有可编辑的 Markdown 原文和示意图。

## 使用前请了解

扩展将用量和部分账号资料保存在当前浏览器中。它会读取页面及部分网络响应，也会利用当前登录状态向相关服务请求更新。同步 Gemini 时可能短暂打开后台标签页。导出的 JSON 可能包含邮箱、昵称和活动记录，请妥善保管。

[OpenAI 个人服务条款](https://openai.com/policies/terms-of-use/)限制自动或程序化提取数据。请先确认你的使用场景获得许可。你可以使用离线示例了解界面和运行测试，无需登录任何服务。

## 从源码运行

建议使用 Node.js 24.15.0 和 npm。在项目根目录执行以下命令。

```sh
npm ci
npm run check
npm run preview
npm run zip:all
```

浏览器打开 `dist/preview/zh-CN.html` 即可查看离线示例。构建后的扩展和 ZIP 分别位于 `dist/chrome/` 与 `dist/edge/`。

## 文档

| 想了解的内容 | 阅读入口 |
| --- | --- |
| 安装、切换平台、理解进度条或排查空白数据 | [使用指南](docs/zh-CN/guide.md) |
| 浏览器权限、实际请求、缓存和数据删除 | [隐私说明](docs/zh-CN/privacy.md) |
| 页面脚本、后台和界面如何配合 | [系统架构](docs/zh-CN/architecture.md) |
| 各类消息、存储字段与 JSON 示例 | [数据格式](docs/zh-CN/data.md) |
| 搭建环境、修改代码与验证功能 | [开发指南](docs/zh-CN/development.md) · [测试指南](docs/zh-CN/testing.md) |
| 构建、校验与回退版本 | [发布指南](docs/zh-CN/release.md) |
| 提交改进或报告问题 | [贡献指南](CONTRIBUTING.md) · [安全说明](SECURITY.md) |

## 作者与许可

由 **szmina** 开发和维护，采用 [Apache License 2.0](LICENSE)。随包分发的第三方代码保留[原有许可](THIRD_PARTY_NOTICES.txt)。

这是独立开发的扩展，与 OpenAI、Google 和 Microsoft 没有隶属或合作关系。文中产品名称用于说明兼容性。

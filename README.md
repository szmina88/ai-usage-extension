# AI 用量统计 · Chrome 商店候选版 2.0.1

[English](README.en.md) · [安装与使用](docs/zh-CN/guide.md) · [隐私政策](PRIVACY.md) · [开发指南](docs/zh-CN/development.md) · [版本记录](CHANGELOG.md)

**当前分支 `chrome-store-candidate` 用于 Chrome 应用商店。** 2.0.1 仍是候选版，尚未上架。GitHub 原版在 [`main`](https://github.com/szmina88/ai-usage-extension/tree/main) 分支独立维护。要查看发布当天的完整源码，请使用 [`v2.0.0` 标签](https://github.com/szmina88/ai-usage-extension/tree/v2.0.0)。

在 Chrome 或 Microsoft Edge 的工具栏里查看 ChatGPT 和 Gemini 还剩多少额度、何时重置。打开侧边栏可以查看可用的 Token 统计、存储空间和 Google One AI 点数。

![用虚构数据展示的两种界面。左侧为 ChatGPT 日间模式，右侧为 Gemini 夜间模式。](docs/assets/panels-zh-CN.png)

*图中数字均为示例。预览使用扩展自带的界面组件，实际使用时可在平台之间切换。*

## 选择版本

| 版本 | 获取方式 | 读取和保存用量的方式 |
| --- | --- | --- |
| GitHub 原版 2.0.0 | [Chrome 和 Edge 安装包](https://github.com/szmina88/ai-usage-extension/releases/tag/v2.0.0) | 沿用原版的网站读取和本地缓存方式，详见[原版隐私政策](https://github.com/szmina88/ai-usage-extension/blob/main/PRIVACY.md)。 |
| Chrome 商店候选版 2.0.1 | 从当前分支构建 Chrome 安装包 | 先征得同意并申请网站权限。用量和账号资料仅保留在当前浏览器会话中，详见[商店版隐私政策](PRIVACY.md)。 |

## 首次使用商店候选版

- 在 Chrome 116 或更新版本中[加载构建目录](docs/zh-CN/guide.md)，打开工具栏弹窗，选择「查看并授权」。在设置页阅读说明后自行决定是否启用。
- 选择「同意并申请网站权限」并完成浏览器授权后，扩展才会在指定网站加载脚本。请刷新已经打开的相关网页。选择「暂不启用」会保持关闭。
- 用量、账号资料和读取状态仅保留在当前浏览器会话中。重启浏览器后重新获取。偏好设置和授权决定会保留。升级会删除旧版持久化的用量记录。
- 在设置页选择「停止读取并清除会话数据」可以撤回授权。请刷新相关标签页并单独删除不再需要的 JSON 报告。

扩展可利用当前登录状态自动请求更新。Google 同步可能短暂打开后台标签页。请查阅[隐私政策](PRIVACY.md)和 [OpenAI 个人服务条款](https://openai.com/policies/terms-of-use/)，仅在获准的环境中使用。

## 从源码运行

建议使用 Node.js 24.15.0 和 npm。从空目录开始执行以下命令。

```sh
git clone --branch chrome-store-candidate --single-branch https://github.com/szmina88/ai-usage-extension.git ai-usage-extension-store
cd ai-usage-extension-store
git branch --show-current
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

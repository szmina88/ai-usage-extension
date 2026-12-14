# 版本记录 · Changelog

## 2.0.1 · Chrome 商店候选版 · Store candidate

选择同意并授予网站访问权限后，扩展才会在三个指定网站注册脚本。用量、账号与读取状态只保留在浏览器会话中。升级时会清除旧版持久化用量记录。后台不再跨标签页复用 Gemini 查询地址。可在设置中撤回授权。

The extension registers scripts on three sites only after consent and browser approval. Usage, account and status data stay in session memory. Upgrading removes earlier disk-backed readings. The worker no longer replays Gemini queries across tabs. Settings include a revocation control.

## [2.0.0](https://github.com/szmina88/ai-usage-extension/releases/tag/v2.0.0) · 2026-12-14

### 首次开源发布

- Chrome 与 Microsoft Edge 可从同一份源码分别构建。弹窗和侧边栏展示 ChatGPT、Gemini 与 Google One 的可用数据。
- 提供五种界面语言、日间与夜间主题、按平台导出 JSON 和本地缓存清理。
- 开源版的扩展名称改为「AI 用量统计」。清除了测试中的个人邮箱，导出时过滤已知凭据字段和嵌套过深的内容。Google 来源地址使用固定的用量页地址。
- 增加中英文文档、离线示例和自动构建检查。安装包包含 Apache-2.0 许可、作者署名和第三方声明。

已知限制包括网页结构可能变化、部分进度条采用预设总量，以及缓存可能早于当前网站的结果。参阅[使用指南](docs/zh-CN/guide.md)和[隐私说明](docs/zh-CN/privacy.md)。

### First public release

- Build Chrome and Microsoft Edge packages from one source tree. View available ChatGPT, Gemini and Google One data in the popup and side panel.
- Choose from five interface languages, light and dark themes, separate JSON exports and local cache controls.
- The public build uses the name **AI Usage Stats**. Test addresses use example domains. Reports filter known credential keys, discard excessively deep branches and use fixed public URLs for Google sources.
- Includes bilingual guides, offline previews and automated package checks. Both archives include Apache-2.0, author credit and third-party notices.

Provider layouts can change. Some progress bars use preset totals and cached values can lag behind the site. See the [user guide](docs/en/guide.md) and [privacy guide](docs/en/privacy.md).

**szmina** · [Apache-2.0](LICENSE)

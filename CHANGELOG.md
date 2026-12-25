# 版本记录 · Changelog

## 2.0.1

本次更新集中在 ChatGPT 用量面板。现在可以直接查看 Skydive 预计可用时长、即将到期的重置卡和订阅时间，也可以在侧边栏按日期查询用量，按对话查看消耗。

### 弹窗与侧边栏

- 第二张卡片默认显示 Skydive，使用独立图标。需要深度研究时，可在设置里切换回来。
- 自动识别优先使用当前账号用量概览的近期套餐信息，再结合订阅和用量数据判断。推断结果带有「≈」标记。可以手动指定档位，手动选择优先。
- 图像生成按服务返回的剩余次数和重置时间更新，显示更新时间或待更新状态。没有可靠总量时不补造百分比。初始化时周额度、Skydive 和深度研究的数值留空，真实零值照常显示。
- 面板打开或重新可见时会尝试刷新，在前台每分钟向活动标签页请求快速更新。同步依赖已登录的 ChatGPT 页面和接口响应，刷新请求不保证每次都能取得新数据。
- 按数据可用性显示默认模型、下次续费、权益到期、取消时间、自动续费与自动充值状态。补充积分优惠档位和重置卡活动记录。
- 以最早到期的可用重置卡为准显示倒计时，剩余 48、24、6、1 小时时逐级加强颜色提示并更新工具栏角标。缺少有效到期时间时不猜测倒计时。

### 使用统计与对话明细

- 近 7 天和近 30 天按北京时间计算，均包含当天。顶部 Token 摘要与侧边栏精确数字使用对应的滚动窗口。跨日后不会继续把前一天的滚动结果当成今天的数据。
- 新增自定义日期范围和内嵌日历，支持单日查询，包含起止两天。激活已登录的 ChatGPT 标签页后，在侧边栏选择日期并查询对话与 Token、消耗分布、插件及技能统计。查询范围只作用于这组统计。
- 对话总数、完整、部分及无用量记录按当前账号实际返回的条目统计。未返回用量的对话仍保留，不能按消耗为零处理。
- 可按 Fast、标准模式或思考强度筛选。相同对话在同一类别只计一次，一个对话可能涉及多个类别。热门对话按周额度占比排序，支持展开全部和只看有标题的对话。
- 异步匹配对话标题，未匹配时使用编号。对话明细沿用最近一次收到的数据，不随自定义统计日期重算。

### 设置与外观

- 弹窗和侧边栏可分别配置账号、Token、周额度、第二张卡片、图像生成、重置卡和订阅等内容。侧边栏还可控制快捷入口、额度与积分、日期选项、统计分块、对话列表及标题。
- 关闭整组保留子项选择。弹窗和侧边栏可分别恢复显示项。隐藏卡片后内容自动收缩，侧边栏外框高度仍由浏览器决定。
- 统一下拉菜单、日期选择器和开关的圆角、选中与焦点样式，适配日间、夜间主题和窄侧边栏。补齐简体中文、繁体中文、英语、日语、韩语界面文字。

### 数据口径与权限

- **Skydive 是估算值。** 计算方式为套餐每周折算分钟数乘以共享周额度剩余比例，四舍五入到分钟。Plus 按 60 分钟、Pro 100 按 300 分钟、Pro 200 按 600 分钟、Pro 500 按 1500 分钟、Pro 500 · Fastest 按 162 分钟、Business Premium 按 300 分钟估算。实际可用时间还可能受 5 小时额度、速度和其他使用影响。
- 数据取决于当前账号、登录状态和服务端可查询范围。部分报表可能为空、延迟或受到限流。自定义日期不会补齐服务端没有返回的历史数据。
- Chrome 与 Edge 新增 `alarms` 权限，用于按时更新重置卡提醒。站点访问范围与 v2.0.0 相同。
- 对话标题用于本地显示，导出 ChatGPT JSON 时移除。隐藏标题只改变显示。报告仍可能包含邮箱和活动信息，请勿公开上传。保留原有凭据字段过滤和 Google 来源地址脱敏。

### 安装与升级

从本次发布附件下载对应浏览器的 ZIP，解压后在扩展管理页开启开发者模式，加载直接包含 `manifest.json` 的目录。原来使用解压目录安装的用户，可先备份旧目录，再在原路径更新文件并重新加载。不要同时启用新旧两个副本。换电脑安装后，请在新电脑登录相应服务并打开用量页面重新同步。

### Changes in 2.0.1

The second card now estimates Skydive time from the remaining shared weekly allowance. Select Deep Research instead, or override the detected plan in settings. The Plus estimate assumes 60 minutes per week. Shorter usage limits can reduce actual availability.

- Show reported image counts, subscription dates and the next reset card expiry. Both browsers use the new `alarms` permission to update the badge at 48, 24, 6 and 1 hour before expiry.
- Include today in the rolling 7- and 30-day windows using Beijing time. Query an inclusive date range from an active, signed-in ChatGPT tab. Available history depends on the provider.
- Show conversation coverage, response modes and reasoning effort. Titles appear asynchronously when available and are excluded from ChatGPT JSON exports. Conversation details use the latest report, independently of the date picker.
- Configure the popup and side panel separately. Hidden cards release space. Missing initial readings stay blank while real zeros remain visible.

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

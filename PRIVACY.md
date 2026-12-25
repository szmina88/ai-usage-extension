# AI 用量统计隐私政策 · AI Usage Stats Privacy Policy

**szmina** · v2.0.1 · 更新于 2026-12-25 · [English](#english) · [中文使用指南](docs/zh-CN/guide.md)

本政策适用于 szmina 发布的 AI 用量统计浏览器扩展，涵盖 Chrome 版和 Microsoft Edge 版。扩展的用途是让你在浏览器中查看和导出自己的 AI 服务用量。使用前请确认你的账号和使用场景允许自动读取数据。

## 扩展何时读取数据

打开 ChatGPT、Gemini 或 Google One 的相关页面后，扩展可以自动读取网页和部分网络响应，也可以使用当前登录状态请求更新。即使没有打开弹窗，页面脚本也可能运行。更新 Gemini 用量时，扩展有时会短暂打开后台标签页。

| 信息 | 使用方式 |
| --- | --- |
| 账号信息 | 昵称、邮箱、头像地址、套餐和账号标识用于显示资料、区分数据来源和提示账号不一致。 |
| 用量与活动 | 统计可包括额度与重置时间、Token、存储空间、插件和技能用量、积分变动、Google One 本人及家庭成员的近期活动。部分会话标识经过哈希处理，用于区分和合并记录。 |
| 登录状态与请求信息 | 浏览器可能随请求发送 Cookie。ChatGPT 页面脚本会在内存中暂存会话授权信息，供同一网站查询用量。扩展可能在本地保留 Gemini 查询路径和参数，供后续刷新。 |
| 个人偏好 | 语言、外观、显示项目和所选平台用于在再次打开扩展时恢复界面。 |

扩展可读取订阅、续费和重置卡历史信息，并通过 ChatGPT 页面及摘要请求匹配对话标题。标题保存在浏览器本地，导出 ChatGPT JSON 时移除。显示开关不会删除缓存。扩展使用 `alarms` 权限定时更新重置卡到期角标。

## 数据发送到哪里

扩展直接与对应服务通信。ChatGPT、Gemini 和 Google One 提供用量数据，头像可能由相应的图片服务加载。服务提供方会按照各自的规则处理这些请求。可查阅 [OpenAI 隐私政策](https://openai.com/policies/privacy-policy/)和 [Google 隐私政策](https://policies.google.com/privacy)。

在 Google 网页中，部分页面消息可能包含邮箱、查询地址及响应文字。同一网页中的脚本也可能看到这些消息。扩展在当前浏览器配置中保存统计记录和偏好。开发者没有接收这些记录的服务器，也无法通过扩展远程查看你的本地报告。

本扩展遵守 Chrome 应用商店的[用户数据有限使用要求](https://developer.chrome.com/docs/webstore/program-policies/limited-use)。扩展仅为显示、更新和导出个人用量使用相关数据，不向数据经纪商出售数据，不用于广告、信用评分或贷款决策。

## 保留、导出和删除

- 本地记录可能保留至新记录替换、你主动清除或移除扩展。扩展不按固定天数自动清除全部记录。退出网站账号后，之前的读数仍可能显示。
- 选择导出时，浏览器会将所选平台的 JSON 报告保存到下载目录。报告可能包含姓名、邮箱、用量和活动明细。请先检查内容，再决定是否分享。
- 如需清除，先关闭相关标签页，再到扩展设置中选择「清除 Gemini 缓存」或「清除全部缓存」。清除缓存会保留界面偏好。若要停止读取，请停用或卸载扩展并刷新相关网页。
- 已下载的文件由你管理，需要单独删除。清除扩展数据不会删除服务提供方保存的记录。

## 联系开发者

可以通过[项目问题页面](https://github.com/szmina88/ai-usage-extension/issues)联系 szmina。问题页面对公众开放，请勿提交真实报告、邮箱、登录信息或网页截图。如需报告隐私问题，请按[安全说明](SECURITY.md)操作。各项权限和数据字段详见[数据和隐私](docs/zh-CN/privacy.md)。

## English

**AI Usage Stats Privacy Policy** · v2.0.1 · Updated December 25, 2026 · szmina

This policy covers the Chrome and Microsoft Edge editions of AI Usage Stats. The extension helps you view and export your own AI service usage. Check that your account and use case permit automated access before enabling it.

### When the extension reads data

On supported ChatGPT, Gemini and Google One pages, the extension can read page content and selected network responses. It can also request updates automatically using your current sign-in. Page scripts may run while the popup is closed. A Gemini update can briefly open a background tab.

| Information | How the extension uses it |
| --- | --- |
| Account details | Display names, email addresses, avatar URLs, plans and account identifiers help identify the source of a reading and flag account mismatches. |
| Usage and activity | The dashboard can show limits, reset times, tokens, storage, plugin and skill counts, credit changes and recent personal or family activity from Google One. Hashed thread identifiers help match and combine records. |
| Sessions and requests | The browser may send cookies with requests. The ChatGPT page script temporarily holds session authorization in memory for same-site usage requests. A Gemini query path and parameters may remain in local storage for later updates. |
| Preferences | Language, theme, visible metrics and provider selection restore the interface when you reopen the extension. |

The extension may read subscription dates and reset card activity and match titles from ChatGPT pages and summary requests. Titles stay in local browser storage and are omitted from ChatGPT JSON exports. Hiding titles does not clear the cache. The `alarms` permission schedules reset card badge updates.

### Where data goes

The extension requests usage information directly from ChatGPT, Gemini and Google One. Displaying a profile picture may contact its image host. The providers process requests under their own policies. See the [OpenAI Privacy Policy](https://openai.com/policies/privacy-policy/) and [Google Privacy Policy](https://policies.google.com/privacy).

On Google pages, messages in the page window may contain an email address, query URL and response text. Other scripts on that page may observe those messages. The extension keeps readings and preferences in your browser profile. The developer operates no server that receives these records and has no remote access to your local reports through the extension.

AI Usage Stats follows the Chrome Web Store’s [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use). It uses this data only to display, update and export usage. It does not sell data to brokers or use it for advertising, credit scoring or lending decisions.

### Retention, export and removal

- Local records may remain until replaced, cleared or removed with the extension. There is no fixed expiry for all data. Signing out of a website can leave earlier readings visible.
- When you choose to export, your browser downloads a JSON report for that provider. It can include names, email addresses, usage and activity. Review the contents before sharing.
- To clear readings, first close the relevant tabs. Choose **Clear Gemini Cache** or **Clear All Cache** in the extension settings. These controls preserve interface preferences. To stop page access, disable or uninstall the extension and reload the affected pages.
- Delete downloaded reports separately. Clearing extension data does not delete records held by service providers.

### Contact

Contact szmina through [GitHub Issues](https://github.com/szmina88/ai-usage-extension/issues). These discussions are public. Keep real reports, email addresses, credentials and personal screenshots private. For privacy concerns, follow the [security guidance](SECURITY.md). The [data and privacy guide](docs/en/privacy.md) describes permissions and stored fields.

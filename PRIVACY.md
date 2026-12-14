# AI 用量统计隐私政策 · AI Usage Stats Privacy Policy

**szmina** · 2026-12-14 · [English](#english) · [中文使用指南](docs/zh-CN/guide.md)

本政策适用于 szmina 开发的 AI 用量统计 2.0.1 商店候选版。扩展让你查看和导出个人用量。已经发布的 v2.0.0 采用不同的保存方式，请参阅[该版本的隐私政策](https://github.com/szmina88/ai-usage-extension/blob/main/PRIVACY.md)。

## 扩展何时读取数据

首次使用时，扩展先显示说明。只有你在设置中选择「同意并申请网站权限」，并授予浏览器请求的网站权限后，扩展才会读取 ChatGPT、Gemini 和 Google One 的相关网页及部分网络响应。你可以选择「暂不启用」。同意后，即使弹窗没有打开，扩展也能使用当前登录状态请求更新。同步 Gemini 时可能短暂打开后台标签页。请仅在服务允许自动读取时启用。

| 信息 | 使用方式 |
| --- | --- |
| 账号信息 | 昵称、邮箱、头像地址、套餐和账号标识用于显示资料、区分数据来源和提示账号不一致。 |
| 用量与活动 | 统计可包括额度与重置时间、Token、存储空间、插件和技能用量、积分变动、Google One 本人及家庭成员的近期活动。部分会话标识经过哈希处理，用于区分和合并记录。 |
| 登录状态与请求信息 | 浏览器可能随请求发送 Cookie。ChatGPT 的会话授权信息仅在页面内存中短暂使用。Gemini 查询路径和参数只在原网页内存中用于刷新。 |
| 个人偏好 | 语言、外观、显示项目和所选平台用于在再次打开扩展时恢复界面。 |

## 数据发送到哪里

扩展直接与对应服务通信。ChatGPT、Gemini 和 Google One 提供用量数据，头像可能由相应的图片服务加载。服务提供方会按照各自的规则处理这些请求。可查阅 [OpenAI 隐私政策](https://openai.com/policies/privacy-policy/)和 [Google 隐私政策](https://policies.google.com/privacy)。

Google 页面内的消息可能包含邮箱、查询地址和响应文字。同一页面的其他脚本可能看到这些消息。开发者没有用于接收用量记录的服务器，也不能通过扩展远程查看你的本地报告。

本扩展遵守 Chrome 应用商店的[用户数据有限使用要求](https://developer.chrome.com/docs/webstore/program-policies/limited-use)。扩展仅为显示、更新和导出个人用量使用相关数据，不向数据经纪商出售数据，不用于广告、信用评分或贷款决策。

## 保留、导出和删除

- 账号、读取状态和用量保存在浏览器会话内存中。重启浏览器、停用、更新或重新加载扩展会清除这些记录。后台暂时休眠或退出网站账号并不一定会清除它们。授权决定、显示偏好和所选平台会保留。升级到此版本会移除旧版存放在磁盘上的用量缓存。
- 选择导出时，浏览器会将所选平台的 JSON 报告保存到下载目录。报告可能包含姓名、邮箱、用量和活动明细。请先检查内容，再决定是否分享。
- 关闭相关页面后，可以在设置中清除 Gemini 缓存或全部用量缓存。若要同时停止读取，请选择「停止读取并清除会话数据」。撤回后请刷新仍然打开的相关页面。也可以在浏览器中移除网站权限或卸载扩展。
- 已下载的文件由你管理，需要单独删除。清除扩展数据不会删除服务提供方保存的记录。

## 联系开发者

可以通过[项目问题页面](https://github.com/szmina88/ai-usage-extension/issues)联系 szmina。问题页面对公众开放，请勿提交真实报告、邮箱、登录信息或网页截图。如需报告隐私问题，请按[安全说明](SECURITY.md)操作。各项权限和数据字段详见[数据和隐私](docs/zh-CN/privacy.md)。

## English

**AI Usage Stats Privacy Policy** · Effective December 14, 2026 · Published by szmina

This policy covers AI Usage Stats 2.0.1, the store candidate by szmina. It helps you view and export your own usage. The earlier public build uses a different [v2.0.0 privacy policy](https://github.com/szmina88/ai-usage-extension/blob/main/PRIVACY.md#english).

### When the extension reads data

Before reading supported sites, the extension displays a notice. Choose **Agree and request site access** in settings and grant site access in the browser to enable reading. **Not now** leaves the extension off. Once enabled, the extension can read ChatGPT, Gemini and Google One pages and selected responses and use your sign-in to request updates, even with the popup closed. Gemini updates can briefly open a background tab. Enable only where automated access is permitted.

| Information | How the extension uses it |
| --- | --- |
| Account details | Display names, email addresses, avatar URLs, plans and account identifiers help identify the source of a reading and flag account mismatches. |
| Usage and activity | The dashboard can show limits, reset times, tokens, storage, plugin and skill counts, credit changes and recent personal or family activity from Google One. Hashed thread identifiers help match and combine records. |
| Sessions and requests | The browser may send cookies. The ChatGPT page script temporarily uses session authorization in page memory for same-site requests. Gemini query paths and parameters stay in the originating page’s memory for refreshes. |
| Preferences | Language, theme, visible metrics and provider selection restore the interface when you reopen the extension. |

### Where data goes

The extension requests usage information directly from ChatGPT, Gemini and Google One. Displaying a profile picture may contact its image host. The providers process requests under their own policies. See the [OpenAI Privacy Policy](https://openai.com/policies/privacy-policy/) and [Google Privacy Policy](https://policies.google.com/privacy).

On Google pages, messages within the page may contain an email address, query URL and response text. Other scripts on that page can observe these messages. The developer operates no server that receives usage records and has no remote access to your reports through the extension.

AI Usage Stats follows the Chrome Web Store’s [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use). It uses this data only to display, update and export usage. It does not sell data to brokers or use it for advertising, credit scoring or lending decisions.

### Retention, export and removal

- Account details, status and usage live in session memory. Restarting the browser or disabling, updating or reloading the extension clears them. Suspending a worker or signing out of a site may leave earlier readings visible. Consent, preferences and provider choice persist. Upgrading to this version removes earlier usage caches from disk.
- When you choose to export, your browser downloads a JSON report for that provider. It can include names, email addresses, usage and activity. Review the contents before sharing.
- Close provider tabs before clearing the Gemini or full cache in settings. Choose **Stop access and clear session data** to revoke and clear the session. Reload any remaining open provider pages. You can also remove browser site permissions or uninstall the extension.
- Delete downloaded reports separately. Clearing extension data does not delete records held by service providers.

### Contact

Contact szmina through [GitHub Issues](https://github.com/szmina88/ai-usage-extension/issues). These discussions are public. Keep real reports, email addresses, credentials and personal screenshots private. For privacy concerns, follow the [security guidance](SECURITY.md). The [data and privacy guide](docs/en/privacy.md) describes permissions and stored fields.

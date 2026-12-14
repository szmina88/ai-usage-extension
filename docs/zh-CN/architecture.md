# 系统架构

[项目首页](../../README.md) · [English](../en/architecture.md)

两个浏览器版本共享 TypeScript 和 React 源码。[WXT 配置](../../wxt.config.ts)根据构建目标生成不同的目录与文件名。每份安装包都有四个内容脚本、一个后台 Service Worker 和三个界面入口。

[授权界面](../../src/components/ConsentGate.tsx)在用户做出选择之前不会挂载读取数据的组件。只有本扩展的设置页能申请启用。[后台授权管理](../../src/background/siteAccess.ts)核对授权版本和三个网站的访问权限后，使用 `chrome.scripting` 注册以下四个脚本。注册只在本次会话中有效。浏览器启动时会重新检查用户选择。撤回授权后，后台停止更新、注销脚本并清空会话记录。已经打开的页面还需刷新。

![读取用量的六个步骤。页面脚本和内容脚本取得数据，后台处理后写入本地存储。界面读取结果，用户可以选择导出。](../assets/architecture-zh-CN.svg)

图中展示页面读数的主要路径。后台也可以直接获取 Google 的用量信息。导出仅在用户点击按钮时发生。

## 一次额度更新经过哪些模块

| 位置 | 入口 | 职责 |
| --- | --- | --- |
| 网站页面 | [ChatGPT 页面脚本](../../entrypoints/init-hook.content.ts)、[Google 页面脚本](../../entrypoints/gemini-hook.content.ts) | 在 `document_start` 进入 `MAIN` 环境，观察指定响应，短暂保存页面加载早期的事件。 |
| 扩展的隔离环境 | [ChatGPT 内容脚本](../../entrypoints/usage.content.ts)、[Google 内容脚本](../../entrypoints/gemini.content.ts) | 在 `document_idle` 启动，读取网页元素并检查窗口消息。解析器将输入转换为可识别的字段。 |
| 浏览器后台 | [background.ts](../../entrypoints/background.ts)、[SnapshotManager](../../src/background/snapshotManager.ts) | 校验发送方，协调 Google 同步，按顺序处理用量变化和清除操作。 |
| 浏览器本地存储 | [storage.ts](../../src/shared/storage.ts) | 读取和写入各项记录，检查已保存值是否符合当前格式。 |
| 扩展界面 | [useExtensionState](../../src/hooks/useExtensionState.ts)、[组件目录](../../src/components) | 弹窗、侧边栏和设置页分别建立 React 组件树，订阅同一份存储的变化。 |
| 文件下载 | [exportData.ts](../../src/shared/exportData.ts) | 按平台生成 JSON，过滤已知凭据字段，用浏览器的下载功能保存。 |

网页与 `MAIN` 脚本共享运行环境。同一窗口发来的消息仍需检查类型和字段。清除缓存等操作还会检查发送方是否属于本扩展。账号显示信息与会话授权信息的处理方式见[隐私说明](privacy.md)。

## 为什么要保留多个来源

以先打开用量概览、再打开分析页为例。前者可能只有周额度，后者可能只提供最近 7 天的 Token。后台分别保留两组读数，再按指标拼出当前面板。这样第二次更新不会让周额度消失。

1. 同一来源按采集时间处理。较旧记录通常会被忽略。工作区 Token 允许旧记录补齐此前缺失的周期，但不会用它覆盖较新的同周期数据。
2. 一般指标按 `id` 合并。Token 同时使用 `id`、`period` 和 `unit`，周、月两项可以共存。
3. 当网页读数与 `wham-usage` 或 `workspace-tokens` 的采集时间相差不超过 120 秒时，两者重合的指标优先使用结构化结果。例如，页面显示了取整后的进度，而结构化结果还包含明确的重置时间。
4. 合并后的时间取参与合并的最新时间。各卡片的来源仍可能有先后。四类按日期保存的统计各保留至多 8 个时间范围，积分活动按 `usageId` 去重后最多保留 200 项。

[回归测试](../../tests/telemetryRegression.test.ts)涵盖来源合并、多个周期和缺失字段。

## 并发、恢复和退出

`SnapshotManager.enqueue` 用 Promise 队列处理同一后台实例收到的更新。前一项失败后，下一项仍能继续。名称以 `Locked` 结尾的方法已经在队列内运行，不能等待排在自己后面的任务。

同一次浏览器会话中，Service Worker 可以在休眠后从 `chrome.storage.session` 恢复读数。浏览器重启、扩展更新、重新加载或停用会清空会话数据。新版本只从持久存储恢复用户偏好、当前平台和授权决定。

明确的退出事件会清除 ChatGPT 记录。单次 HTTP 401 会把读取状态改为已退出，并保留已有记录。403 和 429 记录错误并保留缓存。若在同一浏览器配置中更换账号，建议先清除本地缓存。

## Gemini 与 Google One

Gemini 用量与 Google One 点数各自带有观察时间。两个来源都有账号标识且不相同时，界面才会发出警告。缺少标识时，不能据此确认它们属于同一账号。

Google 后台同步会检查开关和正在进行的请求。直接读取失败时，扩展会尝试复用用量页，必要时新建非活动标签页。取得有效读数或明确的退出状态后，后台会安排关闭自建标签页，并设置 16 秒的超时清理。网页加载期间可以暂时保留上次有效结果。

下一步可查阅[消息与存储字段](data.md)或[开发指南](development.md)。

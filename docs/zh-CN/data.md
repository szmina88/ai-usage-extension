# 消息、存储与导出格式

[项目首页](../../README.md) · [English](../en/data.md)

版本号 `2.0.0` 表示软件版本。`schemaVersion: 1` 表示数据格式版本。两者各自独立。字段定义见 [types.ts](../../src/shared/types.ts)、[telemetryTypes.ts](../../src/shared/telemetryTypes.ts) 和 [geminiTypes.ts](../../src/shared/geminiTypes.ts)。

## 从一条消息开始

下例表示上报了一项剩余 72% 的周额度。数值以十进制字符串传递，较大的 Token 总数也可以保留全部有效数字。所有示例数据均为虚构。

```json
{
  "type": "USAGE_SNAPSHOT_PUSH",
  "channel": "usage-page",
  "payload": {
    "schemaVersion": 1,
    "source": "chatgpt-usage-page",
    "capturedAt": "2026-01-05T06:30:00Z",
    "metrics": [
      {
        "id": "weekly-quota",
        "label": "Weekly quota",
        "period": "weekly",
        "unit": "percent",
        "used": "28",
        "remaining": "72",
        "limit": "100"
      }
    ]
  }
}
```

[校验程序](../../src/shared/validation.ts)检查格式版本、来源、带时区的时间戳和非空指标列表。列表中任意一项格式有误，整份快照都会被拒绝。缺少明确时区的重置提示可留在 `resetLabel`，不要自行补成 `resetAt`。

| 消息 | 接收方如何处理 |
| --- | --- |
| `USAGE_SNAPSHOT_PUSH` | 更新指定来源。来源包括 `usage-page`、`conversation-init`、`wham-usage`、`workspace-tokens`。 |
| `USAGE_TELEMETRY_PUSH` | 按数据类型更新账号、用量、存储或时间范围内的统计明细。 |
| `USAGE_STATE_UPDATE`、`USAGE_HTTP_STATUS` | 分别记录页面状态和请求错误。 |
| `GEMINI_TELEMETRY_PUSH` | 按来源更新 Gemini 额度、Google One 点数或账号显示信息。 |
| `GEMINI_ASYNC_SYNC_REQUEST` | 后台检查发送方、功能开关和刷新间隔，再决定是否请求更新。 |
| `PLATFORM_TAB_ACTIVE` | 根据用户的自动切换设置更新当前平台。 |
| `USAGE_CLEAR_DATA`、`GEMINI_CLEAR_DATA` | 从扩展界面请求清除两个平台或仅 Google 相关的缓存。 |

一般消息的 `ok` 表示处理是否成功。`deduplicated` 表示读数没有变化，`ignoredStale` 表示已有更新的数据。收到成功响应不一定代表写入了新记录。

## 授权与存储

`ACCESS_STATUS` 检查授权。只有设置页可以请求 `ACCESS_ACCEPT` 或 `ACCESS_REVOKE`。后台核对发送方、当前授权版本和站点权限。`usageAccessRevision`、`usageSettingsV1` 和 `usageActivePlatformV1` 保存在 `chrome.storage.local`。其余读数和读取状态只使用 `chrome.storage.session`。

| 键名 | 内容 |
| --- | --- |
| `usageSnapshotV1` | 供界面使用的合并快照。 |
| `usageChannelSnapshotsV1` | 各来源最近保留的指标和采集时间。 |
| `usageReadMetaV1` | 读取状态、更新时间和上次读数提示。 |
| `usageTelemetryV1` | 账号资料、用量明细、统计窗口和最近的请求错误。 |
| `geminiSnapshotV1` | Gemini 额度、Google One 点数、账号资料和账号差异提示。 |
| `geminiExecuteQueryUrlV1` | 旧版字段，升级时删除。新查询地址只在来源页面的内存中使用。 |
| `usageSettingsV1`、`usageActivePlatformV1` | 外观、语言、功能开关和当前平台。 |
| `usagePreviewV1` | 旧预览功能保留的键。当前设置页没有模拟数据开关。 |

## 读取 JSON

ChatGPT 报告包含 `account`、`readState`、`quotaSnapshot` 和 `telemetry`。Gemini 报告以 `platform` 标识平台。下例中点数余额为 0，本人活动为空，家庭活动尚未取得。`geminiUsage` 暂无结果，因此无法从此报告判断五小时额度。

```json
{
  "schemaVersion": 1,
  "platform": "gemini",
  "exportedAt": "2026-01-05T06:30:00.000Z",
  "exportedAtBeijing": "2026-01-05 14:30:00（北京时间）",
  "account": { "nickname": null, "email": null, "planBadge": null },
  "accountMismatchWarning": false,
  "geminiUsage": null,
  "googleOneAiCredits": {
    "sourceUrl": "https://one.google.com/ai/activity",
    "status": "available",
    "observedAt": "2026-01-05T06:30:00Z",
    "balance": 0,
    "personalActivityState": "empty",
    "familyActivityState": "missing"
  }
}
```

程序处理时间时优先使用 `exportedAt`。`exportedAtBeijing` 方便人工阅读。导出时间和读数的采集时间可能不同。详细规则见 [exportData.ts](../../src/shared/exportData.ts) 与[隐私说明](privacy.md)。

# Messages, storage and exports

[Project home](../../README.en.md) · [简体中文](../zh-CN/data.md)

The application version is `2.0.0`. Records with `schemaVersion: 1` use the first data format. These versions evolve independently. See [types.ts](../../src/shared/types.ts), [telemetryTypes.ts](../../src/shared/telemetryTypes.ts) and [geminiTypes.ts](../../src/shared/geminiTypes.ts).

## A snapshot message

This example reports 72% of a weekly allowance remaining. Decimal strings preserve exact counts, including token totals above the safe integer range. All values are fictional.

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

The [validator](../../src/shared/validation.ts) checks the schema version, source, timestamp with time zone and a nonempty metric list. One invalid metric invalidates the entire snapshot. When the reset text lacks a reliable time zone, preserve it in `resetLabel` and leave `resetAt` unset.

| Message | Effect |
| --- | --- |
| `USAGE_SNAPSHOT_PUSH` | Updates `usage-page`, `conversation-init`, `wham-usage` or `workspace-tokens`. |
| `USAGE_TELEMETRY_PUSH` | Applies an account, usage, storage or date-window update. |
| `USAGE_STATE_UPDATE` and `USAGE_HTTP_STATUS` | Record the page state and request errors separately. |
| `GEMINI_TELEMETRY_PUSH` | Updates Gemini limits, Google One credits or profile details according to the source. |
| `GEMINI_ASYNC_SYNC_REQUEST` | Asks the worker to check the sender, settings and refresh interval before fetching. |
| `PLATFORM_TAB_ACTIVE` | Updates the provider when automatic switching is enabled. |
| `USAGE_CLEAR_DATA` and `GEMINI_CLEAR_DATA` | Request a cache clear for both providers or just the Google data from the extension UI. |

A successful `ok` response can include `deduplicated` for unchanged data or `ignoredStale` when a newer reading already exists. Success alone does not indicate that storage changed.

## Access and storage

`ACCESS_STATUS` checks access. Only the options page may request `ACCESS_ACCEPT` or `ACCESS_REVOKE`. The worker checks sender, disclosure version and site permissions. Only `usageAccessRevision`, `usageSettingsV1` and `usageActivePlatformV1` persist in `chrome.storage.local`. Readings and status use `chrome.storage.session`.

| Key | Contents |
| --- | --- |
| `usageSnapshotV1` | Merged readings for display. |
| `usageChannelSnapshotsV1` | Latest retained metrics and capture time for each source. |
| `usageReadMetaV1` | Read state, update time and a flag for older data. |
| `usageTelemetryV1` | Profile, usage details, date windows and last request error. |
| `geminiSnapshotV1` | Gemini limits, Google One credits, profile and mismatch warning. |
| `geminiExecuteQueryUrlV1` | Removed during upgrade. New query paths stay in the originating page’s memory. |
| `usageSettingsV1` and `usageActivePlatformV1` | Appearance, language, feature switches and selected provider. |
| `usagePreviewV1` | A legacy preview key. The current options page has no simulation switch. |

## Read a JSON report

A ChatGPT report includes `account`, `readState`, `quotaSnapshot` and `telemetry`. A Gemini report identifies the provider with `platform`. In the invented report below, the credit balance is zero and there is no personal activity. The family activity is unknown. With `geminiUsage` still absent, the report says nothing about the five-hour allowance.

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

Use `exportedAt` for date arithmetic. The human-readable `exportedAtBeijing` field uses a Chinese time label in both interfaces. A reading can predate the report. See [exportData.ts](../../src/shared/exportData.ts) and [Privacy](privacy.md).

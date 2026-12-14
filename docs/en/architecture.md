# Architecture

[Project home](../../README.en.md) · [简体中文](../zh-CN/architecture.md)

Both browser targets use the same TypeScript and React sources. [WXT](../../wxt.config.ts) selects the output folder and archive name for each build. Each package contains four content scripts, a service worker and three extension pages.

The [consent screen](../../src/components/ConsentGate.tsx) keeps data hooks unmounted until approval. Only the options page can enable access. The [worker](../../src/background/siteAccess.ts) checks the disclosure revision and all three optional origins before registering the four scripts with `chrome.scripting`. Registrations last for one session and are checked again on startup. Revocation stops updates, unregisters the scripts and clears the session. Reload previously open pages as well.

![Page scripts and isolated readers send updates to the worker. The interface reads browser storage and can export a report on request.](../assets/architecture-en.svg)

The diagram follows a reading from a tab. The worker can also request Google usage directly. Export requires a user action.

## Follow a reading

| Context | Entry points | Responsibility |
| --- | --- | --- |
| Website | [ChatGPT bridge](../../entrypoints/init-hook.content.ts), [Google bridge](../../entrypoints/gemini-hook.content.ts) | Start in `MAIN` at `document_start`, observe selected responses and buffer early events. |
| Isolated extension scripts | [ChatGPT reader](../../entrypoints/usage.content.ts), [Google reader](../../entrypoints/gemini.content.ts) | Start at `document_idle`, inspect the DOM, check window messages and translate supported fields. |
| Extension worker | [background.ts](../../entrypoints/background.ts), [SnapshotManager](../../src/background/snapshotManager.ts) | Check senders, coordinate Google sync and process changes and cache clears in order. |
| Browser storage | [storage.ts](../../src/shared/storage.ts) | Read and write records and check values restored from earlier sessions. |
| UI | [useExtensionState](../../src/hooks/useExtensionState.ts), [components](../../src/components) | The popup, side panel and options page mount separate React trees and subscribe to the same storage changes. |
| File download | [exportData.ts](../../src/shared/exportData.ts) | Build the selected report, filter known credential fields and start a browser download. |

The page shares its execution environment with the `MAIN` scripts. Check the shape and contents of every window message, even when its origin matches. Privileged operations such as clearing data also check the sending extension context. See [Privacy](privacy.md) for how account and session data are handled.

## Why readings are merged

Suppose the overview supplies a weekly limit, then the analytics page supplies seven days of tokens. Keeping separate source records lets the panel add the token total while keeping the weekly limit.

1. Each source normally rejects older readings. The workspace token source can fill a missing period from an older response while preserving newer values for existing periods.
2. Most metrics share a single slot per `id`. Token slots also use `period` and `unit` so weekly and monthly readings can coexist.
3. When a DOM reading and a `wham-usage` or `workspace-tokens` reading are at most 120 seconds apart, a structured result takes precedence for matching metrics. It may include an exact reset time where a page shows only a rounded progress bar.
4. The merged timestamp is the newest contributing time. Individual cards can still have different ages. Each of four date-based series keeps at most eight windows. Credit activity keeps up to 200 events after deduplication by `usageId`.

The [regression suite](../../tests/telemetryRegression.test.ts) covers merging, time windows and partial data.

## Concurrent updates, restarts and sign-out

`SnapshotManager.enqueue` serializes updates in one worker instance. A failed operation leaves the queue ready for the next. Methods ending in `Locked` run inside the queue. Waiting for a task queued behind the current one would deadlock.

When a worker wakes in the same session it can restore readings from `chrome.storage.session`. Restarting the browser, updating, reloading or disabling the extension clears session storage. Only preferences, the active provider and consent persist on disk.

An explicit sign-out event clears ChatGPT records. HTTP 401 alone marks the session signed out while retaining earlier records. HTTP 403 and 429 preserve cached results and record an error. Clear the local cache before switching accounts within one profile.

## Gemini and Google One

Limits and credits have separate observation times. The UI warns about account mismatch only when both account hints exist and differ. A missing hint leaves the match unknown.

The worker checks the Gemini setting and outstanding requests before syncing. When direct reads yield no usable limits, it can reuse a usage tab or create an inactive one. It schedules cleanup after valid results or explicit sign-out and sets a 16-second timeout. Only the tab it created is eligible for automatic closure. During loading, the last usable result can remain visible.

Continue to [Data formats](data.md) or [Development](development.md).

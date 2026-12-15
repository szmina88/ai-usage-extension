# Development

[Project home](../../README.en.md) · [简体中文](../zh-CN/development.md)

Start with local examples. Most parser and interface changes can be tested without a live account.

## Set up a checkout

Use a separate `ai-usage-extension-store` directory so you can keep your GitHub 2.0.0 checkout intact. The branch check below should print `chrome-store-candidate`. Start store changes from that branch and select it as the base for store pull requests.

Use Node.js 24.15.0 and npm 11. See [package.json](../../package.json) for other supported Node versions. The archive verifier uses the Python 3.10+ standard library.

```sh
git clone --single-branch --branch chrome-store-candidate https://github.com/szmina88/ai-usage-extension.git ai-usage-extension-store
cd ai-usage-extension-store
git branch --show-current
npm ci
npm run check
npm run preview
```

The install step reads the lockfile and runs `wxt prepare` to generate local types. The check runs TypeScript followed by Vitest. Open `dist/preview/en.html` or `dist/preview/zh-CN.html` in a browser. These static examples have no active controls.

## Select a target

| Task | Chrome | Edge |
| --- | --- | --- |
| Start WXT in development mode | `npm run dev:chrome` | `npm run dev:edge` |
| Build an unpacked directory | `npm run build:chrome` | `npm run build:edge` |
| Package a ZIP | `npm run zip:chrome` | `npm run zip:edge` |

Run `npm run build:all` or `npm run zip:all` for both targets. If WXT cannot find your browser, build an unpacked directory and [load it manually](guide.md). Use a separate test profile so personal information stays out of test results.

## Find the right module

| Change | Start here | Verify |
| --- | --- | --- |
| Recognize a different page label | [localeAliases.ts](../../src/adapter/localeAliases.ts), [usageExtractor.ts](../../src/adapter/usageExtractor.ts) | Add a minimal example with adjacent cards and missing fields to [extractor.test.ts](../../tests/extractor.test.ts). |
| Update usage calculations | [telemetryParsers.ts](../../src/adapter/telemetryParsers.ts), [telemetryTypes.ts](../../src/shared/telemetryTypes.ts) | Preserve zero, missing values and exact large integers. |
| Parse Google usage | [geminiExtractor.ts](../../src/adapter/geminiExtractor.ts), [geminiHtmlParser.ts](../../src/adapter/geminiHtmlParser.ts) | Test both page elements and HTML in the worker. A worker has no page `document`. |
| Reconcile updates from multiple tabs | [snapshotManager.ts](../../src/background/snapshotManager.ts) | Reverse message order and check stale readings and new periods. |
| Update the popup or side panel | [QuotaPanel](../../src/components/QuotaPanel.tsx), [GeminiPanel](../../src/components/GeminiPanel.tsx), [TelemetryDashboard](../../src/components/TelemetryDashboard.tsx) | Try both themes, narrow widths and long numbers. |
| Revise interface copy | [UI strings](../../src/shared/locales), [browser metadata](../../public/_locales) | Preserve placeholders and run `tests/i18n.test.ts`. The extensions page and the in-app UI read separate files. |

## Recognize a new quota label

Suppose the site changes the wording for a weekly limit. Add a failing case that puts a different percentage on the neighboring card. Verify that the current parser misses the intended number. Then adjust the label rule, keeping extraction inside the correct card. Leave missing units and ambiguous times unresolved.

```sh
npm test -- tests/extractor.test.ts
npm run check
npm run preview
```

Review the edge cases in [Testing](testing.md). Changes to stored records need a test for older data and an update to [Data formats](data.md). Changes to permissions, site access or exported fields should also update [Privacy](privacy.md).

## Refresh the illustrations

The [preview script](../../scripts/preview.mjs) renders the real React components with fixed fictional numbers. It loads no profile pictures, accounts or exports. Regenerate both languages and inspect the labels and bars at an 880 × 600 viewport. Use double pixel density for a sharper image. Check for personal identifiers, browser tabs and local paths before publication.

# Testing

[Project home](../../README.en.md) · [简体中文](../zh-CN/testing.md)

Reproduce most failures with local HTML, a mock storage adapter and a fixed clock. Tests require no account and no personal usage report.

## Routine checks

```sh
npm run check
python scripts/verify_docs.py
npm run preview
npm run zip:all
python scripts/verify_release.py
node scripts/check_worker.mjs
```

The first command checks types and runs the full suite. To focus on one file, use `npm test -- tests/privacy.test.ts`. For continuous feedback, run `npm run test:watch`.

| Area | Tests | Cases to retain |
| --- | --- | --- |
| Page reading | [extractor](../../tests/extractor.test.ts), [initLimits](../../tests/initLimits.test.ts) | Adjacent cards, explicit sign-out, missing time zones and progress indicators. |
| Numbers and languages | [format](../../tests/format.test.ts), [i18n](../../tests/i18n.test.ts) | Large integers, zeros, compact units and complete translations in all five locales. |
| State and analytics | [background](../../tests/background.test.ts), [telemetryRegression](../../tests/telemetryRegression.test.ts) | Sender checks, ordering, duplicate updates, date windows, cache and error handling. |
| Google data | [gemini](../../tests/gemini.test.ts) | Limits, credits, personal and family activity, account mismatch. |
| Reports and clearing | [exportData](../../tests/exportData.test.ts), [privacy](../../tests/privacy.test.ts) | Nested fields, legacy addresses, zero balances and removal scope. |
| Documentation | [docs](../../tests/docs.test.ts) | Validate the weekly message and zero-balance report from both language editions with the extension code. |

The [documentation checker](../../scripts/verify_docs.py) compares topics and inspects relative links, example commands and images. It can identify text metadata in images. Review the visible content separately.

The [worker test](../../scripts/check_worker.mjs) runs the built Chrome worker in Node with simulated browser APIs. It checks denial, approval, session writes and revocation, using a fictional reading from the data guide. Network calls fail the test.

## Inspect the local fixture

Open the [sample page](../../test-fixtures/chatgpt-usage-sample.html) to inspect its seven scenarios. Automated tests load the same file in jsdom and verify the parsed results. The extension’s content scripts do not run on local files.

| Scenario | Expected result |
| --- | --- |
| `zh-full` | Ready, five metrics, 72% weekly allowance left. |
| `en-full` | Ready, 45% weekly allowance left and zero images remaining. |
| `partial` | Two metrics. The research record lacks an explicit limit. |
| `loading` | Reading while the page loads. |
| `closed` | Waiting for the usage page. A closed dialog alone cannot establish sign-out. |
| `signed-out` | An explicit sign-out prompt is recognized. |
| `unrecognized` | The container exists but the parser cannot interpret it. |

## Manual checks before a release

Run these separately in each target browser. Only test live data in an environment where you have permission.

The [consent](../../tests/consent.test.ts) and [UI](../../tests/consentGate.test.tsx) tests simulate Chrome permissions. Complete these checks in a browser before release.

- [ ] In a fresh profile, defer or deny access and verify there are no injected scripts, usage requests or account records.
- [ ] Accept, grant the three requested sites and reload. After a browser restart, readings should be empty while preferences remain.
- [ ] Test revocation from settings and from the browser separately. Verify script removal, stopped requests and an empty session. Reload the relevant pages and check again.

- [ ] Load each unpacked build. Open the popup, side panel and options page.
- [ ] Navigate by keyboard. Change appearance and language, reopen the popup and check persistence.
- [ ] Confirm that missing values remain distinct from zero. Review timestamps and account warnings when switching profiles.
- [ ] Export reports using dedicated test data. Inspect the fields and remove the files. Check the Gemini-only and full cache controls separately.
- [ ] Record the browser version, platform, reproduction steps and results. Replace personal details with invented examples.

[GitHub Actions](../../.github/workflows/verify.yml) checks pushes and pull requests targeting `chrome-store-candidate`. Review the results for the specific commit you are testing. Offline tests and archive checks cannot establish live site compatibility, account permissions or actual browser interactions.

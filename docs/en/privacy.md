# Data and privacy

[Project home](../../README.en.md) · [Privacy policy](../../PRIVACY.md#english) · [简体中文](../zh-CN/privacy.md)

Usage records stay in the current browser profile. On supported sites the extension can request updates using your existing sign-in. The project operates no server for collecting usage reports. Loading an account picture can also contact the service hosting that image.

## Before installation

The extension reads pages and can request usage data automatically. [OpenAI’s Terms of Use](https://openai.com/policies/terms-of-use/) restrict automated or programmatic data extraction. Review [Google’s terms](https://policies.google.com/terms) and the conditions for your accounts as well. The software license covers use and redistribution of the code. Each provider controls access to its services.

For an offline look at the interface, run `npm run preview`. Both examples use invented values and work without a signed-in account. Installing the extension allows scripts to run automatically on matching sites.

## Access and requests

| Permission or site | Purpose |
| --- | --- |
| `storage` | Store usage, profile details, preferences and some sync state in `chrome.storage.local`. |
| `alarms` | Update the toolbar badge at reset card expiry thresholds. |
| `sidePanel` | Display details alongside the active tab. |
| `chatgpt.com` | Content scripts read usage areas and selected responses on matching HTTPS pages. A page script also requests updates. |
| `gemini.google.com` and `one.google.com` | Read limits and credits on the page. The background worker has host access to request updates and may briefly open the usage page. |

See the [build configuration](../../wxt.config.ts) and the packaged `manifest.json`. The extension requests no `cookies` permission. The browser can still send cookies with authenticated requests. On ChatGPT the page script keeps session authorization data in memory for same-site requests. Keep logs, request headers and raw responses private.

On Google pages, messages in the page window may carry an email address, a query path and text from selected responses. Other scripts on that page can observe these messages. A Gemini query path and its parameters can persist locally for later updates. Protect the browser profile as personal data.

## What a report can contain

| Category | Stored examples | JSON export |
| --- | --- | --- |
| Account | Display name, email, avatar URL, plan and account comparison keys | Can include names and email. ChatGPT details may include an avatar URL. |
| Usage | Limits, reset times, tokens, storage, credit changes, plugin and skill counts, pseudonymous thread keys | Includes available details for the selected provider. Some fields may be absent. |
| Google One | Credit balance and recent individual or family activity | Can include activity entries. |
| Sync and preferences | Cached Gemini query, layout, language and active provider | Omits the separate query cache and settings. Google source fields use fixed public usage page URLs. |

The export filter drops known credential keys and overly deep branches. **Reports still contain personal data.** Hashed identifiers can link records to each other. Keep complete reports private.

## Remove data

1. Close provider tabs first to reduce the chance of a new reading arriving during cleanup. Turn off Gemini statistics to pause Gemini sync.
2. **Clear Gemini Cache** appears when a Gemini snapshot exists. It removes the Gemini snapshot and cached query. **Clear All Cache** also removes ChatGPT snapshots, source readings and usage details, then resets the read state.
3. Preferences remain. To stop all page scripts, disable or remove the extension and reload any open provider pages. Delete downloaded reports separately.

See [Security](../../SECURITY.md) for reporting guidance, [Architecture](architecture.md) for the data flow and [Data formats](data.md) for individual fields.

Titles matched from ChatGPT pages and summary requests are stored locally for display. Hiding them does not clear the cache. ChatGPT JSON exports omit titles.

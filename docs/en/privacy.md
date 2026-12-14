# Data and privacy

[Project home](../../README.en.md) · [Privacy policy](../../PRIVACY.md#english) · [简体中文](../zh-CN/privacy.md)

Site access is off by default. Reading starts only after you agree in settings and grant site permissions. Updates may use your current sign-in. Displaying a profile picture may contact its image service. The developer receives no usage reports.

## Before installation

The extension reads pages and can request usage data automatically. [OpenAI’s Terms of Use](https://openai.com/policies/terms-of-use/) restrict automated or programmatic data extraction. Review [Google’s terms](https://policies.google.com/terms) and the conditions for your accounts as well. The software license covers use and redistribution of the code. Each provider controls access to its services.

Run `npm run preview` for a static example with invented values. No site permission or login is needed.

## Access and requests

| Permission or site | Purpose |
| --- | --- |
| `storage` | Profile details, reading status and usage stay in `chrome.storage.session`. Consent revision, preferences and the selected provider use `chrome.storage.local`. |
| `scripting` | Register four packaged scripts only after approval and unregister them on revocation. |
| `sidePanel` | Display details alongside the active tab. |
| `chatgpt.com` | Content scripts read usage areas and selected responses on matching HTTPS pages. A page script also requests updates. |
| `gemini.google.com` and `one.google.com` | Read limits and credits on the page. The background worker has host access to request updates and may briefly open the usage page. |

See the [build configuration](../../wxt.config.ts) and the packaged `manifest.json`. The extension requests no `cookies` permission. The browser can still send cookies with authenticated requests. On ChatGPT the page script keeps session authorization data in memory for same-site requests. Keep logs, request headers and raw responses private.

On Google pages, messages in the page window can include an email, query URL or response text. Other scripts on that page can see them. Gemini query parameters stay in that tab’s memory. The worker does not replay queries across tabs.

## What a report can contain

| Category | Stored examples | JSON export |
| --- | --- | --- |
| Account | Display name, email, avatar URL, plan and account comparison keys | Can include names and email. ChatGPT details may include an avatar URL. |
| Usage | Limits, reset times, tokens, storage, credit changes, plugin and skill counts, pseudonymous thread keys | Includes available details for the selected provider. Some fields may be absent. |
| Google One | Credit balance and recent individual or family activity | Can include activity entries. |
| Sync and preferences | Layout, language and active provider | Omits settings. Google source fields use fixed public addresses. |

The export filter drops known credential keys and overly deep branches. **Reports still contain personal data.** Hashed identifiers can link records to each other. Keep complete reports private.

## Remove data

1. Close provider tabs first to reduce the chance of a new reading arriving during cleanup. Turn off Gemini statistics to pause Gemini sync.
2. Choose **Clear Gemini Cache** when a snapshot is present, or **Clear All Cache** to remove ChatGPT readings as well. Preferences remain. Worker suspension preserves this session, while restarting the browser clears readings.
3. To revoke, choose **Stop access and clear session data** and reload provider tabs. Upgrade removes previous usage caches from disk. Delete downloaded reports separately.

See [Security](../../SECURITY.md) for reporting guidance, [Architecture](architecture.md) for the data flow and [Data formats](data.md) for individual fields.

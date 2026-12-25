# Install and use the extension

[Project home](../../README.en.md) · [简体中文](../zh-CN/guide.md)

Read the [privacy guide](privacy.md) before installation. To explore without connecting to an account, use the examples below or generate an [offline preview](development.md).

![Two example panels with invented quota, token and credit values.](../assets/panels-en.png)

## Choose the browser package

Open the [v2.0.1 release](https://github.com/szmina88/ai-usage-extension/releases/tag/v2.0.1) and find **Assets**. GitHub also provides source archives that require a build first.

| Browser | ZIP | Extensions page |
| --- | --- | --- |
| Chrome | `ai-usage-extension-chrome-v2.0.1.zip` | `chrome://extensions` |
| Edge | `ai-usage-extension-edge-v2.0.1.zip` | `edge://extensions` |

1. Extract the ZIP into a permanent folder. Check that `manifest.json`, `popup.html` and `background.js` are together.
2. Enter the address from the table in the browser you chose. Enable **Developer mode** and select **Load unpacked**.
3. Choose the folder containing `manifest.json`. Look for **AI Usage Stats** version 2.0.1 in the list.
4. Pin the extension in the toolbar. Click its icon for the popup, the gear for settings or the side panel icon for details.

If your organization blocks local extensions, contact your administrator. See the installation guides for [Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world) and [Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading).

## Read the numbers

- **Bars show what remains.** In the example, 72% of the ChatGPT weekly allowance remains. Gemini shows 64% left and 36% used in its five-hour window. Its weekly window is separate.
- **Token totals show consumption.** A total appears only when a matching figure is available. The side panel shows the full integer. A week or month may be a rolling window, so dates can differ from billing periods.
- **Skydive shows an estimate.** It uses the remaining weekly allowance and may be constrained by a five-hour limit. Override the plan or switch to Deep Research in settings. Images show the reported count without a percentage when the total is unknown.
- **Zero is a reading.** Missing initial quota values stay blank. Google One credits have a separate balance.
- **Check the time label.** ChatGPT reset timestamps with a known zone are shown in UTC+8. A source that supplies only a clock time or relative description may retain that wording.
- **Custom dates.** Keep a signed-in ChatGPT tab active and use the date picker in the side panel. Both dates count. Conversation details use the latest report independently.

## Preferences and exports

The initial theme is light. Choose dark mode or follow the system appearance if you prefer. The interface follows the system language until you select a language and click **Save**. It supports English, Simplified Chinese, Traditional Chinese, Japanese and Korean. Recognition of a provider’s page depends on its current language and structure.

Automatic switching follows the active tab. Turn it off to select a provider with the double-arrow button. Disabling Gemini pauses its sync. Clear existing records separately.

The export button downloads a JSON report for the selected provider. Hiding account details in the interface can still leave your name and email in the report. Hiding the export button only changes the interface. Clearing the extension cache leaves downloaded files in place.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The manifest cannot be found | Extract the ZIP and select the folder directly containing `manifest.json`. |
| The panel is empty | Check the selected provider, sign-in state, site permissions and last update time. Use live sync only where permitted. |
| Account mismatch | Check the signed-in account on both Google services before interpreting the readings together. |
| A tab appears briefly | If direct requests return no usable Gemini limits, the extension may open the usage page in the background. It only attempts to close a tab it created. |
| HTTP 403 or 429 | The service denied access or limited requests. Stop refreshing and check permissions or wait. |
| The provider shows a different value | Compare the timestamp, date range and source. A cached reading or an estimated percentage may explain the difference. |

## Update or remove

Keep the old archive and [verify the new one](release.md). Replace the contents of the existing installation folder with the new build and click **Reload** on the extensions page. To uninstall, clear the cache if desired, then remove the extension. Delete downloaded reports and the installation folder separately if you no longer need them.

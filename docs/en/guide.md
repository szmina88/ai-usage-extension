# Install and use the extension

[Project home](../../README.en.md) · [简体中文](../zh-CN/guide.md)

Read the [privacy guide](privacy.md) before installation. To explore without connecting to an account, use the examples below or generate an [offline preview](development.md).

![Two example panels with invented quota, token and credit values.](../assets/panels-en.png)

## Choose the browser package

For the original edition, download the Chrome or Edge package from the [GitHub v2.0.0 release](https://github.com/szmina88/ai-usage-extension/releases/tag/v2.0.0). The table below lists test packages built from `chrome-store-candidate` using the [development guide](development.md). The store candidate requires Chrome 116 or later. Use a separate browser profile and installation folder to preserve the original installation and its local records.

| Browser | ZIP | Extensions page |
| --- | --- | --- |
| Chrome | `ai-usage-extension-chrome-v2.0.1.zip` | `chrome://extensions` |
| Edge | `ai-usage-extension-edge-v2.0.1.zip` | `edge://extensions` |

1. Extract the ZIP into a permanent folder. Check that `manifest.json`, `popup.html` and `background.js` are together.
2. Enter the address from the table in the browser you chose. Enable **Developer mode** and select **Load unpacked**.
3. Choose the folder containing `manifest.json`. Look for **AI Usage Stats** version 2.0.1 in the list.
4. Open the popup and choose **Review access**. Read the notice and decide whether to allow access. Choose **Agree and request site access** and grant site permissions to enable it. Deferring or denying keeps the extension off.
5. Reload open provider tabs. Restarting the browser clears readings. To revoke, choose **Stop access and clear session data** in settings and reload the relevant tabs.

If your organization blocks local extensions, contact your administrator. See the installation guides for [Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world) and [Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading).

## Read the numbers

- **Bars show what remains.** In the example, 72% of the ChatGPT weekly allowance remains. Gemini shows 64% left and 36% used in its five-hour window. Its weekly window is separate.
- **Token totals show consumption.** A total appears only when a matching figure is available. The side panel shows the full integer. A week or month may be a rolling window, so dates can differ from billing periods.
- **Some percentages are estimates.** If the source gives a remaining count without a total for research or images, the panel estimates a percentage using a preset capacity. Check the provider’s page for the current allowance.
- **A zero is a reading.** A dash indicates missing information. Google One credits have their own balance, independent of Gemini usage windows.
- **Check the time label.** ChatGPT reset timestamps with a known zone are shown in UTC+8. A source that supplies only a clock time or relative description may retain that wording.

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

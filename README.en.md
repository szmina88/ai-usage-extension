# AI Usage Stats

[简体中文](README.md) · [User guide](docs/en/guide.md) · [Privacy policy](PRIVACY.md#english) · [Development](docs/en/development.md) · [Changelog](CHANGELOG.md)

Check your remaining ChatGPT and Gemini allowances and reset times from the Chrome or Microsoft Edge toolbar. Open the side panel for available token counts, storage details and Google One AI credits.

![The ChatGPT panel in light mode and the Gemini panel in dark mode, both rendered with sample data.](docs/assets/panels-en.png)

*Both examples use the shipping React components and invented values. The extension displays one provider at a time.*

## New in v2.0.1

The second card now estimates Skydive time from the remaining shared weekly allowance. Select Deep Research instead, or override the detected plan in settings. The Plus estimate assumes 60 minutes per week. Shorter usage limits can reduce actual availability.

- Show reported image counts, subscription dates and the next reset card expiry. Both browsers use the new `alarms` permission to update the badge at 48, 24, 6 and 1 hour before expiry.
- Include today in the rolling 7- and 30-day windows using Beijing time. Query an inclusive date range from an active, signed-in ChatGPT tab. Available history depends on the provider.
- Show conversation coverage, response modes and reasoning effort. Titles appear asynchronously when available and are excluded from ChatGPT JSON exports. Conversation details use the latest report, independently of the date picker.
- Configure the popup and side panel separately. Hidden cards release space. Missing initial readings stay blank while real zeros remain visible.

## Install v2.0.1

| Browser | Package | Extensions page |
| --- | --- | --- |
| Google Chrome | [Download for Chrome](https://github.com/szmina88/ai-usage-extension/releases/download/v2.0.1/ai-usage-extension-chrome-v2.0.1.zip) | `chrome://extensions` |
| Microsoft Edge | [Download for Edge](https://github.com/szmina88/ai-usage-extension/releases/download/v2.0.1/ai-usage-extension-edge-v2.0.1.zip) | `edge://extensions` |

Extract the ZIP to a permanent folder. Enable developer mode on the extensions page, choose **Load unpacked** and select the folder containing `manifest.json`. Keep the folder in place while the extension is installed.

[Release notes](https://github.com/szmina88/ai-usage-extension/releases/tag/v2.0.1) · [SHA-256 checksums](https://github.com/szmina88/ai-usage-extension/releases/download/v2.0.1/SHA256SUMS.txt)

[Download the offline handbook](https://github.com/szmina88/ai-usage-extension/releases/download/v2.0.1/ai-usage-extension-docs-v2.0.1.zip). Extract the archive, then open `en.html` for English or `index.html` for Chinese. The package includes editable Markdown and illustrations.

## Before you use it

The extension stores usage and some account details in your browser. It reads page content and selected network responses, and it requests updates from the providers using your signed-in session. A background tab may briefly appear during Gemini sync. Keep exported JSON private because it can contain email addresses, display names and activity.

[OpenAI’s Terms of Use](https://openai.com/policies/terms-of-use/) restrict automated or programmatic data extraction. Check that your intended use is permitted. To explore the interface or run the tests offline, use the included samples without signing in.

## Build from source

Use Node.js 24.15.0 and npm. In the repository root, run

```sh
npm ci
npm run check
npm run preview
npm run zip:all
```

Open `dist/preview/en.html` for the offline examples. The unpacked builds and ZIPs are in `dist/chrome/` and `dist/edge/`.

## Documentation

| Task | Guide |
| --- | --- |
| Install, switch providers or investigate missing data | [User guide](docs/en/guide.md) |
| Review browser access, network requests and local data | [Privacy](docs/en/privacy.md) |
| Trace a reading from a tab to the side panel | [Architecture](docs/en/architecture.md) |
| Look up a message, storage key or export field | [Data formats](docs/en/data.md) |
| Make and verify a change | [Development](docs/en/development.md) · [Testing](docs/en/testing.md) |
| Package, verify or roll back a version | [Releases](docs/en/release.md) |
| Propose a change or report a problem | [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) |

## Author and license

Built and maintained by **szmina**. The project uses the [Apache License 2.0](LICENSE). Bundled components retain their [third-party licenses](THIRD_PARTY_NOTICES.txt).

This independent project has no affiliation with OpenAI, Google or Microsoft. Product names identify the supported services and browsers.

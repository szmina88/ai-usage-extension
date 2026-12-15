# AI Usage Stats · Chrome Web Store candidate 2.0.1

[简体中文](README.md) · [User guide](docs/en/guide.md) · [Privacy policy](PRIVACY.md#english) · [Development](docs/en/development.md) · [Changelog](CHANGELOG.md)

**The `chrome-store-candidate` branch is for the Chrome Web Store.** Version 2.0.1 is a candidate and is not yet listed. The original GitHub edition has its own [`main` branch](https://github.com/szmina88/ai-usage-extension/tree/main). The [`v2.0.0` tag](https://github.com/szmina88/ai-usage-extension/tree/v2.0.0) preserves the exact source of the original release.

Check your remaining ChatGPT and Gemini allowances and reset times from the Chrome or Microsoft Edge toolbar. Open the side panel for available token counts, storage details and Google One AI credits.

![The ChatGPT panel in light mode and the Gemini panel in dark mode, both rendered with sample data.](docs/assets/panels-en.png)

*Both examples use the shipping React components and invented values. The extension displays one provider at a time.*

## Choose an edition

| Edition | Where to get it | Access and storage |
| --- | --- | --- |
| GitHub 2.0.0 | [Chrome and Edge downloads](https://github.com/szmina88/ai-usage-extension/releases/tag/v2.0.0) | The original site access and local caching behavior is described in the [2.0.0 privacy policy](https://github.com/szmina88/ai-usage-extension/blob/main/PRIVACY.md#english). |
| Chrome Web Store candidate 2.0.1 | Build the Chrome package from this branch | The extension asks for consent and site permissions. Usage and account details stay in the current session. See the [store privacy policy](PRIVACY.md#english). |

## First use of the store candidate

- [Load the build](docs/en/guide.md) in Chrome 116 or later. Open the popup, choose **Review access** and read the disclosure in settings.
- Scripts run only after you choose **Agree and request site access** and grant the browser permissions. Reload any open provider tabs. Choosing **Not now** keeps access off.
- Account details, readings and status last for the current browser session. Preferences and consent survive a browser restart. Upgrading removes legacy readings stored on disk.
- Choose **Stop access and clear session data** in settings to revoke access. Reload provider tabs and delete any unwanted JSON downloads separately.

The extension can request updates using an existing session. Google sync may briefly open a background tab. Read the [privacy policy](PRIVACY.md#english) and [OpenAI’s Terms of Use](https://openai.com/policies/terms-of-use/). Use only where permitted.

## Build from source

Use Node.js 24.15.0 and npm. From an empty directory, run

```sh
git clone --branch chrome-store-candidate --single-branch https://github.com/szmina88/ai-usage-extension.git ai-usage-extension-store
cd ai-usage-extension-store
git branch --show-current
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

# Release and rollback

[Project home](../../README.en.md) · [简体中文](../zh-CN/release.md)

Run `git branch --show-current` before packaging and confirm it prints `chrome-store-candidate`. Check the commit, version and checksums. Upload only the Chrome package listed below to the Chrome Web Store. The Edge build on this branch is for compatibility testing.

The original GitHub edition lives on [`main`](https://github.com/szmina88/ai-usage-extension/tree/main). Preserve the [`v2.0.0` tag](https://github.com/szmina88/ai-usage-extension/tree/v2.0.0) and its [release assets](https://github.com/szmina88/ai-usage-extension/releases/tag/v2.0.0). Release, fix and roll back the store edition using commits from the store branch.

## Prepare a release

1. Confirm the selected commit passed its checks. Compare the version and download links in `package.json`, `package-lock.json`, the [changelog](../../CHANGELOG.md) and both home pages.
2. Review changes to permissions, sites and stored data. Update [third-party notices](../../THIRD_PARTY_NOTICES.txt) when bundling new runtime code.
3. In a clean checkout, run the following commands. Installation needs access to npm or a populated local cache.

```sh
npm ci
npm run check
python scripts/verify_docs.py
npm run preview
npm run zip:all
python scripts/verify_release.py
node scripts/check_worker.mjs
```

The [verifier](../../scripts/verify_release.py) compares the archive and build directory. It rejects required site access and static script injection, verifies the four runtime files, permissions, pages, locales and notices, then writes `dist/SHA256SUMS.txt`.

## Package the offline handbook

For a release that includes the handbook, run these commands in a Python 3.11 or newer virtual environment. Skip this step for browser builds alone.

```sh
python -m pip install --only-binary=:all: --require-hashes -r scripts/requirements-docs.txt
python scripts/build_handbook.py
```

The [handbook builder](../../scripts/build_handbook.py) packages both language editions, Markdown sources, styles and local illustrations in a separate ZIP. Extract it and open `index.html` and `en.html` offline. Check navigation, illustrations, examples and language switching. Source links and downloads on GitHub require a connection.

## Attach the files

| Path | Purpose |
| --- | --- |
| `dist/chrome/ai-usage-extension-chrome-v2.0.1.zip` | Candidate package for Chrome Web Store review. |
| `dist/edge/ai-usage-extension-edge-v2.0.1.zip` | Edge compatibility testing. |
| `dist/ai-usage-extension-docs-v2.0.1.zip` | Offline handbook and Markdown sources. |
| `dist/SHA256SUMS.txt` | Verify the two browser packages. |

Record the results of the [manual checks](testing.md) and any remaining gaps. Verify the listing, publisher, version and privacy disclosures in the Chrome Web Store Developer Dashboard before submitting for review. Once the listing is public, verify the installation flow and add the confirmed store URL to the Chinese and English guides on this branch. Keep the original GitHub download links, packages and tag intact.

## Verify a download

In Windows PowerShell, run the following from the download directory. Compare the result with the corresponding entry in `SHA256SUMS.txt`.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\ai-usage-extension-chrome-v2.0.1.zip
Get-FileHash -Algorithm SHA256 -LiteralPath .\ai-usage-extension-edge-v2.0.1.zip
```

On Linux, place both browser archives and the checksum file together and run `sha256sum -c SHA256SUMS.txt`. A checksum can detect a damaged download. Also confirm that the files came from this project’s repository.

## Roll back

Disable the affected version on the extensions page first. If a verified earlier build is available, check its compatibility with the stored data. Save any reports you need in a private location. Replace the entire installation folder before reloading to avoid mixing builds. If no suitable earlier build exists, keep the extension disabled until a fix is available.

Maintainers should document the affected version, symptoms and recovery steps in the release notes. Publish a fix under a new version and retain the original checksums.

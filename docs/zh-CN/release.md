# 发布与回退

[项目首页](../../README.md) · [English](../en/release.md)

发布前运行 `git branch --show-current`，确认当前分支为 `chrome-store-candidate`。核对提交、版本号和安装包校验值后，只向 Chrome 应用商店上传下表中的 Chrome 包。此分支构建的 Edge 包供兼容性测试使用。

GitHub 原版由 [`main`](https://github.com/szmina88/ai-usage-extension/tree/main) 分支维护。保留 [`v2.0.0` 标签](https://github.com/szmina88/ai-usage-extension/tree/v2.0.0)和对应的[发布文件](https://github.com/szmina88/ai-usage-extension/releases/tag/v2.0.0)。商店版单独发布，修复和回退都使用商店分支的提交。

## 准备版本

1. 确认用于发布的提交已经通过代码检查。检查 `package.json`、`package-lock.json`、[版本记录](../../CHANGELOG.md)和两个首页中的版本与下载地址。
2. 比较本次与上次的权限、站点和数据保存方式。若引入了新的运行时代码，请更新[第三方声明](../../THIRD_PARTY_NOTICES.txt)。
3. 在干净的工作目录中运行以下命令。安装依赖时需要访问 npm 或使用本地缓存。

```sh
npm ci
npm run check
python scripts/verify_docs.py
npm run preview
npm run zip:all
python scripts/verify_release.py
node scripts/check_worker.mjs
```

[检查脚本](../../scripts/verify_release.py)会比对 ZIP 和构建目录，拒绝预先授予的站点、自动注入脚本和额外权限，核对四个按需加载的脚本、入口、版本、语言与许可。通过后写入 `dist/SHA256SUMS.txt`。

## 制作离线手册

如果同时发布手册，请在 Python 3.11 或更高版本的虚拟环境中运行以下命令。仅构建扩展时可跳过此步骤。

```sh
python -m pip install --only-binary=:all: --require-hashes -r scripts/requirements-docs.txt
python scripts/build_handbook.py
```

[手册生成脚本](../../scripts/build_handbook.py)将两种语言的 Markdown、样式和本地图片放入独立的 ZIP。解压后断开网络，分别打开 `index.html` 和 `en.html`，确认导航、图片、代码示例和语言切换正常。链接到 GitHub 的源码和下载文件需要联网。

## 发布文件

| 位置 | 用途 |
| --- | --- |
| `dist/chrome/ai-usage-extension-chrome-v2.0.1.zip` | 提交 Chrome 应用商店审核的候选安装包。 |
| `dist/edge/ai-usage-extension-edge-v2.0.1.zip` | 用于测试 Edge 兼容性。 |
| `dist/ai-usage-extension-docs-v2.0.1.zip` | 中英文离线手册与原文。 |
| `dist/SHA256SUMS.txt` | 核对两个浏览器安装包的 SHA-256 值。 |

逐项记录[人工检查](testing.md)的结果和仍待验证的项目。在 Chrome 应用商店开发者后台核对条目、发布者、版本和隐私说明，再提交审核。公开后验证商店详情页和安装流程，将真实的商店链接补入本分支的中英文说明。保留 GitHub 原版的下载地址、安装包和标签。

## 校验下载

Windows 用户可以在下载目录中运行以下命令，将输出与同一版本的 `SHA256SUMS.txt` 比较。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\ai-usage-extension-chrome-v2.0.1.zip
Get-FileHash -Algorithm SHA256 -LiteralPath .\ai-usage-extension-edge-v2.0.1.zip
```

Linux 用户可以把两个浏览器安装包和校验文件放在同一目录后运行 `sha256sum -c SHA256SUMS.txt`。校验值可以发现下载损坏。请同时确认下载地址属于项目仓库。

## 发现问题后如何回退

先在扩展管理页停用问题版本。若有已经验证的旧包，检查旧版本能否读取现有本地数据。需要保留的报告请先妥善备份。完整替换安装目录后重新加载，避免混用两个版本的脚本。若没有可用旧包，请保持停用并等待修复。

维护者应在发布说明中写明受影响的版本、已知现象和恢复办法。修复后发布新版本，保留原有版本号和校验记录。

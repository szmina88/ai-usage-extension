# 发布与回退

[项目首页](../../README.md) · [English](../en/release.md)

Chrome 和 Edge 使用同一版本号。安装包分别构建。当前两个目标都使用 Manifest V3，如果打包内容完全相同，两份 ZIP 可以拥有相同的 SHA-256 值。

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
| `dist/chrome/ai-usage-extension-chrome-v2.0.1.zip` | Chrome 用户下载。 |
| `dist/edge/ai-usage-extension-edge-v2.0.1.zip` | Edge 用户下载。 |
| `dist/ai-usage-extension-docs-v2.0.1.zip` | 中英文离线手册与原文。 |
| `dist/SHA256SUMS.txt` | 核对两个浏览器安装包的 SHA-256 值。 |

在 GitHub 上用同一提交创建版本标签和发布草稿。上传两个浏览器安装包、校验文件和本次构建的离线手册，确认文件名与文档链接一致。逐项记录[人工检查](testing.md)的结果，说明未验证的项目。发布后从公开链接下载附件，核对摘要和扩展清单。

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

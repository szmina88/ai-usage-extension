# 参与开发 · Contributing

[简体中文首页](README.md) · [English home](README.en.md)

## 反馈问题

请先搜索[已有问题](https://github.com/szmina88/ai-usage-extension/issues)。如果没有相同记录，请写出浏览器和扩展版本、界面语言、操作步骤、预期结果和实际结果。涉及隐私或安全时，请先阅读[安全说明](SECURITY.md)。

例如，报告「在英文样例中，图像生成剩余 0 次，卡片却显示暂无数据」时，请指出是哪一个场景，并附上能重现问题的最小虚构样例。无需提供真实账号或完整的网页内容。

## 提交改动

1. 阅读[开发指南](docs/zh-CN/development.md)。商店版的修改从 `chrome-store-candidate` 创建分支，提交合并请求时选择 `chrome-store-candidate` 作为目标。`main` 用于 GitHub 原版 2.0.0。
2. 尽量让一次修改只解决一个问题。修复缺陷时，先写能重现现象的测试。
3. 运行 `npm run check`，并按[测试指南](docs/zh-CN/testing.md)验证涉及的浏览器或页面。更新相关中英文文档。
4. 在合并请求中说明改动原因、验证结果和仍需确认的事项。图片使用 `npm run preview` 生成的虚构数据。
5. 仅提交你有权分发的内容。项目采用 [Apache-2.0](LICENSE)，第三方代码需保留其作者和许可声明。

## Report a problem

Search [existing issues](https://github.com/szmina88/ai-usage-extension/issues) first. Include the browser and extension versions, display language, steps, expected result and observed result. Read [Security](SECURITY.md) before reporting a privacy or security concern.

For example, if a zero image allowance appears as missing, identify the sample scenario and supply the smallest fictional input that reproduces it. Keep real account details and full page captures private.

## Submit a change

1. Follow the [development guide](docs/en/development.md). Start store changes from `chrome-store-candidate` and target `chrome-store-candidate` when opening a pull request. The `main` branch is for the original GitHub 2.0.0 edition.
2. Keep the change focused. For a fix, add a test that reproduces the problem.
3. Run `npm run check` and [test](docs/en/testing.md) the affected browser or page. Update both language editions of the relevant guide.
4. Describe the motivation, checks performed and any remaining uncertainty in the pull request. Generate illustrations with `npm run preview` using fictional data.
5. Contribute only work you have the right to distribute. The project uses [Apache-2.0](LICENSE). Preserve authorship and licenses for third-party code.

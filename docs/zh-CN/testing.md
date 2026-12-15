# 测试指南

[项目首页](../../README.md) · [English](../en/testing.md)

多数回归问题可以用本地网页片段、模拟存储和固定时间重现。测试过程中不需要登录账号，也不需要把个人用量报告交给任何人。

## 日常检查

```sh
npm run check
python scripts/verify_docs.py
npm run preview
npm run zip:all
python scripts/verify_release.py
node scripts/check_worker.mjs
```

`npm run check` 先做类型检查，再运行全部测试。若需只运行一个文件，可用 `npm test -- tests/privacy.test.ts`。持续编辑时使用 `npm run test:watch`。

| 关注点 | 测试文件 | 重点检查 |
| --- | --- | --- |
| 页面识别 | [extractor](../../tests/extractor.test.ts)、[initLimits](../../tests/initLimits.test.ts) | 相邻卡片、明确退出、缺少时区和进度提示。 |
| 数字与语言 | [format](../../tests/format.test.ts)、[i18n](../../tests/i18n.test.ts) | 超大整数、零值、单位缩写和五种语言的文字是否齐全。 |
| 并发与统计 | [background](../../tests/background.test.ts)、[telemetryRegression](../../tests/telemetryRegression.test.ts) | 消息来源、乱序、去重、时间范围、缓存与错误状态。 |
| Google 数据 | [gemini](../../tests/gemini.test.ts) | 额度、点数、个人与家庭活动、账号不一致提示。 |
| 导出和清除 | [exportData](../../tests/exportData.test.ts)、[privacy](../../tests/privacy.test.ts) | 嵌套字段、旧地址、零余额和清除范围。 |
| 文档示例 | [docs](../../tests/docs.test.ts) | 读取中英文数据格式指南里的 JSON，用扩展代码验证周额度消息和零余额报告。 |

[文档检查脚本](../../scripts/verify_docs.py)会逐一检查两种语言的主题、相对链接、示例命令和图片。自动检查可以发现图片中的文字元数据，图里实际显示的内容仍需人工检查。

[后台脚本测试](../../scripts/check_worker.mjs)在 Node 中执行打包后的 Chrome 后台脚本。它模拟浏览器接口，验证首次拒绝、同意、写入会话和撤回授权。测试使用文档里的虚构读数，禁止联网。

## 手动检查离线示例

打开[本地样例页](../../test-fixtures/chatgpt-usage-sample.html)，逐项切换下表中的场景。页面用于查看样例结构。自动测试会在 jsdom 中加载同一文件并检查解析结果。扩展本身不会注入本地文件页面。

| 场景 | 预期结果 |
| --- | --- |
| `zh-full` | 就绪，5 项指标，周额度剩余 72%。 |
| `en-full` | 就绪，周额度剩余 45%，图像生成剩余 0。 |
| `partial` | 识别到 2 项，原始深度研究记录没有总量。 |
| `loading` | 正在读取，等待页面加载完毕。 |
| `closed` | 等待打开用量页，不能据此判断账号已退出。 |
| `signed-out` | 识别明确的退出提示。 |
| `unrecognized` | 找到容器，但无法识别其中的数据。 |

## 发布前的浏览器检查

下面是人工检查清单。自动测试通过后仍需在目标浏览器单独验证交互。只在获准的环境中检查在线数据。

[授权逻辑测试](../../tests/consent.test.ts)和[界面测试](../../tests/consentGate.test.tsx)模拟浏览器权限。实际发布前还需执行以下检查。

- [ ] 使用独立的空白浏览器配置。首次安装后选择「暂不启用」和拒绝授权，确认没有网站脚本、用量请求或账号记录。
- [ ] 同意并授予权限，再刷新页面。确认只有三个指定站点被授权。浏览器重启后读数应消失，外观偏好仍保留。
- [ ] 在设置中停止读取，并从浏览器撤销权限。确认后台停止请求、注销脚本、清空会话。刷新相关网页后再次检查。

- [ ] Chrome 和 Edge 分别加载对应目录。确认弹窗、侧边栏、设置页能打开。
- [ ] 使用键盘切换焦点，切换外观和语言，再次打开弹窗确认设置保留。
- [ ] 确认缺失数据不会显示为 0。切换账号时检查时间标记和账号提示。
- [ ] 使用专用测试数据导出两种报告，核对字段后清理文件。依次测试清除 Gemini 和清除全部缓存。
- [ ] 记录浏览器版本、平台、复现步骤和验证结果。涉及个人信息时改用虚构样例。

[GitHub Actions](../../.github/workflows/verify.yml) 会检查推送到 `chrome-store-candidate` 的提交和以该分支为目标的合并请求。请在对应提交下查看测试结果。离线测试和安装包检查无法确认服务提供方当前页面、账号权限或浏览器实际交互。

# Security Policy

## 支持的版本

| 版本 | 是否接受安全修复 |
|---|---|
| 最新发布版（当前 0.2.x） | 是 |
| 更早版本 | 否，请先升级到最新版 |

## 报告漏洞

请不要在公开 Issue 中披露可被利用的漏洞细节。

优先使用 GitHub 的私密漏洞报告：仓库页面 **Security → Report a vulnerability**（Private vulnerability reporting）。如果该入口不可用，请通过 GitHub 个人主页 [@yanshunteng-commits](https://github.com/yanshunteng-commits) 上的公开联系方式联系维护者，并注明是安全报告。

报告时请尽量包含：受影响版本、复现步骤、影响范围，以及你是否已公开披露。维护者会确认收到、在修复发布后致谢（除非你希望匿名）。

## 使用者须知（数据流向）

- PDF 原文件与解析结果只保存在本机 `~/.dsh/pdf-translate/docs`，插件不修改原 PDF。
- 段落文字、图片 OCR 文字行与整图会发送给你在 DeepSeek Harness 中配置的模型 provider 做翻译；处理敏感文档前，请确认该 provider 的数据政策符合你的要求。
- 译文缓存保存在本机 `~/.dsh/pdf-translate/cache/text-cache.json`，导出图片在 `~/.dsh/pdf-translate/exports/`。分享日志或截图求助前，请检查其中是否含有文档内容、个人路径或密钥。
- `pylibs/` 随附第三方二进制依赖，其版本与许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)；依赖本身的漏洞请同时报告给上游项目。

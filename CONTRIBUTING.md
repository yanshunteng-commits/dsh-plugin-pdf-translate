# Contributing to dsh-plugin-pdf-translate

感谢你愿意帮忙。这个插件由 [@yanshunteng-commits](https://github.com/yanshunteng-commits) 作为主要维护者（primary maintainer）维护，欢迎 Issue 和 Pull Request。

## 报告问题

请通过 [GitHub Issues](https://github.com/yanshunteng-commits/dsh-plugin-pdf-translate/issues) 报告，并尽量附上：

- 插件版本（见 `package.json` 的 `version`，或插件市场里显示的版本）
- DeepSeek Harness 版本（本插件要求 `engines.dsh: ^0.4.0-rc.1`）
- Windows 版本与 Python 运行时路径（是否用了默认的 DSH 自带 Python）
- 复现步骤、期望结果与实际结果；涉及某类 PDF 时，说明页数、是否扫描版、是否含内嵌图片
- 报错截图或日志片段（请先删掉其中的个人路径、API Key 和文档内容）

安全漏洞不要发公开 Issue，见 [SECURITY.md](SECURITY.md)。

## 本地开发

环境要求与安装方式见 [README.md](README.md)。简要说明：

- 插件主体是 `index.js`（Host 侧）与 `client.js`（客户端 UI），PDF 解析与 OCR 在 `scripts/`（`extract.py` / `ocr.py` / `localize.py`）。
- `pylibs/` 是 Windows x64 + CPython 3.12 的预编译依赖（约 322 MB），不要手工改里面的文件；升级依赖时请同步更新 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 的版本与许可表。
- 改完后请在 DSH 里实际打开一份 PDF 验证：PDF 对照、文本对照、原版页面图片 OCR 三个页签至少各走一遍。

## 提交 Pull Request

- 一个 PR 只做一件事，标题说明改了什么、为什么。
- 涉及行为变化时，同步更新 README / `docs/DETAIL.md` 和 [CHANGELOG.md](CHANGELOG.md) 的 Unreleased 段。
- 不要提交个人 PDF、译文缓存、导出图片、API Key 或本机绝对路径。
- 提交即表示你同意你的贡献以本仓库的 AGPL-3.0-or-later 许可发布。

## 版本发布（维护者）

1. 更新 `package.json` 的 `version`，在 CHANGELOG.md 记录本版变更。
2. 提交 `release x.y.z: ...`，再把新版本追加到 `market/index.json`（固定 commit），提交 `market index: add x.y.z`。
3. 在 GitHub 上为该版本打 tag 并创建 Release，附上变更说明。

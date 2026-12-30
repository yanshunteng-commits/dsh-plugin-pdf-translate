# PDF 点选翻译（DeepSeek Harness 插件）

> **English summary:** `dsh-plugin-pdf-translate` is a DeepSeek Harness (DSH) plugin for reading foreign-language PDFs side by side with Chinese translations. It renders the original page and a translated page in parallel, overlays translations at the original paragraph positions, OCRs text inside embedded figures and translates it line by line, and can export localized figure images as PNG. It supports glossaries, whole-page pre-translation, translation caching, and paragraph polishing. Maintained by [@yanshunteng-commits](https://github.com/yanshunteng-commits) (primary maintainer). Current version: **0.2.7** (2026-12-29). License: **AGPL-3.0-or-later** (see [LICENSE](LICENSE)); bundled third-party packages are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
>
> **隐私 / Privacy:** PDFs stay on the local machine. Paragraph text and figure images are sent to the model provider configured in DSH for translation. See “数据与隐私” below.

在 DeepSeek Harness 会话里上传 PDF：**默认「PDF 对照」左右并排显示原版页面和译文版页面——左边原版 PDF 页面，右边中文译文覆盖在对应段落位置，PDF 内嵌图片的文字也会自动 OCR 并翻译覆盖显示**；也可切换「文本对照」逐段左右对照原文/译文，或「原版页面」点图片 → 本地 OCR 出文字行 → 点某行看译文，并**导出中文图 PNG**；支持术语表、整页预翻译、译文缓存、段落润色。

## 环境要求

- **Windows x64**（`pylibs/` 是 Windows x64 + CPython 3.12 的二进制：PyMuPDF 1.26.7、RapidOCR 1.4.4 / onnxruntime、opencv、numpy、Pillow；中文绘制用 Windows 自带微软雅黑/黑体字体）
- **DeepSeek Harness Desktop 0.4.0-rc.1**（`package.json` 的 `engines.dsh: ^0.4.0-rc.1`）
- DSH 自带的 Python 运行时（默认 `~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe`）。若不在该路径，在插件行的 `config` 里加 `pythonPath`，或设环境变量 `DSH_PYTHON`
- 当前默认模型支持读图（「整图翻译」会发图片给模型）；段落/行翻译用文本模型

## 从插件市场安装

插件市场索引（Git 源）：`https://raw.githubusercontent.com/yanshunteng-commits/dsh-plugin-pdf-translate/main/market/index.json`

在 DSH **插件 → 发现 → 添加索引源** 填上面的地址 → 搜「PDF 点选翻译」→ 安装。市场安装由 pnpm 把固定提交的仓库内容装进 profile 的 `node_modules`，不依赖本地目录，也不受盘符变化影响。

## 安装（本地目录 / zip，给收到插件的人）

1. 解压整个文件夹到任意位置，例如 `D:\dsh-pdf-translate`（不要只拷 js；`pylibs/` 约 322 MB 要一起）
2. 打开 DSH → **Plugins** → **Add plugin** → 选择这个文件夹（等价于 `plugin_manager install_bundle` 指向该目录）
3. 确认「PDF 点选翻译」已启用（enabled），刷新页面 / 重开会话
4. 任意会话：输入框下方（空白新会话在 New Session 行右侧）出现 **「PDF 点选翻译」** 按钮

## 用法

1. 点按钮 → 拖入/选择 PDF（第一次解析 16 页约 3 秒）
2. 默认进入「PDF 对照」：左右并排显示同一页的**原版页面（左）**与**译文版页面（右）**；右页按原段落位置用中文替换英文（未译完显示「翻译中…」），两页同屏滚动、同步缩放；本页会自动预翻译（工具条 `预翻译 x/y`，可取消），也可点「重译本页」忽略缓存重译；同时本页内嵌图片会自动 OCR 并翻译文字行，工具条显示「图片 x/y」进度
3. 点击左右页面上的段落可选中，底部出现「原文 / 中文译文」详情条，可「复制译文」「重译」「润色」；「文本对照」页签提供逐段左右对照文本，「原版页面」页签保留图片 OCR 行级翻译与导出中文图
4. 原版页面图片详情里「导出中文图 PNG」→ 输出到 `~/.dsh/pdf-translate/exports\<论文名>\<图号>_zh.png`；可先逐行改译文
5. 右上「术语表」：每行 `英文=中文`；「显示碎片」可看被隐藏的公式碎片/页眉
6. 快捷键：↑↓ 切段，←→ 翻页，Esc 关闭；PDF 对照默认按面板宽度自适应铺满左右两栏，可点工具条 `+` / `−` 按 25% 步进缩放（50%–400%），点击百分比恢复 100%；放大后可在对照区域横向滚动

## 对照布局

- 顶部页签「PDF 对照 / 文本对照 / 原版页面」：
  - **PDF 对照（默认）**：左右两列各显示一张同页页面图——左列是原版 PDF 页面，右列是译文版页面：保留原页面的版面与图片，用中文译文按原段落 bbox 覆盖替换英文，图片内 OCR 文字行也按原行位置覆盖显示中文；字号自动适配，窄屏上下排列；100% 缩放自动适应面板宽度铺满两栏，可放大到 400%；点击段落可选中并在底部详情条重译/润色/复制，点击图片进入原版页面做整图/行级翻译与导出。
  - **文本对照**：逐段两列文本（左原文、右译文），适合长文连续阅读、复制译文。
  - **原版页面**：原 PDF 页面点击框选，图片 OCR 行级翻译和导出中文图 PNG。

## UI 与译文排版优化

- **界面**：顶部 PDF 徽标与分段页签、统一圆角按钮与悬停反馈、页面卡片阴影与「原文 / 译文」页码标签、加载中骨架屏、底部详情条、细滚动条；面板最大宽度提升到 2100px、高度 1040px。
- **译文排版**：按中文字符实际宽度逐字模拟换行，自动选择能放进原段落区域的最大字号（7–22px），标题/小标题自动加粗；将译文中的单换行合并为自然换行（保留段落空行），窄栏关键词列表不再挤成小字；译文覆盖块略微外扩以完整遮住原文字形，并采样原页面块周围背景色让覆盖块融入页面（白底/彩色底皆可）。
- **加载状态**：未译完的段落用流动骨架屏覆盖原英文，译完后自动替换为中文。

## 图片翻译

- 自动预翻译 / 「翻译本页」/「重译本页」时，会同时对当前页所有内嵌图片做本地 RapidOCR，并对识别出的文字行逐行翻译；译好的中文按原行位置覆盖显示在右侧译文版页面的图片上（背景色同样采样自原图），工具条显示「图片 x/y」进度。
- 点击右页图片可进入「原版页面」查看整图/行级译文、逐行修改并导出中文图 PNG；行译文与正文共用缓存，导出时不再重复调用模型。
- 图片详情里的「整图翻译」仍走视觉模型，适合需要整图语义重排的场景。

## 翻译质量与选项

- 段落草稿默认使用 `high` 推理等级（比 `max` 更快且质量接近）；图片文字行默认 `low`；「润色」跟随当前默认模型选择的推理等级（例如 `max`）。段落翻译会附带同一篇论文前后各两段（可跨页）作为上下文；长段落分块翻译时会带上已译前文保持衔接。
- 自动清理 PDF 抽取产生的软连字符（如 `ca­ pacity` → `capacity`）与断行；新上传的 PDF 在解析时即清理。
- 段落详情新增「润色」按钮：对照英文原文对已有译文做二次润色，修正生硬直译、语序和术语不统一；润色结果会写回缓存。
- 可在 profile 的 `cordis.patch.yml` 中为 `pdf-translate` 行覆盖推理等级，例如：

  ```yaml
  - id: pdf-translate
    name: dsh-plugin-pdf-translate
    config:
      reasoningEffort: high        # auto（跟随默认模型）| off | low | high | max；草稿/润色通用
      lineReasoningEffort: low     # 图片文字行可用等级；默认 low
  ```

- 升级到本版本后，旧版提示词产生的译文缓存不再命中（缓存键包含提示词版本），打开页面会自动按新策略重译。

## 翻译速度优化

- 正文段落与图片文字行翻译并发从 2 提升到 4；图片 OCR 在正文翻译的同时并行进行（OCR 逐张执行，避免多进程占满内存）。
- 草稿推理等级默认从 `max` 调整为 `high`（可在 config 中设回 `max`）；需要最高质量时可在段落详情点「润色」。
- 段落、图片文字行和整图译文统一缓存；已翻译过的页面再次打开直接命中缓存。

## 数据与隐私

- PDF 与解析结果留在本机 `~/.dsh/pdf-translate/docs`；译文缓存 `~/.dsh/pdf-translate/cache/text-cache.json`
- **段落文字和图片会发送给当前配置的模型 provider 做翻译**
- 导出图片在 `~/.dsh/pdf-translate/exports\` 下（需要时可改用插件 config 的 `exportsDir`）
- 不修改原 PDF；不导出整页中文 PDF

## 已知限制

- 密集小字地图（如论文 Fig.2 的四个地图面板）OCR 会错字/重叠，导出效果一般；白底图表效果好。导出前可改每行译文，但不能拖行框
- 行级 = OCR 行；表格/公式会被切成多个小块
- 非 Windows / 非 0.4.0-rc.1 / 其他 Python 版本需要重装 `pylibs` 并改字体路径
- 体积约 323 MB（主要是 pylibs）

## 许可

本插件代码以 **AGPL-3.0-or-later** 许可发布，全文见 [LICENSE](LICENSE)，与 `package.json` 的 `license` 字段一致。Copyright (C) 2026 yanshunteng-commits。

随附的第三方 Python 包许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)：PyMuPDF 为 AGPL-3.0，RapidOCR 为 Apache-2.0，onnxruntime 为 MIT，opencv 为 Apache-2.0，Pillow 为 HPND，numpy 为 BSD-3-Clause 等。分发本插件（含 `pylibs/`）时请保留 LICENSE 与 THIRD_PARTY_NOTICES.md，并遵守各包许可。

## 参与与反馈

- 问题反馈与功能建议：[GitHub Issues](https://github.com/yanshunteng-commits/dsh-plugin-pdf-translate/issues)（模板会提示附上 DSH 版本、插件版本与复现步骤）
- 参与开发：见 [CONTRIBUTING.md](CONTRIBUTING.md)
- 安全问题：见 [SECURITY.md](SECURITY.md)，请勿在公开 Issue 中披露可利用的漏洞细节
- 版本变更：见 [CHANGELOG.md](CHANGELOG.md)

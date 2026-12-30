# Third-party notices — `dsh-plugin-pdf-translate`

本插件在 `pylibs/` 中随附以下 Python 包（Windows x64 / CPython 3.12 构建）。
分发本插件时请保留本文件，并遵守各包许可；标注为 AGPL 的包对分发有源码提供义务。

| Package | Version | License | Upstream |
|---|---:|---|---|
| PyMuPDF (`pymupdf`) | 1.26.7 | **AGPL-3.0** (Artifex) | https://github.com/pymupdf/PyMuPDF |
| rapidocr-onnxruntime | 1.4.4 | Apache-2.0 | https://github.com/RapidAI/RapidOCR |
| onnxruntime | 1.32.0 | MIT | https://github.com/microsoft/onnxruntime |
| opencv-python | 5.1.0.95 | Apache-2.0 | https://github.com/opencv/opencv-python |
| numpy | 2.5.5 | BSD-3-Clause | https://numpy.org |
| Pillow | 13.0.0 | MIT-CMU (HPND) | https://python-pillow.org |
| Shapely | 2.2.0 | BSD-3-Clause | https://github.com/shapely/shapely |
| PyYAML | 6.0.5 | MIT | https://pyyaml.org |
| pyclipper | 1.4.0 | MIT | https://github.com/gregorias/pyclipper |
| protobuf | 7.37.1 | BSD-3-Clause | https://github.com/protocolbuffers/protobuf |
| flatbuffers | 26.12.11 | Apache-2.0 | https://github.com/google/flatbuffers |
| packaging | 26.4 | Apache-2.0 / BSD-2-Clause | https://github.com/pypa/packaging |
| tqdm | 4.70.2 | MPL-2.0 AND MIT | https://github.com/tqdm/tqdm |
| colorama | 0.4.6 | BSD-3-Clause | https://github.com/tartley/colorama |
| six | 1.17.0 | MIT | https://github.com/benjaminp/six |

说明：
- 各包的许可全文与元数据可在 `pylibs/<pkg>-<ver>.dist-info/`（METADATA / LICENSE）或上表 upstream 找到。
- **PyMuPDF 是 AGPL-3.0**：若你把本插件（含 `pylibs/`）分发给别人，请同时提供 PyMuPDF 的源码获取方式并保留其许可声明；若需要宽松许可的分发，建议把 `scripts/extract.py` 里的 PDF 解析换成 pypdfium2（BSD/Apache）或 pypdf，并移除 `pylibs/pymupdf*`。
- 中文绘制使用系统字体（Windows `C:\Windows\Fonts\msyh.ttc` 等），不随包分发字体文件。
- 插件自身代码以 AGPL-3.0-or-later 许可发布，全文见仓库根目录 `LICENSE`。

# -*- coding: utf-8 -*-
"""OCR one image with RapidOCR and print JSON to stdout.

Usage: python ocr.py <image_path>

Output: {"lines": [{"id": "l1", "text": "...", "bbox": [x0,y0,x1,y1], "score": 0.99}, ...]}

Vertical (rotated 90 degrees) labels are re-OCRed on a clockwise-rotated copy
of the image and mapped back, because RapidOCR reads rotated text poorly.
"""
import json
import sys


def _to_lines(result):
    out = []
    if not result:
        return out
    for item in result:
        try:
            box, text, score = item[0], item[1], item[2]
        except Exception:
            continue
        text = (text or "").strip()
        if not text:
            continue
        xs = [float(p[0]) for p in box]
        ys = [float(p[1]) for p in box]
        out.append({
            "text": text,
            "bbox": [round(min(xs), 1), round(min(ys), 1), round(max(xs), 1), round(max(ys), 1)],
            "score": round(float(score), 3),
        })
    return out


def _iou(a, b):
    x0 = max(a[0], b[0]); y0 = max(a[1], b[1]); x1 = min(a[2], b[2]); y1 = min(a[3], b[3])
    if x1 <= x0 or y1 <= y0:
        return 0.0
    inter = (x1 - x0) * (y1 - y0)
    area = lambda r: max(0.0, r[2] - r[0]) * max(0.0, r[3] - r[1])
    union = area(a) + area(b) - inter
    return inter / union if union > 0 else 0.0


def _is_vertical(bbox):
    return (bbox[3] - bbox[1]) > 1.5 * max(1.0, bbox[2] - bbox[0])


def _contained(a, b):
    """True when bbox a is mostly inside bbox b."""
    x0 = max(a[0], b[0]); y0 = max(a[1], b[1]); x1 = min(a[2], b[2]); y1 = min(a[3], b[3])
    if x1 <= x0 or y1 <= y0:
        return False
    inter = (x1 - x0) * (y1 - y0)
    area_a = max(0.0, a[2] - a[0]) * max(0.0, a[3] - a[1])
    return area_a > 0 and inter / area_a >= 0.6


def main() -> int:
    if len(sys.argv) < 2:
        print(json.dumps({"error": "usage: ocr.py <image_path>"}))
        return 2
    img_path = sys.argv[1]
    try:
        import numpy as np
        from PIL import Image
        from rapidocr_onnxruntime import RapidOCR
    except Exception as exc:  # pragma: no cover
        print(json.dumps({"error": "ocr deps unavailable: %s" % exc}))
        return 3

    engine = RapidOCR()
    im = Image.open(img_path).convert("RGB")
    lines = _to_lines(engine(np.array(im))[0])

    if any(_is_vertical(l["bbox"]) for l in lines):
        w_img, h_img = im.size
        try:
            rot = im.rotate(-90, expand=True)  # clockwise 90
            rlines = _to_lines(engine(np.array(rot))[0])
            mapped = []
            for l in rlines:
                rx0, ry0, rx1, ry1 = l["bbox"]
                ob = [ry0, h_img - 1 - rx1, ry1, h_img - 1 - rx0]
                if _is_vertical(ob):
                    mapped.append({"text": l["text"], "bbox": [round(v, 1) for v in ob], "score": l["score"]})
            if mapped:
                lines = [l for l in lines if not any(_iou(l["bbox"], m["bbox"]) > 0.15 or _contained(l["bbox"], m["bbox"]) for m in mapped)] + mapped
        except Exception:
            pass

    lines.sort(key=lambda r: (round((r["bbox"][1] + r["bbox"][3]) / 2.0 / 12.0), r["bbox"][0]))
    for i, r in enumerate(lines):
        r["id"] = "l%d" % (i + 1)
    print(json.dumps({"lines": lines}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

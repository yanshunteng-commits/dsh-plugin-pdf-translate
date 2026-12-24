# -*- coding: utf-8 -*-
"""Paint Chinese translations back onto an image, in place.

Usage: python localize.py <src_image> <out_png> <lines_json>

lines_json: [{"bbox": [x0,y0,x1,y1], "zh": "中文译文"}, ...]

Strategy per line:
  1. sample a ring around the bbox for the local background colour (median);
  2. erase only pixels that differ from that background (text strokes), so
     non-text graphics / coloured areas survive;
  3. estimate the original text colour from the erased pixels;
  4. draw the Chinese text centred in the bbox, shrinking the font until it fits.
"""
import json
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONT_REGULAR = [
    r"C:\Windows\Fonts\msyh.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
    r"C:\Windows\Fonts\simsun.ttc",
    r"C:\Windows\Fonts\Deng.ttf",
]
FONT_BOLD = [
    r"C:\Windows\Fonts\msyhbd.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
    r"C:\Windows\Fonts\msyh.ttc",
]


def load_font(size, bold=False):
    for path in (FONT_BOLD if bold else FONT_REGULAR):
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            continue
    try:
        return ImageFont.load_default()
    except Exception:
        return None


def main() -> int:
    if len(sys.argv) < 4:
        print(json.dumps({"error": "usage: localize.py <src> <out.png> <lines.json>"}))
        return 2
    src, out_path, lines_path = sys.argv[1], sys.argv[2], sys.argv[3]
    with open(lines_path, encoding="utf-8") as f:
        lines = json.load(f)

    im = Image.open(src).convert("RGB")
    arr = np.array(im).astype(np.int16)
    h_img, w_img = arr.shape[:2]

    colors = []
    for ln in lines:
        zh = (ln.get("zh") or "").strip()
        bbox = ln.get("bbox") or [0, 0, 0, 0]
        x0 = max(0, int(bbox[0]) - 1)
        y0 = max(0, int(bbox[1]) - 1)
        x1 = min(w_img, int(bbox[2]) + 1)
        y1 = min(h_img, int(bbox[3]) + 1)
        if not zh or x1 <= x0 or y1 <= y0:
            colors.append((40, 40, 40))
            continue

        # ring around the bbox -> background colour
        pad = 5
        rx0, ry0 = max(0, x0 - pad), max(0, y0 - pad)
        rx1, ry1 = min(w_img, x1 + pad), min(h_img, y1 + pad)
        patch = arr[ry0:ry1, rx0:rx1]
        hh, ww = patch.shape[:2]
        ring = np.ones((hh, ww), dtype=bool)
        ring[(y0 - ry0):(y1 - ry0), (x0 - rx0):(x1 - rx0)] = False
        if int(ring.sum()) >= 12:
            bg = np.median(patch[ring], axis=0)
        else:
            bg = np.median(patch.reshape(-1, 3), axis=0)

        crop = arr[y0:y1, x0:x1].copy()
        diff = np.abs(crop - bg).sum(axis=2)
        mask = diff > 45

        if int(mask.sum()) > 10:
            tc = np.median(crop[mask], axis=0)
            if float(tc.mean()) > 170:  # too light for text -> use dark ink
                tc = np.array([40.0, 40.0, 40.0])
        else:
            tc = np.array([40.0, 40.0, 40.0])
        colors.append(tuple(int(v) for v in tc))

        crop[mask] = bg.astype(np.int16)
        arr[y0:y1, x0:x1] = crop

    im = Image.fromarray(arr.astype(np.uint8))
    draw = ImageDraw.Draw(im)

    for ln, color in zip(lines, colors):
        zh = (ln.get("zh") or "").strip()
        bbox = ln.get("bbox") or [0, 0, 0, 0]
        if not zh:
            continue
        x0 = max(0, int(bbox[0]) - 1)
        y0 = max(0, int(bbox[1]) - 1)
        x1 = min(w_img, int(bbox[2]) + 1)
        y1 = min(h_img, int(bbox[3]) + 1)
        if x1 <= x0 or y1 <= y0:
            continue
        bw, bh = x1 - x0, y1 - y0
        cx = (x0 + x1) / 2.0
        cy = (y0 + y1) / 2.0

        if bh > bw * 1.5:
            # Rotated (vertical) label: render the Chinese text on a transparent
            # strip and rotate it 90 degrees CCW so it reads bottom-to-top like
            # the original y-axis title.
            size = max(8, int(bw * 0.92))
            font = load_font(size)
            while font is not None and size > 6:
                try:
                    tb = draw.textbbox((0, 0), zh, font=font)
                    tw, th = tb[2] - tb[0], tb[3] - tb[1]
                except Exception:
                    tw, th = bh + 1, bw + 1
                if tw <= bh + 2 and th <= bw + 4:
                    break
                size -= 1
                font = load_font(size)
            if font is None:
                continue
            try:
                pad = 2
                tmp = Image.new("RGBA", (tw + pad * 2, th + pad * 2), (0, 0, 0, 0))
                td = ImageDraw.Draw(tmp)
                td.text((pad - tb[0], pad - tb[1]), zh, font=font, fill=tuple(color) + (255,))
                rot = tmp.rotate(90, expand=True)
                px = int(round(cx - rot.width / 2.0))
                py = int(round(cy - rot.height / 2.0))
                im.paste(rot, (px, py), rot)
            except Exception:
                pass
            continue

        size = max(8, int(bh * 0.92))
        font = load_font(size)
        while font is not None and size > 6:
            try:
                tb = draw.textbbox((0, 0), zh, font=font)
                tw, th = tb[2] - tb[0], tb[3] - tb[1]
            except Exception:
                tw, th = bw + 1, bh + 1
            if tw <= bw + 2 and th <= bh + 4:
                break
            size -= 1
            font = load_font(size)
        if font is None:
            continue

        try:
            draw.text((cx, cy), zh, font=font, fill=color, anchor="mm")
        except Exception:
            try:
                draw.text((x0, y0), zh, font=font, fill=color)
            except Exception:
                pass

    im.save(out_path, "PNG")
    print(json.dumps({"ok": True, "out": out_path, "size": [w_img, h_img], "lines": len(lines)}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

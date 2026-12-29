# -*- coding: utf-8 -*-
"""Extract a PDF into per-page PNG renders, text blocks (with bboxes) and embedded images.

Usage: python extract.py <pdf_path> <out_dir> [dpi]

Writes <out_dir>/manifest.json plus page-*.png and img-*.png.

Besides the raw extraction this:
  * lightly merges continuation blocks (same column, tiny gap, lowercase start);
  * classifies each block as "text", "fragment" (tiny) or "furniture"
    (running header/footer repeated across pages);
  * maps bboxes into the rendered (rotated) page frame;
  * re-encodes every embedded image to PNG via a Pixmap.
"""
import json
import os
import re
import sys

try:
    import pymupdf as fitz
except Exception:  # older PyMuPDF
    import fitz  # type: ignore


def norm(t):
    return " ".join((t or "").split())


def clean_text(t):
    """Remove soft-hyphen line-break artifacts and collapse line wraps."""
    t = re.sub(r"\u00ad\s*", "", t or "")
    t = re.sub(r"([A-Za-z])-\s*\n\s*([a-z])", r"\1-\2", t)
    t = re.sub(r"[ \t]*\n[ \t]*", " ", t)
    t = re.sub(r"[ \t]{2,}", " ", t)
    return t.strip()


def main() -> int:
    if len(sys.argv) < 3:
        print("usage: extract.py <pdf> <out_dir> [dpi]", file=sys.stderr)
        return 2
    pdf_path = sys.argv[1]
    out_dir = sys.argv[2]
    dpi = int(sys.argv[3]) if len(sys.argv) > 3 else 110

    os.makedirs(out_dir, exist_ok=True)
    doc = fitz.open(pdf_path)
    manifest = {"pageCount": doc.page_count, "pages": []}
    img_idx = 0

    for pno in range(doc.page_count):
        page = doc[pno]
        pr = page.rect
        # Text/image bboxes are reported in the unrotated page frame; the page
        # render follows page.rect (rotated). Map bboxes into the rendered frame.
        rmat = page.rotation_matrix if page.rotation else None
        page_file = "page-%d.png" % (pno + 1)
        pix = page.get_pixmap(dpi=dpi, alpha=False)
        pix.save(os.path.join(out_dir, page_file))

        blocks = []
        try:
            raw_blocks = page.get_text("blocks", sort=True)
        except Exception:
            raw_blocks = []
        for b in raw_blocks:
            try:
                x0, y0, x1, y1, text, _bno, btype = b[0], b[1], b[2], b[3], b[4], b[5], b[6]
            except Exception:
                continue
            if btype != 0:
                continue
            text = clean_text(text or "")
            if not text:
                continue
            rect = fitz.Rect(x0, y0, x1, y1)
            if rmat is not None:
                rect = rect * rmat
            blocks.append({
                "text": text,
                "bbox": [round(float(rect.x0), 1), round(float(rect.y0), 1), round(float(rect.x1), 1), round(float(rect.y1), 1)],
            })

        images = []
        try:
            infos = page.get_image_info(xrefs=True)
        except Exception:
            infos = []
        seen = set()
        for info in infos:
            xref = info.get("xref") or 0
            bbox = info.get("bbox")
            if not bbox or xref <= 0:
                continue
            try:
                w = float(bbox[2]) - float(bbox[0])
                h = float(bbox[3]) - float(bbox[1])
            except Exception:
                continue
            # skip tiny logos / icons
            if w < 60 or h < 60:
                continue
            key = (int(xref), round(float(bbox[0])), round(float(bbox[1])), round(float(bbox[2])), round(float(bbox[3])))
            if key in seen:
                continue
            seen.add(key)
            # Re-encode through a Pixmap so JPX/JBIG2/CCITT and CMYK images all
            # become ordinary PNG bytes the browser and vision model can read.
            try:
                pm = fitz.Pixmap(doc, xref)
                if pm.n - pm.alpha >= 4:
                    pm = fitz.Pixmap(fitz.csRGB, pm)
                png_bytes = pm.tobytes("png")
                iw, ih = int(pm.width), int(pm.height)
                pm = None
            except Exception:
                continue
            img_idx += 1
            fname = "img-%d.png" % img_idx
            with open(os.path.join(out_dir, fname), "wb") as f:
                f.write(png_bytes)
            rect = fitz.Rect(bbox)
            if rmat is not None:
                rect = rect * rmat
            images.append({
                "id": "p%di%d" % (pno + 1, len(images) + 1),
                "file": fname,
                "bbox": [round(float(rect.x0), 1), round(float(rect.y0), 1), round(float(rect.x1), 1), round(float(rect.y1), 1)],
                "width": iw,
                "height": ih,
            })

        manifest["pages"].append({
            "index": pno + 1,
            "width": round(float(pr.width), 1),
            "height": round(float(pr.height), 1),
            "file": page_file,
            "blocks": blocks,
            "images": images,
        })

    # ---- light merge: same column, tiny vertical gap, continuation text ----
    for p in manifest["pages"]:
        blocks = p["blocks"]
        merged = []
        i = 0
        while i < len(blocks):
            a = blocks[i]
            j = i + 1
            while j < len(blocks):
                b = blocks[j]
                wa = a["bbox"][2] - a["bbox"][0]
                ox = min(a["bbox"][2], b["bbox"][2]) - max(a["bbox"][0], b["bbox"][0])
                gap = b["bbox"][1] - a["bbox"][3]
                nt = norm(b["text"])
                cont = bool(nt) and (nt[:1].islower() or nt[:1] in ",;:.)")
                if wa > 0 and ox / wa >= 0.6 and 0 <= gap <= 3 and cont and len(nt) >= 20:
                    a = {
                        "text": a["text"].rstrip() + " " + b["text"].lstrip(),
                        "bbox": [
                            min(a["bbox"][0], b["bbox"][0]),
                            min(a["bbox"][1], b["bbox"][1]),
                            max(a["bbox"][2], b["bbox"][2]),
                            max(a["bbox"][3], b["bbox"][3]),
                        ],
                    }
                    j += 1
                else:
                    break
            merged.append(a)
            i = j
        p["blocks"] = merged

    # ---- classify furniture (running header/footer) and tiny fragments ----
    pages_by_text = {}
    for p in manifest["pages"]:
        for b in p["blocks"]:
            t = norm(b["text"])
            if len(t) >= 20:
                pages_by_text.setdefault(t, set()).add(p["index"])
    repeated = {t for t, s in pages_by_text.items() if len(s) >= 3}

    for p in manifest["pages"]:
        for k, b in enumerate(p["blocks"]):
            t = norm(b["text"])
            in_margin = b["bbox"][1] < 50 or b["bbox"][3] > p["height"] - 50
            if t in repeated or (in_margin and len(t) < 100):
                b["kind"] = "furniture"
            elif len(t) < 8 or (b["bbox"][3] - b["bbox"][1]) < 8:
                b["kind"] = "fragment"
            else:
                b["kind"] = "text"
            b["id"] = "p%db%d" % (p["index"], k + 1)

    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False)

    all_blocks = [b for p in manifest["pages"] for b in p["blocks"]]
    print("ok pages=%d images=%d blocks=%d text=%d fragment=%d furniture=%d" % (
        doc.page_count, img_idx, len(all_blocks),
        sum(1 for b in all_blocks if b["kind"] == "text"),
        sum(1 for b in all_blocks if b["kind"] == "fragment"),
        sum(1 for b in all_blocks if b["kind"] == "furniture"),
    ))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

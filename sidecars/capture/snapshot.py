"""In-memory, one-file application snapshots. stdin and stdout are private pipes."""
import base64
from functools import lru_cache
from itertools import groupby
import io
import json
import os
import re
import struct
import sys
import zlib

from PIL import Image
from reportlab.pdfbase import pdfdoc, pdfmetrics, ttfonts
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

LIMIT = 10 * 1024 * 1024
FONT = "WindowText"
PAGE = (612, 792)
PNG = b"\x89PNG\r\n\x1a\n"
CLEAN = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]")
FONTS = os.path.join(os.environ["WINDIR"], "Fonts")
FALLBACKS = (("WindowEmoji", "seguiemj.ttf"), ("WindowSymbols", "seguisym.ttf"),
             ("WindowExtB", "simsunb.ttf"))


def prepare():
    # ReportLab 4.4 formats CMap destinations as raw hex. Supplementary
    # characters need a UTF-16 surrogate pair for copy, search and extraction.
    cmap = ttfonts.makeToUnicodeCMap
    if "<D83DDE00>" not in cmap("Test", [0x1f600]).upper():
        def unicode_cmap(fontname, subset):
            return cmap(fontname, [int.from_bytes(chr(v).encode("utf-16-be"), "big")
                                   if v > 0xffff else v for v in subset])
        ttfonts.makeToUnicodeCMap = unicode_cmap
    for file in ("msyh.ttc", "msyh.ttf", "simsun.ttc"):
        path = os.path.join(FONTS, file)
        if os.path.exists(path):
            pdfmetrics.registerFont(TTFont(FONT, path, subfontIndex=0))
            return
    raise RuntimeError("Chinese system font unavailable")


def encoded(data):
    return base64.b64encode(data).decode("ascii")


def pixels(raw, w, h, quality=None):
    # The helper captures 24-bit unfiltered RGB surfaces. PDF's PNG predictor
    # accepts their IDAT bytes directly, without another RGB buffer or codec.
    if raw[:8] != PNG or struct.unpack_from(">II", raw, 16) != (w, h):
        raise ValueError("image dimensions")
    if quality is not None:
        with Image.open(io.BytesIO(raw)) as im:
            out = io.BytesIO()
            im.convert("RGB").save(out, "JPEG", quality=quality, subsampling=0)
            return out.getvalue(), b"", b""
    if raw[24:29] != b"\x08\x02\x00\x00\x00":
        with Image.open(io.BytesIO(raw)) as im:
            out = io.BytesIO()
            im.convert("RGB").save(out, "PNG", compress_level=2)
            raw = out.getvalue()
    chunks = []
    pos = 33
    while pos + 12 <= len(raw):
        size, name = struct.unpack_from(">I4s", raw, pos)
        if pos + 12 + size > len(raw):
            raise ValueError("short PNG")
        if name == b"IDAT":
            chunks.append(raw[pos + 8:pos + 8 + size])
        if name == b"IEND":
            break
        pos += size + 12
    data = b"".join(chunks)
    if not data:
        raise ValueError("empty image")
    # Tiny PNG wrapper for the draft preview. The actual pixels occur once.
    before = raw[:33] + struct.pack(">I4s", len(data), b"IDAT")
    after = struct.pack(">I", zlib.crc32(data, zlib.crc32(b"IDAT"))) + b"\0\0\0\0IEND\xaeB\x60\x82"
    return data, before, after


def screenshot(c, info, image):
    data, head, tail = image
    w, h = info["width"], info["height"]
    # Not an embedded file. A private image property lets the local card recover
    # its original text and PNG after reloading a draft. No filesystem cache.
    meta = dict(info, head=encoded(head), tail=encoded(tail))
    descriptor = json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    prop = pdfdoc.PDFStream(pdfdoc.PDFDictionary({"Type": "/AGShotPreview"}), descriptor)
    props = dict(Type="/XObject", Subtype="/Image", ColorSpace="/DeviceRGB",
                 Width=w, Height=h, BitsPerComponent=8, AGShot=c._doc.Reference(prop))
    if head:
        props.update(Filter="/FlateDecode", DecodeParms=pdfdoc.PDFDictionary(
            dict(Predictor=15, Columns=w, Colors=3, BitsPerComponent=8)))
    else:
        props.update(Filter="/DCTDecode")
    stream = pdfdoc.PDFStream(pdfdoc.PDFDictionary(props), data, filters=[])
    c._doc.addForm("Window", stream)
    c._currentPageHasImages = 1
    c.scale(*c._pagesize)
    c.doForm("Window")
    c.showPage()


@lru_cache(maxsize=4)
def fallback(name, file):
    path = os.path.join(FONTS, file)
    if os.path.isfile(path):
        font = TTFont(name, path)
        pdfmetrics.registerFont(font)
        return font.face


@lru_cache(maxsize=4096)
def glyph(ch):
    code = ord(ch)
    face = pdfmetrics.getFont(FONT).face
    if code in face.charToGlyph:
        return FONT, ch, face.charWidths.get(code, 1000)
    for name, file in FALLBACKS:
        alt = fallback(name, file)
        if alt and code in alt.charToGlyph:
            return name, ch, alt.charWidths.get(code, 1000)
    # Unsupported characters remain exact in the card's original text.
    token = "[U+%04X]" % code
    return FONT, token, pdfmetrics.stringWidth(token, FONT, 1000)


def wrap(value, budget):
    for line in value.replace("\r\n", "\n").replace("\r", "\n").expandtabs(4).split("\n"):
        start = used = 0
        for i, ch in enumerate(line):
            width = glyph(ch)[2]
            if used + width > budget:
                yield line[start:i]
                start, used = i, 0
            used += width
        yield line[start:]


def draw_line(c, y, size, line):
    if not line:
        return
    t = c.beginText(44, y)
    for font, run in groupby(map(glyph, line), key=lambda item: item[0]):
        t.setFont(font, size)
        t.textOut("".join(item[1] for item in run))
    c.drawText(t)


def text_pages(c, info):
    c.setPageSize(PAGE)
    body = info["text"].replace("\r\n", "\n").replace("\r", "\n")
    body = re.sub(r"\n(?:[ \t]*\n){2,}", "\n\n", body.strip("\n"))
    heading = info["title"] or info["app"] or "应用快照"
    y = 0
    for line in wrap(body, 52000):
        if y < 62:
            if y:
                c.showPage()
            c.setFillColorRGB(.09, .16, .22)
            brief = next(wrap(heading, 35300))
            draw_line(c, 740, 14, brief + ("…" if len(brief) < len(heading) else ""))
            c.setFont(FONT, 9)
            c.setFillColorRGB(.28, .37, .42)
            note = "窗口文字   /   仅供引用" + ("   /   部分内容" if info["partial"] else "")
            c.drawString(44, 719, note)
            c.drawRightString(568, 719, "%d" % c.getPageNumber())
            c.setStrokeColorRGB(.81, .86, .88)
            c.line(44, 704, 568, 704)
            c.setFillColorRGB(.1, .14, .18)
            y = 680
        draw_line(c, y, 10, line)
        y -= 15
    c.showPage()


def convert(job):
    w, h = int(job["width"]), int(job["height"])
    if not (8 <= w <= 40000 and 8 <= h <= 40000 and w*h <= 50_000_000):
        raise ValueError("size")
    raw = base64.b64decode(job["png"], validate=True)
    info = {key: CLEAN.sub("", job.get(key) or "") for key in ("app", "title", "text", "icon")}
    info.update(width=w, height=h, partial=bool(job.get("partial")))
    image_only = not info["text"].strip()
    scale = min(.75, 12000 / max(w, h))
    for quality in (None, 94, 85, 72, 55):
        if quality is None and (image_only or len(raw) > LIMIT + 65536):
            continue
        image = pixels(raw, w, h, quality)
        if len(image[0]) > LIMIT:
            continue
        if image_only:
            return image[0]
        c = Canvas(None, pagesize=(w*scale, h*scale), pageCompression=1, invariant=1)
        c.setTitle(info["title"][:260] or info["app"])
        c.setAuthor("Antigravity Appshot")
        screenshot(c, info, image)
        text_pages(c, info)
        result = c.getpdfdata()
        if len(result) <= LIMIT:
            return result
    raise ValueError("oversize")


def main():
    prepare()
    if "--check" in sys.argv:
        buf = io.BytesIO()
        Image.new("RGB", (16, 16), "white").save(buf, "PNG")
        result = convert(dict(width=16, height=16, png=encoded(buf.getvalue()), text="窗口文字"))
        if not result.startswith(b"%PDF-") or b"/AGShotPreview" not in result:
            raise RuntimeError("PDF encoder")
        return
    for line in sys.stdin.buffer:
        try:
            result = encoded(convert(json.loads(line)))
        except Exception:
            result = "-"
        print(result, flush=True)
        del result, line


if __name__ == "__main__":
    main()

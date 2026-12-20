"""Offline regression checks. No user documents or live chats are accessed."""
import io
import json
from pathlib import Path
import random
import sys

from PIL import Image, ImageChops
from pypdf import PdfReader

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sidecars" / "capture"))
import snapshot

snapshot.prepare()
w, h = 560, 325
rng = random.Random(317)
im = Image.frombytes("RGB", (w, h), rng.randbytes(w*h*3))
raw = io.BytesIO()
im.save(raw, "PNG")
text = "窗口标题\n中文资料，截图测试 abc 123\n" + "\n"*60 + "OFFSCREEN-TEST"
job = dict(title="AG-CTRL-TEST", app="Fixture", text=text, width=w, height=h,
           png=snapshot.encoded(raw.getvalue()), partial=True)


def check(expected_pages, jpeg=False):
    data = snapshot.convert(job)
    assert len(data) <= snapshot.LIMIT
    doc = PdfReader(io.BytesIO(data))
    assert not doc.attachments and len(doc.pages) == expected_pages
    assert len(doc.pages[0].images) == 1
    image = doc.pages[0].images[0]
    assert image.image.size == im.size
    if not jpeg:
        assert not ImageChops.difference(image.image, im).getbbox()
    else:
        assert image.data.startswith(b"\xff\xd8")
    obj = next(iter(doc.pages[0]["/Resources"]["/XObject"].values())).get_object()
    preview = json.loads(obj["/AGShot"].get_data())
    assert preview["text"] == job["text"] and preview["partial"]
    assert bool(preview["head"]) != jpeg
    body = "\n".join(p.extract_text() for p in doc.pages[1:])
    assert "中文资料，截图测试 abc 123" in body and "OFFSCREEN-TEST" in body
    return body


check(2)
job["text"] += "\n" + "\n".join("line %03d" % n for n in range(100)) + "\nEND-TEST"
assert "END-TEST" in check(4)
# Use a lower test budget to exercise the real oversized-image path.
snapshot.LIMIT = 385 * 1024
check(4, jpeg=True)
data = snapshot.convert(dict(job, text=""))
assert len(data) <= snapshot.LIMIT and Image.open(io.BytesIO(data)).size == im.size
print("PASS one PDF, lossless image, Chinese, off-screen text, pagination, recovery and size fallback")

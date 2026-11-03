#!/usr/bin/env python3
"""
Generates /tmp/imgs.json — the base64 image fixtures the test suites upload.

full_check.sh and july12_tests.sh expect this file to exist. It used to be
created ad hoc in a dev session, which meant the suites silently broke on any
fresh machine or container reset. Run this once before the suites:

    python3 tests/make_fixtures.py

Dimensions match what the original fixtures used, so upload-validation tests
(which check aspect/size handling) behave the same way.
"""
import base64
import io
import json

from PIL import Image

SIZES = {
    "photo": (80, 60),
    "flyer": (100, 140),
    "banner": (240, 80),
    "avatar": (64, 64),
    "ad": (600, 600),        # ad zones validate exactly 600x600
}

# Island Sage palette, so a human eyeballing an uploaded fixture sees something sane.
COLORS = {
    "photo": (122, 139, 117),
    "flyer": (201, 107, 74),
    "banner": (167, 181, 162),
    "avatar": (46, 46, 46),
    "ad": (201, 107, 74),
}

# Smallest thing that is still a structurally valid PDF — used to prove that
# non-image uploads are rejected.
MINIMAL_PDF = (
    b"%PDF-1.4\n"
    b"1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"
    b"2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"
    b"3 0 obj<</Type/Page/MediaBox[0 0 99 99]/Parent 2 0 R>>endobj\n"
    b"trailer<</Root 1 0 R>>\n"
    b"%%EOF\n"
)


def png_data_url(size, color):
    img = Image.new("RGB", size, color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def main():
    out = {k: png_data_url(SIZES[k], COLORS[k]) for k in SIZES}
    out["pdf"] = "data:application/pdf;base64," + base64.b64encode(MINIMAL_PDF).decode()
    with open("/tmp/imgs.json", "w") as fh:
        json.dump(out, fh)
    print("wrote /tmp/imgs.json:", ", ".join(f"{k} {SIZES[k][0]}x{SIZES[k][1]}" for k in SIZES) + ", pdf")


if __name__ == "__main__":
    main()

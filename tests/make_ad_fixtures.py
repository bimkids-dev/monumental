#!/usr/bin/env python3
"""
Generates the standalone image files imgads_tests.sh reads from /tmp:
  /tmp/ad_ok.png     — valid 600x600 PNG (accepted)
  /tmp/ad_banner.png — 728x90 PNG, wrong dimensions (should be rejected)
  /tmp/fake.png       — not actually image bytes, .png extension only (should be rejected)
  /tmp/ad_ok2.jpg     — valid 600x600 JPEG (used both as a correctly-typed JPEG upload
                         and, mislabeled as image/png, to test type/byte mismatch rejection)

These are referenced by imgads_tests.sh but not produced by make_fixtures.py —
this fills that gap. Run before imgads_tests.sh (or before run_all.sh):

    python3 tests/make_ad_fixtures.py
"""
from PIL import Image

Image.new("RGB", (600, 600), (201, 107, 74)).save("/tmp/ad_ok.png", format="PNG")
Image.new("RGB", (728, 90), (167, 181, 162)).save("/tmp/ad_banner.png", format="PNG")
with open("/tmp/fake.png", "wb") as fh:
    fh.write(b"#!/bin/sh\necho not actually a png\n")
Image.new("RGB", (600, 600), (46, 46, 46)).save("/tmp/ad_ok2.jpg", format="JPEG")

print("wrote /tmp/ad_ok.png, /tmp/ad_banner.png, /tmp/fake.png, /tmp/ad_ok2.jpg")

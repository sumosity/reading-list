"""アプリのアイコンを描いて docs/icons/ に書き出す。"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "docs" / "icons"
S = 1024

img = Image.new("RGB", (S, S), "#1d4468")
d = ImageDraw.Draw(img)
# 開いた本。maskable で切り取られない中央80%に収める
d.polygon([(200, 330), (512, 390), (512, 760), (200, 700)], fill="#ffffff")
d.polygon([(824, 330), (512, 390), (512, 760), (824, 700)], fill="#dbe6ef")
for i in range(3):
    y = 440 + i * 75
    d.line([(255, y), (455, y + 38)], fill="#9db4c7", width=16)
# しおり
d.polygon([(630, 367), (720, 350), (720, 590), (675, 555), (630, 607)], fill="#e07a2c")

OUT.mkdir(parents=True, exist_ok=True)
for name, size in (("icon-192", 192), ("icon-512", 512), ("apple-touch-icon", 180)):
    img.resize((size, size), Image.LANCZOS).save(OUT / f"{name}.png", optimize=True)

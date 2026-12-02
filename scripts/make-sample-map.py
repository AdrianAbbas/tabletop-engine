"""Procedural sample battle map: a flagstone dungeon room (1920 x 1080).

Made from scratch by this script (no third-party art), so it can ship with the
app. Run via scripts/make-media.sh.
"""

import random
import sys

from PIL import Image, ImageDraw, ImageFilter

W, H = 1920, 1080
CELL = 96  # flagstone size in pixels
rng = random.Random(1234)

img = Image.new("RGB", (W, H), (40, 36, 32))
d = ImageDraw.Draw(img)

# Flagstones with slight colour variation and dark mortar.
for gy in range(0, H, CELL):
    for gx in range(0, W, CELL):
        base = rng.randint(95, 125)
        tint = (base + rng.randint(-6, 6), base - 4 + rng.randint(-6, 6), base - 12)
        inset = 3
        d.rectangle([gx + inset, gy + inset, gx + CELL - inset, gy + CELL - inset], fill=tint)
        for _ in range(6):  # cracks / speckles
            x = gx + rng.randint(8, CELL - 8)
            y = gy + rng.randint(8, CELL - 8)
            d.line([x, y, x + rng.randint(-14, 14), y + rng.randint(-14, 14)], fill=(70, 64, 58), width=2)

# Outer walls.
WALL = (58, 50, 44)
d.rectangle([0, 0, W, CELL], fill=WALL)
d.rectangle([0, H - CELL, W, H], fill=WALL)
d.rectangle([0, 0, CELL, H], fill=WALL)
d.rectangle([W - CELL, 0, W, H], fill=WALL)
# Doorway on the left wall and an inner wall with a gap.
d.rectangle([0, 4 * CELL, CELL, 6 * CELL], fill=(110, 100, 90))
d.rectangle([12 * CELL, CELL, 12 * CELL + CELL // 2, 5 * CELL], fill=WALL)
d.rectangle([12 * CELL, 7 * CELL, 12 * CELL + CELL // 2, H - CELL], fill=WALL)

# A pool of water and some crates.
d.ellipse([15 * CELL, 3 * CELL, 18 * CELL, 6 * CELL], fill=(30, 70, 110), outline=(20, 40, 60), width=8)
for cx, cy in [(3, 2), (4, 2), (3, 3), (9, 8), (16, 8)]:
    x, y = cx * CELL + 8, cy * CELL + 8
    d.rectangle([x, y, x + CELL - 16, y + CELL - 16], fill=(120, 84, 48), outline=(70, 46, 24), width=6)
    d.line([x, y, x + CELL - 16, y + CELL - 16], fill=(70, 46, 24), width=4)

# Soft vignette so the room reads well on a dim projector.
shade = Image.new("L", (W, H), 0)
sd = ImageDraw.Draw(shade)
sd.ellipse([-W * 0.2, -H * 0.3, W * 1.2, H * 1.3], fill=255)
shade = shade.filter(ImageFilter.GaussianBlur(120))
img = Image.composite(img, Image.new("RGB", (W, H), (10, 8, 6)), shade)

img.save(sys.argv[1], quality=88)

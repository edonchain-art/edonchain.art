"""Wide share pictures for X and other link previews: tools/undead-punks/share/<N>.png (1200 x 630).

The punk on the collection's blue, with its number on the left. Made from png/<N>.png. Run from the repo root:

    python -I .github/undead-punks/make_share.py [N ...]
"""
import os
import sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join("tools", "undead-punks")
FONTS = os.path.join("..", "x-posts", "graveyard-dogs-video", "fonts")
BLUE, WHITE = (0x63, 0x85, 0x96), (255, 255, 255)


def font(name, size, weight):
    f = ImageFont.truetype(os.path.join(FONTS, name), size)
    f.set_variation_by_axes([weight if a["name"] in (b"Weight", "Weight") else a["default"] for a in f.get_variation_axes()])
    return f


def make(pid, big, small):
    art = Image.open(os.path.join(ROOT, "png", f"{pid}.png")).convert("RGBA").resize((24, 24), Image.NEAREST)
    im = Image.new("RGB", (1200, 630), BLUE)
    im.paste(art.resize((576, 576), Image.NEAREST), (560, 54), art.resize((576, 576), Image.NEAREST))
    d = ImageDraw.Draw(im)
    d.text((70, 200), "Undead Punk", font=big, fill=WHITE)
    d.text((70, 286), f"#{pid}", font=big, fill=WHITE)
    d.text((74, 400), "The Undead Punks", font=small, fill=WHITE)
    d.text((74, 440), f"#{pid} of 1,666 on Base", font=small, fill=WHITE)
    im.quantize(colors=64, method=Image.Quantize.MEDIANCUT).save(os.path.join(ROOT, "share", f"{pid}.png"), optimize=True)


def main():
    os.makedirs(os.path.join(ROOT, "share"), exist_ok=True)
    big, small = font("Tektur.ttf", 76, 800), font("KodeMono.ttf", 28, 500)
    ids = [int(a) for a in sys.argv[1:]] or range(1, 1667)
    for pid in ids:
        make(pid, big, small)
    print(f"wrote {len(ids)} share pictures")


if __name__ == "__main__":
    main()

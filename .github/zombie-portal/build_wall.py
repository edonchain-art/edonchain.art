"""The Zombie Portal wall: every Zombies On Base number #1-#1131 in one picture, plus the search list.

  tools/zombie-portal/wall.png        40 tiles per row, 65 x 65 px each, first frame of each Zombie
  tools/zombie-portal/data/wall.json  [[id, kind, name, ["Type: Value", ...], hellId?], ...]   kind: 0 Zombie, 1 Zombie In Hell, 2 born onchain

#1-#1117: the original art in data/<id>.json (what the Zombie Portal stores onchain).
The 215 numbers burned to make the Artifacts, Heroes and Villains: their Zombie In Hell (hell-portal/data).
#1118-#1131: born onchain, read from Base. Run from the repo root:  python -I .github/zombie-portal/build_wall.py
"""
import base64, json, os, re, urllib.parse, urllib.request
from PIL import Image

ZP, HP = os.path.join("tools", "zombie-portal"), os.path.join("tools", "hell-portal")
NATIVE, ZOMBIES, RPC, LAST, COLS, T = "0x274ee9594512e64ba645b8f344b2d2b6e8fe140e", "0xa2d33352e3e2b4fe1b8af7387c375828197bcd9b", "https://mainnet.base.org", 1131, 40, 65


def hx(s):
    return bytes.fromhex(s[2:] if s.startswith("0x") else s)


def traits(b):
    o, out = 0, []
    while o < len(b):
        n = b[o]; out.append(b[o + 1:o + 1 + n].decode()); o += 1 + n
    return out[0], [f"{out[i]}: {out[i + 1]}" for i in range(2, len(out) - 1, 2)]


def zombie_px(b):  # glitch.js decodeArt + framePixels
    n, frames = b[1], b[2]; o = 3 + 2 * frames
    pc = (b[o] << 8) | b[o + 1]; o += 2
    pal = [tuple(b[o + 3 * i:o + 3 * i + 3]) for i in range(pc)]; o += 3 * pc
    rc = (b[o] << 8) | b[o + 1]; o += 2
    im = Image.new("RGB", (n, n), pal[0]); px = im.load()
    for i in range(rc):
        x, y, w, c = b[o + 4 * i:o + 4 * i + 4]
        for k in range(x, x + w): px[k, y] = pal[c]
    return im


def hell_decode(b):  # hell-portal/render.js decode
    n, frames, p = b[1], b[2], (b[5] << 8) | b[6]; o = 7
    pal = [tuple(b[o + 3 * i:o + 3 * i + 3]) for i in range(p)]; o += 3 * p
    layers = []
    for _ in range(frames + 1):
        cnt = (b[o] << 8) | b[o + 1]; o += 2
        layers.append([(b[o + 4 * i], b[o + 4 * i + 1], b[o + 4 * i + 2], pal[b[o + 4 * i + 3]]) for i in range(cnt)]); o += 4 * cnt
    return n, layers[0], layers[1]


def paint(px, runs):
    for x, y, w, c in runs:
        for k in range(x, x + w): px[k, y] = c


def call(to, data):
    req = urllib.request.Request(RPC, json.dumps({"jsonrpc": "2.0", "id": 1, "method": "eth_call",
        "params": [{"to": to, "data": data}, "latest"]}).encode(), {"Content-Type": "application/json", "User-Agent": "wall-build"})
    raw = bytes.fromhex(json.load(urllib.request.urlopen(req, timeout=60))["result"][2:])
    return raw[64:64 + int.from_bytes(raw[32:64], "big")].decode()


def native(i):  # ZombieRenderer.tokenJSON(id), read straight from Base
    meta = json.loads(call(NATIVE, "0x8f7bb179" + i.to_bytes(32, "big").hex()))
    img = meta["image"]
    svg = (base64.b64decode(img.split(",", 1)[1]) if ";base64," in img else urllib.parse.unquote(img.split(",", 1)[1]).encode()).decode()
    n = int(re.search(r'viewBox="0 0 (\d+)', svg).group(1)); im = Image.new("RGB", (n, n)); d = im.load()
    for m in re.finditer(r'<rect ([^>]*)/>', svg):
        a = dict(re.findall(r'(\w+)="([^"]*)"', m.group(1))); c = tuple(bytes.fromhex(a["fill"][1:]))
        for yy in range(int(a.get("y", 0)), int(a.get("y", 0)) + int(a["height"])):
            for xx in range(int(a.get("x", 0)), int(a.get("x", 0)) + int(a["width"])): d[xx, yy] = c
    return im, meta["name"], [f'{t["trait_type"]}: {t["value"]}' for t in meta.get("attributes", [])]


def main():
    fire = hell_decode(hx(open(os.path.join(HP, "data", "fire.hex")).read().strip()))
    hell = {}
    for _hid, _nid, slot in json.load(open(os.path.join(HP, "data", "index.json")))["tokens"]:
        hell[slot] = json.load(open(os.path.join(HP, "data", f"{_hid}.json")))
    rows = (LAST + COLS - 1) // COLS
    sheet, wall = Image.new("RGB", (COLS * T, rows * T), (236, 239, 241)), []
    for i in range(1, LAST + 1):
        extra = []
        if i in hell:
            h = hell[i]; n, zb, zf = hell_decode(hx(h["art"]))
            im = Image.new("RGB", (fire[0], fire[0])); px = im.load()
            for r in (fire[1], fire[2], zb, zf): paint(px, r)
            name, attrs = traits(hx(h["traits"])); kind = 1; extra = [h["hellId"]]
        elif i <= 1117:
            d = json.load(open(os.path.join(ZP, "data", f"{i}.json")))
            im = zombie_px(hx(d["art"])); name, attrs = traits(hx(d["traits"])); kind = 0
        else:
            im, name, attrs = native(i); kind = 2
        sheet.paste(im.resize((T, T), Image.NEAREST), ((i - 1) % COLS * T, (i - 1) // COLS * T))
        wall.append([i, kind, name, attrs] + extra)
    sheet.save(os.path.join(ZP, "wall.png"), optimize=True)
    json.dump(wall, open(os.path.join(ZP, "data", "wall.json"), "w"), separators=(",", ":"))
    print(f"wall: {len(wall)} tiles, {sum(w[1] == 1 for w in wall)} in hell, {sum(w[1] == 2 for w in wall)} born onchain")


if __name__ == "__main__":
    main()

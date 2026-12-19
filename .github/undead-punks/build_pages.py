"""Makes a page per Undead Punk: tools/undead-punks/punk/<N>/index.html (1..1666).

Each page is a small shell with its own title, description and wide share image (share/<N>.png, from make_share.py); punk/punk.js fills in
the attributes, status, owner and onchain history live when it opens. Run from the repo root:

    python -I .github/undead-punks/build_pages.py
"""
import html
import json
import os

ROOT = os.path.join("tools", "undead-punks")
SITE = "https://edonchain.art/tools/undead-punks"
VERSION = "5"  # bump when punk.js or punk.css change, so browsers load the new files

PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Undead Punk #{id} · The Undead Punks</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{site}/punk/{id}/">
<meta property="og:type" content="website">
<meta property="og:title" content="Undead Punk #{id}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{site}/punk/{id}/">
<meta property="og:image" content="{site}/share/{id}.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@EdOnChain">
<meta name="twitter:image" content="{site}/share/{id}.png">
<link rel="icon" type="image/x-icon" href="../../../../favicon.ico?v=3">
<link rel="icon" type="image/png" sizes="32x32" href="../../../../favicon-32.png?v=3">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Tektur:wght@600;800&family=Kode+Mono:wght@400;600&display=swap">
<link rel="stylesheet" href="../../style.css?v=9">
<link rel="stylesheet" href="../punk.css?v={v}">
</head>
<body>
<header class="top">
  <a class="home" href="../../">&larr; The Undead Punks</a>
</header>

<main>
  <div class="crumbs">
    <span><a href="../../">The Undead Punks</a> / <span id="crumbId">{id}</span></span>
    <span><a id="prev" href="../{prev}/">&larr; Previous</a> &nbsp; <a id="next" href="../{next}/">Next &rarr;</a></span>
  </div>

  <div class="band" id="band">
    <img id="art" alt="Undead Punk #{id}">
    <div class="dl">
      <a class="chip" id="png" download>PNG</a>
      <a class="chip" id="gif" download hidden>GIF</a>
    </div>
  </div>

  <h1 class="pname" id="pname">Undead Punk {id}</h1>
  <p class="sub" id="sub"></p>

  <div class="grid2">
    <div>
      <h2 class="sec">Attributes</h2>
      <p class="lead" id="countLine"></p>
      <div class="attrs" id="attrs"></div>
    </div>
    <div>
      <h2 class="sec">Status</h2>
      <div class="rows">
        <div class="r"><span>Status</span><b id="status">…</b></div>
        <div class="r" id="causeRow" hidden><span>Cause Of Death</span><b id="cause"></b></div>
        <div class="r" id="agentRow" hidden><span>AI agent</span><b class="on" id="agent"></b></div>
        <div class="r" id="walletRow" hidden><span>Its wallet</span><span id="wallet"></span></div>
        <div class="r"><span>Token</span><span id="token">…</span></div>
        <div class="r"><span>Owner</span><span id="owner">…</span></div>
      </div>
      <div class="acts">
        <a class="btn" id="claimBtn" href="../../" hidden>Claim fully onchain</a>
        <a class="btn" id="talk" target="_blank" rel="noopener" hidden>Talk to it ↗</a>
        <a class="btn ghost" id="xpost" target="_blank" rel="noopener">Post on X ↗</a>
        <a class="btn ghost" id="os" target="_blank" rel="noopener">OpenSea ↗</a>
        <a class="btn ghost" id="scan" target="_blank" rel="noopener">Basescan ↗</a>
      </div>
    </div>
  </div>

  <section class="blk" id="personaSec" hidden>
    <h2 class="sec">Personality</h2>
    <p class="lead">Written by its holder and saved onchain. AI chats play this punk from it.</p>
    <div class="persona" id="persona"></div>
  </section>

  <section class="blk">
    <h2 class="sec">Onchain history</h2>
    <p class="lead">Every mint, transfer, sale, claim and awakening of this punk on Base, newest first.</p>
    <div class="hist-wrap">
      <table class="hist">
        <thead><tr><th>Type</th><th>From</th><th>To</th><th>Amount</th><th>Date</th><th class="opt">Txn</th></tr></thead>
        <tbody id="hist"><tr><td colspan="6" class="muted">Loading history…</td></tr></tbody>
      </table>
    </div>
  </section>
</main>

<script type="module" src="../punk.js?v={v}"></script>
</body>
</html>
"""


def main():
    with open(os.path.join(ROOT, "data", "index.json"), encoding="utf-8") as f:
        index = json.load(f)  # [id, frames, ["Type: Human", ...]]
    total = len(index)
    for pid, _frames, attrs in index:
        values = [a.split(": ", 1)[1] for a in attrs if not a.startswith("Count:")]
        desc = f"Undead Punk #{pid}: {', '.join(values)}. One of 1,666 Undead Punks on Base."
        out = os.path.join(ROOT, "punk", str(pid))
        os.makedirs(out, exist_ok=True)
        page = PAGE.format(id=pid, desc=html.escape(desc), site=SITE, v=VERSION,
                           prev=total if pid == 1 else pid - 1, next=1 if pid == total else pid + 1)
        with open(os.path.join(out, "index.html"), "w", encoding="utf-8", newline="\n") as f:
            f.write(page)
    print(f"wrote {total} punk pages")


if __name__ == "__main__":
    main()

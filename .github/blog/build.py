"""Builds the edonchain.art blog (03 Blog) from the Markdown posts in .github/blog/posts/.

Run from the repo root:  python -I .github/blog/build.py

Each post is posts/<slug>.md with a small header:

    ---
    title: The Hell Portal: bringing Zombies In Hell home, fully onchain
    date: 2026-11-29
    summary: One or two sentences for the list, link previews and RSS.
    cover: cover.png            (5:2 image in blog/<slug>/)
    cover_alt: Hell Portal is open
    tags: Zombies On Base, Hell Portal
    x: https://x.com/EdOnChain/status/...   (optional: the X article)
    ---

The post's images and videos live next to its page, in blog/<slug>/. In the body:
    ![alt](file.png)          image or GIF
    ![alt](file.mp4)          silent video, plays on its own and loops like a GIF
    ![alt](file.png "caption")  caption under it, like X
    ![alt](file.mp4 "sound: caption")  video with sound and controls (poster: file.jpg if it exists)

Writes blog/index.html, blog/<slug>/index.html and blog/feed.xml. Newest post first.
"""
import html, mimetypes, os, re, urllib.parse
from datetime import datetime, timezone
from email.utils import format_datetime

ROOT = os.getcwd()
SRC = os.path.join(ROOT, ".github", "blog", "posts")
OUT = os.path.join(ROOT, "blog")
SITE = "https://edonchain.art"
CSS_V = 2

X_SVG = '<svg viewBox="0 0 24 24"><path d="M18.9 2H22l-7.6 8.7L23.3 22h-7.1l-5.5-7.2L4.4 22H1.3l8.1-9.3L1 2h7.3l5 6.6L18.9 2zm-1.2 18h1.9L7.4 3.9H5.4L17.7 20z"/></svg>'


# ------------------------------------------------------------------ markdown (just what the posts use)
def inline(s):
    s = html.escape(html.unescape(s), quote=False)  # sources may already hold entities like &lt;
    s = re.sub(r"`([^`]+)`", lambda m: "<code>" + m.group(1) + "</code>", s)
    s = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", r'<a href="\2">\1</a>', s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)
    s = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", s)
    # bare edonchain.art links (e.g. "→ edonchain.art/tools/hell-portal")
    s = re.sub(r"(?<![/\w\">])(edonchain\.art(?:/[\w\-/]*)?)", r'<a href="https://\1">\1</a>', s)
    return s


def media(alt, src, title):
    """title = the caption under it (like X). Starting it with "sound:" gives a video with sound and controls."""
    alt_e = html.escape(alt)
    title = title or ""
    sound = title.startswith("sound")
    cap = title.split(":", 1)[1].strip() if sound and ":" in title else ("" if sound else title)
    if src.endswith(".mp4"):
        if sound:
            poster = src[:-4] + ".jpg"
            p = f' poster="{poster}"' if os.path.exists(os.path.join(CUR_DIR, poster)) else ""
            tag = f'<video src="{src}" controls playsinline preload="metadata"{p} aria-label="{alt_e}"></video>'
        else:
            tag = f'<video src="{src}" autoplay muted loop playsinline preload="metadata" aria-label="{alt_e}"></video>'
    else:
        tag = f'<img src="{src}" alt="{alt_e}" loading="lazy">'
    if not os.path.exists(os.path.join(CUR_DIR, src)):
        raise SystemExit(f"missing media: {CUR_DIR}/{src}")
    cap = f"<figcaption>{inline(cap)}</figcaption>" if cap else ""
    return f'<figure class="pmedia">{tag}{cap}</figure>'


def markdown(md):
    out, para, lst = [], [], None

    def flush():
        nonlocal para, lst
        if para:
            out.append("<p>" + inline(" ".join(para)) + "</p>")
            para = []
        if lst:
            tag, items = lst
            out.append(f"<{tag}>" + "".join(f"<li>{inline(i)}</li>" for i in items) + f"</{tag}>")
            lst = None

    for raw in md.splitlines():
        line = raw.rstrip()
        m = re.match(r'^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$', line.strip())
        if m:
            flush(); out.append(media(*m.groups())); continue
        if not line.strip():
            flush(); continue
        if line.strip() == "---":
            flush(); out.append("<hr>"); continue
        h = re.match(r"^(#{2,4})\s+(.*)$", line)
        if h:
            flush(); n = len(h.group(1)); out.append(f"<h{n}>{inline(h.group(2))}</h{n}>"); continue
        if line.startswith(">"):
            flush(); out.append("<blockquote><p>" + inline(line.lstrip("> ")) + "</p></blockquote>"); continue
        u = re.match(r"^\s*[-*]\s+(.*)$", line)
        o = re.match(r"^\s*\d+\.\s+(.*)$", line)
        if u or o:
            if para:
                out.append("<p>" + inline(" ".join(para)) + "</p>"); para = []
            tag = "ul" if u else "ol"
            if not lst or lst[0] != tag:
                flush(); lst = (tag, [])
            lst[1].append((u or o).group(1)); continue
        if lst:
            flush()
        para.append(line.strip())
    flush()
    return "\n".join(out)


# ------------------------------------------------------------------ posts
def read_post(path):
    text = open(path, encoding="utf-8").read()
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", text, re.S)
    if not m:
        raise SystemExit(f"{path}: missing --- header")
    meta = {}
    for line in m.group(1).splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
    meta["slug"] = os.path.splitext(os.path.basename(path))[0]
    meta["body"] = m.group(2)
    meta["dt"] = datetime.strptime(meta["date"], "%Y-%m-%d").replace(hour=12, tzinfo=timezone.utc)
    meta["tags"] = [t.strip() for t in meta.get("tags", "").split(",") if t.strip()]
    for k in ("title", "summary", "cover"):
        if not meta.get(k):
            raise SystemExit(f"{path}: needs {k}")
    return meta


def nice_date(dt):
    return dt.strftime("%B ") + str(dt.day) + dt.strftime(", %Y")


def head(title, desc, prefix, url, image=None, article=False):
    og = [
        f'<meta property="og:type" content="{"article" if article else "website"}">',
        f'<meta property="og:title" content="{html.escape(title)}">',
        f'<meta property="og:description" content="{html.escape(desc)}">',
        f'<meta property="og:url" content="{url}">',
        '<meta name="twitter:card" content="summary_large_image">',
        '<meta name="twitter:site" content="@EdOnChain">',
    ]
    if image:
        og += [f'<meta property="og:image" content="{image}">', f'<meta name="twitter:image" content="{image}">']
    return f"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}">
{chr(10).join(og)}
<link rel="canonical" href="{url}">
<link rel="alternate" type="application/rss+xml" title="Ed OnChain blog" href="{prefix}blog/feed.xml">
<link rel="icon" type="image/x-icon" href="{prefix}favicon.ico?v=3">
<link rel="icon" type="image/png" sizes="32x32" href="{prefix}favicon-32.png?v=3">
<link rel="icon" type="image/png" sizes="192x192" href="{prefix}favicon-192.png?v=3">
<link rel="apple-touch-icon" sizes="180x180" href="{prefix}apple-touch-icon.png?v=3">
<link rel="stylesheet" href="{prefix}assets/ed.css?v=8">
<link rel="stylesheet" href="{prefix}blog/blog.css?v={CSS_V}">
</head>
<body>

<nav class="sitenav" aria-label="Main menu">
  <a class="logo pixel" href="{prefix}">ED<br><span>ONCHAIN</span></a>
  <div class="navlist">
    <a href="{prefix}"><span class="navnum">01</span>Archive</a>
    <a href="{prefix}tools/"><span class="navnum">02</span>Tools</a>
    <a href="{prefix}blog/" class="active" aria-current="page"><span class="navnum">03</span>Blog</a>
  </div>
  <div class="sitenav-footer">
    <div class="social-row">
      <a href="https://x.com/EdOnChain" target="_blank" rel="noopener" aria-label="X">{X_SVG}</a>
    </div>
    <a class="hide-mobile" href="https://onchainusers.art" target="_blank" rel="noopener">onchainusers.art ↗</a>
    <button class="theme-toggle" id="themeToggle"><svg id="themeIcon" viewBox="0 0 24 24"></svg><span id="themeLabel">Light Mode</span></button>
  </div>
</nav>

<main class="content">
"""


def foot(prefix):
    return f"""
<footer class="site-footer">
  <span>© 2026 Ed OnChain</span>
  <span><a href="{prefix}blog/feed.xml">RSS</a> · <a href="https://x.com/EdOnChain" target="_blank" rel="noopener">@EdOnChain</a> · <a href="https://onchainusers.art" target="_blank" rel="noopener">onchainusers.art</a></span>
</footer>
</main>
<script src="{prefix}assets/ed.js"></script>
</body>
</html>
"""


def tags_html(tags):
    return "".join(f'<span class="tag">{html.escape(t)}</span>' for t in tags)


def build():
    global CUR_DIR
    posts = sorted((read_post(os.path.join(SRC, f)) for f in os.listdir(SRC) if f.endswith(".md")),
                   key=lambda p: (p["dt"], p["slug"]), reverse=True)
    total = len(posts)

    # ---- one page per post
    for i, p in enumerate(posts):
        CUR_DIR = os.path.join(OUT, p["slug"])
        os.makedirs(CUR_DIR, exist_ok=True)
        if not os.path.exists(os.path.join(CUR_DIR, p["cover"])):
            raise SystemExit(f"blog/{p['slug']}/{p['cover']} is missing")
        url = f"{SITE}/blog/{p['slug']}/"
        newer = posts[i - 1] if i > 0 else None
        older = posts[i + 1] if i + 1 < total else None
        x = (f'<a class="xlink" href="{html.escape(p["x"])}" target="_blank" rel="noopener">{X_SVG}Read on X ↗</a>'
             if p.get("x") else "")
        pn = ""
        if newer or older:
            pn = '<nav class="postnav">'
            pn += (f'<a class="older" href="../{older["slug"]}/"><span>← Older</span>{html.escape(older["title"])}</a>'
                   if older else "<span></span>")
            pn += (f'<a class="newer" href="../{newer["slug"]}/"><span>Newer →</span>{html.escape(newer["title"])}</a>'
                   if newer else "<span></span>")
            pn += "</nav>"
        page = head(f"{p['title']} · Ed OnChain", p["summary"], "../../", url, url + p["cover"], article=True)
        share = f"https://x.com/intent/post?text={urllib.parse.quote(p['title'])}&amp;url={urllib.parse.quote(url, safe='')}"
        page += f"""
<article class="post">
  <a class="back" href="../">← Blog</a>
  <img class="post-cover" src="{p['cover']}" alt="{html.escape(p.get('cover_alt', p['title']))}">
  <h1 class="post-title">{html.escape(p['title'])}</h1>
  <div class="byline">
    <img class="avatar" src="../../apple-touch-icon.png?v=3" alt="">
    <div class="who"><b>Ed ⟠</b><span>@EdOnChain · <time datetime="{p['date']}">{nice_date(p['dt'])}</time> · Log {total - i:02d}</span></div>
    {x}
  </div>
  <div class="post-body">
{markdown(p['body'])}
  </div>
  <aside class="authorcard">
    <img class="avatar" src="../../apple-touch-icon.png?v=3" alt="">
    <div class="who"><b>Ed ⟠</b><span>@EdOnChain</span><p>Pixel artist. Building FOC art for <a href="https://x.com/ZombiesOnBase" target="_blank" rel="noopener">@zombiesonbase</a> and <a href="https://x.com/onchainUsers" target="_blank" rel="noopener">@onchainUsers</a></p></div>
    <a class="follow" href="https://x.com/EdOnChain" target="_blank" rel="noopener">Follow</a>
  </aside>
  <div class="post-end">
    {x}
    <a class="share" href="{share}" target="_blank" rel="noopener">Share on X ↗</a>
  </div>
  {pn}
</article>
"""
        page += foot("../../")
        open(os.path.join(CUR_DIR, "index.html"), "w", encoding="utf-8", newline="\n").write(page)

    # ---- the log (index)
    items = []
    for i, p in enumerate(posts):
        x = (f'<a href="{html.escape(p["x"])}" target="_blank" rel="noopener">X ↗</a>' if p.get("x") else "")
        items.append(f"""  <article class="logitem">
    <a class="logcover" href="{p['slug']}/"><img src="{p['slug']}/{p['cover']}" alt="{html.escape(p.get('cover_alt', p['title']))}" loading="lazy">{'<span class="status">NEW</span>' if i == 0 else ''}</a>
    <div class="logtext">
      <div class="logdate"><span class="num">{total - i:02d}</span><time datetime="{p['date']}">{nice_date(p['dt'])}</time></div>
      <h2><a href="{p['slug']}/">{html.escape(p['title'])}</a></h2>
      <p class="desc">{inline(p['summary'])}</p>
      <div class="post-meta">{tags_html(p['tags'])}</div>
      <div class="links"><a href="{p['slug']}/">Read ↗</a>{x}</div>
    </div>
  </article>""")
    desc = "The Ed OnChain log: every announcement and article about what we're building, newest first."
    page = head("Ed OnChain · Blog", desc, "../", f"{SITE}/blog/", f"{SITE}/blog/{posts[0]['slug']}/{posts[0]['cover']}" if posts else None)
    page += f"""
<div class="hero">
  <div class="eyebrow">Blog</div>
  <h1 class="pixel">The Log.<br><span>Stay Informed.</span></h1>
  <p class="lead">Every announcement and article, in one place, newest first. Follow along here, on <a href="https://x.com/EdOnChain" target="_blank" rel="noopener">X</a> or with the <a href="feed.xml">RSS feed</a>.</p>
</div>

<div class="section">
<div class="log">
{chr(10).join(items)}
</div>
</div>
"""
    page += foot("../")
    open(os.path.join(OUT, "index.html"), "w", encoding="utf-8", newline="\n").write(page)

    # ---- RSS
    rss = ['<?xml version="1.0" encoding="UTF-8"?>', '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">', "<channel>",
           "<title>Ed OnChain · Blog</title>", f"<link>{SITE}/blog/</link>", f"<description>{html.escape(desc)}</description>",
           f'<atom:link href="{SITE}/blog/feed.xml" rel="self" type="application/rss+xml"/>', "<language>en</language>"]
    for p in posts:
        url = f"{SITE}/blog/{p['slug']}/"
        rss += ["<item>", f"<title>{html.escape(p['title'])}</title>", f"<link>{url}</link>", f'<guid isPermaLink="true">{url}</guid>',
                f"<pubDate>{format_datetime(p['dt'])}</pubDate>", f"<description>{html.escape(p['summary'])}</description>",
                f'<enclosure url="{url}{p["cover"]}" type="{mimetypes.guess_type(p["cover"])[0] or "image/png"}" '
                f'length="{os.path.getsize(os.path.join(OUT, p["slug"], p["cover"]))}"/>', "</item>"]
    rss += ["</channel>", "</rss>", ""]
    open(os.path.join(OUT, "feed.xml"), "w", encoding="utf-8", newline="\n").write("\n".join(rss))
    print(f"built {total} posts:", ", ".join(p["slug"] for p in posts))


CUR_DIR = OUT
build()

// Collage for X: the picked Zombies in a grid, every Zombie at a whole-number scale of its 64×64 art so each pixel
// stays a crisp square, on a dark sheet with a footer in the certificate's pixel font. As a PNG, or as a GIF when
// some of the picked Zombies are animated.
import { art64, drawText, textWidth } from "./cert.js?v=11";
import { encodeGIF } from "./gif.js?v=3";

export const SHAPES = {
  wide: { w: 2400, h: 1350, label: "Wide 16:9" },
  square: { w: 2048, h: 2048, label: "Square" },
  tall: { w: 1920, h: 2400, label: "Tall 4:5" },
};
const GIF_DIV = 2; // GIFs are half the PNG size each way, so they stay well under X's upload limit
const BG = "#0e0c14", INK = "#ead4aa", DIM = "#b86f50";
const STEP = 50; // ms between GIF frames (20 fps) unless the art needs finer timing
const MAX_LOOP = 6000; // longest GIF loop, ms

/**
 * Best grid: the biggest whole-number scale s where cols × rows tiles of 64s px, gaps of 4s and a margin of 8s fit
 * above the footer. Among equal scales, the fewest empty cells.
 */
function layout(n, W, H, footer) {
  for (let s = 40; s >= 1; s--) {
    const t = 64 * s, gap = 4 * s, pad = Math.max(8 * s, 16);
    let best = null;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const gw = cols * t + (cols - 1) * gap, gh = rows * t + (rows - 1) * gap;
      if (gw > W - 2 * pad || gh > H - 2 * pad - footer) continue;
      const empty = cols * rows - n;
      if (!best || empty < best.empty) best = { s, t, gap, cols, rows, gw, gh, empty };
    }
    if (best) return best;
  }
  // more Zombies than whole pixels allow: shrink below 1× as a last resort
  const cols = Math.ceil(Math.sqrt((n * W) / H)), rows = Math.ceil(n / cols);
  const t = Math.floor(Math.min(W / cols, (H - footer) / rows) * 0.94), gap = Math.max(1, Math.floor(t / 16));
  return { s: 0, t, gap, cols, rows, gw: cols * t + (cols - 1) * gap, gh: rows * t + (rows - 1) * gap };
}

/** Where each tile goes, plus the static sheet (background and footer). */
function plan(n, W, H, holder) {
  const k = Math.max(2, Math.round(H / 270));
  const footer = 4 * k + 2 * k * 4;
  const L = layout(Math.max(n, 1), W, H, footer);
  const x0 = Math.round((W - L.gw) / 2), y0 = Math.round((H - footer - L.gh) / 2);
  const spots = Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / L.cols), inRow = Math.min(L.cols, n - r * L.cols);
    const shift = Math.round(((L.cols - inRow) * (L.t + L.gap)) / 2); // centre a short last row
    return { x: x0 + shift + (i % L.cols) * (L.t + L.gap), y: y0 + r * (L.t + L.gap), t: L.t };
  });
  const sheet = (ctx) => {
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    const label = (text, color, right) => {
      const tw = textWidth(text);
      if (!tw) return;
      const c = document.createElement("canvas");
      c.width = tw; c.height = 4;
      drawText(c.getContext("2d"), text, 0, 0, color);
      ctx.drawImage(c, right ? W - 8 * k - tw * k : 8 * k, H - footer + 4 * k, tw * k, 4 * k);
    };
    label("ZOMBIES ON BASE", INK, false);
    if (holder) label(holder.replace(/…/g, "..."), DIM, true);
  };
  return { spots, sheet };
}

export const isAnimated = (z) => /animation:/.test(z.svg || "");

/** picks: zombies in order. holder: name shown in the footer. */
export async function drawCollage(canvas, picks, { shape = "wide", holder = "", isCurrent = () => true } = {}) {
  const { w: W, h: H } = SHAPES[shape];
  const arts = [];
  for (let i = 0; i < picks.length; i += 4) arts.push(...(await Promise.all(picks.slice(i, i + 4).map((z) => art64(z))))); // 4 at a time
  arts.splice(0, arts.length, ...arts.filter(Boolean));
  if (!isCurrent()) return;
  const { spots, sheet } = plan(arts.length, W, H, holder);
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  sheet(ctx);
  arts.forEach((a, i) => ctx.drawImage(a, spots[i].x, spots[i].y, spots[i].t, spots[i].t));
}

// ------------------------------------------------------------------ GIF
const ANIM = /animation:([\w-]+) (\d+)ms ([\w-]+(?:\(\d+\))?)(?: (-?\d+)ms)? infinite/g;

/** The same SVG frozen at time t (ms): every animation paused at that moment. */
export const frozenAt = (svg, t) => svg.replace(ANIM, (m, name, per, fn, delay) => `animation:${name} ${per}ms ${fn} ${(Number(delay) || 0) - t}ms infinite paused`);

// Frame-by-frame art (glitch.js animatedSVG) holds every frame as a hidden <g> that its own animation shows for a
// moment. Decoding all of them for each GIF frame made big collages take many minutes, so at time t the frames that
// are hidden are dropped and the one showing is kept as a plain <g>. Same picture, a fraction of the work, and
// moments that look the same give the same SVG text, so they're decoded only once.
const FRAME_G = /<g style="visibility:hidden;animation:f(\d+) (\d+)ms step-end (-?\d+)ms infinite">(.*?)<\/g>/g;
function onlyShowing(svg, t) {
  return svg.replace(FRAME_G, (m, d, T, start, body) => {
    d = Number(d); T = Number(T); start = Number(start);
    if (t < start) return ""; // not started yet: hidden
    const end = (Math.floor((d * 10000) / T) * T) / 10000; // the keyframe's visible span, as glitch.js rounds it
    return (t - start) % T < end ? `<g>${body}</g>` : "";
  });
}
// Every animation here jumps between keyframes (steps(1) / step-end), so what shows at time t only depends on which
// keyframe span each one is in. Pausing each at the middle of its span, not at t itself, makes moments that look the
// same produce the same SVG text, so a Zombie whose glitches sit idle most of the loop is decoded a handful of times.
const KEYFRAMES = /@keyframes ([\w-]+)\{((?:[^{}]*\{[^{}]*\})*)\}/g;
function stopsOf(svg) {
  const stops = new Map();
  for (const m of svg.matchAll(KEYFRAMES)) {
    const at = [...m[2].matchAll(/(\d+(?:\.\d+)?)%/g)].map((x) => Number(x[1]));
    stops.set(m[1], [...new Set([0, ...at, 100])].sort((a, b) => a - b));
  }
  return stops;
}
const stopCache = new Map();
function canonical(svg, t) {
  if (!stopCache.has(svg)) { if (stopCache.size > 200) stopCache.clear(); stopCache.set(svg, stopsOf(svg)); }
  const stops = stopCache.get(svg);
  return svg.replace(ANIM, (m, name, per, fn, delay) => {
    per = Number(per);
    const ran = t - (Number(delay) || 0); // how far into the animation (before its start: not running yet)
    const st = stops.get(name);
    if (ran < 0 || !st || !/^(steps\(1\)|step-end)$/.test(fn)) return `animation:${name} ${per}ms ${fn} ${-ran}ms infinite paused`;
    const pct = ((ran % per) / per) * 100;
    let i = 0;
    while (i < st.length - 2 && pct >= st[i + 1]) i++;
    const mid = ((st[i] + st[i + 1]) / 2) * per / 100;
    return `animation:${name} ${per}ms ${fn} ${-Math.round(mid * 1000) / 1000}ms infinite paused`;
  });
}
// phones (touch screens) get less memory: fewer big SVGs decoding at the same time
const PHONE = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
/** 53-bit hash of a string (cyrb53): two different moments sharing one is practically impossible. */
function hash(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
/** The SVG at time t, ready to draw: hidden frames dropped, everything else paused at that moment. */
export const frameAt = (svg, t) => canonical(onlyShowing(svg, t), t);

/**
 * GIF timing. The step follows the animated art's own frame times (some switch every 30 ms) so no frame is skipped;
 * the loop lasts until every animation lines up, or about 3 seconds of whole art cycles when that would take too long.
 */
export function timing(svgs) {
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const lcm = (a, b) => (a * b) / gcd(a, b);
  const all = new Set(), art = new Set(), times = new Set();
  for (const s of svgs) for (const m of s.matchAll(ANIM)) {
    all.add(Number(m[2]));
    if (/^f\d+$/.test(m[1])) { art.add(Number(m[2])); times.add(Number(m[2])); if (m[4]) times.add(Number(m[4])); } // frame-by-frame art
  }
  let step = STEP;
  if (times.size) step = [...times].reduce(gcd);
  step = Math.min(100, Math.max(20, Math.round(step / 10) * 10)); // GIF timing is in 1/100 s
  let loop = [...all].reduce((l, p) => (l > MAX_LOOP ? l : lcm(l, p)), 1);
  if (loop > MAX_LOOP || loop < 1000) {
    const artCycle = [...art].reduce((l, p) => (l > MAX_LOOP ? l : lcm(l, p)), 1);
    const base = artCycle > 1 && artCycle <= MAX_LOOP ? artCycle : step;
    loop = base * Math.max(1, Math.round(3000 / base));
  }
  return { step, count: Math.max(1, Math.round(loop / step)) };
}

/** Build the animated collage as a GIF blob. onProgress(0..1) while it works. */
export async function makeCollageGIF(picks, { shape = "wide", holder = "", onProgress = () => {} } = {}) {
  const W = SHAPES[shape].w / GIF_DIV, H = SHAPES[shape].h / GIF_DIV;
  const ok = picks.filter((z) => z.svg || z.image);
  const { spots, sheet } = plan(ok.length, W, H, holder);
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;

  // the still Zombies are drawn once; only the animated ones are redrawn per frame
  sheet(ctx);
  const moving = [];
  for (const [i, z] of ok.entries()) {
    if (isAnimated(z)) { moving.push({ z, spot: spots[i] }); continue; }
    const a = await art64(z);
    if (a) ctx.drawImage(a, spots[i].x, spots[i].y, spots[i].t, spots[i].t);
  }
  return animateGIF(ctx, W, H, moving.map(({ z, spot }) => ({ z, ...spot })), onProgress);
}

/**
 * Turn a still picture into a GIF where some squares move: ctx already holds everything that stays still;
 * moving = [{ z, x, y, t }] are animated Zombies drawn at (x, y) as t×t squares. Shared by the collage and the
 * certificate. onProgress(0..1) while it works; returns a GIF blob.
 */
export async function animateGIF(ctx, W, H, moving, onProgress = () => {}) {
  ctx.imageSmoothingEnabled = false;
  const base = ctx.getImageData(0, 0, W, H);
  const { step, count } = timing(moving.map((m) => m.z.svg));
  // render each animated Zombie's 64×64 frames once (small), then build full frames from them when asked;
  // a Zombie whose own animations repeat sooner than the GIF loop reuses those frames
  const own = moving.map(({ z }) => {
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    let l = 1;
    for (const m of z.svg.matchAll(ANIM)) { l = (l * Number(m[2])) / gcd(l, Number(m[2])); if (l > count * step) return 0; }
    return l;
  });
  // Each frame of each moving Zombie is kept as plain 64×64 pixels (16 KB), not as a canvas: phones only allow a page
  // a limited number of canvases, and a big GIF collage needs thousands of these tiles.
  const cache = moving.map(() => new Map()); // per Zombie: time → pixels
  const seen = moving.map(() => new Map()); // per Zombie: hash of the SVG text → pixels (moments that look the same)
  // keyed by a hash, not the text itself: keeping every moment's SVG text (up to ~90 MB for a big collage) is what
  // pushed phones over their memory limit
  const tiles = new Array(count);
  const toPixels = (c) => { if (!c) return null; const d = c.getContext("2d").getImageData(0, 0, 64, 64); c.width = c.height = 0; return d; };
  const BATCH = Math.max(1, Math.min(12, Math.floor((PHONE ? 4 : 16) / Math.max(1, moving.length)))); // SVGs decoding at once, at most
  for (let f0 = 0; f0 < count; f0 += BATCH) {
    const batch = [];
    for (let f = f0; f < Math.min(count, f0 + BATCH); f++) {
      batch.push(Promise.all(moving.map(({ z }, j) => {
        const t = own[j] ? (f * step) % own[j] : f * step;
        if (!cache[j].has(t)) {
          const svg = frameAt(z.svg, t), key = hash(svg);
          if (!seen[j].has(key)) seen[j].set(key, art64({ svg }, { fresh: true }).then(toPixels));
          cache[j].set(t, seen[j].get(key));
        }
        return cache[j].get(t);
      })).then((a) => { tiles[f] = a; }));
    }
    await Promise.all(batch);
    onProgress((Math.min(count, f0 + BATCH) / count) * 0.5);
  }
  // Frames are built in two reused buffers (the encoder only compares each frame with the one before), writing each
  // moving Zombie's pixels straight in at its scale. A fresh full-size copy per frame used to pile up to 600 MB.
  const bufs = [new Uint8ClampedArray(base.data), new Uint8ClampedArray(base.data)];
  let calls = 0;
  const put = (buf, src, m) => { // src: 64×64 pixels (or null: what's on the sheet), drawn as an m.t square at (m.x, m.y)
    for (let dy = 0; dy < m.t; dy++) {
      const y = m.y + dy;
      if (y < 0 || y >= H) continue;
      const sy = Math.floor((dy * 64) / m.t);
      for (let dx = 0; dx < m.t; dx++) {
        const x = m.x + dx;
        if (x < 0 || x >= W) continue;
        const o = (y * W + x) * 4;
        if (!src) { buf[o] = base.data[o]; buf[o + 1] = base.data[o + 1]; buf[o + 2] = base.data[o + 2]; buf[o + 3] = 255; continue; }
        const i = (sy * 64 + Math.floor((dx * 64) / m.t)) * 4;
        buf[o] = src.data[i]; buf[o + 1] = src.data[i + 1]; buf[o + 2] = src.data[i + 2]; buf[o + 3] = 255;
      }
    }
  };
  const frame = (f) => {
    const buf = bufs[calls++ % 2];
    tiles[f].forEach((a, j) => put(buf, a, moving[j]));
    return { data: buf, delay: step };
  };
  const regions = moving.map((m) => ({ x: m.x, y: m.y, w: m.t, h: m.t }));
  const bytes = await encodeGIF(W, H, count, frame, { regions, onProgress: (p) => onProgress(0.5 + p * 0.5) });
  return new Blob([bytes], { type: "image/gif" });
}

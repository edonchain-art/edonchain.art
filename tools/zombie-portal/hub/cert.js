// Certificate of Death, built on the hand-drawn 180×220 design in cert/template.png. Code only fills in the parts
// that change per Zombie, in the design's own pixel font: the 64×64 portrait, four values, the identity (traits)
// and one of the two stamps. Then the whole sheet is scaled 6× with hard pixels to 1080×1320.
import { GLYPHS } from "./cert/font.js?v=1";

const W = 180, H = 220, SCALE = 6;
const VALUE = "#733e39", TRAIT = "#b86f50";
// next to this file, wherever the page that uses it lives
const asset = (p) => new URL(p, import.meta.url).href;
const ASSETS = { template: asset("cert/template.png?v=1"), onchain: asset("cert/stamp-onchain.png?v=1"), awaiting: asset("cert/stamp-awaiting.png?v=1") };
const STAMPS = { onchain: [94, 181], awaiting: [89, 180] }; // both centred on the same spot (130, 192)
const VALUE_X = 80, VALUE_W = 94, VALUE_Y = [46, 64, 82, 100]; // name, certificate no, cause, fully onchain
const TRAIT_X = 8, TRAIT_W = 166, TRAIT_Y = 133, TRAIT_LAST = 209;
export const PORTRAIT = [10, 41]; // inside the frame, 64×64
export const CERT_SCALE = SCALE;

// Cause of death: one per Zombie, always the same for that Zombie (and its portal twin). Short and simple: one or two words.
const CAUSES = [
  "BITTEN", "RUGGED", "GAS FEES", "PAPER HANDS", "APED IN", "LIQUIDATED", "FOMO", "NO SLEEP", "BAD MINT", "BAD TX",
  "FRONT-RUN", "WENT TO ZERO", "FUD", "LOST SEED", "BOUGHT TOP", "SOLD BOTTOM", "OVERTRADED", "AIRDROPPED", "NGMI", "LEFT ON READ",
];
export function causeOf(z) {
  let h = (Number(z.original ?? z.id) * 2654435761) >>> 0; // scramble so neighbours get different causes
  h = (h ^ (h >>> 15)) >>> 0;
  return CAUSES[h % CAUSES.length];
}

const svgUrl = (svg) => "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));
const cache = {};
const loadImg = (src) => (cache[src] ||= new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; }));

const glyph = (ch) => (ch === " " ? ["0", "0", "0", "0"] : GLYPHS[ch]);
const clean = (s) => String(s).toUpperCase().replace(/[‘’]/g, "'").split("").filter((c) => glyph(c)).join("").replace(/\s+/g, " ").trim();

/** Width in pixels: 1 px between letters, a space makes it 3 px between words. */
export function textWidth(text) {
  const s = clean(text);
  let w = 0;
  for (const c of s) w += glyph(c)[0].length + 1;
  return Math.max(0, w - 1);
}

export function drawText(ctx, text, x, y, color) {
  ctx.fillStyle = color;
  for (const c of clean(text)) {
    const g = glyph(c);
    g.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === "1") ctx.fillRect(x + i, y + j, 1, 1); });
    x += g[0].length + 1;
  }
}

/** Split into lines no wider than max, breaking between words. */
function wrap(text, max) {
  const lines = [];
  let cur = "";
  for (const word of clean(text).split(" ")) {
    const next = cur ? `${cur} ${word}` : word;
    if (!cur || textWidth(next) <= max) cur = next;
    else { lines.push(cur); cur = word; }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Names longer than the value box lose "Zombified", then any (part in brackets). */
function fitName(name) {
  let s = clean(name);
  if (textWidth(s) > VALUE_W) s = s.replace(/^ZOMBIFIED /, "");
  if (textWidth(s) > VALUE_W) s = s.replace(/\s*\(.*\)\s*/g, " ").trim();
  while (textWidth(s) > VALUE_W) s = s.slice(0, -1);
  return s;
}

/** The art as a 64×64 canvas at 1:1. 65×65 Zombies lose one row and one column, whichever edges are emptiest. */
// Phones (iPhones above all) crash a page that keeps too many images or canvases alive, so the big SVG image is
// dropped as soon as it's drawn, the scratch canvas is emptied, and only the small 64×64 result is kept per Zombie.
const art64Done = new WeakMap();
export function art64(z, { fresh = false } = {}) {
  if (fresh) return makeArt64(z);
  if (!art64Done.has(z)) art64Done.set(z, makeArt64(z));
  return art64Done.get(z);
}
async function makeArt64(z) {
  if (!z.svg && !z.image) return null;
  let img;
  const src = z.svg ? svgUrl(z.svg) : z.image;
  try { img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; }); } catch (e) { console.warn("art", e); return null; }
  const n = Number(/viewBox="0 0 (\d+)/.exec(z.svg || "")?.[1]) || 0;
  const out = document.createElement("canvas");
  out.width = out.height = 64;
  const o = out.getContext("2d", { willReadFrequently: true }); // kept in CPU memory: GIF frames copy these a lot
  o.imageSmoothingEnabled = false;
  if (n !== 64 && n !== 65) { o.drawImage(img, 0, 0, 64, 64); img.src = ""; return out; } // not a known pixel grid: fit it
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const a = c.getContext("2d", { willReadFrequently: true });
  a.imageSmoothingEnabled = false;
  a.drawImage(img, 0, 0, n, n);
  let sx = 0, sy = 0;
  if (n === 65) {
    const d = a.getImageData(0, 0, n, n).data, bg = d.slice(0, 4);
    const busy = (x0, y0, dx, dy) => {
      let k = 0;
      for (let i = 0; i < n; i++) {
        const p = ((y0 + dy * i) * n + (x0 + dx * i)) * 4;
        if (d[p] !== bg[0] || d[p + 1] !== bg[1] || d[p + 2] !== bg[2]) k++;
      }
      return k;
    };
    sy = busy(0, 0, 1, 0) <= busy(0, n - 1, 1, 0) ? 1 : 0; // drop the top row unless the bottom one is emptier
    sx = busy(n - 1, 0, 0, 1) <= busy(0, 0, 0, 1) ? 0 : 1; // drop the right column unless the left one is emptier
  }
  o.drawImage(c, sx, sy, 64, 64, 0, 0, 64, 64);
  c.width = c.height = 0;
  img.src = "";
  return out;
}

/**
 * z: { id, kind: "offchain" | "portal" | "onchain", original, name, traits: [[type, value]], svg, image }
 */
export async function drawCertificate(canvas, z) {
  const onchain = z.kind !== "offchain";
  const [tpl, stamp] = await Promise.all([loadImg(ASSETS.template), loadImg(onchain ? ASSETS.onchain : ASSETS.awaiting)]);
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tpl, 0, 0);

  const art = await art64(z);
  if (art) ctx.drawImage(art, PORTRAIT[0], PORTRAIT[1]);

  [fitName(z.name || `Zombie ${z.id}`), String(z.id), causeOf(z), onchain ? "YES" : "NOT YET"]
    .forEach((v, i) => drawText(ctx, v, VALUE_X, VALUE_Y[i], VALUE));

  // identity: one trait per line, long ones carry on to the next line; tighter lines if there are many
  const lines = [];
  const sorted = [...(z.traits || [])].sort(([a], [b]) => a.localeCompare(b, "en", { sensitivity: "base" })); // A–Z, like OpenSea
  for (const [t, v] of sorted) wrap(`${t}: ${v}`, TRAIT_W).forEach((l, i) => lines.push(i ? `  ${l}` : l));
  const step = TRAIT_Y + (lines.length - 1) * 7 <= TRAIT_LAST ? 7 : 6;
  lines.forEach((l, i) => {
    const y = TRAIT_Y + i * step;
    if (y > TRAIT_LAST) return;
    const indent = l.startsWith("  ") ? 6 : 0;
    drawText(ctx, l, TRAIT_X + indent, y, TRAIT);
  });

  const [sx, sy] = STAMPS[onchain ? "onchain" : "awaiting"];
  ctx.drawImage(stamp, sx, sy);

  canvas.width = W * SCALE; canvas.height = H * SCALE;
  const out = canvas.getContext("2d");
  out.imageSmoothingEnabled = false;
  out.drawImage(c, 0, 0, canvas.width, canvas.height);
}



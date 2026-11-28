// Hell Portal: builds the exact SVG HellRenderer returns onchain (same bytes, checked against the contract's tests),
// from the shared fire blob and a Zombie's layer blob. See zombies-onchain/src/HellRenderer.sol for the format.

export function hexToBytes(hex) {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}

function decode(b) {
  if (b[0] !== 1) throw new Error("bad art");
  const n = b[1], frames = b[2], ms = (b[3] << 8) | b[4], p = (b[5] << 8) | b[6];
  let o = 7;
  const pal = [];
  for (let i = 0; i < p; i++, o += 3) pal.push(((b[o] << 16) | (b[o + 1] << 8) | b[o + 2]).toString(16).padStart(6, "0"));
  const read = () => {
    const cnt = (b[o] << 8) | b[o + 1];
    const runs = [];
    o += 2;
    for (let i = 0; i < cnt; i++, o += 4) runs.push([b[o], b[o + 1], b[o + 2], pal[b[o + 3]]]);
    return runs;
  };
  const base = read();
  const fr = [];
  for (let k = 0; k < frames; k++) fr.push(read());
  return { n, frames, ms, base, fr };
}

const rects = (runs) => runs.map(([x, y, w, c]) => `<rect x="${x}" y="${y}" width="${w}" height="1" fill="#${c}"/>`).join("");
function layer(a) {
  let s = "<g>" + rects(a.base) + "</g>";
  a.fr.forEach((f, k) => { if (f.length) s += `<g class="k k${k}">` + rects(f) + "</g>"; });
  return s;
}

/** fireHex: the shared fire blob; zombieHex: a Zombie's art blob (or "" for the fire alone). */
export function hellSVG(fireHex, zombieHex) {
  const f = decode(hexToBytes(fireHex));
  const pct = Math.floor(10000 / f.frames);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f.n} ${f.n}" shape-rendering="crispEdges"><style>` +
    `.k{visibility:hidden;animation:h ${f.frames * f.ms}ms step-end infinite}@keyframes h{0%{visibility:visible}` +
    `${Math.floor(pct / 100)}.${String(pct % 100).padStart(2, "0")}%,100%{visibility:hidden}}`;
  for (let k = 0; k < f.frames; k++) s += `.k${k}{animation-delay:-${((f.frames - k) % f.frames) * f.ms}ms}`;
  s += "</style>" + layer(f);
  if (zombieHex) s += layer(decode(hexToBytes(zombieHex)));
  return s + "</svg>";
}

/** Traits blob -> { name, description, traits: [[type, value], ...] } */
export function decodeTraits(hex) {
  const b = hexToBytes(hex);
  const dec = new TextDecoder();
  let o = 0;
  const field = () => { const len = b[o]; const v = dec.decode(b.slice(o + 1, o + 1 + len)); o += 1 + len; return v; };
  const name = field(), description = field(), traits = [];
  while (o < b.length) traits.push([field(), field()]);
  return { name, description, traits };
}

export const svgUrl = (svg) => "data:image/svg+xml;base64," + btoa(svg);

/** The animation as small canvases (one per frame, 65x65), for grids where dozens of SVGs would be too heavy.
 *  frames = 1 gives just the first frame. */
const fireCache = new Map();
export function frameCanvases(fireHex, zombieHex, frames = 0) {
  if (!fireCache.has(fireHex)) fireCache.set(fireHex, decode(hexToBytes(fireHex)));
  const f = fireCache.get(fireHex);
  const z = decode(hexToBytes(zombieHex));
  const paint = (ctx, runs) => { for (const [x, y, w, c] of runs) { ctx.fillStyle = "#" + c; ctx.fillRect(x, y, w, 1); } };
  const out = [];
  for (let k = 0; k < (frames || f.frames); k++) {
    const c = document.createElement("canvas");
    c.width = c.height = f.n;
    const ctx = c.getContext("2d");
    paint(ctx, f.base); paint(ctx, f.fr[k]); paint(ctx, z.base); paint(ctx, z.fr[k]);
    out.push(c);
  }
  return { canvases: out, ms: f.ms };
}

// Draws an Undead Punk from its art blob exactly like UndeadRenderer.previewSVG (same SVG, byte for byte),
// and reads the traits blob. Blob formats: see zombies-onchain/src/UndeadRenderer.sol.

const hexToBytes = (h) => {
  h = h.startsWith("0x") ? h.slice(2) : h;
  const b = new Uint8Array(h.length / 2);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i * 2, 2), 16);
  return b;
};

function decode(art) {
  const b = typeof art === "string" ? hexToBytes(art) : art;
  const u16 = (o) => (b[o] << 8) | b[o + 1];
  const n = b[1], frames = b[2], ms = u16(3), p = u16(5);
  let o = 7;
  const pal = [];
  for (let i = 0; i < p; i++, o += 3) pal.push(((b[o] << 16) | (b[o + 1] << 8) | b[o + 2]).toString(16).padStart(6, "0"));
  const runs = () => {
    const c = u16(o);
    o += 2;
    const r = [];
    for (let i = 0; i < c; i++, o += 4) r.push([b[o], b[o + 1], b[o + 2], pal[b[o + 3]]]);
    return r;
  };
  const base = runs();
  const fr = [];
  for (let k = 0; k < frames; k++) fr.push(runs());
  return { n, frames, ms, base, fr };
}

const rects = (rs) => rs.map(([x, y, w, c]) => `<rect x="${x}" y="${y}" width="${w}" height="1" fill="#${c}"/>`).join("");

export const BG = "638596";

/** bg: draw the background in another color (e.g. "ffffff" for punks not transitioned yet). No trait uses #638596. */
export function punkSVG(art, bg) {
  const a = decode(art);
  if (bg) for (const rs of [a.base, ...a.fr]) for (const r of rs) if (r[3] === BG) r[3] = bg;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${a.n} ${a.n}" shape-rendering="crispEdges">`;
  if (a.frames > 1) {
    const pct = Math.floor(10000 / a.frames);
    s += `<style>.k{visibility:hidden;animation:h ${a.frames * a.ms}ms step-end infinite}@keyframes h{0%{visibility:visible}` +
      `${Math.floor(pct / 100)}.${String(pct % 100).padStart(2, "0")}%,100%{visibility:hidden}}`;
    for (let k = 0; k < a.frames; k++) s += `.k${k}{animation-delay:-${((a.frames - k) % a.frames) * a.ms}ms}`;
    s += "</style>";
  }
  s += "<g>" + rects(a.base) + "</g>";
  if (a.frames > 1) a.fr.forEach((f, k) => { if (f.length) s += `<g class="k k${k}">` + rects(f) + "</g>"; });
  return s + "</svg>";
}

/** 24x24 grid of "#rrggbb" (base + first frame), row by row: what the punk looks like on frame 0. */
export function pixelGrid(art) {
  const a = decode(art);
  const g = Array(a.n * a.n).fill("#" + BG);
  for (const rs of [a.base, a.fr[0] || []]) for (const [x, y, w, c] of rs) for (let k = 0; k < w; k++) g[y * a.n + x + k] = "#" + c;
  return { n: a.n, g };
}

export const svgUrl = (svg) => "data:image/svg+xml;base64," + btoa(svg);

/** name, description, [[trait_type, value]] */
export function decodeTraits(hex) {
  const b = hexToBytes(hex);
  const td = new TextDecoder();
  let o = 0;
  const field = () => {
    const len = b[o];
    const v = td.decode(b.slice(o + 1, o + 1 + len));
    o += 1 + len;
    return v;
  };
  const name = field(), description = field(), attrs = [];
  while (o < b.length) attrs.push([field(), field()]);
  return { name, description, attrs };
}

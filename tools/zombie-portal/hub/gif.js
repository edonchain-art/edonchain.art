// A small GIF encoder for pixel art (no outside libraries). One shared palette of up to 255 colours plus a
// transparent index: after the first frame, each frame only stores the box that changed, with unchanged pixels
// left transparent, so mostly-still collages stay small.

/**
 * count frames, getFrame(i) → { data: RGBA Uint8ClampedArray (w×h), delay: ms }. Frames are asked for twice (one pass
 * to find the colours, one to write), so only two are held in memory at a time. regions: the only areas that can
 * change between frames (faster). Returns a looping GIF as bytes.
 */
export async function encodeGIF(w, h, count, getFrame, { onProgress = () => {}, regions = [{ x: 0, y: 0, w, h }] } = {}) {
  const changed = (a, b) => { // the box that differs between two frames (looking only inside regions), or null
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (const r of regions) for (let y = r.y; y < r.y + r.h; y++) {
      const row = y * w * 4;
      for (let x = r.x; x < r.x + r.w; x++) {
        const o = row + x * 4;
        if (a[o] !== b[o] || a[o + 1] !== b[o + 1] || a[o + 2] !== b[o + 2]) {
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  };

  // pass 1: what changes, and every colour used (the 255 most used if there are more)
  const boxes = [], delays = [], counts = new Map();
  let prev = null;
  for (let i = 0; i < count; i++) {
    const { data, delay } = await getFrame(i);
    const bx = prev ? changed(prev, data) : { x: 0, y: 0, w, h };
    boxes.push(bx); delays.push(delay);
    if (bx) for (let y = bx.y; y < bx.y + bx.h; y++) for (let x = bx.x; x < bx.x + bx.w; x++) {
      const o = (y * w + x) * 4, k = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    prev = data;
    onProgress((i + 1) / count / 2);
    await idle();
  }
  const colors = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 255).map(([k]) => k);
  const index = new Map(colors.map((k, i) => [k, i]));
  const TRANSPARENT = 255;
  const nearest = (k) => { // only for colours that didn't make the cut
    const hit = index.get(k);
    if (hit !== undefined) return hit;
    const r = k >> 16, g = (k >> 8) & 255, b = k & 255;
    let best = 0, bd = Infinity;
    colors.forEach((c, i) => {
      const dr = (c >> 16) - r, dg = ((c >> 8) & 255) - g, db = (c & 255) - b, d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
      if (d < bd) { bd = d; best = i; }
    });
    index.set(k, best);
    return best;
  };

  // pass 2: write it
  const out = new ByteWriter();
  out.str("GIF89a");
  out.u16(w); out.u16(h);
  out.byte(0xf7); out.byte(0); out.byte(0); // global colour table of 256 entries
  for (let i = 0; i < 256; i++) { const c = colors[i] ?? 0; out.byte(c >> 16); out.byte((c >> 8) & 255); out.byte(c & 255); }
  out.bytes([0x21, 0xff, 0x0b]); out.str("NETSCAPE2.0"); out.bytes([3, 1, 0, 0, 0]); // loop forever

  // a frame with no change adds its time to the frame before it
  const time = delays.slice();
  for (let i = count - 1; i > 0; i--) if (!boxes[i]) { let j = i - 1; while (j > 0 && !boxes[j]) j--; time[j] += time[i]; }

  let last = null;
  for (let i = 0; i < count; i++) {
    const bx = boxes[i];
    if (!bx) continue;
    const d = (await getFrame(i)).data;
    const px = new Uint8Array(bx.w * bx.h);
    let p = 0;
    for (let y = bx.y; y < bx.y + bx.h; y++) for (let x = bx.x; x < bx.x + bx.w; x++, p++) {
      const o = (y * w + x) * 4;
      if (last && last[o] === d[o] && last[o + 1] === d[o + 1] && last[o + 2] === d[o + 2]) px[p] = TRANSPARENT;
      else px[p] = nearest((d[o] << 16) | (d[o + 1] << 8) | d[o + 2]);
    }
    const cs = Math.max(2, Math.round(time[i] / 10)); // centiseconds; browsers slow down anything under 2
    out.bytes([0x21, 0xf9, 4, 0x05, cs & 255, cs >> 8, TRANSPARENT, 0]); // keep the previous frame, transparent index
    out.byte(0x2c); out.u16(bx.x); out.u16(bx.y); out.u16(bx.w); out.u16(bx.h); out.byte(0);
    lzw(8, px, out);
    last = d;
    onProgress(0.5 + (i + 1) / count / 2);
    await idle();
  }
  out.byte(0x3b);
  return out.done();
}

// let the page repaint (progress) now and then, not after every frame: each repaint can cost a lot
let lastIdle = 0;
const idle = async () => {
  if (performance.now() - lastIdle < 250) return;
  await new Promise((r) => setTimeout(r, 0));
  lastIdle = performance.now();
};

function lzw(minSize, px, out) {
  out.byte(minSize);
  const clear = 1 << minSize, end = clear + 1;
  let size = minSize + 1, next = end + 1;
  let dict = new Map();
  let bitBuf = 0, bitLen = 0;
  const block = [];
  const emit = (code) => {
    bitBuf |= code << bitLen; bitLen += size;
    while (bitLen >= 8) {
      block.push(bitBuf & 255); bitBuf >>>= 8; bitLen -= 8;
      if (block.length === 255) { out.byte(255); out.bytes(block); block.length = 0; }
    }
  };
  emit(clear);
  let prefix = px[0];
  for (let i = 1; i < px.length; i++) {
    const k = px[i], key = prefix * 4096 + k;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > (1 << size) && size < 12) size++;
    } else {
      emit(clear);
      dict = new Map(); size = minSize + 1; next = end + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(end);
  if (bitLen > 0) block.push(bitBuf & 255);
  if (block.length) { out.byte(block.length); out.bytes(block); }
  out.byte(0);
}

class ByteWriter {
  constructor() { this.buf = new Uint8Array(1 << 20); this.n = 0; }
  grow(k) { if (this.n + k <= this.buf.length) return; const b = new Uint8Array(Math.max(this.buf.length * 2, this.n + k)); b.set(this.buf.subarray(0, this.n)); this.buf = b; }
  byte(v) { this.grow(1); this.buf[this.n++] = v & 255; }
  bytes(a) { this.grow(a.length); for (let i = 0; i < a.length; i++) this.buf[this.n++] = a[i] & 255; }
  u16(v) { this.byte(v & 255); this.byte(v >> 8); }
  str(s) { for (const c of s) this.byte(c.charCodeAt(0)); }
  done() { return this.buf.slice(0, this.n); }
}

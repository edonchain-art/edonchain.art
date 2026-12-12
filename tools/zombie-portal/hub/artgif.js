// Feed GIFs: the art of a Zombie that went through the Zombie Portal, as an animated GIF for the #zombiefeed
// Discord posts (Discord can't show SVG, and the PNG converter freezes the animation). Used by gifjob.html, which a
// GitHub job opens in headless Chrome after each new mint; the GIF is saved to ../gif/<token id>.gif, and art that
// doesn't move is saved as a still ../png/<token id>.png (the X posts use it).
// Same art as onchain (renderer tokenInfo + glitch.js, byte-identical to the renderer's SVG) and the same frame
// timing as the hub's GIFs, but the full grid (65×65 stays 65×65) at a whole-number scale, ~390 px.
import { createPublicClient, http, parseAbi } from "../../../assets/vendor/viem-2.21.54.js";
import { CONFIG } from "../config.js?v=11";
import { renderSVG, hexToBytes } from "../glitch.js?v=11";
import { encodeGIF } from "./gif.js?v=3";
import { timing, frozenAt } from "./collage.js?v=14"; // v=9: the first version that exports these

const SIZE = 390;
const pub = createPublicClient({ transport: http(CONFIG.rpc, { timeout: 60_000, retryCount: 5 }) });
const rendererAbi = parseAbi([
  "struct Token { address art; uint16 originalId; uint64 mix; uint32 seed; bool animate; uint8 speed; }",
  "function tokenInfo(uint256 tokenId) view returns (Token t, bytes art, bytes traits)",
]);
const svgUrl = (svg) => "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));
const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

/** The token's SVG exactly as the renderer builds it. */
export async function portalSVG(tokenId) {
  const [t, art] = await pub.readContract({ address: CONFIG.RENDERER, abi: rendererAbi, functionName: "tokenInfo", args: [BigInt(tokenId)] });
  return renderSVG(hexToBytes(art), t.mix, t.seed, t.animate, t.speed || 4);
}

/** SVG → GIF bytes, or null when nothing in it moves. */
export async function makeArtGIF(svg) {
  if (!/animation:/.test(svg)) return null;
  const n = Number(/viewBox="0 0 (\d+)/.exec(svg)?.[1]) || 0;
  const W = n ? n * Math.max(1, Math.round(SIZE / n)) : SIZE;
  const c = document.createElement("canvas");
  c.width = c.height = W;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  const { step, count } = timing([svg]);
  // the art's own loop: frames repeat after it, so each moment is drawn once
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  let own = 1;
  for (const m of svg.matchAll(/animation:[\w-]+ (\d+)ms/g)) { own = (own * Number(m[1])) / gcd(own, Number(m[1])); if (own > count * step) { own = 0; break; } }
  const frames = new Map();
  const frame = async (f) => {
    const t = own ? (f * step) % own : f * step;
    if (!frames.has(t)) {
      const img = await load(svgUrl(frozenAt(svg, t)));
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, W);
      ctx.drawImage(img, 0, 0, W, W);
      frames.set(t, ctx.getImageData(0, 0, W, W).data);
    }
    return { data: frames.get(t), delay: step };
  };
  return encodeGIF(W, W, count, frame);
}

/** SVG → PNG data URL of the still art, same size and black backing as the GIFs (for X, which can't take SVG). */
export async function makeArtPNG(svg) {
  const n = Number(/viewBox="0 0 (\d+)/.exec(svg)?.[1]) || 0;
  const W = n ? n * Math.max(1, Math.round(SIZE / n)) : SIZE;
  const c = document.createElement("canvas");
  c.width = c.height = W;
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, W);
  ctx.drawImage(await load(svgUrl(svg)), 0, 0, W, W);
  return c.toDataURL("image/png");
}

// for the headless job: await artGif(1000248) → { animated, size, b64 } for art that moves, else { animated: false, png }
window.artGif = async (tokenId) => {
  const svg = await portalSVG(tokenId);
  const bytes = await makeArtGIF(svg);
  if (!bytes) return { animated: false, png: (await makeArtPNG(svg)).split(",")[1] };
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { animated: true, size: bytes.length, b64: btoa(s) };
};
window.artGifReady = true;

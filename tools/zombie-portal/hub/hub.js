// The Zombie hub inside the Portal's "Your Zombies" section (this used to be the separate My Zombies tool):
// look up any wallet (read-only), onchain status filter and card sizes, each Zombie's Certificate of Death
// (PNG, or GIF when it moves) and the collage maker (PNG, or GIF). Migrating stays in app.js.
import { createPublicClient, http, parseAbi, getAddress, isAddress, namehash, mainnet, base } from "../../../assets/vendor/viem-2.21.54.js";
import { CONFIG } from "../config.js?v=11";
import { renderSVG, hexToBytes } from "../glitch.js?v=11";
import { drawCertificate } from "./cert.js?v=11";
import { drawCollage, makeCollageGIF, isAnimated, animateGIF, SHAPES } from "./collage.js?v=14";
import { makeCertificateGIF } from "./certgif.js?v=3";
import { CONFIG as HELL } from "../../hell-portal/config.js?v=5";
import { hellSVG } from "../../hell-portal/render.js?v=1";

const LAST_OFFCHAIN = 1117;
const zombiesAbi = parseAbi(["function tokenURI(uint256) view returns (string)"]);
const rendererAbi = parseAbi([
  "struct Token { address art; uint16 originalId; uint64 mix; uint32 seed; bool animate; uint8 speed; }",
  "function tokenInfo(uint256 tokenId) view returns (Token t, bytes art, bytes traits)",
]);
const basenameAbi = parseAbi(["function addr(bytes32) view returns (address)"]);
const BASENAME_RESOLVER = "0xC6d566A56A1aFf6508b41f6c90ff131615583BCD";
// batch.multicall folds the many per-Zombie reads into a few calls, so big wallets don't hit Base's rate limit
const pub = createPublicClient({ chain: base, batch: { multicall: { wait: 30 } }, transport: http(CONFIG.rpc, { timeout: 60_000, retryCount: 5 }) });
const eth = createPublicClient({ chain: mainnet, transport: http("https://ethereum-rpc.publicnode.com") });

const $ = (id) => document.getElementById(id);
const svgUrl = (svg) => "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const H = {
  ids: [], // token ids in the wallet being shown
  whoName: "", // its ENS / Basename / short address, for the collage footer
  collage: [],
  shape: "wide",
  cert: null,
  setView: null, // from app.js: show another wallet (or null for the connected one)
};
const cache = new Map(); // token id → Promise<zombie>
let ARTIFACTS = null;

// ------------------------------------------------------------------ data
function decodeTraits(hex) {
  const b = hexToBytes(hex), dec = new TextDecoder();
  let o = 0;
  const field = () => { const l = b[o]; const v = dec.decode(b.subarray(o + 1, o + 1 + l)); o += 1 + l; return v; };
  const name = field(), desc = field(), traits = [];
  while (o < b.length) { const ty = field(); traits.push([ty, field()]); }
  return { name, desc, traits };
}

// Zombies In Hell that came home through the Hell Portal: token 2,000,000 + the burned number they replace.
export const HELL_OFFSET = 2_000_000;
const hellRendererAbi = parseAbi(["function tokenInfo(uint256 tokenId) view returns (uint256 hellId, bytes art, bytes traits)"]);
let FIRE = null;
/** The Hell SVG sets each frame's delay in its own rule (.k1{animation-delay:…}); fold it into that frame's animation
 *  shorthand so the collage/GIF maker, which freezes "animation:… <delay>ms infinite" at a moment, sees it. Same picture. */
function hellForHub(svg) {
  const cycle = /animation:h (\d+)ms/.exec(svg)?.[1];
  return cycle ? svg.replace(/\.k(\d+)\{animation-delay:(-?\d+)ms\}/g, (m, k, d) => `.k${k}{animation:h ${cycle}ms step-end ${d}ms infinite}`) : svg;
}

/** One Zombie, ready to draw: art as SVG, name and traits. */
async function fetchZombie(id) {
  if (id > HELL_OFFSET) { // came home through the Hell Portal: art + traits live in the Hell renderer, drawn on the shared fire
    if (!FIRE) FIRE = fetch("../hell-portal/data/fire.hex").then((r) => r.text()).then((t) => t.trim());
    const [, art, traits] = await pub.readContract({ address: HELL.RENDERER, abi: hellRendererAbi, functionName: "tokenInfo", args: [BigInt(id)] });
    const d = decodeTraits(traits);
    return { id, kind: "hell", original: id - HELL_OFFSET, name: d.name, traits: d.traits, glitch: false, svg: hellForHub(hellSVG(await FIRE, art)) };
  }
  if (id > CONFIG.ID_OFFSET) { // went through the portal: art + traits live in the renderer
    const original = id - CONFIG.ID_OFFSET;
    const [t, art, traits] = await pub.readContract({ address: CONFIG.RENDERER, abi: rendererAbi, functionName: "tokenInfo", args: [BigInt(id)] });
    const d = decodeTraits(traits);
    const glitch = t.mix !== 0n;
    // the renderer adds these when it builds the metadata: a glitched Zombie gets "Glitch: Yes", an animated one "Animated: Yes"
    const shown = d.traits.map(([k, v]) => (k === "Animated" && t.animate ? [k, "Yes"] : [k, v]));
    if (glitch) shown.push(["Glitch", "Yes"]);
    return { id, kind: "portal", original, name: d.name, traits: shown, glitch, svg: renderSVG(hexToBytes(art), t.mix, t.seed, t.animate, t.speed || 4) };
  }
  if (id <= LAST_OFFCHAIN) { // original art, waiting for the portal
    if (!ARTIFACTS) ARTIFACTS = await fetch("data/artifacts.json").then((r) => r.json()).catch(() => ({}));
    const d = await (await fetch(`data/${id}.json`)).json();
    const tr = decodeTraits(d.traits);
    return { id, kind: "offchain", original: id, name: tr.name || ARTIFACTS[id]?.name || `Zombie ${id}`, traits: tr.traits, glitch: false, svg: renderSVG(hexToBytes(d.art)) };
  }
  // #1118+: minted fully onchain from the start
  const uri = await pub.readContract({ address: CONFIG.ZOMBIES, abi: zombiesAbi, functionName: "tokenURI", args: [BigInt(id)] });
  const meta = await (await fetch(uri)).json();
  let svg = "";
  if (typeof meta.image === "string" && meta.image.startsWith("data:image/svg+xml;base64,")) svg = decodeURIComponent(escape(atob(meta.image.split(",")[1])));
  return { id, kind: "onchain", original: id, name: meta.name || `Zombie ${id}`, glitch: false,
    traits: (meta.attributes || []).map((x) => [x.trait_type, String(x.value)]), svg, image: svg ? "" : meta.image };
}
function zombie(id) {
  if (!cache.has(id)) cache.set(id, fetchZombie(id).catch((e) => { cache.delete(id); throw e; }));
  return cache.get(id);
}

async function resolveWho(input) {
  const v = input.trim();
  if (isAddress(v)) return getAddress(v);
  const name = v.toLowerCase();
  if (!name.includes(".")) throw new Error("Type a wallet address (0x…), an ENS name (name.eth) or a Basename (name.base.eth).");
  if (name.endsWith(".base.eth")) {
    const a = await pub.readContract({ address: BASENAME_RESOLVER, abi: basenameAbi, functionName: "addr", args: [namehash(name)] });
    if (a && !/^0x0+$/.test(a)) return getAddress(a);
  }
  const a = await eth.getEnsAddress({ name });
  if (!a) throw new Error(`${v} doesn't point to a wallet.`);
  return getAddress(a);
}

// ------------------------------------------------------------------ called by app.js
/** setView(addr | null): app.js shows that wallet's Zombies (read-only when it isn't the connected one). */
export function initHub({ setView }) {
  H.setView = setView;
  const q = new URLSearchParams(location.search).get("address");
  if (q) { $("who").value = q; lookup(q); }
}

/** After app.js draws the cards: the wallet being shown and whether it's someone else's. */
export function onTokens({ ids, who, whoName, readOnly, mine }) {
  H.ids = ids;
  H.whoName = whoName || "";
  if (H.collage.some((id) => !ids.includes(id))) H.collage = [];
  const has = ids.length > 0;
  $("zView").hidden = !has;
  $("zTools").hidden = !has;
  $("useMine").hidden = !mine || !readOnly;
  $("lookupNote").textContent = readOnly && who ? `Showing ${whoName || who}: read-only, nothing to sign. Connect that wallet to send its Zombies through.` : "";
  countChain();
  applyFilter();
  applySize();
}
export const setWhoName = (n) => { H.whoName = n; };

/** Offchain Zombies' card pictures, drawn from the Portal's own data files (their old image host rate-limits big wallets). */
export function fillOffchainArt(ids) {
  const queue = ids.slice();
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift();
      try {
        const z = await zombie(id);
        const img = document.querySelector(`#yoursBody .ztile[data-id="${id}"] img`);
        if (img && z.svg) img.src = svgUrl(z.svg);
      } catch (e) { console.warn("art", id, e); }
    }
  };
  return Promise.all(Array.from({ length: 6 }, worker)); // a few at a time
}

// ------------------------------------------------------------------ lookup
async function lookup(v) {
  if (!v.trim()) return;
  $("lookupNote").textContent = "Looking up…";
  try {
    const a = await resolveWho(v);
    const url = new URL(location.href);
    url.searchParams.set("address", a);
    history.replaceState(null, "", url);
    await H.setView(a);
  } catch (err) {
    $("lookupNote").textContent = err.shortMessage || err.message || String(err);
  }
}
$("lookup").addEventListener("submit", (e) => { e.preventDefault(); lookup($("who").value); });
$("useMine").onclick = () => {
  $("who").value = "";
  const url = new URL(location.href);
  url.searchParams.delete("address");
  history.replaceState(null, "", url);
  H.setView(null);
};

// ------------------------------------------------------------------ filter + sizes
let filter = "all";
function applyFilter() {
  ["on", "off"].forEach((x) => $("yoursBody").classList.toggle(`only-${x}`, x === filter));
  $("zFilter").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.filter === filter));
}
function countChain() {
  const tiles = [...$("yoursBody").querySelectorAll(".ztile")];
  $("fAll").textContent = tiles.length;
  $("fOn").textContent = tiles.filter((t) => t.dataset.chain === "on").length;
  $("fOff").textContent = tiles.filter((t) => t.dataset.chain === "off").length;
}
$("zFilter").addEventListener("click", (e) => { const b = e.target.closest("button[data-filter]"); if (b) { filter = b.dataset.filter; applyFilter(); } });

const SIZES = ["regular", "medium", "small"];
let size = "regular";
try { if (SIZES.includes(localStorage.getItem("mz-size"))) size = localStorage.getItem("mz-size"); } catch {}
function applySize() {
  SIZES.forEach((x) => $("yoursBody").classList.toggle(`size-${x}`, x === size && x !== "regular"));
  $("zSizes").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.size === size));
}
$("zSizes").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-size]");
  if (!b) return;
  size = b.dataset.size;
  try { localStorage.setItem("mz-size", size); } catch {}
  applySize();
});
applySize();

// ------------------------------------------------------------------ certificate
function download(canvas, name) {
  canvas.toBlob((blob) => saveBlob(blob, name), "image/png");
}
function saveBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const fileSize = (b) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
const fileId = (z) => (z.kind === "portal" || z.kind === "hell" ? z.id : z.original);

export async function openCert(id) {
  $("certModal").hidden = false;
  document.body.classList.add("modal-open");
  $("certLoading").hidden = false;
  $("certCanvas").hidden = true;
  $("certGif").hidden = true;
  $("artGif").hidden = true;
  let z;
  try { z = await zombie(id); } catch (e) {
    console.warn("zombie", id, e);
    $("certLoading").textContent = "Couldn't load this Zombie from Base. Try again in a moment.";
    return;
  }
  H.cert = z;
  await drawCertificate($("certCanvas"), z);
  if (H.cert !== z || $("certModal").hidden) return;
  $("certLoading").hidden = true;
  $("certLoading").textContent = "Loading the certificate…";
  $("certCanvas").hidden = false;
  $("certGif").hidden = !isAnimated(z);
  if (!certGifBusy) $("certGif").textContent = "Download certificate (GIF)";
  $("artGif").hidden = !isAnimated(z); // any Zombie that moves: animated art, artifacts, glitches, Zombies In Hell
  if (!artGifBusy) $("artGif").textContent = "Download Zombie art (GIF)";
}
const closeCert = () => { $("certModal").hidden = true; document.body.classList.remove("modal-open"); H.cert = null; };
$("certClose").onclick = closeCert;
$("certModal").addEventListener("click", (e) => { if (e.target === $("certModal")) closeCert(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("certModal").hidden) closeCert(); });
$("certDl").onclick = () => H.cert && download($("certCanvas"), `zombie-${fileId(H.cert)}-certificate-of-death.png`);
let certGifBusy = false;
$("certGif").onclick = async () => {
  if (certGifBusy || !H.cert) return;
  certGifBusy = true;
  const btn = $("certGif"), z = H.cert;
  btn.disabled = true;
  try {
    const blob = await makeCertificateGIF(z, (p) => { btn.textContent = `Making the GIF… ${Math.round(p * 100)}%`; });
    saveBlob(blob, `zombie-${fileId(z)}-certificate-of-death.gif`);
    btn.textContent = `Downloaded · ${fileSize(blob.size)} GIF`;
  } catch (e) {
    console.warn("certificate gif", e);
    btn.textContent = "Couldn't make the GIF. Try again.";
  }
  certGifBusy = false;
  btn.disabled = false;
};
// The Zombie's art alone as a GIF, for Zombies that move: same frames and timing as the certificate GIF,
// 64 px art at 12x (768 px), every pixel a crisp square.
let artGifBusy = false;
$("artGif").onclick = async () => {
  if (artGifBusy || !H.cert) return;
  artGifBusy = true;
  const btn = $("artGif"), z = H.cert;
  btn.disabled = true;
  try {
    const S = 64 * 12;
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, S, S);
    const blob = await animateGIF(ctx, S, S, [{ z, x: 0, y: 0, t: S }], (p) => { btn.textContent = `Making the GIF… ${Math.round(p * 100)}%`; });
    saveBlob(blob, `zombie-${fileId(z)}.gif`);
    btn.textContent = `Downloaded · ${fileSize(blob.size)} GIF`;
  } catch (e) {
    console.warn("art gif", e);
    btn.textContent = "Couldn't make the GIF. Try again.";
  }
  artGifBusy = false;
  btn.disabled = false;
};
$("artDl").onclick = async () => {
  if (!H.cert) return;
  const c = document.createElement("canvas");
  c.width = c.height = 1300; // 65 px art × 20: every pixel stays a crisp square
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  const img = new Image();
  img.src = H.cert.svg ? svgUrl(H.cert.svg) : H.cert.image;
  await img.decode();
  ctx.drawImage(img, 0, 0, c.width, c.height);
  download(c, `zombie-${fileId(H.cert)}.png`);
};

// ------------------------------------------------------------------ collage maker
const loaded = new Map(); // id → zombie, for the maker
function pickHTML(id) {
  const z = loaded.get(id);
  const n = H.collage.indexOf(id) + 1;
  if (!z) return `<button class="pk loading" data-id="${id}" disabled><span class="pk-wait">…</span></button>`;
  const img = z.svg ? svgUrl(z.svg) : z.image || "";
  return `<button class="pk${n ? " on" : ""}" data-id="${id}" title="${esc(z.name || `Zombie ${id}`)}">
    <img src="${img}" alt="" loading="lazy">${n ? `<span class="pk-n">${n}</span>` : ""}${isAnimated(z) ? `<span class="pk-gif">GIF</span>` : ""}</button>`;
}
function markPicks() { // numbers only, so the thumbnails (and their animations) aren't reloaded
  $("pickGrid").querySelectorAll(".pk").forEach((el) => {
    const n = H.collage.indexOf(Number(el.dataset.id)) + 1;
    el.classList.toggle("on", n > 0);
    let b = el.querySelector(".pk-n");
    if (n && !b) { b = document.createElement("span"); b.className = "pk-n"; el.append(b); }
    if (b) { if (n) b.textContent = n; else b.remove(); }
  });
}
async function loadForMaker() {
  const ids = H.ids.slice();
  $("pickGrid").innerHTML = ids.map(pickHTML).join("");
  let done = ids.filter((id) => loaded.has(id)).length;
  const note = () => { $("pickCount").textContent = done < ids.length ? `Loading ${done} / ${ids.length}…` : H.collage.length ? `${H.collage.length} picked` : ""; };
  note();
  const queue = ids.filter((id) => !loaded.has(id));
  const one = async (id) => {
    for (let i = 0; i < 4 && !loaded.has(id); i++) { // a few at a time, retried: Base's public RPC refuses bursts
      try { loaded.set(id, await zombie(id)); } catch (e) { console.warn("zombie", id, e); await new Promise((r) => setTimeout(r, 1000 * 2 ** i)); }
    }
    done++;
    if (H.ids !== ids && H.ids.join() !== ids.join()) return;
    const el = $("pickGrid").querySelector(`.pk[data-id="${id}"]`);
    if (el && loaded.has(id)) el.outerHTML = pickHTML(id);
    note();
  };
  await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await one(queue.shift()); }));
}
// the page behind is hidden while the maker is open: its animated Zombies would keep the browser busy repainting
let makerScroll = 0;
function openMaker() {
  makerScroll = scrollY;
  $("collageMaker").hidden = false;
  document.body.classList.add("modal-open", "maker-open");
  loadForMaker();
  redrawCollage();
}
function closeMaker() {
  $("collageMaker").hidden = true;
  document.body.classList.remove("modal-open", "maker-open");
  scrollTo(0, makerScroll);
}
$("openCollage").onclick = openMaker;
$("collageClose").onclick = closeMaker;
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("collageMaker").hidden && $("certModal").hidden) closeMaker(); });
$("pickGrid").addEventListener("click", (e) => {
  const el = e.target.closest(".pk:not(.loading)");
  if (!el) return;
  const id = Number(el.dataset.id);
  H.collage = H.collage.includes(id) ? H.collage.filter((x) => x !== id) : [...H.collage, id];
  markPicks();
  redrawCollage();
});
let collageJob = 0, gifBusy = false;
const collagePicks = () => H.collage.map((id) => loaded.get(id)).filter(Boolean);
async function redrawCollage() {
  const picks = collagePicks(), n = picks.length, moving = picks.filter(isAnimated).length;
  const { w, h } = SHAPES[H.shape];
  if (!$("pickCount").textContent.startsWith("Loading")) $("pickCount").textContent = n ? `${n} picked` : "";
  $("collageNote").textContent = !n ? ""
    : `${n} Zombie${n > 1 ? "s" : ""} · PNG ${w}×${h}` + (moving ? ` · ${moving} of them move${moving > 1 ? "" : "s"}, so you can also get a GIF (${w / 2}×${h / 2})` : "");
  $("collageDl").disabled = !n;
  $("collageGif").hidden = !moving;
  $("collageGif").disabled = gifBusy;
  $("collageCanvas").hidden = !n;
  $("collageEmpty").hidden = !!n;
  if (!n) return;
  const job = ++collageJob;
  await drawCollage($("collageCanvas"), picks, { shape: H.shape, holder: H.whoName, isCurrent: () => job === collageJob });
}
$("collageShapes").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-shape]");
  if (!b) return;
  H.shape = b.dataset.shape;
  $("collageShapes").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  redrawCollage();
});
$("collageAll").onclick = () => { H.collage = H.ids.filter((id) => loaded.has(id)); markPicks(); redrawCollage(); };
$("collageClear").onclick = () => { H.collage = []; markPicks(); redrawCollage(); };
$("collageDl").onclick = () => download($("collageCanvas"), `zombies-on-base-collage-${H.collage.length}.png`);
$("collageGif").onclick = async () => {
  if (gifBusy) return;
  gifBusy = true;
  $("collageGif").disabled = true;
  const bar = $("gifProgress"), fill = bar.querySelector("i"), label = bar.querySelector("span");
  bar.hidden = false;
  $("collageMaker").classList.add("gif-busy"); // the picker's moving thumbnails pause while the GIF is made (memory)
  const many = collagePicks().filter(isAnimated).length > 6;
  const show = (p) => { fill.style.width = `${Math.round(p * 100)}%`; label.textContent = `Making your GIF… ${Math.round(p * 100)}%${many ? " · lots of moving Zombies can take a minute or two" : ""}`; };
  show(0);
  try {
    const blob = await makeCollageGIF(collagePicks(), { shape: H.shape, holder: H.whoName, onProgress: show });
    saveBlob(blob, `zombies-on-base-collage-${H.collage.length}.gif`);
    label.textContent = `Done · ${fileSize(blob.size)} GIF`;
  } catch (e) {
    console.warn("gif", e);
    label.textContent = "Couldn't make the GIF. Try fewer Zombies.";
  }
  gifBusy = false;
  $("collageMaker").classList.remove("gif-busy");
  $("collageGif").disabled = false;
};

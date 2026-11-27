// My Zombies (edonchain.art Tool 03): every Zombie in a wallet, its Certificate of Death and a collage maker (PNG or GIF).
// Read-only: it never asks the wallet to sign anything.
import { createPublicClient, http, parseAbi, getAddress, isAddress, namehash, mainnet, base } from "../../assets/vendor/viem-2.21.54.js";
import { CONFIG } from "../zombie-portal/config.js?v=11";
import { createWallet } from "../../assets/wallet.js";
import { displayName } from "../../assets/names.js?v=2";
import { renderSVG, hexToBytes } from "../zombie-portal/glitch.js?v=11";
import { drawCertificate } from "./cert.js?v=10";
import { drawCollage, makeCollageGIF, isAnimated, SHAPES } from "./collage.js?v=8";
import { makeCertificateGIF } from "./certgif.js?v=1";
// The X banner (banner.js) is switched off until it is redesigned.
const BANNER_ON = false;

const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
// Every portal migration (date, glitch, holder), kept by the #zombiefeed worker. The local preview uses a saved copy.
const MIGRATIONS_URL = LOCAL ? "dev-migrations.json" : "https://zombies-feed.edonchain-art.workers.dev/migrations";
const LAST_OFFCHAIN = 1117; // #1-#1117 can go through the portal; #1118+ were minted fully onchain
const BANNER_MAX = 8;

const zombiesAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)",
  "function tokenURI(uint256) view returns (string)",
]);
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
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const fmtId = (n) => Number(n).toLocaleString("en-US");
const svgUrl = (svg) => "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const S = {
  me: null, // connected wallet
  owner: null, // wallet being shown
  ownerName: "",
  zombies: [], // { id, kind, original, name, traits, svg, born, turned }
  banner: [], // token ids picked for the banner
  collage: [], // token ids picked for the collage, in the order they were clicked
  shape: "wide",
  cert: null, // zombie shown in the certificate modal
};
let ARTIFACTS = {}, BORN = {}, MIGRATED = new Map();

// ------------------------------------------------------------------ data
function decodeTraits(hex) {
  const b = hexToBytes(hex), dec = new TextDecoder();
  let o = 0;
  const field = () => { const l = b[o]; const v = dec.decode(b.subarray(o + 1, o + 1 + l)); o += 1 + l; return v; };
  const name = field(), desc = field(), traits = [];
  while (o < b.length) { const ty = field(); traits.push([ty, field()]); }
  return { name, desc, traits };
}

async function loadStatic() {
  const [a, b, m] = await Promise.all([
    fetch("../zombie-portal/data/artifacts.json").then((r) => r.json()).catch(() => ({})),
    fetch("data/mintdates.json").then((r) => r.json()).catch(() => ({})),
    fetch(MIGRATIONS_URL).then((r) => r.json()).catch(() => ({ migrations: [] })),
  ]);
  ARTIFACTS = a; BORN = b;
  MIGRATED = new Map((m.migrations || []).map((x) => [x.o, x]));
}

/** One Zombie, ready to show and draw: art as SVG, name, traits and its story. */
async function loadZombie(id) {
  if (id > CONFIG.ID_OFFSET) { // went through the portal: art + traits live in the renderer
    const original = id - CONFIG.ID_OFFSET;
    const [t, art, traits] = await pub.readContract({ address: CONFIG.RENDERER, abi: rendererAbi, functionName: "tokenInfo", args: [BigInt(id)] });
    const d = decodeTraits(traits);
    const glitch = t.mix !== 0n;
    // the renderer adds these when it builds the metadata, so they aren't in the stored traits:
    // a glitched Zombie gets "Glitch: Yes", and an animated one shows "Animated: Yes"
    const shown = d.traits.map(([k, v]) => (k === "Animated" && t.animate ? [k, "Yes"] : [k, v]));
    if (glitch) shown.push(["Glitch", "Yes"]);
    return { id, kind: "portal", original, name: d.name, traits: shown, glitch,
      svg: renderSVG(hexToBytes(art), t.mix, t.seed, t.animate, t.speed || 4),
      born: BORN[original], turned: MIGRATED.get(original) || { ts: null } };
  }
  if (id <= LAST_OFFCHAIN) { // original art, waiting for the portal
    const d = await (await fetch(`../zombie-portal/data/${id}.json`)).json();
    const tr = decodeTraits(d.traits);
    return { id, kind: "offchain", original: id, name: tr.name || ARTIFACTS[id]?.name || `Zombie ${id}`, traits: tr.traits,
      glitch: false, svg: renderSVG(hexToBytes(d.art)), born: BORN[id], turned: null };
  }
  // #1118+: minted fully onchain from the start
  const uri = await pub.readContract({ address: CONFIG.ZOMBIES, abi: zombiesAbi, functionName: "tokenURI", args: [BigInt(id)] });
  const meta = await (await fetch(uri)).json();
  let svg = "";
  if (typeof meta.image === "string" && meta.image.startsWith("data:image/svg+xml;base64,")) svg = decodeURIComponent(escape(atob(meta.image.split(",")[1])));
  return { id, kind: "onchain", original: id, name: meta.name || `Zombie ${id}`, glitch: false,
    traits: (meta.attributes || []).map((x) => [x.trait_type, String(x.value)]), svg, image: svg ? "" : meta.image,
    born: BORN[id], turned: { ts: BORN[id], native: true } };
}

// ------------------------------------------------------------------ who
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

async function show(addr) {
  S.owner = addr;
  S.banner = [];
  S.collage = [];
  const url = new URL(location.href);
  if (addr && addr !== S.me) url.searchParams.set("address", addr); else url.searchParams.delete("address");
  history.replaceState(null, "", url);
  $("useMine").hidden = !S.me || addr === S.me;
  if (!addr) {
    $("ownerTitle").textContent = "My Zombies";
    $("zSub").textContent = "Connect your wallet or look up a wallet to see its Zombies.";
    $("zGrid").innerHTML = ""; $("zStats").hidden = true; $("banner").hidden = true; $("zTools").hidden = true; $("zView").hidden = true;
    return;
  }
  S.ownerName = short(addr);
  const mine = addr === S.me;
  $("ownerTitle").textContent = mine ? "My Zombies" : `Zombies of ${short(addr)}`;
  displayName(addr).then((n) => {
    if (!n || S.owner !== addr) return;
    S.ownerName = n;
    $("ownerTitle").textContent = mine ? `My Zombies · ${n}` : `Zombies of ${n}`;
    redrawBanner();
    redrawCollage();
  });
  $("zSub").textContent = "Loading Zombies from Base…";
  $("zGrid").innerHTML = "";
  $("zView").hidden = false; // the size switch and filter work while the cards load
  setFilter("all");
  countChain();
  const n = Number(await pub.readContract({ address: CONFIG.ZOMBIES, abi: zombiesAbi, functionName: "balanceOf", args: [addr] }));
  const ids = n === 0 ? [] : (await pub.multicall({
    contracts: Array.from({ length: n }, (_, i) => ({ address: CONFIG.ZOMBIES, abi: zombiesAbi, functionName: "tokenOfOwnerByIndex", args: [addr, BigInt(i)] })),
    allowFailure: false,
  })).map(Number).sort((a, b) => a - b);
  if (S.owner !== addr) return;
  // placeholders first, then fill each card as its art arrives
  S.zombies = ids.map((id) => ({ id, loading: true }));
  renderGrid();
  await Promise.all(ids.map(async (id, i) => {
    try { S.zombies[i] = await loadZombie(id); }
    catch (e) { console.warn("zombie", id, e); S.zombies[i] = { id, failed: true, name: `Zombie ${id}`, traits: [] }; }
    if (S.owner === addr) { renderCard(S.zombies[i]); countChain(); }
  }));
  if (S.owner !== addr) return;
  // fully onchain ones first (portal, then born onchain), then the ones still waiting for the portal
  const rank = { portal: 0, onchain: 1, offchain: 2 };
  S.zombies.sort((x, y) => (rank[x.kind] ?? 3) - (rank[y.kind] ?? 3) || x.original - y.original);
  summary();
  S.banner = BANNER_ON ? autoPick() : [];
  renderGrid();
  $("banner").hidden = !BANNER_ON || S.zombies.length === 0;
  $("zTools").hidden = S.zombies.length === 0;
  $("zView").hidden = S.zombies.length === 0;
  redrawBanner();
  redrawCollage();
}

function summary() {
  const z = S.zombies, onchain = z.filter((x) => x.kind === "portal" || x.kind === "onchain").length;
  const off = z.filter((x) => x.kind === "offchain").length, glitched = z.filter((x) => x.glitch).length;
  $("zSub").innerHTML = z.length === 0 ? "This wallet doesn't hold any Zombies."
    : `${z.length} Zombie${z.length > 1 ? "s" : ""} in this wallet.` +
      (off ? ` <a href="../zombie-portal/">${off} can still go through the portal →</a>` : " Every one of them is fully onchain. 🧟");
  $("zStats").hidden = z.length === 0;
  $("zStats").innerHTML = [
    [z.length, "Zombies"], [onchain, "Fully onchain"], [off, "Ready for the portal"], [glitched, "Glitched"],
  ].map(([n, l]) => `<div class="stat"><div class="num">${n}</div><div class="lbl">${l}</div></div>`).join("");
}

// ------------------------------------------------------------------ cards
// fully onchain: went through the portal, or minted onchain (#1118+). Not yet: original offchain art.
const chainOf = (z) => (z.kind === "portal" || z.kind === "onchain" ? "on" : z.kind === "offchain" ? "off" : "");
function tagOf(z) {
  if (z.kind === "portal") return `<span class="ztag ok">Fully onchain${z.glitch ? " · glitched" : ""}</span>`;
  if (z.kind === "onchain") return `<span class="ztag ok">Fully onchain · born onchain</span>`;
  if (z.kind === "offchain") return `<span class="ztag off">Not yet · <a href="../zombie-portal/">portal it</a></span>`;
  return `<span class="ztag">${z.failed ? "Couldn't load" : "Loading…"}</span>`;
}
const DOT_TITLE = { on: "Fully onchain", off: "Not fully onchain yet: send it through the portal" };

function cardHTML(z) {
  const img = z.svg ? svgUrl(z.svg) : z.image || "";
  const picked = S.banner.includes(z.id);
  const ready = !z.loading && !z.failed;
  const chain = chainOf(z);
  return `<div class="ztile mz-tile${picked ? " pick" : ""}" data-id="${z.id}" data-kind="${z.kind || ""}" data-chain="${chain}">
    ${chain ? `<span class="zdot ${chain}" title="${DOT_TITLE[chain]}" aria-label="${DOT_TITLE[chain]}"></span>` : ""}
    <img ${img ? `src="${img}"` : ""} alt="" loading="lazy">
    <div class="zbody"><div class="zname">${esc(z.name || `Zombie ${z.id}`)}</div>${tagOf(z)}
      <div class="mz-actions">
        <button class="btn small-btn" data-act="cert" ${ready ? "" : "disabled"}>Certificate</button>
        ${BANNER_ON ? `<button class="btn ghost small-btn" data-act="banner" ${ready ? "" : "disabled"}>${picked ? "✓ Banner" : "+ Banner"}</button>` : ""}
      </div></div></div>`;
}

function renderGrid() {
  $("zGrid").innerHTML = S.zombies.map(cardHTML).join("");
}
function renderCard(z) {
  const el = $("zGrid").querySelector(`.mz-tile[data-id="${z.id}"]`);
  if (el) el.outerHTML = cardHTML(z);
}

// view size: regular, medium or small cards (remembered on this device)
const SIZES = ["regular", "medium", "small"];
function setSize(size) {
  if (!SIZES.includes(size)) size = "regular";
  SIZES.forEach((x) => $("zGrid").classList.toggle(`size-${x}`, x === size && x !== "regular"));
  $("zSizes").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.size === size));
  try { localStorage.setItem("mz-size", size); } catch {}
}
// filter: all, fully onchain only, or not yet only
function setFilter(f) {
  ["on", "off"].forEach((x) => $("zGrid").classList.toggle(`only-${x}`, x === f));
  $("zFilter").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.filter === f));
}
function countChain() {
  const on = S.zombies.filter((z) => chainOf(z) === "on").length, off = S.zombies.filter((z) => chainOf(z) === "off").length;
  $("fAll").textContent = S.zombies.length; $("fOn").textContent = on; $("fOff").textContent = off;
}
$("zFilter").addEventListener("click", (e) => { const b = e.target.closest("button[data-filter]"); if (b) setFilter(b.dataset.filter); });
$("zSizes").addEventListener("click", (e) => { const b = e.target.closest("button[data-size]"); if (b) setSize(b.dataset.size); });
try { setSize(localStorage.getItem("mz-size")); } catch { setSize("regular"); }

$("zGrid").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const id = Number(btn.closest(".mz-tile").dataset.id);
  const z = S.zombies.find((x) => x.id === id);
  if (btn.dataset.act === "cert") openCert(z);
  if (btn.dataset.act === "banner") {
    if (S.banner.includes(id)) S.banner = S.banner.filter((x) => x !== id);
    else if (S.banner.length < BANNER_MAX) S.banner.push(id);
    else { $("bannerNote").textContent = `The banner fits ${BANNER_MAX} Zombies. Remove one first.`; return; }
    renderCard(z);
    redrawBanner();
  }
});

// ------------------------------------------------------------------ certificate
async function openCert(z) {
  S.cert = z;
  $("certGif").hidden = !isAnimated(z);
  if (!certGifBusy) $("certGif").textContent = "Download certificate (GIF)";
  $("certModal").hidden = false;
  document.body.classList.add("modal-open");
  await drawCertificate($("certCanvas"), z, { holder: S.ownerName, holderAddress: S.owner });
}
const closeCert = () => { $("certModal").hidden = true; document.body.classList.remove("modal-open"); };
$("certClose").onclick = closeCert;
$("certModal").addEventListener("click", (e) => { if (e.target === $("certModal")) closeCert(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("certModal").hidden) closeCert(); });

function download(canvas, name) {
  canvas.toBlob((blob) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, "image/png");
}
const fileSize = (b) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
const fileId = (z) => (z.kind === "portal" ? z.id : z.original);
$("certDl").onclick = () => download($("certCanvas"), `zombie-${fileId(S.cert)}-certificate-of-death.png`);
let certGifBusy = false;
$("certGif").onclick = async () => {
  if (certGifBusy) return;
  certGifBusy = true;
  const btn = $("certGif"), z = S.cert;
  btn.disabled = true;
  try {
    const blob = await makeCertificateGIF(z, (p) => { btn.textContent = `Making the GIF… ${Math.round(p * 100)}%`; });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `zombie-${fileId(z)}-certificate-of-death.gif`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    btn.textContent = `Downloaded · ${fileSize(blob.size)} GIF`;
  } catch (e) {
    console.warn("certificate gif", e);
    btn.textContent = "Couldn't make the GIF. Try again.";
  }
  certGifBusy = false;
  btn.disabled = false;
};
$("artDl").onclick = async () => {
  const c = document.createElement("canvas");
  c.width = c.height = 1300; // 65 px art x 20: every pixel stays a crisp square
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  const img = new Image();
  img.src = S.cert.svg ? svgUrl(S.cert.svg) : S.cert.image;
  await img.decode();
  ctx.drawImage(img, 0, 0, c.width, c.height);
  download(c, `zombie-${fileId(S.cert)}.png`);
};

// ------------------------------------------------------------------ collage maker
const ready = (z) => !z.failed && !z.loading;
function pickHTML(z) {
  const n = S.collage.indexOf(z.id) + 1;
  const img = z.svg ? svgUrl(z.svg) : z.image || "";
  return `<button class="pk${n ? " on" : ""}" data-id="${z.id}" title="${esc(z.name || `Zombie ${z.id}`)}">
    <img src="${img}" alt="" loading="lazy">${n ? `<span class="pk-n">${n}</span>` : ""}${isAnimated(z) ? `<span class="pk-gif">GIF</span>` : ""}</button>`;
}
function renderPicks() { $("pickGrid").innerHTML = S.zombies.filter(ready).map(pickHTML).join(""); }
function markPicks() { // numbers only, so the thumbnails (and their animations) aren't reloaded
  $("pickGrid").querySelectorAll(".pk").forEach((el) => {
    const n = S.collage.indexOf(Number(el.dataset.id)) + 1;
    el.classList.toggle("on", n > 0);
    let b = el.querySelector(".pk-n");
    if (n && !b) { b = document.createElement("span"); b.className = "pk-n"; el.append(b); }
    if (b) { if (n) b.textContent = n; else b.remove(); }
  });
}
// the dashboard is hidden while the maker is open: its animated Zombies would keep the browser busy repainting
let makerScroll = 0;
const openMaker = () => {
  makerScroll = scrollY;
  renderPicks();
  $("collageMaker").hidden = false;
  document.body.classList.add("modal-open", "maker-open");
  redrawCollage();
};
const closeMaker = () => {
  $("collageMaker").hidden = true;
  document.body.classList.remove("modal-open", "maker-open");
  scrollTo(0, makerScroll);
};
$("openCollage").onclick = openMaker;
$("navCollage").onclick = (e) => { if (S.zombies.some(ready)) { e.preventDefault(); openMaker(); } };
$("collageClose").onclick = closeMaker;
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("collageMaker").hidden && $("certModal").hidden) closeMaker(); });
$("pickGrid").addEventListener("click", (e) => {
  const el = e.target.closest(".pk");
  if (!el) return;
  const id = Number(el.dataset.id);
  S.collage = S.collage.includes(id) ? S.collage.filter((x) => x !== id) : [...S.collage, id];
  markPicks();
  redrawCollage();
});
let collageJob = 0, gifBusy = false;
const collagePicks = () => S.collage.map((id) => S.zombies.find((z) => z.id === id)).filter(Boolean);
async function redrawCollage() {
  const picks = collagePicks(), n = picks.length, moving = picks.filter(isAnimated).length;
  const { w, h } = SHAPES[S.shape];
  $("pickCount").textContent = n ? `${n} picked` : "";
  $("collageNote").textContent = !n ? ""
    : `${n} Zombie${n > 1 ? "s" : ""} · PNG ${w}×${h}` + (moving ? ` · ${moving} of them move${moving > 1 ? "" : "s"}, so you can also get a GIF (${w / 2}×${h / 2})` : "");
  $("collageDl").disabled = !n;
  $("collageGif").hidden = !moving;
  $("collageGif").disabled = gifBusy;
  $("collageCanvas").hidden = !n;
  $("collageEmpty").hidden = !!n;
  if (!n) return;
  const job = ++collageJob;
  await drawCollage($("collageCanvas"), picks, { shape: S.shape, holder: S.ownerName, isCurrent: () => job === collageJob });
}
$("collageShapes").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-shape]");
  if (!b) return;
  S.shape = b.dataset.shape;
  $("collageShapes").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  redrawCollage();
});
$("collageAll").onclick = () => { S.collage = S.zombies.filter(ready).map((z) => z.id); markPicks(); redrawCollage(); };
$("collageClear").onclick = () => { S.collage = []; markPicks(); redrawCollage(); };
$("collageDl").onclick = () => download($("collageCanvas"), `zombies-on-base-collage-${S.collage.length}.png`);
$("collageGif").onclick = async () => {
  if (gifBusy) return;
  gifBusy = true;
  $("collageGif").disabled = true;
  const bar = $("gifProgress"), fill = bar.querySelector("i"), label = bar.querySelector("span");
  bar.hidden = false;
  const show = (p) => { fill.style.width = `${Math.round(p * 100)}%`; label.textContent = `Making your GIF… ${Math.round(p * 100)}%${collagePicks().filter(isAnimated).length > 6 ? " · lots of moving Zombies can take a minute or two" : ""}`; };
  show(0);
  try {
    const blob = await makeCollageGIF(collagePicks(), { shape: S.shape, holder: S.ownerName, onProgress: show });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `zombies-on-base-collage-${S.collage.length}.gif`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    label.textContent = `Done · ${fileSize(blob.size)} GIF`;
  } catch (e) {
    console.warn("gif", e);
    label.textContent = "Couldn't make the GIF. Try fewer Zombies.";
  }
  gifBusy = false;
  $("collageGif").disabled = false;
};

// ------------------------------------------------------------------ banner
function autoPick() {
  // onchain ones first (they look the part), then the rest, up to the banner's limit
  const order = [...S.zombies].filter((z) => !z.failed).sort((a, b) => (b.kind !== "offchain") - (a.kind !== "offchain") || (b.glitch - a.glitch));
  return order.slice(0, Math.min(BANNER_MAX, order.length)).map((z) => z.id);
}
let bannerJob = 0;
async function redrawBanner() {
  if (!BANNER_ON || $("banner").hidden) return;
  const { drawBanner } = await import("./banner.js?v=2");
  const job = ++bannerJob;
  const picks = S.banner.map((id) => S.zombies.find((z) => z.id === id)).filter(Boolean);
  $("bannerNote").textContent = picks.length ? `${picks.length} Zombie${picks.length > 1 ? "s" : ""} on your banner.` : "Pick Zombies with + Banner.";
  await drawBanner($("bannerCanvas"), picks, { holder: S.ownerName, total: S.zombies.length, isCurrent: () => job === bannerJob });
}
$("bannerDl").onclick = () => download($("bannerCanvas"), `zombies-on-base-banner-${S.ownerName.replace(/[^a-z0-9.-]/gi, "")}.png`);
$("bannerAuto").onclick = () => { S.banner = autoPick(); renderGrid(); redrawBanner(); };

// ------------------------------------------------------------------ wallet + lookup
const wallet = createWallet({
  chain: { id: CONFIG.chainId, name: CONFIG.chainName, rpc: CONFIG.rpc, explorer: CONFIG.explorer },
  onChange: (addr) => setMe(addr),
});
function setMe(addr) {
  S.me = addr ? getAddress(addr) : null;
  const btn = $("connect");
  btn.textContent = S.me ? short(S.me) : "Connect Wallet";
  btn.classList.toggle("connected", !!S.me);
  btn.title = S.me || "";
  if (S.me) { const m = S.me; displayName(m).then((n) => { if (n && S.me === m) btn.textContent = n; }); }
  if (S.me && !new URLSearchParams(location.search).get("address")) show(S.me);
  else $("useMine").hidden = !S.me || S.owner === S.me;
}
$("connect").addEventListener("click", (e) => wallet.open(e.currentTarget));
$("useMine").onclick = () => { $("who").value = ""; show(S.me); };
$("lookup").addEventListener("submit", async (e) => {
  e.preventDefault();
  const v = $("who").value;
  if (!v.trim()) return;
  $("lookupNote").textContent = "Looking up…";
  try {
    const a = await resolveWho(v);
    $("lookupNote").textContent = `Showing ${short(a)}. Nothing to sign: this page only reads Base.`;
    await show(a);
  } catch (err) {
    $("lookupNote").textContent = err.shortMessage || err.message || String(err);
  }
});

// ------------------------------------------------------------------ boot
(async () => {
  await loadStatic();
  const q = new URLSearchParams(location.search).get("address");
  if (q) { $("who").value = q; $("lookup").requestSubmit(); }
})();

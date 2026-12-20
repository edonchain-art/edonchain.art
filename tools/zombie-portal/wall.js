// The Zombie Portal wall: every Zombies On Base number, #1-#1131, as cards grouped by series in drop order.
// The filters and search show only the matching cards; a series with none left is hidden.
// fully onchain = (through the portal, home from hell, or born onchain). Glitched Zombies show their onchain look.
// The wall picture and the search list come from .github/zombie-portal/build_wall.py (wall.png, data/wall.json).
import { createPublicClient, http, parseAbi, getAddress, base } from "../../assets/vendor/viem-2.21.54.js";
import { CONFIG } from "./config.js?v=11";
import { CONFIG as HELL } from "../hell-portal/config.js?v=5";
import { createWallet } from "../../assets/wallet.js?v=2";
import { displayName } from "../../assets/names.js?v=2";
import { renderSVG, hexToBytes } from "./glitch.js?v=11";
import { hellSVG } from "../hell-portal/render.js?v=1";
import { initPortal, openPortal, portalAccountChanged } from "./portal-pop.js?v=2";

const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString("en-US");
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const svgUrl = (svg) => "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));

const TOTAL = 1131, LAST_OFFCHAIN = 1117, HELL_OFFSET = 2_000_000, COLS = 40;
const NATIVE = "0x274ee9594512e64ba645b8f344b2d2b6e8fe140e"; // ZombieRenderer: #1118-#1131, born onchain
const FEED = "https://zombies-feed.edonchain-art.workers.dev/migrations"; // every portal migration, with g = glitched
const KIND = { ZOMBIE: 0, HELL: 1, NATIVE: 2 };
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
// In the order they were dropped. The Zombies In Hell (made last, for the 215 burned numbers) get their own section;
// the Originals keep the numbers that weren't burned. Filled in once wall.json loads.
const SERIES = [
  { key: "originals", name: "The Originals", ids: span(1, 999), label: "#1–#999" },
  { key: "punks", name: "Zombie Punks", ids: span(1027, 1114) },
  { key: "heroes", name: "Zombie Heroes & Villains", ids: span(1001, 1026) },
  { key: "specials", name: "Specials", ids: [1000, 1115, 1116, 1117] },
  { key: "onchain", name: "Born Fully Onchain", ids: span(1118, 1131) },
  { key: "hell", name: "Zombies In Hell", ids: [], label: "the 215 burned Originals" },
];
const range = (ids) => ids.length === 1 ? `#${ids[0]}` : ids.every((v, i) => !i || v === ids[i - 1] + 1) ? `#${ids[0]}–#${ids.at(-1)}` : ids.map((i) => `#${i}`).join(", ");
const abi = parseAbi([
  "function ownerOf(uint256) view returns (address)",
  "function balanceOf(address) view returns (uint256)",
  "function tokenOfOwnerByIndex(address, uint256) view returns (uint256)",
]);

const rendererAbi = parseAbi([
  "struct Token { address art; uint16 originalId; uint64 mix; uint32 seed; bool animate; uint8 speed; }",
  "function tokenInfo(uint256 tokenId) view returns (Token t, bytes art, bytes traits)",
]);
const nativeAbi = parseAbi(["function tokenSVG(uint256 tokenId) view returns (string)"]);
const pub = createPublicClient({ chain: base, transport: http(CONFIG.rpc, { timeout: 60_000 }), batch: { multicall: { batchSize: 16_384 } } });
const S = { el: new Map(), wall: [], on: new Set(), glitch: new Set(), glitchArt: new Map(), mine: new Set(), account: null, filter: "all", modalId: null, loaded: false };

// The token that holds number #id today, and whether it's fully onchain.
function tokenOf(id) {
  const [, kind, , , hellId] = S.wall[id - 1];
  if (kind === KIND.NATIVE) return { contract: CONFIG.ZOMBIES, token: id, on: true };
  if (kind === KIND.HELL) return S.on.has(id) ? { contract: CONFIG.ZOMBIES, token: HELL_OFFSET + id, on: true } : { contract: HELL.HELL, token: hellId, on: false, hell: true };
  return S.on.has(id) ? { contract: CONFIG.ZOMBIES, token: CONFIG.ID_OFFSET + id, on: true } : { contract: CONFIG.ZOMBIES, token: id, on: false };
}

// ------------------------------------------------------------------ the wall
const card = (id) => {
  const [, kind, name] = S.wall[id - 1], k = id - 1;
  return `<button class="zc" data-id="${id}" data-kind="${kind}" aria-label="${esc(name)}">
    <i class="art" style="--c:${k % COLS};--r:${Math.floor(k / COLS)}"></i>
    <b class="zn">${esc(name)}</b><span class="zt"></span></button>`;
};

function buildWall() {
  const hell = new Set(S.wall.filter((w) => w[1] === KIND.HELL).map((w) => w[0]));
  SERIES[0].ids = SERIES[0].ids.filter((id) => !hell.has(id));
  SERIES.at(-1).ids = [...hell];
  $("jump").innerHTML = SERIES.map((s) => `<a class="chip" href="#s-${s.key}">${esc(s.name)}</a>`).join("");
  $("series").innerHTML = SERIES.map((s) => `<section class="series" id="s-${s.key}">
    <header><h2>${esc(s.name)}</h2><span class="muted small">${s.label || range(s.ids)} · <span class="sc"></span></span><a class="totop" href="#browse" title="Back to the search and series buttons">↑ Top</a></header>
    <div class="cards">${s.ids.map(card).join("")}</div></section>`).join("");
  $("series").querySelectorAll(".zc").forEach((el) => S.el.set(Number(el.dataset.id), el));
  $("series").addEventListener("click", (e) => {
    const p = e.target.closest(".zc");
    if (p) openModal(Number(p.dataset.id));
  });
}

function paint() {
  for (const [id, kind] of S.wall) {
    const el = S.el.get(id), on = S.on.has(id), g = on && S.glitchArt.has(id);
    el.classList.toggle("on", on);
    el.classList.toggle("g", g);
    if (g && !el.style.getPropertyValue("--img")) el.style.setProperty("--img", `url("${S.glitchArt.get(id)}")`);
    const t = el.lastElementChild;
    t.textContent = kind === KIND.NATIVE ? "Born onchain" : on ? "Fully onchain" : kind === KIND.HELL ? "In Hell" : "Not fully onchain";
    t.className = "zt" + (on ? " on" : kind === KIND.HELL ? " hell" : "");
  }
  for (const s of SERIES) {
    const n = s.ids.filter((id) => S.on.has(id)).length;
    $(`s-${s.key}`).querySelector(".sc").textContent = `${fmt(n)} of ${fmt(s.ids.length)} fully onchain`;
  }
  renderYours();
  const n = S.on.size;
  $("bar").style.width = `${(n / TOTAL) * 100}%`;
  $("count").textContent = `${fmt(n)} of ${fmt(TOTAL)} Zombies fully onchain`;
}

// ------------------------------------------------------------------ your Zombies, at the top once a wallet is connected
// Waiting first (can go through the portal), then Zombies In Hell still in hell, then the ones already fully onchain.
function renderYours() {
  const box = $("yours");
  box.hidden = !S.account;
  if (!S.account) return;
  if (!S.mineLoaded) { $("yoursNote").textContent = "Loading your Zombies…"; $("yoursCards").innerHTML = ""; return; }
  const ids = [...S.mine].sort((a, b) => a - b);
  const state = (id) => S.on.has(id) ? 2 : S.wall[id - 1][1] === KIND.HELL ? 1 : 0;
  ids.sort((a, b) => state(a) - state(b) || a - b);
  const wait = ids.filter((id) => state(id) === 0).length, hell = ids.filter((id) => state(id) === 1).length, done = ids.length - wait - hell;
  $("yoursNote").textContent = !ids.length ? "No Zombies On Base in this wallet." :
    [wait && `${fmt(wait)} waiting to go fully onchain`, hell && `${fmt(hell)} in hell`, done && `${fmt(done)} already fully onchain`].filter(Boolean).join(". ") + ".";
  $("yoursLab").hidden = !wait;
  $("yoursLab").textContent = wait > 1 ? `Send ${fmt(wait)} through the portal` : "Open the Portal Lab";
  $("yoursCards").innerHTML = ids.map((id) => {
    const [, kind, name] = S.wall[id - 1], k = id - 1, st = state(id);
    const g = st === 2 && S.glitchArt.has(id);
    const tag = kind === KIND.NATIVE ? "Born onchain" : st === 2 ? "Fully onchain" : st === 1 ? "In Hell" : "Not fully onchain";
    const act = st === 0 ? `<button type="button" class="btn" data-portal="${id}">Transition Fully Onchain</button>` :
      st === 1 ? `<a class="btn" href="../hell-portal/#yours">Send home</a>` : `<a class="btn ghost" href="https://opensea.io/item/base/${CONFIG.ZOMBIES}/${kind === KIND.NATIVE ? id : kind === KIND.HELL ? HELL_OFFSET + id : CONFIG.ID_OFFSET + id}" target="_blank" rel="noopener">OpenSea ↗</a>`;
    return `<div class="zc${st === 2 ? " on" : ""}${g ? " g" : ""}" data-id="${id}"${g ? ` style="--img:url('${S.glitchArt.get(id)}')"` : ""}>
      <i class="art" style="--c:${k % COLS};--r:${Math.floor(k / COLS)}"></i>
      <b class="zn">${esc(name)}</b><span class="zt${st === 2 ? " on" : st === 1 ? " hell" : ""}">${tag}</span>${act}</div>`;
  }).join("");
}

// Which numbers are fully onchain: through the portal (#1,000,000 + N exists), home from hell (#2,000,000 + N), or born onchain.
async function refresh() {
  const portal = S.wall.filter((w) => w[1] === KIND.ZOMBIE).map((w) => w[0]);
  const hell = S.wall.filter((w) => w[1] === KIND.HELL).map((w) => w[0]);
  const calls = [...portal.map((id) => CONFIG.ID_OFFSET + id), ...hell.map((id) => HELL_OFFSET + id)]
    .map((t) => ({ address: CONFIG.ZOMBIES, abi, functionName: "ownerOf", args: [BigInt(t)] }));
  const res = await pub.multicall({ contracts: calls, allowFailure: true });
  const on = new Set(S.wall.filter((w) => w[1] === KIND.NATIVE).map((w) => w[0]));
  [...portal, ...hell].forEach((id, i) => { if (res[i].status === "success") on.add(id); });
  S.on = on;
  S.loaded = true;
  paint();
  applyFilter();
}

/** The Zombie as it is onchain after the portal: art and glitch recipe from the renderer, drawn here exactly like the renderer does. */
const portalCache = new Map();
function portalSVG(id) {
  if (!portalCache.has(id)) portalCache.set(id, pub.readContract({ address: CONFIG.RENDERER, abi: rendererAbi, functionName: "tokenInfo", args: [BigInt(CONFIG.ID_OFFSET + id)] })
    .then(([t, art]) => ({ glitch: t.mix !== 0n, svg: renderSVG(hexToBytes(art), t.mix, t.seed, t.animate, t.speed || 4) }))
    .catch((e) => { portalCache.delete(id); throw e; }));
  return portalCache.get(id);
}

// Zombies that came out of the portal glitched (from the #zombiefeed list), drawn from Base for the wall.
async function loadGlitches() {
  try {
    const list = await fetch(FEED).then((r) => r.json()).then((j) => j.migrations || []);
    S.glitch = new Set(list.filter((m) => m.g).map((m) => Number(m.o)));
    await Promise.all([...S.glitch].map((id) => portalSVG(id).then((z) => { if (z.glitch) S.glitchArt.set(id, svgUrl(z.svg)); }).catch(() => {})));
    if (S.loaded) paint();
  } catch (e) { console.warn("glitch list:", e.message); }
}

// ------------------------------------------------------------------ search and filters
function traitMatch(attr, q) {
  const a = attr.toLowerCase(), i = a.indexOf(": ");
  const name = i < 0 ? "" : a.slice(0, i), value = i < 0 ? a : a.slice(i + 2);
  return a.startsWith(q) || (name && name.startsWith(q)) || value.startsWith(q) || value.split(/[\s-]+/).some((w) => w.startsWith(q));
}

function applyFilter() {
  const q = $("search").value.trim().toLowerCase().replace(/^#/, "");
  const f = S.filter, byNumber = /^\d+$/.test(q);
  document.querySelectorAll(".zc.hit").forEach((el) => el.classList.remove("hit"));
  const filtering = (q && !byNumber) || f !== "all";
  let hits = 0;
  for (const [id, kind, name, attrs] of S.wall) {
    let m = true;
    if (filtering) {
      const on = S.on.has(id);
      const okF = f === "all" || (f === "on" ? on : f === "off" ? !on : f === "hell" ? kind === KIND.HELL : S.mine.has(id));
      const okQ = !q || byNumber || name.toLowerCase().includes(q) || attrs.some((a) => traitMatch(a, q)) ||
        (on && "fully onchain".startsWith(q)) || (kind === KIND.HELL && q.length > 2 && "in hell".includes(q));
      m = okF && okQ;
    }
    if (m) hits++;
    S.el.get(id).hidden = !m;
  }
  for (const s of SERIES) {
    const sec = $(`s-${s.key}`), any = s.ids.some((id) => !S.el.get(id).hidden);
    sec.hidden = !any;
    $("jump").querySelector(`[href="#s-${s.key}"]`).hidden = !any;
  }
  const note = $("searchNote");
  if (byNumber) {
    const id = Number(q);
    if (id >= 1 && id <= TOTAL) {
      S.el.get(id).classList.add("hit");
      note.textContent = `${S.wall[id - 1][2]}: ${S.on.has(id) ? "fully onchain" : "not fully onchain yet"}. Press Enter to open it.`;
    } else note.textContent = `Zombies On Base go from #1 to #${TOTAL}.`;
  } else note.textContent = filtering ? (hits ? `${fmt(hits)} Zombie${hits === 1 ? "" : "s"} match.` : "No Zombies match.") : "";
}

// ------------------------------------------------------------------ popup
let fire;
async function artOf(id) {
  const [, kind, , , hellId] = S.wall[id - 1];
  if (kind === KIND.NATIVE) return svgUrl(await pub.readContract({ address: NATIVE, abi: nativeAbi, functionName: "tokenSVG", args: [BigInt(id)] }));
  if (S.on.has(id) && kind === KIND.ZOMBIE) return svgUrl((await portalSVG(id)).svg);
  if (kind === KIND.HELL) {
    fire ??= fetch("../hell-portal/data/fire.hex").then((r) => r.text()).then((t) => t.trim());
    const d = await fetch(`../hell-portal/data/${hellId}.json`).then((r) => r.json());
    return svgUrl(hellSVG(await fire, d.art));
  }
  const d = await fetch(`data/${id}.json`).then((r) => r.json());
  return svgUrl(renderSVG(hexToBytes(d.art)));
}

async function openModal(id) {
  S.modalId = id;
  const [, kind, name, attrs] = S.wall[id - 1];
  const t = tokenOf(id);
  $("mName").textContent = name;
  $("mStatus").textContent = t.on ? (kind === KIND.NATIVE ? "Born onchain" : kind === KIND.HELL ? "Home from hell, fully onchain" : "Fully onchain") :
    kind === KIND.HELL ? "In Hell, not home yet" : "Not fully onchain yet";
  $("mStatus").className = t.on ? "on" : "";
  $("mState").textContent = t.on ? "Fully onchain on Base" : kind === KIND.HELL ? "Zombies In Hell" : "Art offchain today";
  $("mState").className = "m-state" + (t.on ? " on" : "");
  $("mToken").textContent = t.hell ? `Zombies In Hell #${t.token}` : `#${fmt(t.token)}`;
  $("mOwner").textContent = "…";
  $("mOS").href = `https://opensea.io/item/base/${t.contract}/${t.token}`;
  $("mTraits").innerHTML = [...attrs, ...(S.glitch.has(id) && t.on ? ["Glitch: Yes"] : [])].map((a) => {
    const i = a.indexOf(": ");
    return `<li><button type="button" data-q="${esc(a.slice(i + 2))}" title="Show every Zombie with ${esc(a.slice(i + 2))}"><span>${esc(a.slice(0, i))}:</span> ${esc(a.slice(i + 2))}</button></li>`;
  }).join("");
  $("mPortal").hidden = $("mHell").hidden = true;
  $("mNote").textContent = kind === KIND.HELL && !t.on ? `Zombie #${id} was burned to make the Artifacts, Heroes and Villains. This Zombie In Hell takes its number once it goes home through the Hell Portal.` : "";
  $("mImg").removeAttribute("src");
  if (!$("modal").open) $("modal").showModal();

  artOf(id).then((src) => { if (S.modalId === id) $("mImg").src = src; }).catch((e) => console.warn("art:", e.message));
  try {
    const owner = getAddress(await pub.readContract({ address: t.contract, abi, functionName: "ownerOf", args: [BigInt(t.token)] }));
    if (S.modalId !== id) return;
    const you = S.account && owner === S.account;
    $("mOwner").innerHTML = `<a href="${CONFIG.explorer}/address/${owner}" target="_blank" rel="noopener">${you ? "You" : short(owner)}</a>`;
    if (!you) displayName(owner).then((n) => { if (n && S.modalId === id) $("mOwner").querySelector("a").textContent = n; });
    if (you && !t.on && kind === KIND.ZOMBIE) $("mPortal").hidden = false;
    if (you && t.hell) $("mHell").hidden = false;
  } catch { if (S.modalId === id) $("mOwner").textContent = "—"; }
}

// ------------------------------------------------------------------ wallet
const wallet = createWallet({
  chain: { id: CONFIG.chainId, name: CONFIG.chainName, rpc: CONFIG.rpc, explorer: CONFIG.explorer },
  onChange: (addr) => setAccount(addr),
});

// The connected wallet's Zombies, as wall numbers: Zombies On Base tokens and Zombies In Hell that haven't gone home.
async function holdings(who, contract) {
  const n = await pub.readContract({ address: contract, abi, functionName: "balanceOf", args: [who] });
  if (!n) return [];
  const ids = await pub.multicall({ allowFailure: false, contracts: Array.from({ length: Number(n) }, (_, i) =>
    ({ address: contract, abi, functionName: "tokenOfOwnerByIndex", args: [who, BigInt(i)] })) });
  return ids.map(Number);
}

async function setAccount(addr) {
  S.account = addr ? getAddress(addr) : null;
  portalAccountChanged();
  const btn = $("connect");
  btn.textContent = S.account ? short(S.account) : "Connect Wallet";
  btn.classList.toggle("connected", !!S.account);
  S.mine = new Set();
  S.mineLoaded = false;
  $("fMine").hidden = !S.account;
  renderYours();
  if (!S.account) { if (S.filter === "mine") setFilter("all"); return; }
  const who = S.account;
  displayName(who).then((n) => { if (n && S.account === who) btn.textContent = n; });
  // Zombies In Hell can't be listed by owner, so check who holds each one still in hell
  const inHell = S.wall.filter((w) => w[1] === KIND.HELL && !S.on.has(w[0]));
  const [zs, hs] = await Promise.all([
    holdings(who, CONFIG.ZOMBIES).catch((e) => { console.warn("zombies:", e.message); return []; }),
    pub.multicall({ allowFailure: true, contracts: inHell.map((w) => ({ address: HELL.HELL, abi, functionName: "ownerOf", args: [BigInt(w[4])] })) })
      .then((r) => inHell.filter((w, i) => r[i].status === "success" && getAddress(r[i].result) === who).map((w) => w[0]))
      .catch((e) => { console.warn("hell:", e.message); return []; }),
  ]);
  if (S.account !== who) return;
  for (const t of zs) S.mine.add(t > HELL_OFFSET ? t - HELL_OFFSET : t > CONFIG.ID_OFFSET ? t - CONFIG.ID_OFFSET : t);
  for (const id of hs) S.mine.add(id);
  $("fMine").textContent = `Yours (${S.mine.size})`;
  S.mineLoaded = true;
  renderYours();
  if (S.filter === "mine") applyFilter();
  if ($("modal").open) openModal(S.modalId);
}

// ------------------------------------------------------------------ boot
function setFilter(f) {
  S.filter = f;
  document.querySelectorAll(".filters .chip").forEach((c) => c.classList.toggle("on", c.dataset.f === f));
  applyFilter();
}
$("yoursCards").addEventListener("click", (e) => {
  const go = e.target.closest("[data-portal]");
  if (go) return openPortal(Number(go.dataset.portal));
  const c = e.target.closest(".zc");
  if (c && !e.target.closest("a")) openModal(Number(c.dataset.id));
});
document.querySelectorAll(".filters .chip").forEach((b) => (b.onclick = () => setFilter(b.dataset.f)));
$("connect").addEventListener("click", (e) => wallet.open(e.currentTarget));
$("mPortal").onclick = () => { const id = S.modalId; $("modal").close(); openPortal(id); };
initPortal({
  pub, wallet, getAccount: () => S.account,
  // after a Zombie goes through: the wall and Your Zombies pick it up from Base
  onDone: () => { refresh().catch(() => {}); if (S.account) setTimeout(() => setAccount(S.account), 4000); },
});
$("mClose").onclick = () => $("modal").close();
$("modal").addEventListener("click", (e) => { if (e.target === $("modal")) $("modal").close(); });
$("mTraits").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-q]");
  if (!b) return;
  $("modal").close();
  $("search").value = b.dataset.q;
  syncClear();
  applyFilter();
});
const syncClear = () => ($("searchClear").hidden = !$("search").value);
$("search").addEventListener("input", () => { syncClear(); applyFilter(); });
$("searchClear").onclick = () => { $("search").value = ""; syncClear(); applyFilter(); $("search").focus(); };
$("searchForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("search").value.trim().replace(/^#/, "");
  if (/^\d+$/.test(q) && +q >= 1 && +q <= TOTAL) {
    const el = S.el.get(+q);
    if (!el.hidden) el.scrollIntoView({ behavior: "smooth", block: "center" });
    openModal(+q);
  }
});
if (matchMedia("(max-width: 700px)").matches) $("search").placeholder = "Search # or trait (e.g. 420, Skeleton)";
const link = (a, label) => `${label} <a href="${CONFIG.explorer}/address/${a}" target="_blank" rel="noopener">${short(a)}</a>`;
$("contracts").innerHTML = [link(CONFIG.ZOMBIES, "Zombies On Base"), link(CONFIG.PORTAL, "Zombie Portal"), link(HELL.PORTAL, "Hell Portal")].join(" · ");

// Zoom: card size on desktop, cards per row on phones.
const ZOOM_PX = [72, 96, 130, 170, 220];
const ZOOM_COLS = [6, 4, 3, 2, 2];
let zoom = Math.min(ZOOM_PX.length - 1, Math.max(0, Number(localStorage.getItem("zombieCardZoom") ?? 2) || 0));
function setZoom(z) {
  zoom = Math.min(ZOOM_PX.length - 1, Math.max(0, z));
  const c = $("series"), phone = matchMedia("(max-width: 700px)").matches;
  // phones: a whole number of pixels per card from the width, so the art never shows a sliver of its neighbor in the sheet
  const GAP = 8, cols = ZOOM_COLS[zoom];
  c.style.setProperty("--card", (phone ? Math.floor((c.clientWidth - GAP * (cols - 1)) / cols) - 4 : ZOOM_PX[zoom]) + "px");
  c.style.setProperty("--cols", ZOOM_COLS[zoom]);
  c.classList.toggle("tiny", zoom === 0);
  // your Zombies: 3 per row on phones (inside the box's border and padding), 130px cards on desktop
  const y = $("yoursCards");
  y.style.setProperty("--cols", 3);
  y.style.setProperty("--card", (phone ? Math.floor((c.clientWidth - 40 - GAP * 2) / 3) - 4 : 130) + "px");
  $("zoomOut").disabled = zoom === 0;
  $("zoomIn").disabled = zoom === ZOOM_PX.length - 1;
  localStorage.setItem("zombieCardZoom", zoom);
}
$("zoomIn").onclick = () => setZoom(zoom + 1);
$("zoomOut").onclick = () => setZoom(zoom - 1);
setZoom(zoom);
addEventListener("resize", () => setZoom(zoom));

(async () => {
  S.wall = await fetch("data/wall.json?v=1").then((r) => r.json());
  buildWall();
  if (location.hash.startsWith("#s-")) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant" });
  const q0 = new URLSearchParams(location.search).get("q");
  if (q0) { $("search").value = q0.slice(0, 60); syncClear(); applyFilter(); }
  loadGlitches();
  try { await refresh(); } catch (e) { console.error(e); $("count").textContent = "Couldn't reach Base."; }
  // localhost only: ?as=0x... shows the wall as that wallet (read-only), to test "Yours" without connecting
  const as = new URLSearchParams(location.search).get("as");
  if (as && ["localhost", "127.0.0.1"].includes(location.hostname)) setAccount(as);
  else wallet.restore().catch(() => {});
  setInterval(() => { if (!document.hidden) refresh().catch(() => {}); }, 60_000);
})();

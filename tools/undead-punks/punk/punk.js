// A page per Undead Punk: art, attributes, status and the full onchain history, read live.
import { createPublicClient, http, parseAbi, getAddress, formatEther } from "../../../assets/vendor/viem-2.21.54.js";
import { CONFIG } from "../config.js?v=4";
import { loadWakes, talkUrl, uriToFile, registryAbi } from "../agents.js?v=5";
import { partsOf } from "../persona.js?v=2";
import { readAccount } from "../account.js?v=2";
import { nameOf } from "../nicknames.js?v=1";
import { xPostUrl } from "../share.js?v=2";
import { displayName } from "../../../assets/names.js?v=2";
import { punkSVG, svgUrl, decodeTraits } from "../render.js?v=3";

const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString("en-US");
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const ZERO = "0x0000000000000000000000000000000000000000";
const SCOUT = "https://base.blockscout.com/api/v2";
const WETH = "0x4200000000000000000000000000000000000006";
const pub = createPublicClient({ transport: http(CONFIG.rpc) });
const abi = parseAbi(["function ownerOf(uint256) view returns (address)"]);
const rabi = parseAbi(["function causeOf(uint256 tokenId) view returns (string)"]);

// The page lives at punk/<N>/, so the number comes from the address (or ?id= on the local preview).
const U = "../../"; // the Undead Punks folder, seen from punk/<N>/
const id = Math.min(CONFIG.TOTAL, Math.max(1, Number(location.pathname.match(/\/punk\/(\d+)\/?/)?.[1]) || 1));
const newId = CONFIG.OFFSET + id;
$("crumbId").textContent = id;
$("prev").href = `../${id === 1 ? CONFIG.TOTAL : id - 1}/`;
$("next").href = `../${id === CONFIG.TOTAL ? 1 : id + 1}/`;
$("pname").textContent = `Undead Punk ${id}`;
$("png").href = `${U}png/${id}.png`; $("png").download = `undead-punk-${id}.png`;
$("gif").href = `${U}gif/${id}.gif`; $("gif").download = `undead-punk-${id}.gif`;
fetch(`${U}gif/still.json`).then((r) => r.json()).then((s) => ($("gif").hidden = s.includes(id))).catch(() => {});

// names: show the short address first, swap in ENS / Basename when it resolves
const nameEls = new Map();
function who(addr) {
  if (!addr || addr === ZERO) return `<span class="muted">—</span>`;
  const a = getAddress(addr);
  const k = a.toLowerCase();
  if (k === CONFIG.PORTAL.toLowerCase()) return `<a href="${CONFIG.explorer}/address/${a}" target="_blank" rel="noopener">Portal</a>`;
  if (!nameEls.has(k)) nameEls.set(k, displayName(a).catch(() => null));
  return `<a data-name="${k}" href="${CONFIG.explorer}/address/${a}" target="_blank" rel="noopener">${short(a)}</a>`;
}
function fillNames(root = document) {
  root.querySelectorAll("a[data-name]").forEach((el) => nameEls.get(el.dataset.name)?.then((n) => n && (el.textContent = n)));
}

// ---------------- art + attributes (data shipped with the site)
const [index, d] = await Promise.all([fetch(`${U}data/index.json`).then((r) => r.json()), fetch(`${U}data/${id}.json`).then((r) => r.json())]);
const counts = new Map();
for (const [, , attrs] of index) for (const a of attrs) counts.set(a, (counts.get(a) || 0) + 1);
const t = decodeTraits(d.traits).attrs;
const val = (k) => t.find(([x]) => x === k)?.[1];
const type = val("Type"), cnt = val("Count");
$("sub").innerHTML = `one of ${fmt(counts.get(`Type: ${type}`))} <a href="${U}?q=${encodeURIComponent(type)}">${esc(type)}</a> Undead Punks.`;
if (cnt !== undefined)
  $("countLine").textContent = `This punk has ${cnt} attribute${cnt === "1" ? "" : "s"}, one of ${fmt(counts.get(`Count: ${cnt}`))} with that many.`;
$("attrs").innerHTML = t.filter(([k]) => k !== "Count").map(([k, v]) => {
  const n = counts.get(`${k}: ${v}`) || 0;
  return `<div class="attr"><div class="k">${esc(k)}</div><div class="v"><a href="${U}?q=${encodeURIComponent(v)}">${esc(v)}</a></div>` +
    `<div class="n">${fmt(n)} punks have this · ${(n / CONFIG.TOTAL * 100).toFixed(1)}%</div></div>`;
}).join("");

// ---------------- status (read from Base)
let claimed = false, owner = null;
try { owner = await pub.readContract({ address: CONFIG.UNDEAD, abi, functionName: "ownerOf", args: [BigInt(newId)] }); claimed = true; }
catch { try { owner = await pub.readContract({ address: CONFIG.UNDEAD, abi, functionName: "ownerOf", args: [BigInt(id)] }); } catch {} }
const tokenId = claimed ? newId : id;
const bg = claimed ? null : "eceff1";
$("band").style.background = claimed ? `#${"638596"}` : "#eceff1";
$("art").src = svgUrl(punkSVG(d.art, bg));
$("art").alt = `Undead Punk #${id}`;
$("status").textContent = claimed ? "Claimed fully onchain" : "Not claimed yet";
$("status").className = claimed ? "on" : "";
$("token").textContent = claimed ? `#${fmt(newId)} (fully onchain)` : `#${id} (old token)`;
$("owner").innerHTML = owner ? who(owner) : "—";
$("os").href = CONFIG.opensea(tokenId);
$("scan").href = `${CONFIG.explorer}/nft/${CONFIG.UNDEAD}/${tokenId}`;
$("claimBtn").hidden = claimed;
const X = { id, claimed, nick: "", cause: "", awake: false }; // filled in as each part loads
$("xpost").href = xPostUrl(X);
$("xpost").onclick = (e) => { e.currentTarget.href = xPostUrl(X); };
if (claimed) nameOf(pub, id).then((n) => { if (n) X.nick = n; if (n) $("pname").textContent = `Undead Punk ${id} · ${n}`; }).catch((e) => console.warn("name:", e.message));
fillNames();
if (claimed) pub.readContract({ address: CONFIG.RENDERER, abi: rabi, functionName: "causeOf", args: [BigInt(newId)] })
  .then((c) => { X.cause = c; $("cause").textContent = c; $("causeRow").hidden = false; }).catch(() => {});

// ---------------- AI agent (who woke it and when; null = asleep, or the list couldn't be read)
const wake = claimed ? await loadWakes().then((m) => m.get(id) || null).catch((e) => { console.warn("agent:", e.message); return null; }) : null;
if (wake) {
  X.awake = true;
  $("agent").textContent = `Awake, #${fmt(wake.agent)}`;
  $("agentRow").hidden = false;
  $("talk").href = talkUrl(id);
  $("talk").hidden = false;
  readAccount(pub, id).then((a) => {
    const eth = Number(a.wei / 10n ** 9n) / 1e9;
    $("wallet").innerHTML = `<a href="${CONFIG.explorer}/address/${a.address}" target="_blank" rel="noopener">${short(a.address)}</a> · ` +
      (a.ready || a.wei ? `${eth.toLocaleString("en-US", { maximumFractionDigits: 6 })} ETH` : "not created yet");
    $("walletRow").hidden = false;
  }).catch((e) => console.warn("wallet:", e.message));
  pub.readContract({ address: CONFIG.REGISTRY, abi: registryAbi, functionName: "tokenURI", args: [BigInt(wake.agent)] }).then((uri) => {
    const f = uriToFile(uri);
    if (!f) return;
    const p = partsOf(f);
    $("persona").innerHTML = (p.tagline ? `<p class="p-tag">${esc(p.tagline)}</p>` : "") + (p.greeting ? `<p class="p-hi">“${esc(p.greeting)}”</p>` : "") +
      (p.backstory ? `<h3>Backstory</h3><p>${esc(p.backstory)}</p>` : "") +
      (p.personalityTraits.length ? `<h3>Personality</h3><div class="p-tags">${p.personalityTraits.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : "") +
      (p.communicationStyle ? `<h3>How it talks</h3><p>${esc(p.communicationStyle)}</p>` : "") +
      (p.quirks.length ? `<h3>Quirks</h3><ul>${p.quirks.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
    $("personaSec").hidden = false;
  }).catch((e) => console.warn("persona:", e.message));
}

// ---------------- history (Blockscout: transfers of the old token #N and the onchain token #1,000,000+N)
async function transfers(tid) {
  const out = [];
  let url = `${SCOUT}/tokens/${CONFIG.UNDEAD}/instances/${tid}/transfers`;
  for (let p = 0; p < 10 && url; p++) {
    const j = await fetch(url).then((r) => r.json());
    out.push(...(j.items || []).map((x) => ({ ...x, tid })));
    url = j.next_page_params ? `${SCOUT}/tokens/${CONFIG.UNDEAD}/instances/${tid}/transfers?${new URLSearchParams(j.next_page_params)}` : null;
  }
  return out;
}
// A sale is any transfer where the receiver paid: ETH sent with the transaction, or WETH sent by the receiver.
async function priceOf(x) {
  const tx = await fetch(`${SCOUT}/transactions/${x.transaction_hash}`).then((r) => r.json());
  let wei = 0n;
  if (tx.value && tx.value !== "0") wei = BigInt(tx.value);
  else {
    const tt = await fetch(`${SCOUT}/transactions/${x.transaction_hash}/token-transfers?type=ERC-20`).then((r) => r.json());
    for (const e of tt.items || [])
      if (e.token?.address_hash?.toLowerCase() === WETH && e.from?.hash?.toLowerCase() === x.to.hash.toLowerCase()) wei += BigInt(e.total?.value || 0);
  }
  return wei;
}

const date = (ts) => new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const txLink = (h) => `<a href="${CONFIG.explorer}/tx/${h}" target="_blank" rel="noopener">${h.slice(0, 8)}…</a>`;
try {
  const all = [...(await transfers(id)), ...(await transfers(newId))];
  all.sort((a, b) => b.block_number - a.block_number || b.log_index - a.log_index);
  const portal = CONFIG.PORTAL.toLowerCase();
  const rows = [];
  for (const x of all) {
    const from = x.from.hash.toLowerCase(), to = x.to.hash.toLowerCase();
    if (x.tid === newId && from === ZERO) continue;          // portal mints the onchain token to itself...
    if (x.tid === id && to === ZERO) continue;               // ...after burning the old one
    if (x.tid === newId && from === portal) { rows.push({ type: "Claimed", cls: "claimed", from: null, to: x.to.hash, x, note: "fully onchain" }); continue; }
    if (x.tid === id && from === ZERO) { rows.push({ type: "Minted", cls: "minted", from: null, to: x.to.hash, x }); continue; }
    rows.push({ type: "Transfer", cls: "", from: x.from.hash, to: x.to.hash, x, sale: true });
  }
  if (wake) {
    const block = await pub.getBlock({ blockNumber: BigInt(wake.block) }).catch(() => null);
    const x = { block_number: wake.block, transaction_hash: wake.tx, timestamp: block && Number(block.timestamp) * 1000 };
    const at = rows.findIndex((r) => r.x.block_number <= wake.block);
    rows.splice(at < 0 ? rows.length : at, 0, { type: "Awakened", cls: "awake", from: null, to: wake.by, x, note: `AI agent #${fmt(wake.agent)}` });
  }
  const render = () => {
    $("hist").innerHTML = rows.length ? rows.map((r) =>
      `<tr><td><span class="tag ${r.cls}">${r.type}</span>${r.note ? `<br><span class="muted small">${r.note}</span>` : ""}</td>` +
      `<td>${r.from ? who(r.from) : ""}</td><td>${who(r.to)}</td>` +
      `<td class="amt">${r.amount || ""}</td><td>${r.x.timestamp ? date(r.x.timestamp) : ""}</td><td class="opt">${txLink(r.x.transaction_hash)}</td></tr>`).join("")
      : `<tr><td colspan="6" class="muted">No history found.</td></tr>`;
    fillNames($("hist"));
  };
  render();
  // look up prices for the plain transfers, a few at a time
  for (const r of rows.filter((r) => r.sale)) {
    try {
      const wei = await priceOf(r.x);
      if (wei > 0n) { r.type = "Sold"; r.cls = "sold"; r.amount = `${Number(formatEther(wei)).toLocaleString("en-US", { maximumFractionDigits: 4 })} ETH`; render(); }
    } catch {}
  }
} catch (e) {
  console.error(e);
  $("hist").innerHTML = `<tr><td colspan="6" class="muted">Couldn't load the history right now.</td></tr>`;
}

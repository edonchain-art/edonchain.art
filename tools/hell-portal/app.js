import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  parseAbi,
  parseEther,
  encodeFunctionData,
  getAddress,
  isAddress,
  namehash,
  mainnet,
} from "../../assets/vendor/viem-2.21.54.js";
import { CONFIG } from "./config.js?v=5";
import { createWallet, walletErrorText } from "../../assets/wallet.js?v=2";
import { displayName } from "../../assets/names.js?v=2";
import { hellSVG, decodeTraits, svgUrl, frameCanvases } from "./render.js?v=1";

// ------------------------------------------------------------------ chain
const hellAbi = parseAbi([
  "function ownerOf(uint256) view returns (address)",
  "function tokensOfOwner(address owner) view returns (uint256[])",
  "function getApproved(uint256) view returns (address)",
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
  "function approve(address to, uint256 tokenId)",
  "function setApprovalForAll(address operator, bool approved)",
]);
const zombiesAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)",
  "function ownerOf(uint256) view returns (address)",
]);
const portalAbi = parseAbi([
  "function owner() view returns (address)",
  "function paused() view returns (bool)",
  "function migratedCount() view returns (uint256)",
  "function merkleRoot() view returns (bytes32)",
  "function migrate(uint256 hellId, uint256 newId, bytes art, bytes traits, bytes32[] proof)",
  "function migrateBatch((uint256 hellId, uint256 newId, bytes art, bytes traits, bytes32[] proof)[] items)",
  "function setPaused(bool p_)",
  "error NotOwner()", "error Paused()", "error BadId()", "error NotHolder()", "error BadProof()", "error Reentrant()",
  "error EmptyBatch()", "error Locked()", "error ZeroAddress()",
]);

const chain = {
  id: CONFIG.chainId,
  name: CONFIG.chainName,
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [CONFIG.rpc] } },
  blockExplorers: { default: { name: "Basescan", url: CONFIG.explorer } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
};
const pub = createPublicClient({ chain, transport: http(CONFIG.rpc, { timeout: 60_000 }) });
const $ = (id) => document.getElementById(id);
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const fmtId = (n) => Number(n).toLocaleString("en-US");
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const GROUP_MAX = 8; // ~1.4M gas each: 8 fit well under Base's 16.7M-per-transaction cap

// ------------------------------------------------------------------ data
let FIRE = "";
let INDEX = { tokens: [], missing: [] }; // [hellId, newId, slot]
const byHell = new Map(), byNew = new Map();
const dataCache = new Map();
async function dataOf(hellId) {
  if (!dataCache.has(hellId)) dataCache.set(hellId, fetch(`data/${hellId}.json`).then((r) => r.json()));
  return dataCache.get(hellId);
}
const nameOf = (slot) => `Zombie In Hell #${slot}`;

// ------------------------------------------------------------------ state
const S = { view: null, account: null, owner: null, status: null, tokens: [], sel: null, picked: new Set(), batch: false, fresh: null, bundle: false };

const wallet = createWallet({
  chain: { id: CONFIG.chainId, name: CONFIG.chainName, rpc: CONFIG.rpc, explorer: CONFIG.explorer },
  onChange: (addr) => setAccount(addr),
});

async function setAccount(addr) {
  S.account = addr ? getAddress(addr) : null;
  S.bundle = false;
  const asked = S.account;
  canBundle().then((ok) => { if (S.account === asked) { S.bundle = ok; updateButtons(); } });
  const btn = $("connect");
  btn.textContent = S.account ? short(S.account) : CONFIG.sim ? "Simulation" : "Connect Wallet";
  btn.classList.toggle("connected", !!S.account);
  if (S.account) {
    const mine = S.account;
    displayName(mine).then((n) => { if (n && S.account === mine) btn.textContent = n; });
  }
  S.sel = null;
  S.view = null; // connecting shows the wallet's own Zombies
  $("useMine").hidden = true;
  $("lookupNote").textContent = "";
  $("send").hidden = true;
  setBatch(false);
  await loadTokens();
  updateAdmin();
}

async function send({ to, data }) {
  if (!S.account) throw new Error("Connect a wallet first.");
  if (CONFIG.sim) {
    await pub.request({ method: "anvil_impersonateAccount", params: [S.account] });
    return pub.request({ method: "eth_sendTransaction", params: [{ from: S.account, to, data }] });
  }
  await wallet.ensureChain();
  const wc = createWalletClient({ chain, transport: custom(wallet.provider) });
  return wc.sendTransaction({ account: S.account, to, data });
}

/** EIP-5792: can the wallet approve + send in one confirmation? (MetaMask smart accounts / EIP-7702 wallets) */
async function canBundle() {
  if (CONFIG.sim || !S.account || !wallet.provider) return false;
  try {
    const hex = "0x" + CONFIG.chainId.toString(16);
    const caps = await Promise.race([
      wallet.provider.request({ method: "wallet_getCapabilities", params: [S.account, [hex]] }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("no answer")), 2500)),
    ]);
    const c = caps?.[hex] || caps?.[CONFIG.chainId] || caps?.[String(CONFIG.chainId)];
    return c?.atomic?.status === "supported" || c?.atomicBatch?.supported === true;
  } catch {
    return false;
  }
}

async function sendBundleAndWait(calls, out, label) {
  await wallet.ensureChain();
  out.className = "note";
  out.textContent = `${label}: confirm in your wallet (one confirmation)…`;
  const res = await wallet.provider.request({
    method: "wallet_sendCalls",
    params: [{
      version: "2.0.0", chainId: "0x" + CONFIG.chainId.toString(16), from: S.account, atomicRequired: true,
      calls: calls.map(({ to, data }) => ({ to, data, value: "0x0" })),
    }],
  });
  const id = typeof res === "string" ? res : res?.id;
  out.textContent = `${label}: waiting for Base…`;
  for (let k = 0; k < 400; k++) {
    const st = await wallet.provider.request({ method: "wallet_getCallsStatus", params: [id] });
    const code = st?.status;
    if (code === 200 || code === "CONFIRMED") {
      const hash = st.receipts?.[st.receipts.length - 1]?.transactionHash;
      if (!hash) throw new Error(`${label}: the wallet didn't return a transaction.`);
      const rc = await pub.waitForTransactionReceipt({ hash });
      if (rc.status !== "success") throw new Error(`${label} failed onchain (${short(hash)}).`);
      return rc;
    }
    if (typeof code === "number" && code >= 400) throw new Error(`${label} failed or was cancelled in the wallet. Nothing happened to your Zombie.`);
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`${label}: still waiting for the wallet. Check your wallet's activity, then reload.`);
}

async function sendAndWait(args, out, label) {
  await pub.call({ account: S.account, to: args.to, data: args.data }); // a revert shows a readable reason first
  out.className = "note";
  out.textContent = `${label}: confirm in your wallet…`;
  const hash = await send(args);
  out.textContent = `${label}: waiting for Base… ${short(hash)}`;
  const rc = await pub.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new Error(`${label} failed onchain (${short(hash)}).`);
  return rc;
}

function errText(e) {
  const name = e?.cause?.data?.errorName || e?.data?.errorName || e?.cause?.cause?.data?.errorName;
  const map = {
    Paused: "The Hell Portal is paused right now. Nothing happened to your Zombie.",
    NotHolder: "This wallet doesn't hold that Zombie In Hell anymore.",
    BadProof: "The art or traits don't match the onchain fingerprint. Reload the page and try again.",
    BadId: "That Zombie In Hell can't go through yet.",
    NotOwner: "Only the portal owner can do that.",
  };
  if (name && map[name]) return map[name];
  const msg = String(e?.shortMessage || e?.message || e);
  if (/TransferCallerNotOwnerNorApproved|0x59c896be/i.test(msg)) return "Approve the Hell Portal for this Zombie In Hell first.";
  if (/BurningNotAllowed|0xfa32799b/i.test(msg)) return "The Hell Portal isn't switched on yet. Nothing happened to your Zombie.";
  if (/ONLY_OWNER_OR_MANAGER/.test(msg)) return "The Hell Portal isn't connected right now. Nothing happened to your Zombie.";
  return walletErrorText(e);
}

// ------------------------------------------------------------------ status
async function loadStatus() {
  if (!CONFIG.PORTAL) {
    S.status = null;
    $("heroStats").innerHTML = stats([["Soon", "Hell Portal opening"], [fmtId(INDEX.tokens.length + INDEX.missing.length), "Zombies In Hell"], ["Free", "Just Base gas"], ["100%", "Onchain, animated"]]);
    $("contracts").innerHTML = `Zombies On Base ${link(CONFIG.ZOMBIES)} · Zombies In Hell ${link(CONFIG.HELL)}`;
    return;
  }
  const c = (functionName) => ({ address: CONFIG.PORTAL, abi: portalAbi, functionName });
  const [paused, count, owner, root] = await pub.multicall({ contracts: [c("paused"), c("migratedCount"), c("owner"), c("merkleRoot")], allowFailure: false });
  S.status = { paused, count: Number(count), rootOk: root.toLowerCase() === CONFIG.ROOT.toLowerCase() };
  S.owner = getAddress(owner);
  const total = INDEX.tokens.length + INDEX.missing.length;
  $("heroStats").innerHTML = stats([
    [paused ? "Paused" : "Open", "Hell Portal"],
    [`${fmtId(S.status.count)} / ${total}`, "Home onchain"],
    [fmtId(total - S.status.count), "Still in hell"],
    ["Free", "Just Base gas"],
  ]);
  $("contracts").innerHTML = `Hell Portal ${link(CONFIG.PORTAL)} · Renderer ${link(CONFIG.RENDERER)} · ` +
    `Zombies On Base ${link(CONFIG.ZOMBIES)} · Zombies In Hell ${link(CONFIG.HELL)}`;
  if (!S.status.rootOk) console.warn("The page's data doesn't match the portal's Merkle root: reload, or the page needs an update.");
}
const stats = (rows) => rows.map(([n, l]) => `<div class="stat"><div class="num">${n}</div><div class="lbl">${l}</div></div>`).join("");
const link = (a) => `<a href="${CONFIG.explorer}/address/${a}" target="_blank" rel="noopener">${short(a)}</a>`;

// ------------------------------------------------------------------ animation for canvas tiles
const anim = new Set(); // { el (canvas), frames, ms }
let animStart = performance.now();
function tick(now) {
  for (const a of anim) {
    if (!a.el.isConnected) { anim.delete(a); continue; }
    const k = Math.floor((now - animStart) / a.ms) % a.frames.length;
    if (k !== a.k) { a.k = k; a.ctx.drawImage(a.frames[k], 0, 0); }
  }
  requestAnimationFrame(tick);
}
async function animateInto(canvas, hellId) {
  const d = await dataOf(hellId);
  const { canvases, ms } = frameCanvases(FIRE, d.art);
  canvas.width = canvas.height = canvases[0].width;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(canvases[0], 0, 0);
  anim.add({ el: canvas, ctx, frames: canvases, ms, k: 0 });
}

// ------------------------------------------------------------------ check any wallet (read-only)
const eth = createPublicClient({ chain: mainnet, transport: http("https://ethereum-rpc.publicnode.com") });
const BASENAME_RESOLVER = "0xC6d566A56A1aFf6508b41f6c90ff131615583BCD";
const basenameAbi = parseAbi(["function addr(bytes32) view returns (address)"]);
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
const readOnly = () => !!S.view;
async function lookup(v) {
  if (!v.trim()) return;
  $("lookupNote").textContent = "Looking up…";
  try {
    const a = await resolveWho(v);
    const url = new URL(location.href);
    url.searchParams.set("address", a);
    history.replaceState(null, "", url);
    await setView(a);
  } catch (err) {
    $("lookupNote").textContent = err.shortMessage || err.message || String(err);
  }
}
/** Show another wallet (read-only), or null for the connected one. */
async function setView(addr) {
  S.view = addr && addr !== S.account ? addr : null;
  S.sel = null;
  $("send").hidden = true;
  setBatch(false);
  $("useMine").hidden = !(S.view && S.account);
  if (!S.view) { $("lookupNote").textContent = ""; $("who").value = ""; }
  await loadTokens();
}

// ------------------------------------------------------------------ your zombies in hell
async function loadTokens() {
  const body = $("yoursBody");
  const who = S.view || S.account;
  body.classList.toggle("readonly", readOnly());
  if (!who) {
    $("yoursSub").textContent = CONFIG.sim ? "Pick a holder in the simulation bar above." : "Connect your wallet to see the Zombies In Hell you hold.";
    body.innerHTML = "";
    S.tokens = [];
    updateBatchBar();
    return;
  }
  $("yoursSub").textContent = readOnly() ? "Loading that wallet's Zombies from Base…" : "Loading your Zombies from Base…";
  if (readOnly()) {
    $("lookupNote").textContent = `Showing ${short(who)}: read-only, nothing to sign.`;
    displayName(who).then((nm) => { if (nm && S.view === who) $("lookupNote").textContent = `Showing ${nm}: read-only, nothing to sign.`; });
  }
  const [hellIds, n] = await Promise.all([
    pub.readContract({ address: CONFIG.HELL, abi: hellAbi, functionName: "tokensOfOwner", args: [who] }),
    pub.readContract({ address: CONFIG.ZOMBIES, abi: zombiesAbi, functionName: "balanceOf", args: [who] }),
  ]);
  const zIds = n === 0n ? [] : await pub.multicall({
    contracts: Array.from({ length: Number(n) }, (_, i) => ({ address: CONFIG.ZOMBIES, abi: zombiesAbi, functionName: "tokenOfOwnerByIndex", args: [who, BigInt(i)] })),
    allowFailure: false,
  });
  if (who !== (S.view || S.account)) return; // switched wallets while loading
  const hell = hellIds.map(Number).filter((h) => byHell.has(h)).sort((a, b) => a - b).map((h) => ({ kind: "hell", hellId: h, ...byHell.get(h) }));
  const noArt = hellIds.map(Number).filter((h) => !byHell.has(h));
  const home = zIds.map(Number).filter((z) => byNew.has(z)).sort((a, b) => a - b).map((z) => ({ kind: "home", ...byNew.get(z) }));
  S.tokens = [...hell, ...home];
  const parts = [];
  if (hell.length && readOnly()) parts.push(`${hell.length} Zombie${hell.length > 1 ? "s" : ""} In Hell still in hell: connect that wallet to send ${hell.length > 1 ? "them" : "it"} home.`);
  else if (hell.length) parts.push(`${hell.length} still in hell: click one to send it home${hell.length > 1 ? ", or select several" : ""}.`);
  if (home.length) parts.push(`${home.length} already home in Zombies On Base, fully onchain.`);
  if (noArt.length) parts.push(`Zombie In Hell ${noArt.map((h) => "#" + h).join(", ")} can't go through yet (its art is still being recovered).`);
  $("yoursSub").textContent = parts.length ? parts.join(" ") : "This wallet doesn't hold any Zombies In Hell.";
  body.innerHTML = S.tokens.map((t) => {
    const cls = (t.hellId === S.sel ? " sel" : t.newId === S.fresh ? " fresh" : "") + (t.kind === "home" ? " locked" : "");
    const tag = t.kind === "hell" ? `<span class="ztag off">${readOnly() ? "Still in hell" : "In hell · click to send it home"}</span>` : `<span class="ztag ok">Home · fully onchain</span>`;
    return `<button class="ztile${cls}" data-hell="${t.hellId}" data-kind="${t.kind}">
      <span class="zdot ${t.kind === "home" ? "on" : "off"}"></span><canvas></canvas>
      <div class="zbody"><div class="zname">${nameOf(t.slot)}</div><span class="zid">${t.kind === "hell" ? `Hell #${t.hellId} → token ${fmtId(t.newId)}` : `Token ${fmtId(t.newId)}`}</span>${tag}</div></button>`;
  }).join("");
  body.querySelectorAll(".ztile").forEach((b) => {
    const h = Number(b.dataset.hell);
    animateInto(b.querySelector("canvas"), h);
    b.addEventListener("click", () => {
      if (b.dataset.kind !== "hell" || readOnly()) return;
      if (S.batch) togglePick(h);
      else select(h);
    });
  });
  body.classList.toggle("picking", S.batch);
  S.picked = new Set([...S.picked].filter((h) => hell.some((t) => t.hellId === h)));
  S.picked.forEach((h) => body.querySelector(`.ztile[data-hell="${h}"]`)?.classList.add("pick"));
  updateBatchBar();
}

// ------------------------------------------------------------------ one zombie
let approved = false;
async function select(hellId) {
  S.sel = hellId;
  document.querySelectorAll("#yoursBody .ztile").forEach((b) => b.classList.toggle("sel", Number(b.dataset.hell) === hellId));
  const t = byHell.get(hellId);
  const d = await dataOf(hellId);
  if (S.sel !== hellId) return;
  const tr = decodeTraits(d.traits);
  $("send").hidden = false;
  $("final").hidden = true;
  // Bueno has no image for every token (Hell #215 never got one): say so instead of a broken image
  $("sendBefore").onerror = () => { $("sendBefore").onerror = null; $("sendBefore").src = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 65 65"><rect width="65" height="65" fill="#111"/><text x="32.5" y="30" fill="#888" font-size="5" font-family="monospace" text-anchor="middle">no image</text><text x="32.5" y="38" fill="#888" font-size="5" font-family="monospace" text-anchor="middle">on Bueno</text></svg>'); };
  $("sendBefore").src = CONFIG.hellImage(hellId);
  $("sendAfter").src = svgUrl(hellSVG(FIRE, d.art));
  $("sendHell").textContent = `#${hellId}`;
  $("sendNew").textContent = `${tr.name} · token ${fmtId(t.newId)}`;
  $("sendName").textContent = tr.name;
  $("sendDesc").textContent = tr.description;
  $("sendTraits").innerHTML = tr.traits.map(([a, b]) => `<li>${esc(a)}: <b>${esc(b)}</b></li>`).join("");
  $("ackHell").textContent = `#${hellId}`;
  $("ackNew").textContent = `${tr.name} (token ${fmtId(t.newId)})`;
  $("ack").checked = false;
  $("sendOut").textContent = "";
  await refreshApproval();
  $("send").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function refreshApproval() {
  approved = false;
  if (!S.sel || !S.account || !CONFIG.PORTAL) return updateButtons();
  try {
    const [one, all] = await Promise.all([
      pub.readContract({ address: CONFIG.HELL, abi: hellAbi, functionName: "getApproved", args: [BigInt(S.sel)] }),
      pub.readContract({ address: CONFIG.HELL, abi: hellAbi, functionName: "isApprovedForAll", args: [S.account, CONFIG.PORTAL] }),
    ]);
    approved = all || one.toLowerCase() === CONFIG.PORTAL.toLowerCase();
  } catch {}
  updateButtons();
}

function updateButtons() {
  const ready = !!(S.sel && S.account && CONFIG.PORTAL && S.status && !S.status.paused);
  const ack = $("ack").checked;
  if (!CONFIG.PORTAL) {
    $("btnApprove").hidden = true;
    $("btnGo").disabled = true;
    $("btnGo").textContent = "Opening soon";
    return;
  }
  if (S.bundle && !approved) {
    $("btnApprove").hidden = true;
    $("btnGo").textContent = "Approve & send through (one confirmation)";
    $("btnGo").disabled = !ready || !ack;
    return;
  }
  $("btnApprove").hidden = false;
  $("btnApprove").textContent = approved ? "1. Approved ✓" : "1. Approve";
  $("btnApprove").className = approved ? "btn done" : "btn";
  $("btnApprove").disabled = !ready || approved || !ack;
  $("btnGo").textContent = "2. Send through the Hell Portal";
  $("btnGo").disabled = !ready || !approved || !ack;
  if (S.status?.paused && S.sel) { $("sendOut").className = "note warn"; $("sendOut").textContent = "The Hell Portal is paused right now."; }
}

async function approve() {
  const out = $("sendOut");
  try {
    await sendAndWait({ to: CONFIG.HELL, data: encodeFunctionData({ abi: hellAbi, functionName: "approve", args: [CONFIG.PORTAL, BigInt(S.sel)] }) }, out, "Approve");
    out.className = "note ok";
    out.textContent = "Approved. Now send it through.";
    await refreshApproval();
  } catch (e) {
    console.error(e);
    out.className = "note err";
    out.textContent = errText(e);
  }
}

async function go() {
  const out = $("sendOut");
  const hellId = S.sel;
  const t = byHell.get(hellId);
  try {
    const d = await dataOf(hellId);
    const migrate = { to: CONFIG.PORTAL, data: encodeFunctionData({ abi: portalAbi, functionName: "migrate", args: [BigInt(hellId), BigInt(t.newId), d.art, d.traits, d.proof] }) };
    if (S.bundle && !approved) {
      const appr = { to: CONFIG.HELL, data: encodeFunctionData({ abi: hellAbi, functionName: "approve", args: [CONFIG.PORTAL, BigInt(hellId)] }) };
      await sendBundleAndWait([appr, migrate], out, "Approve & send");
    } else {
      await sendAndWait(migrate, out, "Send through the Hell Portal");
    }
    S.fresh = t.newId;
    S.sel = null;
    $("send").hidden = true;
    showFinal(hellId, d);
    await Promise.all([loadStatus(), loadTokens(), loadHome()]);
  } catch (e) {
    console.error(e);
    out.className = "note err";
    out.textContent = errText(e);
    await refreshApproval();
  }
}

function showFinal(hellId, d) {
  const t = byHell.get(hellId);
  const tr = decodeTraits(d.traits);
  const el = $("final");
  el.hidden = false;
  el.innerHTML = `<div class="final-tag">Home · fully onchain</div>
    <div class="final-body"><img src="${svgUrl(hellSVG(FIRE, d.art))}" alt="">
      <div class="final-info"><div class="final-coll">Zombies On Base</div><div class="final-name pixel">${esc(tr.name)}</div>
        <div class="final-id">Token <b>${fmtId(t.newId)}</b> · was Zombies In Hell #${hellId} (burned)</div>
        <div class="final-chips"><span class="fchip ok">Fully onchain</span><span class="fchip acc">Animated</span><span class="fchip">Free</span></div>
        <div class="btn-row"><a class="btn small-btn" href="${CONFIG.opensea}${t.newId}" target="_blank" rel="noopener">View on OpenSea</a>
        ${CONFIG.RENDERER ? `<a class="btn ghost small-btn" href="https://${CONFIG.RENDERER.toLowerCase()}.base.w3link.io/${t.newId}.json" target="_blank" rel="noopener">Onchain metadata</a>` : ""}</div>
        <p class="muted small">OpenSea can take a few minutes to show it. If the image is missing, use "Refresh metadata" on the item page.</p>
      </div></div>
    <div class="final-traits-head">Traits</div>
    <div class="final-traits">${tr.traits.map(([a, b]) => `<div class="ftrait"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join("")}</div>`;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
}

// ------------------------------------------------------------------ several at once
function updateBatchBar() {
  const hell = S.tokens.filter((t) => t.kind === "hell");
  const show = !!(S.account && !readOnly() && CONFIG.PORTAL && hell.length >= 2);
  $("batchBar").hidden = !show;
  if (!show) return;
  const n = S.picked.size;
  $("batchMode").textContent = S.batch ? "Done selecting" : "Select several";
  $("batchAll").hidden = !S.batch;
  $("batchAll").textContent = n === hell.length ? "Clear all" : `Select all ${hell.length}`;
  $("batchGo").hidden = !S.batch;
  $("batchAckRow").hidden = !S.batch;
  $("batchGo").textContent = n ? `Send ${n} home (free)` : "Send home";
  $("batchGo").disabled = !n || !$("batchAck").checked || !!S.status?.paused;
}
function togglePick(h) {
  if (S.picked.has(h)) S.picked.delete(h);
  else S.picked.add(h);
  document.querySelector(`.ztile[data-hell="${h}"]`)?.classList.toggle("pick", S.picked.has(h));
  updateBatchBar();
}
function setBatch(on) {
  S.batch = on;
  if (on) { S.sel = null; $("send").hidden = true; document.querySelectorAll(".ztile.sel").forEach((b) => b.classList.remove("sel")); }
  $("yoursBody").classList.toggle("picking", on);
  if (!on) { S.picked = new Set(); document.querySelectorAll(".ztile.pick").forEach((b) => b.classList.remove("pick")); }
  updateBatchBar();
}
async function batchGo() {
  const out = $("batchOut");
  const ids = [...S.picked].sort((a, b) => a - b);
  try {
    const all = await pub.readContract({ address: CONFIG.HELL, abi: hellAbi, functionName: "isApprovedForAll", args: [S.account, CONFIG.PORTAL] });
    if (!all) {
      await sendAndWait({ to: CONFIG.HELL, data: encodeFunctionData({ abi: hellAbi, functionName: "setApprovalForAll", args: [CONFIG.PORTAL, true] }) },
        out, "Approve the Hell Portal for your Zombies In Hell");
    }
    out.className = "note";
    out.textContent = `Loading the art for ${ids.length} Zombies…`;
    const items = await Promise.all(ids.map(async (h) => {
      const d = await dataOf(h);
      return { hellId: BigInt(h), newId: BigInt(d.newId), art: d.art, traits: d.traits, proof: d.proof };
    }));
    const groups = [];
    for (let i = 0; i < items.length; i += GROUP_MAX) groups.push(items.slice(i, i + GROUP_MAX));
    let done = 0;
    for (let k = 0; k < groups.length; k++) {
      const nz = `${groups[k].length} Zombie${groups[k].length === 1 ? "" : "s"}`;
      await sendAndWait({ to: CONFIG.PORTAL, data: encodeFunctionData({ abi: portalAbi, functionName: "migrateBatch", args: [groups[k]] }) },
        out, groups.length > 1 ? `Group ${k + 1} of ${groups.length} (${nz})` : nz);
      done += groups[k].length;
      groups[k].forEach((it) => S.picked.delete(Number(it.hellId)));
    }
    S.fresh = byHell.get(ids[0]).newId;
    out.className = "note ok";
    out.textContent = `${done} Zombie${done === 1 ? "" : "s"} came home, fully onchain. You can now remove the "all Zombies In Hell" approval you gave the portal (one more confirmation).`;
    $("batchRevoke").hidden = false;
    setBatch(false);
    await Promise.all([loadStatus(), loadTokens(), loadHome()]);
  } catch (e) {
    console.error(e);
    out.className = "note err";
    out.textContent = errText(e) + (S.picked.size && S.picked.size < ids.length ? `\n${ids.length - S.picked.size} already went through; the rest are still selected.` : "");
    await loadTokens();
  }
}
async function batchRevoke() {
  const out = $("batchOut");
  try {
    await sendAndWait({ to: CONFIG.HELL, data: encodeFunctionData({ abi: hellAbi, functionName: "setApprovalForAll", args: [CONFIG.PORTAL, false] }) }, out, "Remove approval");
    out.className = "note ok";
    out.textContent = "Done: the Hell Portal no longer has an approval for all your Zombies In Hell.";
    $("batchRevoke").hidden = true;
  } catch (e) {
    console.error(e);
    out.className = "note err";
    out.textContent = errText(e);
  }
}

// ------------------------------------------------------------------ coming home: all 215
async function loadHome() {
  const grid = $("homeGrid");
  const all = [...INDEX.tokens, ...INDEX.missing].sort((a, b) => a[2] - b[2]);
  let home = new Set();
  try {
    const owners = await pub.multicall({
      contracts: all.map(([, newId]) => ({ address: CONFIG.ZOMBIES, abi: zombiesAbi, functionName: "ownerOf", args: [BigInt(newId)] })),
      allowFailure: true,
    });
    home = new Set(all.filter((_, i) => owners[i].status === "success").map(([h]) => h));
  } catch (e) { console.warn("home status", e); }
  $("homeSub").textContent = `All ${all.length} Zombies In Hell, by the burned number they replace. ${home.size} home in Zombies On Base, fully onchain (green) · ${all.length - home.size} still in hell (red).`;
  if (!grid.childElementCount) {
    grid.innerHTML = all.map(([h, , slot]) => byHell.has(h)
      ? `<div class="htile" data-hell="${h}"><span class="zdot off"></span><canvas width="65" height="65"></canvas><div class="hn">#${slot}</div></div>`
      : `<div class="htile none" data-hell="${h}"><div class="ph">Art being recovered</div><div class="hn">#${slot}</div></div>`).join("");
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        const h = Number(e.target.dataset.hell);
        dataOf(h).then((d) => e.target.querySelector("canvas").getContext("2d").drawImage(frameCanvases(FIRE, d.art, 1).canvases[0], 0, 0));
      }
    }, { rootMargin: "300px" });
    grid.querySelectorAll(".htile:not(.none)").forEach((el) => io.observe(el));
  }
  grid.querySelectorAll(".htile").forEach((el) => {
    const on = home.has(Number(el.dataset.hell));
    el.classList.toggle("home", on);
    el.classList.toggle("hell", !on && !el.classList.contains("none"));
    el.querySelector(".zdot")?.classList.replace(on ? "off" : "on", on ? "on" : "off");
    el.title = `${nameOf(byHell.get(Number(el.dataset.hell))?.slot ?? "")}${on ? " · home, fully onchain" : " · still in hell"}`;
  });
}

// ------------------------------------------------------------------ admin (owner only)
function updateAdmin() {
  const isOwner = !!(S.account && S.owner && S.account === S.owner);
  $("admin").hidden = !isOwner;
  $("navAdmin").hidden = !isOwner;
  if (!isOwner || !S.status) return;
  $("adminState").textContent = `The Hell Portal is ${S.status.paused ? "PAUSED" : "open"}. ${S.status.count} through so far.` +
    (S.status.rootOk ? "" : " Warning: the page's data doesn't match the portal's Merkle root.");
  $("btnPause").textContent = S.status.paused ? "Unpause" : "Pause";
}
async function togglePause() {
  const out = $("adminOut");
  try {
    await sendAndWait({ to: CONFIG.PORTAL, data: encodeFunctionData({ abi: portalAbi, functionName: "setPaused", args: [!S.status.paused] }) }, out, S.status.paused ? "Unpause" : "Pause");
    await loadStatus();
    out.className = "note ok";
    out.textContent = S.status.paused ? "Paused." : "Open again.";
    updateAdmin();
    updateButtons();
  } catch (e) {
    console.error(e);
    out.className = "note err";
    out.textContent = errText(e);
  }
}

// ------------------------------------------------------------------ simulation (localhost only)
function setupSim() {
  if (!CONFIG.sim) return;
  const bar = $("simBar");
  bar.hidden = false;
  bar.innerHTML = `SIMULATION on a local Base fork · no real funds · act as
    <input id="simAddr" placeholder="holder address 0x…" spellcheck="false">
    <button id="simUse">Use</button> <button id="simOwner">Owner</button> <button id="simRandom">Random holder</button>`;
  const use = async (a) => {
    if (!isAddress(a)) return alert("Not an address");
    await pub.request({ method: "anvil_setBalance", params: [a, "0x" + parseEther("1").toString(16)] });
    $("simAddr").value = a;
    await setAccount(a);
  };
  $("simUse").onclick = () => use($("simAddr").value.trim());
  $("simOwner").onclick = () => S.owner && use(S.owner);
  $("simRandom").onclick = async () => {
    for (let k = 0; k < 40; k++) {
      const h = 1 + Math.floor(Math.random() * 215);
      try { return use(await pub.readContract({ address: CONFIG.HELL, abi: hellAbi, functionName: "ownerOf", args: [BigInt(h)] })); } catch {}
    }
  };
}

// ------------------------------------------------------------------ hero: real Zombies In Hell, one after another
let heroOrder = [], heroIdx = 0;
async function heroShow() {
  if (!heroOrder.length) heroOrder = INDEX.tokens.map(([h]) => h).sort(() => Math.random() - 0.5);
  const h = heroOrder[heroIdx++ % heroOrder.length];
  try {
    const d = await dataOf(h);
    $("heroFire").src = svgUrl(hellSVG(FIRE, d.art));
    $("heroCap").textContent = nameOf(byHell.get(h).slot);
  } catch (e) { console.warn("hero", e); }
  setTimeout(heroShow, 3500);
}

// ------------------------------------------------------------------ boot
$("connect").addEventListener("click", (e) => {
  if (CONFIG.sim) return $("simAddr")?.focus();
  wallet.open(e.currentTarget);
});
$("ack").onchange = updateButtons;
$("btnApprove").onclick = approve;
$("btnGo").onclick = go;
$("batchMode").onclick = () => setBatch(!S.batch);
$("batchAll").onclick = () => {
  const hell = S.tokens.filter((t) => t.kind === "hell").map((t) => t.hellId);
  S.picked = new Set(S.picked.size === hell.length ? [] : hell);
  document.querySelectorAll("#yoursBody .ztile").forEach((b) => b.classList.toggle("pick", S.picked.has(Number(b.dataset.hell))));
  updateBatchBar();
};
$("batchAck").onchange = updateBatchBar;
$("batchGo").onclick = batchGo;
$("batchRevoke").onclick = batchRevoke;
$("btnPause").onclick = togglePause;
$("lookup").addEventListener("submit", (e) => { e.preventDefault(); lookup($("who").value); });
$("useMine").onclick = () => {
  const url = new URL(location.href);
  url.searchParams.delete("address");
  history.replaceState(null, "", url);
  setView(null);
};
setupSim();
$("connect").textContent = CONFIG.sim ? "Simulation" : "Connect Wallet";
requestAnimationFrame(tick);

(async () => {
  [FIRE, INDEX] = await Promise.all([fetch("data/fire.hex").then((r) => r.text()), fetch("data/index.json").then((r) => r.json())]);
  FIRE = FIRE.trim();
  for (const [h, n, slot] of [...INDEX.tokens, ...INDEX.missing]) { byHell.set(h, { hellId: h, newId: n, slot }); byNew.set(n, { hellId: h, newId: n, slot }); }
  for (const [h] of INDEX.missing) byHell.delete(h); // no art yet: can't go through
  heroShow();
  try { await loadStatus(); } catch (e) {
    console.error(e);
    $("heroStats").innerHTML = stats([["–", "Couldn't reach Base"]]);
  }
  updateButtons();
  // same wallet as last time, no popup; before a shared ?address= link, which then shows that wallet
  if (!CONFIG.sim) await wallet.restore().catch(() => {});
  const q = new URLSearchParams(location.search).get("address"); // a shared link: ?address=0x… / name.eth
  if (q) { $("who").value = q; lookup(q); }
  await loadHome();
  window.__hellBooted = true;
})();

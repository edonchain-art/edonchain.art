// The Zombie Portal, in a popup on the wall: pick "as it is" (free) or "with a glitch" (mix it right here),
// then approve and go through in the same popup. Same contract calls as the Portal Lab (app.js).
import { createWalletClient, custom, parseAbi, parseEther, formatEther, encodeFunctionData, decodeEventLog, getAddress, base }
  from "../../assets/vendor/viem-2.21.54.js";
import { walletErrorText } from "../../assets/wallet.js?v=2";
import { CONFIG } from "./config.js?v=11";
import { renderSVG, hexToBytes, EFFECTS, packMix, validMix } from "./glitch.js?v=11";

const zombiesAbi = parseAbi([
  "function ownerOf(uint256) view returns (address)",
  "function getApproved(uint256) view returns (address)",
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
  "function approve(address to, uint256 tokenId)",
]);
const portalAbi = parseAbi([
  "function isOpen() view returns (bool)",
  "function canReopen() view returns (bool)",
  "function paused() view returns (bool)",
  "function glitchPrice() view returns (uint256)",
  "function animatePrice() view returns (uint256)",
  "function reopenFee() view returns (uint256)",
  "function migrate(uint256 originalId, bytes art, bytes traits, bytes32[] proof, uint64 mix, uint32 seed, bool animate, uint8 speed) payable returns (uint256)",
  "function reopenAndMigrate(uint256 originalId, bytes art, bytes traits, bytes32[] proof, uint64 mix, uint32 seed, bool animate, uint8 speed) payable returns (uint256)",
  "event Migrated(address indexed holder, uint256 indexed originalId, uint256 indexed newId, uint64 mix, uint32 seed, bool animate, uint8 speed)",
  "error Closed()", "error Paused()", "error AlreadyOpen()", "error BadId()", "error NotHolder()", "error BadProof()",
  "error BadGlitch()", "error WrongPayment()",
]);

// The chain the wallet signs on: Base, or on this computer only a local test fork (config.js ?rpc=&chain=).
const CHAIN = { ...base, id: CONFIG.chainId, name: CONFIG.chainName, rpcUrls: { default: { http: [CONFIG.rpc] } } };

const DESC = ["Chunks copied out of place", "Rows sorted by brightness", "Pixels dragged sideways", "Bands slip sideways",
  "Red and blue drift apart", "Cyan and magenta echo", "Lines lost to the void", "Bands with flipped colors"];
const PRESETS = {
  VHS: [0, 0, 0, 55, 35, 0, 25, 0],
  Corrupt: [60, 0, 0, 20, 0, 0, 0, 35],
  Sorted: [0, 70, 25, 0, 0, 0, 0, 0],
  Ghost: [0, 0, 0, 30, 0, 60, 0, 0],
  Chaos: [70, 50, 40, 70, 50, 40, 30, 40],
};
const ZERO = () => [0, 0, 0, 0, 0, 0, 0, 0];
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString("en-US");
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const svgUrl = (svg) => "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));

let pub, wallet, getAccount, onDone;
const P = { id: null, data: null, glitch: false, levels: ZERO(), seed: 0, history: [], animate: false, speed: 4, status: null, approved: false, bundle: false, busy: false };

/** Traits blob: name, description, then (trait_type, value) pairs, each as u8 length + UTF-8 bytes. */
function decodeTraits(hex) {
  const b = hexToBytes(hex), dec = new TextDecoder();
  let o = 0;
  const field = () => { const l = b[o]; const v = dec.decode(b.subarray(o + 1, o + 1 + l)); o += 1 + l; return v; };
  const name = field(), desc = field(), traits = [];
  while (o < b.length) { const ty = field(); traits.push([ty, field()]); }
  return { name, desc, traits };
}

function errText(e) {
  const name = e?.cause?.data?.errorName || e?.data?.errorName || e?.cause?.cause?.data?.errorName;
  const map = {
    Closed: "The portal is closed right now.",
    Paused: "The artist paused the portal right now. Nothing happened to your Zombie.",
    AlreadyOpen: "Someone just reopened the portal, so you don't need to pay the reopen fee. Try again.",
    NotHolder: "This wallet doesn't hold that Zombie anymore.",
    BadProof: "The art or traits don't match the onchain fingerprint. Reload the page and try again.",
    BadGlitch: "That glitch mix isn't available for this Zombie.",
    WrongPayment: "The price changed. Reload the page and try again.",
    BadId: "Only Zombies #1–#1117 can go through the portal.",
  };
  if (name && map[name]) return map[name];
  const msg = String(e?.shortMessage || e?.message || e);
  if (/ERC721InsufficientApproval|insufficient approval/i.test(msg)) return "Approve the portal for this Zombie first.";
  if (/ONLY_OWNER_OR_MANAGER/.test(msg)) return "The portal is paused right now. Nothing happened to your Zombie.";
  if (/didn't open the switch/.test(msg)) return msg;
  return walletErrorText(e);
}

// ------------------------------------------------------------------ chain
async function loadStatus() {
  const c = (functionName) => ({ address: CONFIG.PORTAL, abi: portalAbi, functionName });
  const [open, canReopen, paused, price, animatePrice, reopenFee] = await pub.multicall({
    contracts: [c("isOpen"), c("canReopen"), c("paused"), c("glitchPrice"), c("animatePrice"), c("reopenFee")], allowFailure: false,
  });
  P.status = { open, canReopen, paused, price, animatePrice, reopenFee };
}

async function refreshApproval() {
  P.approved = false;
  const who = getAccount();
  if (!who || !P.id) return;
  const [single, all] = await pub.multicall({ allowFailure: false, contracts: [
    { address: CONFIG.ZOMBIES, abi: zombiesAbi, functionName: "getApproved", args: [BigInt(P.id)] },
    { address: CONFIG.ZOMBIES, abi: zombiesAbi, functionName: "isApprovedForAll", args: [who, CONFIG.PORTAL] },
  ] });
  P.approved = all || getAddress(single) === getAddress(CONFIG.PORTAL);
}

/** EIP-5792: can the wallet approve and go through in one confirmation? (gives up after 2.5 s) */
async function canBundle() {
  const who = getAccount();
  if (!who || CONFIG.sim || !wallet.provider || CONFIG.chainId !== 8453) return false;
  try {
    const hex = "0x" + CONFIG.chainId.toString(16);
    const caps = await Promise.race([
      wallet.provider.request({ method: "wallet_getCapabilities", params: [who, [hex]] }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("no answer")), 2500)),
    ]);
    const c = caps?.[hex] || caps?.[CONFIG.chainId] || caps?.[String(CONFIG.chainId)];
    return c?.atomic?.status === "supported" || c?.atomicBatch?.supported === true;
  } catch { return false; }
}

async function sendAndWait(args, label) {
  const who = getAccount();
  await pub.call({ account: who, to: args.to, data: args.data, value: args.value || 0n }); // a revert shows its reason here
  let hash;
  if (CONFIG.sim) {
    // local test fork only (config.js ignores ?sim=1 anywhere else): send as the wallet without a wallet extension
    note(`${label}: sending on the test copy (no wallet needed)…`);
    await pub.request({ method: "anvil_impersonateAccount", params: [who] });
    hash = await pub.request({ method: "eth_sendTransaction", params: [{ from: who, to: args.to, data: args.data, value: "0x" + (args.value || 0n).toString(16) }] });
  } else {
    await switchChain();
    note(`${label}: confirm in your wallet…`);
    const wc = createWalletClient({ chain: CHAIN, transport: custom(wallet.provider) });
    hash = await wc.sendTransaction({ account: who, to: args.to, data: args.data, value: args.value || 0n });
  }
  note(`${label}: waiting for Base… ${short(hash)}`);
  const rc = await pub.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new Error(`${label} failed onchain (${short(hash)}).`);
  return rc;
}

/** Put the wallet on the right network for this site first, and say so if that's where it gets stuck. */
async function switchChain() {
  const now = parseInt(await wallet.provider.request({ method: "eth_chainId" }), 16);
  if (now === CONFIG.chainId) return;
  note(`Switching your wallet to ${CONFIG.chainName}: approve it in your wallet…`);
  console.info(`portal: wallet is on chain ${now}, switching to ${CONFIG.chainId}`);
  try { await wallet.ensureChain(); }
  catch (e) {
    console.error("portal: network switch failed", e);
    const code = e?.code ?? e?.cause?.code;
    if (code === -32002) throw new Error(`Your wallet is on another network (chain ${now}) and didn't open the switch. In your wallet, set this site's network to ${CONFIG.chainName}, then try again.`);
    throw e;
  }
}

async function sendBundleAndWait(calls, label) {
  await switchChain();
  note(`${label}: confirm in your wallet (one confirmation)…`);
  const res = await wallet.provider.request({ method: "wallet_sendCalls", params: [{
    version: "2.0.0", chainId: "0x" + CONFIG.chainId.toString(16), from: getAccount(), atomicRequired: true,
    calls: calls.map(({ to, data, value = 0n }) => ({ to, data, value: "0x" + value.toString(16) })),
  }] });
  const id = typeof res === "string" ? res : res?.id;
  note(`${label}: waiting for Base…`);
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

// ------------------------------------------------------------------ the choice
function params() {
  const clean = !P.glitch || P.levels.every((v) => v === 0);
  if (clean) return { clean: true, levels: ZERO(), mix: 0n, seed: 0, animate: false, speed: 0 };
  const animate = P.data.frames === 1 && P.animate;
  const moves = (P.data.frames > 1 || animate) && P.levels.slice(3).some((v) => v > 0);
  return { clean: false, levels: P.levels.slice(), mix: packMix(P.levels), seed: P.seed, animate, speed: moves ? P.speed : 0 };
}
const nothingMoves = () => P.levels.slice(3).every((v) => v === 0);
function priceOf(p) {
  if (p.clean) return 0n;
  return p.animate ? (P.status?.animatePrice ?? parseEther("0.0025")) : (P.status?.price ?? parseEther("0.0006"));
}
const eth = (v) => (v === 0n ? "free" : `${formatEther(v)} ETH`);
function newSeed() {
  if (P.seed) P.history.push(P.seed);
  P.seed = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
}
const note = (t, cls = "") => { $("ppNote").className = "note " + cls; $("ppNote").textContent = t; };

function buildSliders() {
  const animated = P.data.frames > 1;
  $("ppSliders").innerHTML = EFFECTS.map((name, e) => {
    const off = animated && e < 3;
    return `<label class="pp-slider${off ? " off" : ""}"><span class="pp-sname">${name} <b id="ppv${e}">off</b></span>
      <small>${off ? "Static Zombies only" : DESC[e]}</small>
      <input type="range" min="0" max="100" step="1" value="0" id="pps${e}" ${off ? "disabled" : ""}></label>`;
  }).join("");
  EFFECTS.forEach((_, e) => $("pps" + e).addEventListener("input", (ev) => {
    P.levels[e] = Number(ev.target.value);
    if (P.levels[e] > 0 && !P.seed) newSeed();
    schedule();
  }));
  $("ppAnimRow").hidden = animated;
}

function setLevels(levels) {
  const animated = P.data.frames > 1;
  P.levels = levels.map((v, e) => (animated && e < 3 ? 0 : v));
  if (P.levels.some((v) => v > 0) && !P.seed) newSeed();
  update();
}

let raf = 0;
const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); };

function update() {
  const p = params(), id = P.id, newId = `#${fmt(CONFIG.ID_OFFSET + id)}`;
  $("ppAsIs").classList.toggle("on", !P.glitch);
  $("ppGlitch").classList.toggle("on", P.glitch);
  $("ppMixer").hidden = !P.glitch;
  EFFECTS.forEach((_, e) => {
    $("pps" + e).value = P.levels[e];
    $("ppv" + e).textContent = P.levels[e] || "off";
  });
  $("ppSeed").textContent = P.seed ? `Placement #${P.seed}` : "";
  $("ppPrev").disabled = !P.history.length;
  $("ppAnimate").checked = P.animate;
  $("ppSpeedRow").hidden = p.speed === 0;
  $("ppSpeed").value = P.speed;
  $("ppSpeedVal").textContent = P.speed;
  const ap = P.status?.animatePrice ?? parseEther("0.0025"), gp = P.status?.price ?? parseEther("0.0006");
  $("ppAnimPrice").textContent = ap === gp ? "(same price)" : `(${formatEther(ap)} ETH instead of ${formatEther(gp)})`;
  $("ppGlitchPrice").textContent = formatEther(P.status?.price ?? parseEther("0.0006"));
  $("ppImg").src = svgUrl(renderSVG(P.data.art, p.levels, p.seed, p.animate, p.speed || 4));
  $("ppTag").textContent = p.clean ? "Exact onchain render · no glitch" : `Exact onchain render · glitched${p.animate || P.data.frames > 1 ? " · animated" : ""}`;
  const traits = P.data.traits.map(([k, v]) => (p.animate && k === "Animated" ? ["Animated", "Yes", true] : [k, v, false]));
  if (!p.clean) traits.push(["Glitch", "Yes", true]);
  $("ppTraits").innerHTML = traits.map(([k, v, n]) => `<li${n ? ' class="new"' : ""}><span>${esc(k)}:</span> ${esc(v)}</li>`).join("");
  $("ppAckText").innerHTML = `I understand Zombie #${id} is <b>burned</b> and comes back in the same collection as <b>${newId}</b>, ` +
    `still named <b>${esc(P.data.name)}</b>, fully onchain${p.clean ? "" : ", with this glitch locked forever"}. This can't be undone.`;
  if (P.glitch && p.animate && nothingMoves()) note("Turn up Scan Tear, RGB Split, Ghost Signal, Line Dropout or Corrupt Band: those are the effects that move.", "bad");
  else if (P.glitch && p.clean) note("Move a slider or pick a mix to add a glitch.");
  else if (!P.busy && $("ppNote").classList.contains("bad")) note("");
  buttons();
}

function buttons() {
  const st = P.status, p = params(), who = getAccount();
  const usable = !!(st && !st.paused && (st.open || st.canReopen));
  const total = priceOf(p) + (st && !st.open ? st.reopenFee : 0n);
  const oneClick = P.bundle && !P.approved;
  const glitchEmpty = P.glitch && p.clean;
  const blocked = !who || !usable || P.busy || glitchEmpty || (p.animate && nothingMoves());
  $("ppApprove").hidden = P.approved || oneClick;
  $("ppApprove").textContent = "1. Approve the portal";
  $("ppApprove").disabled = blocked;
  const reopen = st && !st.open ? "Reopen & " : "";
  $("ppGo").textContent = oneClick ? `Approve, ${reopen}Transition Fully Onchain (${eth(total)})`
    : `${P.approved ? "" : "2. "}${reopen}Transition Fully Onchain (${eth(total)})`;
  $("ppGo").disabled = blocked || !(P.approved || oneClick) || !$("ppAck").checked;
  if (!who) note("Connect your wallet to go through the portal.");
  else if (st?.paused) note("The artist paused the portal. It can't be used right now.", "bad");
  else if (st && !st.open && st.canReopen && !P.busy && !$("ppNote").textContent)
    note(`The portal is closed. This reopens it for everyone for 24 hours (${formatEther(st.reopenFee)} ETH) and takes your Zombie through.`);
}

// ------------------------------------------------------------------ actions
async function approve() {
  P.busy = true; buttons();
  try {
    await sendAndWait({ to: CONFIG.ZOMBIES, data: encodeFunctionData({ abi: zombiesAbi, functionName: "approve", args: [CONFIG.PORTAL, BigInt(P.id)] }) }, "Approve");
    await refreshApproval();
    note("Approved. Now press Transition Fully Onchain.", "good");
  } catch (e) { console.error(e); note(errText(e), "bad"); }
  P.busy = false; buttons();
}

async function go() {
  const p = params(), id = P.id;
  if (!p.clean && !validMix(P.data.frames, p.levels)) return note("That glitch mix isn't available for this Zombie.", "bad");
  P.busy = true; buttons();
  try {
    await loadStatus(); // the window may have closed (or been reopened) since the popup opened
    const reopening = !P.status.open;
    const goCall = {
      to: CONFIG.PORTAL,
      value: priceOf(p) + (reopening ? P.status.reopenFee : 0n),
      data: encodeFunctionData({ abi: portalAbi, functionName: reopening ? "reopenAndMigrate" : "migrate",
        args: [BigInt(id), P.data.artHex, P.data.traitsHex, P.data.proof, p.mix, p.seed, p.animate, p.speed] }),
    };
    const approveCall = { to: CONFIG.ZOMBIES, data: encodeFunctionData({ abi: zombiesAbi, functionName: "approve", args: [CONFIG.PORTAL, BigInt(id)] }) };
    const rc = !P.approved && P.bundle
      ? await sendBundleAndWait([approveCall, goCall], "Approve & transition")
      : await sendAndWait(goCall, "Transition");
    const ev = rc.logs.map((l) => { try { return decodeEventLog({ abi: portalAbi, ...l }); } catch { return null; } }).find((x) => x?.eventName === "Migrated");
    const newId = ev ? ev.args.newId : BigInt(CONFIG.ID_OFFSET + id);
    $("ppChoose").hidden = true;
    $("ppDone").hidden = false;
    $("ppDone").innerHTML = `<h3>${esc(P.data.name)} is fully onchain</h3>
      <p>You now hold it as token <b>#${fmt(newId)}</b> on Base. Zombie #${id} was burned in the same transaction.</p>
      <p><a href="${CONFIG.explorer}/tx/${rc.transactionHash}" target="_blank" rel="noopener">Transaction ↗</a> ·
      <a href="${CONFIG.opensea}${newId}" target="_blank" rel="noopener">OpenSea ↗</a> <span class="muted">(can take a few minutes to show)</span></p>`;
    note("");
    onDone?.(id);
  } catch (e) { console.error(e); note(errText(e), "bad"); }
  P.busy = false; buttons();
}

// ------------------------------------------------------------------ open
export async function openPortal(id) {
  P.id = id;
  P.data = null;
  P.glitch = false; P.levels = ZERO(); P.seed = 0; P.history = []; P.animate = false; P.speed = 4; P.approved = false; P.busy = false;
  $("ppChoose").hidden = false;
  $("ppDone").hidden = true;
  $("ppAck").checked = false;
  $("ppImg").removeAttribute("src");
  $("ppTitle").textContent = `Zombie #${id}`;
  $("ppIds").textContent = `#${id} → #${fmt(CONFIG.ID_OFFSET + id)}`;
  note("Loading…");
  if (!$("portal").open) $("portal").showModal();
  try {
    const [d] = await Promise.all([
      fetch(`data/${id}.json`).then((r) => r.json()),
      loadStatus(),
      refreshApproval(),
      canBundle().then((ok) => { P.bundle = ok; }),
    ]);
    if (P.id !== id) return;
    P.data = { art: hexToBytes(d.art), artHex: d.art, traitsHex: d.traits, proof: d.proof, frames: d.frames, ...decodeTraits(d.traits) };
    $("ppTitle").textContent = P.data.name;
    $("ppSub").textContent = P.data.frames > 1 ? "Animated Zombie: it keeps every frame, and a glitch plays on top." : "";
    note("");
    buildSliders();
    update();
  } catch (e) { console.error(e); note("Couldn't load this Zombie. Try again.", "bad"); }
}

export function initPortal(opts) {
  ({ pub, wallet, getAccount, onDone } = opts);
  $("ppPresets").innerHTML = Object.keys(PRESETS).map((k) => `<button type="button" class="chip" data-p="${k}">${k}</button>`).join("") +
    `<button type="button" class="chip" data-p="">Clear</button>`;
  $("ppPresets").onclick = (e) => { const b = e.target.closest("[data-p]"); if (b && P.data) setLevels(b.dataset.p ? PRESETS[b.dataset.p].slice() : ZERO()); };
  $("ppAsIs").onclick = () => { if (P.data) { P.glitch = false; update(); } };
  $("ppGlitch").onclick = () => {
    if (!P.data) return;
    P.glitch = true;
    if (P.levels.every((v) => v === 0)) setLevels(PRESETS.VHS.slice()); else update();
  };
  $("ppReroll").onclick = () => { newSeed(); update(); };
  $("ppPrev").onclick = () => { if (P.history.length) { P.seed = P.history.pop(); update(); } };
  $("ppAnimate").onchange = (e) => {
    P.animate = e.target.checked;
    if (P.animate && nothingMoves()) { P.levels[3] = 40; if (!P.seed) newSeed(); }
    update();
  };
  $("ppSpeed").oninput = (e) => { P.speed = Number(e.target.value); schedule(); };
  $("ppAck").onchange = buttons;
  $("ppApprove").onclick = approve;
  $("ppGo").onclick = go;
  $("ppClose").onclick = () => $("portal").close();
  $("portal").addEventListener("click", (e) => { if (e.target === $("portal")) $("portal").close(); });
  $("portal").addEventListener("cancel", (e) => { if (P.busy) e.preventDefault(); });
}

/** Call when the wallet changes while the popup is open. */
export function portalAccountChanged() {
  if (!$("portal").open || !P.data) return;
  Promise.all([refreshApproval(), canBundle().then((ok) => { P.bundle = ok; })]).then(buttons);
}

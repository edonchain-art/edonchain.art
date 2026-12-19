import { xPostUrl } from "./share.js?v=3";
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  parseAbi,
  decodeEventLog,
  parseEther,
  encodeFunctionData,
  getAddress,
  isAddress, formatEther,
} from "../../assets/vendor/viem-2.21.54.js";
import { CONFIG } from "./config.js?v=4";
import { createWallet, walletErrorText } from "../../assets/wallet.js?v=2";
import { displayName } from "../../assets/names.js?v=2";
import { punkSVG, svgUrl, decodeTraits, pixelGrid } from "./render.js?v=3";
import { loadAwake, readBound, newFile, withName, withNumber, withWallet, uriToFile, wakeData, editData, talkUrl, registryAbi, MAX_TEXT } from "./agents.js?v=5";
import { suggest, partsOf, describe, withPersona, lines } from "./persona.js?v=2";
import { namesOn, loadNames, nameOf, priceNow, takenBy, usd, badName, setNameTx, removeNameTx } from "./nicknames.js?v=1";
import { accountOf, readAccount, createTx, withdrawTx } from "./account.js?v=2";

// ------------------------------------------------------------------ chain
const undeadAbi = parseAbi([
  "function ownerOf(uint256) view returns (address)",
  "function balanceOf(address) view returns (uint256)",
  "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)",
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
  "function setApprovalForAll(address operator, bool approved)",
]);
const portalAbi = parseAbi([
  "function owner() view returns (address)",
  "function paused() view returns (bool)",
  "function migratedCount() view returns (uint256)",
  "function merkleRoot() view returns (bytes32)",
  "function claimedMap() view returns (uint256[7])",
  "function migrate(uint256 id, bytes art, bytes traits, bytes32[] proof)",
  "function migrateBatch((uint256 id, bytes art, bytes traits, bytes32[] proof)[] items)",
  "error NotOwner()", "error Paused()", "error BadId()", "error NotHolder()", "error BadProof()", "error Reentrant()",
  "error EmptyBatch()", "error Locked()", "error ZeroAddress()",
  "event Migrated(address indexed holder, uint256 indexed id, uint256 indexed newId, uint256 cause)",
]);
// The Cause Of Death pool, in the renderer's order (UndeadRenderer.causeName).
const CAUSES = ["Bitten", "Rugged", "Gas Fees", "Paper Hands", "Aped In", "Liquidated", "FOMO", "No Sleep", "Bad Mint", "Bad TX",
  "Front-Run", "Went To Zero", "FUD", "Lost Seed", "Bought Top", "Sold Bottom", "Overtraded", "Airdropped", "NGMI", "Left On Read"];
const rendererAbi = parseAbi(["function causeOf(uint256 tokenId) view returns (string)"]);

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
const fmt = (n) => Number(n).toLocaleString("en-US");
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const GROUP_MAX = 12;
// Base caps a transaction at 16.7M gas and wallets add 20-50% on top of their estimate, so each transaction is kept
// near 8M. Measured on a fork: a punk costs about 600k gas + 420 per byte of art (median 0.89M, largest 1.37M).
const GROUP_GAS = 8_000_000;
const gasOf = (d) => 600_000 + 420 * ((d.art.length - 2) / 2);
const newIdOf = (id) => CONFIG.OFFSET + id;

// ------------------------------------------------------------------ data
let INDEX = []; // [id, frames, ["Type: Human", ...]]
const dataCache = new Map();
const dataOf = (id) => {
  if (!dataCache.has(id)) dataCache.set(id, fetch(`data/${id}.json`).then((r) => r.json()));
  return dataCache.get(id);
};

// ------------------------------------------------------------------ state
const S = { account: null, owner: null, open: false, paused: false, claimed: new Set(), mine: [], minBlock: 0n, busy: false, filter: "all", modalId: null,
  awake: new Map(), awakeOk: false, woken: new Map(), names: new Map() }; // awake: punk -> agent id; woken: the ones woken on this page

const wallet = createWallet({
  chain: { id: CONFIG.chainId, name: CONFIG.chainName, rpc: CONFIG.rpc, explorer: CONFIG.explorer },
  onChange: (addr) => setAccount(addr),
});

async function setAccount(addr) {
  S.account = addr ? getAddress(addr) : null;
  const btn = $("connect");
  btn.textContent = S.account ? short(S.account) : CONFIG.sim ? "Simulation" : "Connect Wallet";
  btn.classList.toggle("connected", !!S.account);
  if (S.account) {
    const mine = S.account;
    displayName(mine).then((n) => { if (n && S.account === mine) btn.textContent = n; });
  }
  $("out").textContent = "";
  await loadMine();
}

// ------------------------------------------------------------------ transactions
async function send({ to, data, value = 0n }) {
  if (!S.account) throw new Error("Connect a wallet first.");
  if (CONFIG.sim) {
    await pub.request({ method: "anvil_impersonateAccount", params: [S.account] });
    return pub.request({ method: "eth_sendTransaction", params: [{ from: S.account, to, data, value: `0x${value.toString(16)}` }] });
  }
  await wallet.ensureChain();
  const wc = createWalletClient({ chain, transport: custom(wallet.provider) });
  return wc.sendTransaction({ account: S.account, to, data, value });
}

async function sendAndWait(args, out, label) {
  await pub.call({ account: S.account, to: args.to, data: args.data, value: args.value }); // a revert shows a readable reason first
  out.className = "note";
  out.textContent = `${label}: confirm in your wallet…`;
  const hash = await send(args);
  out.textContent = `${label}: waiting for Base… ${short(hash)}`;
  const rc = await pub.waitForTransactionReceipt({ hash });
  if (rc.blockNumber > S.minBlock) S.minBlock = rc.blockNumber; // later reads must include this transaction
  if (rc.status !== "success") throw new Error(`${label} failed onchain (${short(hash)}).`);
  return rc;
}

function errText(e) {
  const name = e?.cause?.data?.errorName || e?.data?.errorName || e?.cause?.cause?.data?.errorName;
  const map = {
    Paused: "The portal is paused right now. Nothing happened to your punk.",
    NotHolder: "This wallet doesn't hold that Undead Punk anymore.",
    BadProof: "The art or traits don't match the onchain fingerprint. Reload the page and try again.",
    BadId: "That Undead Punk can't be transitioned.",
  };
  if (name && map[name]) return map[name];
  const msg = String(e?.shortMessage || e?.message || e);
  if (/ERC721InsufficientApproval|0x177e802f/i.test(msg)) return "Approve the portal first.";
  if (/ONLY_OWNER_OR_MANAGER/.test(msg)) return "The portal isn't connected right now. Nothing happened to your punk.";
  return walletErrorText(e);
}

/** Burn and claim these ids: one approval if needed, then one transaction per group of up to 12. */
async function claim(ids, out) {
  if (S.busy || !ids.length) return;
  if (!$("ack").checked) {
    out.className = "note bad";
    out.textContent = "Tick the box above first: each punk is burned and claimed back fully onchain.";
    const row = $("ackRow");
    row.scrollIntoView({ behavior: "smooth", block: "nearest" });
    row.classList.remove("flash"); void row.offsetWidth; row.classList.add("flash");
    return;
  }
  S.busy = true;
  updateMine();
  const done = [];
  const causes = {}; // punk id -> Cause Of Death, from each claim receipt
  try {
    const approved = await pub.readContract({ address: CONFIG.UNDEAD, abi: undeadAbi, functionName: "isApprovedForAll", args: [S.account, CONFIG.PORTAL] });
    if (!approved) {
      await sendAndWait({ to: CONFIG.UNDEAD, data: encodeFunctionData({ abi: undeadAbi, functionName: "setApprovalForAll", args: [CONFIG.PORTAL, true] }) }, out, "Approve the portal");
      // Wallets check the next transaction on their own node, which can be a few seconds behind: wait until it shows.
      out.textContent = "Approved. Getting the transition ready…";
      for (let i = 0; i < 30; i++) {
        const ok = await pub.readContract({ address: CONFIG.UNDEAD, abi: undeadAbi, functionName: "isApprovedForAll", args: [S.account, CONFIG.PORTAL] }).catch(() => false);
        if (ok && i >= 2) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    const groups = [];
    let cur = [], gas = 0;
    for (const id of ids) {
      const g = gasOf(await dataOf(id));
      if (cur.length && (cur.length >= GROUP_MAX || gas + g > GROUP_GAS)) { groups.push(cur); cur = []; gas = 0; }
      cur.push(id); gas += g;
    }
    if (cur.length) groups.push(cur);
    for (let g = 0; g < groups.length; g++) {
      const items = await Promise.all(groups[g].map(async (id) => {
        const d = await dataOf(id);
        return { id: BigInt(id), art: d.art, traits: d.traits, proof: d.proof };
      }));
      const data = items.length === 1
        ? encodeFunctionData({ abi: portalAbi, functionName: "migrate", args: [items[0].id, items[0].art, items[0].traits, items[0].proof] })
        : encodeFunctionData({ abi: portalAbi, functionName: "migrateBatch", args: [items] });
      const label = groups.length > 1 ? `Transition ${g + 1} of ${groups.length} (${items.length} punks)` : `Transition ${items.length > 1 ? items.length + " punks" : "Undead Punk #" + items[0].id}`;
      const rc = await sendAndWait({ to: CONFIG.PORTAL, data }, out, label);
      // The cause comes straight from the claim's Migrated event: a read right after can hit a node a block behind.
      try {
        for (const l of rc.logs) {
          if (l.address.toLowerCase() !== CONFIG.PORTAL.toLowerCase()) continue;
          try {
            const ev = decodeEventLog({ abi: portalAbi, data: l.data, topics: l.topics });
            if (ev.eventName === "Migrated") causes[Number(ev.args.id)] = CAUSES[Number(ev.args.cause)];
          } catch {}
        }
      } catch {}
      done.push(...groups[g]);
      refreshClaimed(groups[g]).catch(() => {}); // the wall turns blue as each transaction lands
    }
    out.className = "note good";
    out.textContent = `${done.length > 1 ? done.length + " Undead Punks are" : "Undead Punk #" + done[0] + " is"} now fully onchain.`;
  } catch (e) {
    console.error(e);
    out.className = "note bad";
    out.textContent = (done.length ? `${done.length} went through. ` : "") + errText(e);
  } finally {
    S.busy = false;
    await refreshClaimed();
    await loadMine();
    if (done.length) reveal(done, causes);
  }
}

// ------------------------------------------------------------------ claimed status
async function refreshClaimed(fresh = []) {
  if (!CONFIG.PORTAL) {
    S.claimed = new Set();
  } else {
    const c = (functionName) => ({ address: CONFIG.PORTAL, abi: portalAbi, functionName });
    const [map, paused, owner, root] = await pub.multicall({ contracts: [c("claimedMap"), c("paused"), c("owner"), c("merkleRoot")], allowFailure: false });
    S.paused = paused;
    S.owner = getAddress(owner);
    if (root.toLowerCase() !== CONFIG.ROOT.toLowerCase()) console.warn("The page's data doesn't match the portal's Merkle root.");
    S.claimed = new Set();
    map.forEach((word, w) => {
      for (let b = 0; b < 256; b++) if ((word >> BigInt(b)) & 1n) S.claimed.add(w * 256 + b);
    });
  }
  S.open = !!CONFIG.PORTAL && !S.paused;
  document.querySelectorAll("#collage .p").forEach((el) => el.classList.toggle("on", S.claimed.has(Number(el.dataset.id))));
  fresh.forEach((id) => {
    const el = document.querySelector(`#collage .p[data-id="${id}"]`);
    if (el) { el.classList.remove("just"); void el.offsetWidth; el.classList.add("just"); }
  });
  const n = S.claimed.size;
  $("bar").style.width = `${(n / CONFIG.TOTAL) * 100}%`;
  $("count").innerHTML = !CONFIG.PORTAL
    ? `<b>0</b> of ${fmt(CONFIG.TOTAL)} claimed fully onchain · portal opening soon`
    : `<b>${fmt(n)}</b> of ${fmt(CONFIG.TOTAL)} claimed fully onchain${S.paused ? " · portal paused" : ""}`;
  applyFilter();
}

// ------------------------------------------------------------------ your punks
let loadSeq = 0;
async function loadMine() {
  const box = $("yours");
  if (!S.account) { box.hidden = true; S.mine = []; return; }
  box.hidden = false;
  $("yoursSub").textContent = "Loading your Undead Punks from Base…";
  const who = S.account;
  const run = ++loadSeq;
  // Read the whole list at one block: a burn moves the wallet's last token into the burned slot, so chunks read at
  // different blocks (the public RPC splits big multicalls) could list a punk twice or miss one. Two blocks back
  // so every node behind the load balancer has it.
  const latest = await pub.getBlockNumber();
  let blockNumber = latest > 2n ? latest - 2n : latest;
  if (blockNumber < S.minBlock) blockNumber = S.minBlock;
  const n = await pub.readContract({ address: CONFIG.UNDEAD, abi: undeadAbi, functionName: "balanceOf", args: [who], blockNumber });
  const ids = n === 0n ? [] : await pub.multicall({
    contracts: Array.from({ length: Number(n) }, (_, i) => ({ address: CONFIG.UNDEAD, abi: undeadAbi, functionName: "tokenOfOwnerByIndex", args: [who, BigInt(i)] })),
    allowFailure: false,
    blockNumber,
  });
  if (who !== S.account || run !== loadSeq) return; // a newer load started meanwhile
  const nums = [...new Set(ids.map(Number))];
  const waiting = nums.filter((t) => t >= 1 && t <= CONFIG.TOTAL).sort((a, b) => a - b);
  const onchain = nums.filter((t) => t > CONFIG.OFFSET && t <= CONFIG.OFFSET + CONFIG.TOTAL).map((t) => t - CONFIG.OFFSET).sort((a, b) => a - b);
  let causes = [];
  if (onchain.length && CONFIG.RENDERER) {
    causes = await pub.multicall({
      contracts: onchain.map((id) => ({ address: CONFIG.RENDERER, abi: rendererAbi, functionName: "causeOf", args: [BigInt(newIdOf(id))] })),
      allowFailure: true,
    });
  }
  S.mine = [...waiting.map((id) => ({ id, done: false })), ...onchain.map((id, k) => ({ id, done: true, cause: causes[k]?.result }))];
  const parts = [];
  if (waiting.length) parts.push(`${waiting.length} waiting to go fully onchain.`);
  if (onchain.length) parts.push(`${onchain.length} already fully onchain.`);
  $("yoursSub").textContent = parts.length ? parts.join(" ") : "This wallet doesn't hold any Undead Punks.";
  $("yoursBody").innerHTML = S.mine.map((t) => `
    <div class="ycard${t.done ? " done" : ""}" data-id="${t.id}">
      <img alt="Undead Punk #${t.id}">
      <div>Undead Punk #${t.id}</div>
      ${t.done ? `<div class="cod">${esc(t.cause || "Fully onchain")}</div><button class="btn" data-wake="${t.id}">Wake</button>` : `<button class="btn" data-claim="${t.id}">Transition</button>`}
    </div>`).join("");
  $("yoursBody").querySelectorAll(".ycard").forEach(async (c) => {
    const id = Number(c.dataset.id);
    c.querySelector("img").onclick = () => openModal(id);
    const d = await dataOf(id);
    c.querySelector("img").src = svgUrl(punkSVG(d.art, c.classList.contains("done") ? null : "ffffff")); // white until transitioned
  });
  $("yoursBody").querySelectorAll("[data-claim]").forEach((b) => (b.onclick = () => claim([Number(b.dataset.claim)], $("out"))));
  $("yoursBody").querySelectorAll("[data-wake]").forEach((b) => (b.onclick = () => {
    const id = Number(b.dataset.wake);
    S.awake.has(id) ? openModal(id) : openWake(id);
  }));
  updateMine();
}

function updateMine() {
  const waiting = S.mine.filter((t) => !t.done).map((t) => t.id);
  const all = $("claimAll");
  all.textContent = waiting.length > 1 ? `Transition all ${waiting.length}` : "Transition all";
  all.disabled = S.busy || !S.open || waiting.length === 0;
  all.onclick = () => claim(waiting, $("out"));
  document.querySelectorAll("#yoursBody [data-claim]").forEach((b) => (b.disabled = S.busy || !S.open));
  document.querySelectorAll("#yoursBody [data-wake]").forEach((b) => {
    const on = S.awake.has(Number(b.dataset.wake));
    b.textContent = on ? "Awake" : "Wake";
    b.classList.toggle("awake", on);
    b.title = on ? "Talk to this AI agent or edit it" : S.awakeOk ? "Wake this punk as an AI agent" : "Checking which punks are awake…";
    b.disabled = !on && (S.busy || !S.awakeOk);
  });
  $("ackRow").hidden = waiting.length === 0;
  if (!S.open && waiting.length && !S.busy) {
    $("out").className = "note";
    $("out").textContent = CONFIG.PORTAL ? "The portal is paused right now." : "The portal isn't open yet. Your punks will be ready to transition at launch.";
  }
}

// ------------------------------------------------------------------ collage
function buildCollage() {
  const html = [];
  for (const [id] of INDEX) {
    const k = id - 1;
    html.push(`<button class="p" data-id="${id}" style="--c:${k % 42};--r:${Math.floor(k / 42)}" title="Undead Punk #${id}" aria-label="Undead Punk #${id}"></button>`);
  }
  $("collage").innerHTML = html.join("");
  $("collage").addEventListener("click", (e) => {
    const p = e.target.closest(".p");
    if (p) openModal(Number(p.dataset.id));
  });
}

// A trait matches when one of its words starts with the search ("Ape" finds Ape, not Vape), when the trait's name
// does ("Smoking" finds every smoker), or when the whole "Name: Value" does ("Eyes: Mog").
function traitMatch(attr, q) {
  const a = attr.toLowerCase(), i = a.indexOf(": ");
  const name = i < 0 ? "" : a.slice(0, i), value = i < 0 ? a : a.slice(i + 2);
  return a.startsWith(q) || (name && name.startsWith(q)) || value.startsWith(q) ||
    value.split(/[\s-]+/).some((w) => w.startsWith(q));
}

function applyFilter() {
  const q = $("search").value.trim().toLowerCase().replace(/^#/, "");
  const f = S.filter;
  const box = $("collage");
  const byNumber = /^\d+$/.test(q);
  let hits = 0;
  box.querySelectorAll(".p.hit").forEach((el) => el.classList.remove("hit"));
  const filtering = (q && !byNumber) || f !== "all";
  box.classList.toggle("filtering", filtering);
  if (filtering) {
    for (const [id, , attrs] of INDEX) {
      const claimed = S.claimed.has(id);
      const okF = f === "all" || (f === "awake" ? S.awake.has(id) : f === "claimed" ? claimed : !claimed);
      const okQ = !q || byNumber || attrs.some((a) => traitMatch(a, q)) || S.names.get(id)?.toLowerCase().includes(q) || (claimed && "fully onchain".startsWith(q)) ||
        (q.length > 1 && S.awake.has(id) && ["ai agent", "agent", "awake"].some((w) => w.startsWith(q)));
      const m = okF && okQ;
      if (m) hits++;
      box.children[id - 1].classList.toggle("match", m);
    }
  }
  const note = $("searchNote");
  if (byNumber) {
    const id = Number(q);
    if (id >= 1 && id <= CONFIG.TOTAL) {
      const el = box.children[id - 1];
      el.classList.add("hit");
      note.textContent = `Undead Punk #${id}: ${S.claimed.has(id) ? "claimed fully onchain" : "not claimed yet"}. Press Enter to open it.`;
    } else note.textContent = `There are ${fmt(CONFIG.TOTAL)} Undead Punks (#1 to #${CONFIG.TOTAL}).`;
  } else note.textContent = filtering ? `${fmt(hits)} Undead Punk${hits === 1 ? "" : "s"} match.` : "";
}

// ------------------------------------------------------------------ token view
// Downloads: png/<id>.png and gif/<id>.gif (480 px, the new art); the GIF button only for punks that move.
let stillSet;
const stills = () => (stillSet ??= fetch("gif/still.json").then((r) => r.json()).then((a) => new Set(a)).catch(() => null));

async function openModal(id) {
  S.modalId = id;
  const claimed = S.claimed.has(id);
  const tokenId = claimed ? newIdOf(id) : id;
  showName(id, false);
  $("mToken").textContent = claimed ? `#${fmt(tokenId)} (fully onchain)` : `#${id} (old token, not claimed yet)`;
  $("mState").textContent = claimed ? "Fully onchain on Base" : "How it will look fully onchain";
  $("mState").className = "m-state" + (claimed ? " on" : "");
  $("mPage").href = `punk/${id}/`;
  $("mOS").href = CONFIG.opensea(tokenId);
  // built on click, so it uses the name, cause and agent known by then
  $("mX").onclick = (e) => {
    e.currentTarget.href = xPostUrl({ id, claimed, nick: S.names.get(id), awake: S.awake.has(id),
      cause: $("mCauseRow").hidden ? "" : $("mCause").textContent });
  };
  $("mX").href = xPostUrl({ id, claimed, nick: S.names.get(id), awake: S.awake.has(id) });
  $("mOwner").textContent = "…";
  $("mCauseRow").hidden = true;
  $("mOut").textContent = "";
  showAgent(id, false);
  $("mClaim").hidden = true;
  $("mAckRow").hidden = true;
  $("mImg").removeAttribute("src");
  $("mPng").href = `png/${id}.png`;
  $("mPng").download = `undead-punk-${id}.png`;
  $("mGif").href = `gif/${id}.gif`;
  $("mGif").download = `undead-punk-${id}.gif`;
  $("mGif").hidden = true;
  stills().then((s) => { if (S.modalId === id) $("mGif").hidden = !s || s.has(id); });
  if (!$("modal").open) $("modal").showModal();

  const d = await dataOf(id);
  if (S.modalId !== id) return;
  $("mImg").src = svgUrl(punkSVG(d.art));
  const t = decodeTraits(d.traits);
  // each trait searches the wall for every punk that has it ("Count: 3" in full, so it isn't read as punk #3)
  $("mTraits").innerHTML = t.attrs.map(([k, v]) =>
    `<li><button type="button" data-q="${esc(k === "Count" ? `${k}: ${v}` : v)}" title="Show every punk with ${esc(v)}"><span>${esc(k)}:</span> ${esc(v)}</button></li>`).join("");

  try {
    const owner = getAddress(await pub.readContract({ address: CONFIG.UNDEAD, abi: undeadAbi, functionName: "ownerOf", args: [BigInt(tokenId)] }));
    if (S.modalId !== id) return;
    const you = S.account && owner === S.account;
    $("mOwner").innerHTML = `<a href="${CONFIG.explorer}/address/${owner}" target="_blank" rel="noopener">${you ? "You" : short(owner)}</a>`;
    if (!you) displayName(owner).then((n) => { if (n && S.modalId === id) $("mOwner").querySelector("a").textContent = n; });
    showAgent(id, you);
    showName(id, you);
    if (you && !claimed) {
      $("mClaim").hidden = false;
      $("mAckRow").hidden = false;
      $("mAck").checked = $("ack").checked; // one acknowledgement, shared with the box above the wall
      const ready = () => ($("mClaim").disabled = !S.open || S.busy || !$("mAck").checked);
      $("mAck").onchange = () => { $("ack").checked = $("mAck").checked; $("ack").onchange?.(); ready(); };
      ready();
      $("mClaim").onclick = async () => { $("modal").close(); await claim([id], $("out")); };
      if (!S.open) $("mOut").textContent = "The portal isn't open yet.";
    }
  } catch {
    $("mOwner").textContent = "—";
  }
  if (claimed && CONFIG.RENDERER) {
    try {
      const c = await pub.readContract({ address: CONFIG.RENDERER, abi: rendererAbi, functionName: "causeOf", args: [BigInt(tokenId)] });
      if (S.modalId !== id) return;
      $("mCause").textContent = c;
      $("mCauseRow").hidden = false;
    } catch {}
  }
}

// ------------------------------------------------------------------ AI agents
async function refreshAwake() {
  try {
    const map = await loadAwake();
    S.awake = new Map([...S.woken, ...map]); // keep the ones woken here, in case the list is behind
    S.awakeOk = true;
  } catch (e) {
    S.awakeOk = false; // unknown: no waking until the list loads, so a punk can't get a second agent
    throw e;
  } finally {
    updateMine();
    if (S.filter === "awake" || $("search").value) applyFilter();
    if ($("modal").open) showAgent(S.modalId, $("mOwner").textContent === "You");
  }
}

/** The agent part of the punk popup: its agent number and Talk for everyone, Wake or Edit for the holder. */
function showAgent(id, you) {
  const agent = S.awake.get(id);
  $("mAgentRow").hidden = $("mTalk").hidden = !agent;
  if (agent) {
    $("mAgent").textContent = `Awake, agent #${fmt(agent)}`;
    $("mTalk").href = talkUrl(id);
  }
  const b = $("mWake");
  b.hidden = !you || !S.claimed.has(id);
  b.textContent = agent ? "Edit personality" : "Wake as AI agent";
  b.disabled = S.busy || (!agent && !S.awakeOk);
  b.onclick = () => { $("modal").close(); openWake(id); };
  showWallet(id, you, !!agent);
}

/** The punk's own wallet: its address and balance for everyone; create and withdraw for the holder. */
async function showWallet(id, you, awake) {
  for (const x of ["mWalletRow", "mMake", "mTake", "mWalletNote"]) $(x).hidden = true;
  if (!awake) return;
  const run = (showWallet.run = (showWallet.run || 0) + 1);
  let a;
  try { a = await readAccount(pub, id); } catch (e) { console.warn("wallet:", e.message); return; }
  if (run !== showWallet.run || S.modalId !== id) return;
  const eth = Number(a.wei / 10n ** 9n) / 1e9;
  $("mWallet").innerHTML = `<a href="${CONFIG.explorer}/address/${a.address}" target="_blank" rel="noopener">${short(a.address)}</a> · ` +
    (a.ready || a.wei ? `${eth.toLocaleString("en-US", { maximumFractionDigits: 6 })} ETH` : "not created yet");
  $("mWalletRow").hidden = false;
  $("mWalletNote").hidden = !you;
  $("mMake").hidden = !you || a.ready;
  $("mTake").hidden = !you || !a.ready || !a.wei;
  $("mMake").disabled = $("mTake").disabled = S.busy;
  $("mMake").onclick = () => walletTx(id, "Create its wallet", (x) => (x.ready ? null : createTx(id, x)), `Undead Punk #${id} has its own wallet.`);
  $("mTake").onclick = () => walletTx(id, "Withdraw", (x) => (x.wei ? withdrawTx(x, S.account) : null), "The ETH is back in your wallet.");
}

async function walletTx(id, label, make, done) {
  if (S.busy) return;
  const here = () => S.modalId === id && $("modal").open;
  S.busy = true;
  $("mMake").disabled = $("mTake").disabled = $("mWake").disabled = true;
  updateMine();
  let text = done, kind = "good";
  try {
    const owner = await pub.readContract({ address: CONFIG.UNDEAD, abi: undeadAbi, functionName: "ownerOf", args: [BigInt(newIdOf(id))] });
    if (getAddress(owner) !== S.account) throw new Error("This wallet doesn't hold that Undead Punk anymore.");
    const tx = make(await readAccount(pub, id)); // read again: someone else may have created it
    if (tx) await sendAndWait(tx, $("mOut"), label);
  } catch (e) {
    console.error(e);
    text = errText(e); kind = "bad";
  }
  S.busy = false;
  updateMine();
  const out = here() ? $("mOut") : $("out");
  out.className = `note ${kind}`; out.textContent = text;
  if (here()) showAgent(id, true);
}

// ------------------------------------------------------------------ official names
async function refreshNames() {
  if (!namesOn()) return;
  try { S.names = await loadNames(pub); } catch (e) { return console.warn("names:", e.message); }
  if ($("search").value) applyFilter();
  if ($("modal").open) showName(S.modalId, $("mOwner").textContent === "You");
}

function showName(id, you) {
  const nick = S.names.get(id);
  $("mName").textContent = `Undead Punk #${id}${nick ? ` · ${nick}` : ""}`;
  const b = $("mNameIt");
  b.hidden = !you || !namesOn() || !S.claimed.has(id);
  b.disabled = S.busy;
  b.textContent = nick ? "Change its name" : "Give it a name";
  b.onclick = () => { $("modal").close(); openNaming(id); };
}

const N = { run: 0, check: 0, id: 0, nick: "", price: null, ok: false };
const nSay = (text, kind = "") => { $("nOut").className = `note ${kind}`; $("nOut").textContent = text; };
const nReady = () => { $("nGo").disabled = S.busy || !N.ok || N.price === null; $("nRemove").disabled = $("nName").disabled = S.busy; };

async function openNaming(id) {
  const run = ++N.run;
  Object.assign(N, { id, nick: S.names.get(id) || "", price: null, ok: false });
  $("nTitle").textContent = N.nick ? `Rename Undead Punk #${id}` : `Name Undead Punk #${id}`;
  $("nName").value = "";
  $("nFree").textContent = ""; $("nMore").textContent = "";
  $("nGo").textContent = "Reading the price…"; $("nGo").hidden = false;
  $("nRemove").hidden = !N.nick;
  $("nImg").removeAttribute("src");
  nSay(""); nReady();
  if (!$("naming").open) $("naming").showModal();
  $("nName").focus();
  try {
    const [d, price, nick] = await Promise.all([dataOf(id), priceNow(pub), nameOf(pub, id)]);
    const dollars = await usd(pub, price);
    if (run !== N.run) return;
    N.price = price; N.nick = nick;
    $("nRemove").hidden = !nick;
    $("nImg").src = svgUrl(punkSVG(d.art));
    $("nGo").textContent = price ? `Name it for ${formatEther(price)} ETH` : "Name it, free";
    $("nMore").textContent = [price && dollars ? `${dollars[0].toUpperCase()}${dollars.slice(1)}, plus gas.` : "", nick ? `Its name now is ${nick}. Changing it costs the price again, and the old name becomes free for others.` : "",
      S.awake.has(id) ? "Your wallet asks twice: first for the name, then (only gas) to add it to the AI agent." : ""].filter(Boolean).join(" ");
  } catch (e) {
    if (run !== N.run) return;
    console.error(e);
    nSay("Couldn't read the price from Base. Close this and try again.", "bad");
  }
  nReady();
}

function checkName() {
  const c = ++N.check, name = $("nName").value.trim();
  const tell = (text, kind) => { $("nFree").className = `note ${kind}`; $("nFree").textContent = text; };
  N.ok = false; nReady();
  if (!name) return tell("", "");
  const bad = name === N.nick ? "That's already its name." : badName(name);
  if (bad) return tell(bad, "bad");
  tell("Checking…", "");
  setTimeout(async () => {
    if (c !== N.check) return;
    try {
      const by = await takenBy(pub, name);
      if (c !== N.check) return;
      N.ok = !by || by === N.id;
      tell(N.ok ? `${name} is available.` : `Taken by Undead Punk #${by}. Try another one.`, N.ok ? "good" : "bad");
    } catch (e) { if (c === N.check) { console.error(e); tell("Couldn't check this name. Type it again in a moment.", "bad"); } }
    nReady();
  }, 350);
}

/** Put the name in the agent's file, so other sites and AI chats use it too. Old files only get the new title. */
async function nameAgent(id, nick) {
  const agent = S.awake.get(id);
  const file = uriToFile(await pub.readContract({ address: CONFIG.REGISTRY, abi: registryAbi, functionName: "tokenURI", args: [BigInt(agent)] }));
  if (!file) return;
  const next = withName(Array.isArray(file.personalityTraits) ? withPersona(file, partsOf(file), nick) : file, id, nick);
  await sendAndWait({ to: CONFIG.ADAPTER, data: editData(agent, withNumber(next, agent)) }, $("nOut"), "Add it to the AI agent");
}

async function doName(nick) { // "" removes the name
  if (S.busy || (nick && !N.ok)) return;
  const { run, id, price } = N;
  S.busy = true;
  updateMine(); nReady();
  let text = nick ? `Undead Punk #${id} is now ${nick}.` : `Undead Punk #${id} has no name anymore.`, kind = "good", saved = false;
  try {
    const owner = await pub.readContract({ address: CONFIG.UNDEAD, abi: undeadAbi, functionName: "ownerOf", args: [BigInt(newIdOf(id))] });
    if (getAddress(owner) !== S.account) throw new Error("This wallet doesn't hold that Undead Punk anymore.");
    if (nick) {
      if ((await priceNow(pub)) !== price) throw new Error("The price just changed. Close this and open it again.");
      const by = await takenBy(pub, nick);
      if (by && by !== id) throw new Error(`Somebody just took that name for Undead Punk #${by}.`);
      if ((await pub.getBalance({ address: S.account })) < price) throw new Error(`This wallet needs ${formatEther(price)} ETH on Base, plus a little for gas.`);
    }
    await sendAndWait(nick ? setNameTx(id, nick, price) : removeNameTx(id), $("nOut"), nick ? "Name it" : "Remove the name");
    saved = true;
    nick ? S.names.set(id, nick) : S.names.delete(id);
  } catch (e) { console.error(e); text = errText(e); kind = "bad"; }
  if (saved && S.awake.has(id)) {
    try { await nameAgent(id, nick); }
    catch (e) { console.error(e); text += " The AI agent doesn't show it yet: open Edit personality and save to finish."; }
  }
  S.busy = false;
  updateMine(); nReady();
  if (saved) { N.ok = false; nReady(); if ($("search").value) applyFilter(); }
  if (run === N.run) { nSay(text, kind); if (saved) { $("nGo").hidden = $("nRemove").hidden = true; $("nName").disabled = true; $("nFree").textContent = ""; } }
  else { $("out").className = `note ${kind}`; $("out").textContent = text; }
}

// The wake / edit window. W.saved = the text onchain now (null when the punk isn't awake).
const W = { run: 0, id: 0, agent: null, base: null, saved: null, account: null, nick: "", ready: false };
const FORM = ["pTag", "pHi", "pStory", "pTraits", "pStyle", "pQuirks", "pKnow"];
const readForm = () => ({ tagline: $("pTag").value.trim(), greeting: $("pHi").value.trim(), backstory: $("pStory").value.trim(), personalityTraits: lines($("pTraits").value),
  communicationStyle: $("pStyle").value.trim(), quirks: lines($("pQuirks").value), knowledge: $("pKnow").value.trim() });
const fillForm = (p) => { const v = p ? [p.tagline, p.greeting, p.backstory, p.personalityTraits.join("\n"), p.communicationStyle, p.quirks.join("\n"), p.knowledge] : []; FORM.forEach((k, i) => ($(k).value = v[i] || "")); };
const say = (text, kind = "") => { $("wOut").className = `note ${kind}`; $("wOut").textContent = text; };

function wakeReady() {
  const p = readForm(), text = describe(p, W.nick), n = W.ready && p.backstory ? text.length : 0;
  $("wCount").textContent = W.ready ? `${fmt(n)} of ${fmt(MAX_TEXT)} characters` : "";
  $("wCount").classList.toggle("over", n > MAX_TEXT);
  const same = W.saved !== null && text === W.saved && W.base.name === withName({}, W.id, W.nick).name;
  $("wGo").disabled = S.busy || !n || n > MAX_TEXT || same || (!W.agent && !$("wAck").checked);
}

async function openWake(id) {
  const run = ++W.run;
  const agent = S.awake.get(id) || null;
  Object.assign(W, { id, agent, base: null, saved: null, account: null, ready: false });
  $("wTitle").textContent = agent ? `Edit Undead Punk #${id}` : `Wake Undead Punk #${id}`;
  $("wIntro").textContent = agent
    ? "This is what your punk knows and how it talks. Change anything, then save it onchain."
    : "Your punk becomes an AI agent people can talk to. This is what it knows and how it talks. Change anything, now or later.";
  $("wAckRow").hidden = !!agent;
  $("wAck").checked = false;
  $("wGo").textContent = agent ? "Save onchain" : `Wake #${id}`;
  $("wGo").hidden = false;
  $("wTalk").hidden = true;
  $("wStory").hidden = true;
  fillForm(null);
  $("wForm").disabled = true;
  $("wImg").removeAttribute("src");
  say("Reading this punk…");
  wakeReady();
  if (!$("wake").open) $("wake").showModal();
  try {
    const d = await dataOf(id);
    const cause = await pub.readContract({ address: CONFIG.RENDERER, abi: rendererAbi, functionName: "causeOf", args: [BigInt(newIdOf(id))] });
    const [account, nick] = await Promise.all([accountOf(pub, id), nameOf(pub, id)]);
    const uri = agent && await pub.readContract({ address: CONFIG.REGISTRY, abi: registryAbi, functionName: "tokenURI", args: [BigInt(agent)] });
    if (run !== W.run) return;
    const attrs = decodeTraits(d.traits).attrs;
    const fresh = suggest(id, attrs, cause), file = uri ? uriToFile(uri) : null;
    W.base = file || newFile(id, attrs, cause);
    W.saved = file ? file.description : null;
    W.account = account;
    W.nick = nick;
    W.ready = true;
    $("wImg").src = svgUrl(punkSVG(d.art));
    fillForm(file ? partsOf(file, fresh) : fresh);
    $("wForm").disabled = false;
    say(file && !Array.isArray(file.personalityTraits) ? "Your punk's story is kept. The new parts are suggestions, so change what you like, then save." : "");
    $("wStory").hidden = false;
    $("wStory").onclick = () => { if (!$("wForm").disabled) { fillForm(fresh); wakeReady(); } };
  } catch (e) {
    if (run !== W.run) return;
    console.error(e);
    say("Couldn't read this punk from Base. Close this and try again.", "bad");
  }
  wakeReady();
}

async function doWake() {
  if (S.busy || !W.ready) return;
  const { run, id, agent, base, account, nick } = W, parts = readForm();
  const here = () => run === W.run; // the window is still open on this punk
  S.busy = true;
  updateMine(); wakeReady();
  $("wForm").disabled = true;
  try {
    const owner = await pub.readContract({ address: CONFIG.UNDEAD, abi: undeadAbi, functionName: "ownerOf", args: [BigInt(newIdOf(id))] });
    if (getAddress(owner) !== S.account) throw new Error("This wallet doesn't hold that Undead Punk anymore.");
    if (!agent) {
      say("Checking that it isn't awake already…");
      try { await refreshAwake(); } catch { throw new Error("Couldn't check whether this punk is already awake. Try again in a minute."); }
      if (S.awake.has(id)) throw new Error("This punk is already awake. Close this and open it again to edit it.");
    }
    const file = withName(withWallet(withPersona(base, parts, nick), account), id, nick);
    const data = agent ? editData(agent, withNumber(file, agent)) : wakeData(id, file);
    const rc = await sendAndWait({ to: CONFIG.ADAPTER, data }, $("wOut"), agent ? "Save" : `Wake Undead Punk #${id}`);
    if (!agent) {
      const b = rc.logs.map(readBound).find((x) => x && x[0] === id);
      if (b) { S.woken.set(...b); S.awake.set(...b); }
    }
    const msg = agent ? `Undead Punk #${id} has its new personality.`
      : `Undead Punk #${id} is awake${S.awake.has(id) ? `, agent #${fmt(S.awake.get(id))}` : ""}. AgentNFTs can take a while to show it.`;
    $("out").className = "note good"; $("out").textContent = msg;
    if (here()) {
      say(msg, "good");
      W.ready = false; // saved: open it again to change it
      $("wGo").hidden = $("wAckRow").hidden = $("wStory").hidden = true;
      $("wTalk").href = talkUrl(id); $("wTalk").hidden = false;
    }
  } catch (e) {
    console.error(e);
    if (here()) { $("wForm").disabled = false; say(errText(e), "bad"); }
    else { $("out").className = "note bad"; $("out").textContent = errText(e); }
  } finally {
    S.busy = false;
    updateMine(); wakeReady();
  }
}

// "Decode" reveal: each punk starts as noise in its own colors and every pixel locks in (about 2.5 s, one punk a beat
// after the other), then the real animated punk takes over and its Cause Of Death types in. The build also gives a
// slow node time to catch up before the cause is read.
const BUILD_MS = 2500;
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
let revealRun = 0;

function decodeFrame(ctx, { n, g }, cols, t) {
  const tick = Math.floor(t * 40);
  for (let i = 0; i < g.length; i++) {
    const x = i % n, y = (i / n) | 0;
    ctx.fillStyle = t >= 0.15 + rnd(x * 7 + y * 131) * 0.75 ? g[i] : cols[Math.floor(rnd(i + tick * 977) * cols.length)];
    ctx.fillRect(x, y, 1, 1);
  }
}

function buildPunk(fig, art, delay, run) {
  const canvas = fig.querySelector("canvas"), img = fig.querySelector("img");
  img.src = svgUrl(punkSVG(art));
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    canvas.hidden = true; img.hidden = false;
    return Promise.resolve();
  }
  const grid = pixelGrid(art), cols = [...new Set(grid.g)];
  const ctx = canvas.getContext("2d");
  ctx.setTransform(canvas.width / grid.n, 0, 0, canvas.height / grid.n, 0, 0);
  decodeFrame(ctx, grid, cols, 0);
  return new Promise((done) => {
    const t0 = performance.now() + delay;
    const frame = (now) => {
      if (run !== revealRun) return done();
      const t = Math.max(0, (now - t0) / BUILD_MS);
      decodeFrame(ctx, grid, cols, Math.min(1, t));
      if (t < 1) return requestAnimationFrame(frame);
      img.hidden = false; canvas.hidden = true; // the real animated punk takes over
      done();
    };
    requestAnimationFrame(frame);
  });
}

function typeCause(b, text, run) {
  let k = 0;
  const step = () => {
    if (run !== revealRun) return;
    b.innerHTML = esc(text.slice(0, ++k)) + (k < text.length ? '<span class="cur"></span>' : "");
    if (k < text.length) setTimeout(step, 70);
  };
  setTimeout(step, 200);
}

async function reveal(ids, known = {}) {
  const run = ++revealRun;
  const list = $("revealList");
  list.innerHTML = ids.map((id) => `<figure data-id="${id}"><div class="rv"><canvas width="120" height="120"></canvas><img alt="" hidden></div>` +
    `<figcaption>Undead Punk #${id}<br>Cause Of Death<b><span class="cur"></span></b></figcaption></figure>`).join("");
  $("reveal").showModal();
  const fig = (id) => list.querySelector(`figure[data-id="${id}"]`);
  const stagger = Math.min(180, 1200 / ids.length);
  const built = Object.fromEntries(ids.map((id, k) => [id, dataOf(id).then((d) => buildPunk(fig(id), d.art, k * stagger, run))]));
  // Type each cause once its punk is built and the cause is known.
  const show = (id, text) => built[id].then(() => typeCause(fig(id).querySelector("b"), text, run));
  for (const id of ids) if (known[id]) show(id, known[id]);
  // Any cause not in the receipt: read it onchain, retrying while the node catches up with the claim's block.
  let left = ids.filter((id) => !known[id]);
  for (let tries = 0; left.length && CONFIG.RENDERER && tries < 6 && run === revealRun; tries++) {
    if (tries) await new Promise((r) => setTimeout(r, 2000));
    const res = await pub.multicall({
      contracts: left.map((id) => ({ address: CONFIG.RENDERER, abi: rendererAbi, functionName: "causeOf", args: [BigInt(newIdOf(id))] })),
      allowFailure: true,
    }).catch(() => []);
    left = left.filter((id, k) => {
      if (!res[k]?.result) return true;
      show(id, res[k].result);
      return false;
    });
  }
  for (const id of left) show(id, "—");
}

// ------------------------------------------------------------------ simulation (localhost only)
function setupSim() {
  if (!CONFIG.sim) return;
  const bar = $("simBar");
  bar.hidden = false;
  bar.innerHTML = `SIMULATION on a local Base fork · no real funds · act as
    <input id="simAddr" placeholder="holder address 0x…" spellcheck="false">
    <button id="simUse">Use</button> <button id="simRandom">Random holder</button> <button id="simBig">Biggest holder</button>`;
  const use = async (a) => {
    if (!isAddress(a)) return alert("Not an address");
    await pub.request({ method: "anvil_setBalance", params: [a, "0x" + parseEther("1").toString(16)] });
    $("simAddr").value = a;
    await setAccount(a);
  };
  const ownerOf = (id) => pub.readContract({ address: CONFIG.UNDEAD, abi: undeadAbi, functionName: "ownerOf", args: [BigInt(id)] });
  $("simUse").onclick = () => use($("simAddr").value.trim());
  $("simRandom").onclick = async () => {
    for (let k = 0; k < 40; k++) {
      const id = 1 + Math.floor(Math.random() * CONFIG.TOTAL);
      if (S.claimed.has(id)) continue;
      try { return use(await ownerOf(id)); } catch {}
    }
  };
  $("simBig").onclick = async () => {
    const owners = await pub.multicall({ contracts: Array.from({ length: 300 }, (_, i) => ({ address: CONFIG.UNDEAD, abi: undeadAbi, functionName: "ownerOf", args: [BigInt(i + 1)] })), allowFailure: true });
    const count = new Map();
    owners.forEach((o) => o.result && count.set(o.result, (count.get(o.result) || 0) + 1));
    use([...count.entries()].sort((a, b) => b[1] - a[1])[0][0]);
  };
}

// ------------------------------------------------------------------ boot
$("connect").addEventListener("click", (e) => {
  if (CONFIG.sim) return $("simAddr")?.focus();
  wallet.open(e.currentTarget);
});
$("mClose").onclick = () => $("modal").close();
$("mTraits").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-q]");
  if (!b) return;
  $("modal").close();
  $("search").value = b.dataset.q;
  syncClear();
  applyFilter();
  $("search").scrollIntoView({ behavior: "smooth", block: "start" });
});
$("modal").addEventListener("click", (e) => { if (e.target === $("modal")) $("modal").close(); });
$("wForm").addEventListener("input", wakeReady);
$("wAck").onchange = wakeReady;
$("wGo").onclick = doWake;
$("wClose").onclick = () => $("wake").close();
$("wake").addEventListener("close", () => W.run++);
$("nName").addEventListener("input", checkName);
$("nName").addEventListener("keydown", (e) => { if (e.key === "Enter" && !$("nGo").disabled) $("nGo").click(); });
$("nGo").onclick = () => doName($("nName").value.trim());
$("nRemove").onclick = () => doName("");
$("nClose").onclick = () => $("naming").close();
$("naming").addEventListener("close", () => { N.run++; N.check++; });
$("revealClose").onclick = () => { revealRun++; $("reveal").close(); };
// Localhost only: ?reveal=476,1194 opens the reveal for those (already claimed) punks, to check the animation.
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get("reveal"))
  reveal(new URLSearchParams(location.search).get("reveal").split(",").map(Number).filter((n) => n >= 1 && n <= 1666));
const syncClear = () => ($("searchClear").hidden = !$("search").value);
$("search").addEventListener("input", () => { syncClear(); applyFilter(); });
$("searchClear").onclick = () => {
  $("search").value = "";
  syncClear();
  applyFilter();
  if (location.search.includes("q=")) history.replaceState(null, "", location.pathname); // drop ?q= from a trait link
  $("search").focus();
};
$("searchForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("search").value.trim().replace(/^#/, "");
  if (/^\d+$/.test(q) && +q >= 1 && +q <= CONFIG.TOTAL) {
    $("collage").children[+q - 1].scrollIntoView({ behavior: "smooth", block: "center" });
    openModal(+q);
  }
});
document.querySelectorAll(".filters .chip").forEach((b) => (b.onclick = () => {
  S.filter = b.dataset.f;
  document.querySelectorAll(".filters .chip").forEach((c) => c.classList.toggle("on", c === b));
  applyFilter();
}));
$("ack").onchange = () => { if ($("out").classList.contains("bad")) $("out").textContent = ""; };
if (matchMedia("(max-width: 700px)").matches) $("search").placeholder = "Search # or trait (e.g. 420, Zombie)";
setupSim();
$("connect").textContent = CONFIG.sim ? "Simulation" : "Connect Wallet";
const link = (a) => `<a href="${CONFIG.explorer}/address/${a}" target="_blank" rel="noopener">${short(a)}</a>`;
$("contracts").innerHTML = `The Undead Punks ${link(CONFIG.UNDEAD)}` +
  (CONFIG.PORTAL ? ` · Portal ${link(CONFIG.PORTAL)} · Renderer ${link(CONFIG.RENDERER)}` : " · Portal: not deployed yet (prototype)");

// Zoom the wall in and out: tile size on desktop, punks per row on phones (where the wall is sized from the width).
const ZOOM_PX = [12, 18, 24, 30, 48, 72, 96, 144];
const ZOOM_COLS = [30, 24, 20, 15, 10, 6, 4, 3];
let zoom = Math.min(ZOOM_PX.length - 1, Math.max(0, Number(localStorage.getItem("undeadZoom") ?? 3) || 0));
function setZoom(z) {
  zoom = Math.min(ZOOM_PX.length - 1, Math.max(0, z));
  const c = $("collage");
  const phone = matchMedia("(max-width: 700px)").matches;
  const t = phone ? Math.max(1, Math.floor(c.clientWidth / ZOOM_COLS[zoom])) : ZOOM_PX[zoom];
  c.style.setProperty("--t", t + "px");
  c.style.setProperty("--cols", ZOOM_COLS[zoom]);
  $("zoomOut").disabled = zoom === 0;
  $("zoomIn").disabled = zoom === ZOOM_PX.length - 1;
  localStorage.setItem("undeadZoom", zoom);
}
$("zoomIn").onclick = () => setZoom(zoom + 1);
$("zoomOut").onclick = () => setZoom(zoom - 1);
setZoom(zoom);
addEventListener("resize", () => setZoom(zoom));

(async () => {
  INDEX = await fetch("data/index.json").then((r) => r.json());
  buildCollage();
  // Trait links on the punk pages open the wall already searched: ?q=Knitted%20Cap
  const q0 = new URLSearchParams(location.search).get("q");
  if (q0) {
    $("search").value = q0.slice(0, 60);
    syncClear();
    applyFilter();
    $("search").scrollIntoView({ block: "start" });
  }
  try { await refreshClaimed(); } catch (e) {
    console.error(e);
    $("count").textContent = "Couldn't reach Base.";
  }
  updateMine();
  if (!CONFIG.sim) wallet.restore().catch(() => {}); // coming back from a punk's page: same wallet, no popup
  refreshNames();
  (async function pollAwake() { // every 2 minutes, or 15 seconds after a failed read
    if (!S.busy && !document.hidden) await refreshAwake().catch((e) => console.warn("awake list:", e.message));
    setTimeout(pollAwake, S.awakeOk ? 120_000 : 15_000);
  })();
  setInterval(() => { if (!S.busy && CONFIG.PORTAL) refreshClaimed().catch(() => {}); }, 30_000); // the wall updates live
  window.__undeadBooted = true;
})();

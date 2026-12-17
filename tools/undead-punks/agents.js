// Undead Punks as AI agents (ERC-8217): the punk's holder registers an ERC-8004 agent through the shared adapter on
// Base, tied for good to the punk's token. Whoever holds the punk controls the agent. Its file is stored onchain.
import { encodeFunctionData, decodeEventLog, parseAbi } from "../../assets/vendor/viem-2.21.54.js";
import { CONFIG } from "./config.js?v=4";

export const adapterAbi = parseAbi([
  "function register(uint8 standard, address boundAddress, uint256 tokenId, string agentURI) returns (uint256 agentId)",
  "function setAgentURI(uint256 agentId, string newURI)",
  "event AgentBound(uint256 indexed agentId, uint8 indexed standard, address indexed boundAddress, uint256 tokenId, address registeredBy)",
]);
export const registryAbi = parseAbi(["function tokenURI(uint256) view returns (string)"]);
export const MAX_TEXT = 4000;

const TOPIC = "0x1cb39fc13e08b8994b5bc1afdfe2cc88d223e5e855bfafa4b959fcdf8025664c"; // AgentBound
const word = (hex) => "0x" + hex.slice(2).toLowerCase().padStart(64, "0");
const BOUND = word(CONFIG.UNDEAD);
const ERC721 = word("0x0");

/** [punk number, agent id] from an AgentBound log, or null if it isn't a fully onchain Undead Punk. */
export function readBound(l) {
  if (l.address.toLowerCase() !== CONFIG.ADAPTER.toLowerCase() || l.topics[0]?.toLowerCase() !== TOPIC) return null;
  if (l.topics[2]?.toLowerCase() !== ERC721 || l.topics[3]?.toLowerCase() !== BOUND) return null;
  const ev = decodeEventLog({ abi: adapterAbi, data: l.data, topics: l.topics.filter(Boolean) });
  const id = Number(ev.args.tokenId) - CONFIG.OFFSET;
  return id >= 1 && id <= CONFIG.TOTAL ? [id, ev.args.agentId.toString()] : null;
}

async function rpc(method, params) {
  const r = await fetch(CONFIG.logsRpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
}

// The awake list up to SEED.block, shipped with the page. Newer wakes are read from a Base node, at most 50,000 blocks
// per request (about a day), and each browser remembers how far it got. Refresh the seed now and then.
// [punk number, agent id, block, transaction, woken by]
const SEED = { block: 70959306, awake: [
  [1494, "1237433", 70895714, "0xfa36bc01932b7b1c58ba56e72419a61bf13386f6695ef2e5fb68ea2fef0fb486", "0x9c977b3a786b05823620756c4b9f3435e1f05acf"],
  [446, "1237436", 70898907, "0xb3173a647d08934d93bc8fed22566210d7af24a5dfa9c0d0acb209e78599431e", "0x9c977b3a786b05823620756c4b9f3435e1f05acf"],
  [476, "1237437", 70898987, "0x82921f43ad123df62000753d3879d33c1c854a55f28b0a9700b7bcd7b2fbea4a", "0x9c977b3a786b05823620756c4b9f3435e1f05acf"],
  [472, "1237438", 70899042, "0xead04bbdf61d0c9a6fccbebba2934b652c665296490cac9e70ebcf4344dbb6d7", "0x9c977b3a786b05823620756c4b9f3435e1f05acf"],
  [818, "1237439", 70899080, "0x162f2f588661b42402f7810a35e52ed34166e8f743196eff0e4838f1e646d1f4", "0x9c977b3a786b05823620756c4b9f3435e1f05acf"],
  [243, "1237459", 70957877, "0x13ea9014759a93b6f46d9e5778b949e40a58cfbb7aa792f78c5b3d2111cbe5e5", "0x9c977b3a786b05823620756c4b9f3435e1f05acf"],
] };
const SPAN = 49_000;
const CACHE = "undeadAwake2";

function start() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE));
    if (!CONFIG.sim && c.block > SEED.block && Array.isArray(c.awake)) return c;
  } catch {}
  return SEED;
}

async function wakesIn(from, to, tries = 3) {
  try {
    return await rpc("eth_getLogs", [{ address: CONFIG.ADAPTER, fromBlock: "0x" + from.toString(16), toBlock: to ? "0x" + to.toString(16) : "latest", topics: [TOPIC, null, ERC721, BOUND] }]);
  } catch (e) {
    if (tries <= 1) throw e;
    await new Promise((r) => setTimeout(r, 800));
    return wakesIn(from, to, tries - 1);
  }
}

/** Every awake punk: Map(number -> { agent, block, tx, by }). Throws if any part can't be read, so nobody wakes a punk twice by
    accident. If a punk was ever woken twice, its first agent counts. */
export async function loadWakes() {
  const known = start();
  const latest = Number(await rpc("eth_blockNumber", []));
  const ranges = [];
  for (let from = known.block + 1; from <= latest; from += SPAN) ranges.push([from, from + SPAN > latest ? 0 : from + SPAN - 1]); // 0 = up to the newest
  const logs = [];
  for (let i = 0; i < ranges.length; i += 4) logs.push(...(await Promise.all(ranges.slice(i, i + 4).map((r) => wakesIn(...r)))).flat());
  const settled = latest - 300; // leave the last 10 minutes to the next read: nodes can be a little behind
  const map = new Map(known.awake.map((w) => [w[0], w])), keep = new Map(map);
  for (const l of logs) {
    const b = readBound(l);
    if (!b) continue;
    const w = [...b, Number(l.blockNumber), l.transactionHash, "0x" + l.data.slice(-40)];
    if (!map.has(w[0])) map.set(w[0], w);
    if (w[2] <= settled && !keep.has(w[0])) keep.set(w[0], w);
  }
  if (!CONFIG.sim && settled > known.block) {
    try { localStorage.setItem(CACHE, JSON.stringify({ block: settled, awake: [...keep.values()] })); } catch {}
  }
  return new Map([...map].map(([id, [, agent, block, tx, by]]) => [id, { agent, block, tx, by }]));
}
/** Map(number -> agent id) */
export const loadAwake = async () => new Map([...await loadWakes()].map(([id, w]) => [id, w.agent]));

// ------------------------------------------------------------------ the agent's file
export function fileToURI(file) {
  let s = "";
  for (const x of new TextEncoder().encode(JSON.stringify(file))) s += String.fromCharCode(x);
  return "data:application/json;base64," + btoa(s);
}

/** The agent's file if it's stored onchain, else null (a holder can point an agent anywhere). */
export function uriToFile(uri) {
  const m = /^data:application\/json;base64,(.*)$/s.exec(uri);
  if (!m) return null;
  try {
    const f = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0))));
    return f && typeof f === "object" && typeof f.description === "string" ? f : null;
  } catch { return null; }
}

export function newFile(id, attrs, cause) {
  return {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: `Undead Punk #${id}`,
    description: "",
    image: `https://${CONFIG.RENDERER.toLowerCase()}.base.w3link.io/${CONFIG.OFFSET + id}.svg`,
    services: [{ name: "web", endpoint: `https://edonchain.art/tools/undead-punks/punk/${id}/` }],
    x402Support: false,
    active: true,
    registrations: [],
    attributes: [...attrs, ["Cause Of Death", cause]].map(([trait_type, value]) => ({ trait_type, value })),
  };
}

/** The file with the agent's own number (not known yet when a punk wakes). */
export const withNumber = (file, agentId) => ({
  ...file,
  registrations: [{ agentId: Number(agentId), agentRegistry: `eip155:${CONFIG.chainId}:${CONFIG.REGISTRY}` }],
});

/** The agent's name: "Undead Punk #504", or "Undead Punk #504 - Fang" when the punk has an official name. */
export const withName = (file, id, nick) => ({ ...file, name: `Undead Punk #${id}${nick ? ` - ${nick}` : ""}` });

/** The file with the punk's own wallet address listed. */
export const withWallet = (file, address) => ({
  ...file,
  services: [...(Array.isArray(file.services) ? file.services : []).filter((s) => s?.name !== "agentWallet"), { name: "agentWallet", endpoint: `eip155:${CONFIG.chainId}:${address}` }],
});

export const wakeData = (id, file) =>
  encodeFunctionData({ abi: adapterAbi, functionName: "register", args: [0, CONFIG.UNDEAD, BigInt(CONFIG.OFFSET + id), fileToURI(file)] });
export const editData = (agentId, file) =>
  encodeFunctionData({ abi: adapterAbi, functionName: "setAgentURI", args: [BigInt(agentId), fileToURI(file)] });
export const talkUrl = (id) => `https://agentnfts.io/c/base/${CONFIG.UNDEAD.toLowerCase()}/${CONFIG.OFFSET + id}`;

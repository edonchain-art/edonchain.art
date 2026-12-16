// Undead Punks as AI agents (ERC-8217): the punk's holder registers an ERC-8004 agent through the shared adapter on
// Base, tied for good to the punk's token. Whoever holds the punk controls the agent. Its file is stored onchain.
import { encodeFunctionData, decodeEventLog, parseAbi } from "../../assets/vendor/viem-2.21.54.js";
import { CONFIG } from "./config.js?v=3";

export const adapterAbi = parseAbi([
  "function register(uint8 standard, address boundAddress, uint256 tokenId, string agentURI) returns (uint256 agentId)",
  "function setAgentURI(uint256 agentId, string newURI)",
  "event AgentBound(uint256 indexed agentId, uint8 indexed standard, address indexed boundAddress, uint256 tokenId, address registeredBy)",
]);
export const registryAbi = parseAbi(["function tokenURI(uint256) view returns (string)"]);
export const MAX_TEXT = 4000;

const TOPIC = "0x1cb39fc13e08b8994b5bc1afdfe2cc88d223e5e855bfafa4b959fcdf8025664c"; // AgentBound
const FIRST_BLOCK = 70895000; // just before the first Undead Punk woke up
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

/** Every awake punk: Map(number -> agent id). Full history from Blockscout, the last few hours straight from a Base
    node (Blockscout can lag). Throws if either can't be read, so nobody wakes a punk twice by accident. */
export async function loadAwake() {
  const logs = [];
  for (let from = FIRST_BLOCK, page = 0; page < 10; page++) {
    const j = await fetch(`https://base.blockscout.com/api?module=logs&action=getLogs&fromBlock=${from}&toBlock=latest` +
      `&address=${CONFIG.ADAPTER}&topic0=${TOPIC}&topic3=${BOUND}&topic0_3_opr=and`).then((r) => r.json());
    if (!Array.isArray(j.result)) throw new Error("awake list: " + j.message);
    logs.push(...j.result);
    if (j.result.length < 1000) break;
    from = Number(j.result[j.result.length - 1].blockNumber);
  }
  const latest = Number(await rpc("eth_blockNumber", []));
  logs.push(...await rpc("eth_getLogs", [{
    address: CONFIG.ADAPTER, fromBlock: "0x" + (latest - 9000).toString(16), toBlock: "latest", topics: [TOPIC, null, ERC721, BOUND],
  }]));
  const map = new Map();
  // if a punk was ever woken twice, its first agent counts (the lowest number)
  for (const b of logs.map(readBound)) if (b && (!map.has(b[0]) || BigInt(b[1]) < BigInt(map.get(b[0])))) map.set(...b);
  return map;
}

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

export function newFile(id, attrs, cause, text) {
  return {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: `Undead Punk #${id}`,
    description: text.trim(),
    image: `https://${CONFIG.RENDERER.toLowerCase()}.base.w3link.io/${CONFIG.OFFSET + id}.svg`,
    services: [{ name: "web", endpoint: `https://edonchain.art/tools/undead-punks/punk/${id}/` }],
    x402Support: false,
    active: true,
    registrations: [],
    attributes: [...attrs, ["Cause Of Death", cause]].map(([trait_type, value]) => ({ trait_type, value })),
  };
}

/** The file with new text, and the agent's own number (not known yet when a punk wakes). */
export const withText = (file, text, agentId) => ({
  ...file,
  description: text.trim(),
  registrations: [{ agentId: Number(agentId), agentRegistry: `eip155:${CONFIG.chainId}:${CONFIG.REGISTRY}` }],
});

export const wakeData = (id, file) =>
  encodeFunctionData({ abi: adapterAbi, functionName: "register", args: [0, CONFIG.UNDEAD, BigInt(CONFIG.OFFSET + id), fileToURI(file)] });
export const editData = (agentId, file) =>
  encodeFunctionData({ abi: adapterAbi, functionName: "setAgentURI", args: [BigInt(agentId), fileToURI(file)] });
export const talkUrl = (id) => `https://agentnfts.io/c/base/${CONFIG.UNDEAD.toLowerCase()}/${CONFIG.OFFSET + id}`;

// Official punk names (UndeadNames contract): one per punk, unique, paid by the holder, and they stay with the punk.
// CONFIG.NAMES is empty until the contract is live; then everything here is simply off.
import { encodeFunctionData, parseAbi } from "../../assets/vendor/viem-2.21.54.js";
import { CONFIG } from "./config.js?v=4";

const abi = parseAbi([
  "function names(uint256 from, uint256 count) view returns (string[])",
  "function nameOf(uint256 tokenId) view returns (string)",
  "function tokenOf(string name) view returns (uint256)",
  "function price() view returns (uint256)",
  "function setName(uint256 tokenId, string name) payable",
  "function removeName(uint256 tokenId)",
]);
const feed = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"]);
const ETH_USD = "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70"; // Chainlink ETH / USD on Base, only for the "about $1" label
const read = (pub, functionName, args = []) => pub.readContract({ address: CONFIG.NAMES, abi, functionName, args });
const token = (id) => BigInt(CONFIG.OFFSET + id);

export const namesOn = () => !!CONFIG.NAMES;

/** Every name: Map(punk number -> name). */
export async function loadNames(pub) {
  if (!namesOn()) return new Map();
  const list = await read(pub, "names", [1n, BigInt(CONFIG.TOTAL)]);
  return new Map(list.map((n, i) => [i + 1, n]).filter(([, n]) => n));
}
export const nameOf = (pub, id) => (namesOn() ? read(pub, "nameOf", [token(id)]) : Promise.resolve(""));
export const priceNow = (pub) => read(pub, "price");
/** The number of the punk that has this name, or 0 when it's free. */
export async function takenBy(pub, name) { const t = Number(await read(pub, "tokenOf", [name])); return t ? t - CONFIG.OFFSET : 0; }

export async function usd(pub, wei) {
  try {
    const [, eth] = await pub.readContract({ address: ETH_USD, abi: feed, functionName: "latestRoundData" });
    return `about $${(Number(wei) / 1e18 * Number(eth) / 1e8).toFixed(2)}`;
  } catch { return ""; }
}

/** The contract's rules, checked while typing. Returns what's wrong, or "". */
export function badName(n) {
  if (n.length < 2 || n.length > 24) return "Use 2 to 24 characters.";
  if (/[^A-Za-z0-9 .'-]/.test(n)) return "Use only letters, numbers, spaces and . ' -";
  if (!/[A-Za-z]/.test(n)) return "Use at least one letter.";
  if (!/^[A-Za-z0-9]/.test(n) || /[ '-]$/.test(n) || /[ .'-]{2}/.test(n.replace(/\. /g, " "))) return "Check the spaces and the . ' - marks.";
  if (n.toLowerCase().replace(/[^a-z0-9]/g, "").startsWith("undeadpunk")) return "A name can't start with \"Undead Punk\".";
  return "";
}

export const setNameTx = (id, name, value) => ({ to: CONFIG.NAMES, value, data: encodeFunctionData({ abi, functionName: "setName", args: [token(id), name] }) });
export const removeNameTx = (id) => ({ to: CONFIG.NAMES, data: encodeFunctionData({ abi, functionName: "removeName", args: [token(id)] }) });

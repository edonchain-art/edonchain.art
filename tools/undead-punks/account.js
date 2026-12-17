// Every punk has its own wallet address (an ERC-6551 account, Tokenbound v0.3.1). Whoever holds the punk controls it, and
// it goes with the punk when it's sold. The address is fixed by the punk itself, so it's the same one other sites show.
import { encodeFunctionData, parseAbi } from "../../assets/vendor/viem-2.21.54.js";
import { CONFIG } from "./config.js?v=3";

const REGISTRY = "0x000000006551c19487814612e58FE06813775758";   // the ERC-6551 registry (same on every chain)
const PROXY = "0x55266d75D1a14E4572138116aF39863Ed6596E7F";      // Tokenbound account
const IMPL = "0x41C8f39463A868d3A88af00cd0fe7102F30E44eC";       // the code it runs
const MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11";
const SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"; // where the proxy keeps its code address
const SALT = "0x" + "0".repeat(64);

const registryAbi = parseAbi([
  "function account(address implementation, bytes32 salt, uint256 chainId, address tokenContract, uint256 tokenId) view returns (address)",
  "function createAccount(address implementation, bytes32 salt, uint256 chainId, address tokenContract, uint256 tokenId) returns (address)",
]);
const accountAbi = parseAbi([
  "function initialize(address implementation)",
  "function execute(address to, uint256 value, bytes data, uint8 operation) payable returns (bytes)",
]);
const multiAbi = parseAbi(["function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])"]);
const args = (id) => [PROXY, SALT, 8453n, CONFIG.UNDEAD, BigInt(CONFIG.OFFSET + id)];

export const accountOf = (pub, id) => pub.readContract({ address: REGISTRY, abi: registryAbi, functionName: "account", args: args(id) });

/** { address, made: the contract exists, ready: it can be used, wei } */
export async function readAccount(pub, id) {
  const address = await accountOf(pub, id);
  const rpc = (method, params) => pub.request({ method, params });
  const [code, impl, wei] = await Promise.all([rpc("eth_getCode", [address, "latest"]), rpc("eth_getStorageAt", [address, SLOT, "latest"]), rpc("eth_getBalance", [address, "latest"])]);
  const made = !!code && code !== "0x";
  return { address, made, ready: made && BigInt(impl) !== 0n, wei: BigInt(wei) };
}

/** One transaction: create the account and switch it on (or only switch it on, if someone created it already). */
export function createTx(id, a) {
  const init = encodeFunctionData({ abi: accountAbi, functionName: "initialize", args: [IMPL] });
  if (a.made) return { to: a.address, data: init };
  const make = encodeFunctionData({ abi: registryAbi, functionName: "createAccount", args: args(id) });
  return { to: MULTICALL, data: encodeFunctionData({ abi: multiAbi, functionName: "aggregate3", args: [[
    { target: REGISTRY, allowFailure: false, callData: make }, { target: a.address, allowFailure: false, callData: init }]] }) };
}

/** Send all the ETH in the punk's wallet to its holder. Only the holder can. */
export const withdrawTx = (a, holder) => ({ to: a.address, data: encodeFunctionData({ abi: accountAbi, functionName: "execute", args: [holder, a.wei, "0x", 0] }) });

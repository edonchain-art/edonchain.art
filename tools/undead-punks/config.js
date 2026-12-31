// The Undead Punks: burn and claim fully onchain. Live on Base since 2026-12-06.
// Test on a local Base fork (localhost only): ?sim=1&rpc=http://127.0.0.1:8563&portal=0x...&renderer=0x...
export const CONFIG = {
  chainId: 8453,
  chainName: "Base",
  rpc: "https://mainnet.base.org",
  explorer: "https://basescan.org",
  UNDEAD: "0xe96e9204fcbd5858a0a322efc662f83e681a74ff", // The Undead Punks (old and onchain tokens, same collection)
  PORTAL: "0x3c090279ad2c1000c882f957ebae7d171dce4816", // UndeadPortal
  RENDERER: "0xc9d324f6b44007aadaa719d37631379a82efb026", // UndeadRenderer
  ADAPTER: "0x270d25D2c59A8bcA1B0f40ad95fF7806c0025c27", // ERC-8217 adapter (shared, not ours): wakes a punk as an AI agent
  REGISTRY: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432", // ERC-8004 agent registry
  NAMES: "0x764B49FEB8BdB8a160f3108D8815F6fEB1424BDE", // UndeadNames: official punk names (empty = naming is off)
  logsRpcs: ["https://base.gateway.tenderly.co", "https://base.api.pocket.network"], // for recent wakes (mainnet.base.org refuses log searches)
  ROOT: "0xd6062506d5d1a7d74da2469f7cfab5d6c4defa7b8e1d92561094f149256c153f", // the data in data/ (must match the portal)
  OFFSET: 1_000_000,
  TOTAL: 1666,
  opensea: (tokenId) => `https://opensea.io/item/base/0xe96e9204fcbd5858a0a322efc662f83e681a74ff/${tokenId}`,
  sim: false,
};

// Overrides are for local testing ONLY. On the live site a link like ?portal=0x... could otherwise make a holder
// approve a scammer's contract for their punks, so they are ignored unless the page runs on this computer.
const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
if (LOCAL) {
  const q = new URLSearchParams(location.search);
  if (q.get("rpc")) { CONFIG.rpc = q.get("rpc"); CONFIG.logsRpcs = [CONFIG.rpc]; }
  if (q.get("portal")) CONFIG.PORTAL = q.get("portal");
  if (q.get("renderer")) CONFIG.RENDERER = q.get("renderer");
  if (q.get("names")) CONFIG.NAMES = q.get("names");
  if (q.get("logs")) CONFIG.logsRpcs = [q.get("logs")];
  if (q.get("sim") === "1") CONFIG.sim = true;
  if (q.get("chain")) {
    CONFIG.chainId = Number(q.get("chain"));
    CONFIG.chainName = "Base Fork (test)";
  }
}

// Hell Portal configuration. Live on Base since 2026-11-28.
// Test on a local Base fork (localhost only): ?sim=1&rpc=http://127.0.0.1:8563&portal=0x...&renderer=0x...
export const CONFIG = {
  chainId: 8453,
  chainName: "Base",
  rpc: "https://mainnet.base.org",
  explorer: "https://basescan.org",
  ZOMBIES: "0xa2d33352e3e2b4fe1b8af7387c375828197bcd9b", // Zombies On Base
  HELL: "0x0a45abb246f0a413aa757c52ea34f2f5b9c4da1e", // Zombies In Hell
  PORTAL: "0xcbd3cfe423ec0eb12db1150b58ac8438210bb4f2", // HellPortal on Base, launched 2026-11-28
  RENDERER: "0xd5c26f42bdf95e009d2786d4c0e49dbd76b1ddac", // HellRenderer on Base, launched 2026-11-28
  ROOT: "0xf5eccbfad55172ae55955e1624e0f67bc3e5efc884c0305d1a451fffa3ff0fb6", // the data in data/ (must match the portal)
  hellImage: (id) => `https://assets.bueno.art/images/74481f6a-e3cb-4bb7-984c-da8abd1a154a/default/${id}`,
  opensea: "https://opensea.io/item/base/0xa2d33352e3e2b4fe1b8af7387c375828197bcd9b/",
  sim: false,
};

// Overrides are for local testing ONLY. On the live site a link like ?portal=0x... could otherwise make a holder
// approve a scammer's contract for their Zombie, so they are ignored unless the page runs on this computer.
const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
if (LOCAL) {
  const q = new URLSearchParams(location.search);
  if (q.get("rpc")) CONFIG.rpc = q.get("rpc");
  if (q.get("portal")) CONFIG.PORTAL = q.get("portal");
  if (q.get("renderer")) CONFIG.RENDERER = q.get("renderer");
  if (q.get("sim") === "1") CONFIG.sim = true;
  if (q.get("chain")) {
    CONFIG.chainId = Number(q.get("chain"));
    CONFIG.chainName = "Base Fork (test)";
  }
}

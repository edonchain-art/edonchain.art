// Migration tracker: how many Zombies have gone through the portal, the latest ones and the top migrators.
// The list comes from the #zombiefeed worker, which records every portal migration (read-only, public).
import { displayName } from "../../assets/names.js?v=2";
import { CONFIG } from "./config.js?v=11";

const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const URL_ = LOCAL ? "../my-zombies/dev-migrations.json" : "https://zombies-feed.edonchain-art.workers.dev/migrations";
const TOTAL = 1117; // every offchain Zombie, #1-#1117, can go through
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString("en-US");
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;

function ago(ts) {
  const s = Math.max(0, Date.now() / 1000 - ts);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

async function run() {
  const box = $("tracker");
  if (!box) return;
  let list = [], names = {};
  try {
    [list, names] = await Promise.all([
      fetch(URL_).then((r) => r.json()).then((j) => j.migrations || []),
      fetch("data/artifacts.json").then((r) => r.json()).catch(() => ({})),
    ]);
  } catch (e) {
    console.warn("tracker", e);
    $("trSub").textContent = "The tracker couldn't load right now.";
    return;
  }
  const n = list.length, pct = (n / TOTAL) * 100;
  const glitched = list.filter((m) => m.g).length;
  const holders = new Map();
  for (const m of list) holders.set(m.h.toLowerCase(), (holders.get(m.h.toLowerCase()) || 0) + 1);

  $("trCount").textContent = fmt(n);
  $("trBar").style.width = `${Math.max(pct, n ? 0.6 : 0)}%`;
  $("trPct").textContent = `${pct < 10 ? pct.toFixed(1) : Math.round(pct)}% of all ${fmt(TOTAL)} Zombies are fully onchain`;
  $("trStats").innerHTML = [
    [fmt(n), "Through the portal"], [fmt(glitched), "Came out glitched"], [fmt(holders.size), "Holders took part"], [fmt(TOTAL - n), "Still offchain"],
  ].map(([v, l]) => `<div class="stat"><div class="num">${v}</div><div class="lbl">${l}</div></div>`).join("");

  // latest 12, newest first
  const nameOf = (o) => (o >= 1000 && names[o] ? names[o].name : `Zombie ${o}`);
  const latest = list.slice(-12).reverse();
  $("trLatest").innerHTML = latest.map((m) => {
    const id = CONFIG.ID_OFFSET + m.o;
    return `<a class="tr-z${m.g ? " glitch" : ""}" href="${CONFIG.opensea}${id}" target="_blank" rel="noopener" title="${nameOf(m.o)} · #${fmt(id)}">
      <img src="https://${CONFIG.RENDERER}.base.w3link.io/${id}.svg" alt="" loading="lazy">
      <span class="tr-name">${nameOf(m.o)}</span>
      <span class="tr-meta">${m.g ? "⚡ glitched · " : ""}${ago(m.ts)}</span></a>`;
  }).join("");

  // top 5 migrators
  const top = [...holders.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  $("trTop").innerHTML = top.map(([h, c], i) =>
    `<li><span class="tr-rank">${i + 1}</span><a data-h="${h}" href="${CONFIG.explorer}/address/${h}" target="_blank" rel="noopener">${short(h)}</a><b>${c}</b></li>`).join("");
  top.forEach(([h]) => displayName(h).then((nm) => {
    const a = $("trTop").querySelector(`a[data-h="${h}"]`);
    if (nm && a) a.textContent = nm;
  }));
  $("trSub").innerHTML = n ? `Every Zombie that goes through stays onchain forever. Updated within a minute of each migration.` : "No Zombie has gone through yet. Be the first.";
}

run();

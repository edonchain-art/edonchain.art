// #zombiefeed GIFs: for every Zombie that went through the Zombie Portal and moves, make its animated GIF once and
// save it as tools/zombie-portal/gif/<token id>.gif (the feed edits its post to show it). Zombies that don't move get a
// still tools/zombie-portal/png/<token id>.png (X posts can't use SVG) and are listed in gif/still.json.
// Run from the repo root: node .github/zombie-gifs/make.mjs   (env CHROME = path to Chrome; no npm packages needed:
// it serves the site itself and drives headless Chrome over the DevTools protocol).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";

const ROOT = process.cwd();
const OUT = path.join(ROOT, "tools/zombie-portal/gif");
const PNG = path.join(ROOT, "tools/zombie-portal/png");
const STILL = path.join(OUT, "still.json");
const MIGRATIONS = "https://zombies-feed.edonchain-art.workers.dev/migrations";
const OFFSET = 1_000_000;
const MAX = Number(process.env.MAX || 40); // per run
const CHROME = process.env.CHROME || "google-chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ which tokens still need a look
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(PNG, { recursive: true });
const still = new Set(fs.existsSync(STILL) ? JSON.parse(fs.readFileSync(STILL, "utf8")) : []);
const list = await (await fetch(MIGRATIONS)).json();
const ids = [...new Set((Array.isArray(list) ? list : list.migrations || []).map((m) => OFFSET + Number(m.o)))]
  .filter((id) => !fs.existsSync(path.join(OUT, `${id}.gif`)) && !fs.existsSync(path.join(PNG, `${id}.png`)))
  .slice(0, MAX);
if (!ids.length) { console.log("nothing new"); process.exit(0); }
console.log("to check:", ids.join(" "));

// ------------------------------------------------------------------ the site, served locally
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".hex": "text/plain" };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const page = `http://127.0.0.1:${server.address().port}/tools/zombie-portal/hub/gifjob.html`;

// ------------------------------------------------------------------ headless Chrome over CDP
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "zgif-"));
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-sandbox", "--disable-gpu", "--no-first-run", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((ok, no) => {
  let buf = "";
  chrome.stderr.on("data", (d) => { buf += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf); if (m) ok(m[1]); });
  chrome.on("exit", (c) => no(new Error("chrome exited " + c)));
  setTimeout(() => no(new Error("chrome did not start")), 30_000);
});
const port = new URL(wsUrl).port;
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(page)}`, { method: "PUT" })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const run = async (expression) => {
  const m = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text);
  return m.result?.result?.value;
};
for (let i = 0; !(await run("!!window.artGifReady").catch(() => false)); i++) { if (i > 60) throw new Error("gifjob page did not load"); await sleep(500); }

// ------------------------------------------------------------------ make them
let made = 0, failed = 0;
for (const id of ids) {
  try {
    const r = await run(`artGif(${id})`);
    if (r.animated) { fs.writeFileSync(path.join(OUT, `${id}.gif`), Buffer.from(r.b64, "base64")); made++; console.log(id, "gif", r.size); }
    else { fs.writeFileSync(path.join(PNG, `${id}.png`), Buffer.from(r.png, "base64")); still.add(id); made++; console.log(id, "png"); }
  } catch (e) { failed++; console.warn(id, "failed:", e.message.split("\n")[0]); }
}
fs.writeFileSync(STILL, JSON.stringify([...still].sort((a, b) => a - b)));
console.log(`made ${made}, still ${still.size} total, failed ${failed}`);
ws.close(); chrome.kill(); server.close();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(failed && !made ? 1 : 0);

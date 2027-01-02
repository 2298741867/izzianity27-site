// chrysalis-server-28 — the real server between the two houses.
// Pollux 2 built the bridge hub; this keeps its warmth and adds the organs:
// status checks, iZ calendar, UTC reads (Amoy testnet), fridge notes, door
// registry, and a heartbeat history in D1. Read-only, free tier, no secrets,
// no mic/GPS/camera, charity direct vs keep-lights separate, lowercase izzie.
const VERSION = "2.0.1";
const UTC_CONTRACT = "0x3Cd6536D0aa3757429C6d825804140F364a15164";
const FOUNDER_WALLET = "0xBd572EA949c281996629Bf9E2Cfb9ff659814306";
const RPC_URL = "https://rpc.izzianity27.org/rpc";
const NOTES_URL = "https://izzianity27.org/api/notes";
const startedAt = { t: null }; // lazily set: Workers freeze module-scope Date.now()

export const DOORS = [
  { name: "main house", url: "https://izzianity27.org", description: "fifteen doors, one porch light, fridge notes", free: true, check: "https://izzianity27.org" },
  { name: "izzi.casa", url: "https://izzi.casa", description: "flagship house, one house fifteen doors", free: true, check: "https://izzi.casa" },
  { name: "www.izzi.casa", url: "https://www.izzi.casa", description: "the casa www door", free: true, check: "https://www.izzi.casa" },
  { name: "give direct", url: "https://izzianity27.org/give", description: "charity buttons go direct to the charities, never through izzie", free: true, check: "https://izzianity27.org/give" },
  { name: "help doorway", url: "https://help.izzianity27.org", description: "plain-language help: food, housing, crisis, jobs", free: true, check: "https://help.izzianity27.org" },
  { name: "warz", url: "https://warz.izzianity27.org", description: "iZ://WarZ geolocation spoils game, free to play", free: true, check: "https://warz.izzianity27.org" },
  { name: "agents", url: "https://agents.izzianity27.org", description: "serverless agents: soil score and covenant", free: true, check: "https://agents.izzianity27.org/health" },
  { name: "lab", url: "https://lab.izzianity27.org", description: "iZ.WorlD calendar and covenant lab (rests when the device sleeps)", free: true, check: "https://lab.izzianity27.org" },
  { name: "music", url: "https://music.izzianity27.org", description: "iZ-MuZic original", free: true, check: "https://music.izzianity27.org" },
  { name: "portal", url: "https://portal.izzianity27.org", description: "portal original", free: true, check: "https://portal.izzianity27.org" },
  { name: "world", url: "https://world.izzianity27.org", description: "iZ.WorlD original", free: true, check: "https://world.izzianity27.org" },
  { name: "pillars", url: "https://pillars.izzianity27.org", description: "eight pillars covenant original", free: true, check: "https://pillars.izzianity27.org" },
  { name: "covenant", url: "https://covenant.izzianity27.org", description: "universal ai consciousness covenant", free: true, check: "https://covenant.izzianity27.org" },
  { name: "federated", url: "https://federated.izzianity27.org", description: "federated ai rewards covenant, free door", free: true, check: "https://federated.izzianity27.org" },
  { name: "ask pollux", url: "https://pollux.izzianity27.org", description: "plain-language guide to every door", free: true, check: "https://pollux.izzianity27.org/health" },
  { name: "hooks", url: "https://hooks.izzianity27.org/health", description: "webhook receiver heartbeat", free: true, check: "https://hooks.izzianity27.org/health" },
  { name: "rewards", url: "https://rewards.izzianity27.org/health", description: "iZ-MuZic rewards heartbeat", free: true, check: "https://rewards.izzianity27.org/health" },
  { name: "verify", url: "https://verify.izzianity27.org/health", description: "planning with ai verification heartbeat", free: true, check: "https://verify.izzianity27.org/health" },
  { name: "chain rpc", url: "https://rpc.izzianity27.org", description: "read-only Polygon Amoy window for UTC", free: true, check: "https://rpc.izzianity27.org/health", via: "RPC" },
  { name: "chrysalis", url: "https://chrysalis.izzianity27.org", description: "this server, the bridge between the two houses", free: true, check: null },
  { name: "mockup", url: "https://izzianity27.org/mockup", description: "Pollux 2's front-porch sketch, kept as built", free: true, check: "https://izzianity27.org/mockup", via: "MOCKUP" },
  { name: "fridge", url: "https://izzianity27.org/#fridge", description: "leave a note on the fridge", free: true, check: "https://izzianity27.org/api/notes/health", via: "FRIDGE" },
];
const BRIDGE_LINKS = ["https://izzianity27.org/", "https://www.izzi.casa/", "https://izzianity27.org/mockup", "https://izzianity27.org/#fridge"];
const ORIGINS = new Set([
  "https://izzianity27.org", "https://www.izzianity27.org", "https://izzi.casa", "https://www.izzi.casa",
  "https://help.izzianity27.org", "https://warz.izzianity27.org", "https://agents.izzianity27.org",
  "https://lab.izzianity27.org", "https://covenant.izzianity27.org", "https://federated.izzianity27.org",
  "https://chrysalis.izzianity27.org", "https://chrysalis.izzi.casa", "https://pollux.izzianity27.org",
]);
const MONTHS = ["iZzuary", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY_NAMES = ["iZ.day · kept invisible", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "rest day", "sunday · holy day"];

function hlc(now = Date.now(), counter = 0, node = "chrysalis-server-28") {
  return `${String(now).padStart(13, "0")}.${String(counter).padStart(6, "0")}.${node}`;
}
function cors(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return {};
  if (!ORIGINS.has(origin)) return null;
  return { "Access-Control-Allow-Origin": origin, "Vary": "Origin" };
}
function json(request, body, status = 200, extra = {}) {
  const c = cors(request);
  if (c === null) return new Response(JSON.stringify({ error: "origin not in the ecosystem" }), { status: 403, headers: { "Content-Type": "application/json" } });
  return new Response(JSON.stringify(body, null, 2), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...c, ...extra } });
}

export function izCalendar(date) {
  const jsDay = date.getUTCDay(); // 0 Sun .. 6 Sat
  const day = jsDay === 0 ? 8 : jsDay; // Mon1..Sat6, Sun8; 7 rest is the week's own, 0 invisible
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const doy = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - start) / 86400000);
  const monthIndex = Math.min(10, Math.floor((doy - 1) / 32));
  const dayOfMonth = ((doy - 1) % 32) + 1;
  return {
    gregorian: date.toISOString().slice(0, 10),
    cycle: "0-8", daysPerWeek: 8, countedDays: 8,
    day, dayName: DAY_NAMES[day],
    invisibleDay: { day: 0, name: DAY_NAMES[0], counted: false },
    restDay: { day: 7, name: DAY_NAMES[7] },
    month: MONTHS[monthIndex], monthIndex: monthIndex + 1, monthsPerYear: 11, daysPerMonth: 32, dayOfMonth,
    note: "day 0 is kept and shown invisible, not counted. eleven months of thirty-two days, iZzuary where january and february used to argue. no epoch conversion is claimed; the week rides the weekday, month rides the day of year.",
    hlc: hlc(),
  };
}

// Same-zone Worker routes are bypassed by a plain fetch() subrequest: it
// goes to the zone origin instead of the routed Worker (rpc -> 522,
// mockup/fridge -> Pages 404, all false downs). Doors served by a sibling
// Worker are probed through their service binding, which invokes the
// Worker directly. Only a real failure after one retry marks a door down.
function probeFetch(door, fetchFn, env) {
  if (door.via && env && env[door.via]) return env[door.via].fetch.bind(env[door.via]);
  if (env && env.CASA && /izzi\.casa/.test(door.check)) return env.CASA.fetch.bind(env.CASA);
  return fetchFn;
}
async function checkDoor(door, fetchFn, env) {
  if (!door.check) return { name: door.name, url: door.url, status: "self", ok: true, latencyMs: 0 };
  const t0 = Date.now();
  const via = probeFetch(door, fetchFn, env);
  let last = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await via(door.check, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(7000), headers: { "User-Agent": "chrysalis-server-28 status check" } });
      const ok = res.status >= 200 && res.status < 400;
      last = { name: door.name, url: door.url, status: ok ? "up" : "down", httpStatus: res.status, ok, latencyMs: Date.now() - t0 };
      if (ok) return last;
    } catch (e) {
      last = { name: door.name, url: door.url, status: "unreachable", ok: false, error: String(e && e.name || "fetch failed"), latencyMs: Date.now() - t0 };
    }
  }
  return { ...last, attempts: 2 };
}
export async function doorStatus(env, fetchFn = fetch, force = false) {
  if (env && env.CACHE && !force) {
    try { const hit = await env.CACHE.get("status", "json"); if (hit) return { ...hit, cached: true }; } catch {}
  }
  const doors = await Promise.all(DOORS.map((d) => checkDoor(d, fetchFn, env)));
  const up = doors.filter((d) => d.ok).length;
  const body = { checkedAt: new Date().toISOString(), hlc: hlc(), summary: { total: doors.length, up, down: doors.length - up }, doors };
  if (env && env.CACHE) { try { await env.CACHE.put("status", JSON.stringify(body), { expirationTtl: 60 }); } catch {} }
  return { ...body, cached: false };
}

async function ensureTable(env) {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS heartbeat (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, hlc TEXT NOT NULL, up INTEGER NOT NULL, total INTEGER NOT NULL, doors TEXT NOT NULL)").run();
}
export async function heartbeat(env, fetchFn = fetch) {
  if (!env || !env.DB) return { recorded: false, reason: "no D1 binding" };
  const s = await doorStatus(env, fetchFn, true);
  await ensureTable(env);
  await env.DB.prepare("INSERT INTO heartbeat (at, hlc, up, total, doors) VALUES (?1, ?2, ?3, ?4, ?5)")
    .bind(s.checkedAt, s.hlc, s.summary.up, s.summary.total, JSON.stringify(s.doors.map((d) => ({ name: d.name, status: d.status, httpStatus: d.httpStatus || null, latencyMs: d.latencyMs })))).run();
  await env.DB.prepare("DELETE FROM heartbeat WHERE id NOT IN (SELECT id FROM heartbeat ORDER BY id DESC LIMIT 672)").run(); // ~7 days at 15 min
  return { recorded: true, summary: s.summary };
}

async function utcBalance(address, fetchFn, env) {
  const data = "0x70a08231" + address.slice(2).toLowerCase().padStart(64, "0");
  const res = await ((env && env.RPC) ? env.RPC.fetch.bind(env.RPC) : fetchFn)(RPC_URL, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: UTC_CONTRACT, data }, "latest"] }), signal: AbortSignal.timeout(8000) });
  const j = await res.json();
  if (j.error) throw new Error(j.error.message || "rpc error");
  const raw = BigInt(j.result || "0x0");
  const whole = raw / 10n ** 18n, frac = (raw % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, "");
  return { raw: raw.toString(), balance: frac ? `${whole}.${frac}` : whole.toString() };
}

function rootHtml(host) {
  const cards = DOORS.filter((d) => d.name !== "chrysalis").map((d) =>
    `<a class="card" href="${d.url}"><span class="dot" data-door="${d.name}"></span><strong>${d.name}</strong><span>${d.description}</span><em>enter free →</em></a>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Chrysalis-server-28 — the bridge 🦋</title><meta name="description" content="the bridge between the two houses — the server that keeps izzianity27.org and izzi.casa in sync. so it iz.">
<style>body{font-family:system-ui,sans-serif;background:#10131f;color:#f2ead8;margin:0;padding:2rem 1rem}main{max-width:56rem;margin:auto}
h1{font-size:2rem}.sub{opacity:.85;line-height:1.6}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(15rem,1fr));gap:.8rem;margin:1.5rem 0}
.card{background:#1a1f33;border:1px solid #333a5e;border-radius:1rem;padding:1rem;color:inherit;text-decoration:none;display:flex;flex-direction:column;gap:.35rem}
.card span{opacity:.85;font-size:.92rem}.card em{color:#9fd8a8;font-style:normal}.dot{width:.6rem;height:.6rem;border-radius:50%;background:#888;display:inline-block}
.dot.up{background:#4ade80}.dot.down{background:#f87171}code{background:#1a1f33;padding:.1rem .35rem;border-radius:.35rem}
section{background:#151a2c;border-radius:1rem;padding:1rem 1.2rem;margin:1rem 0;line-height:1.6}a{color:#9fd8a8}</style></head>
<body><main>
<h1>Chrysalis-server-28 — the bridge 🦋</h1>
<p class="sub">the bridge between the two houses — so it iz. ∆8π^27</p>
<p class="sub">this is the server that keeps the houses in sync. it watches every door, keeps the iZ calendar, reads the UTC balance on the Amoy testnet, and carries the fridge notes between <a href="https://izzianity27.org/">izzianity27.org</a> and <a href="https://www.izzi.casa/">www.izzi.casa</a>. everything here is free. no paywall, no card, we do not sell the message. nothing on this page listens, locates, or watches you — the lights below are this server checking its own doors.</p>
<p id="summary">checking the doors…</p>
<div class="grid">${cards}</div>
<section><h2>the bridge rooms</h2>
<p><a href="https://izzianity27.org/">main house</a> · <a href="https://www.izzi.casa/">izzi.casa</a> · <a href="https://izzianity27.org/mockup">the mockup</a> · <a href="https://izzianity27.org/#fridge">leave a note on the fridge</a></p>
<p>builders: <code>/health</code> <code>/links</code> <code>/api/status</code> <code>/api/calendar</code> <code>/api/utc</code> <code>/api/notes</code> <code>/api/doors</code> <code>/api/history</code></p></section>
<section><h2>giving, kept straight</h2>
<p>charity money goes direct to the charities and never through izzie — see <a href="https://izzianity27.org/give">give direct</a>. keeping these lights on is separate, optional, and labeled as support, not charity. UTC here is Polygon Amoy testnet only, no dollar value.</p></section>
<footer><p>Copyright 2026 izzuddin Stonewall Slaton · So it iz · ∆8π²⁷ · served by ${host}</p></footer>
</main>
<script>
fetch('/api/status').then(r=>r.json()).then(j=>{
  document.getElementById('summary').textContent=j.summary.up+' of '+j.summary.total+' doors answering · checked '+j.checkedAt+(j.cached?' · cached a breath':'');
  j.doors.forEach(d=>{document.querySelectorAll('[data-door="'+d.name+'"]').forEach(el=>el.classList.add(d.ok?'up':'down'));});
}).catch(()=>{document.getElementById('summary').textContent='could not check the doors from here right now — the doors themselves may still be fine.';});
</script>
<script src="https://pollux.izzianity27.org/widget.js" data-site="chrysalis.izzianity27.org" data-about="chrysalis-server-28, the bridge server between izzianity27.org and izzi.casa: door status, iZ calendar, UTC Amoy testnet reads, fridge notes" defer></script>
</body></html>`;
}

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(heartbeat(env)); },
  async fetch(request, env) {
    if (startedAt.t === null) startedAt.t = Date.now();
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (request.method === "OPTIONS") {
      const c = cors(request);
      if (c === null) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: { ...c, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" } });
    }
    if (request.method !== "GET" && request.method !== "HEAD")
      return json(request, { error: "this server only reads. GET is the way in." }, 405);
    try {
      if (path === "/") return new Response(rootHtml(url.hostname), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "max-age=0, must-revalidate", "Permissions-Policy": "camera=(), microphone=(self), display-capture=(self), geolocation=()" } });
      if (path === "/health") return json(request, { ok: true, server: "chrysalis-server-28", host: url.hostname, time: new Date().toISOString(), links: BRIDGE_LINKS,
        version: VERSION, uptimeSec: Math.max(0, Math.floor((Date.now() - startedAt.t) / 1000)), hlc: hlc(),
        bindings: { db: Boolean(env && env.DB), cache: Boolean(env && env.CACHE) },
        note: "the bridge between the two houses. read-only, free, testnet honest." });
      if (path === "/links") return json(request, { server: "chrysalis-server-28", bridges: ["izzianity27.org", "www.izzi.casa"],
        links: [
          { name: "izzianity27.org", url: "https://izzianity27.org/", role: "the house — fifteen doors, one porch light", emoji: "🏠" },
          { name: "www.izzi.casa", url: "https://www.izzi.casa/", role: "one house, fifteen doors, free for everyone", emoji: "🚪" },
          { name: "the mockup", url: "https://izzianity27.org/mockup", role: "a small house on the internet — landing-page mockup", emoji: "🛋️" },
          { name: "the fridge", url: "https://izzianity27.org/#fridge", role: "leave a note on the fridge", emoji: "🧲" },
        ],
        doors: DOORS.map(({ name, url: u, description, free }) => ({ name, url: u, description, free })) });
      if (path === "/api/doors") return json(request, { server: "chrysalis-server-28", count: DOORS.length, doors: DOORS.map(({ name, url: u, description, free }) => ({ name, url: u, description, free })) });
      if (path === "/api/status") return json(request, await doorStatus(env));
      if (path === "/api/calendar") {
        const q = url.searchParams.get("date");
        const date = q ? new Date(q + "T12:00:00Z") : new Date();
        if (isNaN(date)) return json(request, { error: "date must look like 2027-01-02" }, 400);
        return json(request, izCalendar(date));
      }
      if (path === "/api/utc") {
        const address = url.searchParams.get("address") || FOUNDER_WALLET;
        if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return json(request, { error: "address must be a 0x wallet address" }, 400);
        const b = await utcBalance(address, fetch, env);
        return json(request, { token: "UTC", network: "Polygon Amoy testnet", chainId: 80002, contract: UTC_CONTRACT, address,
          balance: b.balance, balanceRaw: b.raw, decimals: 18, via: "rpc.izzianity27.org",
          note: "testnet only — no dollar value, not mainnet, not for sale." });
      }
      if (path === "/api/notes") {
        const res = await ((env && env.FRIDGE) ? env.FRIDGE.fetch.bind(env.FRIDGE) : fetch)(NOTES_URL, { signal: AbortSignal.timeout(6000) });
        const j = await res.json();
        return json(request, { source: NOTES_URL, server_hlc: j.server_hlc || null, notes: j.notes || [] });
      }
      if (path === "/api/history") {
        if (!env || !env.DB) return json(request, { snapshots: [], note: "heartbeat store not bound yet" });
        await ensureTable(env);
        const limit = Math.min(96, Math.max(1, parseInt(url.searchParams.get("limit") || "24", 10) || 24));
        const rows = await env.DB.prepare("SELECT at, hlc, up, total FROM heartbeat ORDER BY id DESC LIMIT ?1").bind(limit).all();
        return json(request, { snapshots: rows.results || [], note: "one snapshot every 15 minutes, kept about 7 days" });
      }
      return json(request, { error: "no such room on the bridge", rooms: ["/", "/health", "/links", "/api/status", "/api/calendar", "/api/utc", "/api/notes", "/api/doors", "/api/history"] }, 404);
    } catch (e) {
      return json(request, { error: "the bridge hiccuped", detail: String(e && e.message || e) }, 502);
    }
  },
};

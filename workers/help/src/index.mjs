// SPDX-License-Identifier: Apache-2.0
// izzianity27-help — help.izzianity27.org
// The public face is help. Plain words, open doors, no account needed.
// GET  /                        -> help doorway page
// GET  /health                  -> { status: "ok", ... }
// GET  /api/status              -> service status lights
// GET  /api/utc/balance?address=0x... -> UTC balance (Polygon Amoy testnet)
// GET  /api/help/nearby?lat=&lon=  or  ?place=City, ST -> nearby food/shelter/church/library (OpenStreetMap)
// Help queries are stateless: coordinates are rounded for caching and never stored or logged.

const UTC_CONTRACT = "0x3Cd6536D0aa3757429C6d825804140F364a15164";
const FOUNDER_WALLET = "0xBd572EA949c281996629Bf9E2Cfb9ff659814306"; // izzie founder/treasury, Polygon Amoy testnet only
const UTC_RPCS = [
  "https://polygon-amoy-bor-rpc.publicnode.com",
  "https://polygon-amoy.drpc.org",
];
const SUPPORT_LINK = "https://donate.stripe.com/dRm8wP6y35Zpdps8p2eME0b";

const CORS_ORIGINS = new Set([
  "https://help.izzianity27.org",
  "https://izzianity27.org",
  "https://www.izzianity27.org",
  "https://covenant.izzianity27.org",
  "https://music.izzianity27.org",
  "https://warz.izzianity27.org",
  "https://2298741867.github.io",
]);

const SERVICES = [
  { name: "Main site", url: "https://izzianity27.org", href: "https://izzianity27.org" },
  { name: "Give", url: "https://izzianity27.org/give", href: "https://izzianity27.org/give" },
  { name: "iZ://WarZ", url: "https://warz.izzianity27.org", href: "https://warz.izzianity27.org" },
  { name: "Verify", url: "https://verify.izzianity27.org/health", href: "https://verify.izzianity27.org" },
  { name: "Rewards", url: "https://rewards.izzianity27.org/health", href: "https://rewards.izzianity27.org" },
  { name: "Ask Pollux", url: "https://pollux.izzianity27.org/health", href: "https://pollux.izzianity27.org" },
  { name: "Hooks", url: "https://hooks.izzianity27.org/health", href: "https://hooks.izzianity27.org" },
  { name: "Help", url: "https://help.izzianity27.org/health", href: "https://help.izzianity27.org" },
];

// simple per-isolate rate limit: 60 api hits / minute / ip
const hits = new Map();
function rateLimited(request) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const now = Date.now();
  const rec = hits.get(ip);
  if (!rec || now - rec.start > 60000) {
    hits.set(ip, { start: now, count: 1 });
    if (hits.size > 5000) hits.clear();
    return false;
  }
  rec.count += 1;
  return rec.count > 60;
}

function corsHeaders(request) {
  const origin = request.headers.get("origin") || "";
  const headers = { Vary: "Origin" };
  if (CORS_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
  }
  return headers;
}

function json(request, data, status = 200, cacheSeconds = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheSeconds ? `public, max-age=${cacheSeconds}` : "no-store",
      "X-Content-Type-Options": "nosniff",
      ...corsHeaders(request),
    },
  });
}

async function fetchWithTimeout(url, options = {}, ms = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function apiStatus(request) {
  const checks = await Promise.all(
    SERVICES.map(async (s) => {
      const started = Date.now();
      if (s.name === "Help") return { name: s.name, url: s.url, href: s.href, up: true, status: 200, ms: 0, self: true };
      try {
        const res = await fetchWithTimeout(s.url, { method: "GET", redirect: "follow" }, 5000);
        return { name: s.name, url: s.url, href: s.href, up: res.status >= 200 && res.status < 400, status: res.status, ms: Date.now() - started };
      } catch {
        return { name: s.name, url: s.url, href: s.href, up: false, status: 0, ms: Date.now() - started };
      }
    })
  );
  return json(request, { ok: checks.every((c) => c.up), checkedAt: new Date().toISOString(), services: checks }, 200, 30);
}

async function apiUtcBalance(request, url) {
  const address = (url.searchParams.get("address") || "").trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
    return json(request, { ok: false, error: "Paste a full 0x wallet address (42 characters)." }, 400);
  }
  const data = "0x70a08231" + address.slice(2).toLowerCase().padStart(64, "0");
  let lastError = "RPC unreachable";
  for (const rpc of UTC_RPCS) {
    try {
      const res = await fetchWithTimeout(rpc, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: UTC_CONTRACT, data }, "latest"] }),
      }, 7000);
      const body = await res.json();
      if (body && typeof body.result === "string") {
        const raw = body.result === "0x" ? 0n : BigInt(body.result);
        const whole = raw / 1000000000000000000n;
        const frac = (raw % 1000000000000000000n).toString().padStart(18, "0").replace(/0+$/, "");
        return json(request, {
          ok: true,
          address,
          contract: UTC_CONTRACT,
          network: "Polygon Amoy testnet",
          chainId: 80002,
          symbol: "UTC",
          balance: frac ? `${whole.toString()}.${frac}` : whole.toString(),
          balanceDisplay: `${Number(whole).toLocaleString("en-US")}${frac ? "." + frac.slice(0, 4) : ""} UTC`,
          note: "Testnet token. No cash value. Your work gets rewarded; your data stays yours.",
        }, 200, 15);
      }
      lastError = "RPC returned no result";
    } catch (e) {
      lastError = "RPC blocked - try again in a moment";
    }
  }
  return json(request, { ok: false, error: lastError }, 502);
}

function safeHttpUrl(value) {
  if (!value || typeof value !== "string") return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
  } catch {
    return null;
  }
  return null;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const FALLBACKS = [
  { name: "Call 2-1-1", detail: "Free, local help line for food, housing, utilities, and more.", url: "https://www.211.org", phone: "211" },
  { name: "FindHelp.org", detail: "Search free and reduced-cost help by ZIP code.", url: "https://www.findhelp.org" },
  { name: "988 Suicide & Crisis Lifeline", detail: "Call or text 988, any time, free and confidential.", url: "https://988lifeline.org", phone: "988" },
];

async function geocodePlace(place) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q=${encodeURIComponent(place)}`;
  const res = await fetchWithTimeout(url, { headers: { "User-Agent": "izzianity27-help/1.0 (https://help.izzianity27.org)" } }, 7000);
  if (!res.ok) return null;
  const rows = await res.json();
  if (!Array.isArray(rows) || !rows.length) return null;
  return { lat: parseFloat(rows[0].lat), lon: parseFloat(rows[0].lon), label: rows[0].display_name };
}

async function apiHelpNearby(request, url, ctx) {
  let lat = parseFloat(url.searchParams.get("lat") || "");
  let lon = parseFloat(url.searchParams.get("lon") || "");
  let label = null;
  const place = (url.searchParams.get("place") || url.searchParams.get("zip") || url.searchParams.get("q") || "").trim().slice(0, 120);
  if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && place) {
    const geo = await geocodePlace(place).catch(() => null);
    if (!geo) {
      return json(request, { ok: false, error: `Could not find "${place}". Try a city and state, like Americus, GA.`, fallbacks: FALLBACKS }, 404);
    }
    lat = geo.lat; lon = geo.lon; label = geo.label;
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return json(request, { ok: false, error: "Share your location or type a city / ZIP code.", fallbacks: FALLBACKS }, 400);
  }
  // round to ~1km for cache + privacy; precise coordinates are never stored
  const rLat = Math.round(lat * 100) / 100;
  const rLon = Math.round(lon * 100) / 100;
  const cacheKey = new Request(`https://help.izzianity27.org/api/help/nearby?lat=${rLat}&lon=${rLon}`);
  const cache = caches.default;
  const cached = await cache.match(cacheKey);
  if (cached) {
    const body = await cached.json();
    return json(request, { ...body, label: label || body.label || null, cached: true }, 200, 300);
  }
  // One light query (amenity regex + name required) raced across mirrors:
  // the old five-statement query timed out / was refused in dense areas
  // (e.g. ZIP 30236 returned zero places that plainly exist in OSM).
  const overpassHosts = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.nchc.org.tw/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"];
  const buildQuery = (radius) => `[out:json][timeout:12];(
    nwr["amenity"~"^(social_facility|place_of_worship|library|community_centre)$"]["name"](around:${radius},${rLat},${rLon});
    nwr["social_facility"~"food_bank|shelter|soup_kitchen|outreach"]["name"](around:${radius},${rLat},${rLon});
  );out center tags 60;`;
  const toPlaces = (elements) => (elements || [])
    .map((el) => {
      const t = el.tags || {};
      const pLat = el.lat ?? el.center?.lat;
      const pLon = el.lon ?? el.center?.lon;
      if (!t.name || !Number.isFinite(pLat) || !Number.isFinite(pLon)) return null;
      let kind = "Community help";
      if (t.social_facility === "food_bank" || t.social_facility === "soup_kitchen") kind = "Food help";
      else if (t.social_facility === "shelter") kind = "Shelter";
      else if (t.amenity === "place_of_worship") kind = "Church / house of worship";
      else if (t.amenity === "library") kind = "Library (free internet)";
      else if (t.amenity === "social_facility") kind = "Social services";
      else if (t.amenity === "community_centre") kind = "Community centre";
      const addr = [t["addr:housenumber"], t["addr:street"], t["addr:city"]].filter(Boolean).join(" ");
      return {
        name: t.name,
        kind,
        address: addr || null,
        phone: t.phone || t["contact:phone"] || null,
        website: safeHttpUrl(t.website || t["contact:website"] || ""),
        openingHours: t.opening_hours || null,
        lat: pLat,
        lon: pLon,
        distanceKm: Math.round(haversineKm(lat, lon, pLat, pLon) * 10) / 10,
        distanceMi: Math.round(haversineKm(lat, lon, pLat, pLon) * 0.621371 * 10) / 10,
        directions: `https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot&route=${rLat}%2C${rLon}%3B${pLat}%2C${pLon}`,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 30);
  const queryMirrors = async (radius) => {
    const query = buildQuery(radius);
    try {
      // First mirror to answer with places wins; empty/refused/slow mirrors lose.
      return await Promise.any(overpassHosts.map(async (host) => {
        const res = await fetchWithTimeout(host, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "izzianity27-help/1.0 (https://help.izzianity27.org)" },
          body: "data=" + encodeURIComponent(query),
        }, 16000);
        if (!res.ok) throw new Error("overpass " + res.status);
        const places = toPlaces((await res.json()).elements);
        if (!places.length) throw new Error("overpass empty");
        return places;
      }));
    } catch { return []; }
  };
  // GPS coordinates are used directly — no address lookup can block them.
  // If the first radius comes back empty, widen once before giving up.
  let places = [];
  for (const radius of [12000, 12000, 24000]) {
    places = await queryMirrors(radius);
    if (places.length) break;
  }
  const payload = {
    ok: true,
    label,
    center: { lat: rLat, lon: rLon },
    count: places.length,
    places,
    fallbacks: FALLBACKS,
    note: places.length
      ? "Places from OpenStreetMap. Call ahead when you can — hours change. If a door is closed, call 2-1-1."
      : "No mapped places came back nearby. That does not mean no help exists — call 2-1-1 or search FindHelp below.",
    attribution: "© OpenStreetMap contributors",
  };
  const toCache = new Response(JSON.stringify(payload), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=21600" } });
  if (ctx && places.length) ctx.waitUntil(cache.put(cacheKey, toCache));
  return json(request, payload, 200, 300);
}

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Help — izzianity27</title>
<meta name="description" content="Find food, shelter, crisis help, jobs and free internet near you. Plain words, open doors, no account needed.">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<style>
:root{--bg:#07090f;--card:#10141f;--card2:#151b2a;--line:#232c42;--text:#eef1f8;--muted:#a7b0c4;--gold:#f2c14e;--green:#3ddc97;--blue:#5aa9ff;--rose:#ff7a90}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:radial-gradient(1100px 520px at 50% -120px,#1b2a4d 0%,var(--bg) 58%);color:var(--text);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.55}
a{color:var(--blue)}main{max-width:920px;margin:0 auto;padding:28px 18px 64px}
.hero{text-align:center;padding:34px 8px 10px}
.delta{font-size:64px;line-height:1;background:linear-gradient(180deg,#ffe9a8,var(--gold) 55%,#b97e12);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:none}
h1{font-size:clamp(30px,6vw,48px);margin:10px 0 6px;letter-spacing:.2px}
.sub{color:var(--muted);max-width:620px;margin:0 auto;font-size:17px}
.agape{color:var(--gold);letter-spacing:3px;text-transform:uppercase;font-size:12px;margin-top:14px}
.crisis{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin:26px 0 6px}
.crisis a{flex:1 1 240px;text-decoration:none;color:var(--text);background:linear-gradient(180deg,var(--card2),var(--card));border:1px solid var(--line);border-radius:16px;padding:16px;text-align:center}
.crisis b{display:block;font-size:22px}.crisis span{color:var(--muted);font-size:14px}
.crisis a.hot{border-color:#5b2b3a;background:linear-gradient(180deg,#2a1420,#170d16)}
section{background:linear-gradient(180deg,var(--card2),var(--card));border:1px solid var(--line);border-radius:20px;padding:24px;margin:22px 0}
h2{margin:0 0 6px;font-size:24px}h2 .d{color:var(--gold)}
.lede{color:var(--muted);margin:0 0 16px}
.row{display:flex;gap:10px;flex-wrap:wrap}
input{flex:1 1 220px;background:#0a0e18;border:1px solid var(--line);border-radius:12px;color:var(--text);padding:14px 16px;font-size:16px}
button,.btn{background:var(--gold);color:#1a1200;border:0;border-radius:12px;padding:14px 20px;font-size:16px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-block}
button.secondary{background:#1c2740;color:var(--text);border:1px solid var(--line)}
button:disabled{opacity:.55;cursor:wait}
.doors{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}
.door{display:block;text-decoration:none;color:var(--text);background:#0a0e18;border:1px solid var(--line);border-radius:16px;padding:18px}
.door b{display:block;font-size:18px;margin-bottom:4px}.door span{color:var(--muted);font-size:14px}
.place{border:1px solid var(--line);border-radius:14px;padding:14px 16px;margin:10px 0;background:#0a0e18}
.place b{font-size:17px}.kind{color:var(--green);font-size:13px;text-transform:uppercase;letter-spacing:1px}
.meta{color:var(--muted);font-size:14px}
.lights{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.light{background:#0a0e18;border:1px solid var(--line);border-radius:14px;padding:12px 14px;font-size:14px}
a.light{display:block;text-decoration:none;color:var(--text);cursor:pointer}
a.light:hover,a.light:focus-visible{border-color:var(--gold);background:#121a2e;outline:none}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:#666;margin-right:8px}
.dot.up{background:var(--green);box-shadow:0 0 10px var(--green)}.dot.down{background:var(--rose);box-shadow:0 0 10px var(--rose)}
.support{border-color:#4a3a12;background:linear-gradient(180deg,#1d1808,#12100a)}
.support .btn{font-size:18px;padding:16px 26px}
.small{font-size:13px;color:var(--muted)}
footer{text-align:center;color:var(--muted);font-size:13px;margin-top:34px}
.result{margin-top:14px}.err{color:var(--rose)}
.addr{word-break:break-all;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px;margin:10px 0}
#map{display:none;height:340px;border-radius:16px;border:1px solid var(--line);margin-top:16px;z-index:0}
#map .leaflet-popup-content{font-size:14px;line-height:1.45}
.mapnote{color:var(--muted);font-size:13px;margin-top:8px}
@media(max-width:560px){section{padding:18px}.delta{font-size:52px}#map{height:300px}}
</style>
</head>
<body>
<main>
  <div class="hero">
    <div class="delta" aria-hidden="true">∆</div>
    <h1>You are not alone.</h1>
    <p class="sub">Food, a safe place to sleep, crisis help, jobs, free internet — near you, in plain words. No account. No cost. No judgment.</p>
    <div class="agape">All agape · So it iz</div>
    <div class="crisis">
      <a class="hot" href="tel:988"><b>Call or text 988</b><span>Suicide &amp; Crisis Lifeline — free, confidential, any time</span></a>
      <a href="tel:211"><b>Call 2-1-1</b><span>Local help line — food, housing, utilities, rides</span></a>
      <a href="sms:741741?&body=HOME"><b>Text HOME to 741741</b><span>Crisis Text Line — a real person texts back</span></a>
    </div>
  </div>

  <section id="nearby">
    <h2><span class="d">∆</span> Find help near you</h2>
    <p class="lede">Privacy first: nothing asks for your location until you tap “Use my location.” Then your browser will ask permission. We do not store where you are — the search runs and is forgotten. Or type a city or ZIP code instead.</p>
    <div class="row">
      <button id="locate" type="button">📍 Use my location</button>
      <input id="place" type="text" placeholder="City, state or ZIP — like Americus, GA" autocomplete="off">
      <button id="search" class="secondary" type="button">Search</button>
    </div>
    <div id="map" role="application" aria-label="Map of help near you"></div>
    <div id="nearbyResult" class="result" aria-live="polite"></div>
  </section>

  <section>
    <h2><span class="d">∆</span> Open doors</h2>
    <p class="lede">The big doors, straight to the source. Nobody here collects your passwords or your paperwork.</p>
    <div class="doors">
      <a class="door" href="https://gateway.ga.gov" rel="noopener"><b>🍞 Food stamps (SNAP)</b><span>Georgia Gateway — apply for food help, Medicaid, cash assistance</span></a>
      <a class="door" href="https://www.findhelp.org" rel="noopener"><b>🧭 FindHelp</b><span>Free and reduced-cost help by ZIP code</span></a>
      <a class="door" href="https://www.211.org" rel="noopener"><b>☎️ 211 online</b><span>Search local help if calling is hard</span></a>
      <a class="door" href="https://www.usajobs.gov" rel="noopener"><b>💼 Jobs</b><span>USAJOBS — real listings, no fees</span></a>
      <a class="door" href="https://findtreatment.gov" rel="noopener"><b>🌱 Treatment &amp; recovery</b><span>SAMHSA locator — confidential</span></a>
      <a class="door" href="https://izzianity27.org/give" rel="noopener"><b>❤️ Give direct</b><span>Charity buttons that pay charities directly</span></a>
    </div>
  </section>

  <section>
    <h2><span class="d">∆</span> UTC — Universal Trust Credit</h2>
    <p class="lede">Your data stays yours. Your work gets rewarded. Paste a wallet to see its UTC balance on the Polygon Amoy testnet. Testnet means practice money — no cash value, no risk.</p>
    <div class="place">
      <b>izzie's founder / treasury wallet</b>
      <div class="meta">Polygon Amoy testnet (chain 80002) — practice network only, no cash value, not mainnet. This is a public address only; never share a seed phrase or private key with anyone.</div>
      <div class="addr" id="founderWallet">${FOUNDER_WALLET}</div>
      <div class="meta">UTC contract on Amoy: <span class="addr">${UTC_CONTRACT}</span></div>
      <div class="row" style="margin-top:12px">
        <button id="copyFounder" class="secondary" type="button">Copy address</button>
        <button id="checkFounder" type="button">Check izzie's wallet</button>
      </div>
      <div id="copyMsg" class="meta" aria-live="polite"></div>
    </div>
    <div class="row">
      <input id="wallet" type="text" placeholder="Paste 0x wallet address" autocomplete="off" spellcheck="false">
      <button id="checkUtc" type="button">Check balance</button>
    </div>
    <div id="utcResult" class="result" aria-live="polite"></div>
  </section>

  <section>
    <h2><span class="d">∆</span> Are the doors open?</h2>
    <p class="lede">Live status of every izzianity27 door. Green means open. Tap a door to go there.</p>
    <div id="lights" class="lights"><div class="light"><span class="dot"></span>Checking…</div></div>
  </section>

  <section class="support">
    <h2>💡 Keep the lights on</h2>
    <p class="lede">This help page is free and always will be. If it helped you — or you just believe doors like this should stay open — you may <b>choose a voluntary support amount</b> to help izzie keep the lights on: domain, hosting, and the tokens that run these services.</p>
    <p><a class="btn" href="${SUPPORT_LINK}" rel="noopener">Choose an amount — keep the lights on</a></p>
    <p class="small">Please read this plainly: this is <b>voluntary site support to izzie personally</b>, not a charity donation, and it is not tax-deductible. It never buys help — help here is free either way. To give to charity, use the <a href="https://izzianity27.org/give">Give direct</a> page, where buttons pay St. Jude, Sober Living America, and Ronald McDonald House directly and the money never passes through izzie. Payments are handled securely by Stripe; a receipt confirms your support, and our webhook logs it so nothing is lost.</p>
  </section>

  <footer>
    <p>izzianity27 · help.izzianity27.org · Places © OpenStreetMap contributors</p>
    <p>Copyright 2026 izzuddin Stonewall Slaton · Pipeline: TRUE &amp;&amp; PURE · ∆8π²⁷</p>
  </footer>
</main>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<script>
const $=(id)=>document.getElementById(id);
const esc=(s)=>String(s??"").replace(/[&<>"']/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const miles=(p)=>{const mi=(typeof p.distanceMi==="number")?p.distanceMi:(p.distanceKm||0)*0.621371;return (mi<10?mi.toFixed(1):String(Math.round(mi)))+" mi away";};
let helpMap=null,helpLayer=null;
function showMap(data){
  const el=$("map");
  try{
    if(typeof L==="undefined"||!data.center||!data.places||!data.places.length){el.style.display="none";return;}
    el.style.display="block";
    if(!helpMap){
      helpMap=L.map("map",{scrollWheelZoom:false});
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(helpMap);
      helpLayer=L.layerGroup().addTo(helpMap);
    }
    helpLayer.clearLayers();
    const pts=[[data.center.lat,data.center.lon]];
    L.circleMarker([data.center.lat,data.center.lon],{radius:9,color:"#1a1200",weight:2,fillColor:"#f2c14e",fillOpacity:1})
      .bindPopup("<b>You are here</b><br>Approximate area only — your exact location is never stored.").addTo(helpLayer);
    data.places.forEach((p)=>{
      if(typeof p.lat!=="number"||typeof p.lon!=="number")return;
      pts.push([p.lat,p.lon]);
      L.marker([p.lat,p.lon]).bindPopup("<b>"+esc(p.name)+"</b><br>"+esc(p.kind)+" · "+esc(miles(p))
        +(p.address?"<br>"+esc(p.address):"")
        +"<br><a href='"+esc(p.directions)+"' rel='noopener'>Walking directions</a>").addTo(helpLayer);
    });
    helpMap.fitBounds(pts,{padding:[36,36],maxZoom:15});
    setTimeout(()=>helpMap.invalidateSize(),60);
  }catch(e){el.style.display="none";}
}
async function nearby(params){
  const box=$("nearbyResult");box.innerHTML="<p class='meta'>Searching nearby doors…</p>";
  try{
    const res=await fetch("/api/help/nearby?"+params);const data=await res.json();
    if(!data.ok){$("map").style.display="none";box.innerHTML="<p class='err'>"+esc(data.error||"Something went wrong.")+"</p>"+fallbacks(data.fallbacks);return;}
    showMap(data);
    let html="<p class='meta'>Near "+esc(data.label||"you")+"</p>";
    if(!data.places.length){html+="<p>"+esc(data.note)+"</p>"+fallbacks(data.fallbacks);}
    else{
      html+=data.places.map((p)=>"<div class='place'><span class='kind'>"+esc(p.kind)+"</span><br><b>"+esc(p.name)+"</b> <span class='meta'>· "+esc(miles(p))+"</span>"
        +(p.address?"<div class='meta'>"+esc(p.address)+"</div>":"")
        +(p.openingHours?"<div class='meta'>Hours: "+esc(p.openingHours)+"</div>":"")
        +"<div class='meta'>"+(p.phone?"<a href='tel:"+esc(p.phone.replace(/[^+0-9]/g,""))+"'>"+esc(p.phone)+"</a> · ":"")
        +"<a href='"+esc(p.directions)+"' rel='noopener'>Walking directions</a>"
        +(p.website && /^https?:/i.test(p.website)?" · <a href='"+esc(p.website)+"' rel='noopener'>Website</a>":"")+"</div></div>").join("");
      html+="<p class='small'>"+esc(data.note)+" "+esc(data.attribution)+".</p>";
    }
    box.innerHTML=html;
  }catch(e){$("map").style.display="none";box.innerHTML="<p class='err'>Search could not reach the map. Call 2-1-1 — a person will help.</p>";}
}
function fallbacks(list){
  if(!list||!list.length)return "";
  return list.map((f)=>"<div class='place'><b>"+esc(f.name)+"</b><div class='meta'>"+esc(f.detail)+"</div><div class='meta'>"
    +(f.phone?"<a href='tel:"+esc(f.phone)+"'>Call "+esc(f.phone)+"</a> · ":"")
    +"<a href='"+esc(f.url)+"' rel='noopener'>Open</a></div></div>").join("");
}
$("locate").addEventListener("click",()=>{
  const box=$("nearbyResult");
  if(!navigator.geolocation){box.innerHTML="<p class='err'>This device cannot share location. Type a city or ZIP instead.</p>";return;}
  box.innerHTML="<p class='meta'>You tapped Use my location, so your browser will now ask permission. Saying no is okay — type a city or ZIP instead.</p>";
  const ask=(retry)=>navigator.geolocation.getCurrentPosition(
    (pos)=>nearby("lat="+pos.coords.latitude+"&lon="+pos.coords.longitude),
    (err)=>{
      if(retry&&err.code!==1){ask(false);return;}
      box.innerHTML="<p class='err'>"+(err.code===1
        ?"Location was not shared — that is okay. Type a city or ZIP instead."
        :"Your device could not find its location just now. Try again, or type a city or ZIP instead.")+"</p>";
    },
    {timeout:15000,maximumAge:60000,enableHighAccuracy:false});
  ask(true);
});
$("search").addEventListener("click",()=>{const v=$("place").value.trim();if(v)nearby("place="+encodeURIComponent(v));});
$("place").addEventListener("keydown",(e)=>{if(e.key==="Enter")$("search").click();});
$("checkUtc").addEventListener("click",async()=>{
  const box=$("utcResult");const w=$("wallet").value.trim();
  box.innerHTML="<p class='meta'>Checking the chain…</p>";
  try{
    const res=await fetch("/api/utc/balance?address="+encodeURIComponent(w));const data=await res.json();
    box.innerHTML=data.ok
      ?"<div class='place'><b>"+esc(data.balanceDisplay)+"</b><div class='meta'>"+esc(data.network)+" · Contract "+esc(data.contract)+"</div><div class='meta'>"+esc(data.note)+"</div></div>"
      :"<p class='err'>"+esc(data.error||"Could not check.")+"</p>";
  }catch(e){box.innerHTML="<p class='err'>RPC blocked — try again in a moment.</p>";}
});
$("checkFounder").addEventListener("click",()=>{$("wallet").value="0xBd572EA949c281996629Bf9E2Cfb9ff659814306";$("checkUtc").click();});
$("copyFounder").addEventListener("click",async()=>{
  const msg=$("copyMsg");
  try{await navigator.clipboard.writeText("0xBd572EA949c281996629Bf9E2Cfb9ff659814306");msg.textContent="Copied izzie's public Amoy address.";}
  catch(e){msg.textContent="Copy did not work on this device — press and hold the address above to copy it.";}
});
fetch("/api/status").then((r)=>r.json()).then((data)=>{
  $("lights").innerHTML=data.services.map((s)=>"<a class='light' href='"+esc(s.href||s.url)+"' rel='noopener'><span class='dot "+(s.up?"up":"down")+"'></span>"+esc(s.name)+"</a>").join("");
}).catch(()=>{$("lights").innerHTML="<div class='light'><span class='dot down'></span>Status check failed</div>";});
</script>
<script src="https://pollux.izzianity27.org/widget.js" defer data-site="the Help doorway" data-about="This is the Help doorway: plain words for food, housing, crisis lines, jobs, and nearby resources, all free. Location is only used after you tap Use my location and allow it."></script>
</body>
</html>`;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return json(request, { ok: false, error: "Method not allowed" }, 405);
    }
    if (path === "/" || path === "/index.html") {
      return new Response(request.method === "HEAD" ? null : PAGE, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
        },
      });
    }
    if (path === "/health") {
      return json(request, {
        status: "ok",
        service: "izzianity27-help",
        pipeline: "pipeline://TRU3 -&- PUR3",
        endpoints: ["/", "/health", "/api/status", "/api/utc/balance", "/api/help/nearby"],
        support: { voluntary: true, rangeUsd: "choose", link: SUPPORT_LINK, note: "Site support to izzie, not a charity donation." },
        timestamp: new Date().toISOString(),
      });
    }
    if (path.startsWith("/api/")) {
      if (rateLimited(request)) return json(request, { ok: false, error: "Slow down a moment and try again." }, 429);
      if (path === "/api/status") return apiStatus(request);
      if (path === "/api/utc/balance") return apiUtcBalance(request, url);
      if (path === "/api/help/nearby") return apiHelpNearby(request, url, ctx);
      return json(request, { ok: false, error: "Unknown endpoint" }, 404);
    }
    return json(request, { ok: false, error: "Not found. Start at https://help.izzianity27.org/" }, 404);
  },
};

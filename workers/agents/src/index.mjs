// izzianity27-agents — serverless agent gateway (Cloudflare Worker).
//
// Phase 2 migration of agents/agent-gateway.mjs (formerly served from
// izzie's device through a Cloudflare Tunnel). API routes and response
// shapes match the tunnel gateway:
//   GET  /health, /api/health   liveness + registered routes
//   GET  /agents                machine-readable catalog (JSON)
//   GET  /                      JSON catalog for API clients;
//                               warm human landing page for browsers
//   GET|POST /agents/soil       earthworm habitat vitality inference
//   GET|POST /agents/covenant   eight pillars, mission, ecosystem links
//   GET|POST /api/soil-score    backwards-compatible alias for soil
// Human browsers (Accept: text/html) GETting soil/covenant are sent to
// the friendly landing anchors /#soil and /#covenant instead of raw
// JSON; API clients and POST always get exact JSON. ?format=json
// forces JSON even in a browser (builder links).
//
// Rollback: point the agents.izzianity27.org/* route back at the
// izzianity27-fallback worker (tunnel origin + resting page). DNS and
// the tunnel were never changed. Lab keeps using the fallback worker.

import { MODEL_WEIGHTS } from "./weights.mjs";

// Workers freeze Date.now() at module scope, so start the uptime
// clock lazily on the first request instead.
let startedAt = null;
const MAX_BODY_BYTES = 256 * 1024;

const EIGHT_PILLARS = [
  "Unity",
  "Production",
  "Peace",
  "Patience",
  "Principle",
  "Inspiration",
  "Influence",
  "Love",
];

const ECOSYSTEM_MIRRORS = [
  { name: "Covenant Hub", url: "https://covenant.izzianity27.org/" },
  { name: "iZ.WorlD Lab", url: "https://world.izzianity27.org/" },
  { name: "Covenant Portal", url: "https://portal.izzianity27.org/" },
  { name: "iZ-MuZic Studio", url: "https://music.izzianity27.org/" },
  { name: "Nine Pillars Mirror", url: "https://pillars.izzianity27.org/" },
];

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const sigmoid = (x) => 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, x))));
const finiteOr = (v, fallback) => {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export function inferSoilHealth({ moisture, temp, cn, ph } = {}) {
  const m = clamp(finiteOr(moisture, 75), 30, 100);
  const t = clamp(finiteOr(temp, 67), 40, 95);
  const c = clamp(finiteOr(cn, 30), 10, 60);
  const p = clamp(finiteOr(ph, 6.8), 4.5, 9.0);
  let vec = [(m - 30) / 70, (t - 40) / 55, (c - 10) / 50, (p - 4.5) / 4.5];
  for (const layer of MODEL_WEIGHTS.layers) {
    vec = layer.bias.map((b, j) => {
      let sum = b;
      for (let i = 0; i < vec.length; i++) sum += vec[i] * layer.kernel[i][j];
      return layer.activation === "relu" ? Math.max(0, sum) : sigmoid(sum);
    });
  }
  const vitalityScore = Math.round(vec[0] * 100);
  const carbonOutlook = Math.round(vec[1] * 100);
  let tip = "Conditions are ideal—harvest dark castings gently and bury small kitchen scraps.";
  if (m < 65) tip = "Mist bedding with unchlorinated water toward 70–80% moisture.";
  else if (m > 84) tip = "Mix in dry shredded cardboard or coconut coir to improve aeration.";
  else if (t < 55) tip = "Move the bin to a sheltered spot (55–77°F) to keep earthworms active.";
  else if (t > 80) tip = "Shade the bin and reduce nitrogen-heavy scraps to cool toward 65–75°F.";
  else if (c < 22) tip = "Add carbon-rich brown bedding to raise C:N toward 30:1.";
  else if (c > 40) tip = "Add small chopped vegetable scraps to energize soil microbes.";
  else if (p < 6.0) tip = "Dust crushed eggshells to lift pH near 6.5–7.2.";
  else if (p > 7.6) tip = "Fold in coffee grounds or leaf mold to soften pH.";

  return {
    agent: "soil",
    model: MODEL_WEIGHTS.model,
    inputs: { moisture_pct: m, temp_f: t, cn_ratio: c, ph: p },
    vitalityScore,
    carbonOutlook,
    status: vitalityScore >= 80 ? "THRIVING" : vitalityScore >= 55 ? "BALANCED" : "STRESSED",
    tip,
  };
}

const AGENTS = {
  "/agents/soil": {
    name: "soil",
    methods: ["GET", "POST"],
    description: "Earthworm habitat vitality & 500-year carbon outlook inference",
  },
  "/agents/covenant": {
    name: "covenant",
    methods: ["GET", "POST"],
    description: "izzianity27 Eight Original Pillars, First Mirroring mission, and ecosystem links",
  },
};

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    },
  });
}

function catalog() {
  return {
    service: "izzianity27-agent-gateway",
    author: "izzie",
    health: "/health",
    agents: Object.entries(AGENTS).map(([route, def]) => ({
      route,
      name: def.name,
      methods: def.methods,
      description: def.description,
    })),
  };
}

async function readJsonBody(request) {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    const err = new Error("Payload too large");
    err.statusCode = 413;
    throw err;
  }
  const trimmed = raw.trim();
  if (!trimmed) return {};
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const err = new Error("Invalid JSON body");
    err.statusCode = 400;
    throw err;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    const err = new Error("JSON body must be a plain object");
    err.statusCode = 400;
    throw err;
  }
  return parsed;
}

async function covenantPayload(url, body) {
  const checkMirrors = url.searchParams.get("check") === "1" || body.check === true;
  let mirrors = ECOSYSTEM_MIRRORS;
  if (checkMirrors) {
    mirrors = await Promise.all(
      ECOSYSTEM_MIRRORS.map(async (m) => {
        const started = Date.now();
        try {
          const r = await fetch(m.url, {
            method: "HEAD",
            redirect: "manual",
            signal: AbortSignal.timeout(10_000),
          });
          return { ...m, status: r.status, ok: r.status >= 200 && r.status < 400, latencyMs: Date.now() - started };
        } catch (err) {
          return { ...m, status: 0, ok: false, error: err.message, latencyMs: Date.now() - started };
        }
      })
    );
  }
  return {
    agent: "covenant",
    organization: "izzianity27",
    author: "izzie",
    tagline: "Stewarding the Next 500 Years—From Earthworms to AI.",
    pillars: EIGHT_PILLARS,
    mirrors,
    promptEcho: typeof body.prompt === "string" ? body.prompt.slice(0, 300) : undefined,
    timestamp: new Date().toISOString(),
  };
}

function landingPage() {
  const pillars = EIGHT_PILLARS.map((p, i) => `<li><span>${i + 1}</span>${p}</li>`).join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>agents — izzianity27</title>
<meta name="description" content="Free soil and covenant agents from izzianity27. Try the earthworm soil agent, read the eight pillars, find help. No paywall, ever.">
<style>
  *{box-sizing:border-box}
  body{margin:0;color:#f4f1e8;background:linear-gradient(160deg,#0b1026,#17102e 45%,#2a1608);
    font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.6}
  main{max-width:880px;margin:0 auto;padding:28px 18px 90px}
  .delta{font-size:52px;line-height:1;color:#f5b942}
  h1{font-size:clamp(28px,6vw,44px);margin:10px 0 6px;line-height:1.15}
  h2{font-size:24px;margin:0 0 10px}
  .lede{color:#d8d2c2;font-size:18px;margin:0 0 8px}
  .free{display:inline-block;background:#3ddc97;color:#06281a;font-weight:800;border-radius:999px;padding:4px 14px;margin:8px 0 4px}
  section{background:rgba(10,12,24,.66);border:1px solid rgba(245,185,66,.4);border-radius:24px;padding:24px;margin:22px 0}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
  @media(max-width:640px){.grid{grid-template-columns:1fr}section{padding:18px}}
  label{display:block;font-weight:700;margin:14px 0 4px}
  label output{float:right;color:#f5b942}
  input[type=range]{width:100%;accent-color:#3ddc97;min-height:36px}
  button,.btn{display:inline-block;background:linear-gradient(180deg,#ffe9a8,#f5b942);color:#1a1200;border:0;
    font-weight:800;font-size:16px;padding:12px 22px;border-radius:999px;cursor:pointer;text-decoration:none;margin:6px 6px 6px 0}
  .btn.quiet{background:transparent;color:#f5b942;border:1px solid #f5b942}
  button:hover,.btn:hover,button:focus-visible,.btn:focus-visible{filter:brightness(1.12);outline:2px solid #5aa9ff;outline-offset:2px}
  .scores{display:flex;gap:14px;flex-wrap:wrap;margin:16px 0 4px}
  .score{flex:1;min-width:130px;text-align:center;background:rgba(255,255,255,.06);border-radius:18px;padding:14px}
  .score b{display:block;font-size:40px;line-height:1.1;color:#3ddc97}
  .status{font-weight:900;letter-spacing:.06em;color:#f5b942}
  ol.pillars{list-style:none;padding:0;margin:12px 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
  ol.pillars li{background:rgba(255,255,255,.06);border-radius:14px;padding:12px 14px;font-weight:700}
  ol.pillars span{color:#f5b942;margin-right:8px}
  .note{color:#cfc9b8;font-size:15px}
  footer{color:#a99f8a;font-size:14px;text-align:center;margin-top:30px}
  a{color:#8fc7ff}
</style>
</head>
<body>
<main>
  <div class="delta" aria-hidden="true">∆</div>
  <h1>The agents are awake — come say hello.</h1>
  <p class="lede">Two small free agents live here, built by izzie: a soil agent that reads earthworm habitat, and a covenant agent that carries the eight pillars. Stewarding the next 500 years — from earthworms to AI.</p>
  <p><span class="free">Everything here is free</span></p>
  <p class="note">No paywall, no card, no account. We do not sell the message. Faith over Fear, Love over doubt, Sobriety over Addiction.</p>

  <section id="soil" aria-labelledby="soil-h">
    <h2 id="soil-h">🪱 Try the soil agent</h2>
    <p>Slide to match your worm bin or garden bed, then ask. The agent answers with a vitality score, a 500-year carbon outlook, and one practical tip.</p>
    <div class="grid">
      <div>
        <label for="moisture">Moisture <output id="moisture-out">75%</output></label>
        <input type="range" id="moisture" min="30" max="100" value="75">
        <label for="temp">Temperature <output id="temp-out">67°F</output></label>
        <input type="range" id="temp" min="40" max="95" value="67">
      </div>
      <div>
        <label for="cn">Carbon : nitrogen <output id="cn-out">30:1</output></label>
        <input type="range" id="cn" min="10" max="60" value="30">
        <label for="ph">pH <output id="ph-out">6.8</output></label>
        <input type="range" id="ph" min="4.5" max="9" step="0.1" value="6.8">
      </div>
    </div>
    <p><button id="ask-soil" type="button">Ask the soil agent</button>
    <button id="share-soil" type="button" class="btn quiet" hidden>Share my result</button></p>
    <div class="scores" aria-live="polite">
      <div class="score"><b id="vitality">–</b>vitality</div>
      <div class="score"><b id="carbon">–</b>carbon outlook</div>
      <div class="score"><b class="status" id="soil-status" style="font-size:22px;padding-top:10px">ready</b>status</div>
    </div>
    <p id="soil-tip" aria-live="polite">Your tip will land here.</p>
    <p class="note">Builders / API (JSON): <a href="/agents/soil?format=json&amp;moisture=75&amp;temp=67&amp;cn=30&amp;ph=6.8">/agents/soil?format=json</a> and the catalog lives at <a href="/agents">/agents</a>.</p>
  </section>

  <section id="covenant" aria-labelledby="covenant-h">
    <h2 id="covenant-h">The eight pillars</h2>
    <p>The covenant agent carries these eight. The ninth is kept invisible — present, never counted, so nobody has to be afraid of it.</p>
    <ol class="pillars">${pillars}</ol>
    <p class="note">Builders / API (JSON): <a href="/agents/covenant?format=json">/agents/covenant?format=json</a></p>
  </section>

  <section aria-labelledby="doors-h">
    <h2 id="doors-h">More doors, all free</h2>
    <p>
      <a class="btn" href="https://help.izzianity27.org">Find help near you</a>
      <a class="btn quiet" href="https://izzianity27.org">Main house &amp; fridge notes</a>
      <a class="btn quiet" href="https://izzi.casa">izzi.casa — all the doors</a>
    </p>
    <p class="note">Need food, housing, crisis, or job resources? The help door is plain words and asks before it ever uses your location.</p>
  </section>

  <section aria-labelledby="give-h">
    <h2 id="give-h">Giving, kept honest</h2>
    <div class="grid">
      <div>
        <h3>Charity — direct, never through izzie</h3>
        <p>Donations on the Give page go straight to registered charities like St. Jude. That money never touches izzie's accounts.</p>
        <p><a class="btn" href="https://izzianity27.org/give">Give Direct</a></p>
      </div>
      <div>
        <h3>Keep the lights on — optional</h3>
        <p>Separate from charity: a voluntary $1–$5 helps cover hosting so these free doors stay open. Only if you can, only if you want. Everything stays free either way.</p>
        <p><a class="btn quiet" href="https://donate.stripe.com/dRm8wP6y35Zpdps8p2eME0b">Voluntary $1–$5 support</a></p>
      </div>
    </div>
  </section>

  <p class="note">Questions? Tap <b>Ask Pollux</b> below — Pollux can explain this door, the whole ecosystem, and the multi-cloud setup. Privacy first: nothing listens before you tap and allow it.</p>
  <footer>Copyright 2026 izzuddin Stonewall Slaton · So it iz · ∆8π²⁷</footer>
</main>
<script>
(function(){
  var ids=["moisture","temp","cn","ph"];
  var units={moisture:"%",temp:"°F",cn:":1",ph:""};
  var last=null,timer=null;
  function sync(){
    ids.forEach(function(id){
      document.getElementById(id+"-out").textContent=document.getElementById(id).value+units[id];
    });
  }
  function ask(){
    var body={};
    ids.forEach(function(id){body[id]=Number(document.getElementById(id).value);});
    fetch("/agents/soil",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)})
      .then(function(r){return r.json();})
      .then(function(d){
        last=d;
        document.getElementById("vitality").textContent=d.vitalityScore;
        document.getElementById("carbon").textContent=d.carbonOutlook;
        document.getElementById("soil-status").textContent=d.status;
        document.getElementById("soil-tip").textContent=d.tip;
        document.getElementById("share-soil").hidden=false;
      })
      .catch(function(){
        document.getElementById("soil-tip").textContent="The soil agent could not answer just now — try again in a breath.";
      });
  }
  ids.forEach(function(id){
    document.getElementById(id).addEventListener("input",function(){
      sync();clearTimeout(timer);timer=setTimeout(ask,450);
    });
  });
  document.getElementById("ask-soil").addEventListener("click",ask);
  document.getElementById("share-soil").addEventListener("click",function(){
    if(!last)return;
    var text="My soil vitality is "+last.vitalityScore+"/100 ("+last.status+") — free earthworm soil agent at agents.izzianity27.org. "+last.tip;
    if(navigator.share){navigator.share({title:"izzianity27 soil agent",text:text,url:"https://agents.izzianity27.org/"}).catch(function(){});}
    else if(navigator.clipboard){navigator.clipboard.writeText(text+" https://agents.izzianity27.org/");}
  });
  sync();ask();
})();
</script>
<script src="https://pollux.izzianity27.org/widget.js" defer data-site="agents.izzianity27.org" data-about="The agents door: free soil agent for earthworm habitat vitality and carbon outlook, covenant agent with the eight pillars, links to help, the main house, Give Direct charity, and separate voluntary keep-lights support. Everything free, no paywall."></script>
</body>
</html>`;
}

export default {
  async fetch(request) {
    if (startedAt === null) startedAt = Date.now();
    try {
      const url = new URL(request.url);
      const pathname = url.pathname.replace(/\/+$/, "") || "/";
      const method = (request.method || "GET").toUpperCase();

      if (pathname === "/health" || pathname === "/api/health") {
        return json(200, {
          status: "ok",
          service: "izzianity27-agent-gateway",
          author: "izzie",
          routes: Object.keys(AGENTS),
          uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
          timestamp: new Date().toISOString(),
        });
      }

      if (pathname === "/agents") {
        return json(200, catalog());
      }

      if (pathname === "/") {
        const accept = request.headers.get("accept") || "";
        if ((method === "GET" || method === "HEAD") && accept.includes("text/html")) {
          return new Response(method === "HEAD" ? null : landingPage(), {
            status: 200,
            headers: {
              "content-type": "text/html; charset=utf-8",
              "x-content-type-options": "nosniff",
              "cache-control": "no-store",
              "permissions-policy": "camera=(), microphone=(self), display-capture=(self), geolocation=()",
            },
          });
        }
        return json(200, catalog());
      }

      const targetRoute = pathname === "/api/soil-score" ? "/agents/soil" : pathname;
      const agent = AGENTS[targetRoute];
      if (!agent) {
        return json(404, { error: "Agent route not found", availableRoutes: Object.keys(AGENTS) });
      }
      if (!agent.methods.includes(method)) {
        return json(405, { error: `Method ${method} not allowed`, allowed: agent.methods });
      }

      const accept = request.headers.get("accept") || "";
      if (
        (method === "GET" || method === "HEAD") &&
        accept.includes("text/html") &&
        url.searchParams.get("format") !== "json"
      ) {
        const anchor = targetRoute === "/agents/soil" ? "/#soil" : "/#covenant";
        return new Response(null, {
          status: 302,
          headers: { location: anchor, "cache-control": "no-store", vary: "Accept" },
        });
      }

      const body = method === "POST" ? await readJsonBody(request) : {};
      if (targetRoute === "/agents/soil") {
        const params = {
          moisture: body.moisture ?? url.searchParams.get("moisture") ?? 75,
          temp: body.temp ?? url.searchParams.get("temp") ?? 67,
          cn: body.cn ?? url.searchParams.get("cn") ?? 30,
          ph: body.ph ?? url.searchParams.get("ph") ?? 6.8,
        };
        return json(200, inferSoilHealth(params));
      }
      return json(200, await covenantPayload(url, body));
    } catch (err) {
      const status = err.statusCode || 500;
      return json(status, { error: err.message || "Internal gateway error" });
    }
  },
};
